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
  // "1.234,56" · "1234,56" · "1234.56" · "1.600" (= χίλια εξακόσια, όπως γράφουμε στα ελληνικά)
  let norm = s;
  if (s.includes(',')) norm = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) norm = s.replace(/\./g, '');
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
/** Αλλαγή αναμενόμενου εσόδου ΜΟΝΟ για έναν μήνα. */
export function setSourceOnly(state, src, month, amount) {
  if (!src.plan || !src.plan.length) src.plan = [{ from: state.settings.startMonth, amount: src.expected || 0 }];
  setPlanOnly(src, month, amount);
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

/** Αλλαγή ποσού ΜΟΝΟ για έναν μήνα: ο επόμενος μήνας επιστρέφει σε ό,τι ίσχυε. */
export function setPlanOnly(env, month, amount) {
  const next = monthAdd(month, 1);
  const nextEntry = env.plan.find((p) => p.from === next) || { from: next, amount: allocFor({ plan: env.plan }, next) };
  const before = env.plan.filter((p) => p.from < month);
  const later = env.plan.filter((p) => p.from > next);
  const plan = [...before, { from: month, amount }, nextEntry, ...later];
  env.plan = plan.filter((p, i) => i === 0 || p.amount !== plan[i - 1].amount);
  return env;
}

/** Μετατροπή παλιών δεδομένων στη νέα μορφή (μπάρα κλεισίματος, αναμενόμενες πληρωμές). */
export function migrate(state) {
  state.settings.closed = state.settings.closed || {};
  for (const e of state.envelopes) {
    e.expect = e.expect || {};
    // μία πληρωμή «κάθε Χ μήνες» → λίστα μηνών, για να μπορείς να προσθέσεις κι άλλους
    if (!Array.isArray(e.bills)) e.bills = billsOf(e);
    delete e.bill;
  }
  // οι παλιές «προγραμματισμένες πληρωμές» γίνονται αναμενόμενες πληρωμές του μήνα τους
  for (const t of state.tx.filter((x) => x.planned && x.kind === 'expense')) {
    const env = state.envelopes.find((e) => e.id === t.env);
    if (!env) continue;
    const m = ym(t.date);
    env.expect[m] = (env.expect[m] || 0) + t.amount;
  }
  state.tx = state.tx.filter((t) => !t.planned);
  state.version = 2;
  return state;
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

export function monthSummary(state, month, curr = ym(todayISO())) {
  const bNow = balancesAt(state, month, curr), bPrev = balancesAt(state, monthAdd(month, -1), curr);
  const closed = isClosed(state, month);
  const inMonth = real(state).filter((t) => ym(t.date) === month);
  const income = sum(inMonth.filter((t) => t.kind === 'income'));
  const spent = sum(inMonth.filter((t) => t.kind === 'expense'));
  const expectedIncome = expectedIncomeFor(state, month);
  const prev = monthAdd(month, -1);

  const envs = state.envelopes
    .filter((e) => !e.archivedFrom || e.archivedFrom > month || (bNow.env[e.id] || 0) !== 0)
    .map((env) => {
      const alloc = allocFor(env, month);
      const envSpent = sum(inMonth.filter((t) => t.kind === 'expense' && t.env === env.id));
      const expected = expectedFor(env, month, alloc);
      const start = bPrev.env[env.id] ?? envelopeBalance(state, env.id, prev);
      const end = bNow.env[env.id] ?? envelopeBalance(state, env.id, month);
      const cost = forecastType(env) === 'save' ? alloc : envSpent;
      return { env, alloc, spent: envSpent, cost, expected, start, end, available: start + alloc };
    });

  const allocated = envs.reduce((a, e) => a + e.alloc, 0);
  const groups = [];
  for (const e of envs) {
    let g = groups.find((x) => x.name === e.env.group);
    if (!g) groups.push((g = { name: e.env.group, alloc: 0, spent: 0, cost: 0, end: 0, items: [] }));
    g.alloc += e.alloc; g.spent += e.spent; g.cost += e.cost; g.end += e.end; g.items.push(e);
  }
  const freeSpent = sum(inMonth.filter((t) => t.kind === 'expense' && t.env === FREE));
  // Έξοδα μήνα με τον κανόνα του Έτους (κουμπαράς = ό,τι μπαίνει)· spent = όσα πλήρωσες σε μετρητά
  const cost = envs.reduce((a, e) => a + e.cost, 0) + freeSpent;
  return {
    month, income, expectedIncome, spent, cost, allocated, freeSpent,
    saved: income - cost,
    savingsRate: income > 0 ? (income - cost) / income : null,
    envelopesTotal: envs.reduce((a, e) => a + e.end, 0),
    free: bNow.free,
    closed,
    gridIncome: bNow.income ?? income,
    gridSpent: bNow.spent ?? spent,
    negatives: envs.filter((e) => e.end < 0),
    groups, envs,
  };
}

const sum = (arr) => arr.reduce((a, t) => a + t.amount, 0);

/**
 * Κουμπαράς (ασφάλεια, τέλη): φτάνουν όσα μαζεύω μέχρι την επόμενη πληρωμή;
 * Υπολογίζεται από τον ίδιο πίνακα με το «Έτος», άρα δείχνει πάντα τα ίδια νούμερα.
 */
export function billStatus(state, env, month, curr = ym(todayISO())) {
  if (forecastType(env) !== 'save') return null;
  for (let i = 0; i < 24; i++) {
    const m = monthAdd(month, i);
    if (m < state.settings.startMonth || isClosed(state, m)) continue;
    const amount = expectedFor(env, m);
    if (!(amount > 0)) continue;
    const g = gridCached(state, m.slice(0, 4), curr);
    const row = g.rows.find((r) => r.env.id === env.id);
    if (!row) return null;
    const c = row.cells[Number(m.slice(5, 7)) - 1];
    if (c.actual >= amount) continue; // πληρώθηκε ήδη
    const projected = c.end + c.spent; // διαθέσιμα τη στιγμή της πληρωμής (πριν πληρωθεί)
    const shortfall = Math.max(0, amount - projected);
    const monthsLeft = monthsBetween(monthAdd(month, 1), m).length;
    const k = monthsLeft + 1;
    const suggested = shortfall > 0 ? allocFor(env, month) + Math.ceil(shortfall / k / 100) * 100 : null;
    return { due: m, amount, monthsLeft, projected, shortfall, ok: shortfall <= 0, suggested };
  }
  return null;
}

/* ---------- Πραγματικά μήνα (μαζική καταχώριση) ---------- */
// Κάθε κατηγορία έχει το πολύ μία κίνηση «Σύνολο μήνα» (bulk:true) ανά μήνα.
// Όσα πέρασες μία-μία μένουν· το «Σύνολο μήνα» συμπληρώνει τη διαφορά ώς το σύνολο που γράφεις.
export function monthTotals(state, m) {
  const env = {}, src = {};
  for (const t of real(state)) {
    if (ym(t.date) !== m) continue;
    const bag = t.kind === 'expense' ? env : t.kind === 'income' ? src : null;
    if (!bag) continue;
    const key = t.kind === 'expense' ? t.env : t.source;
    const o = (bag[key] = bag[key] || { total: 0, bulk: 0, detail: 0 });
    o.total += t.amount;
    if (t.bulk) o.bulk += t.amount; else o.detail += t.amount;
  }
  return { env, src };
}

/** Τελευταία μέρα του μήνα (ή σήμερα, αν είναι ο τρέχων μήνας). */
export function monthEndDate(m, today = todayISO()) {
  if (ym(today) === m) return today;
  const [y, mo] = m.split('-').map(Number);
  return `${m}-${String(new Date(y, mo, 0).getDate()).padStart(2, '0')}`;
}

/**
 * values: {env: {envId: cents}, src: {srcId: cents}} — τα σύνολα του μήνα όπως τα γράφει ο χρήστης.
 * Πρώτα ελέγχει όλα τα ποσά· αν κάποιο είναι μικρότερο από όσα έχουν ήδη περαστεί μία-μία, δεν αλλάζει τίποτα.
 */
export function applyMonthActuals(state, m, values, date = monthEndDate(m)) {
  const tots = monthTotals(state, m);
  const jobs = [], errors = [];
  for (const [bagName, kind] of [['env', 'expense'], ['src', 'income']]) {
    for (const [id, value] of Object.entries(values[bagName] || {})) {
      if (value == null) continue;
      if (Number.isNaN(value) || value < 0) { errors.push({ bag: bagName, id, reason: 'invalid' }); continue; }
      const cur = tots[bagName][id] || { total: 0, bulk: 0, detail: 0 };
      if (value === cur.total) continue;
      const bulk = value - cur.detail;
      if (bulk < 0) { errors.push({ bag: bagName, id, reason: 'below-detail', detail: cur.detail }); continue; }
      jobs.push({ kind, id, bulk });
    }
  }
  if (errors.length) return { changed: 0, errors };
  for (const j of jobs) {
    const mine = (t) => t.bulk && t.kind === j.kind && ym(t.date) === m && (j.kind === 'expense' ? t.env === j.id : t.source === j.id);
    state.tx = state.tx.filter((t) => !mine(t));
    if (j.bulk > 0) {
      state.tx.push({ id: uid(), created: Date.now(), kind: j.kind, amount: j.bulk, date, bulk: true, note: 'Σύνολο μήνα',
        ...(j.kind === 'expense' ? { env: j.id } : { source: j.id }) });
    }
  }
  return { changed: jobs.length, errors };
}

/**
 * Πραγματικά έσοδα πολλών μηνών μαζί: values = {'2026-01': {srcId: cents}, ...}.
 * Ίδιος κανόνας με τα «Πραγματικά μήνα», αλλά για όλη τη χρονιά: πρώτα ελέγχονται όλα τα ποσά
 * και, αν κάποιο δεν στέκει, δεν αλλάζει τίποτα σε κανέναν μήνα.
 */
export function applyIncomeActuals(state, values, today = todayISO()) {
  const errors = [];
  for (const [m, src] of Object.entries(values)) {
    const tots = monthTotals(state, m).src;
    for (const [id, v] of Object.entries(src)) {
      if (v == null) continue;
      const detail = (tots[id] && tots[id].detail) || 0;
      if (Number.isNaN(v) || v < 0) errors.push({ m, id, reason: 'invalid' });
      else if (v < detail) errors.push({ m, id, reason: 'below-detail', detail });
    }
  }
  if (errors.length) return { changed: 0, months: 0, errors };
  let changed = 0, months = 0;
  for (const [m, src] of Object.entries(values)) {
    const r = applyMonthActuals(state, m, { src }, monthEndDate(m, today));
    changed += r.changed;
    if (r.changed) months++;
  }
  return { changed, months, errors };
}

/** Κλειστοί μήνες όπου μια πηγή υπολογίζει έσοδο αλλά δεν έχει περαστεί τίποτα: εκεί το έσοδο μετράει 0. */
export function missingIncome(state, year) {
  const got = new Set(real(state).filter((t) => t.kind === 'income').map((t) => `${t.source}|${ym(t.date)}`));
  const n = closedCount(state, year), out = [];
  for (const src of state.sources) {
    const months = [];
    for (let i = 1; i <= n; i++) {
      const m = `${year}-${String(i).padStart(2, '0')}`;
      if (m >= state.settings.startMonth && sourceExpected(src, m) > 0 && !got.has(`${src.id}|${m}`)) months.push(m);
    }
    if (months.length) out.push({ src, months });
  }
  return out;
}

/** Μηνιαία ιστορία για γράφημα. */
export function history(state, upto, n = 6) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const m = monthAdd(upto, -i);
    const t = real(state).filter((x) => ym(x.date) === m);
    out.push({ month: m, income: sum(t.filter((x) => x.kind === 'income')), spent: monthCost(state, m) });
  }
  return out;
}

