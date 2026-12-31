
const fs = require('node:fs');
const path = require('node:path');

function validateBaseUrl(value) {
    let url;

    try {
        url = new URL(String(value || '').trim());
    } catch {
        throw new Error('Enter a valid cloud server URL.');
    }

    const local =
        url.hostname === 'localhost' ||
        url.hostname === '127.0.0.1';

    if (
        url.protocol !== 'https:' &&
        !(local && url.protocol === 'http:')
    ) {
        throw new Error('Cloud server must use HTTPS.');
    }

    return url.origin;
}

function createCloudSync({ safeStorage, configFile }) {

    // Save encrypted cloud credentials.
    function saveConfig(config) {
        if (!safeStorage.isEncryptionAvailable()) {
            throw new Error(
                'Secure storage is unavailable on this device.'
            );
        }

        fs.mkdirSync(path.dirname(configFile), {
            recursive: true
        });

        const encrypted = safeStorage.encryptString(
            JSON.stringify(config)
        );

        const temporary = configFile + '.tmp';

        fs.writeFileSync(temporary, encrypted);

        fs.renameSync(temporary, configFile);
    }

    // Read encrypted cloud credentials.
    function loadConfig() {
        if (!fs.existsSync(configFile)) {
            return null;
        }

        if (!safeStorage.isEncryptionAvailable()) {
            throw new Error(
                'Secure storage is unavailable.'
            );
        }

        const encrypted = fs.readFileSync(configFile);

        const config = JSON.parse(
            safeStorage.decryptString(encrypted)
        );

        if (
            !config.baseUrl ||
            !config.token ||
            !config.shopId
        ) {
            throw new Error(
                'Saved cloud connection is invalid. Reconnect your account.'
            );
        }

        return config;
    }

    // Common HTTP request handler.
    async function request(url, options = {}) {
        let response;

        try {
            response = await fetch(url, {
                ...options,
                signal: AbortSignal.timeout(20000),
                headers: {
                    'Content-Type': 'application/json',
                    ...options.headers
                }
            });
        } catch (error) {
            if (error.name === 'TimeoutError') {
                throw new Error(
                    'Cloud request timed out. Check your internet connection.'
                );
            }

            throw new Error(
                'Unable to reach cloud server. Check your internet connection.'
            );
        }

        // IMPORTANT: Parse the response BEFORE checking its status.
        const result = await response.json().catch(() => ({}));

        if (
            response.status === 401 ||
            response.status === 403
        ) {
            throw new Error(
                `Cloud authentication failed (HTTP ${response.status}): ${
                    result.message || 'No server message'
                }`
            );
        }

        if (!response.ok) {
            throw new Error(
                result.message ||
                `Cloud request failed (${response.status}).`
            );
        }

        return result;
    }

    // Connect a shop owner to the cloud account.
    async function connect({ baseUrl, email, password }) {
        const origin = validateBaseUrl(baseUrl);

        if (
            typeof email !== 'string' ||
            typeof password !== 'string' ||
            !email.trim() ||
            !password
        ) {
            throw new Error(
                'Cloud email and password are required.'
            );
        }

        const result = await request(
            `${origin}/api/auth/login`,
            {
                method: 'POST',
                body: JSON.stringify({
                    email: email.trim().toLowerCase(),
                    password
                })
            }
        );

        if (
            !result.success ||
            !result.token ||
            !result.user?.shopId
        ) {
            throw new Error(
                'Cloud login response is invalid.'
            );
        }

        // Save only after successful authentication.
        saveConfig({
            baseUrl: origin,
            token: result.token,
            shopId: String(result.user.shopId),
            email: result.user.email,
            shopName: result.user.shopName
        });

        return {
            connected: true,
            shopName: result.user.shopName,
            email: result.user.email
        };
    }

    // Check current connection.
    function status() {
        const config = loadConfig();

        if (!config) {
            return {
                connected: false
            };
        }

        return {
            connected: true,
            baseUrl: config.baseUrl,
            email: config.email,
            shopId: config.shopId,
            shopName: config.shopName || ''
        };
    }

    // Disconnect cloud without deleting local billing records.
    function disconnect() {
        if (fs.existsSync(configFile)) {
            fs.rmSync(configFile, {
                force: true
            });
        }

        return {
            connected: false
        };
    }

    // Upload pending local changes.
    async function pushPending(db) {
        const config = loadConfig();

        if (!config) {
            throw new Error(
                'Connect your cloud account first.'
            );
        }

        let uploaded = 0;
        let failed = 0;
        let batches = 0;

        while (batches < 20) {
            const pending = db.getPendingSyncRecords(100);

            if (!pending.length) {
                break;
            }

            batches++;

            const records = pending.map(row => ({
                clientId: row.client_id,
                entityType: row.entity_type,
                version: row.version,
                deleted: Boolean(row.deleted),
                clientUpdatedAt: row.client_updated_at,
                data: JSON.parse(row.data)
            }));

            let result;

            try {
                result = await request(
                    `${config.baseUrl}/api/sync/push`,
                    {
                        method: 'POST',
                        headers: {
                            Authorization: `Bearer ${config.token}`
                        },
                        body: JSON.stringify({
                            records
                        })
                    }
                );
            } catch (error) {
                for (const row of pending) {
                    db.markSyncRecordFailed(row.id);
                }

                throw error;
            }

            if (
                !result.success ||
                !Array.isArray(result.results)
            ) {
                for (const row of pending) {
                    db.markSyncRecordFailed(row.id);
                }

                throw new Error(
                    'Cloud returned an invalid push response.'
                );
            }

            const outcomes = new Map(
                result.results.map(item => [
                    item.clientId,
                    item.status
                ])
            );

            let batchFailed = 0;

            for (const row of pending) {
                const outcome = outcomes.get(row.client_id);

                if (
                    outcome === 'created' ||
                    outcome === 'updated' ||
                    outcome === 'already_synced'
                ) {
                    db.markSyncRecordSynced(row.id);
                    uploaded++;
                } else {
                    db.markSyncRecordFailed(row.id);
                    failed++;
                    batchFailed++;
                }
            }

            if (batchFailed > 0) {
                break;
            }
        }

        return {
            uploaded,
            failed,
            pending: db.getPendingSyncRecords(100).length
        };
    }

    // Generate a pagination cursor.
    function makeCursor(record) {
        const value = {
            updatedAt: record.updatedAt,
            id: record._id
        };

        return Buffer
            .from(JSON.stringify(value))
            .toString('base64url');
    }

    // Download cloud changes.
    async function pullChanges(db) {
        const config = loadConfig();

        if (!config) {
            throw new Error(
                'Connect your cloud account first.'
            );
        }

        let cursor =
            db.getSyncCursor(config.shopId) || null;

        let downloaded = 0;
        let conflicts = 0;
        let ignored = 0;
        let pages = 0;

        while (pages < 100) {
            pages++;

            const url = new URL(
                `${config.baseUrl}/api/sync/pull`
            );

            if (cursor) {
                url.searchParams.set('cursor', cursor);
            }

            const result = await request(
                url.toString(),
                {
                    method: 'GET',
                    headers: {
                        Authorization: `Bearer ${config.token}`
                    }
                }
            );

            if (
                !result.success ||
                !Array.isArray(result.records)
            ) {
                throw new Error(
                    'Cloud returned an invalid pull response.'
                );
            }

            const records = result.records;

            if (records.length) {
                const applied =
                    db.applyPulledSyncRecords(records);

                downloaded += Number(
                    applied.applied || 0
                );

                conflicts += Number(
                    applied.conflicts || 0
                );

                ignored += Number(
                    applied.ignored || 0
                );

                // Save cursor after successful local application.
                const lastRecord =
                    records[records.length - 1];

                cursor = result.nextCursor ||
                    makeCursor(lastRecord);

                db.setSyncCursor(
                    config.shopId,
                    cursor
                );
            }

            if (!result.hasMore) {
                break;
            }

            if (!records.length) {
                throw new Error(
                    'Cloud pagination returned no records while more records were expected.'
                );
            }

            if (pages >= 100) {
                throw new Error(
                    'Sync reached its page limit. Run Sync Now again.'
                );
            }
        }

        return {
            downloaded,
            conflicts,
            ignored
        };
    }

    // Upload first, then download.
    async function syncNow(db) {
        const pushed = await pushPending(db);

        const pulled = await pullChanges(db);

        return {
            uploaded: pushed.uploaded,
            uploadFailed: pushed.failed,
            pending: pushed.pending,
            downloaded: pulled.downloaded,
            conflicts: pulled.conflicts,
            ignored: pulled.ignored,
            message: 'Cloud synchronization completed.'
        };
    }

    return {
        connect,
        status,
        disconnect,
        pushPending,
        pullChanges,
        syncNow
    };
}

module.exports = {
    createCloudSync
};
