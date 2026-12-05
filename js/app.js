import * as M from './model.js';
import { seedState } from './seed.js';
import * as store from './store.js';
import { yearWorkbook } from './xlsx.js';

const { money, FREE } = M;
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let state;
const ui = { openInc: true, openExp: false, tab: 'year', month: M.ym(M.todayISO()), sheet: null, txFilter: null, undo: null, mode: 'end', page: null, whatIf: {}, returnTo: null };
const CURR = () => M.ym(M.todayISO());
const euro = (c) => Math.round((c || 0) / 100).toLocaleString('el-GR');

/* ---------- Εκκίνηση ---------- */
async function init() {
  state = await store.load();
  if (!M.validateState(state)) {
    state = seedState(`${ui.month.slice(0, 4)}-01`);
    await store.save(state);
  }
  store.persist();
  render();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
}

async function commit(msg) {
  await store.save(state);
  render();
  if (msg) toast(msg);
}

const envById = (id) => state.envelopes.find((e) => e.id === id);
const srcById = (id) => state.sources.find((s) => s.id === id);
const envName = (id) => (id === FREE ? 'Ελεύθερα' : envById(id)?.name || '—');
const activeEnvs = () => state.envelopes.filter((e) => !e.archivedFrom || e.archivedFrom > ui.month).sort((a, b) => a.order - b.order);
const groupsOf = (envs) => [...new Set(envs.map((e) => e.group))];

/* ---------- Κεντρική απόδοση ---------- */
function render() {
  const yearish = ui.tab === 'year' && !ui.page;
  $('#month-label').textContent = ui.page ? M.monthLabel(ui.month).slice(-4) : yearish ? `Έτος ${ui.month.slice(0, 4)}` : M.monthLabel(ui.month, true);
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === ui.tab));
  const view = ui.page ? viewEnvPage : { year: viewYear, home: viewHome, tx: viewTx, env: viewEnv, more: viewMore }[ui.tab];
  $('#main').innerHTML = view();
  $('#fab').hidden = ui.tab === 'more';
  // Στο έτος: ο πίνακας ανοίγει «κυλισμένος» στον τρέχοντα μήνα
  const gw = $('.gw'), now = $('.gw th.now');
  if (gw && now) gw.scrollLeft = Math.max(0, now.offsetLeft - $('.gw th.stick').offsetWidth - 60);
}

/* ---------- Έτος (αρχική) ---------- */
function plannedBanner() {
  const od = M.overduePlanned(state, CURR());
  if (!od.length) return '';
  return `<section class="card banner warn"><h2>📅 Προγραμματισμένες πληρωμές</h2>
    ${od.map((t) => `<div class="pl-row"><span>${esc(envName(t.env))} · ${money(t.amount)} <small>${M.monthLabel(M.ym(t.date))}${t.note ? ' · ' + esc(t.note) : ''}</small></span>
      <span><button class="btn sm primary" data-action="confirm-planned" data-id="${t.id}">Πληρώθηκε</button> <button class="btn sm" data-action="edit-tx" data-id="${t.id}" aria-label="Επεξεργασία">✎</button></span></div>`).join('')}
  </section>`;
}

function viewYear() {
  const year = ui.month.slice(0, 4), curr = CURR();
  const g = M.yearGrid(state, year, curr);
  const v = (c) => (ui.mode === 'end' ? c.end : c.spent);
  const cls = (c) => [c.state, ui.mode === 'end' && c.end < 0 ? 'neg' : '', c.planned.length || c.bill ? 'pay' : ''].join(' ');
  const groups = groupsOf(g.rows.map((r) => r.env));
  const head = `<tr><th class="stick"></th>${g.months.map((m) => `<th class="${m === curr ? 'now' : ''}"><button data-action="open-month" data-m="${m}">${M.monthShort(m)}</button></th>`).join('')}</tr>`;
  const body = groups.map((gr) => `<tr class="gh"><td class="stick">${esc(gr)}</td><td colspan="12"></td></tr>` +
    g.rows.filter((r) => r.env.group === gr).map((r) => `<tr><td class="stick"><button data-action="open-env" data-id="${r.env.id}">${esc(r.env.name)}</button></td>${r.cells.map((c) => (c.state === 'pre' ? '<td class="pre">·</td>' : `<td class="${cls(c)}"><button data-action="open-cell" data-id="${r.env.id}" data-m="${c.m}">${euro(v(c))}</button></td>`)).join('')}</tr>`).join('')).join('');
  const totToggle = (label, key, action, open, cls) => `<tr class="tot strong ${cls}"><td class="stick"><button data-action="${action}">${open ? '▾' : '▸'} ${label}</button></td>${g.totals.map((t) => (t.state === 'pre' ? '<td class="pre">·</td>' : `<td class="${t.state}">${euro(t[key])}${key === 'spent' && t.income > 0 ? `<small class="pc">${Math.round((t.spent / t.income) * 100)}%</small>` : ''}</td>`)).join('')}</tr>`;
  const tot = (label, key, strong) => `<tr class="tot${strong ? ' strong' : ''}"><td class="stick">${label}</td>${g.totals.map((t) => (t.state === 'pre' ? '<td class="pre">·</td>' : `<td class="${t.state} ${t[key] < 0 && key !== 'spent' ? 'neg' : ''}">${euro(t[key])}</td>`)).join('')}</tr>`;
  return `
  ${plannedBanner()}
  <section class="card">
    <header class="grp"><h2>Σύνολο φακέλων</h2><span class="muted small">━ πραγματικά ┅ εκτίμηση</span></header>
    ${yearChart(g, curr)}
  </section>
  <div class="seg mode">
    <label><input type="radio" name="mode" value="end" data-action="mode" ${ui.mode === 'end' ? 'checked' : ''}><span>Υπόλοιπο</span></label>
    <label><input type="radio" name="mode" value="spent" data-action="mode" ${ui.mode === 'spent' ? 'checked' : ''}><span>Έξοδα</span></label>
  </div>
  <section class="card grid-card">
    <div class="gw"><table class="g">${head}${body}
      <tr class="gh"><td class="stick">Σύνολα</td><td colspan="12"></td></tr>
      ${totToggle('Έσοδα', 'income', 'toggle-inc', ui.openInc, 'inc')}
      ${ui.openInc ? g.incomeRows.map((r) => `<tr class="sub inc"><td class="stick"><button data-action="open-src-page" data-id="${r.src.id}">${esc(r.src.name)}</button></td>${r.cells.map((c) => (c.state === 'pre' ? '<td class="pre">·</td>' : `<td class="${c.state}"><button data-action="open-src" data-id="${r.src.id}" data-m="${c.m}">${euro(c.value)}</button></td>`)).join('')}</tr>`).join('') : ''}
      ${totToggle('Έξοδα', 'spent', 'toggle-exp', ui.openExp, 'exp')}
      ${ui.openExp ? g.groupTotals.map((gt) => `<tr class="sub"><td class="stick">${esc(gt.name)}</td>${gt.cells.map((v, i) => (g.totals[i].state === 'pre' ? '<td class="pre">·</td>' : `<td class="${g.totals[i].state}">${euro(v)}</td>`)).join('')}</tr>`).join('') : ''}
      ${tot('Αποταμίευση', 'saved')}${tot('Σε φακέλους', 'envelopes', true)}${tot('Για μοίρασμα', 'free', true)}
    </table></div>
    <p class="muted small pad">Πάτα μήνα, φάκελο ή κελί. <i>Πλάγια</i> = εκτίμηση · <span class="kpay">κίτρινο</span> = πληρωμή · <span class="kneg">κόκκινο</span> = θα λείψουν.</p>
  </section>
  <div class="row-btns"><button class="btn grow" data-action="xlsx">📊 Εξαγωγή ${year} σε Excel</button></div>`;
}

