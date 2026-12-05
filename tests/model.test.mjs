// Τρέξε με: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import { seedState } from '../js/seed.js';

// Φανταστικά ποσά για τα tests
const AMOUNTS = { 'Super Market': 500, 'Ρεύμα': 80, 'Νερό': 15, 'Θέρμανση': 40, 'Τηλέφωνο': 30, 'Εφορία': 20, 'Διάφορα': 30,
  'Βενζίνη': 100, 'Ασφάλεια': 50, 'Τέλη κυκλοφορίας': 12, 'Σέρβις': 30, 'Γιατρός': 40, 'Πάνες': 60, 'Ταξίδια': 0 };
const S = () => {
  const s = seedState('2026-12');
  for (const e of s.envelopes) e.plan[0].amount = AMOUNTS[e.name] * 100;
  const extra = (name, amount) => ({ id: name, group: 'Υποχρεώσεις', name, opening: 0, plan: [{ from: '2026-12', amount }],
    keywords: '', autopay: true, bill: null, account: 'Τράπεζα', archivedFrom: null, order: 99 });
  s.envelopes.push(extra('Δάνειο', 18000), extra('Δίδακτρα', 23500));
  s.envelopes.find((e) => e.name === 'Ασφάλεια').bill = { month: 1, every: 6, amount: 27000 };
  return s;
};
const env = (s, name) => s.envelopes.find((e) => e.name === name);

test('μήνες', () => {
  assert.equal(M.monthAdd('2026-12', 1), '2027-01');
  assert.equal(M.monthAdd('2027-01', -1), '2026-12');
  assert.equal(M.monthAdd('2026-03', -15), '2024-12');
  assert.deepEqual(M.monthsBetween('2026-11', '2027-02'), ['2026-11', '2026-12', '2027-01', '2027-02']);
});

test('ποσά σε λεπτά', () => {
  assert.equal(M.toCents('40,5'), 4050);
  assert.equal(M.toCents('1.234,56'), 123456);
  assert.equal(M.toCents('12.30'), 1230);
  assert.ok(Number.isNaN(M.toCents('abc')));
});

test('ο φάκελος μεταφέρει υπόλοιπο από μήνα σε μήνα και από χρονιά σε χρονιά', () => {
  const s = S();
  const t = env(s, 'Σέρβις'); // 30/μήνα
  assert.equal(M.envelopeBalance(s, t.id, '2026-12'), 3000);
  assert.equal(M.envelopeBalance(s, t.id, '2027-03'), 12000);
  s.tx.push({ id: 'a', kind: 'expense', env: t.id, amount: 10000, date: '2027-02-10' });
  assert.equal(M.envelopeBalance(s, t.id, '2027-01'), 6000);
  assert.equal(M.envelopeBalance(s, t.id, '2027-03'), 2000);
});

test('αλλαγή ποσού δεν ξαναγράφει το παρελθόν', () => {
  const s = S();
  const t = env(s, 'Νερό'); // 15
  M.setPlanAmount(t, '2027-02', 2000);
  assert.equal(M.allocFor(t, '2027-01'), 1500);
  assert.equal(M.allocFor(t, '2027-02'), 2000);
  assert.equal(M.envelopeBalance(s, t.id, '2027-02'), 1500 * 2 + 2000);
});

test('μεταφορά μεταξύ φακέλων και από τα ελεύθερα', () => {
  const s = S();
  const a = env(s, 'Ταξίδια'), b = env(s, 'Διάφορα');
  s.tx.push({ id: 'i', kind: 'income', source: s.sources[0].id, amount: 240000, date: '2026-12-01' });
  s.tx.push({ id: 'm1', kind: 'move', from: M.FREE, to: a.id, amount: 50000, date: '2026-12-02' });
  s.tx.push({ id: 'm2', kind: 'move', from: b.id, to: a.id, amount: 1000, date: '2026-12-03' });
  assert.equal(M.envelopeBalance(s, a.id, '2026-12'), 51000);
  assert.equal(M.envelopeBalance(s, b.id, '2026-12'), 2000);
  const allocated = s.envelopes.reduce((x, e) => x + M.allocFor(e, '2026-12'), 0);
  assert.equal(allocated, (Object.values(AMOUNTS).reduce((a, b) => a + b, 0) + 180 + 235) * 100);
  assert.equal(M.freeBalance(s, '2026-12'), 240000 - allocated - 50000);
});

