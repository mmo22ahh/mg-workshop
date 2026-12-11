const http = require('http');
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const Core = require('./app/core.js');
let _aiMod = null;
const getAiMod = () => _aiMod || (_aiMod = require('./app/assistant.js'));

const ROOT = path.join(__dirname, 'app');
const BUNDLE_FILES = ['index.html', 'core.js', 'assistant.js', 'xray.js', 'track.html', 'fonts.css', 'offline.html', 'offline.js', 'chaching-data.js', 'inv-logo-data.js'];
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.apk': 'application/vnd.android.package-archive',
  '.mp3': 'audio/mpeg',
};

function findApkFile() {
  const relApk = path.join(__dirname, 'releases', 'AlMotakhasses.apk');
  const distDir = path.join(__dirname, 'dist');
  try {
    if (fs.existsSync(distDir)) {
      const apks = fs
        .readdirSync(distDir)
        .filter((f) => /^AlMotakhasses-.*\.apk$/i.test(f))
        .map((f) => ({ f: path.join(distDir, f), m: fs.statSync(path.join(distDir, f)).mtimeMs }))
        .sort((a, b) => b.m - a.m);
      if (apks.length) return apks[0].f;
    }
  } catch (_) {}
  return fs.existsSync(relApk) ? relApk : null;
}

const SAMPLES = [
  { code: '1001', name: 'فلتر زيت', cat: 'فلاتر', cost: 60, price: 90, qty: 20, min: 5 },
  { code: '1002', name: 'زيت محرك 4 لتر', cat: 'زيوت', cost: 420, price: 520, qty: 10, min: 3 },
  { code: '1003', name: 'تيل فرامل أمامي', cat: 'فرامل', cost: 250, price: 350, qty: 6, min: 2 },
];

const normDig = (s) =>
  String(s || '')
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .trim();

const ips = () =>
  Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && (i.family === 'IPv4' || i.family === 4) && !i.internal)
    .map((i) => i.address);

function isLoopbackReq(req, allowLocalhostBypass) {
  if (!allowLocalhostBypass) return false;
  if (req.headers && (req.headers['x-forwarded-for'] || req.headers['forwarded'] || req.headers['x-real-ip'])) {
    return false;
  }
  const addr = req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : '';
  return /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(addr);
}