/** Έξοδα μήνα με τον κανόνα του Έτους: «Κάθε μήνα» → ό,τι πλήρωσες· κουμπαράς → ό,τι μπαίνει (όχι οι πληρωμές του). */
export function monthCost(state, m) {
  const save = new Set(state.envelopes.filter((e) => forecastType(e) === 'save').map((e) => e.id));
  let cost = sum(real(state).filter((x) => x.kind === 'expense' && ym(x.date) === m && !save.has(x.env)));
  if (m >= state.settings.startMonth) {
    for (const e of state.envelopes) if (save.has(e.id) && !(e.archivedFrom && e.archivedFrom <= m)) cost += allocFor(e, m);
  }
  return cost;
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
  const m = String(text).match(/(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/);
  if (m) res.amount = toCents(m[1]);
  const rest = String(text).replace(m ? m[0] : '', ' ').replace(/€|ευρω|ευρώ/gi, ' ');
  const words = norm(rest).split(/[^a-zα-ω0-9]+/).filter((w) => w.length >= 2);

  const accHit = state.accounts.find((a) => words.some((w) => norm(a).startsWith(w) && w.length >= 3));
  if (accHit) res.account = accHit;
  const used = new Set(accHit ? words.filter((w) => norm(accHit).startsWith(w)) : []);

  const match = (cands) => {
    let best = { score: 0, id: null };
    for (const c of cands) {
      const keys = [c.name, ...(c.keywords || '').split(',')].map(norm).filter(Boolean);
      for (const w of words) {
        if (used.has(w) || w.length < 3) continue;
        for (const k of keys) {
          for (const kw of k.split(/[^a-zα-ω0-9]+/)) {
            if (kw.length < 3) continue;
            let sc = 0;
            if (kw === w) sc = 3;
            else if (kw.startsWith(w) || w.startsWith(kw)) sc = 2;
            else if (kw.includes(w) && w.length >= 4) sc = 1;
            if (sc > best.score) best = { score: sc, id: c.id };
          }
        }
      }
    }
    return best;
  };
  const e = match(state.envelopes.filter((x) => !x.archivedFrom));
  const src = match(state.sources);
  const incomeWord = words.some((w) => ['εσοδο', 'εσοδα', 'μισθοσ'].includes(w));
  if (incomeWord || src.score > e.score) {
    res.kind = 'income';
    res.source = src.id || (state.sources[0] && state.sources[0].id) || null;
  } else res.env = e.id;
  res.note = words.filter((w) => !used.has(w)).join(' ');
  return res;
}

/* ---------- Εξαγωγή ---------- */
export function toCSV(state) {
  const envName = (id) => (id === FREE ? 'Αδιάθετα' : state.envelopes.find((e) => e.id === id)?.name || '');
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
// Δύο είδη κατηγορίας:
//  'avg'  = «Κάθε μήνα» (super market, βενζίνη): χαλάω όσα βάζω → αναμενόμενο έξοδο = ποσό/μήνα
//  'save' = «Κουμπαράς» (ασφάλεια, σέρβις): μαζεύω κάθε μήνα και πληρώνω σε συγκεκριμένους μήνες
export const forecastType = (env) => env.forecast || (billsOf(env).length ? 'save' : 'avg');

/**
 * Πληρωμές κουμπαρά: όποιοι μήνες του χρόνου, ο καθένας με το δικό του ποσό, π.χ.
 * [{month: 3, amount: 27000}, {month: 9, amount: 30000}]. Επαναλαμβάνονται κάθε χρόνο.
 * Δέχεται και την παλιά μορφή {amount, month, every} (μία πληρωμή κάθε 12/6/3/1 μήνες).
 */
export function billsOf(env) {
  if (Array.isArray(env.bills)) return env.bills;
  const b = env.bill;
  if (!b || !(b.amount > 0) || !b.month) return [];
  const every = [1, 3, 6, 12].includes(b.every) ? b.every : 12;
  return Array.from({ length: 12 / every }, (_, k) => ({ month: ((b.month - 1 + k * every) % 12) + 1, amount: b.amount }))
    .sort((x, y) => x.month - y.month);
}

/** Τι πληρώνει ο κουμπαράς τον μήνα `month` ('YYYY-MM'): 0 αν δεν έχει πληρωμή. */
export function billDue(env, month) {
  const mm = Number(month.slice(5, 7));
  return billsOf(env).reduce((a, b) => a + (b.month === mm ? b.amount : 0), 0);
}

/** Κλειστός μήνας: η μπάρα 1–12 κάθε χρονιάς. Οι κλειστοί μήνες μετράνε μόνο τα πραγματικά. */
export const isClosed = (state, m) => ((state.settings.closed || {})[m.slice(0, 4)] || 0) >= Number(m.slice(5, 7));
export const closedCount = (state, year) => (state.settings.closed || {})[year] || 0;

/** Αναμενόμενο έξοδο (η «αρχικοποίηση») μιας κατηγορίας για έναν μήνα. */
export function expectedFor(env, m, alloc = allocFor(env, m)) {
  const ex = env.expect && env.expect[m];
  if (ex != null) return ex;
  if (forecastType(env) === 'avg') return alloc;
  return billDue(env, m);
}

/** Μέσος όρος πραγματικών εξόδων στους 3 τελευταίους κλειστούς μήνες (για πληροφορία). */
export function avgSpend(state, env, curr) {
  const tx = real(state);
  const months = [];
  for (let i = 0; i <= 24 && months.length < 3; i++) {
    const m = monthAdd(curr, -i);
    if (m < state.settings.startMonth) break;
    if (isClosed(state, m)) months.push(m);
  }
  if (!months.length) return null;
  const total = months.reduce((a, m) => a + sum(tx.filter((t) => t.kind === 'expense' && t.env === env.id && ym(t.date) === m)), 0);
  return Math.round(total / months.length);
}

/**
 * Πίνακας 12 μηνών, υπολογισμένος σαν αλυσίδα από τον μήνα έναρξης.
 *  - Κλειστός μήνας: μόνο τα πραγματικά (ό,τι δεν πέρασες = 0).
 *  - Ανοιχτός μήνας: το μεγαλύτερο από αναμενόμενο και πραγματικό.
 *  - Υπόλοιπο = αθροιστικά (ποσό/μήνα − έξοδο).
 * overrides: {envId | 'src:'+srcId: cents | {amount, from}}: δοκιμαστικά ποσά για το «τι θα γίνει αν».
 */
export function yearGrid(state, year, curr, overrides = {}) {
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const start = state.settings.startMonth;
  const chain = start <= months[11] ? monthsBetween(start, months[11]) : [];
  const tx = real(state);
  const byMonth = new Map();
  for (const t of tx) { const m = ym(t.date); if (!byMonth.has(m)) byMonth.set(m, []); byMonth.get(m).push(t); }
  const ov = (key, m, fallback) => {
    const o = overrides[key];
    if (o == null) return fallback;
    const amount = typeof o === 'number' ? o : o.amount;
    const from = typeof o === 'number' ? curr : o.from || curr;
    return m >= from ? amount : fallback;
  };
  const stateOf = (m) => (m < start ? 'pre' : isClosed(state, m) ? 'past' : m === curr ? 'current' : m < curr ? 'est' : 'future');

  const envs = state.envelopes
    .filter((e) => !e.archivedFrom || e.archivedFrom > months[0] || envelopeBalance(state, e.id, months[0]) !== 0)
    .sort((a, b) => a.order - b.order);

  const rows = envs.map((env) => {
    const type = forecastType(env);
    let prev = envelopeBalance(state, env.id, monthAdd(start, -1));
    const all = new Map();
    for (const m of chain) {
      const list = byMonth.get(m) || [];
      const actual = sum(list.filter((t) => t.kind === 'expense' && t.env === env.id));
      const moves = list.filter((t) => t.kind === 'move').reduce((x, t) => x + (t.to === env.id ? t.amount : 0) - (t.from === env.id ? t.amount : 0), 0);
      const a = ov(env.id, m, allocFor(env, m));
      const st = stateOf(m);
      const expected = expectedFor(env, m, a);
      const spent = st === 'past' ? actual : Math.max(actual, expected);
      const end = prev + a + moves - spent;
      const payment = type === 'save' ? spent : 0;
      // Έξοδο του μήνα στο Έτος: «Κάθε μήνα» → ό,τι πληρώνεις (κανόνας ανοιχτού/κλειστού μήνα)·
      // κουμπαράς → ό,τι μπαίνει κάθε μήνα· οι πληρωμές του βγαίνουν από τα μαζεμένα (φαίνονται στο «Στον φάκελο»).
      const cost = type === 'save' ? a : spent;
      all.set(m, { m, alloc: a, expected, actual, spent, cost, moves, end, state: st, payment });
      prev = end;
    }
    const cells = months.map((m) => all.get(m) || { m, alloc: 0, expected: 0, actual: 0, spent: 0, cost: 0, moves: 0, end: 0, state: 'pre', payment: 0 });
    return { env, type, cells };
  });

  const srcValue = (src, m) => {
    const act = sum((byMonth.get(m) || []).filter((t) => t.kind === 'income' && t.source === src.id));
    const exp = ov('src:' + src.id, m, sourceExpected(src, m));
    const st = stateOf(m);
    return { m, value: st === 'past' ? act : act > 0 ? act : exp, actual: act, expected: exp, state: st };
  };
  const incomeRows = state.sources.map((src) => ({ src, cells: months.map((m) => (m < start ? { m, value: 0, actual: 0, expected: 0, state: 'pre' } : srcValue(src, m))) }));
  const groupTotals = [...new Set(rows.map((r) => r.env.group))].map((name) => ({
    name, cells: months.map((m, i) => rows.filter((r) => r.env.group === name).reduce((a, r) => a + r.cells[i].cost, 0)),
  }));

  // «Για μοίρασμα»: αλυσίδα από την έναρξη
  let prevFree = freeBalance(state, monthAdd(start, -1));
  const freeAt = new Map(), incomeAt = new Map();
  for (const m of chain) {
    const list = byMonth.get(m) || [];
    const unknown = sum(list.filter((t) => t.kind === 'income' && !state.sources.some((x) => x.id === t.source)));
    const income = state.sources.reduce((a, src) => a + srcValue(src, m).value, 0) + unknown;
    const allocated = envs.reduce((a, env) => a + ov(env.id, m, allocFor(env, m)), 0);
    const freeMoves = list.filter((t) => t.kind === 'move').reduce((x, t) => x + (t.to === FREE ? t.amount : 0) - (t.from === FREE ? t.amount : 0), 0);
    const freeSpent = sum(list.filter((t) => t.kind === 'expense' && t.env === FREE));
    prevFree = prevFree + income - allocated + freeMoves - freeSpent;
    freeAt.set(m, prevFree); incomeAt.set(m, income);
  }

  const totals = months.map((m, i) => {
    const st = stateOf(m);
    if (st === 'pre') return { m, income: 0, allocated: 0, spent: 0, saved: 0, envelopes: 0, free: 0, state: 'pre' };
    const income = incomeAt.get(m);
    const allocated = rows.reduce((x, r) => x + r.cells[i].alloc, 0);
    const spent = rows.reduce((x, r) => x + r.cells[i].cost, 0) + sum((byMonth.get(m) || []).filter((t) => t.kind === 'expense' && t.env === FREE));
    const envelopes = rows.reduce((x, r) => x + r.cells[i].end, 0);
    return { m, income, allocated, spent, saved: income - spent, envelopes, free: freeAt.get(m), state: st };
  });
  return { year, months, rows, totals, incomeRows, groupTotals };
}

/* Μνήμη πινάκων ανά κατάσταση: αν αλλάξει οτιδήποτε στα δεδομένα, αδειάζει μόνη της (οι αποδείξεις δεν μετράνε). */
const memo = new WeakMap();
export function gridCached(state, year, curr = ym(todayISO())) {
  const fp = JSON.stringify([state.settings.startMonth, state.settings.openingFree, state.settings.closed, state.envelopes, state.sources,
    state.tx.map((t) => [t.id, t.kind, t.amount, t.date, t.env, t.source, t.from, t.to])]);
  let cache = memo.get(state);
  if (!cache || cache.fp !== fp) { cache = new Map(); cache.fp = fp; memo.set(state, cache); }
  const key = year + '|' + curr;
  let g = cache.get(key);
  if (!g) cache.set(key, (g = yearGrid(state, year, curr)));
  return g;
}

/** Υπόλοιπα στο τέλος του μήνα m, ίδια με του «Έτους». */
export function balancesAt(state, m, curr = ym(todayISO())) {
  if (m < state.settings.startMonth) {
    const env = {};
    for (const e of state.envelopes) env[e.id] = envelopeBalance(state, e.id, m);
    return { env, free: freeBalance(state, m) };
  }
  const g = gridCached(state, m.slice(0, 4), curr);
  const i = Number(m.slice(5, 7)) - 1;
  const env = {};
  for (const r of g.rows) env[r.env.id] = r.cells[i].end;
  for (const e of state.envelopes) if (!(e.id in env)) env[e.id] = envelopeBalance(state, e.id, m);
  return { env, free: g.totals[i].free, state: g.totals[i].state, income: g.totals[i].income, spent: g.totals[i].spent };
}
