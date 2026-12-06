import * as M from './model.js';
import { seedState } from './seed.js';
import * as store from './store.js';
import { yearWorkbook } from './xlsx.js';

const { money, FREE } = M;
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let state;
const ui = { openInc: true, openExp: false, tab: 'year', month: M.ym(M.todayISO()), sheet: null, txFilter: null, undo: null, mode: 'spent', page: null, whatIf: {}, returnTo: null };
const CURR = () => M.ym(M.todayISO());
const euro = (c) => Math.round((c || 0) / 100).toLocaleString('el-GR');

/* ---------- Εκκίνηση ---------- */
async function init() {
  state = await store.load();
  if (!M.validateState(state)) state = seedState(`${ui.month.slice(0, 4)}-01`);
  M.migrate(state);
  await store.save(state);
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
  const yearish = (ui.tab === 'year' || ui.tab === 'env') && !ui.page;
  $('#month-label').textContent = ui.page && ui.page.type === 'actuals' ? M.monthLabel(ui.page.m, true) : ui.page ? M.monthLabel(ui.month).slice(-4) : yearish ? `Έτος ${ui.month.slice(0, 4)}` : M.monthLabel(ui.month, true);
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === ui.tab));
  const view = ui.page ? viewEnvPage : { year: viewYear, home: viewHome, tx: viewTx, env: viewEnv, more: viewMore }[ui.tab];
  $('#main').innerHTML = view();
  $('#fab').hidden = ui.tab === 'more' || (ui.tab === 'env' && !ui.page) || (ui.page && ui.page.type === 'actuals');
  // Στο έτος: ο πίνακας ανοίγει «κυλισμένος» στον τρέχοντα μήνα
  const gw = $('.gw'), now = $('.gw th.now');
  if (gw && now) gw.scrollLeft = Math.max(0, now.offsetLeft - $('.gw th.stick').offsetWidth - 60);
}

/* ---------- Έτος (αρχική) ---------- */
const MONTH_SHORT = (i) => M.monthShort(`2000-${String(i).padStart(2, '0')}`);
const closeLabel = (n) => (n ? (n === 1 ? 'Ιαν' : `Ιαν–${MONTH_SHORT(n)}`) : 'κανένας');

function viewYear() {
  const year = ui.month.slice(0, 4), curr = CURR();
  const g = M.yearGrid(state, year, curr);
  const closedN = M.closedCount(state, year);
  const v = (c) => (ui.mode === 'end' ? c.end : c.spent);
  const cls = (c) => [c.state, ui.mode === 'end' && c.end < 0 ? 'neg' : '', c.payment ? 'pay' : ''].join(' ');
  const groups = groupsOf(g.rows.map((r) => r.env));
  const head = `<tr><th class="stick"></th>${g.months.map((m, i) => `<th class="${m === curr ? 'now' : ''}${i < closedN ? ' closed' : ''}"><button data-action="open-month" data-m="${m}">${i < closedN ? '<span class="lock">🔒</span>' : ''}${M.monthShort(m)}</button></th>`).join('')}</tr>`;
  const body = groups.map((gr) => `<tr class="gh"><td class="stick">${esc(gr)}</td><td colspan="12"></td></tr>` +
    g.rows.filter((r) => r.env.group === gr).map((r) => `<tr><td class="stick"><button data-action="open-env" data-id="${r.env.id}">${esc(r.env.name)}</button></td>${r.cells.map((c) => (c.state === 'pre' ? '<td class="pre">·</td>' : `<td class="${cls(c)}"><button data-action="open-cell" data-id="${r.env.id}" data-m="${c.m}">${euro(v(c))}</button></td>`)).join('')}</tr>`).join('')).join('');
  const totToggle = (label, key, action, open, cls) => `<tr class="tot strong ${cls}"><td class="stick"><button data-action="${action}">${open ? '▾' : '▸'} ${label}</button></td>${g.totals.map((t) => (t.state === 'pre' ? '<td class="pre">·</td>' : `<td class="${t.state}">${euro(t[key])}${key === 'spent' && t.income > 0 ? `<small class="pc">${Math.round((t.spent / t.income) * 100)}%</small>` : ''}</td>`)).join('')}</tr>`;
  const tot = (label, key, strong) => `<tr class="tot${strong ? ' strong' : ''}"><td class="stick">${label}</td>${g.totals.map((t) => (t.state === 'pre' ? '<td class="pre">·</td>' : `<td class="${t.state} ${t[key] < 0 && key !== 'spent' ? 'neg' : ''}">${euro(t[key])}</td>`)).join('')}</tr>`;
  return `
  <div class="seg mode">
    <label><input type="radio" name="mode" value="spent" data-action="mode" ${ui.mode === 'spent' ? 'checked' : ''}><span>Έξοδα</span></label>
    <label><input type="radio" name="mode" value="end" data-action="mode" ${ui.mode === 'end' ? 'checked' : ''}><span>Στον φάκελο</span></label>
  </div>
  <section class="card">
    <header class="grp"><h2>${ui.mode === 'end' ? 'Στον φάκελο' : 'Έσοδα και έξοδα'}</h2><span class="muted small">${ui.mode === 'end' ? '━ κλειστοί ┅ ανοιχτοί' : 'αχνό = ανοιχτός μήνας'}</span></header>
    ${ui.mode === 'end' ? yearChart(g, curr) : yearBars(g)}
  </section>
  <section class="card closebar">
    <div class="cb-top"><span>🔒 Κλειστοί μήνες ${year}</span><b id="close-val">${closeLabel(closedN)}</b></div>
    <input type="range" min="0" max="12" step="1" value="${closedN}" data-action="close-bar" aria-label="Κλειστοί μήνες">
    <small class="muted">Κλειστοί: μόνο τα πραγματικά. Ανοιχτοί: η αρχικοποίησή σου.</small>
    ${(() => {
      const next = closedN < 12 ? `${year}-${String(closedN + 1).padStart(2, '0')}` : null;
      return next && next <= curr && next >= state.settings.startMonth
        ? `<button class="btn primary wide" data-action="open-actuals" data-m="${next}">✎ Πέρασε τα πραγματικά ${M.monthLabel(next, true)}</button>` : '';
    })()}
  </section>
  <section class="card grid-card">
    <div class="gw"><table class="g">${head}${body}
      <tr class="gh"><td class="stick">Σύνολα</td><td colspan="12"></td></tr>
      ${totToggle('Έσοδα', 'income', 'toggle-inc', ui.openInc, 'inc')}
      ${ui.openInc ? g.incomeRows.map((r) => `<tr class="sub inc"><td class="stick"><button data-action="open-src-page" data-id="${r.src.id}">${esc(r.src.name)}</button></td>${r.cells.map((c) => (c.state === 'pre' ? '<td class="pre">·</td>' : `<td class="${c.state}"><button data-action="open-src" data-id="${r.src.id}" data-m="${c.m}">${euro(c.value)}</button></td>`)).join('')}</tr>`).join('') : ''}
      ${totToggle('Έξοδα', 'spent', 'toggle-exp', ui.openExp, 'exp')}
      ${ui.openExp ? g.groupTotals.map((gt) => `<tr class="sub"><td class="stick">${esc(gt.name)}</td>${gt.cells.map((v, i) => (g.totals[i].state === 'pre' ? '<td class="pre">·</td>' : `<td class="${g.totals[i].state}">${euro(v)}</td>`)).join('')}</tr>`).join('') : ''}
      ${tot('Αποταμίευση', 'saved')}${tot('Σε φακέλους', 'envelopes', true)}${tot('Για μοίρασμα', 'free', true)}
    </table></div>
    <p class="muted small pad">Πάτα μήνα, κατηγορία ή κελί. <i>Πλάγια</i> = ανοιχτός μήνας (αρχικοποίηση) · 🔒 = κλειστός (πραγματικά) · <span class="kpay">κίτρινο</span> = πληρωμή κουμπαρά · <span class="kneg">κόκκινο</span> = αρνητικό.</p>
  </section>
  <div class="row-btns"><button class="btn grow" data-action="open-init">✎ Αρχικοποίηση ${year}</button><button class="btn grow" data-action="xlsx">📊 Excel ${year}</button></div>`;
}