function readJsonBody(req, maxBytes = 12e6) {
  return new Promise((resolve, reject) => {
    let b = '';
    req.on('data', (d) => {
      b += d;
      if (b.length > maxBytes) {
        req.destroy();
        const err = new Error('payload too large');
        err.statusCode = 413;
        reject(err);
      }
    });
    req.on('end', () => {
      try {
        resolve(b ? JSON.parse(b) : {});
      } catch (_) {
        const err = new Error('bad request');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function resolveAppFile(relPath, overrideDir) {
  const cleanRel = String(relPath || '').replace(/^\/+/, '');
  if (overrideDir) {
    const ov = path.join(overrideDir, cleanRel);
    if (ov.startsWith(overrideDir) && fs.existsSync(ov)) return ov;
  }
  const base = path.join(ROOT, cleanRel);
  if (base.startsWith(ROOT) && fs.existsSync(base)) return base;
  return null;
}

function computeAppBundle(overrideDir) {
  let version = Core.APP_VERSION;
  if (overrideDir) {
    const mf = path.join(overrideDir, 'manifest.json');
    try {
      if (fs.existsSync(mf)) {
        const parsed = JSON.parse(fs.readFileSync(mf, 'utf8'));
        if (parsed && parsed.version) version = String(parsed.version);
      }
    } catch (_) {}
    const ovCore = path.join(overrideDir, 'core.js');
    try {
      if (fs.existsSync(ovCore)) {
        const m = fs.readFileSync(ovCore, 'utf8').match(/APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
        if (m && m[1]) version = m[1];
      }
    } catch (_) {}
  }
  const files = {};
  const hash = crypto.createHash('sha256');
  hash.update(version + '\n');
  for (const name of BUNDLE_FILES) {
    const fp = resolveAppFile(name, overrideDir);
    if (!fp) continue;
    const txt = fs.readFileSync(fp, 'utf8');
    files[name] = txt;
    hash.update(name + '\n' + txt + '\n--END--\n');
  }
  return {
    appName: Core.APP_NAME,
    version,
    hash: hash.digest('hex').slice(0, 16),
    files,
  };
}

function buildAiContext(S) {
  return getAiMod().buildSnapshot(S);
}

function buildAiPrompt(context, question) {
  return [
    getAiMod().buildAiSystemPrompt(context),
    '',
    'سؤال المستخدم:',
    question || 'إيه القطعة أو البيانات اللي في الصورة دي؟ واتسحب منها كام وفاضل كام؟',
  ].join('\n');
}

function httpsPostJson(urlStr, headers, payloadObj, timeoutMs = 25000) {
  const payload = JSON.stringify(payloadObj);
  return new Promise((resolve, reject) => {
    const req = https.request(
      urlStr,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          ...headers,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (res.statusCode < 200 || res.statusCode >= 300) {
              const err = new Error(data?.error?.message || `AI API error (${res.statusCode})`);
              err.statusCode = res.statusCode;
              reject(err);
              return;
            }
            resolve(data);
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      const err = new Error('انتهت مهلة الاتصال بالذكاء الاصطناعي');
      err.statusCode = 504;
      reject(err);
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function fetchAvailableGeminiModels(apiKey) {
  return new Promise((resolve) => {
    const req = https.get(
      'https://generativelanguage.googleapis.com/v1beta/models',
      { headers: { 'x-goog-api-key': apiKey }, timeout: 10000 },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            if (res.statusCode !== 200) return resolve([]);
            const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const ids = (data.models || [])
              .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
              .map((m) => String(m.name || '').replace(/^models\//, ''))
              .filter((id) => id && id.includes('gemini') && !/tts|live|embedding|imagen|veo|audio|robotics/i.test(id));
            ids.sort((a, b) => {
              const score = (id) => (id === 'gemini-3.8-flash' ? 100 : 0) + (id.includes('flash') ? 40 : 0) + (id.includes('lite') ? -5 : 0) + (id.includes('3.8') ? 20 : id.includes('3.') ? 15 : 10);
              return score(b) - score(a);
            });
            resolve(ids);
          } catch (_) {
            resolve([]);
          }
        });
      }
    );
    req.on('timeout', () => { req.destroy(); resolve([]); });
    req.on('error', () => resolve([]));
  });
}

async function callGemini({ apiKey, modelOverride, systemText, history, questionText, promptText, imageBase64, mimeType }) {
  const contents = [];
  if (Array.isArray(history)) {
    history.forEach((h) => {
      const txt = String((h && h.text) || '').trim();
      if (!txt) return;
      contents.push({ role: h.role === 'user' ? 'user' : 'model', parts: [{ text: txt.slice(0, 1500) }] });
    });
  }
  const userParts = [{ text: systemText ? (questionText || 'حلّل الصورة أو البيانات دي.') : promptText }];
  if (imageBase64 && mimeType) {
    userParts.push({ inline_data: { mime_type: mimeType, data: imageBase64 } });
  }
  contents.push({ role: 'user', parts: userParts });
  const body = {
    ...(systemText ? { system_instruction: { parts: [{ text: systemText }] } } : {}),
    contents,
    generationConfig: { temperature: 0.3, maxOutputTokens: 2048 },
  };
  const primary = String(modelOverride || process.env.GEMINI_MODEL || 'gemini-3.8-flash').trim();
  let lastErr = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const data = await httpsPostJson(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(primary)}:generateContent`,
        { 'x-goog-api-key': apiKey },
        body
      );
      const txt = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
      return txt || 'لم أتمكن من تكوين إجابة حالياً.';
    } catch (err) {
      lastErr = err;
      const msg = String(err.message || '').toLowerCase();
      const isTransient = err.statusCode === 503 || err.statusCode === 429 || err.statusCode === 500 || /high demand|overloaded|temporarily|try again|unavailable/.test(msg);
      if (!isTransient) break;
      await new Promise((r) => setTimeout(r, 700));
    }
  }

  const discovered = await fetchAvailableGeminiModels(apiKey);
  for (const modelName of discovered.filter((id) => id !== primary).slice(0, 3)) {
    try {
      const data = await httpsPostJson(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`,
        { 'x-goog-api-key': apiKey },
        body
      );
      const txt = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
      return txt || 'لم أتمكن من تكوين إجابة حالياً.';
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('تعذر الاتصال بـ Gemini حالياً');
}

async function callOpenAiCompatible({ url, apiKey, model, systemText, history, questionText, promptText, imageBase64, mimeType }) {
  const messages = [];
  if (systemText) messages.push({ role: 'system', content: systemText });
  if (Array.isArray(history)) {
    history.forEach((h) => {
      const txt = String((h && h.text) || '').trim();
      if (!txt) return;
      messages.push({ role: h.role === 'user' ? 'user' : 'assistant', content: txt.slice(0, 1500) });
    });
  }
  const content = [{ type: 'text', text: systemText ? (questionText || 'حلّل الصورة أو البيانات دي.') : promptText }];
  if (imageBase64 && mimeType) {
    content.push({
      type: 'image_url',
      image_url: { url: `data:${mimeType};base64,${imageBase64}` },
    });
  }
  messages.push({ role: 'user', content });
  const data = await httpsPostJson(
    url,
    { Authorization: `Bearer ${apiKey}` },
    { model, messages, temperature: 0.3, max_tokens: 2048 }
  );
  return (data?.choices?.[0]?.message?.content || '').trim() || 'لم أتمكن من تكوين إجابة حالياً.';
}

function getAiConfig(S) {
  const ai = S.set?.ai || {};
  const geminiKey = String(process.env.GEMINI_API_KEY || ai.geminiKey || '').trim();
  const openaiKey = String(process.env.OPENAI_API_KEY || ai.openaiKey || '').trim();
  const openrouterKey = String(process.env.OPENROUTER_API_KEY || ai.openrouterKey || '').trim();
  let provider = String(ai.provider || '').trim();
  if (!provider) {
    if (openaiKey) provider = 'openai';
    else if (openrouterKey) provider = 'openrouter';
    else provider = 'gemini';
  }
  return {
    provider,
    geminiKey,
    openaiKey,
    openrouterKey,
    model: String(ai.model || '').trim(),
  };
}

function start(dir, cb, startPort, options = {}) {
  const {
    allowLocalhostBypass = true,
    host = '0.0.0.0',
    endPort = 3010,
    defaultPin = process.env.WORKSHOP_PIN || '',
    defaultMasterPin = process.env.MASTER_DELETE_PIN || '5555',
    overrideDir = path.join(dir, 'app-updates'),
    databaseUrl = process.env.DATABASE_URL || '',
  } = options;

  let pgPool = null;
  let pgWriteChain = Promise.resolve();
  const pgSaveKv = (k, val) => {
    if (!pgPool) return;
    const payload = JSON.stringify(val);
    pgWriteChain = pgWriteChain
      .then(() =>
        pgPool.query(
          'INSERT INTO workshop_kv (k, v, updated_at) VALUES ($1, $2::jsonb, NOW()) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v, updated_at = NOW()',
          [k, payload]
        )
      )
      .catch((err) => console.error('PG save error (' + k + '):', err && err.message ? err.message : err));
  };

  const file = path.join(dir, 'garage-data.json');
  const secFile = path.join(dir, 'server-secrets.json');
  let S,
    rev = 1,
    timer = null,
    port = startPort || 3000;
  let secrets = { pin: '', masterPin: String(defaultMasterPin || '5555').trim(), geminiKey: '', openaiKey: '', openrouterKey: '' };
  try {
    const loadedSec = JSON.parse(fs.readFileSync(secFile, 'utf8'));
    secrets = Object.assign(secrets, loadedSec);
    if (!secrets.masterPin) secrets.masterPin = String(defaultMasterPin || '5555').trim();
  } catch (_) {}
  const saveSecrets = () => {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(secFile + '.tmp', JSON.stringify(secrets, null, 2));
      fs.renameSync(secFile + '.tmp', secFile);
    } catch (x) {
      console.error(x);
    }
    pgSaveKv('secrets', secrets);
  };
  try {
    S = Core.norm(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (_) {
    S = Core.norm({});
  }

  let migratedSec = !fs.existsSync(secFile);
  if (S.set.pin) {
    secrets.pin = normDig(S.set.pin);
    S.set.pin = '';
    migratedSec = true;
  }
  if (S.set.masterPin) {
    secrets.masterPin = normDig(S.set.masterPin);
    S.set.masterPin = '';
    migratedSec = true;
  }
  if (S.set.ai && S.set.ai.geminiKey) {
    secrets.geminiKey = String(S.set.ai.geminiKey).trim();
    S.set.ai.geminiKey = '';
    migratedSec = true;
  }
  if (S.set.ai && S.set.ai.openaiKey) {
    secrets.openaiKey = String(S.set.ai.openaiKey).trim();
    S.set.ai.openaiKey = '';
    migratedSec = true;
  }
  if (S.set.ai && S.set.ai.openrouterKey) {
    secrets.openrouterKey = String(S.set.ai.openrouterKey).trim();
    S.set.ai.openrouterKey = '';
    migratedSec = true;
  }
  if (defaultPin && !secrets.pin) {
    secrets.pin = normDig(defaultPin);
    migratedSec = true;
  }
  if (migratedSec) saveSecrets();

  const stateWithSecretsForAi = () => {
    const c = Core.clone(S);
    c.set = c.set || {};
    c.set.ai = Object.assign({}, c.set.ai || {}, {
      geminiKey: secrets.geminiKey,
      openaiKey: secrets.openaiKey,
      openrouterKey: secrets.openrouterKey,
    });
    return c;
  };

  const publicState = (st) => {
    const out = Core.clone(st);
    out.set = out.set || {};
    out.set.pin = '';
    out.set.pinSet = Boolean(secrets.pin);
    out.set.masterPin = '';
    out.set.masterPinSet = Boolean(secrets.masterPin);
    out.set.ai = Object.assign({}, out.set.ai || {}, {
      geminiKey: '',
      openaiKey: '',
      openrouterKey: '',
      geminiKeySet: Boolean(secrets.geminiKey),
      openaiKeySet: Boolean(secrets.openaiKey),
      openrouterKeySet: Boolean(secrets.openrouterKey),
    });
    return out;
  };

  const persistNow = () => {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const j = JSON.stringify(S);
      fs.writeFileSync(file + '.tmp', j);
      fs.renameSync(file + '.tmp', file);
      const b = path.join(dir, 'backups');
      fs.mkdirSync(b, { recursive: true });
      fs.writeFileSync(path.join(b, 'garage-' + new Date().toISOString().slice(0, 10) + '.json'), j);
      fs.readdirSync(b).sort().slice(0, -30).forEach((f) => fs.unlinkSync(path.join(b, f)));
    } catch (x) {
      console.error(x);
    }
    pgSaveKv('state', S);
  };
  if (!databaseUrl) persistNow();

  const persist = () => {
    clearTimeout(timer);
    timer = setTimeout(persistNow, 300);
  };

  const ZK = ['engine', 'brakes', 'susp', 'elec', 'ac', 'body'];
  function trackInfo(t) {
    const j = t && S.jobs.find((x) => x.tk && x.tk === t);
    if (!j) return null;
    const L = S.jl.filter((l) => l.jobId === j.id);
    const Z = {};
    ZK.forEach((z) => {
      const has = L.some((l) => l.zone === z && l.appr !== 'no');
      Z[z] = !has ? 'idle' : (j.zd && j.zd[z]) || j.ready || j.status === 'done' ? 'done' : 'work';
    });
    const bay = (S.set.bays || []).find((x) => x.id === j.bay);
    const stage = j.status === 'done' || j.ready ? 3 : L.length ? 2 : j.bay ? 1 : 0;
    const showPrices = !!j.showPrices;
    const pick = (l) => (showPrices
      ? { id: l.id, name: l.name, qty: l.qty, price: l.price, zone: l.zone || '' }
      : { id: l.id, name: l.name, qty: l.qty, zone: l.zone || '' });
    const inv = j.status === 'done' ? (S.invs || []).find((i) => i.jobId === j.id) : null;
    const review = (S.reviews || []).find((r) => r.jobId === j.id || (j.tk && r.tk === j.tk)) || null;
    return {
      shop: { name: S.set.shop, phone: S.set.phone },
      job: { plate: j.plate, car: j.car, tech: j.tech || '', ready: !!j.ready, done: j.status === 'done', created: j.created, bay: bay ? bay.name : '' },
      showPrices,
      zones: Z,
      stage,
      items: L.filter((l) => l.appr !== 'pending' && l.appr !== 'no').map(pick),
      pend: L.filter((l) => l.appr === 'pending').map(pick),
      inv: inv ? { no: inv.no, date: inv.date, disc: +inv.disc || 0, tax: +inv.tax || 0, total: Core.invNet(inv), paid: +inv.paid || 0, method: inv.method || 'كاش', next: (S.set && S.set.inv && S.set.inv.next) || '' } : null,
      review: review ? { rating: review.rating, comment: review.comment || '', date: review.date } : null,
    };
  }

  let printQueue = [];
  let lastPrintRelayAt = 0;
  let lastPrintRelayName = '';

  const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-pin, x-master-pin',
  };

  const send = (res, code, obj) => {
    res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, CORS));
    res.end(JSON.stringify(obj));
  };

  async function api(req, res, u) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS);
      return res.end();
    }
    if (u.pathname === '/api/health' && req.method === 'GET') {
      const bundleMeta = computeAppBundle(overrideDir);
      return send(res, 200, { ok: true, rev, version: bundleMeta.version, hash: bundleMeta.hash, storage: pgPool ? 'postgres' : 'file' });
    }
    if (u.pathname === '/api/app-version' && req.method === 'GET') {
      const b = computeAppBundle(overrideDir);
      return send(res, 200, { ok: true, appName: b.appName, version: b.version, hash: b.hash });
    }
    if (u.pathname === '/api/app-bundle' && req.method === 'GET') {
      const b = computeAppBundle(overrideDir);
      return send(res, 200, { ok: true, ...b });
    }

    // ---- تتبع العميل (بدون رقم سري، بالتوكن الخاص بالعربية فقط) ----
    if (u.pathname === '/api/track' && req.method === 'GET') {
      const r = trackInfo(u.searchParams.get('t'));
      return r ? send(res, 200, r) : send(res, 404, { error: 'not found' });
    }
    if (u.pathname === '/api/track/decide' && req.method === 'POST') {
      try {
        const { t, lid, d } = await readJsonBody(req, 1e5);
        const j = t && S.jobs.find((x) => x.tk === t);
        const l = j && S.jl.find((x) => x.id === lid && x.jobId === j.id && x.appr === 'pending');
        if (!l || (d !== 'ok' && d !== 'no')) return send(res, 400, { error: 'bad request' });
        l.appr = d;
        l.apprAt = Date.now();
        l.apprBy = 'customer';
        if (d === 'no' && l.t === 'p' && l.code && !l.partnerId && !l.noStock) {
          const p = S.parts.find((x) => x.code === l.code);
          if (p) p.qty = (+p.qty || 0) + (+l.qty || 0);
        }
        rev++;
        persist();
        return send(res, 200, trackInfo(t));
      } catch (err) {
        return send(res, err.statusCode || 400, { error: 'bad request' });
      }
    }
    if (u.pathname === '/api/track/feedback' && req.method === 'POST') {
      try {
        const { t, rating, comment } = await readJsonBody(req, 1e5);
        const j = t && S.jobs.find((x) => x.tk === t);
        const rt = Math.round(+rating || 0);
        if (!j || rt < 1 || rt > 5) return send(res, 400, { error: 'bad request' });
        const inv = (S.invs || []).find((i) => i.jobId === j.id);
        const cm = String(comment || '').trim().slice(0, 400);
        S.reviews = S.reviews || [];
        const id = 'rev_' + j.id;
        const rec = {
          id,
          jobId: j.id,
          tk: t,
          invId: inv ? inv.id : '',
          invNo: inv ? inv.no : 0,
          plate: j.plate || '',
          car: j.car || '',
          cust: j.name || (inv && inv.c && inv.c.name) || '',
          tech: j.tech || (inv && inv.c && inv.c.tech) || '',
          eid: (inv && inv.eid) || '',
          rating: rt,
          comment: cm,
          date: Date.now(),
        };
        const idx = S.reviews.findIndex((r) => r.id === id);
        if (idx >= 0) S.reviews[idx] = rec;
        else S.reviews.unshift(rec);
        rev++;
        persist();
        return send(res, 200, trackInfo(t));
      } catch (err) {
        return send(res, err.statusCode || 400, { error: 'bad request' });
      }
    }

    // ---- شاشة صالة انتظار العملاء (بدون أسعار أو بيانات مالية أو أرقام عملاء) ----
    if (u.pathname === '/api/board' && req.method === 'GET') {
      const bays = ((S.set && S.set.bays) || []).map((b) => ({ id: b.id, name: b.name || '' }));
      const bayMap = new Map(bays.map((b) => [b.id, b.name]));
      const jobs = (S.jobs || [])
        .filter((j) => j.status === 'open')
        .map((j) => ({
          id: j.id,
          car: j.car || 'سيارة',
          plate: j.plate || '',
          col: j.col || '#b9bec5',
          bay: j.bay || '',
          bayName: bayMap.get(j.bay) || '',
          ready: !!j.ready,
          pct: j.ready ? 100 : Math.min(99, Math.max(0, Math.round(+j.pct || 0))),
          created: +j.created || Date.now(),
        }));
      return send(res, 200, {
        ok: true,
        shop: (S.set && S.set.shop) || Core.APP_NAME,
        bays,
        jobs,
        updatedAt: Date.now(),
      });
    }

    const loop = isLoopbackReq(req, allowLocalhostBypass);
    if (secrets.pin && !loop && normDig(req.headers['x-pin']) !== secrets.pin) {
      return send(res, 401, { error: 'pin' });
    }

    if (u.pathname === '/api/info') {
      return send(res, 200, { port, ips: ips() });
    }

    if (u.pathname === '/api/print-job' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 2e6);
        const html = String((body && body.html) || '');
        if (!html) return send(res, 400, { ok: false, error: 'empty_html' });
        const now = Date.now();
        printQueue = printQueue.filter((j) => now - j.createdAt < 5 * 60 * 1000).slice(-25);
        const id = now.toString(36) + Math.random().toString(36).slice(2, 6);
        printQueue.push({
          id,
          html,
          title: String((body && body.title) || 'فاتورة المتخصص'),
          widthMm: +(body && body.widthMm) || 80,
          heightMm: +(body && body.heightMm) || 0,
          from: String((body && body.from) || ''),
          createdAt: now,
          status: 'pending',
        });
        return send(res, 200, {
          ok: true,
          id,
          online: now - lastPrintRelayAt < 15000,
          printerName: lastPrintRelayName,
        });
      } catch (err) {
        return send(res, err.statusCode || 400, { ok: false, error: 'bad request' });
      }
    }

    if (u.pathname === '/api/print-jobs' && req.method === 'GET') {
      const now = Date.now();
      printQueue = printQueue.filter((j) => now - j.createdAt < 5 * 60 * 1000);
      const isPoll = u.searchParams.get('poll') === '1';
      const claim = u.searchParams.get('claim') === '1';
      if (isPoll) {
        lastPrintRelayAt = now;
        const pName = String(u.searchParams.get('printer') || '').trim();
        if (pName) lastPrintRelayName = pName;
      }
      const pending = printQueue.filter((j) => j.status === 'pending');
      const jobs = isPoll
        ? pending.map((j) => {
            if (claim) j.status = 'printing';
            return j;
          })
        : [];
      return send(res, 200, {
        ok: true,
        online: now - lastPrintRelayAt < 15000,
        printerName: lastPrintRelayName,
        pendingCount: pending.length,
        jobs,
      });
    }

    if (u.pathname === '/api/print-jobs/ack' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 1e4);
        const id = String((body && body.id) || '');
        printQueue = printQueue.filter((j) => j.id !== id);
        return send(res, 200, { ok: true });
      } catch (err) {
        return send(res, err.statusCode || 400, { ok: false, error: 'bad request' });
      }
    }

    if (u.pathname === '/api/master/verify' && req.method === 'POST') {
      try {
        const { pin } = await readJsonBody(req, 1e4);
        if (normDig(pin) !== secrets.masterPin) {
          return send(res, 403, { ok: false, error: 'كود الحذف الخاص غير صحيح' });
        }
        return send(res, 200, { ok: true });
      } catch (err) {
        return send(res, err.statusCode || 400, { ok: false, error: 'bad request' });
      }
    }

    if (u.pathname === '/api/master/change' && req.method === 'POST') {
      try {
        const { oldPin, newPin } = await readJsonBody(req, 1e4);
        if (normDig(oldPin) !== secrets.masterPin) {
          return send(res, 403, { ok: false, error: 'الكود الخاص الحالي غير صحيح' });
        }
        const cleanNew = normDig(newPin);
        if (!cleanNew || cleanNew.length < 4) {
          return send(res, 400, { ok: false, error: 'الكود الجديد لازم يكون 4 أرقام على الأقل' });
        }
        secrets.masterPin = cleanNew;
        saveSecrets();
        return send(res, 200, { ok: true });
      } catch (err) {
        return send(res, err.statusCode || 400, { ok: false, error: 'bad request' });
      }
    }

    if (u.pathname === '/api/admin/reset' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 1e4);
        const pin = normDig(req.headers['x-master-pin'] || body.pin || '');
        if (pin !== secrets.masterPin) {
          return send(res, 403, { ok: false, error: 'كود المالك الخاص غير صحيح' });
        }
        S.seq = 1;
        S.invs = [];
        S.jobs = [];
        S.jl = [];
        S.exp = [];
        S.cash = [];
        S.shifts = [];
        S.quotes = [];
        S.pays = [];
        S.att = [];
        S.partPays = [];
        S.pur = [];
        S.supPays = [];
        S.deletedInvs = [];
        S.reviews = [];
        if (!body.keepParts) {
          S.parts = [];
          S.sup = [];
        }
        if (!body.keepCust) S.cust = [];
        S.audit = [
          {
            id: Date.now().toString(36),
            date: Date.now(),
            user: 'المدير العام',
            role: 'admin',
            action: 'تصفير بيانات التجربة',
            detail: body.keepParts ? 'مسح الفواتير والحركات مع الإبقاء على الأصناف والإدارة' : 'البدء من الصفر مع الإبقاء على المديرين والإعدادات',
          },
        ];
        rev++;
        persistNow();
        return send(res, 200, { ok: true, rev, state: publicState(S) });
      } catch (err) {
        return send(res, err.statusCode || 400, { ok: false, error: 'bad request' });
      }
    }

    if (u.pathname === '/api/admin/keep-day' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 1e4);
        const pin = normDig(req.headers['x-master-pin'] || body.pin || '');
        if (pin !== secrets.masterPin) {
          return send(res, 403, { error: 'كود المالك الخاص غير صحيح' });
        }
        const dk = String((body && (body.dateKey || body.dk)) || '').trim();
        const mode = body && body.mode === 'from' ? 'from' : 'exact';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dk)) {
          return send(res, 400, { error: 'تاريخ غير صالح (YYYY-MM-DD)' });
        }
        try {
          const b = path.join(dir, 'backups');
          fs.mkdirSync(b, { recursive: true });
          fs.writeFileSync(path.join(b, 'garage-pre-keepday-' + Core.ymd() + '.json'), JSON.stringify(S));
        } catch (_) {}
        const recKey = (rec, tsFallback) => {
          if (!rec) return '';
          if (rec.dateKey && /^\d{4}-\d{2}-\d{2}$/.test(String(rec.dateKey))) return String(rec.dateKey);
          const idMatch = rec.id ? String(rec.id).match(/(\d{4}-\d{2}-\d{2})$/) : null;
          if (idMatch) return idMatch[1];
          return tsFallback ? Core.ymd(tsFallback) : '';
        };
        const keepMatch = (rec, tsFallback) => {
          const rk = recKey(rec, tsFallback);
          if (!rk) return false;
          return mode === 'from' ? rk >= dk : rk === dk;
        };
        S.invs = (S.invs || []).filter((i) => keepMatch(i, i.date));
        S.seq = Math.max(1, ...S.invs.map((x) => (+x.no || 0) + 1));
        const keptInvJobIds = new Set(S.invs.map((i) => i.jobId).filter(Boolean));
        S.jobs = (S.jobs || []).filter((j) => keptInvJobIds.has(j.id) || (mode === 'from' && keepMatch(j, j.created)));
        const keptJobIds = new Set(S.jobs.map((j) => j.id));
        S.jl = (S.jl || []).filter((l) => keptJobIds.has(l.jobId));
        const keptCustIds = new Set(S.invs.map((i) => i.cid).filter(Boolean));
        const keptPhones = new Set(
          [...S.invs.map((i) => normDig(i.c && i.c.phone)), ...S.jobs.map((j) => normDig(j.phone))].filter(Boolean)
        );
        const keptPlates = new Set(
          [...S.invs.map((i) => String((i.c && i.c.plate) || '').trim()), ...S.jobs.map((j) => String(j.plate || '').trim())].filter(Boolean)
        );
        S.exp = (S.exp || []).filter((x) => keepMatch(x, x.date));
        S.pays = (S.pays || []).filter((x) => keepMatch(x, x.date));
        S.cash = (S.cash || []).filter((x) => keepMatch(x, x.date));
        S.shifts = (S.shifts || []).filter((x) => keepMatch(x, x.openedAt || x.date));
        S.partPays = (S.partPays || []).filter((x) => keepMatch(x, x.date));
        S.pur = (S.pur || []).filter((x) => keepMatch(x, x.date));
        S.supPays = (S.supPays || []).filter((x) => keepMatch(x, x.date));
        S.att = (S.att || []).filter((x) => keepMatch(x, x.ts));
        S.reviews = (S.reviews || []).filter((x) => keepMatch(x, x.date) || (x.jobId && keptJobIds.has(x.jobId)));
        S.quotes = mode === 'from' ? (S.quotes || []).filter((q) => keepMatch(q, q.date)) : [];
        S.deletedInvs = mode === 'from' ? (S.deletedInvs || []).filter((x) => keepMatch(x, x.deletedAt || x.date)) : [];
        if (body.keepParts === false) S.parts = [];
        if (!body.keepCust) {
          S.cust = (S.cust || []).filter(
            (c) => keptCustIds.has(c.id) || (c.phone && keptPhones.has(normDig(c.phone))) || (c.plate && keptPlates.has(String(c.plate).trim()))
          );
        }
        S.audit = [
          {
            id: Date.now().toString(36),
            date: Date.now(),
            user: 'المدير العام',
            role: 'admin',
            action: mode === 'from' ? 'مسح ما قبل تاريخ محدد' : 'مسح التجارب والإبقاء على يوم',
            detail:
              (mode === 'from' ? 'تم مسح كل البيانات قبل ' + dk + ' والإبقاء من ' + dk + ' حتى الآن (' : 'تم مسح جميع التجارب والإبقاء على يوم ' + dk + ' فقط (') +
              S.invs.length +
              ' فاتورة)',
          },
        ];
        rev++;
        persistNow();
        return send(res, 200, { ok: true, rev, state: publicState(S) });
      } catch (err) {
        return send(res, err.statusCode || 400, { ok: false, error: 'bad request' });
      }
    }

    if (u.pathname === '/api/drive/upload' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 15e6);
        const rawUrl = String((body && body.webhookUrl) || (S.set && S.set.driveUrl) || '').trim();
        let parsed;
        try { parsed = new URL(rawUrl); } catch (_) { return send(res, 400, { ok: false, error: 'رابط Google Drive غير صحيح' }); }
        if (parsed.protocol !== 'https:' || !/^script\.(google|googleusercontent)\.com$/i.test(parsed.hostname)) {
          return send(res, 400, { ok: false, error: 'الرابط لازم يكون من script.google.com فقط' });
        }
        const payload = JSON.stringify({
          ping: !!body.ping,
          folderRoot: String(body.folderRoot || (S.set && S.set.driveFolder) || 'فواتير'),
          dateKey: String(body.dateKey || ''),
          fileName: String(body.fileName || ''),
          pdfBase64: body.pdfBase64 ? String(body.pdfBase64) : '',
          html: body.html ? String(body.html) : '',
        });
        const sendGas = (targetUrl, method, dataStr, redirectsLeft = 4) =>
          new Promise((resolve, reject) => {
            const u2 = new URL(targetUrl);
            const opts = {
              hostname: u2.hostname,
              port: u2.port || 443,
              path: u2.pathname + u2.search,
              method,
              timeout: 25000,
              headers: method === 'POST'
                ? { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(dataStr) }
                : {},
            };
            const r2 = https.request(opts, (resp) => {
              if ([301, 302, 303, 307, 308].includes(resp.statusCode) && resp.headers.location && redirectsLeft > 0) {
                resp.resume();
                const nextUrl = new URL(resp.headers.location, targetUrl).toString();
                return resolve(sendGas(nextUrl, 'GET', '', redirectsLeft - 1));
              }
              const chunks = [];
              resp.on('data', (c) => chunks.push(c));
              resp.on('end', () => resolve({ status: resp.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
            });
            r2.on('timeout', () => { r2.destroy(); reject(new Error('انتهت مهلة الاتصال بـ Google Drive')); });
            r2.on('error', reject);
            if (method === 'POST') r2.write(dataStr);
            r2.end();
          });
        const out = await sendGas(parsed.toString(), 'POST', payload);
        let json = null;
        try { json = JSON.parse(out.text); } catch (_) {}
        if (json && json.ok) return send(res, 200, json);
        return send(res, 502, { ok: false, error: (json && json.error) || ('Google Drive رد بحالة ' + out.status) });
      } catch (err) {
        return send(res, err.statusCode || 500, { ok: false, error: (err && err.message) || 'تعذر الرفع إلى Google Drive' });
      }
    }

    if (u.pathname === '/api/backups' && req.method === 'GET') {
      const b = path.join(dir, 'backups');
      let backups = [];
      try {
        if (fs.existsSync(b)) {
          backups = fs
            .readdirSync(b)
            .filter((f) => /^garage-\d{4}-\d{2}-\d{2}\.json$/.test(f))
            .sort()
            .reverse()
            .slice(0, 30)
            .map((f) => {
              const st = fs.statSync(path.join(b, f));
              return { file: f, date: f.slice(7, 17), size: st.size };
            });
        }
      } catch (_) {}
      return send(res, 200, { ok: true, backups });
    }

    if (u.pathname === '/api/backups/restore' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 1e4);
        const pin = normDig(req.headers['x-master-pin'] || body.pin || '');
        if (pin !== secrets.masterPin) {
          return send(res, 403, { ok: false, error: 'كود المدير الخاص غير صحيح' });
        }
        const fname = String(body.file || '').trim();
        if (!/^garage-\d{4}-\d{2}-\d{2}\.json$/.test(fname)) {
          return send(res, 400, { ok: false, error: 'اسم ملف النسخة غير صالح' });
        }
        const fp = path.join(dir, 'backups', fname);
        if (!fs.existsSync(fp)) {
          return send(res, 404, { ok: false, error: 'ملف النسخة غير موجود' });
        }
        S = Core.norm(JSON.parse(fs.readFileSync(fp, 'utf8')));
        S.audit = Array.isArray(S.audit) ? S.audit : [];
        S.audit.unshift({
          id: Date.now().toString(36),
          date: Date.now(),
          user: 'المدير العام',
          role: 'admin',
          action: 'استعادة نسخة تلقائية',
          detail: 'استرجاع نسخة تاريخ ' + fname.slice(7, 17),
        });
        rev++;
        persistNow();
        return send(res, 200, { ok: true, rev, state: publicState(S) });
      } catch (err) {
        return send(res, err.statusCode || 400, { ok: false, error: 'تعذر استرجاع النسخة' });
      }
    }

    if (u.pathname === '/api/state' && req.method === 'GET') {
      return send(res, 200, +u.searchParams.get('rev') === rev ? { same: true, rev } : { rev, state: publicState(S) });
    }

    if (u.pathname === '/api/ops' && req.method === 'POST') {
      try {
        const { ops } = await readJsonBody(req, 8e6);
        const masterHdr = normDig(req.headers['x-master-pin'] || '');
        const needsMaster = (ops || []).some((o) => {
          if (!o) return false;
          if (o.c === 'invs' && o.op === 'del') return true;
          if (o.c === 'audit' && o.op === 'del') return true;
          if (o.c === 'cash' && o.op === 'del') {
            const ex = (S.cash || []).find((x) => x.id === o.id);
            if (ex && ex.kind === 'close') return true;
          }
          if (o.c === 'shifts' && o.op === 'del') return true;
          return false;
        });
        if (needsMaster && masterHdr !== secrets.masterPin) {
          return send(res, 403, { error: 'master_pin_required' });
        }

        let secChanged = false;
        (ops || []).forEach((o) => {
          if (o && o.c === 'meta' && o.v && typeof o.v === 'object') {
            if (o.v.clearPin) {
              secrets.pin = '';
              secChanged = true;
            } else if (o.v.pin) {
              secrets.pin = normDig(o.v.pin);
              secChanged = true;
            }
            o.v.pin = '';
            o.v.masterPin = '';
            delete o.v.clearPin;
            delete o.v.pinSet;
            delete o.v.masterPinSet;
            if (o.v.ai && typeof o.v.ai === 'object') {
              ['geminiKey', 'openaiKey', 'openrouterKey'].forEach((k) => {
                if (o.v.ai[k]) {
                  secrets[k] = String(o.v.ai[k]).trim();
                  secChanged = true;
                }
                o.v.ai[k] = '';
              });
              delete o.v.ai.geminiKeySet;
              delete o.v.ai.openaiKeySet;
              delete o.v.ai.openrouterKeySet;
            }
          }
        });
        if (secChanged) saveSecrets();
        Core.apply(S, ops, true);
        rev++;
        persist();
        return send(res, 200, { rev, state: publicState(S) });
      } catch (err) {
        return send(res, err.statusCode || 400, { error: 'bad request' });
      }
    }

    if (u.pathname === '/api/ai/status' && req.method === 'GET') {
      const cfg = getAiConfig(stateWithSecretsForAi());
      const hasKey = Boolean(
        (cfg.provider === 'openai' && cfg.openaiKey) ||
          (cfg.provider === 'openrouter' && cfg.openrouterKey) ||
          (cfg.provider === 'gemini' && cfg.geminiKey) ||
          cfg.openaiKey ||
          cfg.openrouterKey ||
          cfg.geminiKey
      );
      return send(res, 200, {
        hasKey,
        provider: cfg.provider,
        hasGemini: Boolean(cfg.geminiKey),
        hasOpenai: Boolean(cfg.openaiKey),
        hasOpenrouter: Boolean(cfg.openrouterKey),
      });
    }

    if (u.pathname === '/api/ai/ask' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 12e6);
        const aiState = stateWithSecretsForAi();
        const cfg = getAiConfig(aiState);
        const context = buildAiContext(aiState);
        const systemText = getAiMod().buildAiSystemPrompt(context);
        const questionText = String(body.question || '').trim() || 'حلّل الصورة أو البيانات دي واشرح اللي فيها.';
        const history = Array.isArray(body.history) ? body.history.slice(-10) : [];
        const promptText = buildAiPrompt(context, questionText);
        const imageBase64 = body.imageBase64 ? String(body.imageBase64) : '';
        const mimeType = body.mimeType ? String(body.mimeType) : '';

        let chosen = cfg.provider;
        if (chosen === 'openai' && !cfg.openaiKey) chosen = cfg.openrouterKey ? 'openrouter' : 'gemini';
        else if (chosen === 'openrouter' && !cfg.openrouterKey) chosen = cfg.openaiKey ? 'openai' : 'gemini';
        else if (chosen === 'gemini' && !cfg.geminiKey) chosen = cfg.openaiKey ? 'openai' : cfg.openrouterKey ? 'openrouter' : 'gemini';

        if (chosen === 'openai' && cfg.openaiKey) {
          const answer = await callOpenAiCompatible({
            url: 'https://api.openai.com/v1/chat/completions',
            apiKey: cfg.openaiKey,
            model: cfg.model || 'gpt-4o-mini',
            systemText,
            history,
            questionText,
            promptText,
            imageBase64,
            mimeType,
          });
          return send(res, 200, { ok: true, provider: 'openai', answer });
        }
        if (chosen === 'openrouter' && cfg.openrouterKey) {
          const answer = await callOpenAiCompatible({
            url: 'https://openrouter.ai/api/v1/chat/completions',
            apiKey: cfg.openrouterKey,
            model: cfg.model || 'openai/gpt-4o-mini',
            systemText,
            history,
            questionText,
            promptText,
            imageBase64,
            mimeType,
          });
          return send(res, 200, { ok: true, provider: 'openrouter', answer });
        }
        if (cfg.geminiKey) {
          const answer = await callGemini({
            apiKey: cfg.geminiKey,
            modelOverride: cfg.model,
            systemText,
            history,
            questionText,
            promptText,
            imageBase64,
            mimeType,
          });
          return send(res, 200, { ok: true, provider: 'gemini', answer });
        }

        return send(res, 200, {
          ok: false,
          needsApiKey: true,
          answer:
            'عشان أقدر أحلّل الصور أو أجاوب على الأسئلة المفتوحة بالذكاء الاصطناعي، ضيف مفتاح OpenAI أو OpenRouter أو Gemini في الإعدادات (أو على السيرفر). الأسئلة المباشرة عن المخزن والمسحوبات شغالة مجاناً من غير مفتاح!',
        });
      } catch (err) {
        return send(res, 500, { error: err.message || 'AI error' });
      }
    }

    return send(res, 404, { error: 'not found' });
  }

  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.startsWith('/api/')) {
      api(req, res, u).catch((err) => {
        console.error(err);
        send(res, 500, { error: 'server error' });
      });
      return;
    }
    let p = decodeURIComponent(u.pathname);
    if (p === '/apk' || p === '/app.apk' || p === '/download') {
      const apkFile = findApkFile();
      if (!apkFile) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('APK not found');
      }
      const stat = fs.statSync(apkFile);
      res.writeHead(200, {
        'Content-Type': 'application/vnd.android.package-archive',
        'Content-Disposition': 'attachment; filename="AlMotakhasses.apk"',
        'Content-Length': stat.size,
        'Cache-Control': 'no-cache',
      });
      return fs.createReadStream(apkFile).pipe(res);
    }
    if (p === '/build-hash.json') {
      const b = computeAppBundle(overrideDir);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ version: b.version, hash: b.hash }));
    }
    if (p === '/') p = '/index.html';
    const rel = p.replace(/^\/+/, '');
    if (rel.includes('..')) {
      res.writeHead(403);
      return res.end();
    }
    const f = resolveAppFile(rel, overrideDir);
    if (!f) {
      res.writeHead(404);
      return res.end('not found');
    }
    fs.readFile(f, (err, data) => {
      if (err) {
        res.writeHead(404);
        return res.end('not found');
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(f)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      res.end(data);
    });
  });

  srv.on('error', (e) => {
    if ((e.code === 'EADDRINUSE' || e.code === 'EACCES') && port < endPort) {
      port++;
      if (host) srv.listen(port, host);
      else srv.listen(port);
    } else {
      console.error(e);
    }
  });
  srv.on('listening', () => {
    port = srv.address().port;
    cb(port, persistNow, srv);
  });
  const beginListen = () => {
    if (host) srv.listen(port, host);
    else srv.listen(port);
  };

  if (databaseUrl) {
    (async () => {
      try {
        const { Pool } = require('pg');
        pgPool = new Pool({
          connectionString: databaseUrl,
          ssl: /localhost|127\.0\.0\.1/i.test(databaseUrl) ? false : { rejectUnauthorized: false },
          max: 3,
          idleTimeoutMillis: 15000,
        });
        await pgPool.query(
          'CREATE TABLE IF NOT EXISTS workshop_kv (k TEXT PRIMARY KEY, v JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW())'
        );
        const res = await pgPool.query("SELECT k, v FROM workshop_kv WHERE k IN ('state', 'secrets')");
        const map = {};
        for (const row of res.rows || []) map[row.k] = row.v;
        if (map.secrets && typeof map.secrets === 'object') {
          secrets = Object.assign(secrets, map.secrets);
          if (!secrets.masterPin) secrets.masterPin = String(defaultMasterPin || '5555').trim();
          if (defaultPin && !secrets.pin) secrets.pin = normDig(defaultPin);
        } else {
          pgSaveKv('secrets', secrets);
        }
        if (map.state && typeof map.state === 'object') {
          S = Core.norm(map.state);
        } else {
          pgSaveKv('state', S);
        }
        console.log('PostgreSQL persistence ready (workshop_kv)');
      } catch (err) {
        console.error('PostgreSQL init failed, falling back to local file storage:', err && err.message ? err.message : err);
        pgPool = null;
      }
      persistNow();
      beginListen();
    })();
  } else {
    beginListen();
  }

  return srv;
}

module.exports = { start, computeAppBundle };
