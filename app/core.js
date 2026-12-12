(function () {
  const APP_NAME = 'الباجيرو - درش الميكانيكي';
  const APP_VERSION = '1.0.5';
  const COLS = [
    'parts',
    'cust',
    'jobs',
    'jl',
    'invs',
    'exp',
    'emp',
    'pays',
    'att',
    'cash',
    'quotes',
    'partPays',
    'shifts',
    'deletedInvs',
    'audit',
    'reviews',
    'sup',
    'pur',
    'supPays',
  ];

  const clone = (o) => {
    try {
      if (typeof structuredClone === 'function') return structuredClone(o);
    } catch (_) {}
    return JSON.parse(JSON.stringify(o));
  };
  const r2 = (v) => Math.round(((+v || 0) + Number.EPSILON) * 100) / 100;
  const ymd = (d = Date.now()) => {
    const x = new Date(d);
    return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  };

  const base = () => ({
    set: {
      shop: APP_NAME,
      bays: [1, 2, 3, 4, 5, 6].map((i) => ({ id: 'b' + i, name: 'ونش ' + i })),
      partners: [
        { id: 'p1', name: 'الشريك الأول', mark: 'ش1', comm: 0 },
        { id: 'p2', name: 'الشريك الثاني', mark: 'ش2', comm: 0 },
        { id: 'p3', name: 'الشريك الثالث', mark: 'ش3', comm: 0 },
      ],
      extMark: 'خ',
      users: [],
      phone: '',
      addr: '',
      tax: 0,
      pin: '',
      masterPin: '',
      allowZeroStock: true,
      cats: ['زيوت وسوائل', 'فلاتر', 'فرامل', 'عفشة', 'كهرباء', 'متنوع'],
      sound: 1,
      maintDays: 90,
      packages: [
        { id: 'pkg1', name: 'صيانة دورية (زيت + فلتر)', items: [{ t: 'l', name: 'تغيير زيت وفلتر', qty: 1, price: 150, partHint: 'فلتر زيت' }, { t: 'p', name: 'زيت محرك 4 لتر', qty: 1, price: 520, cost: 420 }] },
        { id: 'pkg2', name: 'فحص كمبيوتر وبوابة', items: [{ t: 'l', name: 'كشف كمبيوتر وتشخيص', qty: 1, price: 200 }, { t: 'l', name: 'تنظيف بوابة وحقن', qty: 1, price: 250 }] },
        { id: 'pkg3', name: 'طقم فرامل أمامي + مصنعية', items: [{ t: 'l', name: 'تغيير تيل فرامل أمامي', qty: 1, price: 200 }, { t: 'p', name: 'تيل فرامل أمامي', qty: 1, price: 350, cost: 250 }] }
      ],
      updateUrl: '',
      ai: { provider: 'gemini', geminiKey: '', openaiKey: '', openrouterKey: '', model: '' },
      inv: {
        title: 'فاتورة',
        color: '#c8102e',
        logo: 1,
        xr: 0,
        next: '',
        footer: 'شكراً لتعاملكم معنا',
        terms: '',
        size: 'a4',
        wMm: 80,
        hMm: 0,
        mMm: 4,
        fontPx: 13,
        shopInfo: 1,
        cPhone: 1,
        carInfo: 1,
        km: 1,
        tech: 0,
        marks: 1,
        groupZones: 0,
        warr: 0,
        payInfo: 1,
        notes: 1,
        bwPrint: 1,
        wm: 1,
        wmTone: 'med',
        tpl: '1',
        font: 'cairo',
        sign: 0,
        headerNote: '',
      },
    },
    seq: 1,
    parts: [],
    cust: [],
    jobs: [],
    jl: [],
    invs: [],
    exp: [],
    emp: [],
    pays: [],
    att: [],
    cash: [],
    quotes: [],
    partPays: [],
    shifts: [],
    deletedInvs: [],
    audit: [],
    reviews: [],
    sup: [],
    pur: [],
    supPays: [],
  });

  function norm(s) {
    const b = base();
    s = Object.assign(b, s || {});
    s.set = Object.assign(base().set, s.set || {});
    s.set.inv = Object.assign(base().set.inv, s.set.inv || {});
    s.set.ai = Object.assign(base().set.ai, s.set.ai || {});
    if (!Array.isArray(s.set.bays) || !s.set.bays.length) s.set.bays = base().set.bays;
    if (!Array.isArray(s.set.partners) || !s.set.partners.length) s.set.partners = base().set.partners;
    s.set.partners.forEach((p, idx) => {
      if (!p.mark) p.mark = 'ش' + (idx + 1);
      if (p.comm == null) p.comm = 0;
    });
    if (!s.set.extMark) s.set.extMark = 'خ';
    if (s.set.sound == null) s.set.sound = 1;
    if (!s.set.maintDays || +s.set.maintDays < 7) s.set.maintDays = 90;
    if (!Array.isArray(s.set.packages)) s.set.packages = base().set.packages;
    if (!Array.isArray(s.set.users)) s.set.users = [];
    if (!Array.isArray(s.set.cats)) s.set.cats = [];
    if (!Array.isArray(s.set.hiddenCats)) s.set.hiddenCats = [];
    if (s.set.shop === 'ورشة الأمانة لصيانة السيارات' || s.set.shop === 'المتخصصون') s.set.shop = APP_NAME;
    if (s.set.inv.color === '#3d6fb6') s.set.inv.color = '#d6000a';
    COLS.forEach((c) => {
      if (!Array.isArray(s[c])) s[c] = [];
    });
    s.parts.forEach((p) => {
      p.id = p.id || p.code;
      p.cat = p.cat || '';
      if (p.min == null) p.min = 2;
    });
    s.invs.forEach((i) => {
      i.id = i.id || i.no + '-' + i.date;
      if (!Array.isArray(i.returns)) i.returns = [];
    });
    return s;
  }

  function lineRetQty(inv, idx) {
    return (inv && inv.returns ? inv.returns : []).reduce(
      (a, r) => a + (r.items || []).filter((it) => it.idx === idx).reduce((b, it) => b + (+it.qty || 0), 0),
      0
    );
  }

  function retAmt(inv) {
    return r2((inv && inv.returns ? inv.returns : []).reduce((a, r) => a + (+r.total || 0), 0));
  }

  function invNet(inv) {
    return r2(Math.max(0, (+inv.total || 0) - retAmt(inv)));
  }

  function invProfit(inv) {
    const lines = inv && inv.lines ? inv.lines : [];
    const pProf = lines.reduce((a, l, idx) => {
      if (l.appr === 'no') return a;
      const nq = Math.max(0, (+l.qty || 0) - lineRetQty(inv, idx));
      if (!nq) return a;
      if (l.partnerId === 'ext') return l.extHasProfit ? a + nq * ((+l.price || 0) - (+l.cost || 0)) : a;
      if (l.partnerId) return a + nq * (+l.price || 0) * ((+l.wComm || 0) / 100);
      return a + nq * ((+l.price || 0) - (+l.cost || 0));
    }, 0);
    const net = invNet(inv);
    const disc = net === 0 && retAmt(inv) > 0 ? 0 : +inv.disc || 0;
    return r2(pProf - disc);
  }

  function cashSummary(S, dk = ymd(), shiftObj = null) {
    const C = S.cash || [];
    const shifts = S.shifts || [];
    const openShift = shiftObj || shifts.find((sh) => sh.status === 'open' && sh.dateKey === dk) || null;
    const closedShift = !openShift ? shifts.find((sh) => sh.status === 'closed' && sh.dateKey === dk) || null : null;
    const targetShift = openShift || closedShift;
    const matchRec = (rec, tsFallback) => {
      if (targetShift) {
        if (rec.shiftId) return rec.shiftId === targetShift.id;
        return (rec.dateKey || ymd(tsFallback || rec.date)) === dk;
      }
      return (rec.dateKey || ymd(tsFallback || rec.date)) === dk;
    };

    const SINGLE_METHODS = ['كاش', 'فودافون كاش', 'إنستاباي', 'فيزا', 'تحويل بنكي'];
    const invsDay = (S.invs || []).filter((i) => matchRec(i, i.date));
    const initAmt = (i) => {
      const paidNow = +i.paid || 0;
      const im = i.initMethod || i.method || 'كاش';
      if (paidNow <= 0 && !(i.returns && i.returns.length) && !C.some((x) => x.invId === i.id && x.kind === 'out' && (!x.method || x.method === im))) return 0;
      return i.initPaid != null ? +i.initPaid || 0 : paidNow;
    };
    const initMeth = (i) => {
      if (
        !(Array.isArray(i.initPaySplit) && i.initPaySplit.length) &&
        !(Array.isArray(i.paySplit) && i.paySplit.length) &&
        SINGLE_METHODS.includes(i.method) &&
        (i.initPaid == null || Math.abs((+i.paid || 0) - (+i.initPaid || 0)) < 0.01)
      ) {
        return i.method;
      }
      return i.initMethod || i.method || 'كاش';
    };
    const smM = (m) =>
      invsDay.reduce((a, i) => {
        if (initAmt(i) <= 0) return a;
        if (Array.isArray(i.initPaySplit) && i.initPaySplit.length) {
          return a + i.initPaySplit.filter((x) => x.m === m).reduce((s, x) => s + (+x.amt || 0), 0);
        }
        if (Array.isArray(i.paySplit) && i.paySplit.length && i.initPaid == null) {
          return a + i.paySplit.filter((x) => x.m === m).reduce((s, x) => s + (+x.amt || 0), 0);
        }
        return a + (initMeth(i) === m ? initAmt(i) : 0);
      }, 0);

    const dayOps = C.filter((x) => x.kind !== 'close' && matchRec(x, x.date));
    const isCashOp = (x) => !x.method || x.method === 'كاش';
    const dayExps = (S.exp || []).filter((x) => matchRec(x, x.date));
    const dayPays = (S.pays || []).filter((p) => p.type !== 'خصم' && p.type !== 'غياب' && matchRec(p, p.date));
    const cashOpsNonCash = (kind, m) =>
      dayOps
        .filter((x) => x.kind === kind && x.method && x.method !== 'كاش' && x.method === m)
        .reduce((a, x) => a + (+x.amt || 0), 0);
    const expNonCash = (m) => dayExps.filter((x) => x.method === m).reduce((a, x) => a + (+x.amt || 0), 0);
    const payNonCash = (m) => dayPays.filter((p) => p.method === m).reduce((a, p) => a + (+p.amt || 0), 0);

    const buildNonCashChannel = (m) => {
      const chIn = r2(smM(m) + cashOpsNonCash('in', m));
      const chOut = r2(cashOpsNonCash('out', m) + expNonCash(m) + payNonCash(m));
      return { opening: 0, in: chIn, out: chOut, net: r2(chIn - chOut) };
    };
    const chVoda = buildNonCashChannel('فودافون كاش');
    const chInsta = buildNonCashChannel('إنستاباي');
    const chVisa = buildNonCashChannel('فيزا');
    const chBank = buildNonCashChannel('تحويل بنكي');

    const invCash = r2(smM('كاش'));
    const invVoda = chVoda.net;
    const invInsta = chInsta.net;
    const invVisa = chVisa.net;
    const invBank = chBank.net;
    const nonCash = r2(invVoda + invInsta + invVisa + invBank);

    const expOut = r2(dayExps.filter(isCashOp).reduce((a, x) => a + (+x.amt || 0), 0));
    const payOut = r2(dayPays.filter(isCashOp).reduce((a, p) => a + (+p.amt || 0), 0));

    const openRec = dayOps.find((x) => x.kind === 'open');
    const prevClose = C.filter((x) => x.kind === 'close' && x.dateKey < dk).sort((a, b) => b.dateKey.localeCompare(a.dateKey))[0];
    const opening = r2(
      openShift && openShift.opening != null
        ? +openShift.opening
        : openRec
          ? +openRec.amt || 0
          : prevClose
            ? +prevClose.counted || 0
            : 0
    );

    const custIn = r2(dayOps.filter((x) => x.kind === 'in' && isCashOp(x)).reduce((a, x) => a + (+x.amt || 0), 0));
    const custOut = r2(dayOps.filter((x) => x.kind === 'out' && isCashOp(x)).reduce((a, x) => a + (+x.amt || 0), 0));

    let extCashOut = 0;
    let extVisaOut = 0;
    invsDay.forEach((i) =>
      (i.lines || []).forEach((l, idx) => {
        if (l.partnerId !== 'ext' || l.appr === 'no') return;
        const nq = Math.max(0, (+l.qty || 0) - lineRetQty(i, idx));
        if (!nq) return;
        const unitCost = l.extHasProfit ? Math.max(0, +l.cost || 0) : (+l.price || 0);
        const v = nq * unitCost;
        if (l.extPay === 'فيزا' || l.extPay === 'تحويل' || l.extPay === 'معلق') extVisaOut += v;
        else extCashOut += v;
      })
    );
    extCashOut = r2(extCashOut);
    extVisaOut = r2(extVisaOut);

    const cashIn = r2(invCash + custIn);
    const cashOut = r2(expOut + payOut + custOut + extCashOut);
    const expected = r2(opening + cashIn - cashOut);
    const closed = C.find((x) => x.id === 'close_' + dk || (x.kind === 'close' && x.dateKey === dk)) || closedShift || null;

    if (closed && !openShift && closed.expected != null) {
      const cOpen = r2(+closed.opening || 0);
      const cIn = closed.cashIn != null ? r2(+closed.cashIn || 0) : cashIn;
      const cOut = closed.cashOut != null ? r2(+closed.cashOut || 0) : cashOut;
      const cExp = r2(+closed.expected || 0);
      const cNon = closed.nonCash != null ? r2(+closed.nonCash || 0) : nonCash;
      const channels = {
        'كاش': { opening: cOpen, in: cIn, out: cOut, net: cExp },
        'فودافون كاش': chVoda,
        'إنستاباي': chInsta,
        'فيزا': chVisa,
        'تحويل بنكي': chBank,
      };
      const totalIn = r2(cIn + chVoda.in + chInsta.in + chVisa.in + chBank.in);
      const totalOut = r2(cOut + chVoda.out + chInsta.out + chVisa.out + chBank.out);
      return {
        dk,
        opening: cOpen,
        openingAuto: !openRec && !(openShift && openShift.openingManual) && !!prevClose,
        invCash,
        invVoda,
        invInsta,
        invVisa,
        invBank,
        nonCash: cNon,
        custIn,
        custOut,
        expOut,
        payOut,
        extCashOut,
        extVisaOut,
        cashIn: cIn,
        cashOut: cOut,
        expected: cExp,
        channels,
        totalIn,
        totalOut,
        totalLiquid: r2(cExp + cNon),
        closed,
        dayOps,
        invsDay,
        activeShift: null,
      };
    }

    const channels = {
      'كاش': { opening, in: cashIn, out: cashOut, net: expected },
      'فودافون كاش': chVoda,
      'إنستاباي': chInsta,
      'فيزا': chVisa,
      'تحويل بنكي': chBank,
    };
    const totalIn = r2(cashIn + chVoda.in + chInsta.in + chVisa.in + chBank.in);
    const totalOut = r2(cashOut + chVoda.out + chInsta.out + chVisa.out + chBank.out);

    return {
      dk,
      opening,
      openingAuto: !openRec && !(openShift && openShift.openingManual) && !!prevClose,
      invCash,
      invVoda,
      invInsta,
      invVisa,
      invBank,
      nonCash,
      custIn,
      custOut,
      expOut,
      payOut,
      extCashOut,
      extVisaOut,
      cashIn,
      cashOut,
      expected,
      channels,
      totalIn,
      totalOut,
      totalLiquid: r2(expected + nonCash),
      closed,
      dayOps,
      invsDay,
      activeShift: openShift,
    };
  }

  function diff(a, b) {
    const ops = [];
    COLS.forEach((c) => {
      const m = new Map((a[c] || []).map((r) => [r.id, r]));
      const seen = new Set();
      (b[c] || []).forEach((r) => {
        seen.add(r.id);
        const o = m.get(r.id);
        if (!o) {
          ops.push({ c, op: 'set', rec: r });
          return;
        }
        if (o === r || JSON.stringify(o) === JSON.stringify(r)) return;
        if (
          c === 'parts' &&
          JSON.stringify(Object.assign({}, o, { qty: 0 })) === JSON.stringify(Object.assign({}, r, { qty: 0 }))
        ) {
          ops.push({ c, op: 'inc', id: r.id, by: r.qty - o.qty });
        } else {
          ops.push({ c, op: 'set', rec: r });
        }
      });
      (a[c] || []).forEach((r) => {
        if (!seen.has(r.id)) ops.push({ c, op: 'del', id: r.id });
      });
    });
    if (JSON.stringify(a.set) !== JSON.stringify(b.set)) ops.push({ c: 'meta', op: 'set', v: b.set });
    return ops;
  }

  function apply(s, ops, srv) {
    ops.forEach((o) => {
      if (o.c === 'meta') {
        if (o.v && typeof o.v === 'object') s.set = o.v;
        return;
      }
      const L = s[o.c];
      if (!Array.isArray(L)) return;
      const id = o.rec ? o.rec.id : o.id;
      const i = L.findIndex((r) => r.id === id);
      if (o.op === 'set') {
        const r = o.rec;
        if (o.c === 'invs' && !r.no && srv) r.no = s.seq++;
        i >= 0 ? (L[i] = r) : L.push(r);
      } else if (o.op === 'del') {
        if (i >= 0) L.splice(i, 1);
      } else if (o.op === 'inc' && i >= 0) {
        L[i].qty = Math.max(0, (+L[i].qty || 0) + (+o.by || 0));
      }
    });
  }

  const Core = {
    APP_NAME,
    APP_VERSION,
    COLS,
    clone,
    r2,
    ymd,
    base,
    norm,
    lineRetQty,
    retAmt,
    invNet,
    invProfit,
    cashSummary,
    diff,
    apply,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
  else window.Core = Core;
})();