function yearBars(g) {
  const first = g.totals.findIndex((t) => t.state !== 'pre');
  if (first === -1) return '<p class="muted small">Η εφαρμογή ξεκίνησε μετά από αυτή τη χρονιά.</p>';
  const max = Math.max(1, ...g.totals.flatMap((t) => [t.income, t.spent]));
  const W = 330, H = 130, gap = W / 12, bw = 9;
  const bars = g.totals.map((t, i) => {
    const x = i * gap + gap / 2;
    const hi = (t.income / max) * (H - 28), hs = (t.spent / max) * (H - 28);
    const op = t.state === 'past' ? '' : ' est';
    return `${t.state === 'pre' ? '' : `<rect x="${x - bw - 0.5}" y="${H - 16 - hi}" width="${bw}" height="${hi}" rx="2" class="c-in${op}"><title>Έσοδα ${money(t.income)}</title></rect>
      <rect x="${x + 0.5}" y="${H - 16 - hs}" width="${bw}" height="${hs}" rx="2" class="c-out${op}"><title>Έξοδα ${money(t.spent)}</title></rect>`}
      <text x="${x}" y="${H - 3}" text-anchor="middle">${M.monthShort(t.m).slice(0, 1)}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Έσοδα και έξοδα ανά μήνα">${bars}</svg>
    <div class="legend"><span><i class="c-in"></i>Έσοδα</span><span><i class="c-out"></i>Έξοδα</span></div>`;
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
  const dots = g.months.map((m, i) => (i >= first && g.rows.some((r) => r.cells[i].payment >= 5000) ? `<circle cx="${x(i)}" cy="${y(T[i])}" r="4" class="c-pay"><title>Πληρωμή ${M.monthShort(m)}</title></circle>` : '')).join('');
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
    ${changed && w.from < CURR() ? `<p class="warn-line">⚠ Από ${M.monthLabel(w.from)}: αλλάζει και μήνες που έχουν περάσει${laterChange(key, w.from) ? ` και αντικαθιστά την αλλαγή από ${M.monthLabel(laterChange(key, w.from))}` : ''}. Μπορείς να το αναιρέσεις.</p>` : ''}
    <p class="wi-eff">Για μοίρασμα στο τέλος του ${year}: <b class="${f0 < 0 ? 'neg' : ''}">${money(f0, true)}</b>${changed ? ` → <b class="${f1 < 0 ? 'neg' : 'pos'}">${money(f1, true)}</b>` : ''}</p>
    <div class="row-btns">${changed ? `<button class="btn primary grow" data-action="whatif-keep">Κράτα ${money(val, true)}/μήνα από ${M.monthLabel(w.from)}</button><button class="btn" data-action="whatif-reset">Άκυρο</button>` : '<small class="muted">Σύρε ή γράψε ποσό για να δεις την εκτίμηση. Δεν αλλάζει τίποτα μέχρι να πατήσεις «Κράτα».</small>'}</div>
  </section>`;
}

function laterChange(key, from) {
  const obj = key.startsWith('src:') ? srcById(key.slice(4)) : envById(key);
  const p = (obj && obj.plan) || [];
  const later = p.find((x) => x.from > from);
  return later ? later.from : null;
}

function viewEnvPage() {
  if (ui.page.type === 'src') return viewSrcPage();
  if (ui.page.type === 'actuals') return viewActuals();
  const env = envById(ui.page.id);
  if (!env) { ui.page = null; return viewYear(); }
  const curr = CURR(), year = ui.month.slice(0, 4);
  const now = M.balancesAt(state, curr, curr).env[env.id] ?? 0;
  const alloc = M.allocFor(env, curr);
  const bill = M.billStatus(state, env, curr, curr);
  const avg = M.avgSpend(state, env, curr);
  const everyTxt = (b) => (b.every === 12 ? `τον ${MONTH_SHORT(b.month)} κάθε χρόνο` : `κάθε ${b.every} μήνες (από ${MONTH_SHORT(b.month)})`);
  return `
  <button class="back" data-action="back">‹ Έτος</button>
  <section class="card">
    <h2>${esc(env.name)} <small>${esc(env.group)}</small></h2>
    <div class="hero-row"><div><span class="lbl">Στον φάκελο τώρα</span><b class="${now < 0 ? 'neg' : ''}">${money(now)}</b></div>
      <div><span class="lbl">Ποσό/μήνα</span><b>${money(alloc, true)}</b></div></div>
    <p class="muted small">${M.forecastType(env) === 'save' ? `Κουμπαράς: μαζεύεις ${money(alloc, true)}/μήνα${env.bill ? ` και πληρώνεις ${money(env.bill.amount, true)} ${everyTxt(env.bill)}` : ''}.` : 'Κάθε μήνα: αναμενόμενο έξοδο = ποσό/μήνα.'}${avg != null ? ` Μέσος όρος κλειστών μηνών: ${money(avg, true)}.` : ''}
    ${bill ? `<br>📅 ${money(bill.amount, true)} τον ${M.monthLabel(bill.due)}: ${bill.ok ? '✓ φτάνουν όσα μαζεύεις' : `θα λείπουν ${money(bill.shortfall, true)}`}` : ''}</p>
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
  return `<div class="em head"><span>Μήνας</span><span>Μπαίνουν</span><span>Έξοδα</span><span>Στον φάκελο</span></div>` +
    row.cells.map((c) => `<button class="em ${c.state}${c.m === curr ? ' now' : ''}" data-action="open-cell" data-id="${env.id}" data-m="${c.m}">
      <span>${c.state === 'past' ? '🔒' : ''}${M.monthShort(c.m)}${c.payment ? ' 📅' : ''}</span><span>${euro(c.alloc)}</span><span>${euro(c.spent)}</span><b class="${c.end < 0 ? 'neg' : ''}">${euro(c.end)}</b></button>`).join('');
}

const MONTH_ACC = ['Ιανουάριο', 'Φεβρουάριο', 'Μάρτιο', 'Απρίλιο', 'Μάιο', 'Ιούνιο', 'Ιούλιο', 'Αύγουστο', 'Σεπτέμβριο', 'Οκτώβριο', 'Νοέμβριο', 'Δεκέμβριο'];
const accOf = (m) => MONTH_ACC[Number(m.slice(5, 7)) - 1];

/** Ο τρόπος πληρωμής που χρησιμοποιήθηκε τελευταία σε αυτή την κατηγορία. */
function lastAccount(envId) {
  const t = state.tx.filter((x) => x.kind === 'expense' && x.env === envId && x.account && !x.bulk)
    .sort((a, b) => (b.created || 0) - (a.created || 0))[0];
  return (t && t.account) || envById(envId)?.account || state.accounts[0];
}
function lastAmount(envId) {
  const t = state.tx.filter((x) => x.kind === 'expense' && x.env === envId && !x.bulk)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0))[0];
  return t ? t.amount : 0;
}
function refreshCell() {
  if (ui.sheet && ui.sheet.type === 'cell' && !$('#sheet').hidden) cellSheet(ui.sheet.envId, ui.sheet.m);
}

