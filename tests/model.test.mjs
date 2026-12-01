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