test('σύνοψη μήνα: χωρίς διπλομέτρηση', () => {
  const s = S();
  s.tx.push({ id: '1', kind: 'expense', env: env(s, 'Ασφάλεια').id, amount: 23900, date: '2026-12-05', account: 'Κάρτα' });
  const sum = M.monthSummary(s, '2026-12');
  assert.equal(sum.spent, 23900);
  assert.equal(sum.groups.find((g) => g.name === 'Αυτοκίνητο').spent, 23900);
  assert.equal(sum.negatives.length, 1);
  assert.equal(sum.negatives[0].env.name, 'Ασφάλεια');
});

test('περιοδική πληρωμή: εξαμηνιαία ασφάλεια', () => {
  const s = S();
  const a = env(s, 'Ασφάλεια'); // 50/μήνα, 270 Ιαν & Ιουλ
  const b = M.billStatus(s, a, '2026-12');
  assert.equal(b.due, '2027-01');
  assert.equal(b.monthsLeft, 1);
  assert.equal(b.projected, 10000);
  assert.equal(b.ok, false);
  assert.equal(b.shortfall, 17000);
  a.opening = 30000;
  assert.equal(M.billStatus(s, a, '2026-12').ok, true);
  // πληρώθηκε τον Ιανουάριο → επόμενη τον Ιούλιο
  s.tx.push({ id: 'p', kind: 'expense', env: a.id, amount: 27000, date: '2027-01-10' });
  assert.equal(M.billStatus(s, a, '2027-01').due, '2027-07');
});

test('πάγια: μόνο όσα δεν έχουν περαστεί', () => {
  const s = S();
  let d = M.autopayDrafts(s, '2026-12', '2026-12-01');
  assert.deepEqual(d.map((x) => x.amount).sort(), [18000, 23500]);
  s.tx.push({ id: 'x', ...d[0] });
  d = M.autopayDrafts(s, '2026-12', '2026-12-01');
  assert.equal(d.length, 1);
});

test('γρήγορη καταχώριση από κείμενο', () => {
  const s = S();
  let r = M.parseQuick('Βενζίνη 40,5 κάρτα', s);
  assert.equal(r.amount, 4050);
  assert.equal(r.env, env(s, 'Βενζίνη').id);
  assert.equal(r.account, 'Κάρτα');
  r = M.parseQuick('σούπερ μάρκετ 62.30 μετρητά', s);
  assert.equal(r.env, env(s, 'Super Market').id);
  assert.equal(r.account, 'Μετρητά');
  r = M.parseQuick('ΔΕΗ 87', s);
  assert.equal(r.env, env(s, 'Ρεύμα').id);
  r = M.parseQuick('πάνες 25', s);
  assert.equal(r.env, env(s, 'Πάνες').id);
  r = M.parseQuick('μισθός 1600', s);
  assert.equal(r.kind, 'income');
  assert.equal(r.source, s.sources[0].id);
});

test('CSV με ελληνικά και διαχωριστικό ;', () => {
  const s = S();
  s.tx.push({ id: '1', kind: 'expense', env: env(s, 'Γιατρός').id, amount: 1250, date: '2026-12-02', note: 'ΑΒ "μεγάλο"' });
  const csv = M.toCSV(s);
  assert.ok(csv.startsWith('﻿'));
  assert.match(csv, /"2026-12-02";"Έξοδο";"12,50";"Γιατρός"/);
  assert.match(csv, /"ΑΒ ""μεγάλο"""/);
});

test('προγραμματισμένες: δεν αλλάζουν τα πραγματικά, μετράνε στην εκτίμηση', () => {
  const s = S();
  const sv = env(s, 'Σέρβις'); // 30/μήνα, χωρίς περιοδική → τύπος avg
  sv.forecast = 'save';
  s.tx.push({ id: 'p1', kind: 'expense', env: sv.id, amount: 25000, date: '2027-04-15', planned: true });
  assert.equal(M.envelopeBalance(s, sv.id, '2027-04'), 3000 * 5);
  const g = M.yearGrid(s, '2027', '2027-01');
  const row = g.rows.find((r) => r.env.id === sv.id);
  // Δεκ 2026 = 30 → Ιαν 60, Φεβ 90, Μαρ 120, Απρ 150-250 = -100
  assert.deepEqual(row.cells.slice(0, 4).map((c) => c.end / 100), [60, 90, 120, -100]);
  assert.equal(row.cells[3].planned.length, 1);
  assert.equal(M.overduePlanned(s, '2027-04').length, 1);
  assert.equal(M.overduePlanned(s, '2027-03').length, 0);
});

