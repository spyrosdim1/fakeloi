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
const RULE_OPEN = 'Ανοιχτός μήνας: μετράει ό,τι υπολογίζεις, ή ό,τι πλήρωσες αν είναι περισσότερα.';
const RULE_CLOSED = 'Κλειστός μήνας 🔒: μετράει μόνο ό,τι πλήρωσες.';
const envName = (id) => (id === FREE ? 'Αδιάθετα' : envById(id)?.name || '—');
const activeEnvs = () => state.envelopes.filter((e) => !e.archivedFrom || e.archivedFrom > ui.month).sort((a, b) => a.order - b.order);
const groupsOf = (envs) => [...new Set(envs.map((e) => e.group))];

/* ---------- Κεντρική απόδοση ---------- */
function render() {
  const yearish = (ui.tab === 'year' || ui.tab === 'env') && !ui.page;
  $('#month-label').textContent = ui.page && ui.page.type === 'actuals' ? M.monthLabel(ui.page.m, true) : ui.page ? M.monthLabel(ui.month).slice(-4) : yearish ? `${ui.tab === 'env' ? 'Φάκελοι' : 'Έτος'} ${ui.month.slice(0, 4)}` : M.monthLabel(ui.month, true);
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === ui.tab));
  const view = ui.page ? viewEnvPage : { year: viewYear, home: viewHome, tx: viewTx, env: viewEnv, more: viewMore }[ui.tab];
  $('#main').innerHTML = view();
  $('#fab').hidden = ui.tab === 'more' || (ui.tab === 'env' && !ui.page) || (ui.page && (ui.page.type === 'actuals' || ui.page.type === 'inc-year'));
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
  const v = (c) => (ui.mode === 'end' ? c.end : c.cost);
  const cls = (c) => [c.state, ui.mode === 'end' && c.end < 0 ? 'neg' : '', c.payment ? 'pay' : ''].join(' ');
  const groups = groupsOf(g.rows.map((r) => r.env));
  const isSave = (r) => r.type === 'save';
  const hasSave = g.rows.some(isSave);
  // Κουμπαράς: στα «Έξοδα» φαίνεται ό,τι μπαίνει κάθε μήνα· στους μήνες πληρωμής (κίτρινο) η πληρωμή βγαίνει από τα μαζεμένα
  const rowHtml = (r) => `<tr><td class="stick"><button data-action="open-env" data-id="${r.env.id}">${isSave(r) ? '🐷 ' : ''}${esc(r.env.name)}</button></td>${r.cells.map((c) => (c.state === 'pre' ? '<td class="pre">·</td>' : `<td class="${cls(c)}"><button data-action="open-cell" data-id="${r.env.id}" data-m="${c.m}">${euro(v(c))}</button></td>`)).join('')}</tr>`;
  const head = `<tr><th class="stick"></th>${g.months.map((m, i) => `<th class="${m === curr ? 'now' : ''}${i < closedN ? ' closed' : ''}"><button data-action="open-month" data-m="${m}">${i < closedN ? '<span class="lock">🔒</span>' : ''}${M.monthShort(m)}</button></th>`).join('')}</tr>`;
  const body = groups.map((gr) => `<tr class="gh"><td class="stick">${esc(gr)}</td><td colspan="12"></td></tr>${g.rows.filter((r) => r.env.group === gr).map(rowHtml).join('')}`).join('');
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
    <div class="cb-top"><span>🔒 Κλειστοί μήνες ${year} <button class="info" data-action="rules" data-rule="5" aria-label="Πώς δουλεύει">ⓘ</button></span><b id="close-val">${closeLabel(closedN)}</b></div>
    <input type="range" min="0" max="12" step="1" value="${closedN}" data-action="close-bar" aria-label="Κλειστοί μήνες">
    <small class="muted">${RULE_CLOSED} ${RULE_OPEN}</small>
    ${(() => {
      const next = closedN < 12 ? `${year}-${String(closedN + 1).padStart(2, '0')}` : null;
      return next && next <= curr && next >= state.settings.startMonth
        ? `<button class="btn primary wide" data-action="open-actuals" data-m="${next}">✎ Πέρασε τα πραγματικά ${M.monthLabel(next, true)}</button>` : '';
    })()}
    ${(() => {
      if (`${year}-12` < state.settings.startMonth || `${year}-01` > curr) return '';
      const miss = M.missingIncome(state, year);
      return `${miss.length ? `<p class="warn-line">⚠ Λείπουν έσοδα σε κλειστούς μήνες: ${miss.map((x) => `${esc(x.src.name)} ${monthRanges(x.months)}`).join(' · ')}. Εκεί μετράνε 0.</p>` : ''}
      <button class="btn wide" data-action="open-inc-year">✎ Πραγματικά έσοδα ${year} (όλοι οι μήνες)</button>`;
    })()}
  </section>
  <section class="card grid-card">
    <div class="gw"><table class="g">${head}${body}
      <tr class="gh"><td class="stick">Σύνολα</td><td colspan="12"></td></tr>
      ${totToggle('Έσοδα', 'income', 'toggle-inc', ui.openInc, 'inc')}
      ${ui.openInc ? g.incomeRows.map((r) => `<tr class="sub inc"><td class="stick"><button data-action="open-src-page" data-id="${r.src.id}">${esc(r.src.name)}</button></td>${r.cells.map((c) => (c.state === 'pre' ? '<td class="pre">·</td>' : `<td class="${c.state}"><button data-action="open-src" data-id="${r.src.id}" data-m="${c.m}">${euro(c.value)}</button></td>`)).join('')}</tr>`).join('') : ''}
      ${totToggle('Έξοδα', 'spent', 'toggle-exp', ui.openExp, 'exp')}
      ${ui.openExp ? g.groupTotals.map((gt) => `<tr class="sub"><td class="stick">${esc(gt.name)}</td>${gt.cells.map((v, i) => (g.totals[i].state === 'pre' ? '<td class="pre">·</td>' : `<td class="${g.totals[i].state}">${euro(v)}</td>`)).join('')}</tr>`).join('') : ''}
      ${tot('Αποταμίευση', 'saved')}${tot('Σε φακέλους', 'envelopes', true)}${tot('Αδιάθετα', 'free', true)}
    </table></div>
    <p class="muted small pad">Πάτα ποσό για τον φάκελο του μήνα, όνομα για τη χρονιά του.${hasSave ? ` 🐷 Κουμπαράς: ${ui.mode === 'end' ? 'εδώ φαίνεται τι έχει μαζέψει· στον μήνα πληρωμής (κίτρινο) η πληρωμή έχει αφαιρεθεί.' : 'στα Έξοδα φαίνεται ό,τι μπαίνει κάθε μήνα· η πληρωμή (κίτρινο) βγαίνει από τα μαζεμένα και φαίνεται στο «Στον φάκελο».'}` : ''} <i>Πλάγια</i> = ανοιχτός μήνας · 🔒 = κλειστός · <span class="kinc">πράσινο</span> = έσοδα · <span class="kpay">κίτρινο</span> = πληρωμή κουμπαρά · <span class="kneg">κόκκινο</span> = λείπουν χρήματα. <button class="link" data-action="rules">ⓘ Πώς δουλεύει</button></p>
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
    <p class="wi-eff">Αδιάθετα στο τέλος του ${year}: <b class="${f0 < 0 ? 'neg' : ''}">${money(f0, true)}</b>${changed ? ` → <b class="${f1 < 0 ? 'neg' : 'pos'}">${money(f1, true)}</b>` : ''}</p>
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
  if (ui.page.type === 'inc-year') return viewIncomeYear();
  const env = envById(ui.page.id);
  if (!env) { ui.page = null; return viewYear(); }
  const curr = CURR(), year = ui.month.slice(0, 4);
  const now = M.balancesAt(state, curr, curr).env[env.id] ?? 0;
  const alloc = M.allocFor(env, curr);
  const bill = M.billStatus(state, env, curr, curr);
  const avg = M.avgSpend(state, env, curr);
  return `
  <button class="back" data-action="back">‹ Έτος</button>
  <section class="card">
    <h2>${esc(env.name)} <small>${esc(env.group)}</small></h2>
    <div class="hero-row"><div><span class="lbl">Στον φάκελο τώρα</span><b class="${now < 0 ? 'neg' : ''}">${money(now)}</b></div>
      <div><span class="lbl">Μπαίνουν/μήνα</span><b>${money(alloc, true)}</b></div></div>
    <p class="muted small">${M.forecastType(env) === 'save' ? `Κουμπαράς: μπαίνουν ${money(alloc, true)}/μήνα${M.billsOf(env).length ? ` και πληρώνεις ${billsText(M.billsOf(env))}` : ''}.` : 'Κάθε μήνα: υπολογίζεις να ξοδέψεις όσα μπαίνουν.'}${avg != null ? ` Μέσος όρος κλειστών μηνών: ${money(avg, true)}.` : ''}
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
    <div class="hero-row"><div><span class="lbl">Υπολογίζεις/μήνα</span><b>${money(M.sourceExpected(src, curr), true)}</b></div>
      <div><span class="lbl">Σύνολο ${year}</span><b>${money(yearTotal, true)}</b></div></div>
    <p class="muted small">Μπήκαν πραγματικά ${money(actualTotal, true)} μέσα στο ${year}. Στους ανοιχτούς μήνες χωρίς πραγματικό έσοδο μετράει ό,τι υπολογίζεις.</p>
  </section>
  ${whatIfCard(key, 'Τι θα γίνει αν παίρνω…', M.sourceExpected(src, whatIfState(key, 0, year).from), year)}
  <section class="card list" id="wi-months">${srcMonths(src, year, curr)}</section>
  <div class="row-btns"><button class="btn primary grow" data-action="open-inc-year" data-src="${src.id}">✎ Πραγματικά έσοδα ${year}</button></div>
  <div class="row-btns"><button class="btn grow" data-action="edit-src" data-id="${src.id}">✎ Ρυθμίσεις πηγής</button></div>`;
}