function yearChart(g, curr) {
  const first = Math.max(0, g.totals.findIndex((t) => t.state !== 'pre'));
  if (g.totals.every((t) => t.state === 'pre')) return '<p class="muted small">Η εφαρμογή ξεκίνησε μετά από αυτή τη χρονιά.</p>';
  const T = g.totals.map((t) => t.envelopes);
  const W = 330, H = 120, mn = Math.min(0, ...T), mx = Math.max(1, ...T);
  const x = (i) => 14 + i * 27.5, y = (v) => 100 - ((v - mn) / (mx - mn || 1)) * 85;
  const pts = T.map((t, i) => `${x(i).toFixed(1)},${y(t).toFixed(1)}`);
  // διακεκομμένη = εκτίμηση· συνεχής ανάμεσα σε διαδοχικούς πραγματικούς μήνες
  const valid = pts.map((p, i) => (i >= first ? p : null));
  const dashedAll = valid.filter(Boolean);
  const solidSegs = [];
  for (let i = first + 1; i < 12; i++) if (g.totals[i].state === 'past' && g.totals[i - 1].state === 'past') solidSegs.push(`${pts[i - 1]} ${pts[i]}`);
  const dots = g.months.map((m, i) => (i >= first && g.rows.some((r) => r.cells[i].bill >= 5000 || r.cells[i].planned.some((t) => t.amount >= 5000)) ? `<circle cx="${x(i)}" cy="${y(T[i])}" r="4" class="c-pay"><title>Πληρωμή ${M.monthShort(m)}</title></circle>` : '')).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Σύνολο φακέλων ανά μήνα">
    <line x1="8" x2="${W - 4}" y1="${y(0)}" y2="${y(0)}" class="zero"/>
    ${dashedAll.length > 1 ? `<polyline points="${dashedAll.join(' ')}" class="ln dash"/>` : ''}
    ${solidSegs.map((sg) => `<polyline points="${sg}" class="ln"/>`).join('')}
    ${dots}
    ${g.months.map((m, i) => `<text x="${x(i)}" y="${H - 4}" text-anchor="middle">${M.monthShort(m).slice(0, 1)}</text>`).join('')}
  </svg>`;
}

function whatIfState(key, current, year) {
  const o = ui.whatIf[key];
  const defFrom = `${year}-01` < state.settings.startMonth ? state.settings.startMonth : `${year}-01`;
  return { amount: o ? o.amount : null, from: o && o.from ? o.from : defFrom, defFrom, current };
}

function whatIfCard(key, title, current, year) {
  const w = whatIfState(key, current, year);
  const val = w.amount ?? current;
  const max = Math.max(50000, current * 3, Math.round(val * 1.5));
  const opts = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).filter((m) => m >= state.settings.startMonth);
  const changed = w.amount != null && (w.amount !== current || w.from !== w.defFrom);
  const g0 = M.yearGrid(state, year, CURR()), g1 = M.yearGrid(state, year, CURR(), ui.whatIf);
  const f0 = g0.totals[11].free, f1 = g1.totals[11].free;
  return `<section class="card" data-wi="${esc(key)}">
    <h2>${title}</h2>
    <div class="wi"><input type="range" min="0" max="${Math.ceil(max / 500) * 5}" step="5" value="${Math.round(val / 100)}" data-action="whatif" aria-label="Δοκιμαστικό ποσό">
      <input class="wi-num" inputmode="decimal" value="${(val / 100).toFixed(0)}" data-action="whatif-num" aria-label="Ποσό σε ευρώ"><span>€</span></div>
    <label class="from">Από<select data-action="whatif-from">${opts.map((m) => `<option value="${m}" ${m === w.from ? 'selected' : ''}>${m === w.defFrom ? `${M.monthLabel(m, true)} (όλη η χρονιά)` : M.monthLabel(m, true)}</option>`).join('')}</select></label>
    <p class="wi-eff">Για μοίρασμα στο τέλος του ${year}: <b class="${f0 < 0 ? 'neg' : ''}">${money(f0, true)}</b>${changed ? ` → <b class="${f1 < 0 ? 'neg' : 'pos'}">${money(f1, true)}</b>` : ''}</p>
    <div class="row-btns">${changed ? `<button class="btn primary grow" data-action="whatif-keep">Κράτα ${money(val, true)}/μήνα από ${M.monthLabel(w.from)}</button><button class="btn" data-action="whatif-reset">Άκυρο</button>` : '<small class="muted">Σύρε ή γράψε ποσό για να δεις την εκτίμηση. Δεν αλλάζει τίποτα μέχρι να πατήσεις «Κράτα».</small>'}</div>
  </section>`;
}

function viewEnvPage() {
  if (ui.page.type === 'src') return viewSrcPage();
  const env = envById(ui.page.id);
  if (!env) { ui.page = null; return viewYear(); }
  const curr = CURR(), year = ui.month.slice(0, 4);
  const now = M.balancesAt(state, curr, curr).env[env.id] ?? 0;
  const alloc = M.allocFor(env, curr);
  const bill = env.bill ? M.billStatus(state, env, curr) : null;
  return `
  <button class="back" data-action="back">‹ Έτος</button>
  <section class="card">
    <h2>${esc(env.name)} <small>${esc(env.group)}</small></h2>
    <div class="hero-row"><div><span class="lbl">Υπόλοιπο τώρα</span><b class="${now < 0 ? 'neg' : ''}">${money(now)}</b></div>
      <div><span class="lbl">Ποσό/μήνα</span><b>${money(alloc, true)}</b></div></div>
    <p class="muted small">${M.forecastType(env) === 'save' ? 'Κουμπαράς: η εκτίμηση αφαιρεί μόνο προγραμματισμένες και περιοδικές πληρωμές.' : `Ξοδεύεται κάθε μήνα: εκτίμηση εξόδων ${money(M.avgSpend(state, env, curr), true)}/μήνα (μέσος όρος μηνών με δεδομένα).`}
    ${bill ? `<br>📅 ${money(env.bill.amount, true)} τον ${M.monthLabel(bill.due)}: ${bill.ok ? '✓ καλύπτεται' : `λείπουν ${money(bill.shortfall, true)}`}` : ''}</p>
  </section>
  ${whatIfCard(env.id, 'Τι θα γίνει αν βάζω…', M.allocFor(env, whatIfState(env.id, 0, year).from), year)}
  <section class="card list" id="wi-months">${envMonths(env, year, curr)}</section>
  <div class="row-btns"><button class="btn grow" data-action="edit-env" data-id="${env.id}">✎ Ρυθμίσεις φακέλου</button><button class="btn grow" data-action="filter-env" data-id="${env.id}">☰ Κινήσεις</button></div>`;
}

function viewSrcPage() {
  const src = srcById(ui.page.id);
  if (!src) { ui.page = null; return viewYear(); }
  const curr = CURR(), year = ui.month.slice(0, 4);
  const key = 'src:' + src.id;
  const g = M.yearGrid(state, year, curr);
  const row = g.incomeRows.find((r) => r.src.id === src.id);
  const yearTotal = row.cells.reduce((a, c) => a + c.value, 0);
  const actualTotal = row.cells.reduce((a, c) => a + c.actual, 0);
  return `
  <button class="back" data-action="back">‹ Έτος</button>
  <section class="card inc-card">
    <h2>${esc(src.name)} <small>πηγή εσόδων</small></h2>
    <div class="hero-row"><div><span class="lbl">Αναμενόμενο/μήνα</span><b>${money(M.sourceExpected(src, curr), true)}</b></div>
      <div><span class="lbl">Σύνολο ${year}</span><b>${money(yearTotal, true)}</b></div></div>
    <p class="muted small">Μπήκαν πραγματικά ${money(actualTotal, true)} μέσα στο ${year}. Στους μήνες χωρίς πραγματικό έσοδο μετράει το αναμενόμενο.</p>
  </section>
  ${whatIfCard(key, 'Τι θα γίνει αν παίρνω…', M.sourceExpected(src, whatIfState(key, 0, year).from), year)}
  <section class="card list" id="wi-months">${srcMonths(src, year, curr)}</section>
  <div class="row-btns"><button class="btn grow" data-action="edit-src" data-id="${src.id}">✎ Ρυθμίσεις πηγής</button></div>`;
}

function srcMonths(src, year, curr) {
  const row = M.yearGrid(state, year, curr, ui.whatIf).incomeRows.find((r) => r.src.id === src.id);
  if (!row) return '';
  return `<div class="em head"><span>Μήνας</span><span>Αναμεν.</span><span>Πραγμ.</span><span>Μετράει</span></div>` +
    row.cells.map((c) => (c.state === 'pre' ? '' : `<button class="em ${c.state}${c.m === curr ? ' now' : ''}" data-action="open-src" data-id="${src.id}" data-m="${c.m}">
      <span>${M.monthShort(c.m)}</span><span>${euro(c.expected)}</span><span>${c.actual ? euro(c.actual) : '–'}</span><b class="pos">${euro(c.value)}</b></button>`)).join('');
}

function envMonths(env, year, curr) {
  const row = M.yearGrid(state, year, curr, ui.whatIf).rows.find((r) => r.env.id === env.id);
  if (!row) return '';
  return `<div class="em head"><span>Μήνας</span><span>+Ποσό</span><span>Έξοδα</span><span>Υπόλοιπο</span></div>` +
    row.cells.map((c) => `<button class="em ${c.state}${c.m === curr ? ' now' : ''}" data-action="open-cell" data-id="${env.id}" data-m="${c.m}">
      <span>${M.monthShort(c.m)}${c.planned.length || c.bill ? ' 📅' : ''}</span><span>${euro(c.alloc)}</span><span>${euro(c.spent)}</span><b class="${c.end < 0 ? 'neg' : ''}">${euro(c.end)}</b></button>`).join('');
}

function cellSheet(envId, m) {
  const env = envById(envId), curr = CURR();
  const row = M.yearGrid(state, m.slice(0, 4), curr).rows.find((r) => r.env.id === envId);
  const ci = row.cells.findIndex((x) => x.m === m), c = row.cells[ci];
  const start = ci > 0 ? row.cells[ci - 1].end : M.balancesAt(state, M.monthAdd(m, -1), curr).env[envId] ?? 0;
  const moves = c.end - start - c.alloc + c.spent;
  const txs = state.tx.filter((t) => !t.planned && M.ym(t.date) === m && (t.env === envId || t.from === envId || t.to === envId)).sort((a, b) => a.date.localeCompare(b.date));
  const est = c.state !== 'past';
  const variable = est && row.type === 'avg' ? Math.max(0, row.baseline - (c.actualSpent || 0)) : 0;
  const line = (t) => {
    const move = t.kind === 'move';
    const amt = move ? (t.to === envId ? '+' : '−') + money(t.amount) : '−' + money(t.amount);
    return `<button class="tx" data-action="edit-tx" data-id="${t.id}"><span><b>${move ? `⇄ ${esc(envName(t.from))} → ${esc(envName(t.to))}` : esc(t.note || env.name)}</b><small>${new Date(t.date + 'T12:00').toLocaleDateString('el-GR', { day: 'numeric', month: 'short' })}${t.account ? ' · ' + esc(t.account) : ''}</small></span><b>${amt}</b></button>`;
  };
  openSheet(`
  <div class="form">
    <h2>${esc(env.name)} · ${M.monthLabel(m, true)}</h2>
    <div class="calc">
      <span>Από προηγ. μήνα</span><b>${money(start)}</b>
      <span>+ Μηνιαίο ποσό</span><b>${money(c.alloc)}</b>
      ${moves ? `<span>± Μεταφορές</span><b>${money(moves)}</b>` : ''}
      <span>− Έξοδα${est ? ' (εκτίμηση)' : ''}</span><b>${money(c.spent)}</b>
      <span>= Υπόλοιπο${est ? ' (εκτίμηση)' : ''}</span><b class="${c.end < 0 ? 'neg' : ''}">${money(c.end)}</b>
    </div>
    ${txs.length ? `<small class="muted">Πληρωμές</small><div class="card list inset">${txs.map(line).join('')}</div>` : ''}
    ${c.planned.length ? `<small class="muted">Προγραμματισμένες</small><div class="card list inset">${c.planned.map((t) => `<div class="tx"><span><b>📅 ${esc(t.note || env.name)}</b><small>${money(t.amount)}</small></span><span>${m <= curr ? `<button class="btn sm primary" data-action="confirm-planned" data-id="${t.id}">Πληρώθηκε</button> ` : ''}<button class="btn sm" data-action="edit-tx" data-id="${t.id}" aria-label="Επεξεργασία">✎</button></span></div>`).join('')}</div>` : ''}
    ${c.bill ? `<p class="muted small">📅 Περιοδική πληρωμή ${money(c.bill)} (υπολογίζεται αυτόματα. Όταν πληρώσεις, πέρασέ την ως πληρωμή.)</p>` : ''}
    ${variable ? `<p class="muted small">Εκτίμηση υπόλοιπων εξόδων μήνα: ${money(variable)} (μέσος όρος).</p>` : ''}
    <div class="row-btns">
      ${m <= curr ? `<button type="button" class="btn grow" data-action="cell-pay" data-id="${envId}" data-m="${m}">+ Πληρωμή</button>` : ''}
      ${m >= curr ? `<button type="button" class="btn grow" data-action="cell-plan" data-id="${envId}" data-m="${m}">+ Προγραμματισμένη</button>` : ''}
    </div>
  </div>
  <form data-form="cell-alloc" class="form alloc" data-id="${envId}" data-m="${m}">
    <label>Μηνιαίο ποσό από ${M.monthLabel(m)} και μετά (€)<input name="amount" inputmode="decimal" value="${(M.allocFor(env, m) / 100).toFixed(2).replace('.', ',')}"></label>
    <p class="err" hidden></p>
    <div class="row-btns"><button class="btn grow">Αλλαγή ποσού</button></div>
  </form>`);
  ui.sheet = { type: 'cell', envId, m };
}

/* ---------- Σύνοψη ---------- */
function viewHome() {
  const s = M.monthSummary(state, ui.month, CURR());
  const drafts = M.autopayDrafts(state, ui.month, M.todayISO());
  const bills = activeEnvs().map((e) => ({ e, b: M.billStatus(state, e, ui.month) })).filter((x) => x.b);
  const lateBills = bills.filter((x) => !x.b.ok);
  const firstTx = Math.min(...state.tx.map((t) => t.created || Date.now()));
  const needBackup = state.tx.length > 0 && Date.now() - (state.settings.lastBackup || firstTx) > (state.settings.lastBackup ? 30 : 7) * 864e5;
  const incomeShown = s.income || s.expectedIncome;

  const welcome = state.tx.length === 0 ? `<section class="card banner"><h2>Καλώς ήρθες 👋</h2>
    <p>1. Στους <b>Φακέλους</b> όρισε σε κάθε φάκελο ποσό/μήνα και «Αρχικό υπόλοιπο», δηλαδή όσα έχεις ήδη μαζέψει. Αν έχεις αρχείο ρυθμίσεων (.json), φόρτωσέ το από <b>Ρυθμίσεις → Επαναφορά</b>.<br>
    2. Με το <b>+</b> πέρασε τα έσοδα του μήνα.<br>
    3. Κάθε φορά που πληρώνεις, + και γράψε π.χ. «βενζίνη 40».</p></section>` : '';
  const plannedM = state.tx.filter((t) => t.planned && M.ym(t.date) === ui.month);
  const estNote = s.estimated && ui.month < CURR() ? `<div class="banner">ℹ️ Δεν έχουν περαστεί κινήσεις τον ${M.monthLabel(ui.month, true)}: τα υπόλοιπα είναι εκτίμηση. Με το + περνάς τα πραγματικά.</div>` : '';
  return `
  ${welcome}${estNote}
  ${plannedBanner()}
  ${ui.month > CURR() && plannedM.length ? `<section class="card banner"><h2>📅 Προγραμματισμένες του μήνα</h2>${plannedM.map((t) => `<div class="pl-row"><span>${esc(envName(t.env))} · ${money(t.amount)}</span><button class="btn sm" data-action="edit-tx" data-id="${t.id}">✎</button></div>`).join('')}</section>` : ''}
  ${needBackup ? `<button class="banner warn" data-action="backup">💾 Δεν έχεις κρατήσει αντίγραφο τον τελευταίο μήνα. Πάτα για backup.</button>` : ''}
  <section class="card hero">
    <div class="hero-row">
      <div><span class="lbl">Για μοίρασμα</span><b class="${s.free < 0 ? 'neg' : ''}">${money(s.free)}</b></div>
      <div><span class="lbl">Σε φακέλους</span><b>${money(s.envelopesTotal)}</b></div>
    </div>
    <div class="hero-row small">
      <div><span class="lbl">Έσοδα μήνα</span>${money(s.income)}${!s.income && s.expectedIncome ? `<em> (αναμένονται ${money(s.expectedIncome, true)})</em>` : ''}</div>
      <div><span class="lbl">Έξοδα μήνα</span>${money(s.spent)}</div>
    </div>
    ${incomeShown ? meter(s.allocated, incomeShown, `Μοιράστηκαν ${money(s.allocated, true)} από ${money(incomeShown, true)} σε φακέλους`) : ''}
    ${s.free < 0 && state.tx.length ? `<p class="muted">Το «για μοίρασμα» είναι αρνητικό: είτε λείπουν έσοδα που δεν πέρασες, είτε οι φάκελοι παίρνουν περισσότερα απ' όσα μπαίνουν.</p>` : ''}
    ${s.savingsRate !== null ? `<p class="muted">Αποταμίευση μήνα: <b class="${s.saved < 0 ? 'neg' : 'pos'}">${money(s.saved)}</b> (${Math.round(s.savingsRate * 100)}%)</p>` : ''}
  </section>

  ${drafts.length ? `<button class="banner" data-action="autopay">⚡ ${drafts.length} πάγια του μήνα δεν έχουν περαστεί (${money(drafts.reduce((a, d) => a + d.amount, 0))}). Πάτα για καταχώριση.</button>` : ''}
  ${s.negatives.length ? `<div class="banner bad">🔴 Αρνητικοί φάκελοι: ${s.negatives.map((x) => `${esc(x.env.name)} ${money(x.end, true)}`).join(', ')}. Μετέφερε χρήματα από άλλον φάκελο ή από τα ελεύθερα.</div>` : ''}
  ${lateBills.map(({ e, b }) => `<div class="banner warn">⏰ ${esc(e.name)}: ${money(e.bill.amount, true)} στις ${M.monthLabel(b.due)}. Θα λείπουν ${money(b.shortfall, true)}.${b.suggested ? ` Βάλε ${money(b.suggested, true)}/μήνα.` : ''}</div>`).join('')}

  ${s.groups.map((g) => `
    <section class="card">
      <header class="grp"><h2>${esc(g.name)}</h2><span class="${g.end < 0 ? 'neg' : ''}">${money(g.end, true)}</span></header>
      ${g.items.map((x) => envRow(x, s.income || s.expectedIncome)).join('')}
    </section>`).join('')}

  <section class="card">
    <header class="grp"><h2>Τελευταίοι 6 μήνες</h2></header>
    ${chart(M.history(state, ui.month, 6))}
  </section>`;
}

function envRow(x, base) {
  const b = x.env.bill ? M.billStatus(state, x.env, ui.month) : null;
  const pct = x.available > 0 ? Math.min(100, (x.spent / x.available) * 100) : x.spent > 0 ? 100 : 0;
  return `<button class="env" data-action="env-detail" data-id="${x.env.id}">
    <div class="env-top"><span>${esc(x.env.name)}${x.env.autopay ? ' <i title="πάγιο">⚡</i>' : ''}${b ? ' <i title="περιοδική πληρωμή">📅</i>' : ''}</span>
      <b class="${x.end < 0 ? 'neg' : ''}">${money(x.end)}</b></div>
    <div class="bar"><i style="width:${pct}%" class="${x.end < 0 ? 'over' : pct > 85 && x.end > 0 ? 'hi' : ''}"></i></div>
    <div class="env-sub">πλήρωσες ${money(x.spent, true)}${base > 0 && x.spent > 0 ? ` <b class="pc">${Math.round((x.spent / base) * 100)}% εσόδων</b>` : ''} · +${money(x.alloc, true)}/μήνα${b ? ` · ${b.ok ? '✓' : '⚠'} ${money(x.env.bill.amount, true)} ${M.monthShort(b.due)}` : ''}</div>
  </button>`;
}

function meter(v, max, label) {
  const pct = max > 0 ? Math.min(100, (v / max) * 100) : 0;
  return `<div class="meter"><div class="bar"><i style="width:${pct}%" class="${v > max ? 'over' : ''}"></i></div><small>${label}</small></div>`;
}

function chart(rows) {
  const max = Math.max(1, ...rows.flatMap((r) => [r.income, r.spent]));
  const W = 320, H = 140, bw = 18, gap = W / rows.length;
  const bars = rows.map((r, i) => {
    const x = i * gap + gap / 2;
    const hi = (r.income / max) * (H - 30), hs = (r.spent / max) * (H - 30);
    return `<rect x="${x - bw - 1}" y="${H - 18 - hi}" width="${bw}" height="${hi}" rx="3" class="c-in"><title>Έσοδα ${money(r.income)}</title></rect>
      <rect x="${x + 1}" y="${H - 18 - hs}" width="${bw}" height="${hs}" rx="3" class="c-out"><title>Έξοδα ${money(r.spent)}</title></rect>
      <text x="${x}" y="${H - 4}" text-anchor="middle">${M.monthShort(r.month)}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Έσοδα και έξοδα ανά μήνα">${bars}</svg>
    <div class="legend"><span><i class="c-in"></i>Έσοδα</span><span><i class="c-out"></i>Έξοδα</span></div>`;
}

/* ---------- Κινήσεις ---------- */
function viewTx() {
  let list = state.tx.filter((t) => M.ym(t.date) === ui.month);
  const f = ui.txFilter;
  if (f) list = list.filter((t) => t.env === f || t.from === f || t.to === f);
  list.sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));
  const byDate = {};
  for (const t of list) (byDate[t.date] ||= []).push(t);
  const fmtDate = (d) => new Date(d + 'T12:00').toLocaleDateString('el-GR', { weekday: 'short', day: 'numeric', month: 'short' });

  return `
  ${f ? `<div class="chips"><button class="chip on" data-action="clear-filter">${esc(envName(f))} ✕</button></div>` : ''}
  ${list.length === 0 ? `<p class="empty">Καμία κίνηση ${f ? 'σε αυτόν τον φάκελο ' : ''}τον ${M.monthLabel(ui.month, true)}.<br>Πάτα + για να προσθέσεις.</p>` : ''}
  ${Object.entries(byDate).map(([d, ts]) => `
    <h3 class="day">${fmtDate(d)}</h3>
    <section class="card list">
    ${ts.map((t) => {
      const title = (t.planned ? '📅 ' : '') + (t.kind === 'income' ? srcById(t.source)?.name || 'Έσοδο' : t.kind === 'move' ? `${envName(t.from)} → ${envName(t.to)}` : envName(t.env));
      const cls = t.kind === 'income' ? 'pos' : t.kind === 'move' ? 'muted' : '';
      const sign = t.kind === 'income' ? '+' : t.kind === 'move' ? '⇄ ' : '−';
      return `<button class="tx" data-action="edit-tx" data-id="${t.id}">
        <span><b>${esc(title)}</b>${t.note || t.account ? `<small>${esc([t.account, t.note].filter(Boolean).join(' · '))}</small>` : ''}${t.receipt ? ' 🧾' : ''}</span>
        <b class="${cls}">${sign}${money(t.amount)}</b></button>`;
    }).join('')}
    </section>`).join('')}`;
}

/* ---------- Φάκελοι ---------- */
function viewEnv() {
  const envs = activeEnvs();
  const total = envs.reduce((a, e) => a + M.allocFor(e, ui.month), 0);
  const expected = M.expectedIncomeFor(state, ui.month);
  const archived = state.envelopes.filter((e) => e.archivedFrom && e.archivedFrom <= ui.month);
  return `
  <section class="card">
    <p>Μηνιαία κατανομή: <b>${money(total)}</b> από αναμενόμενα έσοδα <b>${money(expected)}</b>.
    ${expected ? `Μένουν <b class="${expected - total < 0 ? 'neg' : 'pos'}">${money(expected - total)}</b> αδιάθετα κάθε μήνα.` : ''}</p>
    <div class="row-btns"><button class="btn" data-action="new-env">+ Φάκελος</button><button class="btn" data-action="move">⇄ Μεταφορά</button></div>
  </section>
  ${groupsOf(envs).map((g) => `
    <section class="card list">
      <header class="grp"><h2>${esc(g)}</h2><span>${money(envs.filter((e) => e.group === g).reduce((a, e) => a + M.allocFor(e, ui.month), 0), true)}/μήνα</span></header>
      ${envs.filter((e) => e.group === g).map((e) => `
        <button class="tx" data-action="edit-env" data-id="${e.id}">
          <span><b>${esc(e.name)}</b>${((x) => (x ? `<small>${x}</small>` : ''))([e.autopay && '⚡ πάγιο', e.bill && `📅 ${money(e.bill.amount, true)} ανά ${e.bill.every || 12} μήνες`].filter(Boolean).join(' · '))}</span>
          <span>${money(M.allocFor(e, ui.month))}</span></button>`).join('')}
    </section>`).join('')}
  <section class="card list">
    <header class="grp"><h2>Πηγές εσόδων</h2><button class="link" data-action="new-src">+ Πηγή</button></header>
    ${state.sources.map((s) => `<button class="tx" data-action="edit-src" data-id="${s.id}"><span><b>${esc(s.name)}</b></span><span>${money(M.sourceExpected(s, ui.month))}</span></button>`).join('')}
  </section>
  ${archived.length ? `<details class="card"><summary>Αρχειοθετημένοι (${archived.length})</summary>${archived.map((e) => `<button class="tx" data-action="edit-env" data-id="${e.id}"><span>${esc(e.name)}</span><span>${money(M.balancesAt(state, ui.month, CURR()).env[e.id] ?? 0)}</span></button>`).join('')}</details>` : ''}`;
}

/* ---------- Ρυθμίσεις ---------- */
function viewMore() {
  const last = state.settings.lastBackup ? new Date(state.settings.lastBackup).toLocaleDateString('el-GR') : 'ποτέ';
  return `
  <section class="card">
    <h2>Αντίγραφα ασφαλείας</h2>
    <p class="muted">Τα δεδομένα ζουν μόνο σε αυτή τη συσκευή. Τελευταίο αντίγραφο: <b>${last}</b>.</p>
    <div class="row-btns">
      <button class="btn" data-action="backup">💾 Αντίγραφο (.json)</button>
      <label class="btn">📂 Επαναφορά<input type="file" accept=".json,application/json" data-action="restore" hidden></label>
      <button class="btn" data-action="csv">Εξαγωγή CSV</button>
      <button class="btn" data-action="xlsx">📊 Excel έτους</button>
    </div>
  </section>
  <section class="card">
    <h2>Ρυθμίσεις</h2>
    <form data-form="settings" class="form">
      <label>Μήνας έναρξης<input type="month" name="startMonth" value="${state.settings.startMonth}" required></label>
      <label>Αρχικό ποσό «για μοίρασμα» (€)<input name="openingFree" inputmode="decimal" value="${(state.settings.openingFree / 100).toFixed(2).replace('.', ',')}"></label>
      <label>Λογαριασμοί πληρωμής (χωρισμένοι με κόμμα)<input name="accounts" value="${esc(state.accounts.join(', '))}"></label>
      <button class="btn primary">Αποθήκευση</button>
    </form>
  </section>
  <section class="card">
    <h2>Εγκατάσταση στο κινητό</h2>
    <p class="muted"><b>iPhone:</b> Safari → Κοινοποίηση → «Προσθήκη στην οθόνη Αφετηρίας».<br><b>Android:</b> Chrome → ⋮ → «Εγκατάσταση εφαρμογής».<br>Μετά ανοίγει σαν κανονική εφαρμογή και δουλεύει και χωρίς ίντερνετ.</p>
  </section>
  <section class="card">
    <h2>Επικίνδυνη ζώνη</h2>
    <button class="btn danger" data-action="reset">Διαγραφή όλων και νέα αρχή</button>
  </section>
  <p class="muted center">Φάκελοι v1 · τα δεδομένα δεν φεύγουν ποτέ από τη συσκευή</p>`;
}

/* ---------- Φύλλα (bottom sheets) ---------- */
let closeTimer;
function openSheet(html) {
  clearTimeout(closeTimer);
  const el = $('#sheet');
  el.innerHTML = `<div class="sheet-bg" data-action="close"></div><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('open'));
  const first = el.querySelector('[autofocus]');
  if (first) setTimeout(() => first.focus(), 50);
}
function closeSheet() {
  const el = $('#sheet');
  el.classList.remove('open');
  closeTimer = setTimeout(() => { el.hidden = true; el.innerHTML = ''; }, 200);
  ui.sheet = null;
}

