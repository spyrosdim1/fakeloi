// Καθαρή λογική της εφαρμογής: χωρίς DOM, χωρίς αποθήκευση.
// Όλα τα ποσά κρατιούνται σε λεπτά (ακέραιοι) για να μην έχουμε σφάλματα στρογγυλοποίησης.

export const FREE = 'free'; // ο «ελεύθερος» κουμπαράς: έσοδα που δεν έχουν μπει σε φάκελο

/* ---------- Μήνες ---------- */
export const ym = (date) => date.slice(0, 7);

export function monthAdd(m, n) {
  let [y, mo] = m.split('-').map(Number);
  mo += n;
  y += Math.floor((mo - 1) / 12);
  mo = (((mo - 1) % 12) + 12) % 12 + 1;
  return `${y}-${String(mo).padStart(2, '0')}`;
}

export function monthsBetween(a, b) {
  const out = [];
  for (let m = a; m <= b; m = monthAdd(m, 1)) out.push(m);
  return out;
}

export function todayISO(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const MONTHS = ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μαΐ', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ'];
const MONTHS_LONG = ['Ιανουάριος', 'Φεβρουάριος', 'Μάρτιος', 'Απρίλιος', 'Μάιος', 'Ιούνιος', 'Ιούλιος', 'Αύγουστος', 'Σεπτέμβριος', 'Οκτώβριος', 'Νοέμβριος', 'Δεκέμβριος'];
export const monthLabel = (m, long = false) => {
  const [y, mo] = m.split('-').map(Number);
  return `${(long ? MONTHS_LONG : MONTHS)[mo - 1]} ${y}`;
};
export const monthShort = (m) => MONTHS[Number(m.slice(5, 7)) - 1];

/* ---------- Ποσά ---------- */
export const toCents = (v) => {
  if (typeof v === 'number') return Math.round(v * 100);
  const s = String(v).trim().replace(/\s/g, '').replace('€', '');
  if (!s) return 0;
  // "1.234,56" ή "1234,56" ή "1234.56"
  const norm = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(norm);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};