/** Το κελί ως φάκελος: πόσα μένουν, τι μπήκε, τι πλήρωσες, και πεδίο για νέα πληρωμή. */
function cellSheet(envId, m) {
  const env = envById(envId), curr = CURR();
  const row = M.yearGrid(state, m.slice(0, 4), curr).rows.find((r) => r.env.id === envId);
  if (!row) return;
  const ci = Number(m.slice(5, 7)) - 1, c = row.cells[ci];
  const start = ci > 0 ? row.cells[ci - 1].end : M.balancesAt(state, M.monthAdd(m, -1), curr).env[envId] ?? 0;
  const closed = c.state === 'past', save = row.type === 'save';
  const future = !closed && m > curr, current = !closed && m === curr;
  const avail = start + c.alloc + c.moves;
  const nowLeft = avail - c.actual;

  // Το μεγάλο νούμερο: η ερώτηση «πόσα έχει ο φάκελος;»
  let label, big, note = '';
  if (closed) {
    label = 'Έμειναν στον φάκελο'; big = c.end;
    note = `${c.end >= 0 ? `Τα ${money(c.end)} πάνε` : `Τα ${money(-c.end)} που λείπουν μεταφέρονται`} στον ${accOf(M.monthAdd(m, 1))}. Ο μήνας είναι κλειστός: μετράνε μόνο τα πραγματικά.`;
  } else if (save) {
    const due = c.expected > c.actual;
    label = due ? 'Μένουν μετά την πληρωμή' : c.actual > 0 ? 'Μένουν στον φάκελο' : 'Στον φάκελο στο τέλος του μήνα';
    big = c.end;
    if (c.expected > 0 || c.actual > 0) note = c.end >= 0 ? '✓ Φτάνουν όσα μαζεύεις.' : `⚠ Λείπουν ${money(-c.end)}. Μάζευε περισσότερα ή μετέφερε από άλλον φάκελο.`;
    const b = M.billStatus(state, env, m, curr);
    if (b && b.due !== m) note += ` Επόμενη πληρωμή ${money(b.amount, true)} τον ${accOf(b.due)} ${b.due.slice(0, 4)}: ${b.ok ? 'φτάνουν' : `θα λείπουν ${money(b.shortfall, true)}`}.`;
  } else if (future) {
    label = 'Θα μείνουν στον φάκελο'; big = c.end;
    note = 'Μελλοντικός μήνας: όλα είναι εκτίμηση.';
  } else {
    label = current ? 'Μένουν να ξοδέψεις' : 'Μένουν στον φάκελο'; big = nowLeft;
    note = c.expected > 0 && c.actual > c.expected
      ? `Ξεπέρασες όσα υπολόγιζες κατά ${money(c.actual - c.expected)}.`
      : `Υπολογίζεις ${money(c.expected, true)}. Αν τα ξοδέψεις όλα, στο τέλος του μήνα μένουν ${money(c.end, true)}.`;
    if (!current) note += ' Ο μήνας δεν έχει κλείσει: όταν περάσεις όλες τις πληρωμές, κλείσ\' τον από τη μπάρα στο Έτος.';
  }

  const lines = [[save ? `Μαζεμένα ώς τον ${accOf(M.monthAdd(m, -1))}` : `Από ${accOf(M.monthAdd(m, -1))}`, start],
    [closed ? '+ Μπήκαν' : '+ Μπαίνουν τον μήνα', c.alloc]];
  if (c.moves) lines.push(['± Μεταφορές', c.moves]);
  if (closed) lines.push(['− Πλήρωσες', c.actual]);
  else if (future) { if (c.expected) lines.push([save ? '− Πληρωμή (υπολογίζεις)' : '− Υπολογίζεις να ξοδέψεις', c.expected]); }
  else {
    lines.push([c.actual ? '− Πλήρωσες μέχρι τώρα' : '− Πλήρωσες', c.actual]);
    if (save && c.expected > c.actual) lines.push(['− Πληρωμή που απομένει', c.expected - c.actual]);
  }
  const shownSpent = closed ? c.actual : save || future ? c.spent : c.actual;
  const pct = avail > 0 ? Math.min(100, (shownSpent / avail) * 100) : shownSpent > 0 ? 100 : 0;

  // Πληρωμές του μήνα
  const txs = state.tx.filter((t) => M.ym(t.date) === m && (t.env === envId || t.from === envId || t.to === envId))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));
  const dShort = (d) => new Date(d + 'T12:00').toLocaleDateString('el-GR', { day: 'numeric', month: 'short' });
  const payRows = txs.map((t) => {
    const move = t.kind === 'move';
    const amt = move ? (t.to === envId ? '+' : '−') + money(t.amount) : '−' + money(t.amount);
    const sub = move ? `⇄ ${esc(envName(t.from))} → ${esc(envName(t.to))}` : esc([t.account, t.bulk ? 'σύνολο μήνα' : t.note].filter(Boolean).join(' · '));
    return `<div class="pay-row"><button class="pay-edit" data-action="edit-tx" data-id="${t.id}"><span><b>${dShort(t.date)}</b><small>${sub || '&nbsp;'}</small></span></button>
      <b class="pay-amt">${amt}</b>${move ? '' : `<button class="x" data-action="cell-del" data-id="${t.id}" aria-label="Διαγραφή πληρωμής">✕</button>`}</div>`;
  }).join('');

  // Γρήγορα ποσά
  const qk = [];
  const remaining = c.expected - c.actual;
  if (!closed && remaining > 0) qk.push([remaining, c.actual ? 'όσα υπολείπονται' : save ? 'η πληρωμή' : 'όσο υπολογίζεις']);
  const la = lastAmount(envId);
  if (la && la !== remaining) qk.push([la, 'ίδιο με την τελευταία']);
  const acc = lastAccount(envId);
  const num = (x) => (x / 100).toFixed(2).replace('.', ',');
  const override = env.expect && env.expect[m] != null;

  openSheet(`
  <div class="form cellv">
    <h2>${closed ? '🔒 ' : ''}${esc(env.name)} · ${M.monthLabel(m, true)}</h2>
    <div class="env-big"><span class="lbl">${label}</span><b class="${big < 0 ? 'neg' : ''}">${money(big)}</b></div>
    <div class="bar"><i style="width:${pct}%" class="${big < 0 ? 'over' : pct > 85 ? 'hi' : ''}"></i></div>
    <div class="flow">${lines.map(([l, v]) => `<span>${l}</span><b>${money(v)}</b>`).join('')}</div>
    ${note ? `<p class="cell-note">${note}</p>` : ''}
    ${m <= curr ? `
    <form data-form="cell-pay" class="pay-inline" data-id="${envId}" data-m="${m}">
      <div class="row"><input name="amount" inputmode="decimal" enterkeyhint="done" placeholder="Ποσό €" autocomplete="off" aria-label="Ποσό πληρωμής"><button class="btn primary">Πρόσθεσε</button></div>
      <p class="err" hidden></p>
      <div class="chips">${state.accounts.map((a) => `<label class="chip"><input type="radio" name="account" value="${esc(a)}" ${a === acc ? 'checked' : ''}><span>${esc(a)}</span></label>`).join('')}</div>
      ${qk.length ? `<div class="qk">${qk.map(([v, l]) => `<button type="button" data-action="qk" data-v="${v}">${money(v)} <small>(${l})</small></button>`).join('')}</div>` : ''}
      <button type="button" class="link small" data-action="cell-pay-more" data-id="${envId}" data-m="${m}">${m === curr ? 'Σήμερα' : `${dShort(M.monthEndDate(m, M.todayISO()))}`} · αλλαγή ημερομηνίας ή σημείωση</button>
    </form>` : '<p class="cell-note">Τις πληρωμές τις περνάς όταν έρθει ο μήνας. Για να αλλάξεις αυτό που υπολογίζεις, άνοιξε το «Άλλαξε το ποσό» πιο κάτω.</p>'}
    ${payRows ? `<div class="pays"><small class="muted">Πληρωμές ${M.monthLabel(m)}</small>${payRows}</div>` : ''}
    <details class="more-amt"><summary>Άλλαξε το ποσό του φακέλου (${money(c.alloc, true)}/μήνα${save && c.expected ? ` · πληρωμή ${money(c.expected, true)}` : ''})</summary>
    ${closed ? '' : save ? `
      <form data-form="cell-expect" class="form alloc" data-id="${envId}" data-m="${m}">
        <label>Πληρωμή ${M.monthLabel(m)} που υπολογίζεις (€)<input name="amount" inputmode="decimal" value="${num(c.expected)}"></label>
        ${override ? `<button type="button" class="link" data-action="expect-reset" data-id="${envId}" data-m="${m}">Επαναφορά στον κανόνα πληρωμών</button>` : ''}
        <p class="err" hidden></p>
        <div class="row-btns"><button class="btn grow">Αποθήκευση πληρωμής</button></div>
      </form>` : `
      <form data-form="cell-plan" class="form alloc" data-id="${envId}" data-m="${m}">
        <label>Μπαίνουν στον φάκελο (€)<input name="amount" inputmode="decimal" value="${num(c.expected)}"></label>
        <div class="seg scope">
          <label><input type="radio" name="scope" value="only" checked><span>Μόνο ${M.monthShort(m)}</span></label>
          <label><input type="radio" name="scope" value="from"><span>Από ${M.monthShort(m)} και μετά</span></label>
        </div>
        <p class="err" hidden></p>
        <div class="row-btns"><button class="btn grow">Αποθήκευση</button></div>
      </form>`}
    ${save || closed ? `
      <form data-form="cell-alloc" class="form alloc" data-id="${envId}" data-m="${m}">
        <label>${save ? 'Μαζεύω/μήνα' : 'Μπαίνουν στον φάκελο'} από ${M.monthLabel(m)} και μετά (€)<input name="amount" inputmode="decimal" value="${num(M.allocFor(env, m))}"></label>
        <p class="err" hidden></p>
        <div class="row-btns"><button class="btn grow">Αλλαγή ποσού</button></div>
      </form>` : ''}
    </details>
  </div>`);
  ui.sheet = { type: 'cell', envId, m };
}

