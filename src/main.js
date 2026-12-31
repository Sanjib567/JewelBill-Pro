
const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  Menu,
  shell,
  safeStorage
} = require('electron');

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const crypto = require('node:crypto');

const { open } = require('./db');
const { openAuth } = require('./auth');
const invoiceHtml = require('./ui/invoice');
const { createCloudSync } = require('./cloudSync');

let auth, db, win, dir, dbFile, backupsDir, currentUser = null;

function requireAuth() {
  if (!currentUser || !db) throw new Error('Please login first.');
}

function requireAdmin() {
  requireAuth();
  if (currentUser.role !== 'admin') {
    throw new Error('Admin access only.');
  }
}

// ---- Cloud Sync ----
function getCloudSync() {
  requireAuth();

  const id = crypto.createHash('sha256')
    .update(currentUser.username)
    .digest('hex');

  return createCloudSync({
    safeStorage,
    configFile: path.join(dir, 'cloud', `${id}.enc`)
  });
}

function openUserDb(user) {
  if (db) {
    try {
      db.close();
    } catch {}
    db = null;
  }

  const target = path.join(dir, user.dbFile);
  fs.mkdirSync(path.dirname(target), { recursive: true });

  dbFile = target;
  db = open(dbFile);
  currentUser = user;

  // One automatic backup per day per user.
  fs.mkdirSync(backupsDir, { recursive: true });

  const daily = path.join(
    backupsDir,
    `${user.username}-${new Date().toISOString().slice(0, 10)}.db`
  );

  if (!fs.existsSync(daily)) {
    db.backup(daily);
  }

  if (win) {
    const s = db.settings();
    win.setTitle(s.shopName || user.shopName || 'JewelBill Pro');
  }

  applyServer();
}

// Renders the invoice in a hidden window for printing and PDF.
async function withInvoice(id, fn) {
  requireAuth();

  const file = path.join(
    app.getPath('temp'),
    `invoice-${id}-${Date.now()}.html`
  );

  fs.writeFileSync(file, invoiceHtml(db.bill(id)));

  const page = new BrowserWindow({
    show: false,
    webPreferences: { javascript: false }
  });

  try {
    await page.loadFile(file);
    return await fn(page.webContents);
  } finally {
    page.destroy();
    fs.rmSync(file, { force: true });
  }
}

