/* Diamond Falcon FSMS — read an old PPM report (PDF) and build the site's equipment list from it.
   Only the facilities are taken (numbers, locations, types, capacities, pumps, panels…), never the old ✓ / ✗ marks.
   Works on the phone (no internet): pdf.js reads the text and its position, then each page's table is rebuilt. */
(function (root) {
'use strict';
const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
const isMark = s => /^[✓✔☓✗✘×xX√]$|^(ok|yes|no|n\/a|na|nil|open|close|closed)$/i.test(norm(s));
const isInt = s => /^\d{1,3}$/.test(norm(s));

// ---------------------------------------------------------------- which system is this page?
const SYSTEMS = [
  { re: /portable\s*fm\s*-?\s*200|clean\s*agent\s*ext|fm\s*-?\s*200\s*ext/i, key: 'clean_agent_ext' },
  { re: /extinguisher/i, key: 'fire_extinguisher' },
  { re: /hose\s*reel|landing\s*valve|hose\s*cabinet/i, key: 'hose_reel' },
  { re: /fm\s*-?\s*200|fire\s*-?\s*pro|wet\s*chemical|suppression|novec|co2\s*system|foam\s*tank|kitchen\s*hood/i, key: 'clean_agent' },
  { re: /emergency\s*light|exit\s*sign/i, key: 'emergency_light' },
  { re: /detector/i, key: 'detectors' },
  { re: /fire\s*alarm/i, key: 'fire_alarm' },
  { re: /diesel\s*pump|diesel\s*fire\s*pump|fire\s*diesel/i, key: 'pump', pump: 'Diesel Pump' },
  { re: /jockey/i, key: 'pump', pump: 'Jockey Pump' },
  { re: /electric(al)?\s*(fire\s*)?pump|fire\s*electric/i, key: 'pump', pump: 'Electric Pump' },
  { re: /fire\s*pump|pump\s*system/i, key: 'pump', pump: '' },
  { re: /stair(well|case)?\s*pressuri/i, key: 'stairwell' },
  { re: /sprinkler/i, key: 'sprinkler' },
  { re: /hydrant/i, key: 'hydrant' },
];
const LABELS = { fire_extinguisher: 'Fire extinguishers', clean_agent_ext: 'Clean agent extinguishers', hose_reel: 'Fire hose reels / cabinets', clean_agent: 'Fire suppression systems (FM-200 / Fire-Pro / Wet chemical)',
  emergency_light: 'Emergency lights', detectors: 'Detectors', fire_alarm: 'Fire alarm', fire_pumps: 'Fire pumps', stairwell: 'Stairwell pressurization', sprinkler: 'Sprinkler system', hydrant: 'Fire hydrants' };

// ---------------------------------------------------------------- page → lines
function toLines(items) {
  const its = items.filter(i => norm(i.s)).map(i => ({ ...i, s: norm(i.s), cx: i.x + i.w / 2, cy: i.y + i.h / 2 })).sort((a, b) => a.cy - b.cy || a.x - b.x);
  const lines = [];
  for (const it of its) { const l = lines.find(L => Math.abs(L.cy - it.cy) < Math.max(2.2, it.h * 0.45)); if (l) { l.items.push(it); l.cy = (l.cy * (l.items.length - 1) + it.cy) / l.items.length; } else lines.push({ cy: it.cy, items: [it] }); }
  lines.sort((a, b) => a.cy - b.cy);
  lines.forEach(l => { l.items.sort((a, b) => a.x - b.x); l.text = l.items.reduce((t, it, i) => t + (i ? (it.x - (l.items[i - 1].x + l.items[i - 1].w) > 6 ? '  ' : ' ') : '') + it.s, ''); });
  return { its, lines };
}
const valAfter = (text, re) => { const m = text.match(re); return m ? norm(m[1].split(/\s{2,}/)[0]).replace(/[,:]$/, '') : ''; };

function pageInfo(page) {
  const { its, lines } = toLines(page.items);
  const iSite = lines.findIndex(l => /site\s*location|project\s*name/i.test(l.text));
  const titleLines = (iSite > 0 ? lines.slice(0, iSite) : lines.slice(0, 1)).map(l => l.text).filter(t => norm(t).length > 2);
  const title = norm(titleLines.join(' '));
  const head = lines.slice(Math.max(0, iSite), Math.max(0, iSite) + 8).map(l => l.text).join('\n');
  const sys = SYSTEMS.find(s => s.re.test(title)) || null;
  return { its, lines, title, sys,
    project: valAfter(head, /project\s*name\s*:?\s*(.+)/i), location: valAfter(head, /site\s*location\s*:?\s*(.+)/i),
    area: valAfter(head, /dept\.?\s*\/?\s*area\s*:?\s*(.+)/i), engineer: valAfter(head, /engineer\s*:?\s*(.+)/i),
    tech1: valAfter(head, /technician\s*-?\s*1\s*:?\s*(.+)/i), tech2: valAfter(head, /technician\s*-?\s*2\s*:?\s*(.+)/i) };
}

// ---------------------------------------------------------------- equipment tables
const CODE_RE = /^(FHR|FHC|LV|HR|FEX|EXT|EL)\s*[-_ ]?\s*\d{1,4}[A-Z]?$/i;
const FIELD_RE = [ // header word → field
  ['serial', /serial/i],
  ['qty', /^number$/i],
  ['location', /checkpoint|location|area|protected/i],
  ['capacity', /capacity|size|weight/i],
  ['type', /^type$|suppression|agent|^kind$/i],
  ['level', /^level|^floor/i],
  ['sr', /^sr\.?|^s\.?\s*no|^no\.?$|^valve$/i],
  ['remarks', /remark/i],
];
function parseTable(info) {
  const { lines, its } = info;
  const iDate = lines.findIndex(l => /inspection\s*date/i.test(l.text));
  let iEnd = lines.findIndex((l, i) => i > iDate && l.items.some(it => /^note\b|signature|^comments?\b|^dffs\b/i.test(it.s)));
  if (iEnd < 0) iEnd = lines.length;
  const yStop = iEnd < lines.length ? Math.min(...lines[iEnd].items.map(it => it.y)) : 1e9;
  // the first data row: a line starting with "1" at the left edge, after the header
  const leftX = Math.min(...its.map(i => i.x));
  const srH = lines.slice(Math.max(0, iDate) + 1, iEnd).flatMap(l => l.items).find(it => /^sr\.?|^s\.?\s*no|^valve$/i.test(it.s));
  const srMax = srH ? Math.max(srH.x + srH.w + 8, leftX + 25) : leftX + 45;
  const isAnchor = it => isInt(it.s) && it.x < srMax && it.x < leftX + 60;
  let iData = -1;
  for (let i = Math.max(0, iDate) + 1; i < iEnd; i++) { const f = lines[i].items.find(isAnchor); if (f) { const nx = lines.slice(i + 1, Math.min(iEnd, i + 5)).map(l => l.items.find(isAnchor)).find(Boolean); if (!nx || +nx.s === +f.s + 1) { iData = i; break; } } } // continuation pages start at 21, 41…
  if (iData < 0) return [];
  const anchors = [];
  for (let i = iData; i < iEnd; i++) { const a = lines[i].items.find(isAnchor); if (a && a.cy < yStop) anchors.push({ y: a.cy, n: +a.s, x: a.x + a.w }); }
  if (!anchors.length) return [];
  const gap = anchors.length > 1 ? anchors[1].y - anchors[0].y : 14; const yHead = anchors[0].y - Math.min(gap / 2 + 1, 12); // text just above row 1 belongs to row 1
  const header = lines.slice(Math.max(0, iDate) + 1, iData).filter(l => l.cy < yHead).flatMap(l => l.items);
  const yTop = lines[iData].cy - 40, yBot = Math.min(yStop, anchors[anchors.length - 1].y + 40);
  const srRight = Math.max(...anchors.map(a => a.x)) + 2;
  const fieldOf = h => { for (const [f, re] of FIELD_RE) if (re.test(h.s)) return f; return null; };
  const cols = header.map(h => ({ cx: h.cx, f: fieldOf(h), s: h.s }));
  // every text piece in the table → nearest column (by header position) and to a row
  const hdr = new Set(header); const body = its.filter(it => !hdr.has(it) && it.cy > yTop && it.cy < yBot && it.x >= srRight - 1 && !isAnchor(it) && !isMark(it.s));
  const rows = anchors.map(a => ({ n: a.n, y: a.y, cells: {} }));
  const colFor = it => { let best = null, d = 1e9; for (const c of cols) { const dd = Math.abs(c.cx - it.cx); if (dd < d) { d = dd; best = c; } } return best; };
  const pieces = body.map(it => ({ it, c: colFor(it) })).filter(p => p.c && p.c.f && p.c.f !== 'sr');
  const onAnchor = (r, f) => pieces.some(p => p.c.f === f && Math.abs(p.it.cy - r.y) < 3);
  for (const p of pieces) {
    const f = p.c.f; const y = p.it.cy;
    let i = rows.findIndex(r => r.y > y + 3); if (i < 0) i = rows.length; // first row below this piece
    const below = rows[i], above = rows[i - 1]; let target = null;
    if (above && Math.abs(above.y - y) < 3) target = above;
    else if (below && Math.abs(below.y - y) < 3) target = below;
    else {
      const okAbove = above && (y - above.y) < 26, okBelow = below && !onAnchor(below, f) && (below.y - y) < 26;
      if (okAbove && okBelow) target = (y - above.y) <= (below.y - y) ? above : below; else target = okAbove ? above : okBelow ? below : null;
    }
    if (target) (target.cells[f] = target.cells[f] || []).push(p.it);
  }
  return rows.map(r => { if (r.y >= yStop) return null;
    const get = f => { const a = (r.cells[f] || []).sort((p, q) => (Math.abs(p.cy - q.cy) < 2 ? 0 : p.cy - q.cy) || p.x - q.x); // pieces on one line close together are one word (Villa-101)
      return norm(a.reduce((t, it, i) => { const pv = a[i - 1]; return t + (pv && Math.abs(pv.cy - it.cy) < 2 && it.x - (pv.x + pv.w) < 1.5 ? '' : ' ') + it.s; }, '')); };
    let o = { location: get('location'), type: get('type'), capacity: get('capacity'), level: get('level'), serial: get('serial'), qty: get('qty') };
    // equipment numbers (FHR-01, FHC-1…) may sit in any column
    for (const k of ['level', 'location', 'type']) { const parts = o[k].replace(/\b(FHR|FHC|LV|HR|FE|EL|CA)\s*-\s*(\d)/gi, '$1-$2').split(' '); const ci = parts.findIndex(p => CODE_RE.test(p)); if (ci >= 0 && !o.ref) { o.ref = parts[ci].toUpperCase().replace(/\s+/g, ''); parts.splice(ci, 1); o[k] = parts.join(' '); } }
    const lv = o.level; if (lv && !o.ref && CODE_RE.test(lv.replace(/\s/g, ''))) { o.ref = lv; o.level = ''; }
    o.capacity = o.capacity.replace(/(\d)\s*(kg|lb|ltr|l)\b/i, '$1 $2').replace(/\bkg\b/i, 'kg');
    return o;
  }).filter(o => o && (o.location || o.ref));
}

// ---------------------------------------------------------------- PDFs made by this app
const KEEP = c => c.type === 'code' || c.registry || ['floor', 'location', 'level', 'qty', 'kind', 'valve_pos', 'mounting'].includes(c.key);
// (1) every app PDF carries the site's equipment list (no results) in its document properties – rebuilt exactly
function fromEmbedded(d) {
  return { project: d.site || '', client: d.client || (d.header || {}).client_name || '', address: d.address || (d.header || {}).site_location || '', kind: d.kind || '', madeBy: d.made_by || '', engineer: (d.header || {}).engineer || '', tech1: (d.header || {}).technician1 || '', tech2: (d.header || {}).technician2 || '', exact: true, skipped: [],
    groups: (d.sections || []).map(x => ({ key: x.template, unit: x.unit || '', label: x.title || x.template, rows: x.rows || [], fields: x.fields || {}, pages: [], native: true, title: x.title })) };
}
const up = s => norm(s).toUpperCase();
const isAppPdf = infos => infos.some(i => i.lines.some(l => /generated\s+\d{1,2}\s+\w{3}\s+\d{4}/i.test(l.text) && /page\s+\d+\s+of\s+\d+/i.test(l.text) || /page\s+\d+\s+of\s+\d+/i.test(l.text) && /^[A-Z]{2,}-[A-Z]+-\d{4}-\d+/.test(norm(l.text))));
// (2) app PDFs made before the hidden copy existed: read the app's own page layout
function analyseApp(infos, templates) {
  const out = { project: '', engineer: '', tech1: '', tech2: '', groups: [], skipped: [], app: true };
  const p1 = infos[0] ? infos[0].lines.map(l => l.text).join('\n') : '';
  out.project = valAfter(p1, /project\s*\/\s*site\s+(.+)/i); out.engineer = valAfter(p1, /inspector\s*\/\s*engineer\s+(.+)/i);
  out.tech1 = valAfter(p1, /technician-1\s+(.+)/i); out.tech2 = valAfter(p1, /technician-2\s+(.+)/i);
  const tplFor = title => { const t = up(title.replace(/\(continued\)/i, '').split(' — ')[0]); return templates.find(x => up(x.definition.title || x.name) === t) || templates.find(x => t.startsWith(up(x.definition.title || x.name))) || null; };
  let cur = null;
  infos.forEach((info, pi) => {
    const L = info.lines.filter(l => !/page\s+\d+\s+of\s+\d+|generated\s+\d|kingdom of saudi arabia/i.test(l.text));
    const bar = L.find(l => /[A-Z]{4,}/.test(l.text) && !/^\d/.test(norm(l.text)));
    if (!bar) return;
    const barText = norm(bar.items.filter((it, i, a) => i === 0 || it.x - (a[i - 1].x + a[i - 1].w) < 25).map(i => i.s).join(' ')); // section title (without the standard on the right)
    const cont = /\(continued\)/i.test(barText);
    if (/^(MONTHLY|QUARTERLY|SEMI|ANNUAL|WEEKLY)?\s*PPM INSPECTION REPORT|DEFICIENCIES|PHOTO RECORD/i.test(barText)) { cur = null; return; }
    const tpl = tplFor(barText);
    if (!tpl) { out.skipped.push({ page: pi + 1, title: barText }); cur = null; return; }
    const unit = (barText.replace(/\s*\(continued\)/i, '').split(' — ')[1] || '').trim();
    if (!cont || !cur || cur.key !== tpl.key) { cur = { key: tpl.key, unit: unit ? unit.toLowerCase().replace(/(^|[\s\-\/(])(\w)/g, (m, p, c) => p + c.toUpperCase()) : '', label: tpl.name, rows: [], fields: {}, pages: [], native: true, _t: tpl }; out.groups.push(cur); }
    cur.pages.push(pi + 1);
    const cols = (tpl.definition.columns || []).filter(c => !c.detail && c.pdf !== false);
    const below = L.filter(l => l.cy > bar.cy + 1);
    // rows of a table: anchors in the first column, every other text piece goes to the nearest anchor band (cells are vertically centred)
    const bandsOf = (lines, isAnchorItem) => { const an = []; lines.forEach(l => l.items.forEach(it => { if (isAnchorItem(it)) an.push(it); }));
      return an.map((a, k) => ({ a, lo: k ? (an[k - 1].cy + a.cy) / 2 : a.cy - 30, hi: k < an.length - 1 ? (a.cy + an[k + 1].cy) / 2 : a.cy + 30, cells: {} })); };
    const stopAt = lines => { const k = lines.findIndex(l => /^note:|^comments:/i.test(norm(l.text))); return k < 0 ? lines : lines.slice(0, k); };
    if (tpl.mode === 'table' && tpl.definition.transpose) { // one column per pump
      const heads = []; below.forEach((l, k) => { if (/^item$/i.test(norm(l.items[0].s))) heads.push(k); });
      heads.forEach((h, hn) => {
        const head = below[h]; const pc = head.items.slice(1); if (!pc.length) return;
        const block = stopAt(below.slice(h + 1, hn < heads.length - 1 ? heads[hn + 1] : below.length));
        // pump headings may wrap: collect all heading pieces between the "Item" line and the first label
        const labelRight = pc[0].x - 6; const centers = pc.map(it => it.cx); const base = cur.rows.length;
        pc.forEach(() => cur.rows.push({}));
        const firstLabelY = (block.find(l => l.items[0].x < labelRight && cols.some(c => up(c.label) === up(l.items[0].s))) || { cy: 1e9 }).cy;
        const headTxt = centers.map(() => []);
        [head, ...block.filter(l => l.cy < firstLabelY - 2)].forEach(l => l.items.forEach(it => { if (it === head.items[0]) return; let j = 0, d = 1e9; centers.forEach((c, k) => { if (Math.abs(c - it.cx) < d) { d = Math.abs(c - it.cx); j = k; } }); headTxt[j].push(it.s); }));
        headTxt.forEach((t, k) => { const [a, b] = norm(t.join(' ')).split(' – '); const row = cur.rows[base + k]; if (a && !/^pump \d+$/i.test(a)) row.code = a; if (b) row.pump_type = b; });
        const bands = bandsOf(block.filter(l => l.cy >= firstLabelY - 2), it => it.x < labelRight && cols.some(c => up(c.label) === up(it.s)));
        block.forEach(l => l.items.forEach(it => { if (it.x < labelRight) return; const b = bands.find(b => it.cy >= b.lo && it.cy < b.hi); if (!b) return; let j = 0, d = 1e9; centers.forEach((c, k) => { if (Math.abs(c - it.cx) < d) { d = Math.abs(c - it.cx); j = k; } }); (b.cells[j] = b.cells[j] || []).push(it); }));
        bands.forEach(b => { const col = cols.find(c => up(c.label) === up(b.a.s)); if (!col || col.type === 'check' || col.result || !KEEP(col)) return;
          Object.entries(b.cells).forEach(([j, a]) => { const v = norm(a.sort((p, q) => p.cy - q.cy || p.x - q.x).map(i => i.s).join(' ')); if (v && v !== '—') cur.rows[base + +j][col.key] = v; }); });
      });
      return;
    }
    if (tpl.mode === 'table') {
      const hi = below.findIndex(l => /^sr\.?$/i.test(norm(l.items[0].s)) && l.items.length > 2);
      if (hi < 0) return;
      const head = below[hi]; const hItems = head.items.slice(1);
      const hcols = hItems.map(it => ({ it, col: cols.find(c => up(c.short || c.label) === up(it.s)) || cols.find(c => up(c.short || c.label).startsWith(up(it.s))) }));
      // a cell's text starts after the right end of the previous column's heading (text is left-aligned, checks centred)
      const colOf = it => { let best = hcols[0]; for (let k = 1; k < hcols.length; k++) if (it.x >= hcols[k - 1].it.x + hcols[k - 1].it.w - 0.5) best = hcols[k]; return best; };
      const srRight = Math.min(head.items[0].x + head.items[0].w + 3, hItems[0].x - 1);
      const block = stopAt(below.slice(hi + 1));
      const bands = bandsOf(block, it => isInt(it.s) && it.x < srRight);
      block.forEach(l => l.items.forEach(it => { if (it.x < srRight) return; const b = bands.find(b => it.cy >= b.lo && it.cy < b.hi); if (!b) return; const c = colOf(it); if (!c.col || !KEEP(c.col)) return; (b.cells[c.col.key] = b.cells[c.col.key] || []).push(it); }));
      bands.forEach(b => { const o = {}; Object.entries(b.cells).forEach(([k, a]) => { const v = norm(a.sort((p, q) => p.cy - q.cy || p.x - q.x).map(i => i.s).join(' ')); if (v && v !== '—') o[k] = v; }); if (Object.keys(o).length) cur.rows.push(o); });
      return;
    }
    // checklist: the details table above the items (Dept. / Area, panel make…)
    const flds = tpl.definition.fields || [];
    for (const ln of below.slice(0, 6)) { if (/^sr\.?$/i.test(norm(ln.items[0].s))) break;
      ln.items.forEach((it, i) => { const f = flds.find(f => up(f.label) === up(it.s)); const nx = ln.items[i + 1]; if (f && nx && !flds.some(g => up(g.label) === up(nx.s))) cur.fields[f.key] = norm(nx.s); }); }
  });
  out.groups.forEach(g => { delete g._t; });
  return out;
}

// ---------------------------------------------------------------- whole report
function analyse(pages, opts = {}) {
  if (opts.embedded) return fromEmbedded(opts.embedded);
  const infos = pages.map(pageInfo);
  if (isAppPdf(infos) && opts.templates) { const r = analyseApp(infos, opts.templates); if (r.groups.length) return r; }
  const common = k => { const c = {}; infos.forEach(i => { if (i[k]) c[i[k]] = (c[i[k]] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1]).map(e => e[0])[0] || ''; };
  const out = { project: common('project'), location: common('location'), engineer: common('engineer'), tech1: common('tech1'), tech2: common('tech2'), groups: [], skipped: [] };
  const group = (key, unit) => { let g = out.groups.find(x => x.key === key && (x.unit || '') === (unit || '')); if (!g) out.groups.push(g = { key, unit: unit || '', label: LABELS[key] || key, rows: [], pages: [], kind: '' }); return g; };
  const pumps = group('fire_pumps', ''); let pumpPages = 0;
  infos.forEach((info, i) => {
    const pn = i + 1;
    if (!info.sys) { out.skipped.push({ page: pn, title: info.title }); return; }
    const k = info.sys.key;
    if (k === 'pump') {
      pumpPages++;
      const type = info.sys.pump; const area = info.area;
      const name = [type || 'Fire Pump', area].filter(Boolean).join(' – ');
      if (!pumps.rows.some(r => r.name === name)) pumps.rows.push({ pump_type: type, name, area });
      pumps.pages.push(pn); return;
    }
    if (['fire_alarm', 'stairwell', 'sprinkler', 'hydrant'].includes(k)) { const g = group(k, info.area); g.pages.push(pn); return; }
    const g = group(k, ''); g.pages.push(pn);
    if (k === 'clean_agent') g.kind = norm(info.title.replace(/inspection.*$/i, ''));
    const rows = parseTable(info);
    rows.forEach(r => g.rows.push(r));
  });
  // a general "fire pump system" checklist names no pumps: offer the usual set, the technician deletes what is not there
  if (pumps.rows.length && pumps.rows.every(r => !r.pump_type)) {
    pumps.rows = []; pumps.generic = true;
    [['Electric Pump', 'Main Electric Pump'], ['Jockey Pump', 'Jockey Pump'], ['Diesel Pump', 'Diesel Pump']].forEach(([t, n]) => pumps.rows.push({ pump_type: t, name: n }));
  } else pumps.rows = pumps.rows.filter(r => r.pump_type || pumps.rows.length === 1);
  out.groups = out.groups.filter(g => g.pages.length);
  // suppression / clean agent: only real agent names stay in "type"; other words there are the level / area
  const AGENT = /^(novec|1230|fm-?200|fm|200|co2|foam|ansul|r-?102|wet|chemical|fe-?36|dcp|dcpa|fire-?pro|aerosol|inergen|clean|agent)$/i;
  out.groups.filter(g => g.key === 'clean_agent' || g.key === 'clean_agent_ext').forEach(g => g.rows.forEach(r => {
    const w = norm(r.type).split(' ').filter(Boolean); const t = w.filter(x => AGENT.test(x)), rest = w.filter(x => !AGENT.test(x));
    r.type = [...new Set(t.map(x => x.toLowerCase()))].join(' '); if (rest.length) r.level = norm([r.level, rest.join(' ')].join(' ')); }));
  // suppression: system type from the row text or the page title
  out.groups.filter(g => g.key === 'clean_agent').forEach(g => g.rows.forEach(r => { const t = (r.type + ' ' + g.kind).toLowerCase();
    r.type = /novec/.test(t) ? 'Novec 1230' : /fire\s*-?\s*pro|aerosol/.test(t) ? 'Fire-Pro (Aerosol)' : /wet\s*chem|kitchen/.test(t) ? 'Wet Chemical (Ansul R-102)' : /foam/.test(r.type.toLowerCase()) ? 'Foam' : /co2/.test(r.type.toLowerCase()) ? 'CO2' : /fm\s*-?\s*200/.test(t) ? 'FM-200' : (r.type || ''); }));
  return out;
}

// ---------------------------------------------------------------- browser: read the PDF file
async function readPdf(file, onProgress) {
  const lib = root.pdfjsLib; if (!lib) throw new Error('PDF reader not loaded');
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await lib.getDocument({ data, isEvalSupported: false }).promise; const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const pg = await doc.getPage(p); const vp = pg.getViewport({ scale: 1 }); const tc = await pg.getTextContent();
    pages.push({ w: vp.width, h: vp.height, items: tc.items.filter(i => i.str && i.str.trim()).map(i => { const h = Math.abs(i.transform[3]) || i.height || 8; return { s: i.str, x: i.transform[4], y: vp.height - i.transform[5] - h, w: i.width, h }; }) });
    if (onProgress) onProgress(p, doc.numPages);
  }
  let embedded = null;
  try { const md = await doc.getMetadata(); const kw = (md && md.info && md.info.Keywords) || ''; const i = kw.indexOf('DFFSMS1:'); if (i >= 0) embedded = JSON.parse(decodeURIComponent(escape(atob(kw.slice(i + 8).trim())))); } catch (e) { console.warn('no embedded data', e); }
  if (!embedded && !pages.some(p => p.items.length > 5)) throw new Error('This PDF has no readable text (it is a scanned picture). Please use the PDF made from Excel / Word.');
  pages.embedded = embedded;
  return pages;
}

const api = { analyse, readPdf, parseTable, pageInfo, LABELS };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DFImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
