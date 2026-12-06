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
    keywords: '', bill: null, account: 'Τράπεζα', archivedFrom: null, order: 99 });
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
  assert.equal(M.toCents('1.600'), 160000);
  assert.equal(M.toCents('100.000'), 10000000);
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
  const sum = M.monthSummary(s, '2026-12', '2026-12');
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
  // ελληνική γραφή χιλιάδων
  r = M.parseQuick('μισθός 1.600', s);
  assert.equal(r.amount, 160000);
  r = M.parseQuick('σούπερ 1.234,50', s);
  assert.equal(r.amount, 123450);
  // όνομα πηγής εσόδου → έσοδο
  s.sources[1].name = 'Ενοίκιο';
  r = M.parseQuick('ενοίκιο 800', s);
  assert.equal(r.kind, 'income');
  assert.equal(r.source, s.sources[1].id);
});

test('CSV με ελληνικά και διαχωριστικό ;', () => {
  const s = S();
  s.tx.push({ id: '1', kind: 'expense', env: env(s, 'Γιατρός').id, amount: 1250, date: '2026-12-02', note: 'ΑΒ "μεγάλο"' });
  const csv = M.toCSV(s);
  assert.ok(csv.startsWith('﻿'));
  assert.match(csv, /"2026-12-02";"Έξοδο";"12,50";"Γιατρός"/);
  assert.match(csv, /"ΑΒ ""μεγάλο"""/);
});

test('κάθε μήνα: χαλάω όσα βάζω· κουμπαράς: μαζεύω και πληρώνω', () => {
  const s = S();
  const ins = env(s, 'Ασφάλεια'); // κουμπαράς 50/μήνα, 270 Ιαν/Ιουλ
  const sm = env(s, 'Super Market'); // κάθε μήνα 500
  const g = M.yearGrid(s, '2027', '2026-12');
  const ri = g.rows.find((r) => r.env.id === ins.id).cells;
  const rs = g.rows.find((r) => r.env.id === sm.id).cells;
  assert.equal(ri[0].expected, 27000);
  assert.equal(ri[0].end, 5000 + 5000 - 27000); // Δεκ 50 + Ιαν 50 − 270
  assert.equal(ri[5].end, ri[0].end + 5 * 5000); // μαζεύει Φεβ–Ιουν
  assert.equal(ri[6].end, ri[5].end + 5000 - 27000);
  assert.ok(rs.every((c) => c.spent === 50000 && c.end === 0)); // 500 μπαίνουν, 500 βγαίνουν
});

test('μπάρα κλεισίματος: κλειστοί μήνες μόνο πραγματικά, ανοιχτοί max(αναμενόμενο, πραγματικό)', () => {
  const s = S();
  s.settings.startMonth = '2026-01';
  for (const e of s.envelopes) e.plan[0].from = '2026-01';
  s.sources[0].expected = 200000;
  const fuel = env(s, 'Βενζίνη'); // κάθε μήνα 100
  s.tx.push({ id: 'a', kind: 'expense', env: fuel.id, amount: 13000, date: '2026-03-10' });
  s.tx.push({ id: 'b', kind: 'income', source: s.sources[0].id, amount: 160000, date: '2026-03-01' });
  let g = M.yearGrid(s, '2026', '2026-12');
  const f = () => g.rows.find((r) => r.env.id === fuel.id).cells;
  // κανένας κλειστός: μία κίνηση ΔΕΝ μηδενίζει τίποτα
  assert.equal(g.totals[2].state, 'est');
  assert.equal(f()[1].spent, 10000); // Φεβ: αναμενόμενο
  assert.equal(f()[2].spent, 13000); // Μαρ: πραγματικό > αναμενόμενο
  assert.equal(g.rows.find((r) => r.env.name === 'Super Market').cells[2].spent, 50000);
  assert.equal(g.incomeRows[0].cells[2].value, 160000);
  // κλείνω Ιαν–Μαρ
  s.settings.closed = { 2026: 3 };
  g = M.yearGrid(s, '2026', '2026-12');
  assert.equal(g.totals[0].state, 'past');
  assert.equal(g.totals[3].state, 'est');
  assert.equal(f()[0].spent, 0); // κλειστός χωρίς κινήσεις = 0
  assert.equal(f()[2].end, 3 * 10000 - 13000); // υπόλοιπο = διαφορά
  assert.equal(g.incomeRows[0].cells[0].value, 0); // κλειστός Ιαν: δεν πέρασε έσοδο
  // στα Έξοδα του Έτους ο κουμπαράς μετράει ό,τι μπαίνει, και στους κλειστούς μήνες
  const piggy = s.envelopes.filter((e) => M.forecastType(e) === 'save').reduce((a, e) => a + M.allocFor(e, '2026-03'), 0);
  assert.ok(piggy > 0);
  assert.equal(g.totals[2].saved, 160000 - 13000 - piggy);
  // ίδια νούμερα στη σύνοψη μήνα
  assert.equal(M.monthSummary(s, '2026-03', '2026-12').envs.find((x) => x.env.id === fuel.id).end, 17000);
  assert.equal(M.monthSummary(s, '2026-03', '2026-12').closed, true);
});

