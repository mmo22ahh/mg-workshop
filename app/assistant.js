(function () {
  const C = typeof Core !== 'undefined' ? Core : typeof module !== 'undefined' && module.exports ? require('./core.js') : null;
  const AR_DIG = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };
  const normAr = (s) =>
    String(s || '')
      .replace(/[٠-٩]/g, (d) => AR_DIG[d] || d)
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase();

  const normPlate = (s) => normAr(s).replace(/[\s\-_/]+/g, '');
  const fmt = (v) => (+v || 0).toLocaleString('en', { maximumFractionDigits: 2 }) + ' ج.م';
  const ymd = (d) => (C ? C.ymd(d) : new Date(d || Date.now()).toISOString().slice(0, 10));
  const r2 = (v) => (C ? C.r2(v) : Math.round((+v || 0) * 100) / 100);
  const lineRetQty = (inv, idx) => (C ? C.lineRetQty(inv, idx) : 0);
  const invNet = (inv) => (C ? C.invNet(inv) : Math.max(0, +inv.total || 0));
  const invProfit = (inv) => (C ? C.invProfit(inv) : 0);

  function parseKm(s) {
    const d = normAr(s).replace(/[^\d]/g, '');
    if (!d) return 0;
    const v = parseInt(d, 10);
    return v > 0 && v < 10000000 ? v : 0;
  }

  function getRange(normQ) {
    const now = new Date();
    const todayKey = ymd(now);
    const m = now.getMonth(),
      y = now.getFullYear();

    const isoM = normQ.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    if (isoM) {
      const target = isoM[1];
      return { label: 'يوم ' + target, dk: target, ok: (ts, dk) => (dk || ymd(ts)) === target };
    }
    if (/اول امبارح|اول امس/.test(normQ)) {
      const d = new Date(now);
      d.setDate(d.getDate() - 2);
      const dk = ymd(d);
      return { label: 'أول امبارح (' + dk + ')', dk, ok: (ts, k) => (k || ymd(ts)) === dk };
    }
    if (/امبارح|امس/.test(normQ)) {
      const yd = new Date(now);
      yd.setDate(yd.getDate() - 1);
      const dk = ymd(yd);
      return { label: 'امبارح (' + dk + ')', dk, ok: (ts, k) => (k || ymd(ts)) === dk };
    }
    if (/النهارده|نهارده|اليوم/.test(normQ)) {
      return { label: 'النهاردة', dk: todayKey, ok: (ts, k) => (k || ymd(ts)) === todayKey };
    }
    const lastDaysM = normQ.match(/اخر\s*(\d+)\s*(يوم|ايام)/);
    if (lastDaysM) {
      const nDays = Math.max(1, Math.min(365, parseInt(lastDaysM[1], 10)));
      const cut = new Date(y, m, now.getDate() - (nDays - 1)).getTime();
      return { label: 'آخر ' + nDays + ' أيام', ok: (ts) => (+ts || 0) >= cut };
    }
    if (/اسبوعين|١٤ يوم|14 يوم/.test(normQ)) {
      const cut = new Date(y, m, now.getDate() - 13).getTime();
      return { label: 'آخر 14 يوم', ok: (ts) => (+ts || 0) >= cut };
    }
    if (/اسبوع|٧ ايام|7 ايام/.test(normQ)) {
      const cut = new Date(y, m, now.getDate() - 6).getTime();
      return { label: 'آخر 7 أيام', ok: (ts) => (+ts || 0) >= cut };
    }
    if (/الشهر اللي فات|الشهر الماضي|شهر فات/.test(normQ)) {
      const pm = m === 0 ? 11 : m - 1,
        py = m === 0 ? y - 1 : y;
      return {
        label: 'الشهر الماضي',
        ok: (ts) => {
          const d = new Date(ts);
          return d.getMonth() === pm && d.getFullYear() === py;
        },
      };
    }
    if (/الشهر|شهر/.test(normQ)) {
      return {
        label: 'الشهر الحالي',
        ok: (ts) => {
          const d = new Date(ts);
          return d.getMonth() === m && d.getFullYear() === y;
        },
      };
    }
    return { label: 'كل الفترة', dk: '', ok: () => true };
  }

  function collectPulls(D, range) {
    const map = new Map();
    const add = (key, entry) => {
      if (!key) return;
      if (!map.has(key)) map.set(key, { qty: 0, rev: 0, prof: 0, entries: [] });
      const b = map.get(key);
      b.qty += entry.qty;
      b.rev += entry.rev;
      b.prof += entry.prof;
      b.entries.push(entry);
    };

    for (const inv of D.invs || []) {
      if (!range.ok(inv.date, inv.dateKey)) continue;
      (inv.lines || []).forEach((l, idx) => {
        if (l.t !== 'p' || l.appr === 'no') return;
        const nq = Math.max(0, (+l.qty || 0) - lineRetQty(inv, idx));
        if (!nq) return;
        const pr = +l.price || 0;
        const co = +l.cost || 0;
        const prof =
          l.partnerId === 'ext' ? 0 : l.partnerId ? nq * pr * ((+l.wComm || 0) / 100) : nq * (pr - co);
        const ent = { src: 'فاتورة #' + (inv.no || 'مؤقت'), qty: nq, rev: nq * pr, prof };
        if (l.code) add('c:' + normAr(l.code), ent);
        if (l.name) add('n:' + normAr(l.name), ent);
      });
    }

    const openJobs = new Map((D.jobs || []).filter((j) => j.status === 'open').map((j) => [j.id, j]));
    for (const l of D.jl || []) {
      if (l.t !== 'p' || l.appr === 'no') continue;
      const j = openJobs.get(l.jobId);
      if (!j || !range.ok(j.created || Date.now(), ymd(j.created || Date.now()))) continue;
      const qty = +l.qty || 0,
        pr = +l.price || 0,
        co = +l.cost || 0;
      const prof =
        l.partnerId === 'ext' ? 0 : l.partnerId ? qty * pr * ((+l.wComm || 0) / 100) : qty * (pr - co);
      const ent = { src: 'عربية مفتوحة (' + (j.plate || j.car || 'ورشة') + ')', qty, rev: qty * pr, prof };
      if (l.code) add('c:' + normAr(l.code), ent);
      if (l.name) add('n:' + normAr(l.name), ent);
    }
    return map;
  }

  const STOP = new Set([
    'في', 'من', 'علي', 'الي', 'عن', 'كام', 'كم', 'قد', 'ايه', 'اتسحب', 'اتسحبت', 'سحب', 'مسحوب',
    'اتباع', 'فاضل', 'باقي', 'متبقي', 'موجود', 'رصيد', 'مخزن', 'المخزن', 'قطعه', 'قطع', 'غيار',
    'النهارده', 'اليوم', 'امبارح', 'اول', 'الشهر', 'شهر', 'اسبوع', 'الاسبوع', 'كل', 'الفتره', 'ده', 'دي',
    'دوت', 'دا', 'هنا', 'عندي', 'سعر', 'ثمن', 'تمن', 'بكام', 'عاوز', 'اعرف', 'قولي', 'قلي', 'هل', 'لو',
    'غير', 'اتغير', 'اتغيرت', 'امتي', 'عداد', 'عربيه', 'سياره', 'عميل', 'فاتوره', 'رقم', 'بتاع', 'تحت',
  ]);

  function tokenize(normQ) {
    return normQ
      .split(/[\s؟?!.,،:()#/]+/)
      .map((t) => t.replace(/^ال/, ''))
      .filter((t) => t.length >= 2 && !STOP.has(t) && !STOP.has('ال' + t));
  }

  function findParts(normQ, parts) {
    const tokens = tokenize(normQ);
    const scored = [];
    for (const p of parts || []) {
      if (p.archived) continue;
      const pc = normAr(p.code),
        pn = normAr(p.name),
        pg = normAr(p.cat);
      let s = 0;
      if (pc && normQ.includes(pc)) s += 100;
      if (pn && normQ.includes(pn)) s += 90;
      for (const tok of tokens) {
        if (pc === tok) s += 80;
        else if (pc.includes(tok)) s += 35;
        if (pn.includes(tok)) s += 25;
        else if (pg.includes(tok)) s += 10;
      }
      if (s > 0) scored.push({ p, s });
    }
    scored.sort((a, b) => b.s - a.s);
    return scored.slice(0, 5).map((x) => x.p);
  }

  function findMatchingCustomer(normQ, D) {
    const nqPlate = normPlate(normQ);
    const cust = D.cust || [];
    let best = cust.find((c) => c.plate && normPlate(c.plate).length >= 3 && nqPlate.includes(normPlate(c.plate)));
    if (best) return best;
    best = cust.find((c) => c.phone && normAr(c.phone).length >= 6 && normQ.includes(normAr(c.phone)));
    if (best) return best;
    best = cust.find((c) => c.name && normAr(c.name).length >= 3 && normQ.includes(normAr(c.name)));
    return best || null;
  }

  function invsForTarget(normQ, D) {
    const cu = findMatchingCustomer(normQ, D);
    const invs = D.invs || [];
    if (cu) {
      const cp = normPlate(cu.plate),
        cph = normAr(cu.phone);
      return {
        label: cu.name + (cu.plate ? ' (' + cu.plate + ')' : ''),
        cu,
        list: invs
          .filter(
            (i) =>
              i.cid === cu.id ||
              (cp && i.c && normPlate(i.c.plate) === cp) ||
              (cph.length >= 6 && i.c && normAr(i.c.phone) === cph)
          )
          .sort((a, b) => b.date - a.date),
      };
    }
    const toks = tokenize(normQ).filter((t) => t.length >= 3);
    for (const inv of invs) {
      const pl = normPlate(inv.c && inv.c.plate);
      if (pl.length >= 3 && normPlate(normQ).includes(pl)) {
        return {
          label: ((inv.c && inv.c.car) || 'سيارة') + ' (' + inv.c.plate + ')',
          cu: null,
          list: invs.filter((x) => x.c && normPlate(x.c.plate) === pl).sort((a, b) => b.date - a.date),
        };
      }
      if (toks.some((t) => normAr((inv.c && inv.c.car) || '').includes(t))) {
        const matchCar = inv.c.car;
        const hits = invs.filter((x) => x.c && normAr(x.c.car) === normAr(matchCar)).sort((a, b) => b.date - a.date);
        if (hits.length) return { label: matchCar, cu: null, list: hits };
      }
    }
    return null;
  }

  function invTechShare(inv, empObj, empList) {
    const ids = Array.isArray(inv.eids) && inv.eids.length ? inv.eids : [];
    if (ids.length) {
      if (!ids.includes(empObj.id)) return 0;
      return 1 / ids.length;
    }
    if (inv.eid === empObj.id) return 1;
    const raw = String((inv.c && inv.c.tech) || '').trim();
    if (!raw) return 0;
    const parts = raw.split(/[,،/+|]+/).map((s) => normAr(s)).filter(Boolean);
    const mine = parts.includes(normAr(empObj.name));
    return mine ? 1 / Math.max(1, parts.length) : 0;
  }

  function answer(rawQ, D, opts) {
    const normQ = normAr(rawQ);
    if (!normQ) return { matched: false, text: '' };
    const preferCloud = !!(opts && opts.preferCloud);
    const obdRaw = String(rawQ || '').toUpperCase().match(/\b[PBCU][0-9A-F]{4}\b/g);
    const isAdvisoryOrDiag = /ترج|رجه|اهتزاز|صوت|تصفير|طقطقه|خبط|سخون|بتسخن|حراره|غليان|بتقطع|تقطع|تفتف|بتدور|دواره|مارش|دينامو|تكييف|فريون|لمبه|تشخيص|كود\s*عطل|تنصحني|رايك|ليه|ليش|اعمل\s*ايه|افضل|احسن|مقارنه بين|عطل|جدول صيان|ميتسوبيشي|لانسر|اكليبس|باجيرو|اكسباندر|اتراج|اوتلاندر/.test(normQ);
    const range = getRange(normQ);
    const parts = D.parts || [],
      invs = D.invs || [],
      jobs = D.jobs || [],
      jl = D.jl || [],
      quotes = D.quotes || [],
      reviews = D.reviews || [],
      sup = D.sup || [],
      pur = D.pur || [],
      supPays = D.supPays || [];
    const cust = D.cust || [],
      emp = D.emp || [],
      exp = D.exp || [],
      pays = D.pays || [];

    // 0. Program How-To Help
    if (/ازاي|كيف|فين\s+(زرار|شاشه|صفحه|مكان)|طريقه\s+(حذف|مسح|اضافه|طباعه|تقفيل)|كود\s+المسح/.test(normQ)) {
      const tips = [];
      if (/مدير|مستخدم|كاشير|صلاحيات/.test(normQ)) {
        tips.push('• **إدارة أو حذف المديرين والمستخدمين:** الإعدادات ← الورشة والمستخدمين ← المستخدمين والصلاحيات ← هتلاقي قدام كل حساب (تعديل / إيقاف / حذف) وكمان زرار "مسح الكل".');
      }
      if (/فاتوره|مرتجع|حذف/.test(normQ)) {
        tips.push('• **تعديل/مرتجع/حذف فاتورة:** الفواتير والعملاء ← اضغط تعديل أو مرتجع، وللحذف النهائي كود المدير العام الخاص الافتراضي **5555** (تقدر تغيّره من الإعدادات).');
      }
      if (/جرد|pdf|طباع/.test(normQ)) {
        tips.push('• **جرد PDF المخصص:** من التقارير والجرد أو الفواتير ← اضغط **جرد PDF** ← اختار الفترة والشيفت أو "فواتير بس" أو "ملخص بس"، والنظام بيرص الفواتير ذكياً حسب حجمها عشان يوفر الورق.');
      }
      if (/سجل|صيان|عداد/.test(normQ)) {
        tips.push('• **سجل صيانات العربية بالقطعة والعداد:** افتح العربية جوه الورشة ← اضغط **سجل الصيانات والعداد**، أو من شاشة العملاء افتح ملف العميل واختر تاب السجل.');
      }
      if (/مقايس|عرض\s*سعر/.test(normQ)) {
        tips.push('• **المقايسات (عروض الأسعار):** الورشة والبيع ← المقايسات (تقدر تضيف قطع وكومبو من غير ما يخصم من المخزن، وتطبعها أو تنسخها واتساب أو تحولها لأمر شغل).');
      }
      if (/مورد|فاتوره شراء|توريد/.test(normQ)) {
        tips.push('• **الموردين وفواتير الشراء:** افتح **المخزن والأطقم** ← تاب **الموردين والشراء** ← سجل الموردين أو اضغط **+ فاتورة شراء** عشان تزود الكميات وتحدّث سعر الشراء وتخصم المدفوع من الخزنة تلقائياً.');
      }
      if (/شاشه|صاله|انتظار|تلفزيون|tv/.test(normQ)) {
        tips.push('• **شاشة صالة انتظار العملاء:** من شاشة **الورشة والبيع** اضغط **شاشة الانتظار**، أو افتح على شاشة العرض رابط `http://[عنوان السيرفر]/?tv=1` لعرض حالة العربيات فقط بدون أي أسعار أو أرقام عملاء.');
      }
      if (/اختصار|كيبورد/.test(normQ)) {
        tips.push('• **اختصارات الكيبورد السريعة:** اضغط زرار **اختصارات** أعلى الشاشة أو `F1` / `Cmd+/` (على الماك) / `Ctrl+/` (على الويندوز) في أي وقت.');
      }
      if (tips.length) return { matched: true, text: '**طريقة الاستخدام في البرنامج:**\n' + tips.join('\n') };
    }

    // 1. Advisory / Mechanic Troubleshooting (defer to Cloud LLM when API key is configured)
    if (preferCloud && (isAdvisoryOrDiag || (obdRaw && obdRaw.length))) {
      return { matched: false, text: '' };
    }

    // 1b. Specific Invoice Lookup by number ("فاتورة 105" / "رقم 105")
    const invNoM = !/شراء|مورد/.test(normQ) && normQ.match(/(?:فاتوره|مستند)\s*(?:رقم|#)?\s*(\d+)/);
    if (invNoM) {
      const targetNo = invNoM[1];
      const inv = invs.find((i) => String(i.no || '') === targetNo);
      if (!inv) return { matched: true, text: `مفيش فاتورة محفوظة برقم **#${targetNo}**.` };
      const nt = invNet(inv),
        paid = +inv.paid || 0,
        rem = r2(Math.max(0, nt - paid));
      const linesTxt = (inv.lines || [])
        .map((l, idx) => `   ${idx + 1}. ${l.name} × ${l.qty} = ${fmt(r2(l.qty * l.price))}`)
        .join('\n');
      return {
        matched: true,
        text: [
          `**تفاصيل فاتورة #${inv.no} (${new Date(inv.date).toLocaleString('ar-EG')}):**`,
          `• العميل: **${(inv.c && inv.c.name) || '—'}** | السيارة: **${(inv.c && inv.c.car) || '—'}** ${inv.c && inv.c.plate ? '(' + inv.c.plate + ')' : ''}${inv.c && inv.c.km ? ' | عداد: ' + inv.c.km + ' كم' : ''}`,
          inv.c && inv.c.tech ? `• الفني: **${inv.c.tech}**` : '',
          `• البنود:\n${linesTxt}`,
          `• الصافي: **${fmt(nt)}** | المدفوع (${inv.method || 'كاش'}): **${fmt(paid)}**${rem > 0 ? ' | المتبقي: **' + fmt(rem) + '**' : ' (مدفوعة بالكامل)'}`,
          `• ربح الفاتورة: **${fmt(invProfit(inv))}**`,
        ]
          .filter(Boolean)
          .join('\n'),
      };
    }

    // 2. Comprehensive Overview / Daily Analysis / Comparison
    if (/وضع الورشه|تحليل الورشه|ملخص شامل|تقرير شامل|قارن|مقارنه|اخبار الشغل|الدنيا عامله/.test(normQ)) {
      const todayK = ymd(Date.now());
      const yestD = new Date();
      yestD.setDate(yestD.getDate() - 1);
      const yestK = ymd(yestD);
      const tInvs = invs.filter((i) => (i.dateKey || ymd(i.date)) === todayK);
      const yInvs = invs.filter((i) => (i.dateKey || ymd(i.date)) === yestK);
      const tSales = r2(tInvs.reduce((a, i) => a + invNet(i), 0)),
        tProf = r2(tInvs.reduce((a, i) => a + invProfit(i), 0));
      const ySales = r2(yInvs.reduce((a, i) => a + invNet(i), 0));
      const tExp = r2(exp.filter((x) => (x.dateKey || ymd(x.date)) === todayK).reduce((a, x) => a + (+x.amt || 0), 0));
      const cs = C ? C.cashSummary(D, todayK) : null;
      const op = jobs.filter((j) => j.status === 'open');
      const lowCnt = parts.filter((p) => !p.archived && (+p.qty || 0) <= (p.min == null ? 2 : +p.min)).length;
      const rec = r2(invs.reduce((a, i) => a + Math.max(0, invNet(i) - (+i.paid || 0)), 0));
      const diffSales = r2(tSales - ySales);
      const ch = cs && cs.channels ? cs.channels : {};
      const chList = Object.entries(ch)
        .filter(([k, v]) => k !== 'كاش' && (v.in > 0 || v.out > 0 || v.net !== 0))
        .map(([k, v]) => `${k}: **${fmt(v.net)}**`)
        .join(' | ');
      return {
        matched: true,
        text: [
          `**التقرير التنفيذي للورشة (${todayK}):**`,
          `• فواتير اليوم: **${tInvs.length}** فاتورة بمبيعات **${fmt(tSales)}** (${yInvs.length || ySales ? (diffSales >= 0 ? 'أعلى من امبارح بـ ' + fmt(diffSales) : 'أقل من امبارح بـ ' + fmt(Math.abs(diffSales))) : 'ربح الفواتير ' + fmt(tProf)})`,
          `• إجمالي ربح الفواتير اليوم: **${fmt(tProf)}** | المصروفات اليوم: **${fmt(tExp)}**`,
          cs ? `• كاش الدرج المتوقع: **${fmt(cs.expected)}**${chList ? ' | الحسابات: ' + chList : ''} | إجمالي السيولة: **${fmt(cs.totalLiquid != null ? cs.totalLiquid : cs.expected + cs.nonCash)}**` : '',
          `• الورشة الآن: **${op.length}** عربية مفتوحة | نواقص المخزن: **${lowCnt}** صنف | مستحقات بره: **${fmt(rec)}**`,
        ]
          .filter(Boolean)
          .join('\n'),
      };
    }

    // 3. Vehicle Service History / Odometer Lookup ("العربية ... غيرت إيه / إمتى / عداد")
    const histIntent = /تاريخ صيان|سجل صيان|غيرت|اتغير|اتغيرت|امتي|عداد|كيلو|ايه اللي اتعمل|زيارات/.test(normQ);
    const carTarget = invsForTarget(normQ, D);
    if (carTarget && (histIntent || /عربيه|سياره|لوحه|عميل/.test(normQ)) && !/مديون|عليه|مستحقات|اجل/.test(normQ)) {
      if (!carTarget.list.length) {
        return { matched: true, text: `**${carTarget.label}** ملهوش فواتير صيانة مسجلة لسه.` };
      }
      const filterToks = tokenize(normQ).filter((t) => {
        const cn = normAr(carTarget.label);
        return !cn.includes(t) && t.length >= 2;
      });
      const hits = [];
      for (const inv of carTarget.list) {
        const ikm = parseKm(inv.c && inv.c.km);
        (inv.lines || []).forEach((l, idx) => {
          if (l.appr === 'no') return;
          const nq = Math.max(0, (+l.qty || 0) - lineRetQty(inv, idx));
          if (!nq) return;
          if (!filterToks.length || filterToks.some((t) => normAr(l.name).includes(t))) {
            hits.push({
              date: inv.date,
              days: Math.max(0, Math.floor((Date.now() - inv.date) / 864e5)),
              invNo: inv.no,
              km: inv.c && inv.c.km ? inv.c.km : '',
              kmN: ikm,
              name: l.name,
              qty: nq,
              price: +l.price || 0,
            });
          }
        });
      }
      if (!hits.length) {
        return { matched: true, text: `لقيت **${carTarget.list.length}** زيارة لـ **${carTarget.label}** بس مفيش بند مطابق للبحث ده فيها.` };
      }
      const maxKm = carTarget.list.reduce((m, i) => Math.max(m, parseKm(i.c && i.c.km)), 0);
      return {
        matched: true,
        text: [
          `**سجل صيانات ${carTarget.label}** (${carTarget.list.length} زيارة):`,
          ...hits.slice(0, 12).map((h) => {
            const kmDiff = maxKm > 0 && h.kmN > 0 && maxKm > h.kmN ? ` (مشي من وقتها +${(maxKm - h.kmN).toLocaleString('en')} كم)` : '';
            return `• **${h.name}** (${h.qty}) — بتاريخ ${new Date(h.date).toLocaleDateString('ar-EG')} (منذ ${h.days} يوم)${h.km ? ' — عداد **' + h.km + ' كم**' : ''}${kmDiff} — ${fmt(h.price)} [#${h.invNo || 'مؤقت'}]`;
          }),
        ].join('\n'),
      };
    }

    // 4. Low stock
    if (/ناقص|نواقص|قرب يخلص|قاربت تخلص|خلص|محتاج شراء|حد التنبيه/.test(normQ) && !/اتسحب|اتباع/.test(normQ)) {
      const low = parts.filter((p) => !p.archived && (+p.qty || 0) <= (p.min == null ? 2 : +p.min));
      if (!low.length) return { matched: true, text: 'المخزن تمام حالياً — مفيش أي قطع ناقصة عن حد التنبيه.' };
      return {
        matched: true,
        text:
          `عندك **${low.length}** قطعة ناقصة في المخزن:\n` +
          low.slice(0, 18).map((p) => `• **${p.name}** (${p.code}): متاح **${p.qty}** (حد التنبيه: ${p.min == null ? 2 : p.min} | سعر الشراء: ${fmt(p.cost)})`).join('\n'),
      };
    }

    // 5. Inventory Valuation ("قيمة المخزن" / "راس مال البضاعة" / "المخزن فيه كام")
    if (/قيمه المخزن|راس مال المخزن|بضاعه بكام|تكلفه المخزن|جرد المخزن|كم صنف/.test(normQ)) {
      const act = parts.filter((p) => !p.archived);
      const totalQty = act.reduce((a, p) => a + (+p.qty || 0), 0);
      const buyVal = r2(act.reduce((a, p) => a + Math.max(0, +p.qty || 0) * (+p.cost || 0), 0));
      const sellVal = r2(act.reduce((a, p) => a + Math.max(0, +p.qty || 0) * (+p.price || 0), 0));
      const zeroCnt = act.filter((p) => (+p.qty || 0) <= 0).length;
      const lowCnt = act.filter((p) => (+p.qty || 0) <= (p.min == null ? 2 : +p.min)).length;
      return {
        matched: true,
        text: [
          '**ملخص قيمة وجرد المخزن الحالي:**',
          `• إجمالي الأصناف النشطة: **${act.length}** صنف بإجمالي **${totalQty}** قطعة`,
          `• قيمة البضاعة بسعر الشراء (التكلفة): **${fmt(buyVal)}**`,
          `• قيمة البضاعة بسعر البيع: **${fmt(sellVal)}** (هامش ربح متوقع: **${fmt(sellVal - buyVal)}**)`,
          `• أصناف وصلت لـ 0: **${zeroCnt}** | أصناف تحت حد التنبيه: **${lowCnt}**`,
        ].join('\n'),
      };
    }

    // 6. Top pulled parts or top labor services
    if (/اكتر|اكثر|اعلي|اشهر/.test(normQ) && /قطع|صنف|اصناف|اتسحب|اتباع|مبيعا|شغل|مصنعي/.test(normQ)) {
      if (/شغل|مصنعي|خدم/.test(normQ)) {
        const lmap = {};
        invs.filter((i) => range.ok(i.date, i.dateKey)).forEach((i) =>
          (i.lines || []).forEach((l, idx) => {
            if (l.t !== 'l' || l.appr === 'no') return;
            const nq = Math.max(0, (+l.qty || 0) - lineRetQty(i, idx));
            if (!nq) return;
            const k = normAr(l.name);
            if (!lmap[k]) lmap[k] = { name: l.name, qty: 0, rev: 0 };
            lmap[k].qty += nq;
            lmap[k].rev += nq * (+l.price || 0);
          })
        );
        const lRanked = Object.values(lmap).sort((a, b) => b.rev - a.rev).slice(0, 8);
        if (!lRanked.length) return { matched: true, text: `مفيش أعمال مصنعية مسجلة خلال (${range.label}).` };
        return {
          matched: true,
          text:
            `أكتر المصنعيات والخدمات (${range.label}):\n` +
            lRanked.map((r, i) => `${i + 1}. **${r.name}**: اتنفذت **${r.qty}** مرة — إجمالي ${fmt(r.rev)}`).join('\n'),
        };
      }
      const pulls = collectPulls(D, range);
      const ranked = parts
        .filter((p) => !p.archived)
        .map((p) => {
          const st = pulls.get('c:' + normAr(p.code)) || pulls.get('n:' + normAr(p.name)) || { qty: 0, rev: 0 };
          return { p, qty: st.qty, rev: st.rev };
        })
        .filter((x) => x.qty > 0)
        .sort((a, b) => b.qty - a.qty)
        .slice(0, 8);
      if (!ranked.length) return { matched: true, text: `مفيش قطع اتسحبت خلال (${range.label}).` };
      return {
        matched: true,
        text:
          `أكتر القطع اللي اتسحبت (${range.label}):\n` +
          ranked.map((r, i) => `${i + 1}. **${r.p.name}** (${r.p.code}): اتسحب **${r.qty}** — بقيمة ${fmt(r.rev)} (متاح: ${r.p.qty})`).join('\n'),
      };
    }

    // 7. Specific part query (only when not a diagnostic/OBD question)
    const mp = findParts(normQ, parts);
    if (!isAdvisoryOrDiag && !(obdRaw && obdRaw.length) && mp.length && (/اتسحب|مسحوب|اتباع|فاضل|باقي|موجود|رصيد|سعر|تمن|ثمن|كام|كم|فين/.test(normQ) || mp.length === 1)) {
      const pulls = collectPulls(D, range);
      const blocks = mp.map((p) => {
        const st = pulls.get('c:' + normAr(p.code)) || pulls.get('n:' + normAr(p.name)) || { qty: 0, rev: 0, prof: 0, entries: [] };
        const warn = (+p.qty || 0) <= (p.min == null ? 2 : +p.min) ? ' (تنبيه: ناقصة عن الحد)' : '';
        const latest = st.entries.slice(0, 3).map((e) => `   - ${e.src}: كمية ${e.qty}`).join('\n');
        return [
          `**${p.name}** (كود: ${p.code})${p.cat ? ' • [' + p.cat + ']' : ''}`,
          `• اتسحب (${range.label}): **${st.qty}** قطعة (بقيمة ${fmt(st.rev)} — ربح ${fmt(st.prof)})`,
          `• الرصيد المتاح بالمخزن: **${p.qty}** قطعة${warn}`,
          `• سعر الشراء: ${fmt(p.cost)} | سعر البيع: ${fmt(p.price)}`,
          latest ? `• آخر الحركات:\n${latest}` : '',
        ]
          .filter(Boolean)
          .join('\n');
      });
      return { matched: true, text: blocks.join('\n\n') };
    }

    // 8. Quotes / Estimates
    if (/عروض الاسعار|عرض سعر|مقايس|مقايسات/.test(normQ)) {
      if (!quotes.length) return { matched: true, text: 'مفيش عروض أسعار أو مقايسات محفوظة حالياً.' };
      const openQ = quotes.filter((x) => !x.converted);
      const totOpen = r2(openQ.reduce((a, x) => a + (+x.total || 0), 0));
      return {
        matched: true,
        text: [
          `**المقايسات وعروض الأسعار:** ${quotes.length} إجمالي (**${openQ.length}** سارية بإجمالي ${fmt(totOpen)} | **${quotes.length - openQ.length}** اتحوّلت لأمر شغل):`,
          ...quotes.slice(0, 8).map((x) => `• **${x.no ? '#Q' + x.no : 'مقايسة'}** — ${x.cust || 'عميل'} (${x.car || 'سيارة'} ${x.plate || ''}) — **${fmt(x.total)}** [${x.converted ? 'تم التحويل' : 'مفتوحة'}]`),
        ].join('\n'),
      };
    }

    // 9. Due maintenance alerts
    if (/صيانه دوري|متاخر|مواعيد الصيان|بقاله كتير/.test(normQ)) {
      const lim = (D.set && +D.set.maintDays) || 90,
        nowMs = Date.now();
      const due = cust
        .map((c) => {
          const cp = normPlate(c.plate),
            cph = normAr(c.phone);
          const ci = invs
            .filter((i) => i.cid === c.id || (cp && i.c && normPlate(i.c.plate) === cp) || (cph.length >= 6 && i.c && normAr(i.c.phone) === cph))
            .sort((a, b) => b.date - a.date);
          if (!ci.length) return null;
          const days = Math.floor((nowMs - ci[0].date) / 864e5);
          return days >= lim ? { c, last: ci[0], days } : null;
        })
        .filter(Boolean)
        .sort((a, b) => b.days - a.days);
      if (!due.length) return { matched: true, text: `مفيش عملاء متأخرين عن موعد الصيانة الدورية (أكثر من ${lim} يوم).` };
      return {
        matched: true,
        text:
          `عندك **${due.length}** عميل تجاوزوا ${lim} يوم من آخر زيارة:\n` +
          due.slice(0, 12).map((x) => `• **${x.c.name}** (${x.c.phone || '—'}) — ${x.c.car || ''} ${x.c.plate || ''} — منذ **${x.days}** يوم`).join('\n'),
      };
    }

    // 10. Detailed Expenses ("تفاصيل المصروفات" / "صرفنا في ايه")
    if (/مصروفات|مصاريف|صرفنا/.test(normQ) && !/فني|موظف|عمال|مبيعات|ربح|ملخص/.test(normQ)) {
      const pExp = exp.filter((x) => range.ok(x.date, x.dateKey));
      const tot = r2(pExp.reduce((a, x) => a + (+x.amt || 0), 0));
      if (!pExp.length) return { matched: true, text: `مفيش مصروفات مسجلة خلال (${range.label}).` };
      return {
        matched: true,
        text: [
          `**المصروفات (${range.label}):** إجمالي **${fmt(tot)}** (${pExp.length} بند):`,
          ...pExp.slice(0, 12).map((x) => `• ${x.desc} (${x.method || 'كاش'}): **${fmt(x.amt)}** — ${new Date(x.date).toLocaleDateString('ar-EG')}`),
        ].join('\n'),
      };
    }

    // 10b. Suppliers & Purchase Invoices Ledger
    if (/(مورد|موردين|فواتير شراء|فاتوره شراء|سداد مورد|مشتريات المخزن)/.test(normQ) && !/خارجي|من بره/.test(normQ)) {
      if (!sup.length && !pur.length) {
        return { matched: true, text: 'لسه مفيش موردين أو فواتير شراء مسجلة. افتح **المخزن والأطقم ← الموردين والشراء** لتسجيل أول مورد أو فاتورة شراء.' };
      }
      const supStat = (sid) => {
        const ps = pur.filter((x) => x.supId === sid);
        const sps = supPays.filter((x) => x.supId === sid);
        const tot = r2(ps.reduce((a, x) => a + (+x.total || 0), 0));
        const pd = r2(ps.reduce((a, x) => a + (+x.paid || 0), 0) + sps.reduce((a, x) => a + (+x.amt || 0), 0));
        return { tot, pd, debt: r2(Math.max(0, tot - pd)), count: ps.length };
      };
      const periodPur = pur.filter((x) => range.ok(x.date, x.dateKey));
      const periodTot = r2(periodPur.reduce((a, x) => a + (+x.total || 0), 0));
      const supRows = sup.map((s) => Object.assign({ s }, supStat(s.id))).sort((a, b) => b.debt - a.debt);
      const totalDebt = r2(supRows.reduce((a, x) => a + x.debt, 0));
      return {
        matched: true,
        text: [
          `**حسابات الموردين وفواتير الشراء (${range.label}):**`,
          `• عدد الموردين: **${sup.length}** | إجمالي فواتير الشراء (${range.label}): **${periodPur.length}** بقيمة **${fmt(periodTot)}**`,
          `• **إجمالي المستحقات للموردين (آجل): ${fmt(totalDebt)}**`,
          ...supRows.slice(0, 8).map((x) => `• **${x.s.name}** (${x.count} فاتورة): مشتريات ${fmt(x.tot)} | مدفوع ${fmt(x.pd)} | متبقي **${fmt(x.debt)}**`),
          pur.length ? `• آخر فاتورة شراء: **#B${pur[0].no || '—'}** من ${pur[0].supName || 'مورد'} بمبلغ ${fmt(pur[0].total)}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      };
    }

    // 11. Sales, profit, expenses summary
    if (
      /مبيعات|بعت|بيع|كسب|ربح|ارباح|ايراد|دخل|ملخص|حساب|مصروف|مصاريف|فواتير/.test(normQ) &&
      !/فني|موظف|عمال|عامل|صنايعي|مرتب|قبض|عموله|مديون|مستحقات|عميل|عملاء|خزنه|درج|عهده|تقفيل|شريك|شركا|مورد|موردين|فاتوره شراء|فواتير شراء|سداد مورد|مشتريات المخزن/.test(normQ)
    ) {
      const pInvs = invs.filter((i) => range.ok(i.date, i.dateKey));
      const sales = pInvs.reduce((a, i) => a + invNet(i), 0);
      const gross = pInvs.reduce((a, i) => a + invProfit(i), 0);
      const expTot = exp.filter((x) => range.ok(x.date, x.dateKey)).reduce((a, x) => a + (+x.amt || 0), 0);
      const salTot = pays.filter((x) => range.ok(x.date, x.dateKey) && x.type !== 'خصم' && x.type !== 'غياب').reduce((a, x) => a + (+x.amt || 0), 0);
      const net = gross - expTot - salTot;
      const rec = invs.reduce((a, i) => a + Math.max(0, invNet(i) - (+i.paid || 0)), 0);
      return {
        matched: true,
        text: [
          `**ملخص الورشة (${range.label}):**`,
          `• عدد الفواتير: **${pInvs.length}** فاتورة${pInvs.length ? ' (متوسط الفاتورة ' + fmt(sales / pInvs.length) + ')' : ''}`,
          `• صافي المبيعات: **${fmt(sales)}**`,
          `• إجمالي الربح: **${fmt(gross)}**`,
          `• المصروفات: **${fmt(expTot)}** | المرتبات والسلف والمكافآت: **${fmt(salTot)}**`,
          `• صافي الربح: **${fmt(net)}**`,
          `• مستحقات عند العملاء: **${fmt(rec)}**`,
        ].join('\n'),
      };
    }

    // 12. Customer debt or info
    if (/مديون|عليه|مستحقات|اجل|عميل|عملاء|فلوس بره/.test(normQ) && !/شريك|شركا|من بره|خارجي|فني|موظف|عمال|تقييم|نجوم|مورد|موردين|فاتوره شراء|فواتير شراء/.test(normQ)) {
      const cm = findMatchingCustomer(normQ, D);
      if (cm) {
        const cp = normPlate(cm.plate),
          cph = normAr(cm.phone);
        const ci = invs
          .filter((i) => i.cid === cm.id || (cp && i.c && normPlate(i.c.plate) === cp) || (cph.length >= 6 && i.c && normAr(i.c.phone) === cph))
          .sort((a, b) => b.date - a.date);
        const totSpent = r2(ci.reduce((a, i) => a + invNet(i), 0));
        const d = r2(ci.reduce((a, i) => a + Math.max(0, invNet(i) - (+i.paid || 0)), 0));
        return {
          matched: true,
          text: `**${cm.name}** (${cm.phone || '—'} • ${cm.car || ''} ${cm.plate || ''}):\n• عدد الفواتير: **${ci.length}** (إجمالي تعاملات ${fmt(totSpent)})\n• المتبقي عليه: **${fmt(d)}**${ci[0] ? '\n• آخر زيارة: ' + new Date(ci[0].date).toLocaleDateString('ar-EG') + (ci[0].c && ci[0].c.km ? ' على عداد ' + ci[0].c.km + ' كم' : '') : ''}`,
        };
      }
      const debtors = cust
        .map((c) => ({ c, d: invs.filter((i) => i.cid === c.id).reduce((a, i) => a + Math.max(0, invNet(i) - (+i.paid || 0)), 0) }))
        .filter((x) => x.d > 0)
        .sort((a, b) => b.d - a.d);
      if (!debtors.length) return { matched: true, text: 'مفيش أي مديونيات على العملاء حالياً.' };
      const tot = debtors.reduce((a, x) => a + x.d, 0);
      return {
        matched: true,
        text:
          `إجمالي المديونيات: **${fmt(tot)}**\n` +
          debtors.slice(0, 10).map((x) => `• **${x.c.name}** (${x.c.phone || '—'}): **${fmt(x.d)}**`).join('\n'),
      };
    }

    // 13. Employees & Reviews
    if (/تقييم|تقييمات|راي العملاء|نجوم/.test(normQ)) {
      if (!reviews.length) return { matched: true, text: 'مفيش تقييمات مسجلة من العملاء لسه.' };
      const avg = r2(reviews.reduce((a, r) => a + (+r.rating || 0), 0) / reviews.length);
      return {
        matched: true,
        text: [
          `**تقييمات العملاء (${reviews.length} تقييم — المتوسط ${avg} / 5):**`,
          ...reviews.slice(0, 6).map((r) => `• **${r.cust || 'عميل'}** (${r.car || ''}): ${r.rating || 5}/5${r.comment ? ' — "' + r.comment + '"' : ''}`),
        ].join('\n'),
      };
    }

    if (/فني|موظف|عمال|عامل|صنايعي|مرتب|قبض|عموله|اجازه|الحد|الاحد|حضور|غياب/.test(normQ)) {
      if (!emp.length) return { matched: true, text: 'مفيش موظفين مسجلين لسه. (نظام القبض: أسبوعي من الإثنين للسبت، والأحد إجازة أسبوعية).' };
      const now = new Date(),
        day = now.getDay(),
        diff = day === 0 ? 6 : day - 1;
      const monD = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diff, 0, 0, 0, 0);
      const mon = monD.getTime(),
        end = mon + 7 * 864e5;
      const inW = (ts) => {
        const v = +new Date(ts) || 0;
        return v >= mon && v < end;
      };
      const wDays = [...Array(7)].map((_, i) => ymd(new Date(monD.getFullYear(), monD.getMonth(), monD.getDate() + i)));
      const att = D.att || [];
      const target = emp.filter((x) => normQ.includes(normAr(x.name)));
      const list = target.length ? target : emp.filter((x) => !x.archived);
      return {
        matched: true,
        text:
          'حساب الموظفين للأسبوع الحالي (الإثنين ← السبت • الأحد إجازة أسبوعية):\n' +
          list
            .map((x) => {
              const I = invs.filter((i) => inW(i.date) && invTechShare(i, x, emp) > 0);
              const lab = I.reduce((a, i) => {
                const sh = invTechShare(i, x, emp);
                const orig = (i.lines || []).filter((l) => l.t === 'l').reduce((b, l) => b + l.qty * l.price, 0);
                const retL = (i.returns || []).reduce(
                  (b, r) => b + (r.items || []).filter((it) => it.t === 'l').reduce((c, it) => c + it.qty * it.price, 0),
                  0
                );
                return a + Math.max(0, orig - retL) * sh;
              }, 0);
              const P = pays.filter((p) => p.eid === x.id && inW(p.date));
              const t = (k) => P.filter((p) => p.type === k).reduce((a, p) => a + p.amt, 0);
              const daily = (+x.salary || 0) / 6;
              let absDed = 0,
                sunOt = 0;
              wDays.forEach((dk, idx) => {
                const st = (att.find((a) => a.id === x.id + '_' + dk) || {}).status || '';
                if (idx === 6) {
                  if (st === 'ot1') sunOt += daily;
                  else if (st === 'ot15') sunOt += daily * 1.5;
                } else {
                  if (st === 'a') absDed += daily;
                  else if (st === 'h') absDed += daily * 0.5;
                }
              });
              const cm = (lab * (+x.comm || 0)) / 100;
              const ad = t('سلفة') + t('خصم') + t('غياب') + absDed;
              const pd = t('صرف أسبوعي') + t('صرف مرتب');
              const net = (+x.salary || 0) + cm + t('مكافأة') + sunOt - ad - pd;
              return `• **${x.name}**: أجر أسبوعي ${fmt(x.salary)}${sunOt ? ' | إضافي أحد +' + fmt(sunOt) : ''}${absDed ? ' | خصم غياب -' + fmt(absDed) : ''} | عمولة ${fmt(cm)} | المتبقي **${fmt(net)}**`;
            })
            .join('\n'),
      };
    }

    // 14. Cash drawer & payment channels (v2.9+ per-channel ledger)
    if (/خزنه|درج|عهده|تقفيل|انستاباي|فيزا|كاش|فودافون|بنكي|حسابات|سيوله|تحويلات/.test(normQ) && !/شريك|شركا|من بره|خارجي|متحولتش|لسه متحول/.test(normQ)) {
      const dk = range.dk || ymd(Date.now());
      const cs = C ? C.cashSummary(D, dk) : null;
      if (cs) {
        const ch = cs.channels || {};
        const chLines = ['فودافون كاش', 'إنستاباي', 'فيزا', 'تحويل بنكي']
          .map((m) => {
            const b = ch[m];
            if (!b || (!b.in && !b.out && !b.net)) return '';
            return `   - ${m}: داخل ${fmt(b.in)} | خارج ${fmt(b.out)} | الصافي **${fmt(b.net)}**`;
          })
          .filter(Boolean);
        return {
          matched: true,
          text: [
            `**ملخص الخزنة والحسابات (${dk}):**`,
            `• الرصيد الافتتاحي للدرج: **${fmt(cs.opening)}**`,
            `• وارد كاش فواتير: **${fmt(cs.invCash)}** | إيداع وتحصيل عهدة: **${fmt(cs.custIn)}**`,
            `• تحويلات غير نقدية (فودافون كاش/إنستاباي/فيزا/بنكي): **${fmt(cs.nonCash)}**`,
            chLines.length ? `• تفصيل القنوات غير النقدية:\n${chLines.join('\n')}` : '',
            `• المنصرف كاش (مصروفات + عمال + شراء خارجي + سحب/مرتجع): **${fmt(cs.cashOut)}**`,
            `• **المتوقع في الدرج الآن: ${fmt(cs.expected)}**`,
            cs.totalLiquid != null ? `• **إجمالي السيولة الكلية (الدرج + الحسابات): ${fmt(cs.totalLiquid)}**` : '',
            cs.closed ? `• حالة التقفيل: مقفل على **${fmt(cs.closed.counted)}** (الفرق: ${fmt(cs.closed.diff)})` : '• حالة التقفيل: لم يتم التقفيل بعد اليوم',
          ]
            .filter(Boolean)
            .join('\n'),
        };
      }
    }

    // 15. Partners parts ledger & external purchases (with pending/settled Visa breakdown)
    if (/شريك|شركا|من بره|خارجي|متحول|تحويل/.test(normQ)) {
      const partners = (D.set && D.set.partners) || [{ id: 'p1', name: 'الشريك الأول' }, { id: 'p2', name: 'الشريك الثاني' }, { id: 'p3', name: 'الشريك الثالث' }];
      const partPays = D.partPays || [];
      const target = partners.filter((p) => p.name && normQ.includes(normAr(p.name)));
      const list = target.length ? target : partners;
      let extCash = 0,
        extVisaDone = 0,
        extVisaPending = 0;
      const pendingItems = [];
      invs.forEach((i) =>
        (i.lines || []).forEach((l, idx) => {
          if (l.partnerId !== 'ext' || l.appr === 'no') return;
          const nq = Math.max(0, (+l.qty || 0) - lineRetQty(i, idx));
          if (!nq) return;
          const amt = nq * (+l.price || 0);
          if (l.extPay === 'فيزا') {
            if (l.extSettled) extVisaDone += amt;
            else {
              extVisaPending += amt;
              pendingItems.push(`${l.name} (${fmt(amt)} — فاتورة #${i.no || 'مؤقت'})`);
            }
          } else {
            extCash += amt;
          }
        })
      );
      return {
        matched: true,
        text: [
          '**حسابات الشركاء والمشتريات الخارجية:**',
          ...list.map((pt) => {
            let gross = 0,
              netTot = 0,
              cnt = 0;
            invs.forEach((i) =>
              (i.lines || []).forEach((l, idx) => {
                if (l.partnerId !== pt.id || l.appr === 'no') return;
                const nq = Math.max(0, (+l.qty || 0) - lineRetQty(i, idx));
                if (nq > 0) {
                  cnt++;
                  const g = nq * (+l.price || 0);
                  const wc = g * ((+l.wComm || 0) / 100);
                  gross += g;
                  netTot += g - wc;
                }
              })
            );
            const pd = partPays.filter((p) => p.pid === pt.id).reduce((a, p) => a + (+p.amt || 0), 0);
            return `• **${pt.name}**: إجمالي ${fmt(gross)} | صافي للشريك ${fmt(netTot)} (${cnt} بنود) | استلم ${fmt(pd)} | المتبقي **${fmt(netTot - pd)}**`;
          }),
          `• **مشتريات خارجية (من بره):** كاش فوري ${fmt(extCash)} | فيزا متخلصة ${fmt(extVisaDone)} | **معلقة لسه متحولتش: ${fmt(extVisaPending)}**`,
          pendingItems.length ? `   - المعلّق تحويله: ${pendingItems.slice(0, 6).join(' • ')}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      };
    }

    // 16. Open cars / bays / waiting
    if (/عربيه|عربيات|سياره|سيارات|ورشه|ونش|اونشه|انتظار|لوحه|جاهز/.test(normQ) && !isAdvisoryOrDiag) {
      const op = jobs.filter((j) => j.status === 'open');
      if (!op.length) return { matched: true, text: 'مفيش عربيات مفتوحة في الورشة دلوقتي.' };
      const bays = (D.set && D.set.bays) || [];
      return {
        matched: true,
        text:
          `العربيات المفتوحة حالياً (**${op.length}**):\n` +
          op
            .map((j) => {
              const bay = bays.find((b) => b.id === j.bay);
              const lines = jl.filter((l) => l.jobId === j.id && l.appr !== 'no' && l.appr !== 'pending');
              const sum = lines.reduce((a, l) => a + l.qty * l.price, 0);
              return `• **${j.plate || 'بدون لوحة'}** (${j.car}) — ${bay ? bay.name : 'قايمة الانتظار'}${j.ready ? ' [جاهزة]' : ''} — ${lines.length} بنود — الإجمالي: **${fmt(sum)}**`;
            })
            .join('\n'),
      };
    }

    // 17. Offline Mechanical / OBD-II / Maintenance Knowledge Base
    if (obdRaw && obdRaw.length) {
      const exactPart = parts.find((p) => !p.archived && obdRaw.some((c) => normAr(p.code) === normAr(c)));
      if (!exactPart) {
        const OBD_DB = {
          P0100: { t: 'عطل دائرة حساس الهواء (MAF / Air Flow)', c: 'وساخة على السلك الحساس، قطع أو تآكل في الفيشة، أو تلف حساس الهواء.', k: 'حساس هواء|فلتر هواء' },
          P0101: { t: 'قراءة حساس الهواء (MAF) خارج النطاق الطبيعي', c: 'اتساخ فلتر الهواء، تسريب هواء بعد الفلتر (خرطوم مشقوق)، أو حاجة لتنظيف MAF.', k: 'فلتر هواء|منظف|حساس' },
          P0105: { t: 'عطل دائرة حساس ضغط المانيفولد (MAP)', c: 'خلل في حساس MAP أو خرطوم الفاكيوم أو ضعف تلامس الفيشة.', k: 'حساس|بوابه|مانيفولد' },
          P0113: { t: 'ارتفاع إشارة حساس حرارة الهواء الداخل (IAT)', c: 'السلك مقطوع أو فيشة حساس الحرارة مفصولة/تالف الحساس.', k: 'حساس|فلتر هواء' },
          P0115: { t: 'عطل دائرة حساس حرارة الموتور (ECT)', c: 'تلف حساس الحرارة أو فصل الفيشة — بيسبب صعوبة دوارة أو مروحة شغالة على طول.', k: 'حساس حراره|ترموستات|كوعه' },
          P0120: { t: 'عطل حساس وضع البوابة (TPS)', c: 'اتساخ بوابة الثروتل أو تلف حساس TPS أو سلك مقطوع.', k: 'ثروتل|بوابه|حساس' },
          P0128: { t: 'درجة حرارة الموتور أقل من حرارة الترموستات الطبيعية', c: 'الترموستات فاتح على طول (معلّق) أو حساس الحرارة مش بيقرا صح.', k: 'ترموستات|كوعه|مياه' },
          P0130: { t: 'خلل دائرة حساس الشكمان الأول (O2 Bank 1 Sensor 1)', c: 'تلف حساس الشكمان، تآكل الضفيرة جنب الشكمان، أو تسريب عادم.', k: 'حساس شكمان|شكمان|بوجيه' },
          P0135: { t: 'عطل سخان حساس الشكمان الأمامي (Heater Circuit)', c: 'فيوز السخان محروق أو سخان الحساس نفسه فاصل داخلياً.', k: 'حساس شكمان' },
          P0141: { t: 'عطل سخان حساس الشكمان الخلفي (بعد العلبة)', c: 'تلف حساس الشكمان الخلفي أو قطع في ضفيرة السخان.', k: 'حساس شكمان' },
          P0171: { t: 'الخليط فقير (System Too Lean) — هواء زيادة أو بنزين قليل', c: 'أشهر سبب: تسريب فاكيوم/خرطوم مكسور، اتساخ رشاشات، ضعف طرمبة البنزين، أو وساخة MAF.', k: 'طرمبه|رشاش|فلتر بنزين|بوابه' },
          P0172: { t: 'الخليط غني (System Too Rich) — بنزين زيادة', c: 'رشاش بيسيل، عطل منظم الضغط، اتساخ فلتر الهواء، أو قراءة غلط من حساس الشكمان.', k: 'رشاش|فلتر هواء|بوجيه' },
          P0300: { t: 'تفتفة عشوائية في أكثر من سلندر (Random Misfire)', c: 'بوجيهات قديمة، كابلات/مباين ضعيفة، تسريب هوا، أو اتساخ رشاشات/ضغط طرمبة ضعيف.', k: 'بوجيه|موبينه|مباين|رشاش' },
          P0301: { t: 'تفتفة في السلندر رقم 1 (Cylinder 1 Misfire)', c: 'بدّل موبينة أو بوجيه سلندر 1 مع سلندر 2 للتأكد هل العطل اتنقل، ولو فاضل افحص الرشاش والضغط.', k: 'بوجيه|موبينه|رشاش' },
          P0302: { t: 'تفتفة في السلندر رقم 2 (Cylinder 2 Misfire)', c: 'بوجيه أو موبينة أو رشاش سلندر 2 — جرّب التبديل للتشخيص الأكيد.', k: 'بوجيه|موبينه|رشاش' },
          P0303: { t: 'تفتفة في السلندر رقم 3 (Cylinder 3 Misfire)', c: 'بوجيه أو موبينة أو رشاش سلندر 3 — افحص ضغط السلندر والفيشة.', k: 'بوجيه|موبينه|رشاش' },
          P0304: { t: 'تفتفة في السلندر رقم 4 (Cylinder 4 Misfire)', c: 'بوجيه أو موبينة أو رشاش سلندر 4 — افحص أيضاً تسريب جوان الغطاء.', k: 'بوجيه|موبينه|رشاش' },
          P0325: { t: 'عطل حساس الصفق / الخبط (Knock Sensor)', c: 'تلف الحساس أو فصل سلكه، أو وجود بنزين أوكتان واطي مع كركرة.', k: 'حساس' },
          P0335: { t: 'عطل حساس الكرنك (Crankshaft Position Sensor)', c: 'أشهر سبب لتأخير الدوارة أو تبطيل مفاجئ وهي سخنة. افحص الفيشة والسنون.', k: 'حساس كرنك' },
          P0340: { t: 'عطل حساس الكامة (Camshaft Position Sensor)', c: 'تلف حساس الكامة أو مرحل سير الكاتينة/الجنزير سنة واحدة.', k: 'حساس كامه|كاتينه|سير' },
          P0401: { t: 'ضعف سريان بلف البيئة EGR (انسداد)', c: 'كربون سادد بلف الـ EGR أو مواسيره — بيحتاج تنظيف أو تغيير.', k: 'منظف|بوابه' },
          P0420: { t: 'كفاءة علبة البيئة (Catalyst Efficiency Below Threshold)', c: 'تلف/إجهاد قلب علبة البيئة أو تسريب شكمان قبل الحساس الخلفي.', k: 'حساس شكمان|علبه بيئه|منظف' },
          P0442: { t: 'تسريب صغير في دورة أبخرة البنزين (EVAP Small Leak)', c: 'غطاء التانك مش مقفول كويس أو الجوان ناشف، أو خرطوم فحامة مشقوق.', k: 'بلف' },
          P0455: { t: 'تسريب كبير في دورة أبخرة البنزين (EVAP Gross Leak)', c: 'غطاء التانك مفتوح/بايظ أو بلف الفحامة (Purge Valve) معلّق مفتوح.', k: 'بلف' },
          P0500: { t: 'عطل حساس سرعة السيارة (VSS)', c: 'عداد السرعة بيقع أو فيه نتعة في الفتيس — افحص حساس السرعة على الجير.', k: 'حساس سرعه|حساس' },
          P0505: { t: 'عطل نظام ضبط السلانسيه (Idle Air Control / بوابة)', c: 'تراكم كربون في البوابة / السكستون، أو حاجة لتنظيف البوابة وتكويدها.', k: 'بوابه|منظف' },
          P0507: { t: 'ارتفاع RPM السلانسيه عن المعدل الطبيعي', c: 'تسريب هوا في المانيفولد أو بوابة تحتاج تنظيف وتكويد (Throttle Relearn).', k: 'بوابه|منظف' },
          P0562: { t: 'انخفاض جهد النظام الكهربائي (System Voltage Low)', c: 'ضعف البطارية، تأكسد القواطع، أو الدينامو مش بيشحن كفاية (< 13.5V).', k: 'بطاريه|دينامو|سير' },
          P0700: { t: 'وجود خطأ مسجل داخل كنترول الفتيس الأوتوماتيك (TCM)', c: 'اعمل سحب أكواد من كنترول الفتيس تحديداً (TCU/TCM) مع فحص مستوى ولون زيت الفتيس.', k: 'زيت فتيس|cvt|فلتر فتيس' },
          P0715: { t: 'عطل حساس سرعة عمود الدخل للفتيس (Input Speed Sensor)', c: 'العربية بتغيب في النقلة أو تدخل لوضع الأمان — افحص حساس سرعة الفتيس والفيشة.', k: 'حساس فتيس|زيت فتيس' },
          P0730: { t: 'خلل نسبة نقل الغيارات (Incorrect Gear Ratio)', c: 'نقص أو تلف زيت الفتيس، انسداد فلتر الفتيس، أو بداية زحف كلتشات/سير CVT.', k: 'زيت فتيس|فلتر فتيس|cvt' },
          P0741: { t: 'تعليق أو ضعف كلتش القربة (TCC Stuck Off)', c: 'ضعف سولينويد اللوك أب أو تلف زيت الفتيس — تغيير زيت وفلتر أول خطوة.', k: 'زيت فتيس|فلتر فتيس' },
          P2101: { t: 'عطل موتور بوابة الثروتل الكهربائية (ETC Motor Range)', c: 'وساخة شديدة مانعة حركة الفالف أو تلف بوابة الكهرباء.', k: 'بوابه|ثروتل|منظف' },
          P2135: { t: 'اختلاف قراءة حساسي الثروتل والبدال (TPS A/B Correlation)', c: 'تلف البوابة الكهربائية أو فيشتها (أو سلك مقطوع من حرارة الموتور).', k: 'بوابه|ثروتل' },
          C0035: { t: 'عطل حساس ABS العجلة الأمامية اليسرى', c: 'اتساخ برادة حديد على الحساس، قطع سلك، أو تلف رولمان بلي (حلقة المغناطيس).', k: 'حساس abs|رولمان|بلي' },
          C0040: { t: 'عطل حساس ABS العجلة الأمامية اليمنى', c: 'فحص سلك الحساس، نظافة المغناطيس، وتلامس الفيشة.', k: 'حساس abs|رولمان' },
          U0100: { t: 'فقدان اتصال CAN Bus مع كنترول الموتور (ECM)', c: 'تغذية/أرضي الكنترول، فيوز محروق، أو قفلة/فصل في شبكة CAN.', k: 'بطاريه|فيوز' },
          U0121: { t: 'فقدان اتصال CAN Bus مع وحدة ABS', c: 'فيوز ABS، ضعف البطارية، أو فيشة الوحدة تحتاج مراجعة.', k: 'حساس abs|بطاريه' },
        };
        const out = obdRaw.slice(0, 4).map((code) => {
          const hitCode = OBD_DB[code];
          const prefixHint = code.startsWith('P01') || code.startsWith('P02') ? 'منظومة الوقود والهواء والحساسات'
            : code.startsWith('P03') ? 'منظومة الإشعال والتفتفة (بوجيهات/مباين/كرنك/كامة)'
            : code.startsWith('P04') ? 'منظومة العادم والبيئة (شكمان/EGR/EVAP)'
            : code.startsWith('P05') ? 'السلانسيه وسرعة العربية والكهرباء'
            : code.startsWith('P07') || code.startsWith('P08') ? 'منظومة الفتيس الأوتوماتيك أو الـ CVT'
            : code.startsWith('C') ? 'منظومة العفشة والفرامل وABS'
            : code.startsWith('B') ? 'منظومة الجسم والإيرباج والتكييف'
            : 'شبكة الاتصال بين الكنترولات (CAN Bus)';
          const kwList = hitCode ? hitCode.k.split('|') : [];
          const relParts = kwList.length ? parts.filter((p) => !p.archived && kwList.some((w) => normAr(p.name).includes(normAr(w)))).slice(0, 4) : [];
          const partsTxt = relParts.length ? '\n   • قطع متوفرة في مخزنك: ' + relParts.map((p) => `${p.name} (${fmt(p.price)} — متاح ${p.qty})`).join(' | ') : '';
          if (hitCode) return `• **كود ${code} — ${hitCode.t}:**\n   • الأسباب والفحص: ${hitCode.c}${partsTxt}`;
          return `• **كود ${code}:** يندرج تحت (**${prefixHint}**).\n   • الفحص الأساسي: راجع الفيش والتوصيلات والفيوز الخاصة بالمنظومة أولاً، ثم اختبر الحساس/المشغل بجهاز القياس ومسح الكود للتجربة.`;
        });
        return { matched: true, text: '**تشخيص أكواد الأعطال (OBD-II) — وضع أوفلاين:**\n' + out.join('\n\n') };
      }
    }

    if (/جدول صيان|صيانه دوري|ميتسوبيشي|لانسر بومه|لانسر شارك|اكليبس|باجيرو|اكسباندر|اتراج|اوتلاندر/.test(normQ) && !/متاخر|عميل|عملاء/.test(normQ)) {
      const mParts = parts.filter((p) => !p.archived && /فلتر|زيت|بوجيه|سير/.test(normAr(p.name))).slice(0, 6);
      return {
        matched: true,
        text: [
          '**دليل الصيانة الدورية السريع لسيارات ميتسوبيشي (أوفلاين):**',
          '• **كل 5,000 – 10,000 كم:** تغيير زيت الموتور (تخليقي بالكامل 5W-30 أو 5W-40 حسب الحالة) + **فلتر زيت** + تنظيف/فحص فلتر الهواء والتكييف وضبط ضغط الكاوتش.',
          '• **كل 20,000 كم:** تغيير فلتر الهواء + فلتر التكييف + تدوير الكاوتش وفحص تيل الفرامل والعفشة.',
          '• **كل 40,000 كم:** تغيير البوجيهات العادية (الإيريديوم كل 80-100 ألف) + تغيير زيت الفرامل (DOT4) + تنظيف بوابة الثروتل وتكويدها.',
          '• **كل 40,000 – 60,000 كم (هام للفتيس):** تغيير **زيت وفلتر الفتيس** — للانسر شارك وإكسباندر وإكليبس كروس زيت **CVT DiaQueen J4** أصلي، وللبومة زيت **ATF SP-III**.',
          '• **كل 60,000 – 80,000 كم:** مراجعة سير المجموعة وسير الكاتينة/الشدادات (للبومة/باجيرو سير) + طلمبة المياه ومياه الردياتير.',
          mParts.length ? '• **متاح حالياً بمخزنك من قطع الصيانة:** ' + mParts.map((p) => `${p.name} (**${fmt(p.price)}** — متاح ${p.qty})`).join(' | ') : '',
        ]
          .filter(Boolean)
          .join('\n'),
      };
    }

    const MECH_TOPICS = [
      {
        re: /سخون|بتسخن|حراره|غليان|مياه الردياتير|ردياتير/,
        title: 'ارتفاع حرارة الموتور والسخونة',
        steps: [
          '1. افحص **مستوى مياه الردياتير** والقربة بعد ما تبرد تماماً وتأكد من عدم وجود تسريب في الخراطيم أو الكوعة أو الطبة.',
          '2. تأكد من **تشغيل مراوح التبريد** مع السخونة وعند فتح التكييف (افحص الكتاوت والفيوز وحساس الحرارة).',
          '3. اختبر **بلف الترموستات** (لو الخرطوم اللي تحت بارد والماتور سخن يبقى الترموستات معلّق مقفول).',
          '4. راجع **غطاء الردياتير** (لو السوستة ضعيفة المياه بتغلي وتطفح في القربة) ثم كفاءة طرمبة المياه ونظافة الردياتير.',
        ],
        k: 'ترموستات|ردياتير|مياه|مروحه|طرمبه مياه|حساس حراره',
      },
      {
        re: /رجه|ترج|اهتزاز|تفتف|بتقطع|تقطيع|سلانسيه/,
        title: 'رجة الموتور / التفتفة / التقطيع',
        steps: [
          '1. لو الرجة على **السلانسيه أو D** والعربية واقفة: افحص **كراسي الموتور والفتيس** + نظافة **بوابة الثروتل**.',
          '2. لو فيه **تقطيع في السحب أو استجابة بطيئة**: افحص **البوجيهات، المباين، وكابلات البوجيهات**، ونضّف الرشاشات.',
          '3. لو الرجة بتحصل **مع دوسة الفرامل على السرعة** فقط: السبب خراطة/تغيير **الطنابير الأمامية**.',
          '4. لو الرجة على **سرعة 80–120 بدون فرامل**: راجع ترصيص الكاوتش أو الكوبلن الداخلي.',
        ],
        k: 'بوجيه|موبينه|بوابه|كرسي|طنبور|منظف',
      },
      {
        re: /بتدور|دواره|مارش|بطاريه|نور ضعيف|شحن|دينامو/,
        title: 'تأخير الدوارة أو العربية مش بتدور / شحن البطارية',
        steps: [
          '1. قِس فولت **البطارية** قبل الدوارة (الطبيعي 12.4–12.7V) ومع الدوارة ميهبطش تحت 10V — وانضف قواطع الأقطاب.',
          '2. لو في "تكة" بس والمارش بيلفش: افحص **سولينويد/أوتوماتيك المارش** أو وصلة الأرضي للموتور.',
          '3. لو المارش بيلف عادي ومفيش حرق: افحص ضغط **طرمبة البنزين** وكتاوت الطرمبة ثم شرارة البوجيهات وحساس الكرنك.',
          '4. لو البطارية بتفضى وهي ماشية: قِس **شحن الدينامو** على السلانسيه بالأنوار والتكييف (المضبوط 13.8–14.5V).',
        ],
        k: 'بطاريه|دينامو|مارش|طرمبه بنزين|حساس كرنك',
      },
      {
        re: /تصفير|صوت فرامل|فرامل ضعيف|فرامل بتحدف|كليبر/,
        title: 'مشاكل الفرامل والتصفير والحدف',
        steps: [
          '1. تصفير خفيف مع الدوسة: راجع سُمك وجودة **تيل الفرامل** وشطفة حرف التيل وجودة الطنبور (تخشين/ريجة).',
          '2. رجفة في الدريكسيون أو البدال عند الفرملة: افحص استواء **الطنابير** وتخريطة/تغيير الطنابير.',
          '3. بدال الفرامل بيسقط لتحت: راجع تهريب في المواسير/الكليبرات أو ضعف **الماستر العمومي** والهواء في الدائرة (زيت DOT4).',
        ],
        k: 'تيل|طنبور|زيت فرامل|ماستر',
      },
      {
        re: /طقطقه|خبط|عفشه|مساعد|مقص|كوبلن|دريكسيون/,
        title: 'أصوات وطقطقة العفشة والدريكسيون',
        steps: [
          '1. طقطقة متكررة **عند كسر الدريكسيون لآخره**: **كوبلن خارجي** تالف (راجع الكاوتشة والشحم أولاً).',
          '2. خبطة مع المطبات الصغيرة: غالباً **تيش ميزان** أو جوز/بارة دريكسيون أو بطاحة مساعد.',
          '3. مرجحة أو صوت تزييق ونشفان: راجع **المساعدين، جلب المقصات، وكاوتش الميزان** ثم ضبط زوايا.',
        ],
        k: 'مساعد|كوبلن|مقص|تيش|باره|بطاحه',
      },
      {
        re: /تكييف|ساقعه|فريون|كمبريسور/,
        title: 'ضعف تبريد التكييف أو فصله',
        steps: [
          '1. افحص ضغط **الفريون** وتأكد إنه مفيش تسريب في السربنتينة أو الأولسيلات أو المواسير.',
          '2. لو بيبرد وهو ماشي وبيسخن في الزحمة: راجع **مراوح التبريد الأمامية** وغسيل سربنتينة التكييف.',
          '3. راجع **فلتر التكييف الداخلي** وبلف/كلتش الكمبريسور لو الكومبريسور مش بيلقط.',
        ],
        k: 'تكييف|فريون|فلتر تكييف|مروحه',
      },
    ];
    for (const tp of MECH_TOPICS) {
      if (tp.re.test(normQ)) {
        const kws = tp.k.split('|');
        const matchedP = parts.filter((p) => !p.archived && kws.some((k) => normAr(p.name).includes(normAr(k)))).slice(0, 6);
        return {
          matched: true,
          text: [
            `**تشخيص أوفلاين — ${tp.title}:**`,
            ...tp.steps,
            matchedP.length ? '\n**قطع متوفرة في مخزنك لهذا الفحص:**' : '',
            ...matchedP.map((p) => `• **${p.name}** (${p.code}): السعر **${fmt(p.price)}** | المتاح بالمخزن: **${p.qty}**`),
          ]
            .filter(Boolean)
            .join('\n'),
        };
      }
    }

    // 18. Smart entity search fallback (any customer/part/car name mentioned without explicit keywords)
    if (mp.length) {
      return answer('رصيد وسعر ' + mp[0].name, D);
    }
    if (carTarget) {
      return answer('سجل صيانات ' + carTarget.label, D);
    }

    return { matched: false, text: '' };
  }

  function buildSnapshot(S) {
    const d = S || {};
    const now = new Date();
    const todayKey = ymd(now);
    const yestD = new Date(now);
    yestD.setDate(yestD.getDate() - 1);
    const yestKey = ymd(yestD);
    const curMonth = now.getMonth(),
      curYear = now.getFullYear();

    const invs = d.invs || [],
      parts = d.parts || [],
      jobs = d.jobs || [],
      jl = d.jl || [],
      cust = d.cust || [],
      emp = d.emp || [],
      exp = d.exp || [],
      pays = d.pays || [],
      quotes = d.quotes || [],
      reviews = d.reviews || [],
      audit = d.audit || [],
      sup = d.sup || [],
      pur = d.pur || [],
      supPays = d.supPays || [];

    const pulledMap = new Map();
    const addPull = (code, name, qty, rev, dateMs, dk) => {
      const key = code ? `c:${String(code).trim().toLowerCase()}` : `n:${String(name || '').trim().toLowerCase()}`;
      const cur = pulledMap.get(key) || { all: 0, month: 0, today: 0, revenueAll: 0 };
      cur.all += qty;
      cur.revenueAll += rev;
      const dObj = new Date(dateMs);
      if ((dk || ymd(dateMs)) === todayKey) cur.today += qty;
      if (dObj.getMonth() === curMonth && dObj.getFullYear() === curYear) cur.month += qty;
      pulledMap.set(key, cur);
    };

    for (const inv of invs) {
      (inv.lines || []).forEach((l, idx) => {
        if (l.t !== 'p' || l.appr === 'no') return;
        const nq = Math.max(0, (+l.qty || 0) - lineRetQty(inv, idx));
        if (!nq) return;
        addPull(l.code, l.name, nq, nq * (+l.price || 0), inv.date || Date.now(), inv.dateKey);
      });
    }
    const openJobMap = new Map(jobs.filter((j) => j.status === 'open').map((j) => [j.id, j]));
    for (const l of jl) {
      if (l.t !== 'p' || l.appr === 'no') continue;
      const job = openJobMap.get(l.jobId);
      if (!job) continue;
      const qty = +l.qty || 0;
      addPull(l.code, l.name, qty, qty * (+l.price || 0), job.created || Date.now(), ymd(job.created || Date.now()));
    }

    const activeParts = parts.filter((p) => !p.archived);
    const partsCatalogAndUsage = activeParts.slice(0, 350).map((p) => {
      const st =
        pulledMap.get(`c:${String(p.code || '').trim().toLowerCase()}`) ||
        pulledMap.get(`n:${String(p.name || '').trim().toLowerCase()}`) || { all: 0, month: 0, today: 0, revenueAll: 0 };
      return {
        code: p.code,
        name: p.name,
        category: p.cat || '',
        remainingQty: +p.qty || 0,
        minQty: p.min == null ? 2 : +p.min,
        buyPrice: +p.cost || 0,
        sellPrice: +p.price || 0,
        pulledToday: st.today,
        pulledMonth: st.month,
        pulledAllTime: st.all,
      };
    });

    const todayInvs = invs.filter((i) => (i.dateKey || ymd(i.date)) === todayKey);
    const yestInvs = invs.filter((i) => (i.dateKey || ymd(i.date)) === yestKey);
    const monthInvs = invs.filter((i) => {
      const dt = new Date(i.date);
      return dt.getMonth() === curMonth && dt.getFullYear() === curYear;
    });
    const sumExp = (fn) => r2(exp.filter(fn).reduce((a, x) => a + (+x.amt || 0), 0));
    const sumSal = (fn) => r2(pays.filter((x) => x.type !== 'خصم' && x.type !== 'غياب' && fn(x)).reduce((a, x) => a + (+x.amt || 0), 0));

    const tGross = r2(todayInvs.reduce((a, i) => a + invProfit(i), 0));
    const tExp = sumExp((x) => (x.dateKey || ymd(x.date)) === todayKey);
    const tSal = sumSal((x) => (x.dateKey || ymd(x.date)) === todayKey);

    const mGross = r2(monthInvs.reduce((a, i) => a + invProfit(i), 0));
    const mExp = sumExp((x) => { const dt = new Date(x.date); return dt.getMonth() === curMonth && dt.getFullYear() === curYear; });
    const mSal = sumSal((x) => { const dt = new Date(x.date); return dt.getMonth() === curMonth && dt.getFullYear() === curYear; });

    const recentInvoices = [...invs]
      .sort((a, b) => (b.date || 0) - (a.date || 0))
      .slice(0, 45)
      .map((i) => ({
        no: i.no,
        date: i.dateKey || ymd(i.date),
        cust: (i.c && i.c.name) || '',
        phone: (i.c && i.c.phone) || '',
        car: (i.c && i.c.car) || '',
        plate: (i.c && i.c.plate) || '',
        km: (i.c && i.c.km) || '',
        tech: (i.c && i.c.tech) || '',
        method: i.method || 'كاش',
        net: invNet(i),
        paid: +i.paid || 0,
        rem: r2(Math.max(0, invNet(i) - (+i.paid || 0))),
        profit: invProfit(i),
        lines: (i.lines || [])
          .filter((l) => l.appr !== 'no')
          .map((l) => `${l.t === 'p' ? 'قطعة' : 'مصنعية'}: ${l.name} ×${l.qty} (${l.price})`),
      }));

    const openJobsList = [...openJobMap.values()].map((j) => {
      const lines = jl.filter((l) => l.jobId === j.id && l.appr !== 'no' && l.appr !== 'pending');
      return {
        plate: j.plate || 'بدون لوحة',
        car: j.car || '',
        cust: j.name || '',
        phone: j.phone || '',
        km: j.km || '',
        tech: j.tech || '',
        ready: !!j.ready,
        note: j.note || '',
        total: r2(lines.reduce((a, l) => a + (+l.qty || 1) * (+l.price || 0), 0)),
        lines: lines.map((l) => `${l.name} ×${l.qty} (${l.price})`),
      };
    });

    const debtors = cust
      .map((c) => {
        const dSum = r2(invs.filter((i) => i.cid === c.id).reduce((a, i) => a + Math.max(0, invNet(i) - (+i.paid || 0)), 0));
        return { name: c.name, phone: c.phone || '', car: c.car || '', plate: c.plate || '', debt: dSum };
      })
      .filter((x) => x.debt > 0)
      .sort((a, b) => b.debt - a.debt)
      .slice(0, 20);

    const maintLim = (d.set && +d.set.maintDays) || 90;
    const dueMaint = cust
      .map((c) => {
        const ci = invs.filter((i) => i.cid === c.id).sort((a, b) => b.date - a.date);
        if (!ci.length) return null;
        const days = Math.floor((Date.now() - ci[0].date) / 864e5);
        return days >= maintLim ? { name: c.name, phone: c.phone || '', car: c.car || '', plate: c.plate || '', daysSinceVisit: days, lastKm: (ci[0].c && ci[0].c.km) || '' } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.daysSinceVisit - a.daysSinceVisit)
      .slice(0, 15);

    const partners = ((d.set && d.set.partners) || []).map((pt) => {
      let gross = 0,
        netTot = 0;
      invs.forEach((i) =>
        (i.lines || []).forEach((l, idx) => {
          if (l.partnerId !== pt.id || l.appr === 'no') return;
          const nq = Math.max(0, (+l.qty || 0) - lineRetQty(i, idx));
          if (nq > 0) {
            const g = nq * (+l.price || 0);
            gross += g;
            netTot += g - g * ((+l.wComm || 0) / 100);
          }
        })
      );
      const paid = (d.partPays || []).filter((p) => p.pid === pt.id).reduce((a, p) => a + (+p.amt || 0), 0);
      return { name: pt.name, gross: r2(gross), netOwed: r2(netTot), paid: r2(paid), remaining: r2(netTot - paid) };
    });

    let extPending = 0,
      extCash = 0,
      extSettled = 0;
    invs.forEach((i) =>
      (i.lines || []).forEach((l, idx) => {
        if (l.partnerId !== 'ext' || l.appr === 'no') return;
        const nq = Math.max(0, (+l.qty || 0) - lineRetQty(i, idx));
        const amt = nq * (+l.price || 0);
        if (l.extPay === 'فيزا') {
          if (l.extSettled) extSettled += amt;
          else extPending += amt;
        } else extCash += amt;
      })
    );

    return {
      workshopName: (d.set && d.set.shop) || (C ? C.APP_NAME : 'المتخصص'),
      todayKey,
      currentTime: now.toLocaleString('ar-EG'),
      todayStats: {
        invoicesCount: todayInvs.length,
        sales: r2(todayInvs.reduce((a, i) => a + invNet(i), 0)),
        grossProfit: tGross,
        profit: tGross,
        expenses: tExp,
        salaries: tSal,
        netProfit: r2(tGross - tExp - tSal),
      },
      yesterdayStats: {
        invoicesCount: yestInvs.length,
        sales: r2(yestInvs.reduce((a, i) => a + invNet(i), 0)),
        grossProfit: r2(yestInvs.reduce((a, i) => a + invProfit(i), 0)),
      },
      monthStats: {
        invoicesCount: monthInvs.length,
        sales: r2(monthInvs.reduce((a, i) => a + invNet(i), 0)),
        grossProfit: mGross,
        expenses: mExp,
        salaries: mSal,
        netProfit: r2(mGross - mExp - mSal),
      },
      cashDrawerToday: C ? C.cashSummary(d, todayKey) : null,
      openCarsCount: openJobMap.size,
      openJobs: openJobsList,
      totalCustomerReceivables: r2(invs.reduce((a, i) => a + Math.max(0, invNet(i) - (+i.paid || 0)), 0)),
      topDebtors: debtors,
      customersCount: cust.length,
      dueMaintenanceAlerts: dueMaint,
      stockSummary: {
        activeSkus: activeParts.length,
        buyValue: r2(activeParts.reduce((a, p) => a + Math.max(0, +p.qty || 0) * (+p.cost || 0), 0)),
        sellValue: r2(activeParts.reduce((a, p) => a + Math.max(0, +p.qty || 0) * (+p.price || 0), 0)),
        lowStockCount: activeParts.filter((p) => (+p.qty || 0) <= (p.min == null ? 2 : +p.min)).length,
        zeroStockCount: activeParts.filter((p) => (+p.qty || 0) <= 0).length,
      },
      partsCatalogAndUsage,
      recentInvoices,
      employeesSummary: emp.filter((x) => !x.archived).map((x) => ({ name: x.name, role: x.role, weeklySalary: +x.salary || 0, commPct: +x.comm || 0 })),
      partnersAndExternal: { partners, externalPurchases: { cash: r2(extCash), visaSettled: r2(extSettled), visaPendingTransfer: r2(extPending) } },
      quotesSummary: { total: quotes.length, openCount: quotes.filter((x) => !x.converted).length, recent: quotes.slice(0, 12).map((q) => ({ no: q.no, cust: q.cust, car: q.car, plate: q.plate, total: q.total, converted: !!q.converted })) },
      suppliersSummary: {
        count: sup.length,
        purchasesCount: pur.length,
        totalDebt: r2(sup.reduce((a, s) => {
          const ps = pur.filter((x) => x.supId === s.id);
          const sps = supPays.filter((x) => x.supId === s.id);
          const t = ps.reduce((b, x) => b + (+x.total || 0), 0);
          const p = ps.reduce((b, x) => b + (+x.paid || 0), 0) + sps.reduce((b, x) => b + (+x.amt || 0), 0);
          return a + Math.max(0, t - p);
        }, 0)),
        recentPurchases: pur.slice(0, 12).map((p) => ({ no: p.no, sup: p.supName || '', total: p.total, paid: p.paid || 0, date: p.dateKey || ymd(p.date) })),
      },
      recentExpenses: exp.slice(0, 20).map((x) => ({ date: x.dateKey || ymd(x.date), desc: x.desc, amt: x.amt, method: x.method || 'كاش' })),
      reviewsSummary: { count: reviews.length, recent: reviews.slice(0, 8).map((r) => ({ cust: r.cust, car: r.car, rating: r.rating, comment: r.comment })) },
      recentAudit: audit.slice(0, 12).map((a) => ({ user: a.user, action: a.action, detail: a.detail })),
    };
  }

  function buildAiSystemPrompt(snapshot) {
    return [
      `أنت المساعد والمدير المالي والمهندس الذكي الخبير لمركز صيانة سيارات "${snapshot.workshopName}".`,
      'تقدر ترد على **أي سؤال** في أي مجال يخص الورشة أو السيارات أو الإدارة:',
      '1) **البيانات والحسابات:** حلّل المبيعات، الأرباح الصافية، أرصدة الدرج والقنوات (فودافون كاش / إنستاباي / فيزا / بنكي)، الفواتير، المديونيات، الشركاء، المشتريات الخارجية المعلقة، الموظفين، المخزن وتقييمه، المقايسات، وسجل صيانات كل عربية — والتزم بالأرقام الدقيقة من الـ JSON المرفق فقط دون أي تخمين.',
      '2) **الأعطال والميكانيكا وكهرباء السيارات وأكواد الأعطال (OBD):** اشرح السبب المحتمل، خطوات الفحص المرتبة، واقترح القطع المناسبة **مع أسعار البيع والرصيد الحالي من مخزن الورشة (`partsCatalogAndUsage`) إن كانت موجودة**، واذكر لو قطعة مش متوفرة أو قربت تخلص.',
      '3) **الإدارة والنمو ورسائل العملاء:** اقترح حلول عملية، أو اكتب رسائل واتساب جاهزة للعملاء لو طُلب منك.',
      '4) **الصور:** لو المستخدم رفع صورة (قطعة غيار، كود/باركود، لمبة طبلون، فاتورة)، حلّلها بدقة وطابقها مع المخزن.',
      'أسلوب الرد: باللهجة المصرية البسيطة والمحترفة، نقط واضحة ومنظمة مع إبراز الأرقام والنقاط المهمة بـ **علامات النجمتين**. لو معلومة خاصة بالورشة غير موجودة في البيانات، وضّح ذلك بأمانة.',
      '',
      'بيانات الورشة الحية الحالية (JSON):',
      JSON.stringify(snapshot),
    ].join('\n');
  }

  const apiObj = { answer, normAr, buildSnapshot, buildAiSystemPrompt };
  if (typeof window !== 'undefined') window.AI = apiObj;
  if (typeof module !== 'undefined' && module.exports) module.exports = apiObj;
})();
