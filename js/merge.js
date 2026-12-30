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
  // 3.24: I moved items (section up / down, row up / down): keep my order. Items only others have stay in their place.
  const inB = new Set(base.map(x => x[key])), inM = new Set(mine.map(x => x[key]));
  const bo = base.map(x => x[key]).filter(k => inM.has(k)), mo = mine.map(x => x[key]).filter(k => inB.has(k));
  if (bo.join('\u0001') !== mo.join('\u0001')) {
    const pos = new Map(out.map((x, i) => [x[key], i])); const mineHere = mine.map(x => x[key]).filter(k => pos.has(k));
    const slots = out.map((x, i) => inM.has(x[key]) ? i : -1).filter(i => i >= 0); const byKey = new Map(out.map(x => [x[key], x])); const res = out.slice();
    slots.forEach((slot, n) => { res[slot] = byKey.get(mineHere[n]); });
    return res;
  }
  return out;
}
function mergeSection(cur, base, mine) {
  const { rows: cr, ...cRest } = cur, { rows: br, ...bRest } = base, { rows: mr, ...mRest } = mine;
  const out = mergeObj(cRest, bRest, mRest);
  if (cr || mr) out.rows = mergeKeyed(cr, br, mr, 'k', (c, b, m) => mergeObj(c, b, m));
  out.def = copy(mine.def && ((mine.def.rev || 0) > ((cur.def || {}).rev || 0)) ? mine.def : (cur.def || mine.def)); // 3.23: a newer checklist layout (higher rev) is kept when saving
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

/* 3.18: fire pump flow meter test (NFPA 25 8.3.3 / NFPA 20 limits). Readings in sec.flow = { p0:{f,s,d,rpm,a}, p100:{…}, p150:{…} };
   pump details in sec.fields. Net pressure = discharge − suction; limits: churn ≤ 140 %, 100 % ≥ 95 %, 150 % ≥ 65 % of rated pressure. */
(function (root) {
  const POINTS = [{ id: 'p0', name: 'No flow (churn)', ar: 'بدون تدفق', pct: 0, max: 1.40 }, { id: 'p100', name: '100% flow', ar: 'تدفق 100%', pct: 100, min: 0.95 }, { id: 'p150', name: '150% flow', ar: 'تدفق 150%', pct: 150, min: 0.65 }];
  const READ = [{ k: 'f', label: 'Flow', ar: 'التدفق' }, { k: 's', label: 'Suction', ar: 'ضغط السحب' }, { k: 'd', label: 'Discharge', ar: 'ضغط الطرد' }, { k: 'rpm', label: 'Speed', ar: 'السرعة' }, { k: 'a', label: 'Amps', ar: 'التيار' }];
  const num = v => { const t = String(v == null ? '' : v).replace(',', '.').trim(); if (t === '') return null; const n = Number(t); return isFinite(n) ? n : null; };
  const r1 = n => Math.round(n * 100) / 100;
  function calc(sec) {
    const F = (sec && sec.fields) || {}, R = (sec && sec.flow) || {};
    const rp = num(F.rated_pressure), rq = num(F.rated_flow), pu = F.pressure_unit || 'bar', fu = F.flow_unit || 'GPM';
    const pts = POINTS.map(P => { const v = R[P.id] || {}; const s = num(v.s), d = num(v.d), f = num(v.f);
      const net = s != null && d != null ? r1(d - s) : null; const lim = rp != null && rp > 0 ? r1(rp * (P.max || P.min)) : null;
      const pass = net == null || lim == null ? null : P.max ? net <= lim : net >= lim;
      return { ...P, f, s, d, rpm: num(v.rpm), a: num(v.a), net, lim, limTxt: lim == null ? '' : (P.max ? '≤ ' : '≥ ') + lim + ' ' + pu, pass }; });
    const issues = pts.filter(p => p.pass === false).map(p => p.max ? `${p.name}: net ${p.net} ${pu} above limit ${p.lim} ${pu}` : `${p.name}: net ${p.net} ${pu} below limit ${p.lim} ${pu}`);
    const entered = pts.filter(p => p.net != null).length;
    const overall = !entered ? '' : issues.length ? 'Unsatisfactory' : entered === 3 && rp ? 'Satisfactory' : 'Incomplete';
    return { rp, rq, pu, fu, pts, issues, entered, overall };
  }
  const api = { POINTS, READ, calc, num };
  if (typeof module !== 'undefined' && module.exports) module.exports.DFFlow = api; else root.DFFlow = api;
})(typeof window !== 'undefined' ? window : globalThis);