test('αρχικοποίηση: αλλαγή μόνο για έναν μήνα', () => {
  const e = { plan: [{ from: '2026-01', amount: 60000 }] };
  M.setPlanOnly(e, '2026-12', 80000);
  assert.equal(M.allocFor(e, '2026-11'), 60000);
  assert.equal(M.allocFor(e, '2026-12'), 80000);
  assert.equal(M.allocFor(e, '2027-03'), 60000);
  const e2 = { plan: [{ from: '2026-01', amount: 60000 }, { from: '2026-05', amount: 65000 }] };
  M.setPlanOnly(e2, '2026-03', 70000);
  assert.deepEqual(e2.plan.map((p) => [p.from, p.amount / 100]), [['2026-01', 600], ['2026-03', 700], ['2026-04', 600], ['2026-05', 650]]);
});

test('κουμπαράς: αναμενόμενη πληρωμή συγκεκριμένου μήνα και ειδοποίηση χωρίς διπλομέτρηση', () => {
  const s = S();
  s.settings.startMonth = '2026-01';
  for (const e of s.envelopes) e.plan[0].from = '2026-01';
  const tel = env(s, 'Τέλη κυκλοφορίας'); // κουμπαράς 12/μήνα
  tel.bill = { amount: 12000, month: 12, every: 12 };
  const g = M.yearGrid(s, '2026', '2026-12');
  const dec = g.rows.find((r) => r.env.id === tel.id).cells[11];
  assert.equal(dec.end, 12 * 1200 - 12000); // +24
  const b = M.billStatus(s, tel, '2026-12', '2026-12');
  assert.equal(b.ok, true); // πριν: «θα λείπουν 96 €»
  const sv = env(s, 'Σέρβις');
  sv.expect = { '2027-04': 25000 };
  const row = M.yearGrid(s, '2027', '2026-12').rows.find((r) => r.env.id === sv.id).cells;
  assert.equal(row[3].spent, 25000);
  assert.equal(row[3].end, 3000 * 16 - 25000); // Ιαν 2026 – Απρ 2027 = 16 μήνες
});

test('μετατροπή παλιών δεδομένων: προγραμματισμένες → αναμενόμενες πληρωμές', () => {
  const s = S();
  const sv = env(s, 'Σέρβις');
  s.tx.push({ id: 'p', kind: 'expense', env: sv.id, amount: 25000, date: '2027-04-15', planned: true });
  s.tx.push({ id: 'r', kind: 'expense', env: sv.id, amount: 1000, date: '2026-12-15' });
  M.migrate(s);
  assert.equal(s.tx.length, 1);
  assert.equal(sv.expect['2027-04'], 25000);
  assert.deepEqual(s.settings.closed, {});
  assert.equal(s.version, 2);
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
  assert.equal(g.totals[0].income, 155000 + 80000); // ανοιχτός Ιαν: η 2η πηγή μετράει με το αναμενόμενο
  s.settings.closed = { 2027: 1 };
  assert.equal(M.yearGrid(s, '2027', '2027-02').totals[0].income, 155000); // κλειστός: μόνο πραγματικά
});