function envChips(selected, name = 'env', withFree = false) {
  const envs = activeEnvs();
  const recent = [...new Set([...state.tx].sort((a, b) => (b.created || 0) - (a.created || 0)).filter((t) => t.kind === 'expense').map((t) => t.env))].slice(0, 4);
  const chip = (id, label) => `<label class="chip"><input type="radio" name="${name}" value="${id}" ${selected === id ? 'checked' : ''}><span>${esc(label)}</span></label>`;
  return `${recent.length && name === 'env' ? `<div class="chips">${recent.filter((id) => id === FREE || envById(id)).map((id) => chip(id, envName(id))).join('')}</div><hr>` : ''}
    ${groupsOf(envs).map((g) => `<div class="chips"><small>${esc(g)}</small>${envs.filter((e) => e.group === g).map((e) => chip(e.id, e.name)).join('')}</div>`).join('')}
    ${withFree ? `<div class="chips"><small>Χωρίς φάκελο</small>${chip(FREE, 'Ελεύθερα')}</div>` : ''}`;
}

function txSheet(t) {
  const isNew = !t.id;
  const kind = t.kind || 'expense';
  const speech = 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window;
  const fixed = t.planned || ui.returnTo;
  openSheet(`
  <form data-form="tx" class="form" data-id="${t.id || ''}">
    ${t.planned ? '<p class="badge">📅 Προγραμματισμένη πληρωμή: μετράει μόνο στην εκτίμηση</p>' : ''}
    <div class="seg" ${fixed ? 'hidden' : ''}>
      ${[['expense', 'Έξοδο'], ['income', 'Έσοδο'], ['move', 'Μεταφορά']].map(([k, l]) => `<label><input type="radio" name="kind" value="${k}" ${kind === k ? 'checked' : ''} data-action="kind"><span>${l}</span></label>`).join('')}
    </div>
    ${isNew && !fixed ? `<div class="quick"><input name="quick" placeholder="π.χ. βενζίνη 40 κάρτα" autocomplete="off" data-action="quick" enterkeyhint="done">${speech ? '<button type="button" class="mic" data-action="mic" aria-label="Υπαγόρευση">🎤</button>' : ''}</div>` : ''}
    <input class="amount" name="amount" inputmode="decimal" placeholder="0,00 €" value="${t.amount ? (t.amount / 100).toFixed(2).replace('.', ',') : ''}" ${isNew && !fixed ? '' : 'autofocus'} required>
    <div data-kind="expense" ${kind !== 'expense' ? 'hidden' : ''}>${fixed && t.env ? `<input type="hidden" name="env" value="${t.env}"><p class="muted">Φάκελος: <b>${esc(envName(t.env))}</b></p>` : envChips(t.env, 'env', true)}</div>
    <div data-kind="income" ${kind !== 'income' ? 'hidden' : ''}>${fixed && t.source ? `<input type="hidden" name="source" value="${t.source}"><p class="muted">Πηγή: <b>${esc(srcById(t.source)?.name || '')}</b></p>` : ''}<div class="chips" ${fixed && t.source ? 'hidden' : ''}>${state.sources.map((s) => `<label class="chip"><input type="radio" name="source" value="${s.id}" ${t.source === s.id ? 'checked' : ''}><span>${esc(s.name)}</span></label>`).join('')}</div></div>
    <div data-kind="move" ${kind !== 'move' ? 'hidden' : ''}>
      <small class="muted">Από</small>${envChips(t.from, 'from', true)}
      <small class="muted">Προς</small>${envChips(t.to, 'to', true)}
    </div>
    <div class="chips" data-kind-not="move" ${kind === 'move' ? 'hidden' : ''}>${state.accounts.map((a) => `<label class="chip"><input type="radio" name="account" value="${esc(a)}" ${(t.account || state.accounts[0]) === a ? 'checked' : ''}><span>${esc(a)}</span></label>`).join('')}</div>
    <div class="two"><label>Ημερομηνία<input type="date" name="date" value="${t.date || defaultDate()}" required></label>
    <label>Σημείωση<input name="note" value="${esc(t.note || '')}" autocomplete="off"></label></div>
    <label class="receipt">🧾 ${t.receipt ? 'Αλλαγή απόδειξης' : 'Φωτογραφία απόδειξης'}<input type="file" accept="image/*" capture="environment" name="receipt" hidden></label>
    ${t.receipt ? `<img class="rcpt" src="${t.receipt}" alt="Απόδειξη">` : ''}
    <p class="err" hidden></p>
    <div class="row-btns">
      ${isNew ? '' : '<button type="button" class="btn danger" data-action="del-tx">Διαγραφή</button>'}
      <button class="btn primary grow">${t.planned ? (isNew ? 'Προγραμματισμός' : 'Αποθήκευση') : t.id && t.wasPlanned ? 'Επιβεβαίωση πληρωμής' : isNew ? 'Καταχώριση' : 'Αποθήκευση'}</button>
    </div>
  </form>`);
  ui.sheet = { type: 'tx', t };
}

