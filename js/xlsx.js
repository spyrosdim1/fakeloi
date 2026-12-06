// Δημιουργία αρχείου Excel (.xlsx) μέσα στη συσκευή, χωρίς βιβλιοθήκες και χωρίς ίντερνετ.
// Ένα .xlsx είναι ένα zip με αρχεία XML. Εδώ γράφουμε zip χωρίς συμπίεση (stored).
import * as M from './model.js';

/* ---------- zip ---------- */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function zip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); // UTF-8 ονόματα
    h.setUint16(8, 0, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
    h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const csize = central.reduce((a, b) => a + b.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, csize, true); e.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(e.buffer)];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let p = 0; for (const b of all) { out.set(b, p); p += b.length; }
  return out;
}

/* ---------- xlsx ---------- */
const x = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const colName = (i) => { let s = ''; i++; while (i) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; };

// Στυλ: 0 κανονικό, 1 έντονο, 2 ποσό, 3 έντονο ποσό, 4 ποσό-εκτίμηση (πλάγιο, γκρι), 5 ποσό αρνητικό (κόκκινο), 6 ποσό πληρωμής (κίτρινο), 7 επικεφαλίδα
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;;[Red]\\-#,##0.00\\ &quot;€&quot;"/></numFmts>
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><i/><sz val="11"/><color rgb="FF7F7F7F"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>
<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFDE8E0"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFEF6DC"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFEEF3F2"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="9">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="1" fillId="5" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>
<xf numFmtId="164" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1"/>
<xf numFmtId="164" fontId="0" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1"/>
<xf numFmtId="0" fontId="3" fillId="4" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="0" fontId="1" fillId="5" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** cell: αριθμός, κείμενο, ή {v, s} (s = στυλ). Τα ποσά δίνονται σε ευρώ. */
function sheetXml(rows, { widths = [], freeze = null } = {}) {
  const pane = freeze ? `<sheetViews><sheetView workbookViewId="0"><pane xSplit="${freeze[0]}" ySplit="${freeze[1]}" topLeftCell="${colName(freeze[0])}${freeze[1] + 1}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>` : '';
  const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  const data = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((c, ci) => {
    if (c === null || c === undefined || c === '') return '';
    const o = typeof c === 'object' ? c : { v: c };
    const ref = `${colName(ci)}${ri + 1}`, st = o.s ? ` s="${o.s}"` : '';
    return typeof o.v === 'number'
      ? `<c r="${ref}"${st}><v>${Math.round(o.v * 100) / 100}</v></c>`
      : `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${x(o.v)}</t></is></c>`;
  }).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pane}${cols}<sheetData>${data}</sheetData></worksheet>`;
}

export function workbook(sheets) {
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${x(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: STYLES },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s.rows, s) })),
  ];
  return zip(files);
}

/* ---------- Το βιβλίο του έτους ---------- */
export function yearWorkbook(state, g) {
  const eur = (c) => c / 100;
  const head = [{ v: 'Φάκελος', s: 7 }, ...g.months.map((m) => ({ v: (m <= `${g.year}-${String((state.settings.closed || {})[g.year] || 0).padStart(2, '0')}` ? '🔒 ' : '') + M.monthLabel(m), s: 7 })), { v: 'Σύνολο', s: 7 }];
  const cellStyle = (c, key) => (key === 'end' && c.end < 0 ? 5 : c.payment ? 6 : c.state === 'past' ? 2 : 4);
  const grid = (key) => {
    const rows = [head];
    for (const gr of [...new Set(g.rows.map((r) => r.env.group))]) {
      rows.push([{ v: gr, s: 8 }]);
      for (const r of g.rows.filter((x) => x.env.group === gr)) {
        rows.push([r.env.name, ...r.cells.map((c) => ({ v: eur(c[key]), s: cellStyle(c, key) })),
          key === 'spent' ? { v: eur(r.cells.reduce((a, c) => a + c.spent, 0)), s: 3 } : '']);
      }
    }
    rows.push([]);
    const tot = (label, k, sumUp) => [{ v: label, s: 1 }, ...g.totals.map((t) => ({ v: eur(t[k]), s: t.state === 'past' ? 3 : 4 })), sumUp ? { v: eur(g.totals.reduce((a, t) => a + t[k], 0)), s: 3 } : ''];
    rows.push(tot('Έσοδα', 'income', true));
    for (const r of g.incomeRows) rows.push(['   ' + r.src.name, ...r.cells.map((c) => ({ v: eur(c.value), s: c.state === 'past' ? 2 : 4 })), { v: eur(r.cells.reduce((a, c) => a + c.value, 0)), s: 3 }]);
    rows.push(tot('Έξοδα (ανά κατηγορία)', 'spent', true));
    for (const gt of g.groupTotals) rows.push(['   ' + gt.name, ...gt.cells.map((v, i) => ({ v: eur(v), s: g.totals[i].state === 'past' ? 2 : 4 })), { v: eur(gt.cells.reduce((a, v) => a + v, 0)), s: 3 }]);
    rows.push([{ v: 'Έξοδα % εσόδων', s: 1 }, ...g.totals.map((t) => (t.income > 0 ? `${Math.round((t.spent / t.income) * 100)}%` : '')), '']);
    rows.push(tot('Αποταμίευση', 'saved', true), tot('Σε φακέλους', 'envelopes'), tot('Αδιάθετα', 'free'));
    rows.push([], [{ v: '🔒 = κλειστός μήνας (πραγματικά) · πλάγια γκρι = ανοιχτός (αρχικοποίηση) · κίτρινο = πληρωμή κουμπαρά · κόκκινο = λείπουν χρήματα από τον φάκελο' }]);
    return rows;
  };
  const kinds = { expense: 'Έξοδο', income: 'Έσοδο', move: 'Μεταφορά' };
  const name = (id) => (id === M.FREE ? 'Αδιάθετα' : state.envelopes.find((e) => e.id === id)?.name || '');
  const txRows = [['Ημερομηνία', 'Είδος', 'Ποσό', 'Φάκελος / Πηγή', 'Προς', 'Λογαριασμός', 'Σημείωση'].map((v) => ({ v, s: 7 }))];
  for (const t of state.tx.filter((t) => t.date.startsWith(g.year)).sort((a, b) => a.date.localeCompare(b.date))) {
    txRows.push([t.date, kinds[t.kind], { v: eur(t.amount), s: 2 },
      t.kind === 'income' ? state.sources.find((s) => s.id === t.source)?.name || '' : t.kind === 'move' ? name(t.from) : name(t.env),
      t.kind === 'move' ? name(t.to) : '', t.account || '', t.note || '']);
  }
  const w = [24, ...g.months.map(() => 12), 13];
  return workbook([
    { name: `Στον φάκελο ${g.year}`, rows: grid('end'), widths: w, freeze: [1, 1] },
    { name: `Έξοδα ${g.year}`, rows: grid('spent'), widths: w, freeze: [1, 1] },
    { name: `Κινήσεις ${g.year}`, rows: txRows, widths: [12, 11, 12, 24, 18, 13, 30], freeze: [0, 1] },
  ]);
}