/* ---------- Μήνας ---------- */
function viewHome() {
  const curr = CURR();
  const s = M.monthSummary(state, ui.month, curr);
  const drafts = M.autopayDrafts(state, ui.month, M.todayISO());
  const bills = activeEnvs().map((e) => ({ e, b: M.billStatus(state, e, ui.month, curr) })).filter((x) => x.b);
  const lateBills = bills.filter((x) => !x.b.ok);
  const firstTx = Math.min(...state.tx.map((t) => t.created || Date.now()));
  const needBackup = state.tx.length > 0 && Date.now() - (state.settings.lastBackup || firstTx) > (state.settings.lastBackup ? 30 : 7) * 864e5;
  const income = s.closed ? s.income : s.gridIncome;
  const saved = s.closed ? s.income - s.spent : s.gridIncome - s.gridSpent;

  const welcome = state.tx.length === 0 ? `<section class="card banner"><h2>Καλώς ήρθες 👋</h2>
    <p>1. Στο <b>Έτος → ✎ Αρχικοποίηση</b> γράψε πόσα υπολογίζεις τον μήνα για κάθε κατηγορία και για τα έσοδα. Αν έχεις αρχείο ρυθμίσεων (.json), φόρτωσέ το από <b>Ρυθμίσεις → Επαναφορά</b>.<br>
    2. Κάθε φορά που πληρώνεις, + και γράψε π.χ. «βενζίνη 40».<br>
    3. Όταν τελειώνει ένας μήνας, σύρε τη μπάρα <b>Κλειστοί μήνες</b>.</p></section>` : '';
  return `
  ${welcome}
  ${needBackup ? `<button class="banner warn" data-action="backup">💾 Δεν έχεις κρατήσει αντίγραφο τον τελευταίο μήνα. Πάτα για backup.</button>` : ''}
  <p class="state-chip ${s.closed ? 'closed' : 'open'}">${s.closed ? '🔒 Κλειστός μήνας: μόνο πραγματικά' : '✎ Ανοιχτός μήνας: τα αναμενόμενα βγαίνουν από την αρχικοποίηση'}</p>
  ${ui.month <= curr && ui.month >= state.settings.startMonth ? `<button class="btn primary wide" data-action="open-actuals" data-m="${ui.month}">✎ Πέρασε τα πραγματικά ${M.monthLabel(ui.month, true)}</button>` : ''}
  <section class="card hero">
    <div class="hero-row">
      <div><span class="lbl">Έσοδα μήνα</span><b>${money(income)}</b>${!s.closed && !s.income && income ? '<em>αναμενόμενα</em>' : ''}</div>
      <div><span class="lbl">Πλήρωσες</span><b>${money(s.spent)}</b>${!s.closed ? `<em>αναμενόμενα ${money(s.gridSpent, true)}</em>` : ''}</div>
    </div>
    ${income ? meter(s.spent, income, `Πλήρωσες το ${Math.round((s.spent / income) * 100)}% των εσόδων`) : ''}
    <div class="hero-row small">
      <div><span class="lbl">Αποταμίευση${s.closed ? '' : ' (εκτίμηση)'}</span><b class="${saved < 0 ? 'neg' : 'pos'}">${money(saved)}</b></div>
      <div><span class="lbl">Για μοίρασμα</span><b class="${s.free < 0 ? 'neg' : ''}">${money(s.free)}</b></div>
    </div>
  </section>

  ${drafts.length ? `<button class="banner" data-action="autopay">⚡ ${drafts.length} πάγια του μήνα δεν έχουν περαστεί (${money(drafts.reduce((a, d) => a + d.amount, 0))}). Πάτα για καταχώριση.</button>` : ''}
  ${s.negatives.length ? `<div class="banner bad">🔴 Λείπουν χρήματα από φακέλους: ${s.negatives.map((x) => `${esc(x.env.name)} ${money(x.end, true)}`).join(', ')}.</div>` : ''}
  ${lateBills.map(({ e, b }) => `<div class="banner warn">⏰ ${esc(e.name)}: ${money(b.amount, true)} τον ${M.monthLabel(b.due)}. Θα λείπουν ${money(b.shortfall, true)}.${b.suggested ? ` Βάλε ${money(b.suggested, true)}/μήνα.` : ''}</div>`).join('')}

  ${s.groups.map((g) => `
    <section class="card">
      <header class="grp"><h2>${esc(g.name)}</h2><span>${money(g.spent, true)}${income > 0 && g.spent > 0 ? ` · ${Math.round((g.spent / income) * 100)}%` : ''}</span></header>
      ${g.items.map((x) => envRow(x, income)).join('')}
    </section>`).join('')}

  <section class="card">
    <header class="grp"><h2>Τελευταίοι 6 μήνες</h2></header>
    ${chart(M.history(state, ui.month, 6))}
  </section>`;
}