test('εκτίμηση: περιοδική πληρωμή και μέσος όρος εξόδων', () => {
  const s = S();
  const ins = env(s, 'Ασφάλεια'); // 50/μήνα, 270 Ιαν/Ιουλ → save
  const fuel = env(s, 'Βενζίνη'); // 100/μήνα → avg
  s.tx.push({ id: 'f1', kind: 'expense', env: fuel.id, amount: 8000, date: '2026-12-10' });
  const g = M.yearGrid(s, '2027', '2027-01');
  const ri = g.rows.find((r) => r.env.id === ins.id);
  assert.equal(ri.type, 'save');
  assert.equal(ri.cells[0].bill, 27000);
  assert.equal(ri.cells[0].end, 5000 + 5000 - 27000);
  assert.equal(ri.cells[6].end, ri.cells[5].end + 5000 - 27000);
  const rf = g.rows.find((r) => r.env.id === fuel.id);
  assert.equal(rf.baseline, 8000); // μόνο ο Δεκ έχει δεδομένα
  assert.equal(rf.cells[0].end, 2000 + 10000 - 8000);
  // πληρώθηκε πραγματικά τον Ιανουάριο → η περιοδική δεν ξαναμετράει
  s.tx.push({ id: 'i1', kind: 'expense', env: ins.id, amount: 26000, date: '2027-01-05' });
  const g2 = M.yearGrid(s, '2027', '2027-01');
  assert.equal(g2.rows.find((r) => r.env.id === ins.id).cells[0].bill, 0);
  assert.equal(g2.rows.find((r) => r.env.id === ins.id).cells[0].end, 10000 - 26000);
});

test('τι θα γίνει αν: δοκιμαστικό ποσό μόνο από τον τρέχοντα μήνα', () => {
  const s = S();
  const ins = env(s, 'Ασφάλεια');
  const base = M.yearGrid(s, '2027', '2027-03');
  const what = M.yearGrid(s, '2027', '2027-03', { [ins.id]: 8000 });
  const b = base.rows.find((r) => r.env.id === ins.id).cells, w = what.rows.find((r) => r.env.id === ins.id).cells;
  assert.equal(w[1].end, b[1].end); // Φεβ: περασμένος, ίδιος
  assert.equal(w[6].end - b[6].end, 3000 * 5); // Μαρ–Ιουλ: +30 τον μήνα
  assert.equal(M.allocFor(ins, '2027-06'), 5000); // δεν αποθηκεύτηκε τίποτα
});

test('σύνολα έτους: έσοδα αναμενόμενα στο μέλλον, «για μοίρασμα» συνεχές', () => {
  const s = S();
  s.sources[0].expected = 200000;
  s.tx.push({ id: 'in', kind: 'income', source: s.sources[0].id, amount: 200000, date: '2026-12-01' });
  const g = M.yearGrid(s, '2027', '2026-12');
  const allocated = g.totals[0].allocated;
  const dec = M.freeBalance(s, '2026-12');
  assert.equal(g.totals[0].income, 200000);
  assert.equal(g.totals[0].free, dec + 200000 - allocated);
  assert.equal(g.totals[1].free, dec + 2 * (200000 - allocated));
});

test('έσοδα ανά πηγή: αναμενόμενο ποσό που αλλάζει από κάποιον μήνα', () => {
  const s = S();
  const [sal, other] = s.sources;
  sal.expected = 160000; other.expected = 80000;
  M.setSourceExpected(s, other, '2027-05', 30000);
  assert.equal(M.sourceExpected(other, '2027-04'), 80000);
  assert.equal(M.sourceExpected(other, '2027-05'), 30000);
  assert.equal(M.expectedIncomeFor(s, '2027-06'), 190000);
  s.tx.push({ id: 'i', kind: 'income', source: sal.id, amount: 155000, date: '2027-01-03' });
  const g = M.yearGrid(s, '2027', '2027-02');
  const rs = g.incomeRows.find((r) => r.src.id === sal.id);
  assert.equal(rs.cells[0].value, 155000); // Ιαν: πραγματικό
  assert.equal(rs.cells[1].value, 160000); // Φεβ: αναμενόμενο
  assert.equal(g.totals[4].income, 190000); // Μάιος: 1600 + 300
  assert.equal(g.totals[0].income, 155000);
});