function defaultDate() {
  const today = M.todayISO();
  return M.ym(today) === ui.month ? today : `${ui.month}-01`;
}

function envSheet(e) {
  const isNew = !e;
  e = e || { name: '', group: groupsOf(activeEnvs())[0] || '', opening: 0, keywords: '', autopay: false, bill: null, plan: [] };
  const amt = isNew ? 0 : M.allocFor(e, ui.month);
  const bal = isNew ? 0 : M.balancesAt(state, ui.month, CURR()).env[e.id] ?? 0;
  const num = (c) => (c / 100).toFixed(2).replace('.', ',');
  openSheet(`
  <form data-form="env" class="form" data-id="${e.id || ''}">
    <h2>${isNew ? 'Νέος φάκελος' : esc(e.name)}</h2>
    ${isNew ? '' : `<p class="muted">Υπόλοιπο ${M.monthLabel(ui.month)}: <b class="${bal < 0 ? 'neg' : ''}">${money(bal)}</b> · <button type="button" class="link" data-action="filter-env" data-id="${e.id}">δες κινήσεις</button></p>`}
    <label>Όνομα<input name="name" value="${esc(e.name)}" required ${isNew ? 'autofocus' : ''}></label>
    <label>Ομάδα<input name="group" list="groups" value="${esc(e.group)}" required><datalist id="groups">${groupsOf(state.envelopes).map((g) => `<option value="${esc(g)}">`).join('')}</datalist></label>
    <div class="two">
      <label>Ποσό/μήνα (€)<input name="monthly" inputmode="decimal" value="${num(amt)}"></label>
      <label>Αρχικό υπόλοιπο (€)<input name="opening" inputmode="decimal" value="${num(e.opening || 0)}"></label>
    </div>
    ${isNew ? '' : `<small class="muted">Αλλαγή στο ποσό ισχύει από ${M.monthLabel(ui.month)} και μετά. Οι προηγούμενοι μήνες μένουν όπως ήταν.</small>`}
    <label>Λέξεις-κλειδιά για γρήγορη καταχώριση<input name="keywords" value="${esc(e.keywords || '')}" placeholder="π.χ. δεη, ρευμα"></label>
    <label class="check"><input type="checkbox" name="autopay" ${e.autopay ? 'checked' : ''}> ⚡ Πάγιο: πέρασε το ποσό ως έξοδο κάθε μήνα με ένα πάτημα</label>
    <label>Εκτίμηση για τους επόμενους μήνες<select name="forecast">
      <option value="avg" ${M.forecastType(e) === 'avg' ? 'selected' : ''}>Ξοδεύεται κάθε μήνα (μέσος όρος)</option>
      <option value="save" ${M.forecastType(e) === 'save' ? 'selected' : ''}>Κουμπαράς (μόνο προγραμματισμένες πληρωμές)</option>
    </select></label>
    <fieldset><legend>📅 Περιοδική πληρωμή (προαιρετικό)</legend>
      <div class="three">
        <label>Ποσό (€)<input name="billAmount" inputmode="decimal" value="${e.bill ? num(e.bill.amount) : ''}"></label>
        <label>Μήνας<select name="billMonth"><option value="">—</option>${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${e.bill?.month === i + 1 ? 'selected' : ''}>${M.monthShort(`2000-${String(i + 1).padStart(2, '0')}`)}</option>`).join('')}</select></label>
        <label>Κάθε<select name="billEvery">${[[12, 'χρόνο'], [6, '6 μήνες'], [3, '3 μήνες'], [1, 'μήνα']].map(([v, l]) => `<option value="${v}" ${(e.bill?.every || 12) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
    </fieldset>
    <p class="err" hidden></p>
    <div class="row-btns">
      ${isNew ? '' : `<button type="button" class="btn danger" data-action="archive-env">${e.archivedFrom ? 'Επαναφορά' : 'Αρχειοθέτηση'}</button>`}
      <button class="btn primary grow">Αποθήκευση</button>
    </div>
  </form>`);
  ui.sheet = { type: 'env', e };
}