function srcMonths(src, year, curr) {
  const row = M.yearGrid(state, year, curr, ui.whatIf).incomeRows.find((r) => r.src.id === src.id);
  if (!row) return '';
  return `<div class="em head"><span>Μήνας</span><span>Υπολογ.</span><span>Μπήκαν</span><span>Μετράει</span></div>` +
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
function lastSrcAccount(srcId) {
  const t = state.tx.filter((x) => x.kind === 'income' && x.source === srcId && x.account && !x.bulk)
    .sort((a, b) => (b.created || 0) - (a.created || 0))[0];
  return (t && t.account) || state.accounts.find((a) => M.norm(a).startsWith('τραπ')) || state.accounts[0];
}
function lastSrcAmount(srcId) {
  const t = state.tx.filter((x) => x.kind === 'income' && x.source === srcId && !x.bulk)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0))[0];
  return t ? t.amount : 0;
}
function lastAmount(envId) {
  const t = state.tx.filter((x) => x.kind === 'expense' && x.env === envId && !x.bulk)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0))[0];
  return t ? t.amount : 0;
}
function refreshCell() {
  if (!ui.sheet || $('#sheet').hidden) return;
  if (ui.sheet.type === 'cell') cellSheet(ui.sheet.envId, ui.sheet.m);
  if (ui.sheet.type === 'src-cell') srcCellSheet(ui.sheet.srcId, ui.sheet.m);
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
    note = `${c.end >= 0 ? `Τα ${money(c.end)} πάνε` : `Τα ${money(-c.end)} που λείπουν μεταφέρονται`} στον ${accOf(M.monthAdd(m, 1))}. ${RULE_CLOSED}`;
  } else if (save) {
    const due = c.expected > c.actual;
    label = due ? 'Μένουν μετά την πληρωμή' : c.actual > 0 ? 'Μένουν στον φάκελο' : 'Στον φάκελο στο τέλος του μήνα';
    big = c.end;
    if (c.expected > 0 || c.actual > 0) note = c.end >= 0 ? '✓ Φτάνουν όσα μαζεύεις.' : `⚠ Λείπουν ${money(-c.end)}. Μάζευε περισσότερα ή μετέφερε από άλλον φάκελο.`;
    note = `Στα Έξοδα του Έτους μετράνε τα ${money(c.alloc, true)} που μπαίνουν· η πληρωμή βγαίνει από τα μαζεμένα. ${note}`;
    const b = M.billStatus(state, env, m, curr);
    if (b && b.due !== m) note += ` Επόμενη πληρωμή ${money(b.amount, true)} τον ${accOf(b.due)} ${b.due.slice(0, 4)}: ${b.ok ? 'φτάνουν' : `θα λείπουν ${money(b.shortfall, true)}`}.`;
  } else if (future) {
    label = 'Θα μείνουν στον φάκελο'; big = c.end;
    note = 'Μελλοντικός μήνας: μετράει ό,τι υπολογίζεις.';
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
    <h2>${closed ? '🔒 ' : ''}${save ? '🐷 ' : ''}${esc(env.name)} · ${M.monthLabel(m, true)}</h2>
    <div class="env-big"><span class="lbl">${label}</span><b class="${big < 0 ? 'neg' : ''}">${money(big)}</b></div>
    <div class="bar"><i style="width:${pct}%" class="${big < 0 ? 'over' : ''}"></i></div>
    <div class="flow">${lines.map(([l, v]) => `<span>${l}</span><b>${money(v)}</b>`).join('')}</div>
    ${note ? `<p class="cell-note">${note} <button class="info" data-action="rules" data-rule="${closed || !save ? 5 : 3}" aria-label="Πώς δουλεύει">ⓘ</button></p>` : ''}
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
        <label>Πληρωμή που υπολογίζεις (€)<input name="amount" inputmode="decimal" value="${num(c.expected)}"></label>
        <div class="seg scope">
          <label><input type="radio" name="scope" value="only" checked><span>Μόνο ${M.monthShort(m)} ${m.slice(0, 4)}</span></label>
          <label><input type="radio" name="scope" value="every"><span>Κάθε ${accOf(m)}</span></label>
        </div>
        <small class="muted">Με 0 και «Κάθε ${accOf(m)}» σβήνεις αυτή την πληρωμή από τον κουμπαρά.</small>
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
        <label>Μπαίνουν/μήνα από ${M.monthLabel(m)} και μετά (€)<input name="amount" inputmode="decimal" value="${num(M.allocFor(env, m))}"></label>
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
  const bills = activeEnvs().map((e) => ({ e, b: M.billStatus(state, e, ui.month, curr) })).filter((x) => x.b);
  const lateBills = bills.filter((x) => !x.b.ok);
  const firstTx = Math.min(...state.tx.map((t) => t.created || Date.now()));
  const needBackup = state.tx.length > 0 && Date.now() - (state.settings.lastBackup || firstTx) > (state.settings.lastBackup ? 30 : 7) * 864e5;
  const income = s.closed ? s.income : s.gridIncome;
  const saved = s.closed ? s.income - s.cost : s.gridIncome - s.gridSpent;

  const welcome = state.tx.length === 0 ? `<section class="card banner"><h2>Καλώς ήρθες 👋</h2>
    <p>1. Στους <b>Φακέλους</b> σύρε τις μπάρες: πόσα υπολογίζεις τον μήνα για κάθε φάκελο και για τα έσοδα. Αν έχεις αρχείο ρυθμίσεων (.json), φόρτωσέ το από <b>Ρυθμίσεις → Επαναφορά</b>.<br>
    2. Κάθε φορά που πληρώνεις, πάτα το ποσό του φακέλου στο Έτος, ή + και γράψε π.χ. «βενζίνη 40».<br>
    3. Όταν τελειώνει ένας μήνας, σύρε τη μπάρα <b>Κλειστοί μήνες</b>.</p>
    <div class="row-btns"><button class="btn" data-action="rules">ⓘ Πώς δουλεύει</button></div></section>` : '';
  return `
  ${welcome}
  ${needBackup ? `<button class="banner warn" data-action="backup">💾 Δεν έχεις κρατήσει αντίγραφο τον τελευταίο μήνα. Πάτα για backup.</button>` : ''}
  <p class="state-chip ${s.closed ? 'closed' : 'open'}">${s.closed ? RULE_CLOSED : RULE_OPEN} <button class="info" data-action="rules" data-rule="5" aria-label="Πώς δουλεύει">ⓘ</button></p>
  ${ui.month <= curr && ui.month >= state.settings.startMonth ? `<button class="btn primary wide" data-action="open-actuals" data-m="${ui.month}">✎ Πέρασε τα πραγματικά ${M.monthLabel(ui.month, true)}</button>` : ''}
  <section class="card hero">
    <div class="hero-row">
      <div><span class="lbl">Έσοδα μήνα</span><b>${money(income)}</b>${!s.closed && !s.income && income ? '<em>υπολογίζεις</em>' : ''}</div>
      <div><span class="lbl">Έξοδα μήνα</span><b>${money(s.cost)}</b>${!s.closed ? `<em>υπολογίζεις ${money(s.gridSpent, true)}</em>` : ''}</div>
    </div>
    ${income ? meter(s.cost, income, `Τα έξοδα είναι το ${Math.round((s.cost / income) * 100)}% των εσόδων`) : ''}
    <div class="hero-row small">
      <div><span class="lbl">Αποταμίευση${s.closed ? '' : ' (με όσα υπολογίζεις)'}</span><b class="${saved < 0 ? 'neg' : 'pos'}">${money(saved)}</b></div>
      <div><span class="lbl">Αδιάθετα</span><b class="${s.free < 0 ? 'neg' : ''}">${money(s.free)}</b></div>
    </div>
  </section>

  ${s.negatives.length ? `<div class="banner bad">🔴 Λείπουν χρήματα από φακέλους: ${s.negatives.map((x) => `${esc(x.env.name)} ${money(x.end, true)}`).join(', ')}.</div>` : ''}
  ${lateBills.map(({ e, b }) => `<div class="banner warn">⏰ ${esc(e.name)}: ${money(b.amount, true)} τον ${M.monthLabel(b.due)}. Θα λείπουν ${money(b.shortfall, true)}.${b.suggested ? ` Βάλε ${money(b.suggested, true)}/μήνα.` : ''}</div>`).join('')}

  ${s.groups.map((g) => `
    <section class="card">
      <header class="grp"><h2>${esc(g.name)}</h2><span>${money(g.cost, true)}${income > 0 && g.cost > 0 ? ` · ${Math.round((g.cost / income) * 100)}%` : ''}</span></header>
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
  // «Κάθε μήνα»: το ποσό είναι ό,τι πλήρωσες· κουμπαράς: ό,τι μπαίνει (η πληρωμή βγαίνει από τα μαζεμένα)
  const pct = save ? (x.expected > 0 ? Math.min(100, (x.spent / x.expected) * 100) : 0) : Math.min(100, (x.spent / Math.max(x.expected, 1)) * 100);
  return `<button class="env" data-action="open-cell" data-id="${x.env.id}" data-m="${ui.month}">
    <div class="env-top"><span>${save ? '🐷 ' : ''}${esc(x.env.name)}</span>
      <b>${money(x.cost)}${base > 0 && x.cost > 0 ? `<small class="pc">${Math.round((x.cost / base) * 100)}% εσόδων</small>` : ''}</b></div>
    ${save && !x.expected ? '' : `<div class="bar"><i style="width:${pct}%" class="${x.expected > 0 && x.spent > x.expected ? 'over' : ''}"></i></div>`}
    <div class="env-sub">${save ? `κουμπαράς · μπαίνουν τον μήνα${x.expected || x.spent ? ` · πληρωμή ${money(Math.max(x.expected, x.spent), true)}${x.spent ? ` (πλήρωσες ${money(x.spent, true)})` : ''}` : ''}` : `από ${money(x.expected, true)} που υπολογίζεις`} · στον φάκελο <b class="${x.end < 0 ? 'neg' : ''}">${money(x.end, true)}</b>${b && b.due !== ui.month ? ` · ${b.ok ? '✓' : '⚠'} ${money(b.amount, true)} ${M.monthShort(b.due)}` : ''}</div>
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
  const row = (kind, id, name, expected, cur, piggyAlloc = null) => {
    if (kind === 'inc') incSum += cur.total; else expSum += piggyAlloc != null ? piggyAlloc : cur.total;
    return `<div class="ir">
      <div class="ir-top"><span class="ir-name plain">${piggyAlloc != null ? '🐷 ' : ''}${esc(name)}</span><span class="ir-exp">${piggyAlloc != null ? 'πληρωμή' : 'υπολογ.'} ${euro(expected)}</span>
        <input name="${kind}_${id}" inputmode="decimal" value="${cur.total ? numIn(cur.total) : ''}" placeholder="${numIn(expected)}" class="ir-amt" data-action="act-amt" data-kind="${kind}" data-exp="${expected}" data-cur="${cur.total}"${piggyAlloc != null ? ` data-piggy="${piggyAlloc}"` : ''} aria-label="${esc(name)}: πραγματικό ποσό μήνα"><span class="eur">€</span></div>
      ${cur.detail ? `<small class="muted">Μέσα σε αυτό: ${money(cur.detail)} από κινήσεις που πέρασες μία-μία.</small>` : ''}
      <p class="err" hidden></p>
    </div>`;
  };
  const groupsHtml = groupsOf(envs).map((g) => `
    <section class="card">
      <header class="grp"><h2>${esc(g)}</h2></header>
      ${envs.filter((e) => e.group === g).map((e) => row('env', e.id, e.name, M.expectedFor(e, m), tots.env[e.id] || zero, M.forecastType(e) === 'save' ? M.allocFor(e, m) : null)).join('')}
    </section>`).join('');
  const incomeHtml = state.sources.map((src) => row('inc', src.id, src.name, M.sourceExpected(src, m), tots.src[src.id] || zero)).join('');
  return `
  <button class="back" data-action="back">‹ Πίσω</button>
  <section class="card">
    <h2>Πραγματικά · ${M.monthLabel(m, true)}</h2>
    <p class="muted small">Γράψε για κάθε φάκελο <b>πόσα πλήρωσες συνολικά</b> τον μήνα. Στο γκρι φαίνεται όσο υπολογίζεις. Κενό πεδίο = δεν αλλάζει. Όσα έχεις περάσει μία-μία μετράνε μέσα στο σύνολο. Στους 🐷 κουμπαράδες γράφεις την πληρωμή· στα Έξοδα μετράει ό,τι μπαίνει τον μήνα.</p>
    <div class="init-sum" id="act-sum">${actSummary(incSum, expSum)}</div>
    <div class="row-btns"><button type="button" class="btn grow" data-action="fill-expected">Γέμισε τα κενά με όσα υπολογίζεις</button></div>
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

/* ---------- Πραγματικά έσοδα χρονιάς: όλοι οι μήνες μαζί ---------- */
const incYearSum = (got, exp) => `<div><span>Μπήκαν</span><b class="inc-t">${money(got, true)}</b></div><div><span>Υπολογίζεις</span><b>${money(exp, true)}</b></div><div><span>Διαφορά</span><b class="${got - exp < 0 ? 'neg' : 'pos'}">${got - exp > 0 ? '+' : ''}${money(got - exp, true)}</b></div>`;

/** «Ιαν–Νοε», «Ιαν, Μαρ» κ.λπ. από λίστα μηνών 'YYYY-MM'. */
function monthRanges(ms) {
  const n = ms.map((m) => Number(m.slice(5, 7))), parts = [];
  for (let i = 0; i < n.length; i++) {
    let j = i;
    while (j + 1 < n.length && n[j + 1] === n[j] + 1) j++;
    parts.push(j - i >= 2 ? `${MONTH_SHORT(n[i])}–${MONTH_SHORT(n[j])}` : n.slice(i, j + 1).map((x) => MONTH_SHORT(x)).join(', '));
    i = j;
  }
  return parts.join(', ');
}

function viewIncomeYear() {
  const year = ui.month.slice(0, 4), curr = CURR();
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${pad2(i + 1)}`).filter((m) => m >= state.settings.startMonth && m <= curr);
  const head = `<button class="back" data-action="back">‹ Πίσω</button>`;
  if (!months.length) return `${head}<section class="card"><h2>Πραγματικά έσοδα · ${year}</h2><p class="muted">Δεν έχει έρθει ακόμα κανένας μήνας του ${year}. Τα πραγματικά περνιούνται για μήνες που έχουν έρθει.</p></section>`;
  const tots = Object.fromEntries(months.map((m) => [m, M.monthTotals(state, m).src]));
  let got = 0, exp = 0;
  const cards = state.sources.map((src) => {
    const cells = months.map((m) => {
      const cur = tots[m][src.id] || { total: 0, detail: 0 };
      const e = M.sourceExpected(src, m), closed = M.isClosed(state, m);
      got += cur.total; exp += e;
      return `<label class="mi${closed ? ' closed' : ''}"><span>${closed ? '🔒 ' : ''}${M.monthShort(m)}</span><input name="i_${src.id}_${m}" inputmode="decimal" value="${cur.total ? numIn(cur.total) : ''}" placeholder="${numIn(e)}" data-action="inc-amt" data-src="${src.id}" data-m="${m}" data-exp="${e}" data-cur="${cur.total}" aria-label="${esc(src.name)} ${M.monthLabel(m)}: πόσα μπήκαν"></label>`;
    }).join('');
    return `<section class="card inc-card" id="iy-${src.id}">
      <header class="grp"><h2>${esc(src.name)}</h2><span class="muted small">υπολογίζεις ${money(M.sourceExpected(src, months[months.length - 1]), true)}/μήνα</span></header>
      <div class="mgrid">${cells}</div>
      <p class="err" hidden></p>
    </section>`;
  }).join('');
  return `${head}
  <section class="card">
    <h2>Πραγματικά έσοδα · ${year}</h2>
    <p class="muted small">Γράψε σε κάθε μήνα <b>πόσα μπήκαν</b>. Στο γκρι φαίνεται όσο υπολογίζεις. Κενό πεδίο = δεν αλλάζει. Όσα έχεις περάσει μία-μία μετράνε μέσα στο σύνολο. <button class="info" type="button" data-action="rules" data-rule="5" aria-label="Πώς δουλεύει">ⓘ</button></p>
    <div class="init-sum" id="iy-sum">${incYearSum(got, exp)}</div>
    <div class="row-btns"><button type="button" class="btn grow" data-action="inc-fill">Γέμισε τα κενά με όσα υπολογίζεις</button></div>
  </section>
  <form data-form="inc-year" data-year="${year}" class="init">
    ${cards}
    <div class="row-btns"><button class="btn primary grow">Αποθήκευση πραγματικών</button></div>
  </form>`;
}

function recalcIncYear(form) {
  let got = 0, exp = 0;
  form.querySelectorAll('input[data-action=inc-amt]').forEach((i) => {
    const v = i.value.trim() === '' ? Number(i.dataset.cur) : M.toCents(i.value);
    if (!Number.isNaN(v)) got += v;
    exp += Number(i.dataset.exp);
  });
  $('#iy-sum').innerHTML = incYearSum(got, exp);
}

function recalcActuals(form) {
  let inc = 0, exp = 0;
  form.querySelectorAll('input[data-action=act-amt]').forEach((i) => {
    const v = i.value.trim() === '' ? Number(i.dataset.cur) : M.toCents(i.value);
    if (Number.isNaN(v)) return;
    if (i.dataset.kind === 'inc') inc += v; else exp += i.dataset.piggy != null ? Number(i.dataset.piggy) : v;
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

/* ---------- Φάκελοι: κατηγορίες, φάκελοι και αρχικοποίηση με μπάρες ---------- */
const initStart = (year) => (`${year}-01` < state.settings.startMonth ? state.settings.startMonth : `${year}-01`);
const numIn = (c) => (c % 100 ? (c / 100).toFixed(2).replace('.', ',') : String(c / 100));
const pad2 = (n) => String(n).padStart(2, '0');
const monthOpts = (sel) => Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${sel === i + 1 ? 'selected' : ''}>${MONTH_SHORT(i + 1)}</option>`).join('');
/* Πληρωμές κουμπαρά: όποιοι μήνες, ο καθένας με το ποσό του (ίδιο κομμάτι στους Φακέλους και στις ρυθμίσεις φακέλου). */
const needText = (bills) => {
  const y = bills.reduce((a, b) => a + (b.amount > 0 ? b.amount : 0), 0);
  return y ? `Πληρώνεις ${money(y, true)} τον χρόνο, άρα χρειάζεται να μπαίνουν ~${money(Math.ceil(y / 12 / 100) * 100, true)}/μήνα.` : '';
};
const billRow = (key, b) => `<div class="bill-row">
  <input name="bA_${key}" inputmode="decimal" value="${b.amount ? numIn(b.amount) : ''}" placeholder="0" data-action="init-bill" aria-label="Ποσό πληρωμής"><span class="eur">€</span>
  <span>τον</span><select name="bM_${key}" data-action="init-bill" aria-label="Μήνας πληρωμής">${monthOpts(b.month)}</select>
  <button type="button" class="bill-del" data-action="bill-del" aria-label="Σβήσε αυτή την πληρωμή">✕</button></div>`;
const billAddText = (has) => (has ? '+ Πληρωμή σε άλλον μήνα' : '+ Βάλε μήνα πληρωμής');
function billsEditor(key, bills) {
  const need = needText(bills), has = bills.length > 0;
  return `<div class="bills" data-key="${key}"><small class="muted bills-lbl" ${has ? '' : 'hidden'}>Πληρώνεις:</small>
    ${bills.map((b) => billRow(key, b)).join('')}
    <small class="muted bills-none" ${has ? 'hidden' : ''}>Δεν έχεις βάλει μήνα πληρωμής: τα χρήματα μόνο μαζεύονται.</small>
    <button type="button" class="link bill-add" data-action="bill-add">${billAddText(has)}</button>
    <small class="ir-need" ${need ? '' : 'hidden'}>${need}</small></div>`;
}
/** Μετά από + ή ✕: ετικέτα, μήνυμα «δεν έχεις μήνα πληρωμής», κείμενο κουμπιού και «χρειάζονται/μήνα». */
function syncBills(box) {
  const has = !!box.querySelector('.bill-row');
  box.querySelector('.bills-lbl').hidden = !has;
  box.querySelector('.bills-none').hidden = has;
  box.querySelector('.bill-add').textContent = billAddText(has);
  updateNeed(box);
}
/** Διαβάζει τις πληρωμές από τη φόρμα: μηδενικές γραμμές αγνοούνται, ίδιος μήνας αθροίζεται. */
function readBills(fd, key) {
  const amounts = fd.getAll('bA_' + key), months = fd.getAll('bM_' + key);
  const by = new Map();
  let bad = false;
  amounts.forEach((v, i) => {
    const c = M.toCents(v || 0);
    if (Number.isNaN(c) || c < 0) { bad = true; return; }
    if (c > 0) { const m = Number(months[i]) || 1; by.set(m, (by.get(m) || 0) + c); }
  });
  return { bad, bills: [...by].map(([month, amount]) => ({ month, amount })).sort((x, y) => x.month - y.month) };
}
/** Επόμενος μήνας για νέα πληρωμή: συνεχίζει το ίδιο βήμα (π.χ. Μαρ, Ιουν → Σεπ), αλλιώς +6, αλλιώς ο πρώτος ελεύθερος. */
function nextBillMonth(months) {
  if (!months.length) return Number(CURR().slice(5, 7));
  const used = new Set(months), last = months[months.length - 1], prev = months[months.length - 2];
  const wrap = (k) => ((last - 1 + k) % 12) + 1;
  const step = prev ? (last - prev + 12) % 12 || 6 : 6;
  if (!used.has(wrap(step))) return wrap(step);
  for (let k = 1; k < 12; k++) if (!used.has(wrap(k))) return wrap(k);
  return last;
}
function updateNeed(box) {
  if (!box) return;
  const out = box.querySelector('.ir-need');
  const text = needText([...box.querySelectorAll('input[name^=bA_]')].map((i) => ({ amount: M.toCents(i.value || 0) })));
  out.textContent = text;
  out.hidden = !text;
}
const listJoin = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} και ${a[a.length - 1]}` : a[0] || '');
function billsText(bills) {
  if (!bills.length) return '';
  return bills.every((b) => b.amount === bills[0].amount)
    ? `${money(bills[0].amount, true)} τον ${listJoin(bills.map((b) => MONTH_SHORT(b.month)))}`
    : listJoin(bills.map((b) => `${money(b.amount, true)} τον ${MONTH_SHORT(b.month)}`));
}

function closedMonthsOf(year) {
  return Array.from({ length: 12 }, (_, i) => `${year}-${pad2(i + 1)}`).filter((m) => m >= state.settings.startMonth && M.isClosed(state, m));
}
/** Μέσος όρος πραγματικών ανά μήνα στους κλειστούς μήνες της χρονιάς (null αν δεν υπάρχουν). */
function actualAvg(kind, id, year) {
  const months = new Set(closedMonthsOf(year));
  if (!months.size) return null;
  const tot = state.tx.filter((t) => months.has(M.ym(t.date)) && (kind === 'env' ? t.kind === 'expense' && t.env === id : t.kind === 'income' && t.source === id))
    .reduce((a, t) => a + t.amount, 0);
  return Math.round(tot / months.size);
}
const sliderMax = (v, a) => Math.ceil(Math.max(10000, v * 2, (a || 0) * 1.5) / 5000) * 5000;

function sliderRow(kind, id, name, value, actual, extra, editAction, flag) {
  const max = sliderMax(value, actual);
  return `<div class="ir" data-kind="${kind}" data-id="${id}">
    <div class="ir-top"><span class="ir-name plain">${esc(name)}${flag ? ' <span class="flag" title="Έχει αλλαγή μέσα στη χρονιά">✱</span>' : ''}</span>
      <button type="button" class="ir-edit" data-action="${editAction}" data-id="${id}" aria-label="Ρυθμίσεις ${esc(name)}">✎</button>
      <input name="${kind}_${id}" inputmode="decimal" value="${numIn(value)}" class="ir-amt" data-action="init-num" aria-label="${esc(name)}: €/μήνα"><span class="eur">€</span></div>
    <div class="sl"><input type="range" min="0" max="${max / 100}" step="${max >= 20000 ? 5 : 1}" value="${Math.round(value / 100)}" data-action="init-sl" aria-label="${esc(name)}">${actual != null ? `<i class="mk" style="left:${Math.min(100, (actual / max) * 100)}%"></i>` : ''}</div>
    ${actual != null ? `<small class="ir-act"><span class="mk-t">▼</span> ${kind === 'src' ? 'μπήκαν' : 'πλήρωσες'} ${money(actual, true)}/μήνα (μέσος όρος κλειστών μηνών)</small>` : ''}
    ${extra || ''}
  </div>`;
}

const extraEnv = (e, t) => `<div class="ir-opts"><select name="t_${e.id}" data-action="init-type" aria-label="Είδος φακέλου ${esc(e.name)}"><option value="avg" ${t === 'avg' ? 'selected' : ''}>Κάθε μήνα</option><option value="save" ${t === 'save' ? 'selected' : ''}>🐷 Κουμπαράς</option></select>
</div>
  <div class="ir-bill" ${t === 'save' ? '' : 'hidden'}>${billsEditor(e.id, M.billsOf(e))}</div>`;

function initPanel(p) {
  const left = p.inc - p.alloc;
  const w = (v) => (p.inc > 0 ? Math.min(100, (v / p.inc) * 100) : 0);
  return `
  <div class="ip-nums"><div><span>Έσοδα/μήνα</span><b class="inc-t">${money(p.inc, true)}</b></div><div><span>Μπαίνουν σε φακέλους</span><b>${money(p.alloc, true)}</b></div><div><span>Αδιάθετα/μήνα</span><b class="${left < 0 ? 'neg' : 'pos'}">${money(left, true)}</b></div></div>
  <div class="ip-bar"><i class="ip-alloc ${left < 0 ? 'over' : ''}" style="width:${w(p.alloc)}%"></i>${p.act != null ? `<i class="ip-act" style="left:${w(p.act)}%"></i>` : ''}</div>
  <small class="muted">${p.act != null ? `<span class="mk-t">▼</span> Πραγματικά έξοδα: ${money(p.act, true)}/μήνα (μέσος όρος ${p.actN === 1 ? '1 κλειστού μήνα' : `${p.actN} κλειστών μηνών`})` : 'Κλείσε μήνες στο Έτος για να βλέπεις εδώ και τα πραγματικά (<span class="mk-t">▼</span>).'}</small>
  <p class="ip-year">Αποταμίευση ${p.year}: <b class="${p.save0 < 0 ? 'neg' : ''}">${money(p.save0, true)}</b>${p.changed ? ` → <b class="${p.save1 < p.save0 ? 'neg' : 'pos'}">${money(p.save1, true)}</b>` : ''} · Αδιάθετα τέλος ${p.year}: <b class="${p.free0 < 0 ? 'neg' : ''}">${money(p.free0, true)}</b>${p.changed ? ` → <b class="${p.free1 < p.free0 ? 'neg' : 'pos'}">${money(p.free1, true)}</b>` : ''} <button class="info" type="button" data-action="rules" data-rule="4" aria-label="Πώς δουλεύει">ⓘ</button></p>`;
}

function panelData(year, st2, changed, d) {
  const curr = CURR(), y0 = initStart(year);
  const g0 = M.gridCached(state, year, curr);
  const g1 = changed && st2 ? M.yearGrid(st2, year, curr) : g0;
  const sumSaved = (g) => g.totals.reduce((a, t) => a + (t.state === 'pre' ? 0 : t.saved), 0);
  const ok = (v) => (Number.isNaN(v) ? 0 : v);
  const inc = d ? Object.values(d.srcs).reduce((a, v) => a + ok(v), 0) : M.expectedIncomeFor(state, y0);
  const alloc = d ? Object.values(d.envs).reduce((a, x) => a + ok(x.amount), 0) : activeEnvs().reduce((a, e) => a + M.allocFor(e, y0), 0);
  const months = new Set(closedMonthsOf(year));
  const act = months.size ? Math.round(g0.totals.filter((t) => months.has(t.m)).reduce((a, t) => a + t.spent, 0) / months.size) : null;
  return { year, inc, alloc, act, actN: months.size, save0: sumSaved(g0), save1: sumSaved(g1), free0: g0.totals[11].free, free1: g1.totals[11].free, changed };
}

function collectInit(form) {
  const fd = new FormData(form);
  const year = form.dataset.year;
  const from = fd.get('scope') === 'now' ? CURR() : initStart(year);
  const envs = {}, srcs = {};
  for (const e of activeEnvs()) {
    const v = fd.get('env_' + e.id);
    if (v == null) continue;
    const t = fd.get('t_' + e.id) || M.forecastType(e);
    const { bills, bad } = readBills(fd, e.id);
    envs[e.id] = { amount: M.toCents(v || 0), type: t, bills: t === 'save' ? bills : undefined, bad: t === 'save' && bad };
  }
  for (const src of state.sources) { const v = fd.get('src_' + src.id); if (v != null) srcs[src.id] = M.toCents(v || 0); }
  return { year, from, envs, srcs };
}

/** Εφαρμόζει την αρχικοποίηση σε μια κατάσταση (την πραγματική ή ένα αντίγραφο για προεπισκόπηση). */
function applyInit(st, d) {
  let changed = 0;
  for (const e of st.envelopes) {
    const x = d.envs[e.id];
    if (!x || Number.isNaN(x.amount) || x.amount < 0) continue;
    if (x.type !== M.forecastType(e)) { e.forecast = x.type; changed++; }
    if (x.amount !== M.allocFor(e, d.from)) { M.setPlanAmount(e, d.from, x.amount); changed++; }
    if (x.bills !== undefined && JSON.stringify(x.bills) !== JSON.stringify(M.billsOf(e))) { e.bills = x.bills; delete e.bill; changed++; }
  }
  for (const src of st.sources) {
    const v = d.srcs[src.id];
    if (v == null || Number.isNaN(v) || v < 0) continue;
    if (v !== M.sourceExpected(src, d.from)) { M.setSourceExpected(st, src, d.from, v); changed++; }
  }
  return changed;
}

let previewPending = false;
function initPreview(form) {
  if (previewPending) return;
  previewPending = true;
  requestAnimationFrame(() => {
    previewPending = false;
    if (!form.isConnected) return;
    const d = collectInit(form);
    const temp = JSON.parse(JSON.stringify({ ...state, tx: state.tx.map(({ receipt, ...t }) => t) }));
    const changed = applyInit(temp, d);
    const panel = $('#init-panel');
    if (panel) panel.innerHTML = initPanel(panelData(d.year, temp, changed > 0, d));
    form.querySelectorAll('section.cat').forEach((sec) => {
      let sum = 0;
      sec.querySelectorAll('input[data-action=init-num]').forEach((i) => { const v = M.toCents(i.value || 0); if (!Number.isNaN(v)) sum += v; });
      const out = sec.querySelector('[data-grp-sum]');
      if (out) out.textContent = `${money(sum, true)}/μήνα`;
    });
  });
}


function viewEnv() {
  const year = ui.month.slice(0, 4), y0 = initStart(year), curr = CURR();
  const envs = activeEnvs();
  const archived = state.envelopes.filter((e) => e.archivedFrom && e.archivedFrom <= ui.month);
  const laterChange = (obj) => (obj.plan || []).some((p) => p.from > y0 && p.from <= `${year}-12`);
  const cats = groupsOf(envs).map((g) => {
    const list = envs.filter((e) => e.group === g);
    const sum = list.reduce((a, e) => a + M.allocFor(e, y0), 0);
    return `<section class="card cat">
      <header class="grp"><h2>${esc(g)} <button type="button" class="ir-edit" data-action="rename-cat" data-g="${esc(g)}" aria-label="Μετονομασία κατηγορίας ${esc(g)}">✎</button></h2><span data-grp-sum>${money(sum, true)}/μήνα</span></header>
      ${list.map((e) => sliderRow('env', e.id, e.name, M.allocFor(e, y0), actualAvg('env', e.id, year), extraEnv(e, M.forecastType(e)), 'edit-env', laterChange(e))).join('')}
      <button type="button" class="link add-env" data-action="new-env" data-g="${esc(g)}">+ Φάκελος στο ${esc(g)}</button>
    </section>`;
  }).join('');
  const incRows = state.sources.map((src) => sliderRow('src', src.id, src.name, M.sourceExpected(src, y0), actualAvg('src', src.id, year), '', 'edit-src', laterChange(src))).join('');
  const flagged = envs.some(laterChange) || state.sources.some(laterChange);
  return `
  <section class="card">
    <h2>Αρχικοποίηση ${year}</h2>
    <p class="muted small">Εδώ στήνεις τις κατηγορίες και τους φακέλους τους, και κάνεις την <b>αρχικοποίηση</b>: σύρε κάθε μπάρα στο ποσό που υπολογίζεις τον μήνα και δες αμέσως πώς επηρεάζονται τα έσοδα και η αποταμίευση. Το <span class="mk-t">▼</span> δείχνει τα πραγματικά.</p>
  </section>
  <section class="card init-panel" id="init-panel">${initPanel(panelData(year, null, false, null))}</section>
  <form data-form="init" data-year="${year}" class="init">
    ${cats}
    <div class="row-btns"><button type="button" class="btn grow" data-action="new-cat">+ Κατηγορία</button></div>
    <section class="card inc-card"><header class="grp"><h2>Έσοδα</h2><button type="button" class="link" data-action="new-src">+ Πηγή εσόδων</button></header>${incRows}</section>
    ${flagged ? '<p class="muted small">✱ Έχει αλλαγή ποσού μέσα στη χρονιά (π.χ. μόνο τον Δεκέμβριο). Αν αλλάξεις εδώ το ποσό, η αλλαγή αυτή αντικαθίσταται.</p>' : ''}
    <div class="seg scope">
      <label><input type="radio" name="scope" value="year" checked data-action="init-scope"><span>Από ${M.monthShort(y0)} ${year} (όλη η χρονιά)</span></label>
      ${curr > y0 && curr <= `${year}-12` ? `<label><input type="radio" name="scope" value="now" data-action="init-scope"><span>Από ${M.monthShort(curr)} και μετά</span></label>` : ''}
    </div>
    <div class="row-btns save-bar"><button class="btn primary grow">Αποθήκευση</button></div>
  </form>
  <div class="row-btns"><button class="btn" data-action="move">⇄ Μεταφορά ανάμεσα σε φακέλους</button></div>
  ${archived.length ? `<details class="card"><summary>Αρχειοθετημένοι φάκελοι (${archived.length})</summary>${archived.map((e) => `<button class="tx" data-action="edit-env" data-id="${e.id}"><span>${esc(e.name)}</span><span>${money(M.balancesAt(state, ui.month, CURR()).env[e.id] ?? 0)}</span></button>`).join('')}</details>` : ''}`;
}

function catSheet(g) {
  openSheet(`
  <form data-form="cat" class="form" data-old="${esc(g)}">
    <h2>Κατηγορία ${esc(g)}</h2>
    <label>Νέο όνομα κατηγορίας<input name="name" value="${esc(g)}" required autofocus></label>
    <p class="muted small">Οι φάκελοι της κατηγορίας μένουν ίδιοι. Αν γράψεις όνομα άλλης κατηγορίας, οι δύο ενώνονται.</p>
    <p class="err" hidden></p>
    <div class="row-btns"><button class="btn primary grow">Αποθήκευση</button></div>
  </form>`);
  ui.sheet = { type: 'cat', g };
}

/* ---------- Πώς δουλεύει ---------- */
const RULES = [
  ['Κατηγορίες και φάκελοι', 'Κάθε κατηγορία (π.χ. Σπίτι) έχει φακέλους (π.χ. Super Market, Ρεύμα). Κάθε μήνα μπαίνουν σε κάθε φάκελο όσα υπολογίζεις.'],
  ['Πληρώνεις από τον φάκελο', 'Ό,τι πληρώνεις βγαίνει από τον φάκελο. Ό,τι μένει πάει στον επόμενο μήνα.'],
  ['Δύο είδη φακέλου', '«Κάθε μήνα»: χαλάς όσα βάζεις. «🐷 Κουμπαράς»: μαζεύεις κάθε μήνα και πληρώνεις σε συγκεκριμένους μήνες, και βλέπεις αν φτάνουν. Στο Έτος, στα «Έξοδα», μετράει ό,τι μπαίνει κάθε μήνα· η πληρωμή βγαίνει από τα μαζεμένα και φαίνεται στο «Στον φάκελο» (κίτρινο).'],
  ['Τα έσοδα είναι το όριο', 'Ό,τι δεν μπήκε σε φάκελο είναι αδιάθετο. Αποταμίευση = έσοδα − έξοδα.'],
  ['Ανοιχτός και κλειστός μήνας', `${RULE_OPEN} ${RULE_CLOSED} Για τον κουμπαρά μετράει πάντα ό,τι μπαίνει.`],
  ['Πατάς και αλλάζεις', 'Πατάς ένα ποσό → ανοίγει ο φάκελος εκείνου του μήνα. Πατάς όνομα στο Έτος → ανοίγει η χρονιά του. Κάθε αλλαγή ποσού ρωτάει: «μόνο αυτόν τον μήνα ή από αυτόν και μετά;»'],
];
function rulesSheet(hl, back) {
  openSheet(`<div class="form rules"><h2>Πώς δουλεύει</h2>
    <ol>${RULES.map(([t, d], i) => `<li id="rule-${i + 1}" class="${hl === i + 1 ? 'hl' : ''}"><b>${t}</b><br>${d}</li>`).join('')}</ol>
    <div class="legend-rules"><span><i class="kinc">πράσινο</i> έσοδα</span><span><i class="kpay">κίτρινο</i> πληρωμή κουμπαρά</span><span>🐷 κουμπαράς</span><span><i class="kneg">κόκκινο</i> λείπουν χρήματα</span><span><i class="ital">πλάγια</i> ανοιχτός μήνας</span><span>🔒 κλειστός μήνας</span></div>
    <div class="row-btns"><button type="button" class="btn grow" data-action="rules-done">Κατάλαβα</button></div></div>`);
  ui.sheet = { type: 'rules', back };
  if (hl) setTimeout(() => document.getElementById('rule-' + hl)?.scrollIntoView({ block: 'center' }), 260);
}

/* ---------- Ρυθμίσεις ---------- */
function viewMore() {
  const last = state.settings.lastBackup ? new Date(state.settings.lastBackup).toLocaleDateString('el-GR') : 'ποτέ';
  return `
  <section class="card">
    <h2>Πώς δουλεύει</h2>
    <p class="muted">Οι 6 κανόνες της εφαρμογής και τι σημαίνουν τα χρώματα.</p>
    <div class="row-btns"><button class="btn" data-action="rules">ⓘ Πώς δουλεύει</button></div>
  </section>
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
      <label>Αδιάθετα στην αρχή (€)<input name="openingFree" inputmode="decimal" value="${(state.settings.openingFree / 100).toFixed(2).replace('.', ',')}"></label>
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
    ${withFree ? `<div class="chips"><small>Χωρίς φάκελο</small>${chip(FREE, 'Αδιάθετα')}</div>` : ''}`;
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
    <div class="chips" data-kind-not="move" ${kind === 'move' ? 'hidden' : ''}>${state.accounts.map((a) => `<label class="chip"><input type="radio" name="account" value="${esc(a)}" ${(t.account || (t.env ? lastAccount(t.env) : t.source ? lastSrcAccount(t.source) : state.accounts[0])) === a ? 'checked' : ''}><span>${esc(a)}</span></label>`).join('')}</div>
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
  return M.ym(today) === ui.month ? today : M.monthEndDate(ui.month, today); // ίδιος κανόνας παντού: περασμένος μήνας → τελευταία μέρα
}

function envSheet(e, opts = {}) {
  const isNew = !e;
  e = e || { name: '', group: opts.newCat ? '' : opts.group || groupsOf(activeEnvs())[0] || '', opening: 0, keywords: '', bills: [], plan: [] };
  const amt = isNew ? 0 : M.allocFor(e, ui.month);
  const bal = isNew ? 0 : M.balancesAt(state, ui.month, CURR()).env[e.id] ?? 0;
  const num = (c) => (c / 100).toFixed(2).replace('.', ',');
  openSheet(`
  <form data-form="env" class="form" data-id="${e.id || ''}">
    <h2>${isNew ? (opts.newCat ? 'Νέα κατηγορία' : `Νέος φάκελος${e.group ? ` στο ${esc(e.group)}` : ''}`) : esc(e.name)}</h2>
    ${isNew ? '' : `<p class="muted">Στον φάκελο ${M.monthLabel(ui.month)}: <b class="${bal < 0 ? 'neg' : ''}">${money(bal)}</b> · <button type="button" class="link" data-action="filter-env" data-id="${e.id}">δες κινήσεις</button></p>`}
    ${opts.newCat ? '' : ''}
    <label>${opts.newCat ? 'Όνομα κατηγορίας' : 'Κατηγορία'}<input name="group" list="groups" value="${esc(e.group)}" required ${opts.newCat ? 'autofocus' : ''} placeholder="π.χ. Σπίτι"></label>
    <label>${opts.newCat ? 'Πρώτος φάκελος της' : 'Όνομα φακέλου'}<input name="name" value="${esc(e.name)}" required ${isNew && !opts.newCat ? 'autofocus' : ''} placeholder="π.χ. Super Market"><datalist id="groups">${groupsOf(state.envelopes).map((g) => `<option value="${esc(g)}">`).join('')}</datalist></label>
    ${isNew ? `<div class="two">
      <label>Μπαίνουν/μήνα (€)<input name="monthly" inputmode="decimal" value="${num(amt)}"></label>
      <label>Ήδη στον φάκελο στην αρχή (€)<input name="opening" inputmode="decimal" value="${num(e.opening || 0)}"></label>
    </div>` : `<p class="muted small">Μπαίνουν ${money(amt, true)}/μήνα. Το ποσό αλλάζει από την καρτέλα Φάκελοι ή πατώντας το ποσό ενός μήνα στο Έτος.</p>
    <label>Ήδη στον φάκελο στην αρχή (€)<input name="opening" inputmode="decimal" value="${num(e.opening || 0)}"></label>`}
    <label>Λέξεις-κλειδιά για γρήγορη καταχώριση<input name="keywords" value="${esc(e.keywords || '')}" placeholder="π.χ. δεη, ρευμα"></label>
    <label>Είδος φακέλου<select name="forecast" data-action="env-type">
      <option value="avg" ${M.forecastType(e) === 'avg' ? 'selected' : ''}>Κάθε μήνα (χαλάω όσα βάζω)</option>
      <option value="save" ${M.forecastType(e) === 'save' ? 'selected' : ''}>🐷 Κουμπαράς (μαζεύω και πληρώνω σε συγκεκριμένους μήνες)</option>
    </select></label>
    <fieldset class="bill-fs" ${M.forecastType(e) === 'save' ? '' : 'hidden'}><legend>Πληρωμές κουμπαρά</legend>${billsEditor('sheet', M.billsOf(e))}</fieldset>
    <p class="err" hidden></p>
    <div class="row-btns">
      ${isNew ? '' : `<button type="button" class="btn danger" data-action="archive-env">${e.archivedFrom ? 'Επαναφορά' : 'Αρχειοθέτηση'}</button>`}
      <button class="btn primary grow">Αποθήκευση</button>
    </div>
  </form>`);
  ui.sheet = { type: 'env', e: isNew ? null : e }; // νέος φάκελος: δεν υπάρχει ακόμα
}

function srcSheet(s) {
  const isNew = !s;
  s = s || { name: '', expected: 0, keywords: '' };
  openSheet(`
  <form data-form="src" class="form" data-id="${s.id || ''}">
    <h2>${isNew ? 'Νέα πηγή εσόδων' : esc(s.name)}</h2>
    <label>Όνομα<input name="name" value="${esc(s.name)}" required></label>
    ${isNew ? `<label>Υπολογίζεις/μήνα (€)<input name="expected" inputmode="decimal" value="0,00"></label>` : `<p class="muted small">Υπολογίζεις ${money(M.sourceExpected(s, ui.month), true)}/μήνα. Το ποσό αλλάζει από την καρτέλα Φάκελοι ή πατώντας το ποσό ενός μήνα στο Έτος.</p>`}
    <label>Λέξεις-κλειδιά<input name="keywords" value="${esc(s.keywords || '')}"></label>
    <div class="row-btns">${isNew ? '' : '<button type="button" class="btn danger" data-action="del-src">Διαγραφή</button>'}<button class="btn primary grow">Αποθήκευση</button></div>
  </form>`);
  ui.sheet = { type: 'src', s: isNew ? null : s }; // νέα πηγή: δεν υπάρχει ακόμα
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
    const monthly = fd.get('monthly') == null ? 0 : M.toCents(fd.get('monthly') || 0), opening = M.toCents(fd.get('opening') || 0);
    if (!name || !group) return showErr(form, 'Συμπλήρωσε κατηγορία και όνομα φακέλου.');
    if (Number.isNaN(monthly) || Number.isNaN(opening)) return showErr(form, 'Μη έγκυρο ποσό.');
    const forecast = fd.get('forecast') || null;
    const { bills, bad } = readBills(fd, 'sheet');
    if (forecast === 'save' && bad) return showErr(form, 'Μη έγκυρο ποσό πληρωμής.');
    let e = ui.sheet.e;
    if (!e) {
      e = { id: M.uid(), plan: [], order: Math.max(0, ...state.envelopes.map((x) => x.order)) + 1, archivedFrom: null };
      state.envelopes.push(e);
      M.setPlanAmount(e, initStart(ui.month.slice(0, 4)), monthly);
    } else {
      e = envById(e.id); // το ποσό δεν αλλάζει από εδώ (ένας τρόπος αλλαγής ποσού: «από πότε;»)
    }
    // «Κάθε μήνα»: οι πληρωμές κρατιούνται για την περίπτωση που ξαναγίνει κουμπαράς
    Object.assign(e, { name, group, opening, keywords: fd.get('keywords'), forecast, bills: forecast === 'save' ? bills : M.billsOf(e) });
    delete e.bill;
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
    if (type === 'cell-expect' && fd.get('scope') === 'every') {
      const mm = Number(m.slice(5, 7));
      const list = M.billsOf(env).filter((b) => b.month !== mm);
      if (amount > 0) list.push({ month: mm, amount });
      env.bills = list.sort((a, b) => a.month - b.month);
      delete env.bill;
      if (env.expect) delete env.expect[m];
      msg = amount > 0 ? `${env.name}: πληρωμή ${money(amount, true)} κάθε ${accOf(m)}` : `${env.name}: σβήστηκε η πληρωμή κάθε ${accOf(m)}`;
    } else if (type === 'cell-expect') {
      env.expect = env.expect || {};
      env.expect[m] = amount;
      msg = `Πληρωμή ${M.monthLabel(m)} που υπολογίζεις: ${money(amount)}`;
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

  if (type === 'inc-year') {
    const year = form.dataset.year, vals = {};
    form.querySelectorAll('.err').forEach((p) => { p.hidden = true; p.textContent = ''; });
    form.querySelectorAll('input.bad').forEach((i) => i.classList.remove('bad'));
    const errAt = (i, msg) => {
      i.classList.add('bad');
      const er = i.closest('section').querySelector('.err');
      er.textContent = `${er.textContent ? er.textContent + ' ' : ''}${M.monthShort(i.dataset.m)}: ${msg}`;
      er.hidden = false;
    };
    form.querySelectorAll('input[data-action=inc-amt]').forEach((i) => {
      if (i.value.trim() === '') return;
      const v = M.toCents(i.value);
      if (Number.isNaN(v) || v < 0) return errAt(i, 'μη έγκυρο ποσό.');
      (vals[i.dataset.m] = vals[i.dataset.m] || {})[i.dataset.src] = v;
    });
    let r = { errors: [] }, undo = null;
    if (!form.querySelector('input.bad')) {
      undo = snapshotAll();
      r = M.applyIncomeActuals(state, vals);
      for (const e of r.errors) {
        const i = form.querySelector(`input[name="i_${e.id}_${e.m}"]`);
        if (i) errAt(i, e.reason === 'below-detail' ? `έχεις ήδη περάσει ${money(e.detail)} μία-μία, το σύνολο δεν μπορεί να είναι μικρότερο.` : 'μη έγκυρο ποσό.');
      }
    }
    const first = form.querySelector('input.bad');
    if (first) { first.closest('section').scrollIntoView({ block: 'center' }); return; }
    if (!r.changed) return toast('Δεν άλλαξε κάτι');
    ui.undo = undo; ui.dirty = false;
    const from = ui.page.from, prev = ui.page.prev;
    ui.page = prev || null; if (from) ui.tab = from;
    await commit();
    window.scrollTo(0, 0);
    toast(`Πραγματικά έσοδα ${year}: ${r.months} ${r.months === 1 ? 'μήνας' : 'μήνες'}`, 'Αναίρεση');
    return;
  }

  if (type === 'cat') {
    const old = form.dataset.old, name = (fd.get('name') || '').trim();
    if (!name) return showErr(form, 'Γράψε όνομα κατηγορίας.');
    closeSheet();
    if (name === old) return;
    const undo = snapshot();
    for (const e of state.envelopes) if (e.group === old) e.group = name;
    ui.undo = undo;
    await commit();
    toast(`Η κατηγορία έγινε «${name}»`, 'Αναίρεση');
    return;
  }

  if (type === 'init') {
    const d = collectInit(form);
    const bad = [...Object.entries(d.envs).filter(([, x]) => Number.isNaN(x.amount) || x.amount < 0 || x.bad).map(([id]) => envById(id)?.name),
      ...Object.entries(d.srcs).filter(([, v]) => Number.isNaN(v) || v < 0).map(([id]) => srcById(id)?.name)];
    if (bad.length) return toast(`Μη έγκυρο ποσό: ${bad.join(', ')}`);
    const undo = snapshot();
    const changed = applyInit(state, d);
    if (!changed) return toast('Δεν άλλαξε κάτι');
    ui.undo = undo;
    await commit();
    toast(`Φάκελοι ${d.year}: ${changed} ${changed === 1 ? 'αλλαγή' : 'αλλαγές'} από ${M.monthLabel(d.from)}`, 'Αναίρεση');
    return;
  }

  if (type === 'src-pay') {
    const amount = M.toCents(fd.get('amount') || '');
    if (!(amount > 0)) return showErr(form, 'Γράψε ποσό, π.χ. 1.600');
    const srcId = form.dataset.id, m = form.dataset.m;
    const t = { id: M.uid(), created: Date.now(), kind: 'income', source: srcId, amount,
      date: m === CURR() ? M.todayISO() : M.monthEndDate(m, M.todayISO()), account: fd.get('account') || null, note: '' };
    state.tx.push(t);
    ui.undo = () => { state.tx = state.tx.filter((x) => x.id !== t.id); commit('Αναιρέθηκε').then(refreshCell); };
    await commit();
    srcCellSheet(srcId, m);
    toast(`Προστέθηκαν ${money(amount)}`, 'Αναίρεση');
    return;
  }

  if (type === 'src-exp') {
    const amount = M.toCents(fd.get('amount') || 0);
    if (Number.isNaN(amount) || amount < 0) return showErr(form, 'Μη έγκυρο ποσό.');
    const src = srcById(form.dataset.id), m = form.dataset.m, only = fd.get('scope') === 'only';
    const undo = snapshot();
    if (only) M.setSourceOnly(state, src, m, amount); else M.setSourceExpected(state, src, m, amount);
    ui.undo = undo;
    closeSheet();
    await commit();
    toast(`${src.name}: υπολογίζεις ${money(amount)} ${only ? `μόνο τον ${M.monthLabel(m)}` : `/μήνα από ${M.monthLabel(m)}`}`, 'Αναίρεση');
    setTimeout(() => srcCellSheet(src.id, m), 250);
    return;
  }

  if (type === 'src') {
    const name = fd.get('name').trim();
    const expected = M.toCents(fd.get('expected') || 0);
    if (!name) return;
    const s = ui.sheet.s ? srcById(ui.sheet.s.id) : (state.sources.push({ id: M.uid() }), state.sources[state.sources.length - 1]);
    Object.assign(s, { name, keywords: fd.get('keywords') });
    if (!ui.sheet.s) { s.expected = expected || 0; s.plan = [{ from: state.settings.startMonth, amount: expected || 0 }]; }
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
    case 'prev': if (ui.page && ui.page.type === 'actuals') { goActuals(-1); break; }
      if (ui.page && ui.page.type === 'inc-year' && ui.dirty) { confirmSheet('Δεν αποθήκευσες τα ποσά. Να αλλάξω χρονιά χωρίς αποθήκευση;', 'Αλλαγή χρονιάς', () => { ui.dirty = false; ui.month = M.monthAdd(ui.month, -12); render(); }); break; } ui.month = M.monthAdd(ui.month, ui.tab === 'year' || ui.tab === 'env' || ui.page ? -12 : -1); render(); break;
    case 'next': if (ui.page && ui.page.type === 'actuals') { goActuals(1); break; }
      if (ui.page && ui.page.type === 'inc-year' && ui.dirty) { confirmSheet('Δεν αποθήκευσες τα ποσά. Να αλλάξω χρονιά χωρίς αποθήκευση;', 'Αλλαγή χρονιάς', () => { ui.dirty = false; ui.month = M.monthAdd(ui.month, 12); render(); }); break; } ui.month = M.monthAdd(ui.month, ui.tab === 'year' || ui.tab === 'env' || ui.page ? 12 : 1); render(); break;
    case 'today': ui.month = M.ym(M.todayISO()); render(); break;
    case 'open-month': ui.month = el.dataset.m; ui.tab = 'home'; ui.page = null; render(); window.scrollTo(0, 0); break;
    case 'open-env': case 'env-detail': ui.page = { type: 'env', id }; closeSheet(); render(); window.scrollTo(0, 0); break;
    case 'back': {
      const leave = () => { const from = ui.page && ui.page.from, prev = ui.page && ui.page.prev; ui.page = prev || null; ui.whatIf = {}; ui.dirty = false; if (from) ui.tab = from; render(); window.scrollTo(0, 0); };
      if (ui.page && (ui.page.type === 'actuals' || ui.page.type === 'inc-year') && ui.dirty) confirmSheet('Δεν αποθήκευσες τα ποσά. Να φύγω χωρίς αποθήκευση;', 'Έξοδος', leave);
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
    case 'open-inc-year': {
      const prev = ui.page && ui.page.type === 'src' ? { ...ui.page } : null;
      if (el.dataset.m) ui.month = el.dataset.m;
      ui.page = { type: 'inc-year', from: ui.tab, prev }; ui.dirty = false;
      closeSheet(); render();
      const target = el.dataset.src && state.sources.length > 1 && document.getElementById('iy-' + el.dataset.src);
      if (target) target.scrollIntoView({ block: 'start' }); else window.scrollTo(0, 0);
      break;
    }
    case 'inc-fill': {
      const form = $('form[data-form=inc-year]');
      let n = 0;
      form.querySelectorAll('input[data-action=inc-amt]').forEach((i) => {
        if (i.value.trim() === '' && Number(i.dataset.exp) > 0) { i.value = numIn(Number(i.dataset.exp)); n++; }
      });
      if (n) { ui.dirty = true; recalcIncYear(form); }
      toast(n ? `Συμπληρώθηκαν ${n} μήνες· άλλαξε όσους διαφέρουν` : 'Δεν υπάρχουν κενοί μήνες με ποσό που υπολογίζεις');
      break;
    }
    case 'fill-expected': {
      const form = $('form[data-form=actuals]');
      let n = 0;
      form.querySelectorAll('input[data-action=act-amt]').forEach((i) => {
        if (i.value.trim() === '' && Number(i.dataset.exp) > 0) { i.value = numIn(Number(i.dataset.exp)); n++; }
      });
      if (n) { ui.dirty = true; recalcActuals(form); }
      toast(n ? `Συμπληρώθηκαν ${n} πεδία· άλλαξε όσα διαφέρουν` : 'Δεν υπάρχουν κενά πεδία με ποσό που υπολογίζεις');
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
    case 'src-pay-more': {
      const m = el.dataset.m, f = el.closest('form');
      const typed = f ? M.toCents(f.querySelector('input[name=amount]').value || '') : NaN;
      const acc = f ? (f.querySelector('input[name=account]:checked') || {}).value : null;
      ui.returnTo = { src: id, m };
      txSheet({ kind: 'income', source: id, amount: typed > 0 ? typed : 0, account: acc || lastSrcAccount(id), date: m === CURR() ? M.todayISO() : M.monthEndDate(m, M.todayISO()) });
      break;
    }
    case 'close': ui.returnTo = null; closeSheet(); break;
    case 'add': txSheet({ kind: 'expense' }); break;
    case 'move': txSheet({ kind: 'move' }); break;
    case 'edit-tx':
      if (ui.sheet && ui.sheet.type === 'cell') ui.returnTo = { id: ui.sheet.envId, m: ui.sheet.m };
      if (ui.sheet && ui.sheet.type === 'src-cell') ui.returnTo = { src: ui.sheet.srcId, m: ui.sheet.m };
      txSheet(state.tx.find((t) => t.id === id));
      break;
    case 'edit-env': envSheet(envById(id)); break;
    case 'new-env': envSheet(null, { group: el.dataset.g || '' }); break;
    case 'new-cat': envSheet(null, { newCat: true }); break;
    case 'bill-add': {
      const box = el.closest('.bills');
      const rows = [...box.querySelectorAll('.bill-row')];
      const last = rows[rows.length - 1];
      const amount = last ? M.toCents(last.querySelector('input').value || 0) : 0;
      const month = nextBillMonth(rows.map((r) => Number(r.querySelector('select').value)));
      box.querySelector('.bills-none').insertAdjacentHTML('beforebegin', billRow(box.dataset.key, { month, amount: amount > 0 ? amount : 0 }));
      syncBills(box);
      if (!(amount > 0)) [...box.querySelectorAll('.bill-row input')].pop().focus();
      if (el.form?.dataset.form === 'init') initPreview(el.form);
      break;
    }
    case 'bill-del': {
      const box = el.closest('.bills'), form = el.form;
      el.closest('.bill-row').remove();
      syncBills(box);
      if (form?.dataset.form === 'init') initPreview(form);
      break;
    }
    case 'rename-cat': catSheet(el.dataset.g); break;
    case 'rules': {
      const back = ui.sheet && (ui.sheet.type === 'cell' || ui.sheet.type === 'src-cell') ? { ...ui.sheet } : null;
      rulesSheet(Number(el.dataset.rule) || 0, back);
      break;
    }
    case 'rules-done': {
      const back = ui.sheet && ui.sheet.back;
      if (back && back.type === 'cell') cellSheet(back.envId, back.m);
      else if (back && back.type === 'src-cell') srcCellSheet(back.srcId, back.m);
      else closeSheet();
      break;
    }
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
  // ο τρόπος πληρωμής ακολουθεί τον φάκελο/την πηγή, εκτός αν τον άλλαξες εσύ
  if (el.form && el.form.dataset.form === 'tx') {
    if (el.name === 'account') el.form.dataset.accTouched = '1';
    if ((el.name === 'env' || el.name === 'source') && !el.form.dataset.accTouched) {
      const acc = el.name === 'env' ? lastAccount(el.value) : lastSrcAccount(el.value);
      const c = el.form.querySelector(`input[name=account][value="${CSS.escape(acc)}"]`); if (c) c.checked = true;
    }
  }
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
  if (el.dataset.action === 'init-sl') {
    el.closest('.ir').querySelector('.ir-amt').value = el.value;
    initPreview(el.form);
  }
  if (el.dataset.action === 'init-num') {
    const sl = el.closest('.ir').querySelector('input[type=range]');
    const v = M.toCents(el.value || 0);
    if (!Number.isNaN(v)) { if (v / 100 > Number(sl.max)) sl.max = Math.ceil(v / 100); sl.value = Math.round(v / 100); }
    initPreview(el.form);
  }
  if (el.dataset.action === 'init-bill') { updateNeed(el.closest('.bills')); if (el.form?.dataset.form === 'init') initPreview(el.form); }
  if (el.dataset.action === 'env-type') el.form.querySelector('.bill-fs').hidden = el.value !== 'save';
  if (el.dataset.action === 'init-scope') initPreview(el.form);
  if (el.dataset.action === 'act-amt') { ui.dirty = true; recalcActuals(el.closest('form')); }
  if (el.dataset.action === 'inc-amt') {
    ui.dirty = true;
    el.classList.remove('bad');
    const sec = el.closest('section');
    if (!sec.querySelector('input.bad')) { const er = sec.querySelector('.err'); er.hidden = true; er.textContent = ''; }
    recalcIncYear(el.form);
  }
  if (el.dataset.action === 'init-type') {
    const row = el.closest('.ir');
    const bill = row.querySelector('.ir-bill');
    if (bill) bill.hidden = el.value !== 'save';
    initPreview(el.form);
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
  const acc = r.account || (r.env ? lastAccount(r.env) : r.source ? lastSrcAccount(r.source) : null);
  if (acc && (r.account || !form.dataset.accTouched)) { const c = form.querySelector(`input[name=account][value="${CSS.escape(acc)}"]`); if (c) c.checked = true; }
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
  const row = M.yearGrid(state, m.slice(0, 4), curr).incomeRows.find((r) => r.src.id === srcId);
  const c = row ? row.cells[Number(m.slice(5, 7)) - 1] : { value: 0, actual: 0, expected: M.sourceExpected(src, m), state: 'future' };
  const closed = c.state === 'past', future = !closed && m > curr;
  const txs = state.tx.filter((t) => t.kind === 'income' && t.source === srcId && M.ym(t.date) === m)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));
  const dShort = (d) => new Date(d + 'T12:00').toLocaleDateString('el-GR', { day: 'numeric', month: 'short' });
  const diff = c.actual - c.expected;
  let label, big, note;
  if (closed) { label = 'Μπήκαν'; big = c.actual; note = `${diff ? `${diff > 0 ? 'Περισσότερα' : 'Λιγότερα'} κατά ${money(Math.abs(diff))} από όσα υπολόγιζες. ` : ''}${RULE_CLOSED}`; }
  else if (future) { label = 'Υπολογίζεις'; big = c.expected; note = 'Μελλοντικός μήνας: μετράει ό,τι υπολογίζεις.'; }
  else if (c.actual > 0) { label = 'Μπήκαν'; big = c.actual; note = diff ? `${diff > 0 ? 'Περισσότερα' : 'Λιγότερα'} κατά ${money(Math.abs(diff))} από όσα υπολογίζεις.` : 'Όσα υπολόγιζες.'; }
  else { label = 'Υπολογίζεις'; big = c.expected; note = 'Μέχρι να περάσεις το έσοδο, μετράει ό,τι υπολογίζεις.'; }
  const qk = [];
  const remaining = c.expected - c.actual;
  if (!closed && remaining > 0) qk.push([remaining, c.actual ? 'όσα υπολείπονται' : 'όσο υπολογίζεις']);
  const la = lastSrcAmount(srcId);
  if (la && la !== remaining) qk.push([la, 'ίδιο με το τελευταίο']);
  const acc = lastSrcAccount(srcId);
  const num = (x) => (x / 100).toFixed(2).replace('.', ',');
  openSheet(`
  <div class="form cellv">
    <h2>${closed ? '🔒 ' : ''}${esc(src.name)} · ${M.monthLabel(m, true)}</h2>
    <div class="env-big inc"><span class="lbl">${label}</span><b>${money(big)}</b></div>
    <div class="flow inc"><span>Υπολογίζεις</span><b>${money(c.expected)}</b>${future ? '' : `<span>Μπήκαν</span><b>${money(c.actual)}</b>`}<span>Μετράει στο Έτος</span><b>${money(c.value)}</b></div>
    <p class="cell-note">${note} <button class="info" data-action="rules" data-rule="${closed ? 5 : 4}" aria-label="Πώς δουλεύει">ⓘ</button></p>
    ${m <= curr ? `
    <form data-form="src-pay" class="pay-inline" data-id="${srcId}" data-m="${m}">
      <div class="row"><input name="amount" inputmode="decimal" enterkeyhint="done" placeholder="Ποσό €" autocomplete="off" aria-label="Ποσό εσόδου"><button class="btn primary">Πρόσθεσε</button></div>
      <p class="err" hidden></p>
      <div class="chips">${state.accounts.map((a) => `<label class="chip"><input type="radio" name="account" value="${esc(a)}" ${a === acc ? 'checked' : ''}><span>${esc(a)}</span></label>`).join('')}</div>
      ${qk.length ? `<div class="qk">${qk.map(([v, l]) => `<button type="button" data-action="qk" data-v="${v}">${money(v)} <small>(${l})</small></button>`).join('')}</div>` : ''}
      <button type="button" class="link small" data-action="src-pay-more" data-id="${srcId}" data-m="${m}">${m === curr ? 'Σήμερα' : dShort(M.monthEndDate(m, M.todayISO()))} · αλλαγή ημερομηνίας ή σημείωση</button>
      <button type="button" class="link all-months" data-action="open-inc-year" data-src="${srcId}" data-m="${m}">✎ Όλοι οι μήνες μαζί ›</button>
    </form>` : '<p class="cell-note">Τα έσοδα τα περνάς όταν έρθει ο μήνας. Για να αλλάξεις ό,τι υπολογίζεις, άνοιξε το «Άλλαξε το ποσό» πιο κάτω.</p>'}
    ${txs.length ? `<div class="pays"><small class="muted">Έσοδα ${M.monthLabel(m)}</small>${txs.map((t) => `<div class="pay-row"><button class="pay-edit" data-action="edit-tx" data-id="${t.id}"><span><b>${dShort(t.date)}</b><small>${esc([t.account, t.bulk ? 'σύνολο μήνα' : t.note].filter(Boolean).join(' · ')) || '&nbsp;'}</small></span></button><b class="pay-amt pos">+${money(t.amount)}</b><button class="x" data-action="cell-del" data-id="${t.id}" aria-label="Διαγραφή εσόδου">✕</button></div>`).join('')}</div>` : ''}
    <details class="more-amt"><summary>Άλλαξε το ποσό που υπολογίζεις (${money(c.expected, true)}/μήνα)</summary>
      <form data-form="src-exp" class="form alloc" data-id="${srcId}" data-m="${m}">
        <label>Υπολογίζεις (€)<input name="amount" inputmode="decimal" value="${num(c.expected)}"></label>
        <div class="seg scope">
          <label><input type="radio" name="scope" value="only" checked><span>Μόνο ${M.monthShort(m)}</span></label>
          <label><input type="radio" name="scope" value="from"><span>Από ${M.monthShort(m)} και μετά</span></label>
        </div>
        <p class="err" hidden></p>
        <div class="row-btns"><button class="btn grow">Αποθήκευση</button></div>
      </form>
    </details>
  </div>`);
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
document.addEventListener('input', (e) => { if (['quick', 'whatif', 'whatif-num', 'close-bar', 'init-sl', 'init-num', 'init-bill', 'act-amt', 'inc-amt'].includes(e.target.dataset.action)) onInput(e); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.sheet) closeSheet(); });

init();