test('σύνολα ομάδων εξόδων = σύνολο εξόδων', () => {
  const s = S();
  s.tx.push({ id: 'e', kind: 'expense', env: env(s, 'Βενζίνη').id, amount: 4500, date: '2027-01-04' });
  const g = M.yearGrid(s, '2027', '2027-02');
  for (let i = 0; i < 12; i++) {
    assert.equal(g.groupTotals.reduce((a, gt) => a + gt.cells[i], 0), g.totals[i].spent);
  }
  assert.equal(g.groupTotals.find((x) => x.name === 'Αυτοκίνητο').cells[0], 4500); // Ιαν: περασμένος → μόνο πραγματικά
});

test('τι θα γίνει αν: από συγκεκριμένο μήνα', () => {
  const s = S();
  const ins = env(s, 'Ασφάλεια');
  const base = M.yearGrid(s, '2027', '2027-01').rows.find((r) => r.env.id === ins.id).cells;
  const w = M.yearGrid(s, '2027', '2027-01', { [ins.id]: { amount: 8000, from: '2027-05' } }).rows.find((r) => r.env.id === ins.id).cells;
  assert.equal(w[3].end, base[3].end); // Απρ ίδιο
  assert.equal(w[4].alloc, 8000);
  assert.equal(w[11].end - base[11].end, 3000 * 8); // Μάι–Δεκ
});

test('τρέχων μήνας: το πραγματικό έσοδο αντικαθιστά το αναμενόμενο', () => {
  const s = S();
  const sal = s.sources[0];
  sal.expected = 160000;
  s.tx.push({ id: 'i', kind: 'income', source: sal.id, amount: 158000, date: '2027-02-05' });
  const g = M.yearGrid(s, '2027', '2027-02');
  assert.equal(g.incomeRows[0].cells[1].value, 158000);
  assert.equal(g.incomeRows[0].cells[2].value, 160000);
});

test('έναρξη Ιανουάριο: περασμένοι μήνες χωρίς δεδομένα = εκτίμηση, με δεδομένα = πραγματικά', () => {
  const s = S();
  s.settings.startMonth = '2026-01';
  for (const e of s.envelopes) e.plan[0].from = '2026-01';
  s.sources[0].expected = 200000;
  const fuel = env(s, 'Βενζίνη'); // avg, 100/μήνα
  s.tx.push({ id: 'm', kind: 'expense', env: fuel.id, amount: 13000, date: '2026-03-10' });
  const g = M.yearGrid(s, '2026', '2026-12');
  assert.equal(g.totals[0].state, 'est');
  assert.equal(g.totals[2].state, 'past');
  assert.equal(g.incomeRows[0].cells[0].value, 200000); // Ιαν: εκτίμηση εσόδων
  assert.equal(g.incomeRows[0].cells[2].value, 0); // Μαρ: πραγματικός, δεν πέρασε έσοδο
  const f = g.rows.find((r) => r.env.id === fuel.id).cells;
  assert.equal(g.rows.find((r) => r.env.id === fuel.id).baseline, 13000); // μέσος όρος μόνο από μήνες με δεδομένα
  assert.equal(f[1].end, -6000); // Ιαν/Φεβ εκτίμηση: 100 - 130 τον μήνα
  assert.equal(f[2].end, -9000); // Μαρ πραγματικό: -60 + 100 - 130
  // ο μήνας του Excel: συνέπεια με τη σύνοψη μήνα
  assert.equal(M.monthSummary(s, '2026-03', '2026-12').envs.find((x) => x.env.id === fuel.id).end, -9000);
});

test('τι θα γίνει αν: από περασμένο μήνα και για έσοδα', () => {
  const s = S();
  s.settings.startMonth = '2026-01';
  for (const e of s.envelopes) e.plan[0].from = '2026-01';
  const sv = env(s, 'Σέρβις'); sv.forecast = 'save';
  const base = M.yearGrid(s, '2026', '2026-12');
  const w = M.yearGrid(s, '2026', '2026-12', { [sv.id]: { amount: 5000, from: '2026-01' }, ['src:' + s.sources[0].id]: { amount: 150000, from: '2026-06' } });
  const b1 = base.rows.find((r) => r.env.id === sv.id).cells, w1 = w.rows.find((r) => r.env.id === sv.id).cells;
  assert.equal(w1[11].end - b1[11].end, 2000 * 12);
  assert.equal(w.incomeRows[0].cells[4].value, 0);
  assert.equal(w.incomeRows[0].cells[5].value, 150000);
  assert.equal(w.totals[11].free - base.totals[11].free, 150000 * 7 - 2000 * 12);
});