function srcSheet(s) {
  const isNew = !s;
  s = s || { name: '', expected: 0, keywords: '' };
  openSheet(`
  <form data-form="src" class="form" data-id="${s.id || ''}">
    <h2>${isNew ? 'Νέα πηγή εσόδων' : esc(s.name)}</h2>
    <label>Όνομα<input name="name" value="${esc(s.name)}" required></label>
    <label>Αναμενόμενο ποσό/μήνα${isNew ? '' : ` από ${M.monthLabel(ui.month)}`} (€)<input name="expected" inputmode="decimal" value="${((isNew ? s.expected : M.sourceExpected(s, ui.month)) / 100).toFixed(2).replace('.', ',')}"></label>
    <label>Λέξεις-κλειδιά<input name="keywords" value="${esc(s.keywords || '')}"></label>
    <div class="row-btns">${isNew ? '' : '<button type="button" class="btn danger" data-action="del-src">Διαγραφή</button>'}<button class="btn primary grow">Αποθήκευση</button></div>
  </form>`);
  ui.sheet = { type: 'src', s };
}

/* ---------- Χειρισμός φορμών ---------- */
function showErr(form, msg) { const p = form.querySelector('.err'); if (p) { p.textContent = msg; p.hidden = false; } }

async function onSubmit(ev) {
  const form = ev.target.closest('form[data-form]');
  if (!form) return;
  ev.preventDefault();
  const fd = new FormData(form);
  const type = form.dataset.form;

  if (type === 'tx') {
    const kind = fd.get('kind');
    const amount = M.toCents(fd.get('amount'));
    if (!(amount > 0)) return showErr(form, 'Βάλε ποσό.');
    const t = { kind, amount, date: fd.get('date'), note: fd.get('note').trim() };
    if (kind === 'expense') { t.env = fd.get('env'); if (!t.env) return showErr(form, 'Διάλεξε φάκελο.'); }
    if (kind === 'income') { t.source = fd.get('source'); if (!t.source) return showErr(form, 'Διάλεξε πηγή εσόδου.'); }
    if (kind === 'move') {
      t.from = fd.get('from'); t.to = fd.get('to');
      if (!t.from || !t.to || t.from === t.to) return showErr(form, 'Διάλεξε δύο διαφορετικούς φακέλους.');
    }
    if (kind !== 'move') t.account = fd.get('account');
    const file = fd.get('receipt');
    const old = ui.sheet.t;
    if (file && file.size) t.receipt = await shrinkImage(file);
    else if (old.receipt) t.receipt = old.receipt;
    t.planned = !!old.planned;
    if (old.id) Object.assign(state.tx.find((x) => x.id === old.id), t, { env: t.env, source: t.source, from: t.from, to: t.to });
    else state.tx.push({ id: M.uid(), created: Date.now(), ...t });
    if (ui.tab !== 'year') ui.month = M.ym(t.date);
    closeSheet();
    await commit(t.planned ? 'Προγραμματίστηκε' : old.wasPlanned ? 'Η πληρωμή επιβεβαιώθηκε' : old.id ? 'Αποθηκεύτηκε' : `Καταχωρίστηκε ${money(amount)}`);
    return backToCell();
  }

  if (type === 'env') {
    const name = fd.get('name').trim(), group = fd.get('group').trim();
    const monthly = M.toCents(fd.get('monthly') || 0), opening = M.toCents(fd.get('opening') || 0);
    if (!name || !group) return showErr(form, 'Συμπλήρωσε όνομα και ομάδα.');
    if (Number.isNaN(monthly) || Number.isNaN(opening)) return showErr(form, 'Μη έγκυρο ποσό.');
    const billAmount = M.toCents(fd.get('billAmount') || 0), billMonth = Number(fd.get('billMonth'));
    const bill = billAmount > 0 && billMonth ? { amount: billAmount, month: billMonth, every: Number(fd.get('billEvery')) } : null;
    let e = ui.sheet.e;
    if (!e) {
      e = { id: M.uid(), plan: [], order: Math.max(0, ...state.envelopes.map((x) => x.order)) + 1, archivedFrom: null };
      state.envelopes.push(e);
      M.setPlanAmount(e, ui.month < state.settings.startMonth ? state.settings.startMonth : ui.month, monthly);
    } else {
      e = envById(e.id);
      M.setPlanAmount(e, ui.month, monthly);
    }
    Object.assign(e, { name, group, opening, keywords: fd.get('keywords'), autopay: fd.get('autopay') === 'on', bill, forecast: fd.get('forecast') || null });
    closeSheet();
    return commit('Ο φάκελος αποθηκεύτηκε');
  }

  if (type === 'cell-alloc') {
    const amount = M.toCents(fd.get('amount') || 0);
    if (Number.isNaN(amount) || amount < 0) return showErr(form, 'Μη έγκυρο ποσό.');
    M.setPlanAmount(envById(form.dataset.id), form.dataset.m, amount);
    closeSheet();
    return commit(`Νέο ποσό ${money(amount)}/μήνα από ${M.monthLabel(form.dataset.m)}`);
  }

  if (type === 'src-exp') {
    const amount = M.toCents(fd.get('amount') || 0);
    if (Number.isNaN(amount) || amount < 0) return showErr(form, 'Μη έγκυρο ποσό.');
    M.setSourceExpected(state, srcById(form.dataset.id), form.dataset.m, amount);
    closeSheet();
    return commit(`Αναμενόμενο ${money(amount)}/μήνα από ${M.monthLabel(form.dataset.m)}`);
  }

  if (type === 'src') {
    const name = fd.get('name').trim();
    const expected = M.toCents(fd.get('expected') || 0);
    if (!name) return;
    const s = ui.sheet.s ? srcById(ui.sheet.s.id) : (state.sources.push({ id: M.uid() }), state.sources[state.sources.length - 1]);
    Object.assign(s, { name, keywords: fd.get('keywords') });
    if (!ui.sheet.s) { s.expected = expected || 0; s.plan = [{ from: state.settings.startMonth, amount: expected || 0 }]; }
    else if ((expected || 0) !== M.sourceExpected(s, ui.month)) M.setSourceExpected(state, s, ui.month, expected || 0);
    closeSheet();
    return commit('Αποθηκεύτηκε');
  }

  if (type === 'settings') {
    const sm = fd.get('startMonth');
    const old = state.settings.startMonth;
    state.settings.startMonth = sm;
    // το πλάνο κάθε φακέλου πρέπει να ξεκινά το αργότερο από τον μήνα έναρξης
    for (const e of [...state.envelopes, ...state.sources]) if (e.plan && e.plan[0] && e.plan[0].from === old) e.plan[0].from = sm;
    state.settings.openingFree = M.toCents(fd.get('openingFree') || 0) || 0;
    const accs = fd.get('accounts').split(',').map((s) => s.trim()).filter(Boolean);
    if (accs.length) state.accounts = accs;
    return commit('Οι ρυθμίσεις αποθηκεύτηκαν');
  }
}

