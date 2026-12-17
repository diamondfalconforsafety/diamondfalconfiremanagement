/* Three-way merge used for team work on the same report.
   merge(current, base, mine): apply what *I* changed (base → mine) on top of the latest
   server copy (current), so two technicians editing different items never overwrite each other.
   Granularity: header fields, sections (added / removed), table rows (by row key) and each cell,
   checklist answers per item, form fields. If both changed the same cell, the latest save wins. */
(function (root) {
'use strict';
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const copy = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

function mergeObj(cur, base, mine) {
  cur = isObj(cur) ? cur : {}; base = isObj(base) ? base : {}; mine = isObj(mine) ? mine : {};
  const out = copy(cur);
  for (const k of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    if (same(base[k], mine[k])) continue;          // I did not touch it
    if (!(k in mine)) { delete out[k]; continue; } // I removed it
    if (isObj(mine[k]) && isObj(base[k]) && isObj(cur[k])) out[k] = mergeObj(cur[k], base[k], mine[k]);
    else out[k] = copy(mine[k]);
  }
  return out;
}
function mergeKeyed(cur, base, mine, key, mergeItem) {
  cur = cur || []; base = base || []; mine = mine || [];
  const B = new Map(base.map(x => [x[key], x])), M = new Map(mine.map(x => [x[key], x]));
  const out = [];
  for (const c of cur) {
    const id = c[key];
    if (B.has(id) && !M.has(id)) continue;                         // I deleted it
    if (B.has(id) && M.has(id)) out.push(mergeItem(c, B.get(id), M.get(id)));
    else out.push(copy(c));                                        // someone else's / untouched
  }
  const have = new Set(out.map(x => x[key]));
  mine.forEach((m, i) => {                                         // my new items, placed after their neighbour
    if (B.has(m[key]) || have.has(m[key])) return;
    let at = out.length;
    for (let j = i - 1; j >= 0; j--) { const p = out.findIndex(x => x[key] === mine[j][key]); if (p >= 0) { at = p + 1; break; } }
    out.splice(at, 0, copy(m)); have.add(m[key]);
  });
  return out;
}
function mergeSection(cur, base, mine) {
  const { rows: cr, ...cRest } = cur, { rows: br, ...bRest } = base, { rows: mr, ...mRest } = mine;
  const out = mergeObj(cRest, bRest, mRest);
  if (cr || mr) out.rows = mergeKeyed(cr, br, mr, 'k', (c, b, m) => mergeObj(c, b, m));
  out.def = copy(cur.def || mine.def);
  return out;
}
function mergeReport(cur, base, mine) {
  return {
    header: mergeObj(cur.header, base.header, mine.header),
    sections: mergeKeyed(cur.sections, base.sections, mine.sections, 'key', mergeSection),
  };
}
const api = { mergeReport, mergeObj, same, copy };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DFMerge = api;
})(typeof window !== 'undefined' ? window : globalThis);

/* Checklist items: an item may have its own answers (options / goodOptions), a "next action" choice (actions),
   number readings instead of Yes / No (readings), and follow another item (autoFrom). Shared by the editor,
   the report and the deficiency count so they always agree. */
(function (root) {
  const I = {
    opts: (d, it) => (it && it.options) || (d && d.options) || ['Yes', 'No', 'N/A'],
    goodList: (d, it) => (it && it.goodOptions) || (d && d.goodOptions) || ['Yes', 'N/A'],
    // a typed reading is never a deficiency; otherwise the answer must be one of the good ones
    bad(d, it, a) { if (!a || !a.value) return false; if (it && it.readings) return false; return !I.goodList(d, it).includes(a.value); },
    readingText: (it, a) => (it.readings || []).map(r => (a && a[r.key] !== undefined && a[r.key] !== '') ? `${a[r.key]} V` : '').filter(Boolean).join(' / '),
    remarks: (it, a) => [a && a.action ? 'Next action: ' + a.action : '', (a && a.remarks) || ''].filter(Boolean).join(' – '),
  };
  if (typeof module !== 'undefined' && module.exports) module.exports.DFItem = I; else root.DFItem = I;
})(typeof window !== 'undefined' ? window : globalThis);