const fmt = new Intl.NumberFormat('el-GR', { style: 'currency', currency: 'EUR' });
const fmt0 = new Intl.NumberFormat('el-GR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
export const money = (c, round = false) => (round ? fmt0 : fmt).format((c || 0) / 100);

/* ---------- Κινήσεις ---------- */
// Οι προγραμματισμένες πληρωμές (planned:true) μετράνε μόνο στην εκτίμηση, όχι στα πραγματικά υπόλοιπα.
export const real = (state) => state.tx.filter((t) => !t.planned);
export const plannedTx = (state) => state.tx.filter((t) => t.planned);

/* ---------- Πηγές εσόδων ---------- */
// src.plan: [{from, amount}] όπως στους φακέλους· παλιά δεδομένα έχουν μόνο src.expected.
export function sourceExpected(src, month) {
  if (!src.plan || !src.plan.length) return src.expected || 0;
  let amt = 0;
  for (const p of src.plan) if (p.from <= month) amt = p.amount;
  return amt;
}
export function setSourceExpected(state, src, month, amount) {
  if (!src.plan || !src.plan.length) src.plan = [{ from: state.settings.startMonth, amount: src.expected || 0 }];
  setPlanAmount(src, month < state.settings.startMonth ? state.settings.startMonth : month, amount);
  src.expected = sourceExpected(src, '9999-12');
  return src;
}
export const expectedIncomeFor = (state, month) => state.sources.reduce((a, s) => a + sourceExpected(s, month), 0);

/* ---------- Φάκελοι ---------- */
// env.plan: [{from:'YYYY-MM', amount:cents}] ταξινομημένο. Το ποσό ισχύει από εκείνο τον μήνα και μετά,
// οπότε αλλαγή ποσού δεν ξαναγράφει το παρελθόν.
export function allocFor(env, month) {
  if (env.archivedFrom && month >= env.archivedFrom) return 0;
  let amt = 0;
  for (const p of env.plan) if (p.from <= month) amt = p.amount;
  return amt;
}

export function setPlanAmount(env, month, amount) {
  const plan = env.plan.filter((p) => p.from < month);
  const prev = plan.length ? plan[plan.length - 1].amount : null;
  if (prev !== amount) plan.push({ from: month, amount });
  // ό,τι είχε οριστεί για μελλοντικούς μήνες αντικαθίσταται
  env.plan = plan.length ? plan : [{ from: month, amount }];
  return env;
}

function txEffect(tx, envId) {
  if (tx.kind === 'expense' && tx.env === envId) return -tx.amount;
  if (tx.kind === 'move') {
    let e = 0;
    if (tx.from === envId) e -= tx.amount;
    if (tx.to === envId) e += tx.amount;
    return e;
  }
  return 0;
}

/** Υπόλοιπο φακέλου στο τέλος του μήνα `upto`. */
export function envelopeBalance(state, envId, upto) {
  const env = state.envelopes.find((e) => e.id === envId);
  if (!env) return 0;
  let bal = env.opening || 0;
  for (const m of monthsBetween(state.settings.startMonth, upto)) bal += allocFor(env, m);
  for (const tx of real(state)) if (ym(tx.date) <= upto) bal += txEffect(tx, envId);
  return bal;
}

/** Ελεύθερα χρήματα: αρχικό + έσοδα − ό,τι μοιράστηκε σε φακέλους ± μεταφορές. */
export function freeBalance(state, upto) {
  let bal = state.settings.openingFree || 0;
  for (const m of monthsBetween(state.settings.startMonth, upto))
    for (const env of state.envelopes) bal -= allocFor(env, m);
  for (const tx of real(state)) {
    if (ym(tx.date) > upto) continue;
    if (tx.kind === 'income') bal += tx.amount;
    if (tx.kind === 'expense' && tx.env === FREE) bal -= tx.amount;
    if (tx.kind === 'move') {
      if (tx.from === FREE) bal -= tx.amount;
      if (tx.to === FREE) bal += tx.amount;
    }
  }
  return bal;
}

export function monthSummary(state, month) {
  const inMonth = real(state).filter((t) => ym(t.date) === month);
  const income = sum(inMonth.filter((t) => t.kind === 'income'));
  const spent = sum(inMonth.filter((t) => t.kind === 'expense'));
  const expectedIncome = expectedIncomeFor(state, month);
  const prev = monthAdd(month, -1);

  const envs = state.envelopes
    .filter((e) => !e.archivedFrom || e.archivedFrom > month || envelopeBalance(state, e.id, month) !== 0)
    .map((env) => {
      const alloc = allocFor(env, month);
      const envSpent = sum(inMonth.filter((t) => t.kind === 'expense' && t.env === env.id));
      const start = envelopeBalance(state, env.id, prev);
      const end = envelopeBalance(state, env.id, month);
      return { env, alloc, spent: envSpent, start, end, available: start + alloc };
    });

  const allocated = envs.reduce((a, e) => a + e.alloc, 0);
  const groups = [];
  for (const e of envs) {
    let g = groups.find((x) => x.name === e.env.group);
    if (!g) groups.push((g = { name: e.env.group, alloc: 0, spent: 0, end: 0, items: [] }));
    g.alloc += e.alloc; g.spent += e.spent; g.end += e.end; g.items.push(e);
  }
  const freeSpent = sum(inMonth.filter((t) => t.kind === 'expense' && t.env === FREE));
  return {
    month, income, expectedIncome, spent, allocated, freeSpent,
    saved: income - spent,
    savingsRate: income > 0 ? (income - spent) / income : null,
    envelopesTotal: envs.reduce((a, e) => a + e.end, 0),
    free: freeBalance(state, month),
    negatives: envs.filter((e) => e.end < 0),
    groups, envs,
  };
}

const sum = (arr) => arr.reduce((a, t) => a + t.amount, 0);

/** Ετήσιοι λογαριασμοί (ασφάλεια, τέλη): φτάνει ο φάκελος μέχρι την πληρωμή; */
export function billStatus(state, env, month) {
  if (!env.bill || !env.bill.amount || !env.bill.month) return null;
  const every = env.bill.every || 12; // 12 = ετήσια, 6 = εξαμηνιαία, 3 = τριμηνιαία
  const isDue = (m) => ((Number(m.slice(5, 7)) - env.bill.month) % every + every) % every === 0;
  let due = month;
  while (!isDue(due)) due = monthAdd(due, 1);
  // Αν πληρώθηκε ήδη στον μήνα πληρωμής, κοιτάμε την επόμενη δόση
  const paidThisMonth = due === month && real(state).some((t) => t.kind === 'expense' && t.env === env.id && ym(t.date) === month);
  const target = paidThisMonth ? monthAdd(due, every) : due;
  const bal = envelopeBalance(state, env.id, month);
  const monthsLeft = monthsBetween(monthAdd(month, 1), target).length;
  let projected = bal;
  for (let i = 1; i <= monthsLeft; i++) projected += allocFor(env, monthAdd(month, i));
  const shortfall = env.bill.amount - projected;
  const suggested = monthsLeft > 0 ? Math.ceil(Math.max(0, env.bill.amount - bal) / monthsLeft / 100) * 100 : null;
  return { due: target, monthsLeft, balance: bal, projected, shortfall, ok: shortfall <= 0, suggested };
}

/** Πάγια: δημιουργεί τις κινήσεις του μήνα για φακέλους με autopay, αν δεν υπάρχουν ήδη. */
export function autopayDrafts(state, month, date) {
  return state.envelopes
    .filter((e) => e.autopay && allocFor(e, month) > 0)
    .filter((e) => !real(state).some((t) => t.kind === 'expense' && t.env === e.id && ym(t.date) === month))
    .map((e) => ({ kind: 'expense', env: e.id, amount: allocFor(e, month), date, account: e.account || state.accounts[0], note: 'Πάγιο' }));
}

/** Μηνιαία ιστορία για γράφημα. */
export function history(state, upto, n = 6) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const m = monthAdd(upto, -i);
    const t = real(state).filter((x) => ym(x.date) === m);
    out.push({ month: m, income: sum(t.filter((x) => x.kind === 'income')), spent: sum(t.filter((x) => x.kind === 'expense')) });
  }
  return out;
}