/* ---------- Ενέργειες ---------- */
async function onClick(ev) {
  const tabBtn = ev.target.closest('.tabbar button');
  if (tabBtn) { ui.tab = tabBtn.dataset.tab; ui.page = null; ui.whatIf = {}; render(); window.scrollTo(0, 0); return; }
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action, id = el.dataset.id;

  switch (a) {
    case 'prev': ui.month = M.monthAdd(ui.month, ui.tab === 'year' || ui.page ? -12 : -1); render(); break;
    case 'next': ui.month = M.monthAdd(ui.month, ui.tab === 'year' || ui.page ? 12 : 1); render(); break;
    case 'today': ui.month = M.ym(M.todayISO()); render(); break;
    case 'open-month': ui.month = el.dataset.m; ui.tab = 'home'; ui.page = null; render(); window.scrollTo(0, 0); break;
    case 'open-env': case 'env-detail': ui.page = { type: 'env', id }; closeSheet(); render(); window.scrollTo(0, 0); break;
    case 'back': ui.page = null; ui.whatIf = {}; render(); break;
    case 'open-cell': ui.returnTo = null; cellSheet(id, el.dataset.m); break;
    case 'cell-pay': {
      const m = el.dataset.m;
      ui.returnTo = { id, m };
      txSheet({ kind: 'expense', env: id, date: m === CURR() ? M.todayISO() : `${m}-15` });
      break;
    }
    case 'cell-plan': {
      const m = el.dataset.m;
      ui.returnTo = { id, m };
      txSheet({ kind: 'expense', env: id, planned: true, date: m === CURR() ? M.todayISO() : `${m}-01` });
      break;
    }
    case 'confirm-planned': {
      const t = state.tx.find((x) => x.id === id);
      if (!t) break;
      const today = M.todayISO();
      txSheet({ ...t, planned: false, wasPlanned: true, date: M.ym(t.date) === CURR() ? today : t.date });
      break;
    }
    case 'whatif-keep': {
      const key = wiKey(), year = ui.month.slice(0, 4);
      const w = whatIfState(key, 0, year);
      if (w.amount == null) break;
      if (ui.page.type === 'src') M.setSourceExpected(state, srcById(ui.page.id), w.from, w.amount);
      else M.setPlanAmount(envById(ui.page.id), w.from, w.amount);
      delete ui.whatIf[key];
      commit(`Νέο ποσό ${money(w.amount)}/μήνα από ${M.monthLabel(w.from)}`);
      break;
    }
    case 'whatif-reset': delete ui.whatIf[wiKey()]; render(); break;
    case 'xlsx': exportYear(); break;
    case 'open-src-page': ui.page = { type: 'src', id }; closeSheet(); render(); window.scrollTo(0, 0); break;
    case 'toggle-inc': ui.openInc = !ui.openInc; render(); break;
    case 'toggle-exp': ui.openExp = !ui.openExp; render(); break;
    case 'open-src': ui.returnTo = null; srcCellSheet(id, el.dataset.m); break;
    case 'src-pay': {
      const m = el.dataset.m;
      ui.returnTo = { src: id, m };
      txSheet({ kind: 'income', source: id, date: m === CURR() ? M.todayISO() : `${m}-01`, account: state.accounts.find((a) => M.norm(a).startsWith('τραπ')) || state.accounts[0] });
      break;
    }
    case 'close': ui.returnTo = null; closeSheet(); break;
    case 'add': txSheet({ kind: 'expense' }); break;
    case 'move': txSheet({ kind: 'move' }); break;
    case 'edit-tx': txSheet(state.tx.find((t) => t.id === id)); break;
    case 'edit-env': envSheet(envById(id)); break;
    case 'new-env': envSheet(null); break;
    case 'new-src': srcSheet(null); break;
    case 'edit-src': srcSheet(srcById(id)); break;
    case 'filter-env': ui.txFilter = id; ui.tab = 'tx'; ui.page = null; closeSheet(); render(); break;
    case 'clear-filter': ui.txFilter = null; render(); break;
    case 'del-tx': {
      const t = ui.sheet.t;
      const i = state.tx.findIndex((x) => x.id === t.id);
      const [removed] = state.tx.splice(i, 1);
      ui.undo = () => { state.tx.splice(i, 0, removed); commit('Επαναφέρθηκε'); };
      closeSheet();
      await store.save(state); render();
      toast('Διαγράφηκε', 'Αναίρεση');
      backToCell();
      break;
    }
    case 'del-src': {
      const s = ui.sheet.s;
      if (state.tx.some((t) => t.source === s.id)) { showErr(el.closest('form'), 'Υπάρχουν κινήσεις με αυτή την πηγή.'); toast('Η πηγή έχει κινήσεις: άλλαξέ της όνομα αντί για διαγραφή.'); break; }
      state.sources = state.sources.filter((x) => x.id !== s.id);
      closeSheet(); commit('Διαγράφηκε');
      break;
    }
    case 'archive-env': {
      const e = envById(ui.sheet.e.id);
      e.archivedFrom = e.archivedFrom ? null : ui.month;
      closeSheet(); commit(e.archivedFrom ? 'Αρχειοθετήθηκε: δεν παίρνει πια μηνιαίο ποσό' : 'Ενεργός ξανά');
      break;
    }
    case 'autopay': {
      const drafts = M.autopayDrafts(state, ui.month, defaultDate());
      for (const d of drafts) state.tx.push({ id: M.uid(), created: Date.now(), ...d });
      commit(`Καταχωρίστηκαν ${drafts.length} πάγια`);
      break;
    }
    case 'mic': listen(el.closest('form')); break;
    case 'backup': backup(); break;
    case 'csv': download(`fakeloi-${M.todayISO()}.csv`, M.toCSV(state), 'text/csv;charset=utf-8'); break;
    case 'undo': if (ui.undo) { ui.undo(); ui.undo = null; } break;
    case 'reset': confirmSheet('Θα σβηστούν όλες οι κινήσεις και οι ρυθμίσεις από αυτή τη συσκευή. Κράτησε πρώτα αντίγραφο.', 'Διαγραφή όλων', async () => {
      state = seedState(`${M.todayISO().slice(0, 4)}-01`); ui.month = M.ym(M.todayISO()); await commit('Νέα αρχή');
    }); break;
    case 'confirm-yes': { const fn = ui.sheet?.fn; closeSheet(); if (fn) fn(); break; }
  }
}

