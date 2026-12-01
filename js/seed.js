// Αρχικοί, γενικοί φάκελοι. Τα ποσά είναι 0: τα ορίζεις στην εφαρμογή
// ή κάνεις «Επαναφορά» από ένα δικό σου αρχείο ρυθμίσεων (.json).
import { uid } from './model.js';

const e = (group, name, keywords = '', extra = {}) => ({
  id: uid(), group, name, opening: 0, plan: [], keywords,
  autopay: false, bill: null, account: null, archivedFrom: null, ...extra,
});

export function seedState(startMonth) {
  return {
    version: 1,
    settings: { startMonth, openingFree: 0, lastBackup: null },
    accounts: ['Κάρτα', 'Μετρητά', 'Τράπεζα'],
    sources: [
      { id: uid(), name: 'Μισθός', expected: 0, keywords: 'μισθοσ' },
      { id: uid(), name: 'Άλλα έσοδα', expected: 0, keywords: '' },
    ],
    envelopes: [
      e('Σπίτι', 'Super Market', 'σουπερ,μαρκετ,τροφιμα,ψωνια'),
      e('Σπίτι', 'Ρεύμα', 'δεη,ρευμα'),
      e('Σπίτι', 'Νερό', 'νερο,δευα'),
      e('Σπίτι', 'Θέρμανση', 'πετρελαιο,θερμανση,ξυλα,πελετ'),
      e('Σπίτι', 'Τηλέφωνο', 'τηλεφωνο,κινητο,internet'),
      e('Σπίτι', 'Εφορία', 'εφορια,φοροσ,ενφια', { forecast: 'save' }),
      e('Σπίτι', 'Διάφορα', 'διαφορα'),
      e('Αυτοκίνητο', 'Βενζίνη', 'βενζινη,καυσιμα,diesel'),
      e('Αυτοκίνητο', 'Ασφάλεια', 'ασφαλεια,ασφαλιστρα', { forecast: 'save' }),
      e('Αυτοκίνητο', 'Τέλη κυκλοφορίας', 'τελη', { forecast: 'save' }),
      e('Αυτοκίνητο', 'Σέρβις', 'σερβισ,λαστιχα,συνεργειο,κτεο', { forecast: 'save' }),
      e('Παιδί', 'Γιατρός', 'γιατροσ,παιδιατροσ,φαρμακειο'),
      e('Παιδί', 'Πάνες', 'πανεσ'),
      e('Διακοπές', 'Ταξίδια', 'ταξιδι,διακοπεσ,ξενοδοχειο', { forecast: 'save' }),
    ].map((x, i) => ({ ...x, order: i, plan: [{ from: startMonth, amount: 0 }] })),
    tx: [],
  };
}
