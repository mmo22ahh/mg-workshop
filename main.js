const { app, BrowserWindow, ipcMain, shell, Menu, dialog, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const server = require('./server.js');

const appData = process.env.DEMO_APP_DATA || app.getPath('appData');
const userDir = path.join(appData, 'Motakhassesoon');
app.setPath('userData', userDir);

(function migrate() {
  const f = path.join(userDir, 'garage-data.json');
  if (fs.existsSync(f)) return;
  for (const n of ['garage-manager', 'Garage Manager']) {
    const o = path.join(appData, n, 'garage-data.json');
    if (fs.existsSync(o)) {
      fs.mkdirSync(userDir, { recursive: true });
      fs.copyFileSync(o, f);
      break;
    }
  }
})();

let win = null;
let port = 3000;
let flush = () => {};
let httpSrv = null;
let connectionConfig = { mode: 'local', remoteUrl: '' };

const icon = path.join(__dirname, 'build', 'icon.png');
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

function normalizeRemoteUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch (_) {
    throw new Error('الرابط غير صالح — لازم يبدأ بـ http:// أو https://');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('الرابط لازم يبدأ بـ http:// أو https://');
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

function getConfigPath() {
  return path.join(userDir, 'device-config.json');
}

function loadConnectionConfig() {
  try {
    const p = getConfigPath();
    if (!fs.existsSync(p)) return { mode: 'local', remoteUrl: '' };
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    const mode = parsed.mode === 'remote' ? 'remote' : 'local';
    const remoteUrl = parsed.remoteUrl ? normalizeRemoteUrl(parsed.remoteUrl) : '';
    if (mode === 'remote' && !remoteUrl) return { mode: 'local', remoteUrl: '' };
    return { mode, remoteUrl };
  } catch (_) {
    return { mode: 'local', remoteUrl: '' };
  }
}

function saveConnectionConfig(cfg) {
  const clean = {
    mode: cfg.mode === 'remote' ? 'remote' : 'local',
    remoteUrl: cfg.remoteUrl ? normalizeRemoteUrl(cfg.remoteUrl) : '',
  };
  if (clean.mode === 'remote' && !clean.remoteUrl) {
    throw new Error('لازم تكتب رابط السيرفر الأونلاين');
  }
  fs.mkdirSync(userDir, { recursive: true });
  const p = getConfigPath();
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2), 'utf8');
  fs.renameSync(tmp, p);
  connectionConfig = clean;
  return clean;
}

function ensureLocalServer() {
  return new Promise((resolve) => {
    if (httpSrv && httpSrv.listening) {
      return resolve(port);
    }
    server.start(userDir, (p, persistNow, srv) => {
      port = p;
      flush = persistNow;
      httpSrv = srv;
      resolve(port);
    });
  });
}

function stopLocalServer() {
  try { flush(); } catch (_) {}
  flush = () => {};
  if (httpSrv) {
    try { httpSrv.close(); } catch (_) {}
    httpSrv = null;
  }
}

function probeHealthUrl(rawUrl) {
  return new Promise((resolve) => {
    let normalizedUrl = '';
    try {
      normalizedUrl = normalizeRemoteUrl(rawUrl);
    } catch (err) {
      resolve({ ok: false, error: err.message });
      return;
    }
    if (!normalizedUrl) {
      resolve({ ok: false, error: 'الرابط فاضي' });
      return;
    }
    const healthUrl = new URL('/api/health', `${normalizedUrl}/`);
    const client = healthUrl.protocol === 'https:' ? https : http;
    const req = client.get(healthUrl, { timeout: 6000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try {
          const json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (res.statusCode === 200 && json && json.ok) {
            resolve({ ok: true, normalizedUrl, rev: json.rev });
          } else {
            resolve({ ok: false, error: `السيرفر رد بحالة ${res.statusCode}` });
          }
        } catch (_) {
          resolve({ ok: false, error: 'الرابط لا يشير إلى سيرفر الورشة' });
        }
      });
    });
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, error: 'انتهت مهلة الاتصال بالسيرفر' });
    });
    req.on('error', () => {
      resolve({ ok: false, error: 'تعذر الوصول إلى السيرفر — تأكد من الرابط والإنترنت' });
    });
  });
}