function envRow(x, base) {
  const save = M.forecastType(x.env) === 'save';
  const b = M.billStatus(state, x.env, ui.month, CURR());
  const target = save ? Math.max(x.expected, 1) : Math.max(x.expected, 1);
  const pct = Math.min(100, (x.spent / target) * 100);
  return `<button class="env" data-action="env-detail" data-id="${x.env.id}">
    <div class="env-top"><span>${esc(x.env.name)}${x.env.autopay ? ' <i title="πάγιο">⚡</i>' : ''}${save ? ' <i title="κουμπαράς">📅</i>' : ''}</span>
      <b>${money(x.spent)}${base > 0 && x.spent > 0 ? `<small class="pc">${Math.round((x.spent / base) * 100)}% εσόδων</small>` : ''}</b></div>
    <div class="bar"><i style="width:${pct}%" class="${x.expected > 0 && x.spent > x.expected ? 'over' : pct > 85 ? 'hi' : ''}"></i></div>
    <div class="env-sub">${save ? `μαζεύεις +${money(x.alloc, true)}/μήνα${x.expected ? ` · πληρωμή ${money(x.expected, true)}` : ''}` : `από ${money(x.expected, true)} αναμενόμενα`} · στον φάκελο <b class="${x.end < 0 ? 'neg' : ''}">${money(x.end, true)}</b>${b && b.due !== ui.month ? ` · ${b.ok ? '✓' : '⚠'} ${money(b.amount, true)} ${M.monthShort(b.due)}` : ''}</div>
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

/* ---------- Πραγματικά μήνα (μαζική καταχώριση) ---------- */
function actSummary(inc, exp) {
  const left = inc - exp;
  return `<div><span>Έσοδα</span><b>${money(inc, true)}</b></div><div><span>Έξοδα${inc > 0 ? ` · ${Math.round((exp / inc) * 100)}%` : ''}</span><b>${money(exp, true)}</b></div><div><span>Αποταμίευση</span><b class="${left < 0 ? 'neg' : 'pos'}">${money(left, true)}</b></div>`;
}

function viewActuals() {
  const m = ui.page.m, curr = CURR(), year = m.slice(0, 4);
  const tots = M.monthTotals(state, m);
  const envs = activeEnvs();
  const closedN = M.closedCount(state, year), mi = Number(m.slice(5, 7));
  const zero = { total: 0, bulk: 0, detail: 0 };
  let incSum = 0, expSum = 0;
  const row = (kind, id, name, expected, cur) => {
    if (kind === 'inc') incSum += cur.total; else expSum += cur.total;
    return `<div class="ir">
      <div class="ir-top"><span class="ir-name plain">${esc(name)}</span><span class="ir-exp">αναμ. ${euro(expected)}</span>
        <input name="${kind}_${id}" inputmode="decimal" value="${cur.total ? numIn(cur.total) : ''}" placeholder="${numIn(expected)}" class="ir-amt" data-action="act-amt" data-kind="${kind}" data-exp="${expected}" data-cur="${cur.total}" aria-label="${esc(name)}: πραγματικό ποσό μήνα"><span class="eur">€</span></div>
      ${cur.detail ? `<small class="muted">Μέσα σε αυτό: ${money(cur.detail)} από κινήσεις που πέρασες μία-μία.</small>` : ''}
      <p class="err" hidden></p>
    </div>`;
  };
  const groupsHtml = groupsOf(envs).map((g) => `
    <section class="card">
      <header class="grp"><h2>${esc(g)}</h2></header>
      ${envs.filter((e) => e.group === g).map((e) => row('env', e.id, e.name, M.expectedFor(e, m), tots.env[e.id] || zero)).join('')}
    </section>`).join('');
  const incomeHtml = state.sources.map((src) => row('inc', src.id, src.name, M.sourceExpected(src, m), tots.src[src.id] || zero)).join('');
  return `
  <button class="back" data-action="back">‹ Πίσω</button>
  <section class="card">
    <h2>Πραγματικά · ${M.monthLabel(m, true)}</h2>
    <p class="muted small">Γράψε για κάθε κατηγορία <b>πόσα πλήρωσες συνολικά</b> τον μήνα. Στο γκρι φαίνεται η αρχικοποίηση. Κενό πεδίο = δεν αλλάζει. Όσα έχεις περάσει μία-μία μετράνε μέσα στο σύνολο.</p>
    <div class="init-sum" id="act-sum">${actSummary(incSum, expSum)}</div>
    <div class="row-btns"><button type="button" class="btn grow" data-action="fill-expected">Γέμισε τα κενά με τα αναμενόμενα</button></div>
  </section>
  <form data-form="actuals" data-m="${m}" class="init">
    ${groupsHtml}
    <section class="card inc-card">
      <header class="grp"><h2>Έσοδα</h2></header>
      ${incomeHtml}
    </section>
    ${closedN < mi ? `<label class="check close-check"><input type="checkbox" name="close" ${m < curr ? 'checked' : ''}> 🔒 Κλείσε ${closeLabel(mi)} ${year} μετά την αποθήκευση</label>` : `<p class="muted small">🔒 Ο μήνας είναι ήδη κλειστός· τα ποσά που γράφεις εδώ είναι τα πραγματικά του.</p>`}
    <div class="row-btns"><button class="btn primary grow">Αποθήκευση πραγματικών</button></div>
  </form>`;
}

function recalcActuals(form) {
  let inc = 0, exp = 0;
  form.querySelectorAll('input[data-action=act-amt]').forEach((i) => {
    const v = i.value.trim() === '' ? Number(i.dataset.cur) : M.toCents(i.value);
    if (Number.isNaN(v)) return;
    if (i.dataset.kind === 'inc') inc += v; else exp += v;
  });
  $('#act-sum').innerHTML = actSummary(inc, exp);
}

function goActuals(delta) {
  const go = () => {
    const nm = M.monthAdd(ui.page.m, delta);
    if (nm > CURR()) return toast('Τα πραγματικά περνιούνται για μήνες που έχουν έρθει');
    if (nm < state.settings.startMonth) return toast('Η εφαρμογή ξεκινά από ' + M.monthLabel(state.settings.startMonth, true));
    ui.page.m = nm; ui.month = nm; ui.dirty = false;
    render(); window.scrollTo(0, 0);
  };
  if (ui.dirty) confirmSheet('Δεν αποθήκευσες τα ποσά αυτού του μήνα. Να αλλάξω μήνα χωρίς αποθήκευση;', 'Αλλαγή μήνα', go);
  else go();
}

/* ---------- Αρχικοποίηση (καρτέλα Φάκελοι) ---------- */
const initStart = (year) => (`${year}-01` < state.settings.startMonth ? state.settings.startMonth : `${year}-01`);
const numIn = (c) => (c % 100 ? (c / 100).toFixed(2).replace('.', ',') : String(c / 100));

function initSummary(income, alloc) {
  const left = income - alloc;
  return `<div><span>Έσοδα/μήνα</span><b>${money(income, true)}</b></div><div><span>Μοιράζω/μήνα</span><b>${money(alloc, true)}</b></div><div><span>Περισσεύουν</span><b class="${left < 0 ? 'neg' : 'pos'}">${money(left, true)}</b></div>`;
}

function viewEnv() {
  const year = ui.month.slice(0, 4), y0 = initStart(year);
  const envs = activeEnvs();
  const monthOpts = (sel) => Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${sel === i + 1 ? 'selected' : ''}>${MONTH_SHORT(i + 1)}</option>`).join('');
  const everyOpts = (sel) => [[12, 'κάθε χρόνο'], [6, 'κάθε 6 μήνες'], [3, 'κάθε 3 μήνες'], [1, 'κάθε μήνα']].map(([v, l]) => `<option value="${v}" ${sel === v ? 'selected' : ''}>${l}</option>`).join('');
  const archived = state.envelopes.filter((e) => e.archivedFrom && e.archivedFrom <= ui.month);
  const totalAlloc = envs.reduce((a, e) => a + M.allocFor(e, y0), 0);
  const totalInc = M.expectedIncomeFor(state, y0);
  return `
  <section class="card">
    <h2>Αρχικοποίηση ${year}</h2>
    <p class="muted small">Γράψε πόσα υπολογίζεις τον μήνα. <b>Κάθε μήνα</b>: χαλάς όσα βάζεις (π.χ. Super Market 600). <b>Κουμπαράς</b>: μαζεύεις κάθε μήνα και πληρώνεις σε συγκεκριμένους μήνες (π.χ. ασφάλεια 50/μήνα, πληρωμή 270 κάθε 6 μήνες).</p>
    <div class="init-sum" id="init-sum">${initSummary(totalInc, totalAlloc)}</div>
  </section>
  <form data-form="init" data-year="${year}" class="init">
  ${groupsOf(envs).map((g) => `
    <section class="card">
      <header class="grp"><h2>${esc(g)}</h2></header>
      ${envs.filter((e) => e.group === g).map((e) => {
        const t = M.forecastType(e);
        return `<div class="ir">
          <div class="ir-top"><button type="button" class="ir-name" data-action="edit-env" data-id="${e.id}">${esc(e.name)}</button>
            <select name="t_${e.id}" data-action="init-type" aria-label="Είδος ${esc(e.name)}"><option value="avg" ${t === 'avg' ? 'selected' : ''}>Κάθε μήνα</option><option value="save" ${t === 'save' ? 'selected' : ''}>Κουμπαράς</option></select>
            <input name="a_${e.id}" inputmode="decimal" value="${numIn(M.allocFor(e, y0))}" class="ir-amt" data-action="init-amt" data-kind="alloc" aria-label="Ποσό/μήνα ${esc(e.name)}"><span class="eur">€</span></div>
          <div class="ir-bill" ${t === 'save' ? '' : 'hidden'}>Πληρωμή <input name="b_${e.id}" inputmode="decimal" value="${e.bill ? numIn(e.bill.amount) : ''}" placeholder="0" aria-label="Ποσό πληρωμής"> € <select name="bm_${e.id}" aria-label="Μήνας πληρωμής">${monthOpts(e.bill?.month || 1)}</select> <select name="be_${e.id}" aria-label="Συχνότητα">${everyOpts(e.bill?.every || 12)}</select></div>
        </div>`;
      }).join('')}
    </section>`).join('')}
    <section class="card inc-card">
      <header class="grp"><h2>Έσοδα</h2></header>
      ${state.sources.map((s) => `<div class="ir"><div class="ir-top"><button type="button" class="ir-name" data-action="edit-src" data-id="${s.id}">${esc(s.name)}</button>
        <input name="e_${s.id}" inputmode="decimal" value="${numIn(M.sourceExpected(s, y0))}" class="ir-amt" data-action="init-amt" data-kind="income" aria-label="Αναμενόμενο ${esc(s.name)}"><span class="eur">€</span></div></div>`).join('')}
    </section>
    <p class="muted small">Τα ποσά ισχύουν από ${M.monthLabel(y0, true)} για όλη τη χρονιά. Για αλλαγή σε έναν μήνα, πάτα το κελί στο «Έτος».</p>
    <div class="row-btns"><button class="btn primary grow">Αποθήκευση αρχικοποίησης ${year}</button></div>
  </form>
  <div class="row-btns"><button class="btn" data-action="new-env">+ Κατηγορία</button><button class="btn" data-action="new-src">+ Πηγή εσόδων</button><button class="btn" data-action="move">⇄ Μεταφορά</button></div>
  ${archived.length ? `<details class="card"><summary>Αρχειοθετημένες (${archived.length})</summary>${archived.map((e) => `<button class="tx" data-action="edit-env" data-id="${e.id}"><span>${esc(e.name)}</span><span>${money(M.balancesAt(state, ui.month, CURR()).env[e.id] ?? 0)}</span></button>`).join('')}</details>` : ''}`;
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
  const fixed = ui.returnTo;
  openSheet(`
  <form data-form="tx" class="form" data-id="${t.id || ''}">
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
      <button class="btn primary grow">${isNew ? 'Καταχώριση' : 'Αποθήκευση'}</button>
    </div>
  </form>`);
  ui.sheet = { type: 'tx', t };
}