/* ---------- Γρήγορη καταχώριση από κείμενο / φωνή ---------- */
export function norm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ς/g, 'σ')
    .trim();
}

/** "βενζίνη 40,5 κάρτα" → {amount:4050, env:'…', account:'Κάρτα', note:'βενζίνη'} */
export function parseQuick(text, state) {
  const res = { amount: null, env: null, account: null, kind: 'expense', note: '' };
  const m = String(text).match(/(\d+(?:[.,]\d{1,2})?)/);
  if (m) res.amount = toCents(m[1]);
  const rest = String(text).replace(m ? m[0] : '', ' ').replace(/€|ευρω|ευρώ/gi, ' ');
  const words = norm(rest).split(/[^a-zα-ω0-9]+/).filter((w) => w.length >= 2);

  const accHit = state.accounts.find((a) => words.some((w) => norm(a).startsWith(w) && w.length >= 3));
  if (accHit) res.account = accHit;
  const used = new Set(accHit ? words.filter((w) => norm(accHit).startsWith(w)) : []);

  if (words.some((w) => ['εσοδο', 'μισθοσ', 'πληρωμη'].includes(w))) res.kind = 'income';

  let best = { score: 0, id: null };
  const cands = res.kind === 'income' ? state.sources : state.envelopes.filter((e) => !e.archivedFrom);
  for (const c of cands) {
    const keys = [c.name, ...(c.keywords || '').split(',')].map(norm).filter(Boolean);
    for (const w of words) {
      if (used.has(w) || w.length < 3) continue;
      for (const k of keys) {
        for (const kw of k.split(/[^a-zα-ω0-9]+/)) {
          if (kw.length < 3) continue;
          let s = 0;
          if (kw === w) s = 3;
          else if (kw.startsWith(w) || w.startsWith(kw)) s = 2;
          else if (kw.includes(w) && w.length >= 4) s = 1;
          if (s > best.score) best = { score: s, id: c.id };
        }
      }
    }
  }
  if (res.kind === 'income') res.source = best.id;
  else res.env = best.id;
  res.note = words.filter((w) => !used.has(w)).join(' ');
  return res;
}