test('σύνολα ομάδων εξόδων = σύνολο εξόδων', () => {
  const s = S();
  s.tx.push({ id: 'e', kind: 'expense', env: env(s, 'Βενζίνη').id, amount: 4500, date: '2027-01-04' });
  s.settings.closed = { 2027: 1 };
  const g = M.yearGrid(s, '2027', '2027-02');
  for (let i = 0; i < 12; i++) {
    assert.equal(g.groupTotals.reduce((a, gt) => a + gt.cells[i], 0), g.totals[i].spent);
  }
  // Ιαν κλειστός: «Κάθε μήνα» → μόνο πραγματικά· κουμπαράδες → ό,τι μπαίνει
  const piggy = s.envelopes.filter((e) => e.group === 'Αυτοκίνητο' && M.forecastType(e) === 'save').reduce((a, e) => a + M.allocFor(e, '2027-01'), 0);
  assert.equal(g.groupTotals.find((x) => x.name === 'Αυτοκίνητο').cells[0], 4500 + piggy);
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

test('πραγματικά μήνα: σύνολα ανά κατηγορία με μία κίνηση «Σύνολο μήνα»', () => {
  const s = S();
  const sm = env(s, 'Super Market'), fuel = env(s, 'Βενζίνη');
  // μία κίνηση περασμένη μία-μία
  s.tx.push({ id: 'd', kind: 'expense', env: fuel.id, amount: 4000, date: '2026-12-03' });
  let r = M.applyMonthActuals(s, '2026-12', { env: { [sm.id]: 58000, [fuel.id]: 9500 }, src: { [s.sources[0].id]: 160000 } }, '2026-12-31');
  assert.equal(r.changed, 3);
  let t = M.monthTotals(s, '2026-12');
  assert.equal(t.env[sm.id].total, 58000);
  assert.equal(t.env[fuel.id].total, 9500);
  assert.equal(t.env[fuel.id].detail, 4000); // η κίνηση που πέρασα μένει
  assert.equal(t.env[fuel.id].bulk, 5500);
  assert.equal(t.src[s.sources[0].id].total, 160000);
  // διόρθωση: ξαναγράφω σύνολο → αντικαθίσταται, δεν προστίθεται
  r = M.applyMonthActuals(s, '2026-12', { env: { [sm.id]: 61000 } }, '2026-12-31');
  assert.equal(M.monthTotals(s, '2026-12').env[sm.id].total, 61000);
  assert.equal(s.tx.filter((x) => x.bulk && x.env === sm.id).length, 1);
  // ίδιο ποσό = καμία αλλαγή
  assert.equal(M.applyMonthActuals(s, '2026-12', { env: { [sm.id]: 61000 } }).changed, 0);
  // μικρότερο από όσα πέρασα μία-μία → σφάλμα, τίποτα δεν αλλάζει
  const before = JSON.stringify(s.tx);
  r = M.applyMonthActuals(s, '2026-12', { env: { [fuel.id]: 3000, [sm.id]: 1 } });
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].detail, 4000);
  assert.equal(JSON.stringify(s.tx), before);
  // 0 σβήνει το «Σύνολο μήνα»
  M.applyMonthActuals(s, '2026-12', { env: { [sm.id]: 0 } });
  assert.equal(M.monthTotals(s, '2026-12').env[sm.id], undefined);
  // ημερομηνία
  assert.equal(M.monthEndDate('2026-02', '2026-12-06'), '2026-02-28');
  assert.equal(M.monthEndDate('2026-12', '2026-12-06'), '2026-12-06');
});

test('έσοδα: αλλαγή μόνο για έναν μήνα', () => {
  const s = S();
  const src = s.sources[0];
  src.expected = 160000;
  M.setSourceOnly(s, src, '2027-03', 120000);
  assert.equal(M.sourceExpected(src, '2027-02'), 160000);
  assert.equal(M.sourceExpected(src, '2027-03'), 120000);
  assert.equal(M.sourceExpected(src, '2027-04'), 160000);
});

test('κουμπαράς: πληρωμές σε όποιους μήνες, η καθεμία με το ποσό της', () => {
  const s = S();
  const a = env(s, 'Ασφάλεια');
  // η παλιά μορφή «κάθε 6 μήνες από Ιαν» διαβάζεται ως δύο μήνες
  assert.deepEqual(M.billsOf(a), [{ month: 1, amount: 27000 }, { month: 7, amount: 27000 }]);
  assert.deepEqual(M.billsOf({ bill: { amount: 100, month: 2, every: 3 } }).map((b) => b.month), [2, 5, 8, 11]);
  // νέα μορφή: Μαρ 270 και Σεπ 300
  a.bills = [{ month: 3, amount: 27000 }, { month: 9, amount: 30000 }];
  assert.equal(M.expectedFor(a, '2027-03'), 27000);
  assert.equal(M.expectedFor(a, '2027-09'), 30000);
  assert.equal(M.expectedFor(a, '2027-07'), 0);
  assert.equal(M.billStatus(s, a, '2027-04').due, '2027-09');
  assert.equal(M.billStatus(s, a, '2027-04').amount, 30000);
});

