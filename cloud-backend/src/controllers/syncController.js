
const mongoose = require('mongoose');
const SyncRecord = require('../models/SyncRecord');

const ALLOWED_TYPES = ['customer', 'bill', 'purchase'];
const MAX_RECORDS = 100;
const MAX_DATA_SIZE = 50000;

const FORBIDDEN_FIELDS = new Set([
    'pan',
    'pannumber',
    'aadhaar',
    'aadhaarnumber',
    'aadhaarlast4',
    'bankaccount',
    'bankaccountnumber',
    'bankname',
    'ifsc',
    'phonepin',
    'ownerpin',
    'password',
    'passwordhash',
    'accesstoken',
    'refreshtoken',
    'secret'
]);

// Recursively inspect objects and arrays for sensitive fields.
const containsSensitiveFields = (value) => {
    if (Array.isArray(value)) {
        return value.some(item => containsSensitiveFields(item));
    }

    if (value && typeof value === 'object') {
        for (const [key, nestedValue] of Object.entries(value)) {
            const normalizedKey = key
                .replace(/[^a-zA-Z0-9]/g, '')
                .toLowerCase();

            if (FORBIDDEN_FIELDS.has(normalizedKey)) {
                return true;
            }

            if (containsSensitiveFields(nestedValue)) {
                return true;
            }
        }
    }

    return false;
};

// PUSH LOCAL RECORDS TO CLOUD
const pushRecords = async (req, res) => {
    try {
        const records = req.body.records;

        if (
            !Array.isArray(records) ||
            records.length === 0 ||
            records.length > MAX_RECORDS
        ) {
            return res.status(400).json({
                success: false,
                message: `Send between 1 and ${MAX_RECORDS} records`
            });
        }

        const results = [];

        for (const record of records) {
            if (
                !record ||
                typeof record.clientId !== 'string' ||
                !record.clientId.trim() ||
                record.clientId.length > 100 ||
                !ALLOWED_TYPES.includes(record.entityType) ||
                !record.data ||
                typeof record.data !== 'object' ||
                Array.isArray(record.data) ||
                typeof record.deleted !== 'boolean' ||
                !Number.isInteger(record.version) ||
                record.version < 1 ||
                !record.clientUpdatedAt ||
                typeof record.clientUpdatedAt !== 'string' ||
                !Number.isFinite(Date.parse(record.clientUpdatedAt))
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid sync record'
                });
            }

            const serializedData = JSON.stringify(record.data);

            if (
                Buffer.byteLength(serializedData, 'utf8') >
                MAX_DATA_SIZE
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Record data is too large'
                });
            }

            // Reject sensitive fields at every nesting level.
            if (containsSensitiveFields(record.data)) {
                return res.status(400).json({
                    success: false,
                    message: 'Sensitive fields cannot be synced'
                });
            }

            // Shop identity always comes from authenticated middleware.
            const filter = {
                shopId: req.user.shopId,
                entityType: record.entityType,
                clientId: record.clientId
            };

            const updateFields = {
                data: record.data,
                version: record.version,
                deleted: record.deleted,
                clientUpdatedAt: new Date(record.clientUpdatedAt)
            };

            // Update only when the incoming version is newer.
            const updateResult = await SyncRecord.updateOne(
                {
                    ...filter,
                    version: { $lt: record.version }
                },
                {
                    $set: updateFields
                }
            );

            if (updateResult.matchedCount > 0) {
                results.push({
                    clientId: record.clientId,
                    status: 'updated'
                });

                continue;
            }

            // Create new record.
            try {
                await SyncRecord.create({
                    ...filter,
                    ...updateFields
                });

                results.push({
                    clientId: record.clientId,
                    status: 'created'
                });

            } catch (error) {
                // Handle simultaneous creation safely.
                if (error.code !== 11000) {
                    throw error;
                }

                const retryResult = await SyncRecord.updateOne(
                    {
                        ...filter,
                        version: { $lt: record.version }
                    },
                    {
                        $set: updateFields
                    }
                );

                if (retryResult.matchedCount > 0) {
                    results.push({
                        clientId: record.clientId,
                        status: 'updated'
                    });
                } else {
                    const latest = await SyncRecord.findOne(filter)
                        .select('version')
                        .lean();

                    results.push({
                        clientId: record.clientId,
                        status: 'already_synced',
                        version: latest?.version
                    });
                }
            }
        }

        return res.status(200).json({
            success: true,
            results
        });

    } catch (error) {
        console.error('Sync push error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to sync records'
        });
    }
};

// PULL CLOUD RECORDS
const pullRecords = async (req, res) => {
    try {
        const { cursor } = req.query;

        const filter = {
            shopId: req.user.shopId
        };

        // Decode and validate pagination cursor.
        if (cursor) {
            let decoded;

            try {
                decoded = JSON.parse(
                    Buffer.from(cursor, 'base64url').toString('utf8')
                );
            } catch {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid sync cursor'
                });
            }

            if (
                !decoded ||
                typeof decoded.updatedAt !== 'string' ||
                !Number.isFinite(Date.parse(decoded.updatedAt)) ||
                typeof decoded.id !== 'string' ||
                !/^[a-fA-F0-9]{24}$/.test(decoded.id)
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid sync cursor'
                });
            }

            const cursorDate = new Date(decoded.updatedAt);
            const cursorId = new mongoose.Types.ObjectId(decoded.id);

            filter.$or = [
                {
                    updatedAt: { $gt: cursorDate }
                },
                {
                    updatedAt: cursorDate,
                    _id: { $gt: cursorId }
                }
            ];
        }

        // Fetch one extra record to detect another page.
        const fetchedRecords = await SyncRecord.find(filter)
            .sort({ updatedAt: 1, _id: 1 })
            .limit(MAX_RECORDS + 1)
            .lean();

        const hasMore = fetchedRecords.length > MAX_RECORDS;
        const records = fetchedRecords.slice(0, MAX_RECORDS);

        let nextCursor = cursor || null;

        if (records.length > 0) {
            const lastRecord = records[records.length - 1];

            nextCursor = Buffer.from(
                JSON.stringify({
                    updatedAt: lastRecord.updatedAt.toISOString(),
                    id: lastRecord._id.toString()
                })
            ).toString('base64url');
        }

        return res.status(200).json({
            success: true,
            records,
            nextCursor,
            hasMore
        });

    } catch (error) {
        console.error('Sync pull error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve synced records'
        });
    }
};

module.exports = {
    pushRecords,
    pullRecords
};
