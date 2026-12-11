const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const Core = require('../app/core.js');
const server = require('../server.js');

// Load window.AI in a clean global shim
global.window = {};
require('../app/assistant.js');
const AI = global.window.AI;

function reqJson(port, pathname, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: pathname,
        method,
        headers: {
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = JSON.parse(text); } catch (_) {}
          resolve({ status: res.statusCode, json, text });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function testCoreSync() {
  const baseState = Core.norm(Core.base());
  baseState.parts.push({ id: '1001', code: '1001', name: 'فلتر زيت', cat: 'فلاتر', cost: 60, price: 90, qty: 20, min: 5 });

  const clientA = Core.clone(baseState);
  const clientB = Core.clone(baseState);
  clientA.parts[0].qty = 18; // pulled 2
  clientB.parts[0].qty = 17; // pulled 3 concurrently

  const opsA = Core.diff(baseState, clientA);
  const opsB = Core.diff(baseState, clientB);
  const serverState = Core.clone(baseState);
  Core.apply(serverState, opsA, true);
  Core.apply(serverState, opsB, true);
  assert.strictEqual(serverState.parts[0].qty, 15, 'Concurrent stock decrements should sum accurately (20 - 2 - 3 = 15)');
  console.log('✓ Core.diff / Core.apply concurrent stock sync');
}

async function testAssistantOffline() {
  const D = Core.norm(Core.base());
  D.parts.push({ id: '1003', code: '1003', name: 'تيل فرامل أمامي', cat: 'فرامل', cost: 250, price: 350, qty: 4, min: 2 });
  D.parts.push({ id: '1004', code: '1004', name: 'فلتر هواء', cat: 'فلاتر', cost: 80, price: 120, qty: 1, min: 3 });
  D.cust.push({ id: 'cust1', name: 'أحمد علي', phone: '0100', car: 'لانسر', plate: 'س ب 123' });
  D.invs.push({
    id: 'inv1',
    no: 1,
    date: Date.now(),
    cid: 'cust1',
    c: { name: 'أحمد علي', phone: '0100', car: 'لانسر', plate: 'س ب 123', km: '90000', tech: 'كريم' },
    lines: [
      { id: 'l1', t: 'p', code: '1003', name: 'تيل فرامل أمامي', qty: 2, price: 350, cost: 250, zone: 'brakes', appr: 'ok' },
    ],
    disc: 0,
    tax: 0,
    total: 700,
    paid: 500,
    method: 'كاش',
    note: '',
  });
  D.jobs.push({ id: 'j1', created: Date.now(), plate: 'ج د 999', car: 'أتراج', name: 'محمود', bay: 'b1', status: 'open', ready: false, zd: {} });
  D.jl.push({ id: 'l2', jobId: 'j1', t: 'p', code: '1003', name: 'تيل فرامل أمامي', qty: 1, price: 350, cost: 250, zone: 'brakes', appr: 'ok' });

  const qPart = AI.answer('اتسحب كام من تيل الفرامل وباقي كام؟', D);
  assert.strictEqual(qPart.matched, true);
  assert.ok(qPart.text.includes('3'), 'Should report total pulled qty 3 (2 invoiced + 1 open job)');
  assert.ok(qPart.text.includes('4'), 'Should report remaining qty 4');

  const qSales = AI.answer('مبيعات النهاردة كام؟', D);
  assert.strictEqual(qSales.matched, true);
  assert.ok(qSales.text.includes('700'), 'Should report today sales 700');

  const qRec = AI.answer('الفلوس اللي عند العملاء كام؟', D);
  assert.strictEqual(qRec.matched, true);
  assert.ok(qRec.text.includes('200'), 'Should report receivables 200');

  const qLow = AI.answer('النواقص في المخزن', D);
  assert.strictEqual(qLow.matched, true);
  assert.ok(qLow.text.includes('فلتر هواء'), 'Should list low stock part فلتر هواء');

  D.emp.push({ id: 'emp1', name: 'كريم', role: 'ميكانيكي', salary: 1200, comm: 10 });
  D.invs.push({
    id: 'inv_emp',
    no: 2,
    date: Date.now(),
    eid: 'emp1',
    c: { name: 'سعيد', tech: 'كريم' },
    lines: [{ id: 'le1', t: 'l', name: 'تغيير تيل', qty: 1, price: 300, cost: 0 }],
    disc: 0,
    tax: 0,
    total: 300,
    paid: 300,
    method: 'كاش',
  });
  D.pays.push({ id: 'p1', eid: 'emp1', date: Date.now(), type: 'سلفة', amt: 200 });
  const qEmp = AI.answer('حساب قبض العمال الأسبوع ده', D);
  assert.strictEqual(qEmp.matched, true);
  assert.ok(qEmp.text.includes('الأحد إجازة'), 'Should explain Sunday weekly day off');
  assert.ok(qEmp.text.includes('1,030'), 'Weekly pay net should be 1200 + 30 comm - 200 advance = 1,030');

  // Test attendance absence (Monday -200) + half day (Tuesday -100) + Sunday overtime (+200)
  const now = new Date(), day = now.getDay(), diff = day === 0 ? 6 : day - 1;
  const monD = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diff);
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const monK = ymd(monD);
  const tueK = ymd(new Date(monD.getFullYear(), monD.getMonth(), monD.getDate() + 1));
  const sunK = ymd(new Date(monD.getFullYear(), monD.getMonth(), monD.getDate() + 6));
  D.att.push({ id: 'emp1_' + monK, eid: 'emp1', dateKey: monK, ts: Date.now(), status: 'a' });
  D.att.push({ id: 'emp1_' + tueK, eid: 'emp1', dateKey: tueK, ts: Date.now(), status: 'h' });
  D.att.push({ id: 'emp1_' + sunK, eid: 'emp1', dateKey: sunK, ts: Date.now(), status: 'ot1' });
  const qAtt = AI.answer('حضور وغياب العمال', D);
  assert.strictEqual(qAtt.matched, true);
  assert.ok(qAtt.text.includes('إضافي أحد +200'), 'Should report Sunday overtime +200');
  assert.ok(qAtt.text.includes('خصم غياب -300'), 'Should report absence deduction -300');
  assert.ok(qAtt.text.includes('930'), 'Net with attendance + Sunday OT should equal 930');

  // Test Cash drawer offline query: opening 500 + cash inv (inv1 paid 500 + inv_emp paid 300 = 800) + custody in 200 - pay 200 - exp 100 = 1200
  const todayK = ymd(now);
  D.exp.push({ id: 'ex1', date: Date.now(), desc: 'كهرباء', amt: 100 });
  D.cash.push({ id: 'open_' + todayK, date: Date.now(), dateKey: todayK, kind: 'open', amt: 500, note: 'افتتاحي' });
  D.cash.push({ id: 'c1', date: Date.now(), dateKey: todayK, kind: 'in', amt: 200, note: 'عهدة' });
  const qCash = AI.answer('في الدرج كام النهاردة؟', D);
  assert.strictEqual(qCash.matched, true);
  assert.ok(qCash.text.includes('1,200'), 'Cash drawer expected should be 500 + 800 + 200 - 200 - 100 = 1,200: ' + qCash.text);

  // Test cash return does NOT double deduct and old credit payment does NOT mutate past day
  const invCashRet = {
    id: 'inv_ret_test',
    no: 3,
    date: Date.now(),
    dateKey: todayK,
    lines: [{ id: 'lr1', t: 'p', code: '1003', name: 'تيل فرامل أمامي', qty: 1, price: 350, cost: 250 }],
    disc: 0,
    tax: 0,
    total: 350,
    paid: 350,
    initPaid: 350,
    method: 'كاش',
    initMethod: 'كاش',
    returns: [{ id: 'r1', date: Date.now(), method: 'كاش', total: 100, items: [] }],
  };
  invCashRet.paid = 250; // updated after cash refund of 100
  D.invs.push(invCashRet);
  D.cash.push({ id: 'ret_cash_1', date: Date.now(), dateKey: todayK, kind: 'out', method: 'كاش', amt: 100, note: 'مرتجع' });
  // Net drawer change should be +350 (initPaid) - 100 (cash out) = +250 -> 1200 + 250 = 1450 (NOT 1350!)
  const csAfterRet = Core.cashSummary(D, todayK);
  assert.strictEqual(csAfterRet.expected, 1450, 'Cash return must deduct ONCE from drawer (expected 1450, got ' + csAfterRet.expected + ')');
  // Instant non-stock part profit should compute (price - cost) * qty accurately
  assert.strictEqual(
    Core.invProfit({
      lines: [{ t: 'p', code: 'CUSTOM-99', name: 'قطعة خارجية بمكسب', qty: 2, price: 400, cost: 280, noStock: true }],
      disc: 40,
      total: 760,
      returns: [],
    }),
    200,
    'Instant non-stock part profit should equal (400-280)*2 - 40 = 200'
  );

  // Past day immutability check when credit is collected today
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const yK = ymd(yesterday);
  D.invs.push({
    id: 'inv_old_cred',
    no: 4,
    date: yesterday.getTime(),
    dateKey: yK,
    lines: [{ t: 'l', name: 'مصنعية', qty: 1, price: 500, cost: 0 }],
    disc: 0,
    tax: 0,
    total: 500,
    paid: 500, // collected 300 today!
    initPaid: 200, // originally paid 200 yesterday
    method: 'كاش',
    initMethod: 'كاش',
    returns: [],
  });
  D.cash.push({ id: 'coll_today', date: Date.now(), dateKey: todayK, kind: 'in', method: 'كاش', amt: 300, note: 'تحصيل قديم' });
  assert.strictEqual(Core.cashSummary(D, yK).expected, 200, 'Yesterday drawer must remain 200 even after credit collected today');
  assert.strictEqual(Core.cashSummary(D, todayK).expected, 1750, 'Today drawer must increase by 300 collected credit to 1750');

  // Frozen closed day snapshot check: even if past invoice is deleted later, closed day summary stays 200
  D.cash.push({ id: 'close_' + yK, date: yesterday.getTime(), dateKey: yK, kind: 'close', opening: 0, cashIn: 200, nonCash: 0, cashOut: 0, expected: 200, counted: 200, diff: 0 });
  D.invs = D.invs.filter((x) => x.id !== 'inv_old_cred');
  assert.strictEqual(Core.cashSummary(D, yK).expected, 200, 'Closed day drawer summary must remain immutable after old invoice deletion');

  // Split payment accounting: 500 cash + 500 instapay -> drawer +500 (1750 -> 2250), nonCash +500
  D.invs.push({
    id: 'inv_split_test',
    no: 99,
    date: Date.now(),
    dateKey: todayK,
    lines: [{ id: 'ls1', t: 'l', name: 'خدمة مقسّمة', qty: 1, price: 1000 }],
    disc: 0,
    tax: 0,
    total: 1000,
    paid: 1000,
    initPaid: 1000,
    method: 'كاش + إنستاباي',
    initMethod: 'كاش + إنستاباي',
    paySplit: [{ m: 'كاش', amt: 500 }, { m: 'إنستاباي', amt: 500 }],
    initPaySplit: [{ m: 'كاش', amt: 500 }, { m: 'إنستاباي', amt: 500 }],
    returns: [],
  });
  const csAfterSplit = Core.cashSummary(D, todayK);
  assert.strictEqual(csAfterSplit.expected, 2250, 'Split payment cash portion (+500) must add to drawer (expected 2250, got ' + csAfterSplit.expected + ')');
  assert.strictEqual(csAfterSplit.invInsta, 500, 'Split payment instapay portion (+500) must count in invInsta (got ' + csAfterSplit.invInsta + ')');

  // Vodafone Cash accounting: direct + split should credit invVoda & nonCash, without affecting drawer cash
  D.invs.push({
    id: 'inv_voda_test',
    no: 100,
    date: Date.now(),
    dateKey: todayK,
    lines: [{ id: 'lv1', t: 'l', name: 'فحص سريع', qty: 1, price: 400 }],
    disc: 0,
    tax: 0,
    total: 400,
    paid: 400,
    initPaid: 400,
    method: 'فودافون كاش',
    initMethod: 'فودافون كاش',
    returns: [],
  });
  const csAfterVoda = Core.cashSummary(D, todayK);
  assert.strictEqual(csAfterVoda.expected, 2250, 'Vodafone Cash must not add to physical cash drawer');
  assert.strictEqual(csAfterVoda.invVoda, 400, 'Vodafone Cash must count in invVoda (got ' + csAfterVoda.invVoda + ')');
  assert.strictEqual(csAfterVoda.nonCash, 900, 'nonCash must sum invVoda (400) + invInsta (500) = 900');

  // Regression: unpaid invoice (paid=0) with stale initPaid and method switched cash->instapay
  D.invs.push({
    id: 'inv-unpaid-stale',
    no: 105,
    date: Date.now(),
    dateKey: todayK,
    c: { name: 'آجل مدفعش', phone: '', car: 'لانسر', plate: 'س س ١', km: '', tech: '' },
    lines: [{ t: 'l', name: 'مصنعية', qty: 1, price: 600, cost: 0 }],
    disc: 0,
    tax: 0,
    total: 600,
    paid: 0,
    initPaid: 600,
    method: 'كاش',
    initMethod: 'كاش',
    returns: [],
  });
  D.invs.push({
    id: 'inv-switched-insta',
    no: 106,
    date: Date.now(),
    dateKey: todayK,
    c: { name: 'تحويل إنستا', phone: '', car: 'لانسر', plate: 'س س ٢', km: '', tech: '' },
    lines: [{ t: 'l', name: 'مصنعية', qty: 1, price: 300, cost: 0 }],
    disc: 0,
    tax: 0,
    total: 300,
    paid: 300,
    initPaid: 300,
    method: 'إنستاباي',
    initMethod: 'كاش',
    returns: [],
  });
  const csHeal = Core.cashSummary(D, todayK);
  assert.strictEqual(csHeal.expected, 2250, 'Unpaid & switched-to-InstaPay invoices must not inflate cash drawer');
  assert.strictEqual(csHeal.invInsta, 800, 'Switched invoice must count in invInsta (500 + 300 = 800)');

  // Per-channel IN/OUT/NET test: Visa invoice + External Visa pending + Visa transfer out + InstaPay expense
  D.invs.push({
    id: 'inv-visa-ext',
    no: 107,
    date: Date.now(),
    dateKey: todayK,
    c: { name: 'فيزا بره', phone: '', car: 'لانسر', plate: 'ف ف ١', km: '', tech: '' },
    lines: [
      { t: 'l', name: 'مصنعية', qty: 1, price: 700, cost: 0 },
      { t: 'p', name: 'طرمبة خارجية', qty: 1, price: 300, cost: 300, partnerId: 'ext', extPay: 'فيزا' },
    ],
    disc: 0,
    tax: 0,
    total: 1000,
    paid: 1000,
    initPaid: 1000,
    method: 'فيزا',
    initMethod: 'فيزا',
    returns: [],
  });
  const csBeforeTransfer = Core.cashSummary(D, todayK);
  assert.strictEqual(csBeforeTransfer.channels['فيزا'].net, 1000, 'Visa balance before external transfer must be 1000');
  assert.strictEqual(csBeforeTransfer.extVisaOut, 300, 'Pending external Visa purchase must be tracked as 300');
  assert.strictEqual(csBeforeTransfer.expected, 2250, 'Pending Visa external must not affect cash drawer');

  D.cash.push({ id: 'c-ext-visa', date: Date.now(), dateKey: todayK, kind: 'out', method: 'فيزا', amt: 300, note: 'تحويل شراء خارجي' });
  D.exp.push({ id: 'exp-insta', date: Date.now(), dateKey: todayK, desc: 'إنترنت ومستلزمات', amt: 100, method: 'إنستاباي' });
  const csAfterTransfer = Core.cashSummary(D, todayK);
  assert.strictEqual(csAfterTransfer.channels['فيزا'].out, 300, 'Visa channel out must include 300 external transfer');
  assert.strictEqual(csAfterTransfer.channels['فيزا'].net, 700, 'Visa balance after transferring 300 must be 700');
  assert.strictEqual(csAfterTransfer.channels['إنستاباي'].out, 100, 'InstaPay channel out must include 100 non-cash expense');
  assert.strictEqual(csAfterTransfer.channels['إنستاباي'].net, 700, 'InstaPay net balance must be 800 - 100 = 700');
  assert.strictEqual(csAfterTransfer.expected, 2250, 'Non-cash transfers/expenses must not touch physical cash drawer');
  assert.strictEqual(csAfterTransfer.totalLiquid, Core.r2(csAfterTransfer.expected + csAfterTransfer.nonCash), 'totalLiquid must equal drawer + nonCash');

  D.invs[0].lines.push({ id: 'lp1', t: 'p', code: '', name: 'حساس كرنك', qty: 1, price: 850, cost: 850, partnerId: 'p1', manual: true });
  const qPt = AI.answer('حساب الشركاء كام؟', D);
  assert.strictEqual(qPt.matched, true);
  assert.ok(qPt.text.includes('850'), 'Partner ledger should report 850: ' + qPt.text);
  console.log('✓ window.AI & Core accounting accuracy (single return deduction, past day immutability, instant part profit)');
}