/* ---------- Εξαγωγή ---------- */
export function toCSV(state) {
  const envName = (id) => (id === FREE ? 'Ελεύθερα' : state.envelopes.find((e) => e.id === id)?.name || '');
  const srcName = (id) => state.sources.find((s) => s.id === id)?.name || '';
  const kinds = { expense: 'Έξοδο', income: 'Έσοδο', move: 'Μεταφορά' };
  const rows = [['Ημερομηνία', 'Είδος', 'Ποσό', 'Φάκελος/Πηγή', 'Προς', 'Λογαριασμός', 'Σημείωση']];
  for (const t of [...real(state)].sort((a, b) => a.date.localeCompare(b.date))) {
    rows.push([
      t.date, kinds[t.kind], (t.amount / 100).toFixed(2).replace('.', ','),
      t.kind === 'income' ? srcName(t.source) : t.kind === 'move' ? envName(t.from) : envName(t.env),
      t.kind === 'move' ? envName(t.to) : '', t.account || '', t.note || '',
    ]);
  }
  return '﻿' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
}

export function validateState(s) {
  return s && Array.isArray(s.envelopes) && Array.isArray(s.tx) && Array.isArray(s.sources) && s.settings && s.settings.startMonth;
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/* ---------- Εκτίμηση έτους ---------- */
// 'avg'  = ξοδεύεται κάθε μήνα (super market, βενζίνη): εκτίμηση = μέσος όρος των τελευταίων μηνών
// 'save' = κουμπαράς (ασφάλεια, σέρβις): εκτίμηση = μόνο οι προγραμματισμένες/περιοδικές πληρωμές
export const forecastType = (env) => env.forecast || (env.bill ? 'save' : 'avg');

export function billDue(env, month) {
  if (!env.bill || !env.bill.amount || !env.bill.month) return false;
  const every = env.bill.every || 12;
  return ((Number(month.slice(5, 7)) - env.bill.month) % every + every) % every === 0;
}

/** Μέσος όρος πραγματικών εξόδων των 3 τελευταίων ολοκληρωμένων μηνών (χωρίς δεδομένα: το μηνιαίο ποσό). */
export function avgSpend(state, env, curr) {
  const months = [1, 2, 3].map((i) => monthAdd(curr, -i)).filter((m) => m >= state.settings.startMonth);
  if (!months.length) return allocFor(env, curr);
  const tx = real(state);
  const total = months.reduce((a, m) => a + sum(tx.filter((t) => t.kind === 'expense' && t.env === env.id && ym(t.date) === m)), 0);
  return Math.round(total / months.length);
}

/**
 * Πίνακας 12 μηνών. Περασμένοι μήνες: πραγματικά. Τρέχων και επόμενοι: εκτίμηση.
 * overrides: {envId: cents} δοκιμαστικό μηνιαίο ποσό από τον τρέχοντα μήνα (για το «τι θα γίνει αν»).
 */
export function yearGrid(state, year, curr, overrides = {}) {
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const tx = real(state), plan = plannedTx(state);
  const alloc = (env, m) => {
    const o = overrides[env.id];
    if (o == null) return allocFor(env, m);
    const amount = typeof o === 'number' ? o : o.amount;
    const from = typeof o === 'number' || !o.from || o.from < curr ? curr : o.from;
    return m >= from ? amount : allocFor(env, m);
  };
  const envs = state.envelopes
    .filter((e) => !e.archivedFrom || e.archivedFrom > months[0] || envelopeBalance(state, e.id, months[0]) !== 0)
    .sort((a, b) => a.order - b.order);

  const rows = envs.map((env) => {
    const type = forecastType(env);
    const baseline = type === 'avg' ? avgSpend(state, env, curr) : 0;
    let prev = null;
    const cells = months.map((m) => {
      const mine = (t) => ym(t.date) === m && (t.env === env.id || t.from === env.id || t.to === env.id);
      const actualSpent = sum(tx.filter((t) => mine(t) && t.kind === 'expense' && t.env === env.id));
      const planned = plan.filter((t) => mine(t) && t.kind === 'expense');
      const plannedSum = sum(planned);
      const a = alloc(env, m);
      if (m < state.settings.startMonth) return { m, alloc: 0, spent: 0, end: 0, state: 'pre', planned, bill: 0 };
      if (m < curr) {
        const end = envelopeBalance(state, env.id, m);
        prev = end;
        return { m, alloc: a, spent: actualSpent, end, state: 'past', planned, bill: 0 };
      }
      if (prev === null) prev = envelopeBalance(state, env.id, monthAdd(m, -1));
      const moves = tx.filter((t) => mine(t) && t.kind === 'move').reduce((x, t) => x + (t.to === env.id ? t.amount : 0) - (t.from === env.id ? t.amount : 0), 0);
      const bill = billDue(env, m) && !plannedSum && !actualSpent ? env.bill.amount : 0;
      const variable = type === 'avg' ? Math.max(0, baseline - actualSpent) : 0;
      const spent = actualSpent + plannedSum + bill + variable;
      const end = prev + a + moves - spent;
      prev = end;
      return { m, alloc: a, spent, end, state: m === curr ? 'current' : 'future', planned, bill, actualSpent };
    });
    return { env, type, baseline, cells };
  });

  const incomeRows = state.sources.map((src) => ({
    src,
    cells: months.map((m) => {
      const act = sum(tx.filter((t) => t.kind === 'income' && t.source === src.id && ym(t.date) === m));
      const exp = sourceExpected(src, m);
      if (m < state.settings.startMonth) return { m, value: act, actual: act, expected: exp, state: 'pre' };
      if (m < curr) return { m, value: act, actual: act, expected: exp, state: 'past' };
      // μόλις περαστεί πραγματικό έσοδο, μετράει αυτό· αλλιώς το αναμενόμενο
      return { m, value: act > 0 ? act : exp, actual: act, expected: exp, state: m === curr ? 'current' : 'future' };
    }),
  }));
  const groupTotals = [...new Set(rows.map((r) => r.env.group))].map((name) => ({
    name, cells: months.map((m, i) => rows.filter((r) => r.env.group === name).reduce((a, r) => a + r.cells[i].spent, 0)),
  }));
  let prevFree = null;
  const totals = months.map((m, i) => {
    const inM = tx.filter((t) => ym(t.date) === m);
    const actualIncome = sum(inM.filter((t) => t.kind === 'income'));
    const unknownSrc = sum(inM.filter((t) => t.kind === 'income' && !state.sources.some((s) => s.id === t.source)));
    const income = incomeRows.reduce((a, r) => a + r.cells[i].value, 0) + unknownSrc;
    const allocated = rows.reduce((x, r) => x + r.cells[i].alloc, 0);
    const spent = rows.reduce((x, r) => x + r.cells[i].spent, 0) + sum(inM.filter((t) => t.kind === 'expense' && t.env === FREE));
    const envelopes = rows.reduce((x, r) => x + r.cells[i].end, 0);
    let free;
    if (m < curr) free = freeBalance(state, m);
    else {
      if (prevFree === null) prevFree = freeBalance(state, monthAdd(m, -1));
      const freeMoves = inM.filter((t) => t.kind === 'move').reduce((x, t) => x + (t.to === FREE ? t.amount : 0) - (t.from === FREE ? t.amount : 0), 0);
      const freeSpent = sum(inM.filter((t) => t.kind === 'expense' && t.env === FREE));
      free = prevFree + income - allocated + freeMoves - freeSpent;
    }
    prevFree = free;
    if (m < state.settings.startMonth) return { m, income: actualIncome, allocated: 0, spent: 0, saved: 0, envelopes: 0, free: 0, state: 'pre' };
    return { m, income, allocated, spent, saved: income - spent, envelopes, free, state: m < curr ? 'past' : m === curr ? 'current' : 'future' };
  });
  return { year, months, rows, totals, incomeRows, groupTotals };
}

/** Προγραμματισμένες πληρωμές που πέρασε ο μήνας τους και δεν επιβεβαιώθηκαν. */
export function overduePlanned(state, curr) {
  return plannedTx(state).filter((t) => ym(t.date) <= curr).sort((a, b) => a.date.localeCompare(b.date));
}