function defaultDate() {
  const today = M.todayISO();
  if (ui.tab === 'year' || ui.tab === 'env' || ui.page) return today; // στο «Έτος» ο μήνας δεν είναι επιλογή ημερομηνίας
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
    ${isNew ? '' : `<p class="muted">Στον φάκελο ${M.monthLabel(ui.month)}: <b class="${bal < 0 ? 'neg' : ''}">${money(bal)}</b> · <button type="button" class="link" data-action="filter-env" data-id="${e.id}">δες κινήσεις</button></p>`}
    <label>Όνομα<input name="name" value="${esc(e.name)}" required ${isNew ? 'autofocus' : ''}></label>
    <label>Ομάδα<input name="group" list="groups" value="${esc(e.group)}" required><datalist id="groups">${groupsOf(state.envelopes).map((g) => `<option value="${esc(g)}">`).join('')}</datalist></label>
    <div class="two">
      <label>Ποσό/μήνα (€)<input name="monthly" inputmode="decimal" value="${num(amt)}"></label>
      <label>Ήδη στον φάκελο στην αρχή (€)<input name="opening" inputmode="decimal" value="${num(e.opening || 0)}"></label>
    </div>
    ${isNew ? '' : `<small class="muted">Αλλαγή στο ποσό ισχύει από ${M.monthLabel(ui.month)} και μετά. Οι προηγούμενοι μήνες μένουν όπως ήταν.</small>`}
    <label>Λέξεις-κλειδιά για γρήγορη καταχώριση<input name="keywords" value="${esc(e.keywords || '')}" placeholder="π.χ. δεη, ρευμα"></label>
    <label class="check"><input type="checkbox" name="autopay" ${e.autopay ? 'checked' : ''}> ⚡ Πάγιο: πέρασε το ποσό ως έξοδο κάθε μήνα με ένα πάτημα</label>
    <label>Είδος κατηγορίας<select name="forecast">
      <option value="avg" ${M.forecastType(e) === 'avg' ? 'selected' : ''}>Κάθε μήνα (χαλάω όσα βάζω)</option>
      <option value="save" ${M.forecastType(e) === 'save' ? 'selected' : ''}>Κουμπαράς (μαζεύω και πληρώνω σε συγκεκριμένους μήνες)</option>
    </select></label>
    <fieldset><legend>📅 Πληρωμή κουμπαρά (προαιρετικό)</legend>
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
    if (old.id) Object.assign(state.tx.find((x) => x.id === old.id), t, { env: t.env, source: t.source, from: t.from, to: t.to });
    else state.tx.push({ id: M.uid(), created: Date.now(), ...t });
    if (ui.tab !== 'year') ui.month = M.ym(t.date);
    closeSheet();
    await commit(old.id ? 'Αποθηκεύτηκε' : `Καταχωρίστηκε ${money(amount)}`);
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

  if (type === 'cell-pay') {
    const amount = M.toCents(fd.get('amount') || '');
    if (!(amount > 0)) return showErr(form, 'Γράψε ποσό, π.χ. 45,80');
    const envId = form.dataset.id, m = form.dataset.m;
    const t = { id: M.uid(), created: Date.now(), kind: 'expense', env: envId, amount,
      date: m === CURR() ? M.todayISO() : M.monthEndDate(m, M.todayISO()), account: fd.get('account') || null, note: '' };
    state.tx.push(t);
    ui.undo = () => { state.tx = state.tx.filter((x) => x.id !== t.id); commit('Αναιρέθηκε').then(refreshCell); };
    await commit();
    cellSheet(envId, m);
    toast(`Προστέθηκαν ${money(amount)}`, 'Αναίρεση');
    return;
  }

  if (type === 'cell-alloc' || type === 'cell-plan' || type === 'cell-expect') {
    const amount = M.toCents(fd.get('amount') || 0);
    if (Number.isNaN(amount) || amount < 0) return showErr(form, 'Μη έγκυρο ποσό.');
    const env = envById(form.dataset.id), m = form.dataset.m;
    const undo = snapshot();
    let msg;
    if (type === 'cell-expect') {
      env.expect = env.expect || {};
      env.expect[m] = amount;
      msg = `Αναμενόμενη πληρωμή ${M.monthLabel(m)}: ${money(amount)}`;
    } else if (type === 'cell-plan' && fd.get('scope') === 'only') {
      if (env.expect) delete env.expect[m];
      M.setPlanOnly(env, m, amount);
      msg = `${env.name}: ${money(amount)} μόνο τον ${M.monthLabel(m)}`;
    } else {
      if (type === 'cell-plan' && env.expect) delete env.expect[m];
      M.setPlanAmount(env, m, amount);
      msg = `${env.name}: ${money(amount)}/μήνα από ${M.monthLabel(m)}`;
    }
    ui.undo = undo;
    closeSheet();
    await commit();
    toast(msg, 'Αναίρεση');
    setTimeout(() => cellSheet(env.id, m), 250);
    return;
  }

  if (type === 'actuals') {
    const m = form.dataset.m, year = m.slice(0, 4), mi = Number(m.slice(5, 7));
    const vals = { env: {}, src: {} };
    let bad = null;
    form.querySelectorAll('.ir .err').forEach((p) => (p.hidden = true));
    form.querySelectorAll('input[data-action=act-amt]').forEach((i) => {
      if (i.value.trim() === '') return;
      const v = M.toCents(i.value);
      if (Number.isNaN(v) || v < 0) { bad = bad || i; const er = i.closest('.ir').querySelector('.err'); er.textContent = 'Μη έγκυρο ποσό.'; er.hidden = false; return; }
      const id = i.name.slice(i.name.indexOf('_') + 1);
      vals[i.dataset.kind === 'inc' ? 'src' : 'env'][id] = v;
    });
    if (bad) { bad.focus(); return; }
    const undo = snapshotAll();
    const r = M.applyMonthActuals(state, m, vals, M.monthEndDate(m, M.todayISO()));
    if (r.errors.length) {
      for (const e of r.errors) {
        const i = form.querySelector(`input[name="${e.bag === 'src' ? 'inc' : 'env'}_${e.id}"]`);
        if (!i) continue;
        const er = i.closest('.ir').querySelector('.err');
        er.textContent = e.reason === 'below-detail' ? `Έχεις ήδη περάσει ${money(e.detail)} μία-μία: το σύνολο δεν μπορεί να είναι μικρότερο.` : 'Μη έγκυρο ποσό.';
        er.hidden = false;
      }
      form.querySelector('.err:not([hidden])').closest('.ir').scrollIntoView({ block: 'center' });
      return;
    }
    let closedMsg = '';
    if (fd.get('close') === 'on') {
      const n = Math.max(M.closedCount(state, year), mi);
      state.settings.closed = { ...(state.settings.closed || {}), [year]: n };
      closedMsg = ` · 🔒 ${closeLabel(n)}`;
    }
    if (!r.changed && !closedMsg) return toast('Δεν άλλαξε κάτι');
    ui.undo = undo; ui.dirty = false;
    const from = ui.page.from;
    ui.page = null; ui.tab = from || 'home'; ui.month = m;
    await commit();
    window.scrollTo(0, 0);
    toast(`Πραγματικά ${M.monthLabel(m)}: ${r.changed} ${r.changed === 1 ? 'αλλαγή' : 'αλλαγές'}${closedMsg}`, 'Αναίρεση');
    return;
  }

  if (type === 'init') {
    const year = form.dataset.year, y0 = initStart(year);
    const undo = snapshot();
    let changed = 0;
    for (const e of activeEnvs()) {
      const amt = M.toCents(fd.get('a_' + e.id) || 0);
      if (Number.isNaN(amt) || amt < 0) return toast(`Μη έγκυρο ποσό: ${e.name}`);
      const t = fd.get('t_' + e.id);
      if (t && t !== M.forecastType(e)) { e.forecast = t; changed++; }
      if (amt !== M.allocFor(e, y0)) { M.setPlanAmount(e, y0, amt); changed++; }
      if (t === 'save') {
        const b = M.toCents(fd.get('b_' + e.id) || 0);
        const nb = b > 0 ? { amount: b, month: Number(fd.get('bm_' + e.id)), every: Number(fd.get('be_' + e.id)) } : null;
        const ob = e.bill || null;
        if (!nb !== !ob || (nb && (nb.amount !== ob.amount || nb.month !== ob.month || nb.every !== (ob.every || 12)))) { e.bill = nb; changed++; }
      }
    }
    for (const src of state.sources) {
      const v = M.toCents(fd.get('e_' + src.id) || 0);
      if (!Number.isNaN(v) && v >= 0 && v !== M.sourceExpected(src, y0)) { M.setSourceExpected(state, src, y0, v); changed++; }
    }
    if (!changed) return toast('Δεν άλλαξε κάτι');
    ui.undo = undo;
    await commit();
    toast(`Αρχικοποίηση ${year}: ${changed} ${changed === 1 ? 'αλλαγή' : 'αλλαγές'}`, 'Αναίρεση');
    return;
  }

  if (type === 'src-exp') {
    const amount = M.toCents(fd.get('amount') || 0);
    if (Number.isNaN(amount) || amount < 0) return showErr(form, 'Μη έγκυρο ποσό.');
    const undo = snapshot();
    M.setSourceExpected(state, srcById(form.dataset.id), form.dataset.m, amount);
    ui.undo = undo;
    closeSheet();
    await commit();
    toast(`Αναμενόμενο ${money(amount)}/μήνα από ${M.monthLabel(form.dataset.m)}`, 'Αναίρεση');
    return;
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
  if (tabBtn) { ui.tab = tabBtn.dataset.tab; ui.page = null; ui.whatIf = {}; ui.dirty = false; render(); window.scrollTo(0, 0); return; }
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action, id = el.dataset.id;

  switch (a) {
    case 'prev': if (ui.page && ui.page.type === 'actuals') { goActuals(-1); break; } ui.month = M.monthAdd(ui.month, ui.tab === 'year' || ui.tab === 'env' || ui.page ? -12 : -1); render(); break;
    case 'next': if (ui.page && ui.page.type === 'actuals') { goActuals(1); break; } ui.month = M.monthAdd(ui.month, ui.tab === 'year' || ui.tab === 'env' || ui.page ? 12 : 1); render(); break;
    case 'today': ui.month = M.ym(M.todayISO()); render(); break;
    case 'open-month': ui.month = el.dataset.m; ui.tab = 'home'; ui.page = null; render(); window.scrollTo(0, 0); break;
    case 'open-env': case 'env-detail': ui.page = { type: 'env', id }; closeSheet(); render(); window.scrollTo(0, 0); break;
    case 'back': {
      const leave = () => { const from = ui.page && ui.page.from; ui.page = null; ui.whatIf = {}; ui.dirty = false; if (from) ui.tab = from; render(); window.scrollTo(0, 0); };
      if (ui.page && ui.page.type === 'actuals' && ui.dirty) confirmSheet('Δεν αποθήκευσες τα ποσά. Να φύγω χωρίς αποθήκευση;', 'Έξοδος', leave);
      else leave();
      break;
    }
    case 'open-actuals': {
      const m = el.dataset.m || ui.month;
      if (m > CURR()) { toast('Τα πραγματικά περνιούνται για μήνες που έχουν έρθει'); break; }
      ui.page = { type: 'actuals', m, from: ui.tab }; ui.month = m; ui.dirty = false;
      render(); window.scrollTo(0, 0);
      break;
    }
    case 'fill-expected': {
      const form = $('form[data-form=actuals]');
      let n = 0;
      form.querySelectorAll('input[data-action=act-amt]').forEach((i) => {
        if (i.value.trim() === '' && Number(i.dataset.exp) > 0) { i.value = numIn(Number(i.dataset.exp)); n++; }
      });
      if (n) { ui.dirty = true; recalcActuals(form); }
      toast(n ? `Συμπληρώθηκαν ${n} πεδία· άλλαξε όσα διαφέρουν` : 'Δεν υπάρχουν κενά πεδία με αναμενόμενο ποσό');
      break;
    }
    case 'open-cell': ui.returnTo = null; cellSheet(id, el.dataset.m); break;
    case 'cell-pay-more': {
      const m = el.dataset.m, f = el.closest('form');
      const typed = f ? M.toCents(f.querySelector('input[name=amount]').value || '') : NaN;
      const acc = f ? (f.querySelector('input[name=account]:checked') || {}).value : null;
      ui.returnTo = { id, m };
      txSheet({ kind: 'expense', env: id, amount: typed > 0 ? typed : 0, account: acc || lastAccount(id), date: m === CURR() ? M.todayISO() : M.monthEndDate(m, M.todayISO()) });
      break;
    }
    case 'qk': {
      const f = el.closest('form');
      f.querySelector('input[name=amount]').value = numIn(Number(el.dataset.v));
      const er = f.querySelector('.err'); if (er) er.hidden = true;
      break;
    }
    case 'cell-del': {
      const i = state.tx.findIndex((x) => x.id === id);
      if (i < 0) break;
      const [removed] = state.tx.splice(i, 1);
      ui.undo = () => { state.tx.splice(i, 0, removed); commit('Επαναφέρθηκε').then(refreshCell); };
      await commit();
      refreshCell();
      toast(`Διαγράφηκε ${money(removed.amount)}`, 'Αναίρεση');
      break;
    }
    case 'expect-reset': {
      const env = envById(id), m = el.dataset.m;
      const undo = snapshot();
      if (env.expect) delete env.expect[m];
      ui.undo = undo;
      closeSheet();
      await commit();
      toast('Επαναφορά στον κανόνα πληρωμών', 'Αναίρεση');
      setTimeout(() => cellSheet(id, m), 250);
      break;
    }
    case 'open-init': ui.tab = 'env'; ui.page = null; render(); window.scrollTo(0, 0); break;
    case 'whatif-keep': {
      const key = wiKey(), year = ui.month.slice(0, 4);
      const w = whatIfState(key, 0, year);
      if (w.amount == null) break;
      const undo = snapshot();
      if (ui.page.type === 'src') M.setSourceExpected(state, srcById(ui.page.id), w.from, w.amount);
      else M.setPlanAmount(envById(ui.page.id), w.from, w.amount);
      delete ui.whatIf[key];
      ui.undo = undo;
      await commit();
      toast(`Νέο ποσό ${money(w.amount)}/μήνα από ${M.monthLabel(w.from)}`, 'Αναίρεση');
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
    case 'edit-tx':
      if (ui.sheet && ui.sheet.type === 'cell') ui.returnTo = { id: ui.sheet.envId, m: ui.sheet.m };
      txSheet(state.tx.find((t) => t.id === id));
      break;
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
      state = M.migrate(seedState(`${M.todayISO().slice(0, 4)}-01`)); ui.month = M.ym(M.todayISO()); await commit('Νέα αρχή');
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
  if (el.dataset.action === 'close-bar') {
    const n = Number(el.value);
    $('#close-val').textContent = closeLabel(n);
    if (ev.type === 'change') {
      const year = ui.month.slice(0, 4);
      state.settings.closed = { ...(state.settings.closed || {}), [year]: n };
      commit(n ? `Κλειστοί μήνες ${year}: ${closeLabel(n)}` : `Όλοι οι μήνες του ${year} ανοιχτοί`);
    }
  }
  if (el.dataset.action === 'init-amt') {
    const form = el.closest('form');
    let inc = 0, alloc = 0;
    form.querySelectorAll('input[data-action=init-amt]').forEach((i) => {
      const v = M.toCents(i.value || 0);
      if (Number.isNaN(v)) return;
      if (i.dataset.kind === 'income') inc += v; else alloc += v;
    });
    $('#init-sum').innerHTML = initSummary(inc, alloc);
  }
  if (el.dataset.action === 'act-amt') { ui.dirty = true; recalcActuals(el.closest('form')); }
  if (el.dataset.action === 'init-type') {
    const bill = el.closest('.ir').querySelector('.ir-bill');
    if (bill) bill.hidden = el.value !== 'save';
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

/** Αντίγραφο κατηγοριών/πηγών πριν από αλλαγή ποσών, για «Αναίρεση». */
function snapshotAll() {
  const snap = JSON.stringify({ tx: state.tx, closed: state.settings.closed || {} });
  return () => { const o = JSON.parse(snap); state.tx = o.tx; state.settings.closed = o.closed; commit('Επαναφέρθηκε'); };
}

function snapshot() {
  const snap = JSON.stringify({ envelopes: state.envelopes, sources: state.sources });
  return () => { const o = JSON.parse(snap); state.envelopes = o.envelopes; state.sources = o.sources; commit('Επαναφέρθηκε'); };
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
      state = M.migrate(data); await commit('Η επαναφορά ολοκληρώθηκε');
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
document.addEventListener('input', (e) => { if (['quick', 'whatif', 'whatif-num', 'close-bar', 'init-amt', 'act-amt'].includes(e.target.dataset.action)) onInput(e); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.sheet) closeSheet(); });

init();
