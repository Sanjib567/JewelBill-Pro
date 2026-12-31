
const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const { calculate, paise } = require('./ui/calc');

const DEFAULTS = {
  shopName: 'Your Jewellery Shop',
  gstin: '',
  state: '',
  phone: '',
  email: '',
  address: '',
  invoicePrefix: '',
  terms: 'Thank you for doing business with us.',
  nextInvoice: '1',
  defaultHuid: '',
  gstOnHuid: '0',
  logo: '',
  signature: '',
  phoneAccess: '0',
  phonePin: '',
  ownerPin: ''
};

const text = (v, n = 200) => String(v ?? '').trim().slice(0, n);

const today = () => {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};

function open(file) {
  const db = new DatabaseSync(file);

  db.exec(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT,
      address TEXT,
      pan TEXT,
      aadhaar TEXT,
      bank_name TEXT,
      bank_account TEXT,
      ifsc TEXT
    );

    CREATE TABLE IF NOT EXISTS bills (
      id INTEGER PRIMARY KEY,
      number INTEGER UNIQUE NOT NULL,
      date TEXT NOT NULL,
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      mode TEXT,
      total INTEGER,
      received INTEGER,
      balance INTEGER,
      cancelled INTEGER DEFAULT 0,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY,
      bill_no TEXT,
      date TEXT NOT NULL,
      party_name TEXT NOT NULL,
      party_phone TEXT,
      mode TEXT,
      total INTEGER,
      paid INTEGER,
      balance INTEGER,
      cancelled INTEGER DEFAULT 0,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_entities (
      entity_type TEXT NOT NULL,
      local_id TEXT NOT NULL,
      client_id TEXT NOT NULL UNIQUE,
      version INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (entity_type, local_id)
    );

    CREATE TABLE IF NOT EXISTS sync_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      client_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0,
      client_updated_at TEXT NOT NULL,
      data TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE (entity_type, client_id, version)
    );

    CREATE INDEX IF NOT EXISTS idx_sync_outbox_pending
    ON sync_outbox(status, id);
  `);

  const get = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);

  const settings = () => ({
    ...DEFAULTS,
    ...Object.fromEntries(
      all('SELECT * FROM settings').map(r => [r.key, r.value])
    )
  });

  const nextNumber = () => Math.max(
    Number(settings().nextInvoice) || 1,
    (get('SELECT MAX(number) n FROM bills').n || 0) + 1
  );

  const full = row => row && {
    ...JSON.parse(row.data),
    id: row.id,
    received: row.received,
    balance: row.balance,
    cancelled: !!row.cancelled
  };

  // --------------------------------------------------
  // SYNC IDENTITY
  // --------------------------------------------------

  const getSyncIdentity = (entityType, localId) => {
    if (!['customer', 'bill', 'purchase'].includes(entityType)) {
      throw new Error('Invalid sync entity type.');
    }

    const key = String(localId);

    let identity = get(
      `SELECT * FROM sync_entities
       WHERE entity_type = ? AND local_id = ?`,
      entityType,
      key
    );

    if (!identity) {
      const now = new Date().toISOString();

      run(
        `INSERT INTO sync_entities
         (entity_type, local_id, client_id, version, updated_at)
         VALUES (?, ?, ?, 0, ?)`,
        entityType,
        key,
        randomUUID(),
        now
      );

      identity = get(
        `SELECT * FROM sync_entities
         WHERE entity_type = ? AND local_id = ?`,
        entityType,
        key
      );
    }

    return identity;
  };

  // --------------------------------------------------
  // SAFE CLOUD PAYLOAD SERIALIZERS
  // --------------------------------------------------

  // PAN, Aadhaar and bank information are deliberately excluded.
  const safeCustomerPayload = customer => ({
    name: text(customer.name),
    phone: text(customer.phone, 15),
    address: text(customer.address, 300)
  });

  const safeItems = items => (
    Array.isArray(items) ? items : []
  ).map(i => ({
    name: text(i.name),
    qty: Number(i.qty) || 0,
    price: Number(i.price) || 0,
    making: Number(i.making) || 0,
    hsn: text(i.hsn, 20),
    unit: text(i.unit, 20),
    taxable: Number(i.taxable) || 0,
    cgst: Number(i.cgst) || 0,
    sgst: Number(i.sgst) || 0,
    igst: Number(i.igst) || 0,
    gst: Number(i.gst) || 0,
    amount: Number(i.amount) || 0
  }));

  const safeBillPayload = (
    data,
    customerClientId,
    received,
    balance,
    cancelled
  ) => ({
    number: Number(data.number),
    date: text(data.date, 20),
    mode: text(data.mode, 20),
    customerClientId,
    customer: safeCustomerPayload(data.customer || {}),
    items: safeItems(data.items),
    oldGoldNote: text(data.oldGoldNote, 200),
    subTotal: Number(data.subTotal) || 0,
    cgst: Number(data.cgst) || 0,
    sgst: Number(data.sgst) || 0,
    igst: Number(data.igst) || 0,
    huid: Number(data.huid) || 0,
    oldGold: Number(data.oldGold) || 0,
    payable: Number(data.payable) || 0,
    total: Number(data.total) || 0,
    received: Number(received) || 0,
    balance: Number(balance) || 0,
    cancelled: !!cancelled
  });

  const safePurchasePayload = (data, row) => ({
    billNo: text(data.billNo, 40),
    date: text(data.date, 20),
    partyName: text(data.partyName),
    partyPhone: text(data.partyPhone, 15),
    mode: text(data.mode, 20),
    withGst: !!data.withGst,
    otherState: !!data.otherState,
    items: safeItems(data.items),
    subTotal: Number(data.subTotal) || 0,
    cgst: Number(data.cgst) || 0,
    sgst: Number(data.sgst) || 0,
    igst: Number(data.igst) || 0,
    total: Number(row.total) || 0,
    paid: Number(row.paid) || 0,
    balance: Number(row.balance) || 0,
    cancelled: !!row.cancelled
  });

  // --------------------------------------------------
  // TRANSACTION-SAFE OUTBOX
  // Call this inside an existing SQLite transaction.
  // --------------------------------------------------

  const enqueueSyncRecordInTransaction = (
    entityType,
    localId,
    data,
    deleted = false
  ) => {
    if (!['customer', 'bill', 'purchase'].includes(entityType)) {
      throw new Error('Invalid sync entity type.');
    }

    const now = new Date().toISOString();
    const identity = getSyncIdentity(entityType, localId);
    const version = Number(identity.version) + 1;

    run(
      `UPDATE sync_entities
       SET version = ?, updated_at = ?
       WHERE entity_type = ? AND local_id = ?`,
      version,
      now,
      entityType,
      String(localId)
    );

    run(
      `INSERT INTO sync_outbox
       (entity_type, client_id, version, deleted,
        client_updated_at, data, status, attempts, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?)`,
      entityType,
      identity.client_id,
      version,
      deleted ? 1 : 0,
      now,
      JSON.stringify(data),
      now
    );

    return {
      entityType,
      clientId: identity.client_id,
      version
    };
  };

  // Standalone outbox operation.
  const queueSyncRecord = (
    entityType,
    localId,
    data,
    deleted = false
  ) => {
    db.exec('BEGIN');

    try {
      const result = enqueueSyncRecordInTransaction(
        entityType,
        localId,
        data,
        deleted
      );

      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };

  // --------------------------------------------------
  // DATABASE API
  // --------------------------------------------------

  return {
    settings,

    nextNumber,

    saveSettings(s) {
      for (const k of Object.keys(DEFAULTS)) {
        if (k in s) {
          run(
            `INSERT INTO settings VALUES (?, ?)
             ON CONFLICT(key) DO UPDATE
             SET value = excluded.value`,
            k,
            String(s[k])
          );
        }
      }

      return settings();
    },

    // ------------------------------------------------
    // SAVE BILL + CUSTOMER + OUTBOX ATOMICALLY
    // ------------------------------------------------

    saveBill(input) {
      const c = input.customer || {};

      const customer = {
        name: text(c.name),
        phone: text(c.phone, 15),
        address: text(c.address, 300),
        pan: text(c.pan, 10).toUpperCase(),
        aadhaar: String(c.aadhaar || '')
          .replace(/\D/g, '')
          .slice(-4),
        bank_name: text(c.bank_name),
        bank_account: text(c.bank_account, 30),
        ifsc: text(c.ifsc, 11).toUpperCase()
      };

      const items = (input.items || [])
        .filter(i => text(i.name) || i.qty || i.price)
        .map(i => ({
          name: text(i.name),
          qty: Number(i.qty),
          price: Number(i.price),
          making: Number(i.making) || 0
        }));

      if (!customer.name) {
        throw new Error('Enter the customer name.');
      }

      if (!items.length) {
        throw new Error('Add at least one item.');
      }

      if (items.some(i =>
        !i.name || !(i.qty > 0) || !(i.price > 0) || i.making < 0
      )) {
        throw new Error(
          'Every item needs a name, weight and price above zero.'
        );
      }

      const s = settings();
      const { phonePin, phoneAccess, ownerPin, ...shopPublic } = s;

      const t = calculate(
        { ...input, items },
        s.gstOnHuid === '1'
      );

      if (t.huid < 0 || t.oldGold < 0 || t.received < 0) {
        throw new Error('Amounts cannot be negative.');
      }

      if (t.payable < 0) {
        throw new Error('Old gold value is more than the bill total.');
      }

      if (t.balance < 0) {
        throw new Error(
          'Received amount is more than the amount to pay.'
        );
      }

      db.exec('BEGIN');

      try {
        const keys = Object.keys(customer);

        let id = get(
          'SELECT id FROM customers WHERE id = ?',
          Number(c.id) || 0
        )?.id ?? (
          customer.phone
            ? get(
                `SELECT id FROM customers
                 WHERE phone = ? AND lower(name) = lower(?)`,
                customer.phone,
                customer.name
              )?.id
            : undefined
        );

        if (id) {
          run(
            `UPDATE customers
             SET ${keys.map(k => k + ' = ?').join(', ')}
             WHERE id = ?`,
            ...Object.values(customer),
            id
          );
        } else {
          id = Number(
            run(
              `INSERT INTO customers (${keys})
               VALUES (${keys.map(() => '?')})`,
              ...Object.values(customer)
            ).lastInsertRowid
          );
        }

        const number = nextNumber();

        const data = {
          number,
          date: input.date || today(),
          mode: text(input.mode, 20) || 'Cash',
          customer: { ...customer, id },
          oldGoldNote: text(input.oldGoldNote),
          shop: shopPublic,
          ...t
        };

        const billId = Number(
          run(
            `INSERT INTO bills
             (number, date, customer_id, mode, total,
              received, balance, data)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            number,
            data.date,
            id,
            data.mode,
            t.total,
            t.received,
            t.balance,
            JSON.stringify(data)
          ).lastInsertRowid
        );

        const customerIdentity = enqueueSyncRecordInTransaction(
          'customer',
          id,
          safeCustomerPayload(customer)
        );

        enqueueSyncRecordInTransaction(
          'bill',
          billId,
          safeBillPayload(
            data,
            customerIdentity.clientId,
            t.received,
            t.balance,
            false
          )
        );

        db.exec('COMMIT');

        return full(
          get('SELECT * FROM bills WHERE id = ?', billId)
        );
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },

    bill: id => full(
      get('SELECT * FROM bills WHERE id = ?', id)
    ),

    bills({
      search = '',
      from = '',
      to = '',
      customerId = 0
    } = {}) {
      const q = `%${search}%`;

      return all(
        `SELECT b.id, b.number, b.date, b.mode, b.total,
                b.received, b.balance, b.cancelled,
                c.name, c.phone
         FROM bills b
         JOIN customers c ON c.id = b.customer_id
         WHERE (c.name LIKE ? OR c.phone LIKE ?
                OR CAST(b.number AS TEXT) LIKE ?)
           AND (? = '' OR b.date >= ?)
           AND (? = '' OR b.date <= ?)
           AND (? = 0 OR b.customer_id = ?)
         ORDER BY b.number DESC`,
        q, q, q, from, from, to, to, customerId, customerId
      );
    },

    customers(search = '') {
      const q = `%${search}%`;

      return all(
        `SELECT c.*,
                COUNT(b.id) bills,
                COALESCE(SUM(b.total), 0) total,
                COALESCE(SUM(b.balance), 0) balance,
                MAX(b.date) last
         FROM customers c
         LEFT JOIN bills b
           ON b.customer_id = c.id AND b.cancelled = 0
         WHERE c.name LIKE ? OR c.phone LIKE ?
         GROUP BY c.id
         ORDER BY c.name COLLATE NOCASE`,
        q,
        q
      );
    },

    dashboard() {
      const month = today().slice(0, 7);

      const stats = where => get(
        `SELECT COUNT(*) bills,
                COALESCE(SUM(total), 0) total,
                COALESCE(SUM(balance), 0) balance
         FROM bills
         WHERE cancelled = 0 ${where}`
      );

      const pur = get(
        `SELECT COUNT(*) count,
                COALESCE(SUM(total), 0) total,
                COALESCE(SUM(balance), 0) payable
         FROM purchases
         WHERE cancelled = 0`
      );

      return {
        month: stats(`AND date LIKE '${month}%'`),
        all: stats(''),
        customers: get(
          'SELECT COUNT(*) n FROM customers'
        ).n,
        payable: pur.payable,
        purchasesCount: pur.count,
        purchasesTotal: pur.total,
        monthly: all(
          `SELECT substr(date, 1, 7) month,
                  COUNT(*) bills,
                  SUM(total) total
           FROM bills
           WHERE cancelled = 0
           GROUP BY 1
           ORDER BY 1 DESC
           LIMIT 6`
        )
      };
    },

    // ------------------------------------------------
    // SAVE PURCHASE + OUTBOX ATOMICALLY
    // ------------------------------------------------

    savePurchase(input) {
      const partyName = text(input.partyName);
      const partyPhone = text(input.partyPhone, 15);
      const billNo = text(input.billNo, 40);

      const items = (input.items || [])
        .filter(i => text(i.name) || i.qty || i.price)
        .map(i => ({
          name: text(i.name),
          qty: Number(i.qty),
          price: Number(i.price),
          making: Number(i.making) || 0
        }));

      if (!partyName) {
        throw new Error('Enter the party / supplier name.');
      }

      if (!items.length) {
        throw new Error('Add at least one item.');
      }

      if (items.some(i =>
        !i.name || !(i.qty > 0) || !(i.price > 0) || i.making < 0
      )) {
        throw new Error(
          'Every item needs a name, weight and price above zero.'
        );
      }

      const withGst = input.withGst !== false && input.withGst !== '0';

      const calc = withGst
        ? calculate(
            { ...input, items, huid: 0, oldGold: 0, received: input.paid },
            false
          )
        : (() => {
            const mapped = items.map(i => {
              const taxable =
                Math.round(paise(i.price) * i.qty + 1e-7) +
                paise(i.making);

              return {
                ...i,
                hsn: '7113',
                unit: 'Gm',
                taxable,
                cgst: 0,
                sgst: 0,
                igst: 0,
                gst: 0,
                amount: taxable
              };
            });

            const subTotal = mapped.reduce(
              (a, i) => a + i.taxable,
              0
            );

            const paid = input.paid === '' || input.paid == null
              ? subTotal
              : paise(input.paid);

            return {
              items: mapped,
              subTotal,
              cgst: 0,
              sgst: 0,
              igst: 0,
              total: subTotal,
              received: paid,
              balance: subTotal - paid
            };
          })();

      if (calc.received < 0) {
        throw new Error('Paid amount cannot be negative.');
      }

      if (calc.balance < 0) {
        throw new Error(
          'Paid amount is more than the purchase total.'
        );
      }

      const data = {
        billNo,
        date: input.date || today(),
        partyName,
        partyPhone,
        mode: text(input.mode, 20) || 'Cash',
        withGst,
        otherState: !!input.otherState,
        items: calc.items,
        subTotal: calc.subTotal,
        cgst: calc.cgst,
        sgst: calc.sgst,
        igst: calc.igst,
        total: calc.total
      };

      db.exec('BEGIN');

      try {
        const id = Number(
          run(
            `INSERT INTO purchases
             (bill_no, date, party_name, party_phone, mode,
              total, paid, balance, data)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            billNo,
            data.date,
            partyName,
            partyPhone,
            data.mode,
            calc.total,
            calc.received,
            calc.balance,
            JSON.stringify(data)
          ).lastInsertRowid
        );

        const savedRow = get(
          'SELECT * FROM purchases WHERE id = ?',
          id
        );

        enqueueSyncRecordInTransaction(
          'purchase',
          id,
          safePurchasePayload(data, savedRow)
        );

        db.exec('COMMIT');

        return {
          ...data,
          id,
          paid: calc.received,
          balance: calc.balance,
          cancelled: false
        };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    purchases({
      search = '',
      from = '',
      to = ''
    } = {}) {
      const q = `%${search}%`;

      return all(
        `SELECT id, bill_no, date, party_name, party_phone,
                mode, total, paid, balance, cancelled
         FROM purchases
         WHERE (party_name LIKE ? OR party_phone LIKE ?
                OR bill_no LIKE ?)
           AND (? = '' OR date >= ?)
           AND (? = '' OR date <= ?)
         ORDER BY date DESC, id DESC`,
        q, q, q, from, from, to, to
      );
    },

    // ------------------------------------------------
    // PURCHASE PAYMENT + OUTBOX
    // ------------------------------------------------

    payPurchase(id, amount) {
      db.exec('BEGIN');

      try {
        const p = get(
          'SELECT * FROM purchases WHERE id = ? AND cancelled = 0',
          id
        );

        const amt = paise(amount);

        if (!p || amt <= 0 || amt > p.balance) {
          throw new Error(
            'Enter an amount up to the balance payable.'
          );
        }

        run(
          `UPDATE purchases
           SET paid = paid + ?, balance = balance - ?
           WHERE id = ?`,
          amt,
          amt,
          id
        );

        const updated = get(
          'SELECT * FROM purchases WHERE id = ?',
          id
        );

        enqueueSyncRecordInTransaction(
          'purchase',
          id,
          safePurchasePayload(JSON.parse(updated.data), updated)
        );

        db.exec('COMMIT');
        return updated;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    // ------------------------------------------------
    // PURCHASE CANCELLATION + OUTBOX
    // ------------------------------------------------

    cancelPurchase(id) {
      db.exec('BEGIN');

      try {
        const existing = get(
          'SELECT * FROM purchases WHERE id = ?',
          id
        );

        if (!existing) {
          throw new Error('Purchase not found.');
        }

        if (!existing.cancelled) {
          run(
            'UPDATE purchases SET cancelled = 1 WHERE id = ?',
            id
          );

          const updated = get(
            'SELECT * FROM purchases WHERE id = ?',
            id
          );

          enqueueSyncRecordInTransaction(
            'purchase',
            id,
            safePurchasePayload(JSON.parse(updated.data), updated)
          );
        }

        const result = get(
          'SELECT * FROM purchases WHERE id = ?',
          id
        );

        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    reports({ from = '', to = '' } = {}) {
      const rows = all(
        `SELECT mode, total, data
         FROM bills
         WHERE cancelled = 0
           AND (? = '' OR date >= ?)
           AND (? = '' OR date <= ?)`,
        from, from, to, to
      );

      const out = {
        bills: rows.length,
        subTotal: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        huid: 0,
        total: 0,
        byMode: {}
      };

      for (const r of rows) {
        const d = JSON.parse(r.data);

        out.subTotal += d.subTotal || 0;
        out.cgst += d.cgst || 0;
        out.sgst += d.sgst || 0;
        out.igst += d.igst || 0;
        out.huid += d.huid || 0;
        out.total += r.total || 0;

        const m = r.mode || 'Cash';

        out.byMode[m] ??= {
          count: 0,
          total: 0
        };

        out.byMode[m].count += 1;
        out.byMode[m].total += r.total || 0;
      }

      return out;
    },

    // ------------------------------------------------
    // BILL PAYMENT + OUTBOX
    // ------------------------------------------------

    receive(id, amount) {
      db.exec('BEGIN');

      try {
        const b = get(
          'SELECT * FROM bills WHERE id = ? AND cancelled = 0',
          id
        );

        const p = paise(amount);

        if (!b || p <= 0 || p > b.balance) {
          throw new Error(
            'Enter an amount up to the balance due.'
          );
        }

        run(
          `UPDATE bills
           SET received = received + ?,
               balance = balance - ?
           WHERE id = ?`,
          p,
          p,
          id
        );

        const updated = get(
          'SELECT * FROM bills WHERE id = ?',
          id
        );

        const data = JSON.parse(updated.data);

        const customerIdentity = getSyncIdentity(
          'customer',
          updated.customer_id
        );

        enqueueSyncRecordInTransaction(
          'customer',
          updated.customer_id,
          safeCustomerPayload(data.customer || {})
        );

        enqueueSyncRecordInTransaction(
          'bill',
          id,
          safeBillPayload(
            data,
            customerIdentity.client_id,
            updated.received,
            updated.balance,
            updated.cancelled
          )
        );

        db.exec('COMMIT');
        return full(updated);
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    // ------------------------------------------------
    // BILL CANCELLATION + OUTBOX
    // ------------------------------------------------

    cancel(id) {
      db.exec('BEGIN');

      try {
        const existing = get(
          'SELECT * FROM bills WHERE id = ?',
          id
        );

        if (!existing) {
          throw new Error('Bill not found.');
        }

        if (!existing.cancelled) {
          run(
            'UPDATE bills SET cancelled = 1 WHERE id = ?',
            id
          );
        }

        const updated = get(
          'SELECT * FROM bills WHERE id = ?',
          id
        );

        const data = JSON.parse(updated.data);

        const customerIdentity = getSyncIdentity(
          'customer',
          updated.customer_id
        );

        enqueueSyncRecordInTransaction(
          'customer',
          updated.customer_id,
          safeCustomerPayload(data.customer || {})
        );

        enqueueSyncRecordInTransaction(
          'bill',
          id,
          safeBillPayload(
            data,
            customerIdentity.client_id,
            updated.received,
            updated.balance,
            updated.cancelled
          )
        );

        db.exec('COMMIT');
        return full(updated);
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    // ------------------------------------------------
    // SYNC QUEUE API
    // ------------------------------------------------

    getSyncIdentity,
    queueSyncRecord,

    getPendingSyncRecords(limit = 100) {
      const safeLimit = Math.max(
        1,
        Math.min(Number(limit) || 100, 100)
      );

      return all(
        `SELECT *
         FROM sync_outbox
         WHERE status = 'pending'
         ORDER BY id ASC
         LIMIT ?`,
        safeLimit
      );
    },

    markSyncRecordSynced(id) {
      run(
        `UPDATE sync_outbox
         SET status = 'synced'
         WHERE id = ?`,
        id
      );
    },

    markSyncRecordFailed(id) {
      run(
        `UPDATE sync_outbox
         SET attempts = attempts + 1
         WHERE id = ?`,
        id
      );
    },
        // ============================================
    // CLOUD SYNC: IMPORT DOWNLOADED RECORDS
    // ============================================

    applyPulledSyncRecords(records) {
      if (!Array.isArray(records)) {
        throw new Error('Invalid cloud records.');
      }

      const result = {
        applied: 0,
        conflicts: 0,
        ignored: 0
      };

      const rank = {
        customer: 0,
        bill: 1,
        purchase: 2
      };

      const ordered = [...records].sort(
        (a, b) =>
          (rank[a.entityType] ?? 9) -
          (rank[b.entityType] ?? 9)
      );

      db.exec('BEGIN');

      try {
        for (const record of ordered) {
          const type = record?.entityType;
          const clientId = text(record?.clientId, 100);
          const version = Number(record?.version);
          const data = record?.data;

          if (
            !Object.hasOwn(rank, type) ||
            !clientId ||
            !Number.isInteger(version) ||
            version < 1 ||
            !data ||
            typeof data !== 'object' ||
            Array.isArray(data)
          ) {
            result.ignored++;
            continue;
          }

          const identity = get(
            `SELECT * FROM sync_entities
             WHERE entity_type = ? AND client_id = ?`,
            type,
            clientId
          );

          const pending = get(
            `SELECT id FROM sync_outbox
             WHERE entity_type = ?
             AND client_id = ?
             AND status = 'pending'
             LIMIT 1`,
            type,
            clientId
          );

          if (pending) {
            result.conflicts++;
            continue;
          }

          if (identity && Number(identity.version) >= version) {
            result.ignored++;
            continue;
          }

          let localId = identity?.local_id;

          // CLOUD DELETION
          if (record.deleted) {
            if (identity && type === 'bill') {
              run(
                'UPDATE bills SET cancelled = 1 WHERE id = ?',
                Number(localId)
              );
            }

            if (identity && type === 'purchase') {
              run(
                'UPDATE purchases SET cancelled = 1 WHERE id = ?',
                Number(localId)
              );
            }

            if (identity) {
              run(
                `UPDATE sync_entities
                 SET version = ?, updated_at = ?
                 WHERE entity_type = ? AND local_id = ?`,
                version,
                new Date().toISOString(),
                type,
                String(localId)
              );

              result.applied++;
            } else {
              result.ignored++;
            }

            continue;
          }

          // CUSTOMER
          if (type === 'customer') {
            const name = text(data.name);
            const phone = text(data.phone, 15);
            const address = text(data.address, 300);

            if (!name) {
              result.ignored++;
              continue;
            }

            if (localId) {
              run(
                `UPDATE customers
                 SET name = ?, phone = ?, address = ?
                 WHERE id = ?`,
                name,
                phone,
                address,
                Number(localId)
              );
            } else {
              const inserted = run(
                `INSERT INTO customers
                 (name, phone, address)
                 VALUES (?, ?, ?)`,
                name,
                phone,
                address
              );

              localId = String(inserted.lastInsertRowid);
            }
          }

          // BILL
          if (type === 'bill') {
            const number = text(data.number, 100);
            const date = text(data.date, 30);

            if (!number || !date) {
              result.ignored++;
              continue;
            }

            let customerId = null;

            if (data.customerClientId) {
              const customerIdentity = get(
                `SELECT local_id FROM sync_entities
                 WHERE entity_type = 'customer'
                 AND client_id = ?`,
                text(data.customerClientId, 100)
              );

              if (customerIdentity) {
                customerId = Number(customerIdentity.local_id);
              }
            }

            if (!customerId && data.customer?.name) {
              const customerName = text(data.customer.name);

              const existingCustomer = get(
                `SELECT id FROM customers
                 WHERE name = ? AND phone = ?
                 LIMIT 1`,
                customerName,
                text(data.customer.phone, 15)
              );

              if (existingCustomer) {
                customerId = existingCustomer.id;
              } else {
                const insertedCustomer = run(
                  `INSERT INTO customers
                   (name, phone, address)
                   VALUES (?, ?, ?)`,
                  customerName,
                  text(data.customer.phone, 15),
                  text(data.customer.address, 300)
                );

                customerId = Number(
                  insertedCustomer.lastInsertRowid
                );
              }
            }

            const existingNumber = get(
              `SELECT id FROM bills
               WHERE number = ? AND id != ?`,
              number,
              Number(localId || 0)
            );

            if (existingNumber) {
              result.conflicts++;
              continue;
            }

            const billData = {
              ...data,
              customer: data.customer || {},
              shop: settings()
            };

            const total = Number(data.total ?? data.payable ?? 0);
            const received = Number(data.received || 0);
            const balance = Number(data.balance ?? total - received);

            if (localId) {
              run(
                `UPDATE bills
                 SET number = ?, date = ?, customer_id = ?,
                     mode = ?, total = ?, received = ?,
                     balance = ?, cancelled = ?, data = ?
                 WHERE id = ?`,
                number,
                date,
                customerId,
                text(data.mode, 30),
                total,
                received,
                balance,
                data.cancelled ? 1 : 0,
                JSON.stringify(billData),
                Number(localId)
              );
            } else {
              const inserted = run(
                `INSERT INTO bills
                 (number, date, customer_id, mode, total,
                  received, balance, cancelled, data)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                number,
                date,
                customerId,
                text(data.mode, 30),
                total,
                received,
                balance,
                data.cancelled ? 1 : 0,
                JSON.stringify(billData)
              );

              localId = String(inserted.lastInsertRowid);
            }
          }

          // PURCHASE
          if (type === 'purchase') {
            const billNo = text(data.billNo, 100);
            const date = text(data.date, 30);

            if (!billNo || !date) {
              result.ignored++;
              continue;
            }

            const total = Number(data.total || 0);
            const paid = Number(data.paid || 0);
            const balance = Number(data.balance ?? total - paid);

            const purchaseData = {
              ...data
            };

            if (localId) {
              run(
                `UPDATE purchases
                 SET bill_no = ?, date = ?, party_name = ?,
                     party_phone = ?, mode = ?, total = ?,
                     paid = ?, balance = ?, cancelled = ?, data = ?
                 WHERE id = ?`,
                billNo,
                date,
                text(data.partyName),
                text(data.partyPhone, 15),
                text(data.mode, 30),
                total,
                paid,
                balance,
                data.cancelled ? 1 : 0,
                JSON.stringify(purchaseData),
                Number(localId)
              );
            } else {
              const inserted = run(
                `INSERT INTO purchases
                 (bill_no, date, party_name, party_phone,
                  mode, total, paid, balance, cancelled, data)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                billNo,
                date,
                text(data.partyName),
                text(data.partyPhone, 15),
                text(data.mode, 30),
                total,
                paid,
                balance,
                data.cancelled ? 1 : 0,
                JSON.stringify(purchaseData)
              );

              localId = String(inserted.lastInsertRowid);
            }
          }

          // SAVE CLOUD IDENTITY WITHOUT ADDING TO OUTBOX
          if (identity) {
            run(
              `UPDATE sync_entities
               SET version = ?, updated_at = ?
               WHERE entity_type = ? AND local_id = ?`,
              version,
              new Date().toISOString(),
              type,
              String(localId)
            );
          } else {
            run(
              `INSERT INTO sync_entities
               (entity_type, local_id, client_id, version, updated_at)
               VALUES (?, ?, ?, ?, ?)`,
              type,
              String(localId),
              clientId,
              version,
              new Date().toISOString()
            );
          }

          result.applied++;
        }

        db.exec('COMMIT');
        return result;

      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    getSyncCursor(key) {
      const row = get(
        'SELECT value FROM settings WHERE key = ?',
        `cloud_sync_cursor_${text(key, 100)}`
      );

      return row?.value || null;
    },

    setSyncCursor(key, cursor) {
      run(
        `INSERT INTO settings (key, value)
         VALUES (?, ?)
         ON CONFLICT(key)
         DO UPDATE SET value = excluded.value`,
        `cloud_sync_cursor_${text(key, 100)}`,
        text(cursor, 2000)
      );
    },

    backup(file) {
      
      run('VACUUM INTO ?', file);
    },

    close: () => db.close()
  };
}

module.exports = { open };