function onInput(ev) {
  const el = ev.target;
  if (el.dataset.action === 'kind') {
    const form = el.closest('form');
    form.querySelectorAll('[data-kind]').forEach((d) => (d.hidden = d.dataset.kind !== el.value));
    form.querySelectorAll('[data-kind-not]').forEach((d) => (d.hidden = d.dataset.kindNot === el.value));
  }
  if (el.dataset.action === 'quick') applyQuick(el.closest('form'), el.value);
  if (el.dataset.action === 'mode') { ui.mode = el.value; render(); }
  if (el.dataset.action === 'whatif' || el.dataset.action === 'whatif-num') {
    const key = wiKey(), year = ui.month.slice(0, 4);
    const cents = el.dataset.action === 'whatif' ? Number(el.value) * 100 : M.toCents(el.value || 0);
    if (Number.isNaN(cents) || cents < 0) return;
    ui.whatIf[key] = { amount: cents, from: whatIfState(key, 0, year).from };
    if (el.dataset.action === 'whatif') { const n = $('.wi-num'); if (n) n.value = Math.round(cents / 100); }
    else { const r = $('input[data-action=whatif]'); if (r) { if (cents / 100 > Number(r.max)) r.max = Math.ceil(cents / 100); r.value = Math.round(cents / 100); } }
    $('#wi-months').innerHTML = ui.page.type === 'src' ? srcMonths(srcById(ui.page.id), year, CURR()) : envMonths(envById(ui.page.id), year, CURR());
    if (ev.type === 'change') render();
  }
  if (el.dataset.action === 'whatif-from') {
    const key = wiKey();
    const cur = ui.page.type === 'src' ? M.sourceExpected(srcById(ui.page.id), el.value) : M.allocFor(envById(ui.page.id), el.value);
    ui.whatIf[key] = { amount: ui.whatIf[key]?.amount ?? cur, from: el.value };
    render();
  }
  if (el.dataset.action === 'restore' && el.files[0]) restore(el.files[0]);
}

