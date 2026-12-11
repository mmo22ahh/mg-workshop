const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');

const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-e2e-'));
process.env.DEMO_APP_DATA = tmpData;

function cleanup() {
  try { fs.rmSync(tmpData, { recursive: true, force: true }); } catch (_) {}
}

// Intercept BrowserWindow load to run inside real Electron main window
const consoleErrors = [];
const failedLoads = [];

app.on('browser-window-created', (_ev, win) => {
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3) consoleErrors.push(message);
  });
  win.webContents.on('did-fail-load', (_e, code, desc) => {
    failedLoads.push(`${code}: ${desc}`);
  });
  win.webContents.once('did-finish-load', async () => {
    try {
      // Wait for boot IIFE + initial /api/state poll
      await win.webContents.executeJavaScript(`
        new Promise((res, rej) => {
          const t0 = Date.now();
          (function wait() {
            if (typeof D !== 'undefined' && D.parts && D.parts.length >= 3 && document.querySelector('#nav')) return res(true);
            if (Date.now() - t0 > 6000) return rej(new Error('App state did not load'));
            setTimeout(wait, 80);
          })();
        })
      `);

      // 1. Create a car on bay b1, add part 1003 (brakes) + labor line
      const step1 = await win.webContents.executeJavaScript(`
        (async () => {
          nbay = 'b1';
          go('new');
          document.querySelector('#npl').value = 'س م ن 777';
          document.querySelector('#ncar').value = 'لانسر';
          document.querySelector('#nname').value = '';
          addCar();
          await new Promise(r => setTimeout(r, 150));
          selZone('brakes');
          scan('1003');
          document.querySelector('#mpn').value = 'حساس كرنك';
          document.querySelector('#mpq').value = '1';
          document.querySelector('#mpp').value = '800';
          document.querySelector('#mpo').value = 'p1';
          onMpoChange();
          document.querySelector('#mpcomm').value = '10';
          addManualPart();
          document.querySelector('#mpn').value = 'مرآة يمين';
          document.querySelector('#mpq').value = '1';
          document.querySelector('#mpp').value = '600';
          document.querySelector('#mpo').value = 'ext';
          onMpoChange();
          document.querySelector('#mpex').value = 'كاش';
          addManualPart();
          document.querySelector('#ld').value = 'فحص فرامل';
          document.querySelector('#lp').value = '150';
          addLabor();
          await new Promise(r => setTimeout(r, 200));
          const partAfter = D.parts.find(p => p.code === '1003');
          return { jobs: D.jobs.length, lines: D.jl.length, qty1003: partAfter ? partAfter.qty : -1 };
        })()
      `);
      assert.strictEqual(step1.jobs, 1, 'Should create 1 open job');
      assert.strictEqual(step1.lines, 4, 'Should add 1 stock part + 1 partner part + 1 external part + 1 labor line');
      assert.strictEqual(step1.qty1003, 5, 'Scanning 1003 (init 6) should leave qty 5');

      // 2. Test Smart Assistant view (offline part pull query)
      const step2 = await win.webContents.executeJavaScript(`
        (async () => {
          go('ai');
          document.querySelector('#aiq').value = 'اتسحب كام من تيل الفرامل وباقي كام؟';
          await sendAi();
          const last = aiLog[aiLog.length - 1];
          return last ? last.t : '';
        })()
      `);
      assert.ok(step2.includes('1') && step2.includes('5'), 'Assistant should report 1 pulled and 5 remaining: ' + step2);

      // 3. Test Reports view & buildAuditSheets 4-sheet audit model
      const step3 = await win.webContents.executeJavaScript(`
        (() => {
          go('dash');
          const txt = document.querySelector('#app').innerText;
          const sheets = buildAuditSheets();
          return {
            hasAuditBtn: txt.includes('السجل الشامل والجرد'),
            ledgerRows: sheets.ledger.length,
            firstPartName: sheets.ledger[0] ? sheets.ledger[0]['البند'] : '',
            stockAuditCount: sheets.stockAudit.length,
            hasXlsx: typeof XLSX !== 'undefined'
          };
        })()
      `);
      assert.strictEqual(step3.hasAuditBtn, true);
      assert.strictEqual(step3.hasXlsx, true);
      assert.strictEqual(step3.ledgerRows, 4);
      assert.strictEqual(step3.stockAuditCount, 3);

      // 4. Checkout open job into invoice + partners ledger + return + quotes + roles + weekly payroll & attendance + cash drawer & Settings IPC
      const step4 = await win.webContents.executeJavaScript(`
        (async () => {
          openJob(D.jobs[0].id);
          await new Promise(r => setTimeout(r, 100));
          await finishJob(0);
          await new Promise(r => setTimeout(r, 200));
          const inv0 = D.invs[0];
          const workshopProfit = pr(inv0); // 100 on 1003 + 150 labor = 250 (0 from partner part 800)
          const invPrinted = invHTML(inv0);
          // Check Partners tab
          go('partners');
          await new Promise(r => setTimeout(r, 80));
          const ptBefore = partnerStats('p1');
          document.querySelector('#ppa').value = '300';
          document.querySelector('#ppn').value = 'دفعة أولى';
          payPartner('p1');
          await new Promise(r => setTimeout(r, 80));
          const ptAfter = partnerStats('p1');
          // Check Return on closed invoice (return 1x 1003 for cash 350)
          go('his');
          await new Promise(r => setTimeout(r, 80));
          openRet(inv0.id);
          document.querySelectorAll('.retq')[0].value = '1';
          confirmRet(inv0.id);
          await new Promise(r => setTimeout(r, 80));
          const qtyAfterReturn = D.parts.find(p => p.code === '1003').qty;
          // Check Customers page: all customers visible, search by plate/phone & open visit history
          go('cus');
          await new Promise(r => setTimeout(r, 80));
          openCust(D.cust[0].id);
          const custHistHtml = document.querySelector('#custd').innerText;
          q = '777';
          drawCus();
          const custFilteredCount = document.querySelectorAll('#cusl tr').length - 1;
          q = '';
          // Check Quotation creation & convert to job
          go('quotes');
          document.querySelector('#qc').value = 'سامي';
          document.querySelector('#qcar').value = 'أتراج';
          document.querySelector('#qpl').value = 'ك م ل 11';
          document.querySelector('#qln').value = '1001';
          document.querySelector('#qlp').value = '90';
          addQLine();
          saveQuote();
          await new Promise(r => setTimeout(r, 80));
          convertQuote(D.quotes[0].id);
          await new Promise(r => setTimeout(r, 80));
          const qty1001AfterConvert = D.parts.find(p => p.code === '1001').qty;

          go('emp');
          document.querySelector('#en').value = 'حسن فني';
          document.querySelector('#er').value = 'فرامل';
          document.querySelector('#es').value = '1800';
          document.querySelector('#ec').value = '10';
          addEmp();
          await new Promise(r => setTimeout(r, 100));
          const days = weekDays(0);
          const eid = D.emp[0].id;
          // Mark Monday absent ('p' -> 'a' = 2 clicks) and Sunday overtime (+1 day = 1 click)
          toggleAtt(eid, ymd(days[0]), false);
          toggleAtt(eid, ymd(days[0]), false);
          toggleAtt(eid, ymd(days[6]), true);
          await new Promise(r => setTimeout(r, 80));
          const empCalc = empS(D.emp[0], 0);
          payRest(eid);
          await new Promise(r => setTimeout(r, 100));
          const empAfterPay = empS(D.emp[0], 0);
          // Cash drawer & custody flow
          go('cash');
          await new Promise(r => setTimeout(r, 100));
          document.querySelector('#ck').value = 'in';
          document.querySelector('#ca').value = '3000';
          document.querySelector('#cnote').value = 'عهدة أول اليوم';
          addCashOp();
          await new Promise(r => setTimeout(r, 100));
          const cBefore = cashSum(cashDay);
          document.querySelector('#ccnt').value = String(cBefore.expected - 50);
          document.querySelector('#ccln').value = 'فرق تجريبي';
          closeDrawer();
          await new Promise(r => setTimeout(r, 100));
          const cAfter = cashSum(cashDay);
          go('set');
          await new Promise(r => setTimeout(r, 150));
          const customDims = invDims({ size: 'custom', wMm: 58, hMm: 120, mMm: 2 });
          D.set.inv = { ...D.set.inv, size: 'custom', wMm: 58, hMm: 120, mMm: 2, marks: 0, sign: 1, groupZones: 0 };
          const customInvHtml = invHTML(inv0);
          const dayPdfHtml = auditPdfHTML('day');
          const dayPdfRes = await pdfAudit('day', { silentPath: ${JSON.stringify(path.join(tmpData, 'audit-day.pdf'))} });
          const cfg = await desk.getConnectionConfig();
          // Roles check: must add admin first (never allow cashier-only lockout), then cashier & test role visibility
          document.querySelector('#unm').value = 'أحمد مدير';
          document.querySelector('#url').value = 'admin';
          document.querySelector('#upn').value = '1111';
          addUser();
          document.querySelector('#unm').value = 'كريم كاشير';
          document.querySelector('#url').value = 'cashier';
          document.querySelector('#upn').value = '2222';
          addUser();
          userLogin('2222');
          const cashierCanSeeDash = canSee('dash');
          const cashierCanSeePartners = canSee('partners');
          return {
            invs: D.invs.length,
            custAutoSaved: D.cust.some(c => c.plate === 'س م ن 777'),
            custHistHasItems: custHistHtml.includes('تيل فرامل أمامي') && custHistHtml.includes('فحص فرامل'),
            custFilteredCount,
            invTotal: inv0 ? inv0.total : 0,
            workshopProfit,
            hasPartnerMark: invPrinted.includes('(ش1)'),
            hasExtMark: invPrinted.includes('(خ)'),
            partnerNameLeakInInv: invPrinted.includes('الشريك الأول'),
            ptTotal: ptBefore.total,
            ptRemAfter: ptAfter.rem,
            extCashOut: cBefore.extCashOut,
            qtyAfterReturn,
            qty1001AfterConvert,
            auditCount: (D.audit || []).length,
            empDaily: empCalc.daily,
            empAbsDed: empCalc.absDed,
            empSunOt: empCalc.sunOt,
            empNetBefore: empCalc.net,
            empNetAfter: empAfterPay.net,
            cashClosedDiff: cAfter.closed ? cAfter.closed.diff : 0,
            customDimW: customDims.w,
            customDimH: customDims.h,
            customDimRoll: customDims.roll,
            customInvHas58mm: customInvHtml.includes('58mm'),
            customInvHasSign: customInvHtml.includes('توقيع المستلم'),
            customInvHidesMarks: !customInvHtml.includes('(ش1)'),
            pdfHasPageBreak: dayPdfHtml.includes('page-break-before:always'),
            pdfHasInvCard: dayPdfHtml.includes('class="pdf-inv"') && dayPdfHtml.includes('تيل فرامل أمامي'),
            pdfHasSummaryTable: dayPdfHtml.includes('ملخص المسحوبات والأصناف'),
            pdfSavedOk: !!(dayPdfRes && dayPdfRes.ok && dayPdfRes.size > 1000),
            cashierCanSeeDash,
            cashierCanSeePartners,
            mode: cfg.mode,
            isElectron: desk.isElectron
          };
        })()
      `);
      assert.strictEqual(step4.invs, 1, 'Should close job into 1 invoice');
      assert.strictEqual(step4.custAutoSaved, true, 'Customer should auto-save by plate even when name is empty');
      assert.strictEqual(step4.custHistHasItems, true, 'Clicking customer must show full visit items history');
      assert.strictEqual(step4.custFilteredCount, 1, 'Searching customer by plate/phone should filter cleanly');
      assert.strictEqual(step4.invTotal, 1900, 'Invoice total = 350 + 800 + 600 + 150 = 1900');
      assert.strictEqual(step4.workshopProfit, 330, 'Workshop profit = 100 (1003) + 80 (10% of 800) + 0 (ext) + 150 (labor) = 330');
      assert.strictEqual(step4.hasPartnerMark, true, 'Printed invoice should include discreet mark (ش1)');
      assert.strictEqual(step4.hasExtMark, true, 'Printed invoice should include discreet external mark (خ)');
      assert.strictEqual(step4.partnerNameLeakInInv, false, 'Full partner name must NEVER appear on printed customer invoice');
      assert.strictEqual(step4.ptTotal, 720, 'Partner net = 800 - 10% workshop share (80) = 720');
      assert.strictEqual(step4.ptRemAfter, 420);
      assert.strictEqual(step4.extCashOut, 600, 'External cash part 600 must deduct from cash drawer');
      assert.strictEqual(step4.qtyAfterReturn, 6, 'Returning 1x 1003 should restore qty from 5 back to 6');
      assert.strictEqual(step4.qty1001AfterConvert, 19, 'Converting quote should deduct 1x 1001 (20 -> 19)');
      assert.ok(step4.auditCount >= 2, 'Audit log should record partner payout & invoice return');
      assert.strictEqual(step4.empDaily, 300);
      assert.strictEqual(step4.empAbsDed, 300);
      assert.strictEqual(step4.empSunOt, 300);
      assert.strictEqual(step4.empNetBefore, 1800);
      assert.strictEqual(step4.empNetAfter, 0);
      assert.strictEqual(step4.cashClosedDiff, -50);
      assert.strictEqual(step4.customDimW, 58, 'Custom paper width should be 58mm');
      assert.strictEqual(step4.customDimH, 120, 'Custom paper height should be 120mm');
      assert.strictEqual(step4.customDimRoll, true, '58mm custom paper should enable thermal roll layout');
      assert.strictEqual(step4.customInvHas58mm, true, 'Custom invoice HTML should use 58mm width');
      assert.strictEqual(step4.customInvHasSign, true, 'Enabling sign toggle should render signature line');
      assert.strictEqual(step4.customInvHidesMarks, true, 'Disabling marks toggle should hide (ش1)');
      assert.strictEqual(step4.pdfHasPageBreak, true, 'Audit PDF must put withdrawn items summary on last page');
      assert.strictEqual(step4.pdfHasInvCard, true, 'Audit PDF must stack all invoices for the period');
      assert.strictEqual(step4.pdfHasSummaryTable, true, 'Audit PDF must include summary of withdrawn items');
      assert.strictEqual(step4.pdfSavedOk, true, 'Electron printToPDF must generate non-empty PDF file');
      assert.strictEqual(fs.existsSync(path.join(tmpData, 'audit-day.pdf')), true, 'PDF file should exist on disk');
      assert.strictEqual(step4.cashierCanSeeDash, false, 'Cashier should not see profit reports');
      assert.strictEqual(step4.cashierCanSeePartners, true, 'Cashier can see Partners tab');
      assert.strictEqual(step4.mode, 'local');
      assert.strictEqual(step4.isElectron, true);

      assert.strictEqual(failedLoads.length, 0, 'Unexpected failed loads: ' + failedLoads.join('; '));
      assert.strictEqual(consoleErrors.length, 0, 'Unexpected console errors: ' + consoleErrors.join('; '));

      console.log('✓ Electron E2E passed (create car -> X-Ray/part scan -> AI assistant -> Reports/Audit -> checkout -> Settings IPC)');
      cleanup();
      app.exit(0);
    } catch (err) {
      console.error('E2E FAILED:', err);
      cleanup();
      app.exit(1);
    }
  });
});

// Boot the real main.js entrypoint
require('../main.js');