async function testServerAndTrack() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-srv-test-'));
  const port = 3910;
  let closeSrv = null;
  await new Promise((resolve) => {
    server.start(
      dir,
      (boundPort, persistNow, srv) => {
        closeSrv = () => {
          try { persistNow(); } catch (_) {}
          srv.close();
        };
        assert.strictEqual(boundPort, port);
        resolve();
      },
      port,
      { allowLocalhostBypass: false, defaultPin: '1234', host: '127.0.0.1', endPort: port + 5 }
    );
  });

  try {
    const h = await reqJson(port, '/api/health');
    assert.strictEqual(h.status, 200);
    assert.strictEqual(h.json.ok, true);

    const optCors = await new Promise((resolve, reject) => {
      const r = http.request({ hostname: '127.0.0.1', port, path: '/api/ops', method: 'OPTIONS' }, (res) => {
        res.resume();
        resolve({ status: res.statusCode, headers: res.headers });
      });
      r.on('error', reject);
      r.end();
    });
    assert.strictEqual(optCors.status, 204, 'OPTIONS preflight must return 204 for Capacitor/mobile CORS');
    assert.strictEqual(optCors.headers['access-control-allow-origin'], '*');

    const unauth = await reqJson(port, '/api/state?rev=-1', { headers: { 'x-forwarded-for': '8.8.8.8' } });
    assert.strictEqual(unauth.status, 401, 'PIN must be enforced when allowLocalhostBypass is false / behind proxy');

    const stRes = await reqJson(port, '/api/state?rev=-1', { headers: { 'x-pin': '1234' } });
    assert.strictEqual(stRes.status, 200);
    assert.strictEqual(stRes.json.state.set.pin, '', 'PIN must NEVER be exposed in /api/state');
    assert.strictEqual(stRes.json.state.set.pinSet, true, 'pinSet flag should indicate PIN is configured');
    assert.ok(fs.existsSync(path.join(dir, 'server-secrets.json')), 'server-secrets.json should store secrets separately');
    const s0 = stRes.json.state;
    assert.strictEqual(s0.parts.length, 0, 'Fresh database must start empty without sample parts');
    const s1 = Core.clone(s0);
    s1.parts.push({ id: '1001', code: '1001', name: 'فلتر زيت', cat: 'فلاتر', cost: 60, price: 90, qty: 10, min: 2 });
    const p1001 = s1.parts.find((p) => p.code === '1001');
    const initQty = p1001.qty;
    p1001.qty = initQty - 2;
    s1.jobs.push({ id: 'job1', created: Date.now(), plate: 'ط ع 55', car: 'لانسر', name: 'سعيد', phone: '011', tk: 'tok123', bay: 'b1', status: 'open', ready: false, zd: {} });
    s1.jl.push({ id: 'line1', jobId: 'job1', t: 'p', code: '1001', name: 'فلتر زيت', qty: 2, price: 90, cost: 60, zone: 'engine', appr: 'pending' });
    s1.jl.push({ id: 'line2', jobId: 'job1', t: 'l', name: 'صيانة دورية', qty: 1, price: 200, cost: 0, zone: 'engine', appr: 'pending' });

    const ops = Core.diff(s0, s1);
    const opRes = await reqJson(port, '/api/ops', { method: 'POST', headers: { 'x-pin': '1234' }, body: { ops } });
    assert.strictEqual(opRes.status, 200);

    const trGet = await reqJson(port, '/api/track?t=tok123');
    assert.strictEqual(trGet.status, 200);
    assert.strictEqual(trGet.json.pend.length, 2);

    // Reject part line -> restores stock
    const trNo = await reqJson(port, '/api/track/decide', { method: 'POST', body: { t: 'tok123', lid: 'line1', d: 'no' } });
    assert.strictEqual(trNo.status, 200);
    // Approve labor line
    const trOk = await reqJson(port, '/api/track/decide', { method: 'POST', body: { t: 'tok123', lid: 'line2', d: 'ok' } });
    assert.strictEqual(trOk.status, 200);
    assert.strictEqual(trOk.json.pend.length, 0);
    assert.strictEqual(trOk.json.items.length, 1);

    const stAfter = await reqJson(port, '/api/state?rev=-1', { headers: { 'x-pin': '1234' } });
    const pAfter = stAfter.json.state.parts.find((p) => p.code === '1001');
    assert.strictEqual(pAfter.qty, initQty, 'Rejecting pending part line via track must restore stock');

    const aiStat = await reqJson(port, '/api/ai/status', { headers: { 'x-pin': '1234' } });
    assert.strictEqual(aiStat.status, 200);
    assert.strictEqual(typeof aiStat.json.hasKey, 'boolean');

    const aiAsk = await reqJson(port, '/api/ai/ask', { method: 'POST', headers: { 'x-pin': '1234' }, body: { question: 'حلل العطل' } });
    assert.strictEqual(aiAsk.status, 200);
    if (!aiStat.json.hasKey) {
      assert.strictEqual(aiAsk.json.needsApiKey, true);
    }

    // Test Master Delete PIN (default 5555) & OTA update endpoints
    const badMaster = await reqJson(port, '/api/master/verify', { method: 'POST', headers: { 'x-pin': '1234' }, body: { pin: '1234' } });
    assert.strictEqual(badMaster.status, 403, 'Wrong master PIN must be rejected');
    const okMaster = await reqJson(port, '/api/master/verify', { method: 'POST', headers: { 'x-pin': '1234' }, body: { pin: '5555' } });
    assert.strictEqual(okMaster.status, 200);
    assert.strictEqual(okMaster.json.ok, true, 'Default master PIN 5555 must verify');

    // Server must enforce x-master-pin on deleting an invoice
    const stCur = (await reqJson(port, '/api/state?rev=-1', { headers: { 'x-pin': '1234' } })).json.state;
    const withInv = Core.clone(stCur);
    withInv.invs.push({ id: 'inv_del_1', no: 0, date: Date.now(), c: { name: 'عميل' }, lines: [], total: 100, paid: 100, method: 'كاش' });
    await reqJson(port, '/api/ops', { method: 'POST', headers: { 'x-pin': '1234' }, body: { ops: Core.diff(stCur, withInv) } });

    const delNoPin = await reqJson(port, '/api/ops', {
      method: 'POST',
      headers: { 'x-pin': '1234' },
      body: { ops: [{ c: 'invs', op: 'del', id: 'inv_del_1' }] },
    });
    assert.strictEqual(delNoPin.status, 403, 'Deleting invoice without x-master-pin must return 403');
    assert.strictEqual(delNoPin.json.error, 'master_pin_required');

    const delWithPin = await reqJson(port, '/api/ops', {
      method: 'POST',
      headers: { 'x-pin': '1234', 'x-master-pin': '5555' },
      body: { ops: [{ c: 'invs', op: 'del', id: 'inv_del_1' }] },
    });
    assert.strictEqual(delWithPin.status, 200, 'Deleting invoice WITH x-master-pin 5555 must succeed');
    assert.strictEqual(delWithPin.json.state.set.masterPin, '', 'masterPin must NEVER be exposed in state');
    assert.strictEqual(delWithPin.json.state.set.shop, 'مركز صيانة MG', 'App name must default to مركز صيانة MG');

    // Test OTA update endpoints
    const ver = await reqJson(port, '/api/app-version');
    assert.strictEqual(ver.status, 200);
    assert.strictEqual(ver.json.appName, 'مركز صيانة MG');
    assert.ok(ver.json.hash && ver.json.version, 'App version & hash must be returned');
    const bdl = await reqJson(port, '/api/app-bundle');
    assert.strictEqual(bdl.status, 200);
    assert.ok(bdl.json.files && bdl.json.files['index.html'] && bdl.json.files['core.js'], 'OTA bundle must include app files');

    // Test POST /api/admin/reset (preserve users, emp, settings; wipe transactions)
    const preReset = (await reqJson(port, '/api/state?rev=-1', { headers: { 'x-pin': '1234' } })).json.state;
    const withData = Core.clone(preReset);
    withData.set.users.push({ id: 'u1', name: 'مدير عام', role: 'admin', pin: '9999', active: true });
    withData.emp.push({ id: 'e1', name: 'كريم', role: 'فني', salary: 2000, comm: 10 });
    withData.invs.push({ id: 'inv_t1', no: 5, date: Date.now(), c: { name: 'تجربة' }, lines: [], total: 500, paid: 500, method: 'كاش' });
    await reqJson(port, '/api/ops', { method: 'POST', headers: { 'x-pin': '1234' }, body: { ops: Core.diff(preReset, withData) } });

    const badReset = await reqJson(port, '/api/admin/reset', {
      method: 'POST',
      headers: { 'x-pin': '1234', 'x-master-pin': '1111' },
      body: { keepParts: false, keepCust: false },
    });
    assert.strictEqual(badReset.status, 403, 'Wrong master PIN on /api/admin/reset must return 403');

    const okReset = await reqJson(port, '/api/admin/reset', {
      method: 'POST',
      headers: { 'x-pin': '1234', 'x-master-pin': '5555' },
      body: { keepParts: false, keepCust: false },
    });
    assert.strictEqual(okReset.status, 200);
    assert.strictEqual(okReset.json.state.invs.length, 0, 'Invoices must be wiped on reset');
    assert.strictEqual(okReset.json.state.jobs.length, 0, 'Open jobs must be wiped on reset');
    assert.strictEqual(okReset.json.state.parts.length, 0, 'Parts wiped when keepParts=false');
    assert.strictEqual(okReset.json.state.seq, 1, 'Invoice sequence must reset to 1');
    assert.strictEqual(okReset.json.state.set.users.length, 1, 'Users/admins must be preserved');
    assert.strictEqual(okReset.json.state.emp.length, 1, 'Employees must be preserved');
    assert.strictEqual(okReset.json.state.set.shop, 'مركز صيانة MG', 'Shop settings must be preserved');

    // Test POST /api/admin/keep-day (keep only target real day, wipe test days & open cars)
    const preKeep = (await reqJson(port, '/api/state?rev=-1', { headers: { 'x-pin': '1234' } })).json.state;
    const withDays = Core.clone(preKeep);
    withDays.parts.push({ id: 'pk1', code: 'PK1', name: 'فلتر أصلي', price: 120, cost: 80, qty: 10, min: 2 });
    withDays.jobs.push({ id: 'j_keep', plate: 'س 111', car: 'كورولا', status: 'done', dateKey: '2026-12-04', created: Date.now() - 86400000 });
    withDays.jobs.push({ id: 'j_test', plate: 'تست 999', car: 'تجربة', status: 'open', created: Date.now() });
    withDays.jl.push({ id: 'jl_keep', jobId: 'j_keep', t: 'l', name: 'صيانة امبارح', qty: 1, price: 400 });
    withDays.jl.push({ id: 'jl_test', jobId: 'j_test', t: 'l', name: 'بند تجربة', qty: 1, price: 999 });
    withDays.invs.push({ id: 'inv_keep', no: 12, dateKey: '2026-12-04', date: Date.now() - 86400000, jobId: 'j_keep', cid: 'c_keep', c: { name: 'عميل امبارح', plate: 'س 111' }, lines: [{ t: 'l', name: 'صيانة امبارح', qty: 1, price: 400 }], total: 400, paid: 400, method: 'كاش' });
    withDays.invs.push({ id: 'inv_drop', no: 13, dateKey: '2026-12-05', date: Date.now(), cid: 'c_drop', c: { name: 'عميل تجربة' }, lines: [], total: 200, paid: 200, method: 'كاش' });
    withDays.cust.push({ id: 'c_keep', name: 'عميل امبارح', plate: 'س 111' });
    withDays.cust.push({ id: 'c_drop', name: 'عميل تجربة', plate: 'تست' });
    await reqJson(port, '/api/ops', { method: 'POST', headers: { 'x-pin': '1234' }, body: { ops: Core.diff(preKeep, withDays) } });

    const badKeep = await reqJson(port, '/api/admin/keep-day', {
      method: 'POST',
      headers: { 'x-pin': '1234', 'x-master-pin': '0000' },
      body: { dk: '2026-12-04', keepParts: true, keepCust: false },
    });
    assert.strictEqual(badKeep.status, 403, 'Wrong master PIN on /api/admin/keep-day must return 403');

    const okKeep = await reqJson(port, '/api/admin/keep-day', {
      method: 'POST',
      headers: { 'x-pin': '1234', 'x-master-pin': '5555' },
      body: { dk: '2026-12-04', keepParts: true, keepCust: false },
    });
    assert.strictEqual(okKeep.status, 200);
    assert.strictEqual(okKeep.json.state.invs.length, 1, 'keep-day must keep only target day invoices');
    assert.strictEqual(okKeep.json.state.invs[0].id, 'inv_keep');
    assert.strictEqual(okKeep.json.state.jobs.length, 1, 'keep-day must keep only jobs of kept day');
    assert.strictEqual(okKeep.json.state.jobs[0].id, 'j_keep');
    assert.strictEqual(okKeep.json.state.jl.length, 1);
    assert.strictEqual(okKeep.json.state.cust.length, 1, 'keep-day must keep only customers of kept day when keepCust=false');
    assert.strictEqual(okKeep.json.state.parts.length, 1, 'keep-day must preserve stock parts');
    assert.strictEqual(okKeep.json.state.set.users.length, 1, 'keep-day must preserve users/admins');

    // Test POST /api/admin/keep-day with mode='from' (wipe before 2026-12-04, keep >= 2026-12-04 including open jobs today)
    const preFrom = (await reqJson(port, '/api/state?rev=-1', { headers: { 'x-pin': '1234' } })).json.state;
    const withRange = Core.clone(preFrom);
    withRange.invs.push({ id: 'inv_old_1203', no: 10, dateKey: '2026-12-03', date: Date.now() - 2 * 86400000, cid: 'c_old_03', c: { name: 'عميل قديم' }, lines: [], total: 100, paid: 100, method: 'كاش' });
    withRange.invs.push({ id: 'inv_new_1205', no: 14, dateKey: '2026-12-05', date: Date.now(), jobId: 'j_1205', cid: 'c_1205', c: { name: 'عميل النهاردة', plate: 'ن 555' }, lines: [], total: 300, paid: 300, method: 'فودافون كاش' });
    withRange.jobs.push({ id: 'j_1205', plate: 'ن 555', car: 'أتراج', status: 'done', dateKey: '2026-12-05', created: Date.now() });
    withRange.jobs.push({ id: 'j_open_1205', plate: 'م 777', car: 'باجيرو', status: 'open', dateKey: '2026-12-05', created: Date.now(), phone: '01099999999' });
    withRange.jobs.push({ id: 'j_old_1203', plate: 'ق 000', car: 'قديم', status: 'open', dateKey: '2026-12-03', created: Date.now() - 2 * 86400000 });
    withRange.cust.push({ id: 'c_old_03', name: 'عميل قديم' });
    withRange.cust.push({ id: 'c_1205', name: 'عميل النهاردة', plate: 'ن 555' });
    withRange.cust.push({ id: 'c_open_05', name: 'عميل مفتوح اليوم', phone: '01099999999', plate: 'م 777' });
    await reqJson(port, '/api/ops', { method: 'POST', headers: { 'x-pin': '1234' }, body: { ops: Core.diff(preFrom, withRange) } });

    const okFrom = await reqJson(port, '/api/admin/keep-day', {
      method: 'POST',
      headers: { 'x-pin': '1234', 'x-master-pin': '5555' },
      body: { dk: '2026-12-04', mode: 'from', keepParts: true, keepCust: false },
    });
    assert.strictEqual(okFrom.status, 200);
    assert.strictEqual(okFrom.json.state.invs.length, 2, 'mode=from must keep both 2026-12-04 and 2026-12-05 invoices and drop 2026-12-03');
    assert.ok(!okFrom.json.state.invs.some((i) => i.id === 'inv_old_1203'), '2026-12-03 invoice must be deleted');
    assert.ok(okFrom.json.state.jobs.some((j) => j.id === 'j_open_1205'), 'Open jobs created on 2026-12-05 must be preserved');
    assert.ok(!okFrom.json.state.jobs.some((j) => j.id === 'j_old_1203'), 'Open test jobs from before 2026-12-04 must be removed');
    assert.ok(!okFrom.json.state.cust.some((c) => c.id === 'c_old_03'), 'Customers from before 2026-12-04 must be deleted');
    assert.ok(okFrom.json.state.cust.some((c) => c.id === 'c_open_05'), 'Customers with open cars on 2026-12-05 must be preserved');

    const apkRes = await new Promise((resolve, reject) => {
      const r = http.request({ host: '127.0.0.1', port, path: '/apk', method: 'GET' }, (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
      });
      r.on('error', reject);
      r.end();
    });
    assert.strictEqual(apkRes.status, 200, '/apk must serve the Android APK without requiring PIN');
    assert.strictEqual(apkRes.headers['content-type'], 'application/vnd.android.package-archive');

    const mp3Res = await new Promise((resolve, reject) => {
      const r = http.request({ host: '127.0.0.1', port, path: '/chaching.mp3', method: 'GET' }, (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
      });
      r.on('error', reject);
      r.end();
    });
    assert.strictEqual(mp3Res.status, 200, '/chaching.mp3 must be served cleanly');
    assert.strictEqual(mp3Res.headers['content-type'], 'audio/mpeg');

    const bks = await reqJson(port, '/api/backups', { headers: { 'x-pin': '1234' } });
    assert.strictEqual(bks.status, 200);
    assert.ok(Array.isArray(bks.json.backups) && bks.json.backups.length >= 1, 'Auto daily backup must exist');

    const badRestore = await reqJson(port, '/api/backups/restore', {
      method: 'POST',
      headers: { 'x-pin': '1234', 'x-master-pin': '1111' },
      body: { file: bks.json.backups[0].file },
    });
    assert.strictEqual(badRestore.status, 403, 'Wrong master PIN on restore must fail');

    const okRestore = await reqJson(port, '/api/backups/restore', {
      method: 'POST',
      headers: { 'x-pin': '1234', 'x-master-pin': '5555' },
      body: { file: bks.json.backups[0].file },
    });
    assert.strictEqual(okRestore.status, 200);
    assert.strictEqual(okRestore.json.ok, true, 'Master PIN 5555 must restore daily backup');

    // Remote print queue test (Tablet -> Laptop relay)
    const poll0 = await reqJson(port, '/api/print-jobs?poll=1&claim=1&printer=Printer_POS_80', { headers: { 'x-pin': '1234' } });
    assert.strictEqual(poll0.status, 200);
    assert.strictEqual(poll0.json.online, true);
    assert.strictEqual(poll0.json.printerName, 'Printer_POS_80');

    const pj = await reqJson(port, '/api/print-job', {
      method: 'POST',
      headers: { 'x-pin': '1234' },
      body: { html: '<div class="iv th">فاتورة</div>', title: 'فاتورة #7', widthMm: 80, heightMm: 0, from: 'التابلت' },
    });
    assert.strictEqual(pj.status, 200);
    assert.strictEqual(pj.json.ok, true);
    assert.strictEqual(pj.json.online, true);

    const poll1 = await reqJson(port, '/api/print-jobs?poll=1&claim=1&printer=Printer_POS_80', { headers: { 'x-pin': '1234' } });
    assert.strictEqual(poll1.status, 200);
    assert.strictEqual(poll1.json.jobs.length, 1);
    assert.strictEqual(poll1.json.jobs[0].id, pj.json.id);

    const poll2 = await reqJson(port, '/api/print-jobs?poll=1&claim=1&printer=Printer_POS_80', { headers: { 'x-pin': '1234' } });
    assert.strictEqual(poll2.json.jobs.length, 0, 'Claimed print job must not be returned twice');

    const ack = await reqJson(port, '/api/print-jobs/ack', {
      method: 'POST',
      headers: { 'x-pin': '1234' },
      body: { id: pj.json.id, ok: true },
    });
    assert.strictEqual(ack.status, 200);

    // Track completed invoice + customer review feedback
    const preRevState = (await reqJson(port, '/api/state?rev=-1', { headers: { 'x-pin': '1234' } })).json.state;
    const withDoneJob = Core.clone(preRevState);
    withDoneJob.jobs.push({ id: 'j_rev_1', plate: 'س ص 999', car: 'لانسر 2018', tech: 'كريم', tk: 'revtok1', status: 'done', created: Date.now() });
    withDoneJob.invs.push({ id: 'inv_rev_1', jobId: 'j_rev_1', no: 88, date: Date.now(), c: { name: 'طارق', plate: 'س ص 999', car: 'لانسر 2018', tech: 'كريم' }, lines: [{ t: 'l', name: 'صيانة', qty: 1, price: 300 }], total: 300, paid: 300, method: 'كاش' });
    await reqJson(port, '/api/ops', { method: 'POST', headers: { 'x-pin': '1234' }, body: { ops: Core.diff(preRevState, withDoneJob) } });

    const trDone = await reqJson(port, '/api/track?t=revtok1');
    assert.strictEqual(trDone.status, 200);
    assert.strictEqual(trDone.json.job.done, true);
    assert.strictEqual(trDone.json.showPrices, false, 'Track prices must be hidden by default');
    assert.ok(trDone.json.inv && trDone.json.inv.total === 300, 'Completed track endpoint must include invoice summary');

    // Open job track prices hidden by default, revealed only when showPrices=true
    const withPriceJob = Core.clone(withDoneJob);
    withPriceJob.jobs.push({ id: 'j_prc_1', plate: 'ق ر 123', car: 'كيا سيراتو', tk: 'prctok1', status: 'open', created: Date.now() });
    withPriceJob.jl.push({ id: 'jl_prc_1', jobId: 'j_prc_1', t: 'l', name: 'تغيير زيت', qty: 1, price: 450, appr: 'ok' });
    await reqJson(port, '/api/ops', { method: 'POST', headers: { 'x-pin': '1234' }, body: { ops: Core.diff(withDoneJob, withPriceJob) } });
    const trHidden = await reqJson(port, '/api/track?t=prctok1');
    assert.strictEqual(trHidden.status, 200);
    assert.strictEqual(trHidden.json.showPrices, false);
    assert.strictEqual(trHidden.json.items[0].price, undefined, 'Hidden track item must omit price');
    const withPriceShown = Core.clone(withPriceJob);
    withPriceShown.jobs.find((x) => x.id === 'j_prc_1').showPrices = true;
    await reqJson(port, '/api/ops', { method: 'POST', headers: { 'x-pin': '1234' }, body: { ops: Core.diff(withPriceJob, withPriceShown) } });
    const trShown = await reqJson(port, '/api/track?t=prctok1');
    assert.strictEqual(trShown.status, 200);
    assert.strictEqual(trShown.json.showPrices, true);
    assert.strictEqual(trShown.json.items[0].price, 450, 'Shown track item must include price');

    const fb = await reqJson(port, '/api/track/feedback', {
      method: 'POST',
      body: { t: 'revtok1', rating: 5, comment: 'شغل محترم جداً' },
    });
    assert.strictEqual(fb.status, 200);
    assert.ok(fb.json.review && fb.json.review.rating === 5 && fb.json.review.comment === 'شغل محترم جداً');

    const postRevState = (await reqJson(port, '/api/state?rev=-1', { headers: { 'x-pin': '1234' } })).json.state;
    assert.ok(Array.isArray(postRevState.reviews) && postRevState.reviews.length === 1 && postRevState.reviews[0].rating === 5);

    // Public Customer Lounge TV Board (/api/board) — works without PIN and strips sensitive fields
    const preBoardState = Core.clone(postRevState);
    preBoardState.jobs.push({ id: 'j_tv_1', plate: 'أ ب 555', car: 'لانسر شارك', name: 'عميل سري', phone: '01099999999', col: '#1c1f24', bay: preBoardState.set.bays[0].id, status: 'open', pct: 65, created: Date.now() });
    preBoardState.jl.push({ id: 'jl_tv_1', jobId: 'j_tv_1', t: 'l', name: 'صيانة سرية', qty: 1, price: 950 });
    preBoardState.sup.push({ id: 'sup_1', name: 'النصر لقطع الغيار', phone: '01012345678' });
    preBoardState.pur.push({ id: 'pur_1', no: 1, date: Date.now(), dateKey: Core.ymd(), supId: 'sup_1', supName: 'النصر لقطع الغيار', items: [{ code: '100', name: 'تيل', qty: 2, cost: 300 }], total: 600, paid: 250, method: 'كاش' });
    preBoardState.supPays.push({ id: 'sp_1', date: Date.now(), dateKey: Core.ymd(), supId: 'sup_1', amt: 150, method: 'كاش' });
    await reqJson(port, '/api/ops', { method: 'POST', headers: { 'x-pin': '1234' }, body: { ops: Core.diff(postRevState, preBoardState) } });

    const boardRes = await reqJson(port, '/api/board');
    assert.strictEqual(boardRes.status, 200, '/api/board must work without PIN');
    assert.ok(boardRes.json && boardRes.json.ok && Array.isArray(boardRes.json.jobs));
    const tvJob = boardRes.json.jobs.find((x) => x.id === 'j_tv_1');
    assert.ok(tvJob && tvJob.plate === 'أ ب 555' && tvJob.pct === 65 && tvJob.bayName);
    const boardTxt = JSON.stringify(boardRes.json);
    assert.ok(!boardTxt.includes('01099999999') && !boardTxt.includes('عميل سري') && !boardTxt.includes('950'), '/api/board must never expose phones, names, or prices');

    const supSynced = (await reqJson(port, '/api/state?rev=-1', { headers: { 'x-pin': '1234' } })).json.state;
    assert.strictEqual(supSynced.sup.length, 1);
    assert.strictEqual(supSynced.pur.length, 1);
    assert.strictEqual(supSynced.supPays.length, 1);

    // Offline AI OBD, diagnostics, Mitsubishi intervals & suppliers checks
    const obdAns = AI.answer('كود عطل P0300', supSynced, { preferCloud: false });
    assert.ok(obdAns.matched && obdAns.text.includes('تفتفة عشوائية'));
    const tempAns = AI.answer('عربية بتسخن والحرارة بتعلى', supSynced, { preferCloud: false });
    assert.ok(tempAns.matched && tempAns.text.includes('الترموستات'));
    const schedAns = AI.answer('جدول صيانة لانسر شارك', supSynced, { preferCloud: false });
    assert.ok(schedAns.matched && schedAns.text.includes('DiaQueen'));
    const supAiAns = AI.answer('حسابات الموردين والآجل', supSynced, { preferCloud: false });
    assert.ok(supAiAns.matched && supAiAns.text.includes('النصر لقطع الغيار') && supAiAns.text.includes('200'));
    assert.ok(AI.buildSnapshot(supSynced).suppliersSummary.totalDebt === 200);

    console.log('✓ Server PIN auth, Master PIN (5555) delete/reset/backups, OTA bundle, /apk, /api/board, /chaching.mp3, print relay & customer review');
  } finally {
    if (closeSrv) closeSrv();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function testCloudServerProcess() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-cloud-test-'));
  const port = 3925;
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'cloud-server.js')], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dir, WORKSHOP_PIN: '5678' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    let healthy = false;
    for (let i = 0; i < 25; i++) {
      await new Promise((r) => setTimeout(r, 150));
      try {
        const res = await reqJson(port, '/api/health');
        if (res.status === 200 && res.json && res.json.ok) { healthy = true; break; }
      } catch (_) {}
    }
    assert.ok(healthy, 'cloud-server.js should start and answer /api/health');
    const blocked = await reqJson(port, '/api/state?rev=-1');
    assert.strictEqual(blocked.status, 401, 'cloud-server.js must require WORKSHOP_PIN even from localhost');
    const ok = await reqJson(port, '/api/state?rev=-1', { headers: { 'x-pin': '5678' } });
    assert.strictEqual(ok.status, 200);
    console.log('✓ cloud-server.js standalone startup, health check & default PIN');
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 150));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

(async () => {
  await testCoreSync();
  await testAssistantOffline();
  await testServerAndTrack();
  await testCloudServerProcess();
  console.log('\nALL INTEGRATION TESTS PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