const actions = {
  // ---- Auth & Admin Panel ----

  authStatus: () => ({
    hasUsers: auth.hasUsers(),
    user: currentUser
  }),

  register: data => {
    const first = !auth.hasUsers();

    const user = auth.createUser({
      ...data,
      role: first ? 'admin' : 'user'
    });

    openUserDb(user);
    return user;
  },

  login: ({ username, password }) => {
    const user = auth.login(username, password);
    openUserDb(user);
    return user;
  },

  logout: () => {
    if (server) {
      server.close();
      server.closeAllConnections();
      server = null;
    }

    if (db) {
      try {
        db.close();
      } catch {}
      db = null;
    }

    currentUser = null;

    if (win) win.setTitle('JewelBill Pro');

    return true;
  },

  adminUsers: () => {
    requireAdmin();
    return auth.listUsers();
  },

  adminCreateUser: data => {
    requireAdmin();
    return auth.createUser(data);
  },

  adminSetActive: ([id, active]) => {
    requireAdmin();
    return auth.setActive(id, active);
  },

  adminResetPassword: ([id, pw]) => {
    requireAdmin();
    return auth.resetPassword(id, pw);
  },

  // ---- Cloud Sync Actions ----

  cloudConnect: async data => {
    requireAdmin();
    return getCloudSync().connect(data);
  },

  cloudStatus: () => {
    requireAuth();
    return getCloudSync().status();
  },

 cloudSyncNow: async () => {
    requireAdmin();
    return getCloudSync().syncNow(db);
},

  cloudDisconnect: () => {
    requireAdmin();
    return getCloudSync().disconnect();
  },

  // ---- Shop / Billing Actions ----

  settings: () => {
    requireAuth();
    return db.settings();
  },

  saveSettings: s => {
    requireAuth();

    if (
      s.phoneAccess === '1' &&
      !/^\d{4,8}$/.test(s.phonePin || '')
    ) {
      s.phonePin = String(
        crypto.randomInt(100000, 1000000)
      );
    }

    if (
      s.ownerPin &&
      !/^\d{4,8}$/.test(s.ownerPin)
    ) {
      throw new Error('Owner PIN must be 4 to 8 digits.');
    }

    const saved = db.saveSettings(s);

    if (win) {
      win.setTitle(saved.shopName || 'JewelBill Pro');
    }

    applyServer();
    return saved;
  },

  verifyOwnerPin: pin => {
    requireAuth();

    const savedPin = db.settings().ownerPin || '';

    if (!/^\d{4,8}$/.test(savedPin)) {
      return true;
    }

    return crypto.timingSafeEqual(
      digest(pin || ''),
      digest(savedPin)
    );
  },

  network: () => ({
    port: PORT,
    addresses: Object.values(os.networkInterfaces())
      .flat()
      .filter(a => a.family === 'IPv4' && !a.internal)
      .map(a => a.address)
  }),

  nextNumber: () => {
    requireAuth();
    return db.nextNumber();
  },

  saveBill: b => {
    requireAuth();
    return db.saveBill(b);
  },

  bill: id => {
    requireAuth();
    return db.bill(id);
  },

  bills: f => {
    requireAuth();
    return db.bills(f);
  },

  customers: q => {
    requireAuth();
    return db.customers(q);
  },

  dashboard: () => {
    requireAuth();
    return db.dashboard();
  },

  reports: f => {
    requireAuth();
    return db.reports(f);
  },

  savePurchase: p => {
    requireAuth();
    return db.savePurchase(p);
  },

  purchases: f => {
    requireAuth();
    return db.purchases(f);
  },

  payPurchase: ([id, amount]) => {
    requireAuth();
    return db.payPurchase(id, amount);
  },

  cancelPurchase: id => {
    requireAuth();
    return db.cancelPurchase(id);
  },

  receive: ([id, amount]) => {
    requireAuth();
    return db.receive(id, amount);
  },

  cancel: id => {
    requireAuth();
    return db.cancel(id);
  },

  // ---- Printing ----

  print: id => withInvoice(id, wc =>
    new Promise((resolve, reject) => {
      wc.print(
        { silent: false, printBackground: true },
        (ok, reason) =>
          ok || /cancel/i.test(reason)
            ? resolve(ok)
            : reject(new Error('Printing failed: ' + reason))
      );
    })
  ),

  pdf: async id => {
    requireAuth();

    const bill = db.bill(id);

    const { filePath } = await dialog.showSaveDialog(win, {
      defaultPath: `Invoice_${bill.number}_${bill.date}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });

    if (!filePath) return false;

    fs.writeFileSync(
      filePath,
      await withInvoice(id, wc =>
        wc.printToPDF({
          pageSize: 'A4',
          printBackground: true
        })
      )
    );

    return filePath;
  },

  // ---- Backup & Restore ----

  backup: async () => {
    requireAuth();

    const { filePath } = await dialog.showSaveDialog(win, {
      defaultPath:
        `${currentUser.username}-backup-${new Date().toISOString().slice(0, 10)}.db`
    });

    if (!filePath) return false;

    fs.rmSync(filePath, { force: true });
    db.backup(filePath);

    return filePath;
  },

  restoreBackup: async () => {
    requireAuth();

    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Select a Backup Database File (.db)',
      defaultPath: backupsDir,
      properties: ['openFile'],
      filters: [
        { name: 'Database Backup', extensions: ['db'] }
      ]
    });

    if (canceled || !filePaths || !filePaths[0]) {
      return false;
    }

    const chosen = filePaths[0];

    if (!fs.existsSync(chosen)) {
      throw new Error('Backup file not found.');
    }

    const safety = path.join(
      backupsDir,
      `${currentUser.username}-before-restore-${Date.now()}.db`
    );

    db.backup(safety);
    db.close();

    fs.rmSync(dbFile + '-wal', { force: true });
    fs.rmSync(dbFile + '-shm', { force: true });

    fs.copyFileSync(chosen, dbFile);

    db = open(dbFile);
    applyServer();

    if (win) {
      win.setTitle(db.settings().shopName || 'JewelBill Pro');
    }

    return {
      restoredFrom: chosen,
      safetyBackup: safety
    };
  },

  openBackups: async () => {
    requireAuth();

    fs.mkdirSync(backupsDir, { recursive: true });
    await shell.openPath(backupsDir);

    return backupsDir;
  },

  dataInfo: () => {
    requireAuth();

    const files = fs.existsSync(backupsDir)
      ? fs.readdirSync(backupsDir).filter(f => f.endsWith('.db'))
      : [];

    return {
      dbFile,
      backupsDir,
      backupCount: files.length
    };
  }
};

// ---- Phone / Laptop Access over Shop Wi-Fi ----

const PORT = 3737;
const UI = path.join(__dirname, 'ui');

const WEB_ALLOWED = new Set([
  'settings',
  'nextNumber',
  'saveBill',
  'bill',
  'bills',
  'customers',
  'dashboard',
  'reports',
  'savePurchase',
  'purchases',
  'payPurchase',
  'cancelPurchase',
  'receive',
  'cancel'
]);

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png'
};

const digest = v =>
  crypto.createHash('sha256').update(String(v)).digest();

let server, fails = [];

function handle(req, res) {
  const send = (
    code,
    body,
    type = 'application/json'
  ) => {
    res.writeHead(code, {
      'content-type': type + '; charset=utf-8',
      'cache-control': 'no-store'
    });

    res.end(body);
  };

  const url = new URL(req.url, 'http://x');

  if (
    req.method === 'POST' &&
    url.pathname.startsWith('/api/')
  ) {
    if (!db) {
      return send(
        401,
        JSON.stringify({ error: 'Shop app is locked.' })
      );
    }

    const name = url.pathname.slice(5);
    const now = Date.now();

    fails = fails.filter(t => now - t < 60000);

    if (fails.length >= 10) {
      return send(429, '{}');
    }

    const pin = db.settings().phonePin;

    if (
      !crypto.timingSafeEqual(
        digest(req.headers['x-pin'] || ''),
        digest(pin)
      )
    ) {
      fails.push(now);
      return send(401, '{}');
    }

    let body = '';

    req.on('data', c => {
      body += c;

      if (body.length > 2e6) {
        req.destroy();
      }
    });

    req.on('end', async () => {
      try {
        if (!WEB_ALLOWED.has(name)) {
          throw new Error('Not available on the phone.');
        }

        let out = await actions[name](
          JSON.parse(body || '{}').arg
        );

        if (name === 'settings') {
          out = { ...out };
          delete out.phonePin;
          delete out.ownerPin;
        }

        send(200, JSON.stringify({ ok: out }));
      } catch (e) {
        send(200, JSON.stringify({ error: e.message }));
      }
    });

    return;
  }

  const file = path.join(
    UI,
    url.pathname === '/' ? 'index.html' : url.pathname
  );

  if (
    req.method !== 'GET' ||
    !file.startsWith(UI + path.sep) ||
    !TYPES[path.extname(file)] ||
    !fs.existsSync(file)
  ) {
    return send(404, 'Not found', 'text/plain');
  }

  send(
    200,
    fs.readFileSync(file),
    TYPES[path.extname(file)]
  );
}

function applyServer() {
  if (server) {
    server.close();
    server.closeAllConnections();
    server = null;
  }

  if (!db) return;

  const s = db.settings();

  if (
    s.phoneAccess !== '1' ||
    !/^\d{4,8}$/.test(s.phonePin)
  ) {
    return;
  }

  server = http.createServer(handle).listen(PORT, '0.0.0.0');

  server.on('error', e => {
    console.error('Phone access could not start:', e.message);
  });
}

// ---- Electron Startup ----

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(() => {
    dir = app.getPath('userData');
    backupsDir = path.join(dir, 'backups');

    fs.mkdirSync(backupsDir, { recursive: true });

    auth = openAuth(path.join(dir, 'auth.db'));

    ipcMain.handle('api', async (_e, name, arg) => {
      try {
        if (typeof name !== 'string' || !Object.hasOwn(actions, name)) {
          throw new Error('Unknown action.');
        }

        return { ok: await actions[name](arg) };
      } catch (e) {
        return { error: e.message };
      }
    });

    Menu.setApplicationMenu(null);

    win = new BrowserWindow({
      width: 1280,
      height: 820,
      minWidth: 960,
      minHeight: 640,
      title: 'JewelBill Pro',
      icon: path.join(__dirname, 'ui', 'icon.png'),
      webPreferences: {
        preload: path.join(__dirname, 'preload.js')
      }
    });

    win.maximize();
    win.loadFile(path.join(__dirname, 'ui', 'index.html'));

    app.on('second-instance', () => {
      if (win) {
        win.restore();
        win.focus();
      }
    });
  });
}

app.on('window-all-closed', () => {
  if (server) {
    server.close();
    server.closeAllConnections();
  }

  db?.close();
  auth?.close();

  app.quit();
});