async function loadActiveTarget() {
  if (!win) return;
  if (connectionConfig.mode === 'remote' && connectionConfig.remoteUrl) {
    stopLocalServer();
    try {
      await win.loadURL(`${connectionConfig.remoteUrl}/`);
    } catch (_) {
      // handled by did-fail-load
    }
  } else {
    const p = await ensureLocalServer();
    await win.loadURL(`http://127.0.0.1:${p}/`);
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    title: 'المتخصص',
    icon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  win.webContents.on('did-fail-load', (_e, code, _desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    if (connectionConfig.mode === 'remote' && validatedURL.startsWith('http')) {
      win.loadFile(path.join(__dirname, 'app', 'offline.html')).catch(() => {});
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|whatsapp|tel|mailto):/i.test(String(url || ''))) {
      shell.openExternal(String(url)).catch(() => {});
    }
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (ev, navUrl) => {
    try {
      const parsed = new URL(navUrl);
      if (parsed.hostname === 'wa.me' || parsed.hostname.endsWith('.whatsapp.com') || parsed.protocol === 'whatsapp:') {
        ev.preventDefault();
        shell.openExternal(navUrl).catch(() => {});
      }
    } catch (_) {}
  });
  loadActiveTarget().catch(() => {});
  win.on('closed', () => { win = null; });
}

ipcMain.on('db:reveal', () => shell.showItemInFolder(path.join(userDir, 'garage-data.json')));

app.whenReady().then(() => {
  if (process.platform === 'win32') {
    try { app.setAppUserModelId('com.almotakhassesoon.demo'); } catch (_) {}
  }
  if (process.platform === 'darwin' && app.dock) {
    try { app.dock.setIcon(icon); } catch (_) {}
  }

  ipcMain.handle('app:notify', (_e, title, body) => {
    try {
      if (!Notification || !Notification.isSupported()) return { ok: false };
      const n = new Notification({
        title: String(title || 'المتخصص'),
        body: String(body || ''),
        icon,
        silent: true,
      });
      n.on('click', () => {
        if (win) {
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
        }
      });
      n.show();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err && err.message };
    }
  });

  ipcMain.handle('app:openExternal', async (_e, rawUrl) => {
    try {
      const parsed = new URL(String(rawUrl || '').trim());
      if (!['https:', 'http:', 'whatsapp:', 'tel:'].includes(parsed.protocol)) {
        return { ok: false, error: 'unsupported_protocol' };
      }
      await shell.openExternal(parsed.toString());
      return { ok: true };
    } catch (err) {
      return { ok: false, error: (err && err.message) || 'open_external_failed' };
    }
  });

  ipcMain.handle('pdf:htmlToBase64', async (_e, html) => {
    let pw = null;
    try {
      pw = new BrowserWindow({
        show: false,
        width: 900,
        height: 1200,
        webPreferences: { contextIsolation: true, nodeIntegration: false },
      });
      const tmp = path.join(os.tmpdir(), 'almotakhasses-pdf-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.html');
      fs.writeFileSync(tmp, String(html || ''), 'utf8');
      try {
        await pw.loadFile(tmp);
        const buf = await pw.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { top: 0.3, bottom: 0.3, left: 0.3, right: 0.3 } });
        return { ok: true, base64: buf.toString('base64') };
      } finally {
        try { fs.unlinkSync(tmp); } catch (_) {}
      }
    } catch (err) {
      return { ok: false, error: (err && err.message) || 'pdf_error' };
    } finally {
      try { if (pw && !pw.isDestroyed()) pw.close(); } catch (_) {}
    }
  });

  connectionConfig = loadConnectionConfig();

  ipcMain.handle('connection:get', () => ({ ...connectionConfig }));
  ipcMain.handle('connection:test', (_e, rawUrl) => probeHealthUrl(rawUrl));
  ipcMain.handle('connection:set', async (_e, nextCfg) => {
    const saved = saveConnectionConfig(nextCfg || {});
    await loadActiveTarget();
    return saved;
  });
  ipcMain.handle('app:checkUpdates', async (_e, rawUrl) => {
    const srcUrl = String(rawUrl || connectionConfig.remoteUrl || '').trim();
    if (!srcUrl) return { ok: false, error: 'اكتب رابط السيرفر الأونلاين أولاً' };
    let normalizedUrl = '';
    try {
      normalizedUrl = normalizeRemoteUrl(srcUrl);
    } catch (err) {
      return { ok: false, error: err.message };
    }
    return new Promise((resolve) => {
      const bundleUrl = new URL('/api/app-bundle', `${normalizedUrl}/`);
      const client = bundleUrl.protocol === 'https:' ? https : http;
      const req = client.get(bundleUrl, { timeout: 15000 }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', async () => {
          try {
            const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (res.statusCode !== 200 || !data || !data.ok || !data.files || !data.files['index.html']) {
              return resolve({ ok: false, error: 'السيرفر لا يوفر حزمة تحديث صالحة' });
            }
            if (connectionConfig.mode === 'remote') {
              try {
                if (win && !win.isDestroyed()) {
                  await win.webContents.session.clearCache();
                }
              } catch (_) {}
              return resolve({ ok: true, updated: true, version: data.version, hash: data.hash });
            }
            const cur = server.computeAppBundle(path.join(userDir, 'app-updates'));
            if (cur.hash === data.hash) {
              return resolve({ ok: true, upToDate: true, version: data.version, hash: data.hash });
            }
            const updDir = path.join(userDir, 'app-updates');
            fs.mkdirSync(updDir, { recursive: true });
            Object.entries(data.files).forEach(([fname, content]) => {
              if (!/^[a-z0-9._-]+$/i.test(fname) || fname.includes('..')) return;
              const target = path.join(updDir, fname);
              fs.writeFileSync(target + '.tmp', String(content), 'utf8');
              fs.renameSync(target + '.tmp', target);
            });
            fs.writeFileSync(
              path.join(updDir, 'manifest.json'),
              JSON.stringify({ version: data.version, hash: data.hash, updatedAt: Date.now() }, null, 2),
              'utf8'
            );
            resolve({ ok: true, updated: true, version: data.version, hash: data.hash });
          } catch (e) {
            resolve({ ok: false, error: 'تعذر قراءة التحديث: ' + (e && e.message ? e.message : 'خطأ') });
          }
        });
      });
      req.on('timeout', () => {
        req.destroy();
        resolve({ ok: false, error: 'انتهت مهلة تحميل التحديث' });
      });
      req.on('error', () => resolve({ ok: false, error: 'تعذر الاتصال بسيرفر التحديثات' }));
    });
  });
  ipcMain.handle('app:resetUpdates', async () => {
    const updDir = path.join(userDir, 'app-updates');
    try {
      if (fs.existsSync(updDir)) fs.rmSync(updDir, { recursive: true, force: true });
      await loadActiveTarget();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
  ipcMain.handle('pdf:save', async (_e, defaultName, opts) => {
    if (!win) return { ok: false, error: 'لا توجد نافذة نشطة' };
    let targetPath = opts && opts.silentPath ? opts.silentPath : '';
    if (!targetPath) {
      const res = await dialog.showSaveDialog(win, {
        title: 'حفظ تقرير الجرد PDF',
        defaultPath: path.join(app.getPath('documents'), defaultName || 'audit-report.pdf'),
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (res.canceled || !res.filePath) return { ok: false, canceled: true };
      targetPath = res.filePath;
    }
    const pdfData = await win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.35, bottom: 0.35, left: 0.35, right: 0.35 },
    });
    fs.writeFileSync(targetPath, pdfData);
    return { ok: true, filePath: targetPath, size: pdfData.length };
  });
  ipcMain.handle('app:getPrinters', async () => {
    if (!win || win.isDestroyed()) return [];
    try {
      return await win.webContents.getPrintersAsync();
    } catch (_) {
      return [];
    }
  });
  ipcMain.handle('app:printHtml', async (_e, opts) => {
    const html = String((opts && opts.html) || '');
    if (!html) return { ok: false, error: 'empty_html' };
    const widthMm = +(opts && opts.widthMm) || 210;
    const heightMm = +(opts && opts.heightMm) || 0;
    const deviceName = String((opts && opts.deviceName) || '').trim();
    const silent = Boolean(opts && opts.silent && deviceName);
    const tmpPath = path.join(app.getPath('temp'), `motakhasses-print-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.html`);
    fs.writeFileSync(tmpPath, html, 'utf8');
    return new Promise((resolve) => {
      let done = false;
      const finish = (res) => {
        if (done) return;
        done = true;
        try { fs.unlinkSync(tmpPath); } catch (_) {}
        resolve(res);
      };
      const printW = widthMm === 80 ? 72 : widthMm;
      const pwin = new BrowserWindow({
        show: false,
        width: widthMm <= 100 ? Math.max(220, Math.round(printW * 3.7795275) + 12) : 840,
        height: widthMm <= 100 ? 120 : 700,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      pwin.on('closed', () => finish({ ok: false, error: 'window_closed' }));
      pwin.webContents.once('did-fail-load', (_ev, _c, desc) => {
        try { if (!pwin.isDestroyed()) pwin.close(); } catch (_) {}
        finish({ ok: false, error: desc || 'load_failed' });
      });
      pwin.webContents.once('did-finish-load', async () => {
        try {
          await pwin.webContents.executeJavaScript('document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()').catch(() => {});
          await new Promise((r) => setTimeout(r, 80));
          let pageSize = 'A4';
          if (widthMm <= 100) {
            const hPx = await pwin.webContents.executeJavaScript(
              '(() => { const iv = document.querySelector("#print .iv, .iv") || document.body; const r = iv.getBoundingClientRect().height || 0; return Math.ceil(Math.max(240, r, iv.scrollHeight || 0, document.body.scrollHeight || 0)); })()'
            );
            const hMm = heightMm > 0 ? heightMm : Math.max(90, Math.min(2400, Math.ceil(hPx * 0.264583) + 20));
            await pwin.webContents.insertCSS(`@page { size: ${printW}mm ${hMm}mm !important; margin: 1.5mm !important; }`).catch(() => {});
            pageSize = {
              width: Math.round(printW * 1000),
              height: Math.round(hMm * 1000),
            };
          } else if (widthMm === 148 && heightMm === 210) {
            pageSize = 'A5';
          }
          pwin.webContents.print(
            {
              silent,
              printBackground: true,
              deviceName,
              margins: { marginType: 'none' },
              pageSize,
            },
            (success, failureReason) => {
              try { if (!pwin.isDestroyed()) pwin.close(); } catch (_) {}
              finish({ ok: Boolean(success), error: failureReason || '' });
            }
          );
        } catch (err) {
          try { if (!pwin.isDestroyed()) pwin.close(); } catch (_) {}
          finish({ ok: false, error: (err && err.message) || 'print_failed' });
        }
      });
      pwin.loadFile(tmpPath).catch((err) => {
        try { if (!pwin.isDestroyed()) pwin.close(); } catch (_) {}
        finish({ ok: false, error: (err && err.message) || 'file_load_failed' });
      });
    });
  });

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { role: 'editMenu' },
    {
      label: 'السيرفر والربط',
      submenu: [
        {
          label: 'إعادة الاتصال',
          click: () => loadActiveTarget().catch(() => {}),
        },
        {
          label: 'الرجوع للوضع المحلي (الجهاز كسيرفر)',
          click: async () => {
            saveConnectionConfig({ mode: 'local', remoteUrl: connectionConfig.remoteUrl });
            await loadActiveTarget();
          },
        },
      ],
    },
    { role: 'viewMenu' },
  ]));

  createWindow();
  app.on('activate', () => { if (!win) createWindow(); });
});

app.on('before-quit', () => stopLocalServer());
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