test('μετατροπή παλιών δεδομένων: μία πληρωμή → λίστα μηνών', () => {
  const s = S();
  M.migrate(s);
  const a = env(s, 'Ασφάλεια');
  assert.equal(a.bill, undefined);
  assert.deepEqual(a.bills, [{ month: 1, amount: 27000 }, { month: 7, amount: 27000 }]);
  assert.deepEqual(env(s, 'Ρεύμα').bills, []);
  M.migrate(s); // δεύτερη φορά: τίποτα δεν αλλάζει
  assert.equal(a.bills.length, 2);
});

test('πραγματικά έσοδα όλης της χρονιάς: όλα ή τίποτα', () => {
  const s = S();
  s.settings.startMonth = '2026-01';
  const [a, b] = s.sources;
  a.expected = 160000; a.plan = null;
  s.settings.closed = { 2026: 3 };
  // κλειστοί Ιαν–Μαρ χωρίς έσοδα → λείπουν
  assert.deepEqual(M.missingIncome(s, '2026').find((x) => x.src.id === a.id).months, ['2026-01', '2026-02', '2026-03']);
  // ένα έσοδο περασμένο μία-μία τον Φεβρουάριο
  s.tx.push({ id: 'f', kind: 'income', source: a.id, amount: 170000, date: '2026-02-05' });
  // ένα λάθος (Φεβ μικρότερο από όσα πέρασες) → δεν αλλάζει τίποτα, ούτε ο Ιανουάριος
  let r = M.applyIncomeActuals(s, { '2026-01': { [a.id]: 160000 }, '2026-02': { [a.id]: 150000 } }, '2026-12-06');
  assert.equal(r.errors[0].reason, 'below-detail');
  assert.equal(s.tx.filter((t) => t.kind === 'income').length, 1);
  r = M.applyIncomeActuals(s, { '2026-01': { [a.id]: 160000 }, '2026-02': { [a.id]: 170000 }, '2026-03': { [a.id]: 160000, [b.id]: 50000 } }, '2026-12-06');
  assert.equal(r.months, 2); // ο Φεβρουάριος έχει ήδη 1.700
  const inc = (m) => s.tx.filter((t) => t.kind === 'income' && t.source === a.id && M.ym(t.date) === m).reduce((x, t) => x + t.amount, 0);
  assert.equal(inc('2026-01'), 160000);
  assert.equal(inc('2026-03'), 160000);
  assert.equal(s.tx.find((t) => t.source === a.id && M.ym(t.date) === '2026-03').date, '2026-03-31');
  assert.equal(M.missingIncome(s, '2026').find((x) => x.src.id === a.id), undefined);
});

test('κουμπαράς στο Έτος: έξοδο = ό,τι μπαίνει, η πληρωμή βγαίνει από τα μαζεμένα', () => {
  const s = S();
  const a = env(s, 'Ασφάλεια'); // 50/μήνα, πληρωμή 270 Ιαν και Ιουλ
  const g = M.yearGrid(s, '2027', '2027-02');
  const c = g.rows.find((r) => r.env.id === a.id).cells;
  assert.equal(c[0].cost, 5000); // Ιαν: μπαίνουν 50 (όχι η πληρωμή)
  assert.equal(c[1].cost, 5000);
  assert.equal(c[0].spent, 27000); // η πληρωμή βγαίνει από τα μαζεμένα και φαίνεται στο «Στον φάκελο»
  assert.equal(c[6].end, c[5].end + 5000 - 27000);
  // τα σύνολα του Έτους μετράνε το κόστος, ίδια με τη σύνοψη μήνα και το γράφημα
  const tot = g.rows.reduce((x, r) => x + r.cells[1].cost, 0);
  assert.equal(g.totals[1].spent, tot);
  s.settings.closed = { 2027: 1 };
  s.tx.push({ id: 'p', kind: 'expense', env: a.id, amount: 27000, date: '2027-01-15' });
  const g2 = M.yearGrid(s, '2027', '2027-02');
  const sm = M.monthSummary(s, '2027-01', '2027-02');
  assert.equal(sm.cost, g2.totals[0].spent);
  assert.equal(sm.spent, 27000); // σε μετρητά πλήρωσες 270
  assert.equal(M.history(s, '2027-01', 1)[0].spent, sm.cost);
});