function applyQuick(form, text) {
  const r = M.parseQuick(text, state);
  if (r.amount) form.amount.value = (r.amount / 100).toFixed(2).replace('.', ',');
  const kindInput = form.querySelector(`input[name=kind][value=${r.kind}]`);
  if (kindInput && !kindInput.checked) { kindInput.checked = true; kindInput.dispatchEvent(new Event('change', { bubbles: true })); }
  if (r.env) { const c = form.querySelector(`input[name=env][value="${r.env}"]`); if (c) c.checked = true; }
  if (r.source) { const c = form.querySelector(`input[name=source][value="${r.source}"]`); if (c) c.checked = true; }
  if (r.account) { const c = form.querySelector(`input[name=account][value="${CSS.escape(r.account)}"]`); if (c) c.checked = true; }
}

function listen(form) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return;
  const rec = new SR();
  rec.lang = 'el-GR'; rec.interimResults = false;
  const btn = form.querySelector('.mic');
  btn.classList.add('rec');
  rec.onresult = (e) => { const text = e.results[0][0].transcript; form.quick.value = text; applyQuick(form, text); };
  rec.onend = () => btn.classList.remove('rec');
  rec.onerror = () => { btn.classList.remove('rec'); toast('Δεν ακούστηκε. Δοκίμασε ξανά ή γράψε.'); };
  rec.start();
}

function confirmSheet(msg, yes, fn) {
  openSheet(`<div class="form"><p>${esc(msg)}</p><div class="row-btns"><button class="btn" data-action="close">Άκυρο</button><button class="btn danger grow" data-action="confirm-yes">${esc(yes)}</button></div></div>`);
  ui.sheet = { type: 'confirm', fn };
}

const wiKey = () => (ui.page.type === 'src' ? 'src:' : '') + ui.page.id;

function backToCell() {
  const r = ui.returnTo;
  ui.returnTo = null;
  if (r) setTimeout(() => (r.src ? srcCellSheet(r.src, r.m) : cellSheet(r.id, r.m)), 250);
}

function srcCellSheet(srcId, m) {
  const src = srcById(srcId), curr = CURR();
  if (!src) return;
  const txs = state.tx.filter((t) => t.kind === 'income' && t.source === srcId && M.ym(t.date) === m).sort((a, b) => a.date.localeCompare(b.date));
  const actual = txs.reduce((a, t) => a + t.amount, 0), exp = M.sourceExpected(src, m);
  openSheet(`
  <div class="form">
    <h2>${esc(src.name)} · ${M.monthLabel(m, true)}</h2>
    <div class="calc inc">
      <span>Αναμενόμενο</span><b>${money(exp)}</b>
      <span>Μπήκαν πραγματικά</span><b>${money(actual)}</b>
      ${m <= curr && actual !== exp ? `<span>Διαφορά</span><b class="${actual - exp < 0 ? 'neg' : 'pos'}">${money(actual - exp)}</b>` : ''}
    </div>
    ${txs.length ? `<div class="card list inset">${txs.map((t) => `<button class="tx" data-action="edit-tx" data-id="${t.id}"><span><b>${esc(t.note || src.name)}</b><small>${new Date(t.date + 'T12:00').toLocaleDateString('el-GR', { day: 'numeric', month: 'short' })}${t.account ? ' · ' + esc(t.account) : ''}</small></span><b class="pos">+${money(t.amount)}</b></button>`).join('')}</div>` : ''}
    ${m <= curr ? `<div class="row-btns"><button type="button" class="btn grow" data-action="src-pay" data-id="${srcId}" data-m="${m}">+ Έσοδο</button></div>` : ''}
  </div>
  <form data-form="src-exp" class="form alloc" data-id="${srcId}" data-m="${m}">
    <label>Αναμενόμενο ποσό από ${M.monthLabel(m)} και μετά (€)<input name="amount" inputmode="decimal" value="${(exp / 100).toFixed(2).replace('.', ',')}"></label>
    <p class="err" hidden></p>
    <div class="row-btns"><button class="btn grow">Αλλαγή ποσού</button></div>
  </form>`);
  ui.sheet = { type: 'src-cell', srcId, m };
}

function exportYear() {
  const year = ui.month.slice(0, 4);
  const g = M.yearGrid(state, year, CURR());
  const bytes = yearWorkbook(state, g);
  download(`fakeloi-${year}.xlsx`, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  toast('Το αρχείο Excel δημιουργήθηκε στη συσκευή');
}

/* ---------- Αρχεία ---------- */
function download(name, content, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function backup() {
  state.settings.lastBackup = Date.now();
  const content = JSON.stringify(state, null, 1);
  const name = `fakeloi-backup-${M.todayISO()}.json`;
  const file = new File([content], name, { type: 'application/json' });
  // Στο κινητό: κοινοποίηση (π.χ. σε Drive/email), αλλιώς λήψη
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Φάκελοι backup' }); } catch (_) { /* ακυρώθηκε */ }
  } else download(name, content, 'application/json');
  commit('Το αντίγραφο δημιουργήθηκε');
}

async function restore(file) {
  try {
    const data = JSON.parse(await file.text());
    if (!M.validateState(data)) throw new Error('bad');
    confirmSheet(`Επαναφορά από ${file.name}; Θα αντικατασταθούν τα τωρινά δεδομένα (${state.tx.length} κινήσεις) με ${data.tx.length} κινήσεις.`, 'Επαναφορά', async () => {
      state = data; await commit('Η επαναφορά ολοκληρώθηκε');
    });
  } catch (_) { toast('Το αρχείο δεν είναι έγκυρο αντίγραφο.'); }
}

function shrinkImage(file, max = 1000) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.6));
    };
    img.onerror = () => resolve(null);
    img.src = URL.createObjectURL(file);
  });
}

/* ---------- Toast ---------- */
let toastTimer;
function toast(msg, action) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button data-action="undo">${esc(action)}</button>` : ''}`;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.remove('show'); ui.undo = null; }, action ? 5000 : 2200);
}

/* ---------- Χειρονομίες: σύρε αριστερά/δεξιά για αλλαγή μήνα ---------- */
let touchX = null;
document.addEventListener('touchstart', (e) => { if (!$('#sheet').hidden || e.target.closest('.gw, .wi') || ui.tab === 'year' || ui.page) { touchX = null; return; } touchX = e.touches[0].clientX; }, { passive: true });
document.addEventListener('touchend', (e) => {
  if (touchX === null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  touchX = null;
  if (Math.abs(dx) > 80 && ui.tab !== 'more') { ui.month = M.monthAdd(ui.month, dx < 0 ? 1 : -1); render(); }
}, { passive: true });

document.addEventListener('click', onClick);
document.addEventListener('submit', onSubmit);
document.addEventListener('change', onInput);
document.addEventListener('input', (e) => { if (['quick', 'whatif', 'whatif-num'].includes(e.target.dataset.action)) onInput(e); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.sheet) closeSheet(); });

init();
