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

// pieces printed right next to each other on one line are one text ("AL NAKHEEL Building" "–" "F1" → one location)
function joinTight(items) {
  const its = items.filter(i => norm(i.s)).map(i => ({ ...i })).sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2) || a.x - b.x);
  const out = [];
  for (const it of its) {
    const cy = it.y + it.h / 2;
    const prev = out.find(o => !isMark(o.s) && !isMark(it.s) && Math.abs((o.y + o.h / 2) - cy) < Math.max(1.5, Math.min(o.h, it.h) * 0.25) && it.x - (o.x + o.w) > -0.5 && it.x - (o.x + o.w) < 4.2 && Math.abs(o.h - it.h) < Math.max(o.h, it.h) * 0.35);
    if (prev) { const gap = it.x - (prev.x + prev.w); prev.s = prev.s + (gap > 0.8 ? ' ' : '') + it.s; prev.w = it.x + it.w - prev.x; } else out.push(it);
  }
  return out;
}
// ---------------------------------------------------------------- page → lines
function toLines(items) {
  const its = items.filter(i => norm(i.s)).map(i => ({ ...i, s: norm(i.s), cx: i.x + i.w / 2, cy: i.y + i.h / 2 })).sort((a, b) => a.cy - b.cy || a.x - b.x);
  const lines = [];
  for (const it of its) { const l = lines.find(L => Math.abs(L.cy - it.cy) < Math.max(2.2, it.h * 0.45)); if (l) { l.items.push(it); l.cy = (l.cy * (l.items.length - 1) + it.cy) / l.items.length; } else lines.push({ cy: it.cy, items: [it] }); }
  lines.sort((a, b) => a.cy - b.cy);
  lines.forEach(l => { l.items.sort((a, b) => a.x - b.x); l.text = l.items.reduce((t, it, i) => t + (i ? (it.x - (l.items[i - 1].x + l.items[i - 1].w) > 6 ? '  ' : ' ') : '') + it.s, ''); });
  return { its, lines };
}
// value after a label – but an empty field is not filled with the next label ("Project Name:" followed by "Engineer:")
const LABEL_RE = /^(engineer|technician|site\s*location|project|inspection|date|monthly|quarterly|semi|annual|dept|area|client|location|sr\.?\s*no|description|signature)\b/i;
const valAfter = (text, re) => { const m = text.match(re); const v = m ? norm(m[1].split(/\s{2,}/)[0]).replace(/[,:]$/, '') : ''; return LABEL_RE.test(v) ? '' : v; };

