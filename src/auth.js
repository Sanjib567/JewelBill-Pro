const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');

const text = (v, n = 120) => String(v ?? '').trim().slice(0, n);
const cleanUser = v => String(v ?? '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const key = Buffer.from(keyHex, 'hex');
  return key.length === derived.length && crypto.timingSafeEqual(key, derived);
}

function openAuth(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      shop_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      password_hash TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      db_file TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  const get = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);

  const pub = u => u && ({
    id: u.id,
    username: u.username,
    fullName: u.full_name,
    shopName: u.shop_name,
    role: u.role,
    active: !!u.active,
    dbFile: u.db_file,
    createdAt: u.created_at
  });

  const userCount = () => get('SELECT COUNT(*) n FROM users').n;

  return {
    hasUsers: () => userCount() > 0,

    createUser({ username, fullName, shopName, password, role = 'user' }) {
      const uname = cleanUser(username);
      const name = text(fullName, 80);
      const shop = text(shopName, 120) || name;
      if (uname.length < 3) throw new Error('Username must be at least 3 characters (letters/numbers).');
      if (!name) throw new Error('Enter the full name.');
      if (String(password || '').length < 4) throw new Error('Password must be at least 4 characters.');
      if (get('SELECT id FROM users WHERE username = ?', uname)) throw new Error('This username already exists.');

      const first = userCount() === 0;
      const finalRole = first ? 'admin' : (role === 'admin' ? 'admin' : 'user');
      // First account reuses billing.db so existing Rajalaxmi data is never lost.
      const dbFile = first ? 'billing.db' : `users/${uname}.db`;
      const now = new Date().toISOString();
      const pwHash = hashPassword(password);

      const id = Number(run(
        'INSERT INTO users (username, full_name, shop_name, role, password_hash, active, db_file, created_at) VALUES (?,?,?,?,?,1,?,?)',
        uname, name, shop, finalRole, pwHash, dbFile, now
      ).lastInsertRowid);
      return pub(get('SELECT * FROM users WHERE id = ?', id));
    },

    login(username, password) {
      const uname = cleanUser(username);
      const u = get('SELECT * FROM users WHERE username = ?', uname);
      if (!u || !verifyPassword(password, u.password_hash)) throw new Error('Invalid username or password.');
      if (!u.active) throw new Error('This account is disabled. Contact the Admin.');
      return pub(u);
    },

    listUsers() {
      return all('SELECT * FROM users ORDER BY id ASC').map(pub);
    },

    setActive(id, active) {
      const u = get('SELECT * FROM users WHERE id = ?', Number(id));
      if (!u) throw new Error('User not found.');
      if (u.role === 'admin' && !active) {
        const admins = get("SELECT COUNT(*) n FROM users WHERE role = 'admin' AND active = 1").n;
        if (admins <= 1) throw new Error('Cannot disable the last active Admin account.');
      }
      run('UPDATE users SET active = ? WHERE id = ?', active ? 1 : 0, Number(id));
      return pub(get('SELECT * FROM users WHERE id = ?', Number(id)));
    },

    resetPassword(id, newPassword) {
      if (String(newPassword || '').length < 4) throw new Error('Password must be at least 4 characters.');
      const u = get('SELECT * FROM users WHERE id = ?', Number(id));
      if (!u) throw new Error('User not found.');
      run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(newPassword), Number(id));
      return true;
    },

    close: () => db.close()
  };
}

module.exports = { openAuth };