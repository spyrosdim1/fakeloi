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
  for (const tx of state.tx) if (ym(tx.date) <= upto) bal += txEffect(tx, envId);
  return bal;
}

/** Ελεύθερα χρήματα: αρχικό + έσοδα − ό,τι μοιράστηκε σε φακέλους ± μεταφορές. */
export function freeBalance(state, upto) {
  let bal = state.settings.openingFree || 0;
  for (const m of monthsBetween(state.settings.startMonth, upto))
    for (const env of state.envelopes) bal -= allocFor(env, m);
  for (const tx of state.tx) {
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
  const inMonth = state.tx.filter((t) => ym(t.date) === month);
  const income = sum(inMonth.filter((t) => t.kind === 'income'));
  const spent = sum(inMonth.filter((t) => t.kind === 'expense'));
  const expectedIncome = state.sources.reduce((a, s) => a + (s.expected || 0), 0);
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
  const paidThisMonth = due === month && state.tx.some((t) => t.kind === 'expense' && t.env === env.id && ym(t.date) === month);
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
    .filter((e) => !state.tx.some((t) => t.kind === 'expense' && t.env === e.id && ym(t.date) === month))
    .map((e) => ({ kind: 'expense', env: e.id, amount: allocFor(e, month), date, account: e.account || state.accounts[0], note: 'Πάγιο' }));
}

/** Μηνιαία ιστορία για γράφημα. */
export function history(state, upto, n = 6) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const m = monthAdd(upto, -i);
    const t = state.tx.filter((x) => ym(x.date) === m);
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
  for (const t of [...state.tx].sort((a, b) => a.date.localeCompare(b.date))) {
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