function pageInfo(page) {
  const { its, lines } = toLines(page.items);
  const iSite = lines.findIndex(l => /site\s*location|project\s*name/i.test(l.text));
  const titleLines = (iSite > 0 ? lines.slice(0, iSite) : lines.slice(0, 1)).map(l => l.text).filter(t => norm(t).length > 2);
  const title = norm(titleLines.join(' '));
  const head = lines.slice(Math.max(0, iSite), Math.max(0, iSite) + 8).map(l => l.text).join('\n');
  let sys = SYSTEMS.find(s => s.re.test(title)) || null;
  const pageText = lines.map(l => l.text).join('\n');
  if (sys && sys.key === 'clean_agent_ext' && /abort|actuator|battery\s*voltage|detector\s*operation/i.test(pageText)) sys = SYSTEMS.find(s => s.key === 'clean_agent');
  return { its, lines, title, sys, text: pageText,
    project: valAfter(head, /project\s*name\s*:?\s*(.+)/i), location: valAfter(head, /site\s*location\s*:?\s*(.+)/i),
    area: valAfter(head, /dept\.?\s*\/?\s*area\s*:?\s*(.+)/i), engineer: valAfter(head, /engineer(?:'?s)?(?:\s*name)?\s*:?\s*(.+)/i),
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
  const cols = [];
  header.forEach((h, k) => {
    if (/^(location|area)\s*\/\s*(level|floor)$/i.test(norm(h.s))) { // one heading over two sub-columns: location (left) and level (right)
      const nextX = Math.min(...header.filter(o => o.x > h.x + h.w).map(o => o.x).concat([h.x + h.w + 80]));
      cols.push({ cx: h.x + Math.min(18, h.w / 3), f: 'location', s: h.s }, { cx: (h.x + h.w + nextX) / 2, f: 'level', s: h.s });
    } else cols.push({ cx: h.cx, f: fieldOf(h), s: h.s });
  });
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
    { const m = o.level.match(/^(st|nd|rd|th)\b\s*(.*)$/i), n = o.location.match(/^(.*?)\s*(\d{1,3})$/);
      if (m && n) { o.location = n[1]; o.level = n[2] + m[1].toLowerCase() + (m[2] ? ' ' + m[2] : ''); }
      const m2 = o.location.match(/^(.*\d)\s+(st|nd|rd|th)\b\s*(.*)$/i); if (m2) o.location = norm(m2[1] + m2[2].toLowerCase() + ' ' + m2[3]); }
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


// ---------------------------------------------------------------- summary reports: System | Description | Observations | Recommendations
// (one row per system, quantities instead of one row per device – e.g. "POWDER 6KG - 250 Pcs", "FHC 64 Pcs")
const SUM_HEAD = { system: /^systems?$/i, desc: /^description$/i, obs: /^observations?$/i, rec: /^recommendations?$/i };
function summaryHead(info) {
  for (const l of info.lines) { const h = {}; l.items.forEach(it => { for (const [k, re] of Object.entries(SUM_HEAD)) if (re.test(norm(it.s))) h[k] = it; });
    if (h.system && h.desc && (h.obs || h.rec)) return { y: l.cy, cols: Object.entries(h).map(([k, it]) => ({ k, cx: it.cx })) }; }
  return null;
}
const isSummary = infos => infos.some(summaryHead);
const QTY_MAX = 1000; // one checklist must stay well below the cloud's 1 MB limit per record
const qtyRows = (n, mk) => { const out = []; for (let i = 0; i < Math.min(n, QTY_MAX); i++) out.push(mk(i)); return out; };
const EXT_RE = /(dry\s*chemical\s*powder|dry\s*powder|powder|dcpa|dcp|abc|foam|afff|co2|co\s*2|water|wet\s*chemical|clean\s*agent|fm\s*-?\s*200|novec)\s*-?\s*(\d+(?:\.\d+)?)\s*(kgs?|ltrs?|lt|l|lbs?)\b\s*[-–:x×=]?\s*(\d{1,4})\s*(?:pcs|nos|no\.?|units?|qty)\b/gi;
function analyseSummary(infos) {
  const out = { project: '', client: '', location: '', area: '', engineer: '', tech1: '', tech2: '', date: '', groups: [], skipped: [], notes: [], summary: true };
  const all = infos.map(i => i.lines.map(l => l.text).join('\n')).join('\n');
  out.client = valAfter(all, /\bclient\s*(?:name)?\s*:?\s*(?!representative)(.+)/i); out.location = valAfter(all, /\blocation\s*:?\s*(.+)/i);
  out.area = valAfter(all, /\barea\s*:?\s*(.+)/i); out.date = valAfter(all, /\bdate\s*:?\s*(.+)/i);
  out.engineer = valAfter(all, /\b(?:inspector|engineer)(?:\s*name)?\s*:?\s*(.+)/i);
  out.project = out.client || out.area;
  let head = null; const rows = [];
  infos.forEach((info, pi) => {
    const h = summaryHead(info); if (h) head = h; if (!head) return;
    const yTop = h ? h.y + 4 : -1;
    const stop = info.lines.find(l => l.cy > yTop && /inspector\s*name|client\s*representative|^signature|prepared\s*by/i.test(l.text));
    const yEnd = stop ? stop.cy - 2 : 1e9;
    const its = info.its.filter(it => it.cy > yTop && it.cy < yEnd && !(pi === 0 && it.cy < yTop));
    // each piece → nearest column; each column → cells (text blocks separated by a clear gap); cells are vertically centred in their row
    const byCol = {}; its.forEach(it => { let best = null, d = 1e9; head.cols.forEach(c => { const dd = Math.abs(c.cx - it.cx); if (dd < d) { d = dd; best = c; } }); (byCol[best.k] = byCol[best.k] || []).push(it); });
    const blocks = k => { const a = (byCol[k] || []).sort((p, q) => p.cy - q.cy || p.x - q.x); const out = []; let cur = null;
      for (const it of a) { if (cur && it.cy - cur.last < Math.max(17, it.h * 1.9)) { cur.items.push(it); cur.last = it.cy; } else { cur = { items: [it], last: it.cy }; out.push(cur); } }
      return out.map(b => { const top = Math.min(...b.items.map(i => i.y)), bot = Math.max(...b.items.map(i => i.y + i.h));
        const lines = []; b.items.forEach(it => { const l = lines.find(L => Math.abs(L.cy - it.cy) < 3); if (l) l.items.push(it); else lines.push({ cy: it.cy, items: [it] }); });
        return { c: (top + bot) / 2, top, bot, text: norm(lines.sort((x, y) => x.cy - y.cy).map(l => l.items.sort((x, y) => x.x - y.x).map(i => i.s).join(' ')).join(' ')) }; }); };
    // with the table's border lines: every piece of text belongs to the row between the two lines around it
    const xs = head.cols.map(c => c.cx); const xL = Math.min(...xs) - 20, xR = Math.max(...xs) + 20;
    const rl = (info.rules || []).filter(r => r.x0 < xL + 40 && r.x1 > xR - 40 && r.y > yTop - 6 && r.y < yEnd + 30).map(r => r.y).sort((a, b) => a - b);
    if (rl.length >= 2) {
      const band = it => { let k = 0; while (k < rl.length && rl[k] < it.cy) k++; return k; };
      const rowsH = {}; Object.entries(byCol).forEach(([k, a]) => a.forEach(it => { const b = band(it); ((rowsH[b] = rowsH[b] || {})[k] = rowsH[b][k] || []).push(it); }));
      const txt = a => norm((a || []).sort((x, y) => (Math.abs(x.cy - y.cy) < 3 ? x.x - y.x : x.cy - y.cy)).map(i => i.s).join(' '));
      Object.keys(rowsH).map(Number).sort((a, b) => a - b).forEach(b => { const c = rowsH[b]; if (!c.system) return; rows.push({ page: pi + 1, system: txt(c.system), desc: txt(c.desc), obs: txt(c.obs), rec: txt(c.rec) }); });
      return;
    }
    const sys = blocks('system'); if (!sys.length) return;
    const rws = sys.map(b => ({ page: pi + 1, system: b.text, c: b.c, top: b.top, bot: b.bot, desc: [], obs: [], rec: [] }));
    const cuts = rws.slice(1).map((r, k) => (rws[k].bot + r.top) / 2); // borders between systems
    for (const k of ['desc', 'obs', 'rec']) {
      // a block of text that spans two systems (rows packed tightly) is split at the border between them
      const parts = []; blocks(k).forEach(b => { const inside = rws.filter(r => r.c >= b.top - 2 && r.c <= b.bot + 2);
        if (inside.length < 2) { parts.push(b); return; }
        const cs = cuts.filter(c => c > b.top && c < b.bot); let lo = -1e9;
        [...cs, 1e9].forEach(hi => { const its2 = (byCol[k] || []).filter(it => it.cy >= Math.max(lo, b.top - 1) && it.cy < hi && it.cy <= b.bot + 1); lo = hi;
          if (its2.length) { const top = Math.min(...its2.map(i => i.y)), bot = Math.max(...its2.map(i => i.y + i.h)); parts.push({ c: (top + bot) / 2, top, bot, text: norm(its2.sort((x, y) => (Math.abs(x.cy - y.cy) < 3 ? x.x - y.x : x.cy - y.cy)).map(i => i.s).join(' ')) }); } }); });
      parts.forEach(b => { let best = rws[0], d = 1e9; rws.forEach(r => { const dd = Math.abs(r.c - b.c); if (dd < d) { d = dd; best = r; } }); best[k].push(b.text); });
    }
    rws.forEach(r => rows.push({ ...r, desc: r.desc.join(' '), obs: r.obs.join(' '), rec: r.rec.join(' ') }));
  });
  const group = (key, unit) => { let g = out.groups.find(x => x.key === key && (x.unit || '') === (unit || '')); if (!g) out.groups.push(g = { key, unit: unit || '', label: LABELS[key] || key, rows: [], pages: [], kind: '' }); return g; };
  const addPage = (g, p) => { if (!g.pages.includes(p)) g.pages.push(p); };
  const qtyOf = t => { const m = t.match(/(\d{1,4})\s*(?:pcs|nos|no\.?|units?|qty)\b/i) || t.match(/\b(?:total|qty|quantity)\s*:?\s*(\d{1,4})/i); return m ? +m[1] : 0; };
  for (const r of rows) {
    const S = r.system, all = `${r.system} ${r.desc}`, low = all.toLowerCase();
    if (r.obs || r.rec) out.notes.push({ system: S, observation: r.obs, recommendation: r.rec });
    if (/extinguisher/i.test(S)) {
      const g = group('fire_extinguisher'); addPage(g, r.page); let n = 0; let m; EXT_RE.lastIndex = 0;
      while ((m = EXT_RE.exec(r.desc))) { const q = +m[4]; n += q; const unit = /^l/i.test(m[3]) ? 'L' : /^lb/i.test(m[3]) ? 'LB' : 'KG'; g.rows.push(...qtyRows(q, () => ({ location: '', type: m[1], capacity: `${m[2]} ${unit}`, level: '' }))); }
      const total = (r.desc.match(/total\s*:?\s*(\d{1,4})/i) || [])[1];
      if (!n && total) g.rows.push(...qtyRows(+total, () => ({ location: '', type: '', capacity: '' })));
      continue;
    }
    if (/hose|fhc|landing\s*valve|hose\s*cabinet/i.test(all) && !/foam/i.test(S)) {
      const g = group('hose_reel'); addPage(g, r.page); const q = qtyOf(r.desc) || qtyOf(S); const pad = q > 99 ? 3 : 2; const pre = (r.desc.match(/\b(FHC|FHR|LV|HR)\b/i) || [, 'FHC'])[1].toUpperCase();
      const start = g.rows.length; g.rows.push(...qtyRows(q || 1, i => ({ location: '', ref: `${pre}-${String(start + i + 1).padStart(pad, '0')}` }))); continue;
    }
    if (/pump/i.test(S)) {
      const g = group('fire_pumps'); addPage(g, r.page); const t = `${S} ${r.desc} ${r.obs} ${r.rec}`.toLowerCase();
      const type = /jockey/.test(t) ? 'Jockey Pump' : /diesel|desiel/.test(t) ? 'Diesel Pump' : /electric/.test(t) ? 'Electric Pump' : '';
      const gpm = (r.desc.match(/(\d{2,5})\s*gpm/i) || [])[1], bar = (r.desc.match(/(\d{1,3}(?:\.\d+)?)\s*bar/i) || [])[1], psi = (r.desc.match(/(\d{2,3})\s*psi/i) || [])[1];
      const rating = [gpm && `${gpm} GPM`, bar && `${bar} bar`, psi && `${psi} psi`].filter(Boolean).join(', ');
      { const t2 = norm(S.replace(/\s+/g, ' ')) + (rating ? ` (${rating})` : ''); g.rows.push({ pump_type: type, title: t2, name: t2, area: '' }); } continue;
    }
    if (/fm\s*-?\s*200|co\s*2\s*system|co2|novec|suppression|fire\s*-?\s*pro|aerosol|wet\s*chemical|kitchen\s*hood|inergen/i.test(S)) {
      const g = group('clean_agent'); addPage(g, r.page);
      const type = /co\s*2/i.test(S) ? 'CO2' : /novec/i.test(S) ? 'Novec 1230' : /fire\s*-?\s*pro|aerosol/i.test(S) ? 'Fire-Pro (Aerosol)' : /wet|kitchen/i.test(S) ? 'Wet Chemical (Ansul R-102)' : /inergen/i.test(S) ? 'Inergen' : 'FM-200';
      const place = norm(S.replace(/fm\s*-?\s*200|co\s*2|novec(\s*1230)?|suppression|fire\s*-?\s*pro|aerosol|wet\s*chemical|inergen|\bsystems?\b/gi, ' ').replace(/^[\s\-–,]+|[\s\-–,]+$/g, ''));
      g.rows.push({ location: place || S, type, level: norm(r.desc.replace(/\s*,\s*/g, ', ')) }); continue;
    }
    if (/fire\s*alarm/i.test(S)) { const g = group('fire_alarm', norm((r.desc || S.replace(/fire\s*alarm|system/gi, '')).replace(/^[\s\-–]+/, ''))); addPage(g, r.page); continue; }
    if (/emergency\s*light|exit\s*sign/i.test(all)) { const g = group('emergency_light'); addPage(g, r.page); g.rows.push(...qtyRows(qtyOf(r.desc) || 1, () => ({ location: '' }))); continue; }
    if (/sprinkler/i.test(S)) { addPage(group('sprinkler'), r.page); continue; }
    if (/hydrant/i.test(S)) { addPage(group('hydrant'), r.page); continue; }
    if (/stair/i.test(S)) { addPage(group('stairwell'), r.page); continue; }
    out.skipped.push({ page: r.page, title: norm(`${S}${r.desc ? ' – ' + r.desc : ''}`) });
  }
  out.groups = out.groups.filter(g => g.pages.length);
  if (rows.some(r => (r.desc.match(/(\d{4,})\s*(?:pcs|nos)/i) || [])[1] > QTY_MAX)) out.skipped.push({ page: 0, title: `More than ${QTY_MAX} items on one line – only the first ${QTY_MAX} were added` });
  return out;
}

// ---------------------------------------------------------------- pump pages: pressures and pump tables
function pumpExtras(info) {
  const t = info.text || '';
  const num = re => { const m = t.match(re); return m ? `${m[1]} ${(m[2] || 'psi').toLowerCase()}` : ''; };
  const cut_in = num(/cut[\s-]*in\s*:?\s*(\d+(?:\.\d+)?)\s*(psi|bar)?/i), cut_out = num(/cut[\s-]*(?:off|out)\s*:?\s*(\d+(?:\.\d+)?)\s*(psi|bar)?/i);
  // a table of pumps ("PUMP DESCRIPTION" | pressure | capacity …): one row per pump
  const pumps = [];
  if (/pump\s*description/i.test(t)) {
    const iH = info.lines.findIndex(l => /pump\s*description/i.test(l.text));
    for (const l of info.lines.slice(iH + 1)) {
      if (/engine|battery|coolant|signature|staff|remark/i.test(l.text)) { if (pumps.length) break; continue; }
      let m = l.text.match(/^(?:\d{1,2}\s+)?((?:[A-Za-z][A-Za-z.\-]*\s+){0,3}?pump)\b/i);
      if (!m && /\d{2,5}\s*gpm/i.test(l.text)) { const w = (l.text.match(/^(?:\d{1,2}\s+)?([A-Za-z]{3,})/) || [])[1] || ''; // name wrapped onto two lines ("Desiel" / "Pump")
        const t = /^(desi|dies)/i.test(w) ? 'Diesel' : /^elec/i.test(w) ? 'Electric' : /^jock/i.test(w) ? 'Jockey' : /^(main|stand|boost|fire)/i.test(w) ? w : '';
        if (t) m = [0, t + ' Pump']; }
      if (!m) continue;
      const name = norm(m[1].replace(/\b(desi|dies)[a-z]*\b/i, 'Diesel').replace(/\belec[a-z]*\b/i, 'Electric').replace(/\bjock[a-z]*\b/i, 'Jockey').replace(/\.+/g, ' ')).replace(/\b\w/g, c => c.toUpperCase());
      const cap = (l.text.match(/(\d{2,5})\s*gpm/i) || [])[1]; const pr = (l.text.match(/\b(\d{2,3})\s+\d{2,5}\s*gpm/i) || [])[1];
      const type = /jockey/i.test(name) ? 'Jockey Pump' : /diesel/i.test(name) ? 'Diesel Pump' : /electric/i.test(name) ? 'Electric Pump' : '';
      pumps.push({ pump_type: type, title: name + (cap ? ` – ${cap} GPM` : '') + (pr ? ` @ ${pr}` : ''), area: info.area });
    }
  }
  return { cut_in, cut_out, pumps };
}

// ---------------------------------------------------------------- whole report
function analyse(pages, opts = {}) {
  if (opts.embedded) return fromEmbedded(opts.embedded);
  const infos = pages.map(pageInfo);
  if (isAppPdf(infos) && opts.templates) { const r = analyseApp(infos, opts.templates); if (r.groups.length) return r; }
  return analyseOther(pages.map(p => ({ ...pageInfo({ ...p, items: joinTight(p.items) }), rules: p.rules || [] })));
}
function analyseOther(infos) {
  if (isSummary(infos)) { const r = analyseSummary(infos); if (r.groups.length) return r; }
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
      const ex = pumpExtras(info);
      if (ex.pumps.length) ex.pumps.forEach(p => { if (!pumps.rows.some(r => r.title === p.title && r.area === p.area)) pumps.rows.push({ ...p, name: p.title }); });
      else if (!pumps.rows.some(r => r.name === name)) pumps.rows.push({ pump_type: type, name, area, cut_in: ex.cut_in, cut_out: ex.cut_out });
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


// the table's horizontal border lines (from the PDF drawing): they tell exactly where one row ends and the next begins
async function tableRules(lib, pg, vp) {
  const ol = await pg.getOperatorList(); const O = lib.OPS; const out = [];
  let m = [1, 0, 0, 1, 0, 0]; const stack = [];
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  const pt = (x, y) => { const X = m[0] * x + m[2] * y + m[4], Y = m[1] * x + m[3] * y + m[5]; const v = vp.convertToViewportPoint(X, Y); return { x: v[0], y: v[1] }; };
  const seg = (p, q) => { if (Math.abs(p.y - q.y) < 1.2 && Math.abs(p.x - q.x) > 12) out.push({ y: (p.y + q.y) / 2, x0: Math.min(p.x, q.x), x1: Math.max(p.x, q.x) }); };
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], args = ol.argsArray[i];
    if (fn === O.save) stack.push(m); else if (fn === O.restore) m = stack.pop() || [1, 0, 0, 1, 0, 0];
    else if (fn === O.transform) m = mul(m, args);
    else if (fn === O.constructPath && Array.isArray(args[0])) {
      const ops = args[0], c = args[1]; let k = 0, cur = null, start = null;
      for (const op of ops) {
        if (op === O.rectangle) { const [x, y, w, h] = c.slice(k, k + 4); k += 4; const a = pt(x, y), b = pt(x + w, y + h);
          if (Math.abs(a.x - b.x) > 12) { if (Math.abs(a.y - b.y) < 3) out.push({ y: (a.y + b.y) / 2, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x) }); else { seg(a, { x: b.x, y: a.y }); seg({ x: a.x, y: b.y }, b); } } }
        else if (op === O.moveTo) { cur = start = pt(c[k], c[k + 1]); k += 2; }
        else if (op === O.lineTo) { const q = pt(c[k], c[k + 1]); k += 2; if (cur) seg(cur, q); cur = q; }
        else if (op === O.curveTo) { k += 6; cur = null; } else if (op === O.curveTo2 || op === O.curveTo3) { k += 4; cur = null; }
        else if (op === O.closePath) { if (cur && start) seg(cur, start); cur = start; }
      }
    }
  }
  // merge pieces of the same line
  out.sort((a, b) => a.y - b.y || a.x0 - b.x0); const merged = [];
  for (const r of out) { const l = merged.find(q => Math.abs(q.y - r.y) < 1.5 && r.x0 <= q.x1 + 3 && r.x1 >= q.x0 - 3); if (l) { l.x0 = Math.min(l.x0, r.x0); l.x1 = Math.max(l.x1, r.x1); } else merged.push({ ...r }); }
  return merged;
}

// ---------------------------------------------------------------- browser: read the PDF file
async function readPdf(file, onProgress) {
  const lib = root.pdfjsLib; if (!lib) throw new Error('PDF reader not loaded');
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await lib.getDocument({ data, isEvalSupported: false }).promise; const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const pg = await doc.getPage(p); const vp = pg.getViewport({ scale: 1 }); const tc = await pg.getTextContent();
    let rules = []; try { rules = await tableRules(lib, pg, vp); } catch (e) { console.warn('table lines', e); }
    pages.push({ w: vp.width, h: vp.height, rules, items: tc.items.filter(i => i.str && i.str.trim()).map(i => { const h = Math.abs(i.transform[3]) || i.height || 8; return { s: i.str, x: i.transform[4], y: vp.height - i.transform[5] - h, w: i.width, h }; }) });
    if (onProgress) onProgress(p, doc.numPages);
  }
  let embedded = null;
  try { const md = await doc.getMetadata(); const kw = (md && md.info && md.info.Keywords) || ''; const i = kw.indexOf('DFFSMS1:'); if (i >= 0) embedded = JSON.parse(decodeURIComponent(escape(atob(kw.slice(i + 8).trim())))); } catch (e) { console.warn('no embedded data', e); }
  if (!embedded && !pages.some(p => p.items.length > 5)) throw new Error('This PDF has no readable text (it is a scanned picture). Please use the PDF made from Excel / Word.');
  pages.embedded = embedded;
  return pages;
}


// ---------------------------------------------------------------- photo / screenshot of a report: text recognition (needs internet the first time)
async function readImage(file, onProgress) {
  const T = root.Tesseract; if (!T) throw new Error('Text recognition is not loaded');
  const base = root.DF_OCR_BASE || 'vendor/ocr/';
  const worker = await T.createWorker('eng', 1, { workerPath: base + 'worker.min.js', corePath: base + 'core/', langPath: base + 'lang/', gzip: true,
    logger: m => { if (onProgress && m.status === 'recognizing text') onProgress(Math.round((m.progress || 0) * 100)); } });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(file, {}, { blocks: true });
    const words = []; (data.blocks || []).forEach(b => (b.paragraphs || []).forEach(p => (p.lines || []).forEach(l => (l.words || []).forEach(w => { const t = norm(w.text).replace(/^[|‘’'"`]+|[|‘’'"`]+$/g, ''); if (t && w.confidence > 35) words.push({ s: t, x: w.bbox.x0, y: w.bbox.y0, w: w.bbox.x1 - w.bbox.x0, h: w.bbox.y1 - w.bbox.y0 }); }))));
    if (words.length < 8) throw new Error('No readable text was found in this picture. Take the photo straight, sharp and in good light – or use the PDF.');
    // scale the picture so its text is the size of PDF text (the table reader measures in points)
    const hs = words.map(w => w.h).sort((a, b) => a - b); const k = 9.5 / (hs[Math.floor(hs.length / 2)] || 9.5);
    const items = words.map(w => ({ s: w.s, x: w.x * k, y: w.y * k, w: w.w * k, h: w.h * k }));
    const pages = [{ w: (data.imageWidth || 2000) * k, h: (data.imageHeight || 2000) * k, items }]; pages.fromImage = true; return pages;
  } finally { try { await worker.terminate(); } catch (e) {} }
}

const api = { analyse, readPdf, readImage, parseTable, pageInfo, joinTight, LABELS };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DFImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
