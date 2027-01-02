/* Diamond Falcon FSMS — report preview / print / PDF / sharing / QR labels */
(function () {
'use strict';
const { api, esc, $, $$, ic, toast, modal, confirmDlg, fmtDate, can, state: S, TYPE_LABEL } = DF;
const R = DF.Render = {};

const valTxt = v => Array.isArray(v) ? v.join(', ') : (v == null ? '' : String(v));
const fmtDT = v => v && /T\d\d:\d\d/.test(v) ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : v;
const pdfCols = sec => { const tc = ((((DF.state && DF.state.templates) || []).find(x => x.key === sec.template) || {}).definition || {}).columns || []; // 3.20: optional readings (pdfIfFilled) left out of the report when nobody filled them
  const opt = k => tc.some(x => x.key === k && x.pdfIfFilled); return DF.liveCols(sec).filter(c => !c.detail && c.pdf !== false && !((c.pdfIfFilled || opt(c.key)) && !(sec.rows || []).some(r => r[c.key] != null && String(r[c.key]).trim() !== ''))); };
const withUnit = (c, r) => c.unitKey && r[c.key] !== '' && r[c.key] != null ? `${r[c.key]} ${r[c.unitKey] || 'bar'}` : r[c.key]; // 3.17: pressure in bar or psi
// pump room: one column per pump (rows = details and checks), so 1–5 pumps read side by side
const isNA = (c, row) => !!(c.naFor && (c.naFor.values || []).includes(row[c.naFor.key]));
const pumpHead = (r, i, d = {}) => (d.headName && r[d.headName]) || [r.code || `${d.itemWord || 'Pump'} ${i + 1}`, r[d.headType || 'pump_type'] || ''].filter(Boolean).join(' – '); // e.g. Electric Pump 1
// pumps of several pump rooms: one block per room (rows keep their numbers)
const groupsOf = (sec, rows) => { const by = sec.def.groupBy; const all = rows.map((r, i) => [r, i]);
  if (!by || !rows.some(r => r[by]) || !DF.liveCols(sec).some(c => c.key === by)) return [{ name: '', items: all }];
  const out = []; all.forEach(x => { const n = x[0][by] || 'Other'; let g = out.find(o => o.name === n); if (!g) out.push(g = { name: n, items: [] }); g.items.push(x); }); return out; };
const transposeRows = (sec, rows) => { const out = []; pdfCols(sec).filter(c => !(c.type === 'code' && !sec.def.headName) && c.key !== sec.def.headName && !(sec.def.groupBy === c.key && rows.some(r => r[c.key]))).forEach(c => { if (c.group) out.push({ group: c.group }); // 3.23: group headings (Inspection, Pump maintenance …)
  out.push({ c, cells: rows.map(r => isNA(c, r) ? '—' : valTxt(DF.withUnitOf ? DF.withUnitOf(c, r, r[c.key]) : r[c.key])) }); }); return out; };
const reportTitle = rep => rep.type === 'checklist' ? 'Site Checklist – Equipment List' : rep.type === 'ppm' ? `${rep.header.frequency || 'Monthly'} PPM Inspection Report` : (rep.title || (rep.sections[0] && rep.sections[0].def.title) || TYPE_LABEL[rep.type] + ' Report');
const sectionLabel = s => s.title + (s.unit ? ` — ${s.unit}` : '');
function photoCaption(rep, a) {
  const s = rep.sections.find(x => x.key === a.section_key);
  return [a.equipment_code, s ? s.title : (a.section_key === 'general' ? 'General' : ''), a.description].filter(Boolean).join(' · ');
}
// report number people see: monthly PPM reports are named by date and site (DF-PPM-2026-12-15-Site); the internal number never changes
DF.repNo = r => { if (!r) return ''; const d = String(r.inspection_date || (r.header && r.header.inspection_date) || '').slice(0, 10); const site = String(r.site_name || '').trim();
  if (r.type === 'ppm') return d && site ? `DF-PPM-${d}-${site}` : (r.report_no || '');
  const h = r.header || {}; const dfs = r.dfs || h.dfs; if (dfs) return dfs; // 3.25: Service / Emergency / Repair / Installation: DFS 27001 …
  if (r.dfs_wait || (h.dfs_need && !h.dfs)) return 'DFS (waiting for internet)';
  return r.report_no || ''; };
const FREQS = ['Monthly', 'Quarterly', 'Semi-Annual', 'Annual'];
const freqOf = h => FREQS.find(f => f.toLowerCase() === String((h && h.frequency) || '').toLowerCase()) || 'Monthly';
R.freqOf = freqOf; R.FREQS = FREQS;
function infoRows(rep) {
  const h = rep.header;
  if (rep.type === 'checklist') return [
    ['Project / Site', rep.site_name || '', 'Document', `Site checklist (v${rep.version || 1})`],
    ['Site Location', h.site_location || [rep.site_address, rep.site_city].filter(Boolean).join(', '), 'Last updated', fmtDate(rep.updated_at)],
    ['Client / Company', h.client_name || rep.client_name || '', 'Made by', h.made_by || rep.created_by_name || ''],
    ['Inspector / Engineer', h.engineer || '', 'Last change by', rep.updated_by_name || ''],
  ];
  return [
    ['Project / Site', rep.site_name || '', 'Report No.', DF.repNo(rep)],
    ['Site Location', h.site_location || [rep.site_address, rep.site_city].filter(Boolean).join(', '), rep.type === 'ppm' ? 'Inspection Date' : 'Report Date', fmtDate(h.inspection_date)],
    ['Client / Company', h.client_name || rep.client_name || '', rep.type === 'ppm' ? 'Frequency' : 'Report Type', rep.type === 'ppm' ? '__FREQ__' : TYPE_LABEL[rep.type]],
    ...(rep.type === 'ppm' ? [['Inspector / Engineer', h.engineer || h.inspector || '', 'Technician-1', h.technician1 || ''], [h.dfs ? 'Service Report' : '', h.dfs || '', 'Technician-2', h.technician2 || '']] // 3.25: the PPM names its Service Report (DFS number) in the empty cell
      : [['Inspector / Engineer', h.engineer || h.inspector || '', 'Technician-1', h.technician1 || ''], ['', '', 'Technician-2', h.technician2 || '']]),
  ];
}
// customer signature on the PPM report: signed here, taken from the signed Service Report, or not required
// The PPM report goes to the client with this box blank – they sign and stamp the printed report by hand.
// The Service Report signature is copied only when "Copy client signature from Service Report" is ticked.
function custSig(rep) {
  const h = rep.header || {}; const sig = (h.signatures || {}).customer || {}; const sv = (h.service || {}).client || {};
  if (h.cust_sig === 'service' && sv.img) return { s: sv, note: `Signed on Service Report ${R.serviceNo(rep)}` };
  if (sig.img) return { s: sig }; // signed on the report itself (older reports)
  return { s: {} };
}
R.custSig = custSig;
// the engineer signs once: the Service Report signature is reused on the PPM report when the PPM itself is not signed
function staffSig(rep) { const h = rep.header || {}; const s = (h.signatures || {}).staff || {}; const d = (h.service || {}).df || {}; return s.img || !d.img ? { s } : { s: d, note: `Signed on Service Report ${R.serviceNo(rep)}` }; }
R.staffSig = staffSig;
// 3.18: fire pump flow meter test – readings table + pump curve (HTML)
function flowTableHtml(s) {
  const c = DFFlow.calc(s); if (!c.entered) return '';
  const cell = v => v == null ? '' : esc(String(v));
  let h = `<table><thead><tr><th>Point</th><th>Flow (${esc(c.fu)})</th><th>Suction</th><th>Discharge</th><th>Net</th><th>NFPA limit</th><th>rpm</th><th>Amps</th><th style="width:70px">Result</th></tr></thead><tbody>${c.pts.map(p => `<tr><td>${esc(p.name)}</td><td class="c">${p.id === 'p0' ? '0' : cell(p.f)}</td><td class="c">${p.s == null ? '' : p.s + ' ' + esc(c.pu)}</td><td class="c">${p.d == null ? '' : p.d + ' ' + esc(c.pu)}</td><td class="c"><b>${p.net == null ? '' : p.net + ' ' + esc(c.pu)}</b></td><td class="c">${esc(p.limTxt)}</td><td class="c">${cell(p.rpm)}</td><td class="c">${cell(p.a)}</td><td class="c ${p.pass === true ? 'ok' : p.pass === false ? 'no' : ''}">${p.pass === true ? 'Pass' : p.pass === false ? 'Fail' : ''}</td></tr>`).join('')}</tbody></table>`;
  h += `<div style="display:flex;gap:10px;align-items:flex-start;flex-wrap:wrap;margin:6px 0">${flowSvg(c)}<table style="flex:1;min-width:200px;margin:0"><tbody><tr><td class="k">Overall result</td><td class="${c.overall === 'Satisfactory' ? 'ok' : c.overall === 'Unsatisfactory' ? 'no' : ''}"><b>${esc(c.overall)}</b>${c.issues.length ? ' – ' + esc(c.issues.join('; ')) : c.overall === 'Satisfactory' ? ' – pump meets NFPA 20 limits at all 3 points' : ''}</td></tr></tbody></table></div>`;
  return h;
}
function flowCurve(c) { // points in drawing units 0..1 for the pump curve (x = flow, y = net pressure)
  const rq = c.rq || Math.max(1, ...c.pts.map(p => p.f || 0)) / 1.5 || 1, rp = c.rp || Math.max(1, ...c.pts.map(p => p.net || 0));
  const xmax = rq * 1.5, ymax = Math.max(rp * 1.5, ...c.pts.map(p => p.net || 0)) * 1.05;
  const X = f => Math.max(0, Math.min(1, (f || 0) / xmax)), Y = v => Math.max(0, Math.min(1, v / ymax));
  const test = c.pts.filter(p => p.net != null).map(p => [X(p.id === 'p0' ? 0 : p.f != null ? p.f : rq * p.pct / 100), Y(p.net)]);
  const lim = c.rp ? c.pts.map(p => [X(rq * p.pct / 100), Y(p.lim)]) : [];
  return { test, lim, xmax, ymax, rq };
}
function flowSvg(c) {
  const k = flowCurve(c), w = 320, h = 170, L = 38, B = 22, T = 8, R = 10, X = x => L + x * (w - L - R), Y = y => h - B - y * (h - B - T);
  const pl = a => a.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join(' ');
  const xt = [0, k.rq, k.rq * 1.5].map(f => `<text x="${X(f / k.xmax).toFixed(1)}" y="${h - 9}" font-size="8" text-anchor="middle" fill="#556">${Math.round(f)}</text>`).join('');
  const yt = [0, k.ymax / 2, k.ymax].map(v => `<text x="${L - 4}" y="${(Y(v / k.ymax) + 3).toFixed(1)}" font-size="8" text-anchor="end" fill="#556">${Math.round(v * 10) / 10}</text>`).join('');
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="border:1px solid #d6dbe5;background:#fff;max-width:100%"><line x1="${L}" y1="${h - B}" x2="${w - R}" y2="${h - B}" stroke="#889"/><line x1="${L}" y1="${T}" x2="${L}" y2="${h - B}" stroke="#889"/>
    ${k.lim.length ? `<polyline points="${pl(k.lim)}" fill="none" stroke="#c8102e" stroke-dasharray="5 4"/>` : ''}<polyline points="${pl(k.test)}" fill="none" stroke="#1f6feb" stroke-width="2"/>${k.test.map(([x, y]) => `<circle cx="${X(x).toFixed(1)}" cy="${Y(y).toFixed(1)}" r="3.2" fill="#1f6feb"/>`).join('')}${xt}${yt}
    <text x="${(w + L) / 2}" y="${h - 1}" font-size="8" text-anchor="middle" fill="#334">Flow (${esc(c.fu)})</text><text x="9" y="${h / 2}" font-size="8" fill="#334" text-anchor="middle" transform="rotate(-90 9 ${h / 2})">Net pressure (${esc(c.pu)})</text>
    <line x1="${w - 120}" y1="14" x2="${w - 106}" y2="14" stroke="#1f6feb" stroke-width="2"/><text x="${w - 102}" y="17" font-size="8">Test</text><line x1="${w - 72}" y1="14" x2="${w - 58}" y2="14" stroke="#c8102e" stroke-dasharray="4 3"/><text x="${w - 54}" y="17" font-size="8">NFPA limit</text></svg>`;
}
function defectsOf(rep) {
  if (rep.defects && rep.defects.length) return rep.defects;
  return [];
}

// ------------------------------------------------------------------ HTML report
// Emergency / Installation / Repair in the simple format: the page is the Service / Work Completion Report itself
function simpleHtml(rep, company, photoSrc, repNo) {
  const c = company || {}; const sv = DF.Service.data(rep); const ARX = /[\u0600-\u06FF]/;
  const tick = on => `<span class="sv-tk ${on ? 'on' : ''}">${on ? '✓' : ''}</span>`;
  const txt = String(sv.rendered || '').split('\n').map(l => `<div ${ARX.test(l) ? 'dir="rtl" style="text-align:right"' : ''}>${esc(l) || '&nbsp;'}</div>`).join('');
  const sig = (s, en, ar) => `<td style="width:50%;vertical-align:top"><div class="row" style="justify-content:space-between"><b>${en}</b><b>${ar}</b></div><div>NAME: <b>${esc(s.name || '')}</b>${s.position ? ` <span class="xs">${esc(s.position)}</span>` : ''}</div>${s.img ? `<img src="${s.img}" style="height:44px">` : '<div style="height:44px"></div>'}<div class="xs">${s.date ? fmtDate(s.date, true) : ''}</div></td>`;
  const photos = (rep.attachments || []).filter(a => /^image/.test(a.mime || ''));
  const SYS = R.SERVICE_SYSTEMS;
  return `<div class="rpt portrait sv-rpt"><div class="rpt-head"><img class="lg" src="${esc(c.logo_url || 'img/logo.png')}" alt="">${c.logo_file ? '' : '<img class="nb" src="img/name-block.png" alt="" style="height:34px;margin-left:auto">'}</div>
    <div class="sv-no">${/^DFS/.test(R.serviceNo(rep)) ? esc(R.serviceNo(rep)) : ""}</div><div class="rpt-title sv-title"><span>${R.svTitle(rep)[0]}</span><span>${R.svTitle(rep)[1]}</span></div>
    <table class="info sv-info"><tbody>${[['CUSTOMER NAME', sv.customer, 'اسم العميل'], ['SITE NAME', sv.site, 'اسم الموقع'], ['LOCATION', sv.location, 'موقع الزيارة'], ['DATE', fmtDate(sv.date), 'التاريخ'], ['VISIT PERIOD', [sv.time_in, sv.time_out].filter(Boolean).join('  to  '), 'وقت الزيارة'], ...R.svNoRows(rep)]
      .map(([en, v, ar]) => `<tr><td class="k">${en}</td><td><b>${esc(String(v || '').toUpperCase())}</b></td><td class="k" style="text-align:right">${ar}</td></tr>`).join('')}</tbody></table>
    <div class="sv-box"><div class="sv-lbl">TYPE OF SYSTEM COVERED · نوع النظام</div><div class="sv-sys">${SYS.map(x => `<div>${tick(sv.systems.includes(x[0]))} <span>${x[1]}</span> <span class="ar">${x[2]}</span></div>`).join('')}</div></div>
    <div class="sv-box"><div class="sv-lbl">TYPE OF ACTIVITY · نوع النشاط</div><div class="sv-act">${R.SERVICE_ACTIVITIES.map(([k, en, ar]) => `<div>${tick(sv.activities.includes(k))} ${en} <span class="ar">${ar}</span></div>`).join('')}</div></div>
    <div class="sec-title"><span>${R.boxTitle(rep)[0]}</span><span>${R.boxTitle(rep)[1]}</span></div><div class="sv-text">${txt}</div>
    <table><thead><tr><th>Sr.</th><th>DEFECTIVE / SPARE PARTS · القطع</th><th>QTY · الكمية</th><th>REMARKS · ملاحظات</th></tr></thead><tbody>${(sv.parts || []).filter(p => p.item).map((p, i) => `<tr><td class="c">${i + 1}</td><td>${esc(p.item)}</td><td class="c">${esc(p.qty || '')}</td><td>${esc(p.remarks || '')}</td></tr>`).join('') || '<tr><td></td><td>No defective or spare parts required.</td><td></td><td></td></tr>'}</tbody></table>
    <table><tbody><tr>${sig(sv.df || {}, 'DIAMOND FALCON REPRESENTATIVE', 'مندوب الصقر الماسي')}${sig(sv.client || {}, 'CLIENT REPRESENTATIVE', 'مندوب العميل')}</tr></tbody></table>
    ${photos.length && photoSrc ? `<div class="sec-title new-page">PHOTO RECORD</div><div class="ph-grid">${photos.map(a => `<figure><img src="${photoSrc(a)}" loading="lazy" alt=""><figcaption>${esc(a.description || '')}</figcaption></figure>`).join('')}</div>` : ''}</div>`;
}
// the Service / Work Completion page on screen: a simple report is itself that page; a PPM shows its automatic Service Report (no photos, as in its PDF)
// 3.25: title of the page and the number rows (REPORT NO. = DFS number; a PPM / detailed report is named in its own row)
R.svTitle = rep => ({ emergency: ['EMERGENCY SERVICE REPORT', 'تقرير خدمة طارئة'], repair: ['REPAIR SERVICE REPORT', 'تقرير خدمة إصلاح'], installation: ['INSTALLATION SERVICE REPORT', 'تقرير خدمة تركيب'] })[DF.isSimple && DF.isSimple(rep) ? rep.type : ''] || ['SERVICE / WORK COMPLETION REPORT', 'تقرير زيارة'];
R.svNoRows = rep => { const alone = (DF.isSimple && DF.isSimple(rep)) || rep.type === 'service'; const rows = [['REPORT NO.', R.serviceNo(rep), 'رقم التقرير']];
  if (!alone) rows.push(rep.type === 'ppm' ? ['PPM REPORT', DF.repNo(rep), 'تقرير الصيانة'] : ['DETAILED REPORT', `${R.reportWord(rep)} ${DF.repNo(rep)}`, 'التقرير المفصل']); return rows; };
R.serviceHtml = (rep, company, photoSrc) => rep.type === 'service' ? simpleHtml(rep, company, null, DF.repNo(rep)) : DF.isSimple && DF.isSimple(rep) ? simpleHtml(rep, company, photoSrc) : simpleHtml(rep, company, null, `${R.serviceNo(rep)}   (${R.reportWord(rep)} ${DF.repNo(rep)})`);
R.html = function (rep, company, photoSrc) {
  if (rep.type === 'service') return simpleHtml(rep, company, null, DF.repNo(rep)); // 3.16: a Service Report on its own (no checklist)
  if (DF.isSimple && DF.isSimple(rep)) return simpleHtml(rep, company, photoSrc);
  const c = company; const land = false;
  const ck = v => v === 'OK' ? '<td class="c ok">OK</td>' : v === 'NO' ? '<td class="c no">NO</td>' : v === 'N/A' ? '<td class="c na">N/A</td>' : '<td class="c"></td>';
  let h = `<div class="rpt-swipe no-print">↔ Swipe sideways to see the whole page – or tap PDF</div><div class="rpt ${land ? '' : 'portrait'}"><div class="rpt-head"><img class="lg" src="${esc(c.logo_url)}" alt="">${c.logo_file ? `<div style="margin-left:auto;text-align:right"><b style="font-size:15px;color:#0f2142">${esc(c.name)}</b><div dir="rtl">${esc(c.name_ar || '')}</div></div>` : '<img class="nm" src="img/name-block.png" alt="">'}</div>
    <div class="rpt-title">${esc(reportTitle(rep).toUpperCase())}</div>
    <table class="info"><tbody>${infoRows(rep).map(r => `<tr><td class="k">${esc(r[0])}</td><td>${esc(r[1])}</td><td class="k">${esc(r[2])}</td><td>${r[3] === '__FREQ__' ? FREQS.map(f => `<span class="fq"><span class="fqb${f === freqOf(rep.header) ? ' on' : ''}">${f === freqOf(rep.header) ? '✓' : ''}</span>${f}</span>`).join('') : esc(r[3])}</td></tr>`).join('')}</tbody></table>`;
  if (rep.header.remarks) h += `<div class="comments"><b>Remarks:</b> ${esc(rep.header.remarks)}</div>`;
  if (rep.type === 'ppm' && rep.sections.length) {
    h += `<div class="sec-title">INSPECTION SUMMARY</div><table><thead><tr><th>#</th><th style="text-align:left">System / Equipment</th><th>Items Inspected</th><th>Deficiencies</th><th>Standard</th></tr></thead><tbody>${rep.sections.map((s, i) => { const d = DF.sectionDefects(s); const n = s.mode === 'table' ? (s.rows || []).length : Object.values(s.answers || {}).filter(a => a.value).length; return `<tr><td class="c">${i + 1}</td><td>${esc(sectionLabel(s))}</td><td class="c">${n}</td><td class="c ${d ? 'no' : 'ok'}">${d}</td><td class="c" style="font-size:9px">${esc(s.def.standard || '')}</td></tr>`; }).join('')}</tbody></table>`;
  }
  if (rep.type === 'technical' && DF.Tech) h += DF.Tech.html(rep, c, photoSrc || (() => '')); // 3.18: technical report
  (rep.type === 'technical' ? [] : rep.sections).forEach(s => {
    const d = s.def;
    h += `<div class="sec-block ${rep.type === 'ppm' || rep.type === 'flowtest' ? 'new-page' : ''}"><div class="sec-title">${esc(sectionLabel(s).toUpperCase())}<span>${esc(d.standard || '')}</span></div>`;
    if (s.mode === 'table' && d.transpose) {
      const rows = s.rows || [];
      const gs = groupsOf(s, rows);
      gs.forEach(G => { if (G.name) h += `<div class="sub-title">${esc((d.groupLabel || 'Group') + ': ' + G.name)} <span>(${G.items.length} ${esc((d.itemWord || 'item').toLowerCase())}${G.items.length > 1 ? 's' : ''})</span></div>`;
      chunk(G.items, 4).forEach(grp => { const tr = transposeRows(s, grp.map(g => g[0]));
        h += `<table><thead><tr><th style="text-align:left;width:34%">Item</th>${grp.map(([r, i]) => `<th>${esc(pumpHead(r, i, d))}</th>`).join('')}</tr></thead><tbody>${tr.map(t => t.group ? `<tr><td colspan="${grp.length + 1}" class="grp-row">${esc(t.group)}</td></tr>` : `<tr><td class="k" style="font-weight:700;background:#f3f5f9">${esc(t.c.label)}</td>${t.cells.map(v => t.c.type === 'check' ? ck(v) : `<td class="c ${t.c.result && v && t.c.good && !t.c.good.includes(v) ? 'no' : ''}">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`; });
      }); // groups
      if (!rows.length) h += `<div class="comments">No ${esc((d.itemWord || 'item').toLowerCase())}s recorded.</div>`;
      if (d.legend) h += `<div class="legend-note">Note: ${esc(d.legend)}</div>`;
    } else if (s.mode === 'table') {
      const cols = pdfCols(s);
      h += `<table class="${cols.length > 14 ? 'dense2' : cols.length > 9 ? 'dense' : ''}"><thead><tr><th>Sr.</th>${cols.map(c => `<th>${esc(c.short || c.label)}</th>`).join('')}</tr></thead><tbody>${(s.rows || []).map((r, i) => `<tr><td class="c">${i + 1}</td>${cols.map(c => isNA(c, r) ? '<td class="c">—</td>' : c.type === 'check' ? ck(r[c.key]) : `<td class="${c.result && r[c.key] && c.good && !c.good.includes(r[c.key]) ? 'no' : ''}">${esc(valTxt(withUnit(c, r)))}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length + 1}" class="c na">No items recorded</td></tr>`}</tbody></table>`;
      if (d.legend) h += `<div class="legend-note">Note: ${esc(d.legend)}</div>`;
    } else if (s.mode === 'checklist') {
      const fields = (d.fields || []).filter(f => s.fields && s.fields[f.key]);
      if (fields.length) h += `<table class="info"><tbody>${chunk(fields, 3).map(row => `<tr>${row.map(f => `<td class="k">${esc(f.label)}</td><td>${esc(s.fields[f.key])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      let n = 0, lastG = null;
      h += `<table><thead><tr><th style="width:34px">Sr.</th><th style="text-align:left">Description</th><th style="width:110px">Result</th><th style="width:28%">Remarks</th></tr></thead><tbody>${(d.items || []).map(it => { const a = (s.answers || {})[it.id] || {}; n++;
        const g = it.group && it.group !== lastG ? `<tr class="grp"><td colspan="4">${esc(it.group)}</td></tr>` : ''; lastG = it.group;
        const v = it.readings ? DFItem.readingText(it, a) : (a.value || ''); const cl = !v ? '' : it.readings ? 'rd' : DFItem.bad(d, it, a) ? 'no' : /n\/?a|not app/i.test(v) ? 'na' : 'ok';
        return `${g}<tr><td class="c">${n}</td><td>${esc(it.text)}</td><td class="c ${cl}">${esc(v)}</td><td>${esc(DFItem.remarks(it, a))}</td></tr>`; }).join('')}</tbody></table>`;
      if (d.flowTest && window.DFFlow) h += flowTableHtml(s);
      if (s.corrective) h += `<div class="comments"><b>Corrective actions:</b> ${esc(s.corrective)}</div>`;
    } else {
      (d.groups || []).forEach(g => { const fs = g.fields; h += `<table class="info"><tbody><tr><td colspan="4" style="background:#e6eaf2;font-weight:700">${esc(g.title)}</td></tr>${fs.map(f => `<tr><td class="k">${esc(f.label)}</td><td colspan="3" style="white-space:pre-wrap">${esc(fmtDT(valTxt((s.values || {})[f.key])))}</td></tr>`).join('')}</tbody></table>`; });
      (d.lineTables || []).forEach(t => { const rows = (s.lines || {})[t.key] || []; if (!rows.length) return; h += `<table><thead><tr><th colspan="${t.columns.length + 1}" style="text-align:left">${esc(t.title)}</th></tr><tr><th>Sr.</th>${t.columns.map(c => `<th>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr><td class="c">${i + 1}</td>${t.columns.map(c => `<td>${esc(r[c.key] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`; });
      if (d.checklist) h += `<table><thead><tr><th colspan="4" style="text-align:left">${esc(d.checklist.title)}</th></tr><tr><th>Sr.</th><th>Item</th><th>Result</th><th>Remarks</th></tr></thead><tbody>${d.checklist.items.map((it, i) => { const a = (s.answers || {})[it.id] || {}; return `<tr><td class="c">${i + 1}</td><td>${esc(it.text)}</td><td class="c ${a.value === 'Fail' ? 'no' : a.value === 'Pass' ? 'ok' : ''}">${esc(a.value || '')}</td><td>${esc(a.remarks || '')}</td></tr>`; }).join('')}</tbody></table>`;
    }
    h += `<div class="comments"><b>${esc((d && d.commentsLabel) || 'Comments')}:</b> ${esc(s.comments || '')}</div></div>`;
  });
  const defs = defectsOf(rep);
  if (rep.type === 'ppm') h += `<div class="sec-title new-page">DEFICIENCIES & RECOMMENDATIONS</div>${defs.length ? `<table><thead><tr><th>Sr.</th><th style="text-align:left">System</th><th style="text-align:left">Item / Location</th><th>Finding</th><th style="text-align:left">Remarks</th></tr></thead><tbody>${defs.map((x, i) => `<tr><td class="c">${i + 1}</td><td>${esc(x.section)}</td><td>${esc(x.item)}</td><td class="c no">${esc(x.issue)}</td><td>${esc(x.remarks)}</td></tr>`).join('')}</tbody></table>` : '<div class="comments">No deficiencies found during this inspection. All inspected equipment was found in satisfactory condition.</div>'}`;
  const photos = (rep.attachments || []).filter(a => /^image/.test(a.mime));
  if (photos.length && photoSrc && rep.type !== 'technical') h += `<div class="sec-title new-page">PHOTO RECORD</div><div class="ph-grid">${photos.map(a => `<figure><img src="${photoSrc(a)}" loading="lazy" alt=""><figcaption>${esc(photoCaption(rep, a))}</figcaption></figure>`).join('')}</div>`;
  const sig = rep.header.signatures || {};
  const sb = (k, label) => { const cs = k === 'customer' ? custSig(rep) : staffSig(rep); if (cs && cs.none) return `<div><b>${esc(label)}</b><div style="height:60px;font-style:italic;color:#666">Not required for this report.</div></div>`; const s = cs ? cs.s : sig[k] || {}; return `<div><b>${esc(label)}</b>${s.img ? `<img src="${s.img}" alt="">` : '<div style="height:60px"></div>'}<div>Name: ${esc(s.name || '')}</div><div>Position: ${esc(s.position || '')}</div><div>Date: ${s.date ? fmtDate(s.date, true) : ''}</div></div>`; };
  h += `<div class="sigs">${sb('staff', c.staff_signature_label || 'DFFS Staff Signature')}${sb('customer', c.customer_signature_label || "Customer's Signature")}</div>
    <div class="rpt-foot"><span>${esc(DF.repNo(rep))} · Generated ${fmtDate(new Date().toISOString(), true)}</span><span>${esc([c.name, c.address, c.phone, c.email].filter(Boolean).join(' · '))}</span></div></div>`;
  return h;
};
const chunk = (a, n) => a.reduce((o, x, i) => (i % n ? o[o.length - 1].push(x) : o.push([x]), o), []);
function setPageOrientation(rep) {
  let st = document.getElementById('pageStyle'); if (!st) { st = document.createElement('style'); st.id = 'pageStyle'; document.head.appendChild(st); }
  st.textContent = `@media print { @page { size: A4 portrait; margin: 9mm; } }`;
}

// ------------------------------------------------------------------ preview route
DF.route('/report/:id/view', async ({ id, params }) => {
  const rep = await api('GET', '/api/reports/' + id);
  $('#page').innerHTML = `<div class="rpt-toolbar no-print" style="margin:-20px -20px 0;border-radius:0">
    <a class="btn sm" href="#/reports/${rep.type}">${ic('back')}</a><b class="grow ellipsis">${esc(DF.repNo(rep))} · ${esc(rep.site_name || '')}</b><span class="badge ${DF.stCls(rep)}">${DF.stLbl(rep)}</span>
    ${rep.can.edit ? `<a class="btn sm" href="#/report/${rep.id}">${ic('edit')}<span class="hide-m">Edit</span></a>` : ''}
    ${rep.can.edit && rep.type !== 'ppm' && rep.type !== 'checklist' && (rep.status === 'draft' || rep.correcting) ? `<a class="btn sm ok" href="#/report/${rep.id}?gen=1">${ic('check')}<span class="hide-m">Generate report</span></a>` : ''}
    ${window.DF_OPEN && !rep.can.edit && rep.type !== 'ppm' && rep.status === 'submitted' && !rep.correcting ? `<button class="btn sm" id="vCorr">${ic('edit')}<span class="hide-m">Correct</span></button>` : ''}
    <button class="btn sm" id="vPdf">${ic('pdf')}<span class="hide-m">PDF</span></button><button class="btn sm" id="vPrint">${ic('print')}<span class="hide-m">Print</span></button>
    ${rep.can.share ? `<button class="btn sm" id="vShare">${ic('share')}<span class="hide-m">Share</span></button>${window.DF_LOCAL ? '' : `<button class="btn sm" id="vFwd">${ic('send')}<span class="hide-m">Forward</span></button>`}` : ''}
    ${rep.status === 'submitted' && rep.can.approve && rep.type === 'ppm' ? `<button class="btn sm ok" id="vAp">${ic('check')} Approve</button>` : ''}<button class="btn sm" id="vHist">${ic('hist')}</button></div>
    ${DF.reviewBanner ? `<div class="no-print" style="padding-top:12px">${DF.reviewBanner(rep)}</div>` : ''}<div class="rpt-bg" style="margin:0 -20px">${R.html(rep, S.company, DF.attUrl)}</div>`;
  setPageOrientation(rep);
  $('#vPdf').onclick = () => R.downloadPdf(rep.id, rep);
  $('#vPrint').onclick = () => DF.native() || window.DF_ART ? R.downloadPdf(rep.id, rep) : window.print();
  $('#vHist').onclick = () => R.historyDialog(rep.id);
  // a generated Emergency / Installation / Repair report: open it again for correction, then generate again
  if ($('#vCorr')) $('#vCorr').onclick = async () => { const note = await DF.promptDlg('Correct this report', { label: 'What must be corrected? (kept in the history; the administrator and the Report File are told when you generate it again)', textarea: true, ok: 'Correct' }); if (note === null) return;
    try { await api('POST', `/api/reports/${rep.id}/correct`, { note }); DF.go('/report/' + rep.id); } catch (e) { toast(e.message, 'err'); } };
  if ($('#vShare')) $('#vShare').onclick = () => R.shareDialog(rep.id, rep);
  if ($('#vFwd')) $('#vFwd').onclick = () => R.forwardDialog(rep.id);
  if ($('#vAp')) $('#vAp').onclick = async () => { await api('POST', `/api/reports/${rep.id}/approve`, {}); toast('Report approved'); DF.render(); };
  if (params.get('print')) setTimeout(() => DF.native() || window.DF_ART ? R.downloadPdf(rep.id, rep) : window.print(), 700);
}, { nav: 'ppm' });

// ------------------------------------------------------------------ PDF
async function imgData(url, maxPx) {
  const res = await fetch(url, { credentials: 'same-origin' }); if (!res.ok) throw new Error('image');
  const blob = await res.blob(); const bmp = await createImageBitmap(blob);
  const sc = maxPx ? Math.min(1, maxPx / Math.max(bmp.width, bmp.height)) : 1;
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
  const ctx = c.getContext('2d'); const png = /png/.test(blob.type) && !maxPx;
  if (!png) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return { data: c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.85), w: c.width, h: c.height, fmt: png ? 'PNG' : 'JPEG' };
}
R.imgData = (u, m) => imgData(u, m);
// 3.25: one-page visit reports – draw with smaller text (k < 1) until everything fits on page 1
function fitScale(doc, k) { if (!k || k >= 1) return; const sf = doc.setFontSize.bind(doc), scaled = z => sf(z * k); doc.setFontSize = scaled;
  const at = doc.autoTable.bind(doc); const sc = o => { if (!o) return o; const r = { ...o }; if (r.fontSize) r.fontSize *= k; if (typeof r.cellPadding === 'number') r.cellPadding *= k; if (r.minCellHeight) r.minCellHeight *= k; return r; };
  // tables: sizes made smaller in the table settings (so rows get shorter too); while the table is drawn, text sizes are used as they are
  doc.autoTable = o => { const c = { ...o, styles: sc({ fontSize: 10, cellPadding: 1.5, ...(o.styles || {}) }), headStyles: sc(o.headStyles), bodyStyles: sc(o.bodyStyles), footStyles: sc(o.footStyles) };
    if (o.columnStyles) { c.columnStyles = {}; Object.keys(o.columnStyles).forEach(i => { c.columnStyles[i] = sc(o.columnStyles[i]); }); }
    const wrap = f => f && (d => { if (d.cell && d.cell.styles && d.cell.styles.fontSize && !d.cell._fk && d.cell.section) { } return f(d); });
    if (o.didParseCell) { const u = o.didParseCell; c.didParseCell = d => { const before = d.cell.styles.fontSize; u(d); if (d.cell.styles.fontSize !== before) d.cell.styles.fontSize *= k; }; } // sizes set per cell
    doc.setFontSize = sf; try { return at(c); } finally { doc.setFontSize = scaled; } }; }
const FIT_K = [1, 0.94, 0.88, 0.82, 0.77, 0.72, 0.68, 0.64, 0.6];
const VISIT_TYPES = ['emergency', 'installation', 'repair'];
// 3.25: the work box is named after the visit type
R.boxTitle = rep => ({ emergency: ['EMERGENCY SERVICE RENDERED', 'الخدمة الطارئة المقدمة', 'Emergency service rendered'], repair: ['REPAIR SERVICE RENDERED', 'أعمال الإصلاح المقدمة', 'Repair service rendered'],
  installation: ['INSTALLATION SERVICE RENDERED', 'أعمال التركيب المقدمة', 'Installation service rendered'] })[DF.isSimple && DF.isSimple(rep) ? rep.type : ''] || ['SERVICES RENDERED', 'الخدمات المقدمة', 'Services rendered'];
R.buildPdf = async function (rep, company, photoUrl) {
  if ((DF.isSimple && DF.isSimple(rep)) || rep.type === 'service') return R.buildServicePdf(rep, company, photoUrl);
  return buildPdfOnce(rep, company, photoUrl, 1);
};
async function buildPdfOnce(rep, company, photoUrl, K) {
  if ((DF.isSimple && DF.isSimple(rep)) || rep.type === 'service') return R.buildServicePdf(rep, company, photoUrl);
  if (rep.type === 'technical' && DF.Tech) return DF.Tech.buildPdf(rep, company, photoUrl); // 3.18
  const T = v => String(v == null ? '' : v).replace(/\u00b7/g, '|');
  await DF.loadPdfLibs();
  const { jsPDF } = window.jspdf; const land = false; const CL = rep.type === 'checklist'; const ppm = rep.type === 'ppm' || CL; // portrait A4 prints correctly on every phone and printer
  const doc = new jsPDF({ orientation: land ? 'landscape' : 'portrait', unit: 'mm', format: 'a4', compress: true });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 10, TOP = 29, BOT = 16;
  const NAVY = [15, 33, 66], NAVY3 = [34, 57, 107], RED = [215, 25, 32], GREY = [230, 234, 242];
  const logo = await imgData(company.logo_url).catch(() => null);
  const nameBlock = company.logo_file ? null : await imgData('img/name-block.png').catch(() => null);
  // Arabic text (names, remarks typed in Arabic) is drawn with the embedded DejaVu Sans font (has Arabic letter forms)
  const AR = /[\u0600-\u06FF]/; const hasAr = AR.test(JSON.stringify(rep)) || AR.test(company.name || '');
  if (hasAr) {
    const b64 = async u => { const buf = new Uint8Array(await (await fetch(u)).arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s); };
    doc.addFileToVFS('ArabicPdf.ttf', await b64('fonts/DejaVuSans.ttf')); doc.addFont('ArabicPdf.ttf', 'ArabicPdf', 'normal');
    doc.addFileToVFS('ArabicPdf-Bold.ttf', await b64('fonts/DejaVuSans-Bold.ttf')); doc.addFont('ArabicPdf-Bold.ttf', 'ArabicPdf', 'bold');
    const origText = doc.text.bind(doc);
    doc.text = function (t, x, y, o, ...rest) { const str = Array.isArray(t) ? t.join(' ') : String(t); if (!AR.test(str)) return origText(t, x, y, o, ...rest);
      if (o && typeof o === 'object') { o = { ...o }; ['isInputVisual', 'isOutputVisual', 'isInputRtl', 'isOutputRtl', 'isSymmetricSwapping'].forEach(k => delete o[k]); } // let jsPDF shape Arabic once
      const f = doc.getFont(); doc.setFont('ArabicPdf', /bold/i.test(f.fontStyle) ? 'bold' : 'normal'); const r = origText(t, x, y, o, ...rest); doc.setFont(f.fontName, f.fontStyle); return r; };
  }
  const arCell = d => { if (hasAr && d.cell && AR.test(String(d.cell.raw && d.cell.raw.content !== undefined ? d.cell.raw.content : d.cell.raw))) { d.cell.styles.font = 'ArabicPdf'; d.cell.styles.halign = 'right'; } };
  let y = TOP; let cont = null; // name of the section being printed (repeated at the top of its next pages)
  const pageNo = () => doc.internal.getCurrentPageInfo().pageNumber;
  const contBar = () => { if (!cont) return; doc.setFillColor(...NAVY3); doc.rect(M, TOP, W - 2 * M, 5.5, 'F'); doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.text(cont + '  (continued)', M + 2, TOP + 3.9); doc.setTextColor(20); doc.setFont('helvetica', 'normal'); };
  const table = (opts) => { const user = opts.didParseCell; opts.didParseCell = d => { arCell(d); if (user) user(d); }; const p0 = pageNo(); const fs = opts.fs || 8; delete opts.fs;
    doc.autoTable({ startY: y, margin: { top: TOP + (cont ? 7 : 0), bottom: BOT, left: M, right: M }, theme: 'grid', rowPageBreak: 'avoid',
    styles: { fontSize: fs, cellPadding: fs < 7 ? 0.8 : 1.1, lineColor: [154, 163, 181], lineWidth: 0.15, textColor: 20, overflow: 'linebreak', valign: 'middle' },
    headStyles: { fillColor: GREY, textColor: 20, fontStyle: 'bold', halign: 'center', fontSize: fs - 0.4 }, ...opts,
    didDrawPage: () => { if (pageNo() !== p0) contBar(); } }); y = doc.lastAutoTable.finalY + 3; };
  const newPage = () => { doc.addPage('a4', 'portrait'); y = TOP; };
  const bar = (text, sub) => { if (y > H - BOT - 25) { doc.addPage(); y = TOP; } doc.setFillColor(...NAVY3); doc.rect(M, y, W - 2 * M, 6.5, 'F'); doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text(text, M + 2, y + 4.5);
    let under = false;
    if (sub) { const tw = doc.getTextWidth(text); doc.setFont('helvetica', 'normal'); doc.setFontSize(7); const sw2 = doc.getTextWidth(sub);
      if (tw + sw2 + 10 < W - 2 * M) doc.text(sub, W - M - 2, y + 4.5, { align: 'right' }); else under = true; } // long title: standard goes on a small line below
    doc.setTextColor(20); y += 8;
    if (under) { doc.setFont('helvetica', 'normal'); doc.setFontSize(6.8); doc.setTextColor(80); doc.text(sub, M, y + 0.5); doc.setTextColor(20); y += 3.5; } };
  const note = (label, text) => { if (!text) return; table({ body: [[{ content: `${label} ${text}`, styles: { fontSize: 7.8 } }]], theme: 'grid' }); };

  // title + info
  doc.setFillColor(...NAVY); doc.rect(M, y, W - 2 * M, 8, 'F'); doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); doc.text(reportTitle(rep).toUpperCase(), W / 2, y + 5.5, { align: 'center' }); doc.setTextColor(20); y += 10;
  table({ body: infoRows(rep).map(r => r.map(T)), columnStyles: { 0: { fontStyle: 'bold', fillColor: [243, 245, 249], cellWidth: land ? 38 : 32 }, 2: { fontStyle: 'bold', fillColor: [243, 245, 249], cellWidth: land ? 38 : 32 } }, styles: { fontSize: 8, cellPadding: 1.4, lineColor: [154, 163, 181], lineWidth: 0.15, textColor: 20 },
    // frequency: four tick boxes, the chosen one ticked
    didParseCell: d => { if (d.cell.raw === '__FREQ__') { d.cell.text = ['']; d.cell.styles.minCellHeight = 6; } },
    didDrawCell: d => { if (d.cell.raw !== '__FREQ__') return; const sel = freqOf(rep.header); let x = d.cell.x + 1.6; const yy = d.cell.y + d.cell.height / 2;
      doc.setFontSize(7.6); doc.setFont('helvetica', 'normal'); doc.setLineWidth(0.25); doc.setDrawColor(40);
      FREQS.forEach(f => { const on = f === sel; doc.rect(x, yy - 1.5, 3, 3, on ? 'FD' : 'S'); if (on) { doc.setFillColor(15, 33, 66); doc.rect(x, yy - 1.5, 3, 3, 'F'); doc.setDrawColor(255); doc.setLineWidth(0.45); doc.line(x + 0.6, yy, x + 1.3, yy + 0.8); doc.line(x + 1.3, yy + 0.8, x + 2.5, yy - 0.9); doc.setDrawColor(40); doc.setLineWidth(0.25); }
        doc.setTextColor(20); doc.text(f, x + 4, yy + 1); x += 4 + doc.getTextWidth(f) + 3.2; }); } });
  note('Remarks:', rep.header.remarks);
  if (ppm && rep.sections.length) {
    bar('INSPECTION SUMMARY');
    table({ head: [['#', 'System / Equipment', 'Items Inspected', 'Deficiencies', 'Standard']], body: rep.sections.map((s, i) => [i + 1, sectionLabel(s), s.mode === 'table' ? (s.rows || []).length : Object.values(s.answers || {}).filter(a => a.value).length, DF.sectionDefects(s), s.def.standard || '']),
      columnStyles: { 0: { halign: 'center', cellWidth: 8 }, 2: { halign: 'center' }, 3: { halign: 'center' } }, didParseCell: d => { if (d.section === 'body' && d.column.index === 3) { d.cell.styles.textColor = d.cell.raw ? [196, 38, 29] : [13, 122, 82]; d.cell.styles.fontStyle = 'bold'; } } });
  }
  for (const [si, s] of rep.sections.entries()) {
    // every system starts on its own page – extinguishers, hose reels, fire alarm, pumps… are never mixed
    if (ppm || si > 0) newPage(); cont = null;
    const d = s.def; bar(sectionLabel(s).toUpperCase(), d.standard || ''); cont = sectionLabel(s).toUpperCase();
    if (s.mode === 'table' && d.transpose) {
      const rows = s.rows || [];
      for (const G of groupsOf(s, rows)) {
      if (G.name) { if (y > H - BOT - 40) newPage(); doc.setFillColor(231, 236, 245); doc.rect(M, y, W - 2 * M, 6, 'F'); doc.setFont('helvetica', 'bold'); doc.setFontSize(8.6); doc.setTextColor(...NAVY);
        doc.text(`${(d.groupLabel || 'Group').toUpperCase()}: ${G.name}   (${G.items.length} ${(d.itemWord || 'item').toLowerCase()}${G.items.length > 1 ? 's' : ''})`, M + 2, y + 4.2); doc.setTextColor(20); doc.setFont('helvetica', 'normal'); y += 7.5; }
      for (const grp of chunk(G.items, 4)) {
        const tr = transposeRows(s, grp.map(g => g[0]));
        table({ head: [['Item', ...grp.map(([r, i]) => pumpHead(r, i, d))]], body: tr.map(t => t.group ? [{ content: t.group, colSpan: grp.length + 1, styles: { fillColor: [230, 234, 242], textColor: NAVY, fontStyle: 'bold', fontSize: 7.4, halign: 'left' } }] : [t.c.label, ...t.cells]), fs: 8,
          columnStyles: Object.fromEntries([[0, { fontStyle: 'bold', fillColor: [243, 245, 249], cellWidth: 52 }], ...grp.map((g, i) => [i + 1, { halign: 'center' }])]),
          didParseCell: d2 => { if (d2.section !== 'body' || d2.column.index === 0) return; const c = tr[d2.row.index].c; if (!c) return; const v = d2.cell.raw;
            if (c.type === 'check') { if (v === 'OK') { d2.cell.styles.textColor = [13, 122, 82]; d2.cell.styles.fontStyle = 'bold'; } if (v === 'NO') { d2.cell.styles.textColor = [196, 38, 29]; d2.cell.styles.fillColor = [253, 236, 234]; d2.cell.styles.fontStyle = 'bold'; } }
            if (c.result && v && c.good && !c.good.includes(v)) { d2.cell.styles.textColor = [196, 38, 29]; d2.cell.styles.fontStyle = 'bold'; } } });
      }
      } // groups
      if (!rows.length) note('', `No ${(d.itemWord || 'item').toLowerCase()}s recorded.`);
      if (d.legend) { doc.setFontSize(6.5); doc.setTextColor(80); doc.text('Note: ' + d.legend, M, y, { maxWidth: W - 2 * M }); doc.setTextColor(20); y += 6; }
    } else if (s.mode === 'table') {
      const cols = pdfCols(s); const nc = cols.length + 1;
      table({ fs: nc <= 8 ? 7.8 : nc <= 11 ? 7 : nc <= 14 ? 6.3 : 5.7, head: [['Sr.', ...cols.map(c => c.short || c.label)]], body: (s.rows || []).map((r, i) => [i + 1, ...cols.map(c => isNA(c, r) ? '—' : valTxt(withUnit(c, r)))]),
        columnStyles: Object.fromEntries([[0, { halign: 'center', cellWidth: 7 }], ...cols.map((c, i) => [i + 1, c.type === 'check' || c.type === 'select' && !c.wide ? { halign: 'center' } : {}])]),
        didParseCell: d2 => { if (d2.section !== 'body') return; const c = cols[d2.column.index - 1]; if (!c) return; const v = d2.cell.raw;
          if (c.type === 'check') { if (v === 'OK') { d2.cell.styles.textColor = [13, 122, 82]; d2.cell.styles.fontStyle = 'bold'; } if (v === 'NO') { d2.cell.styles.textColor = [196, 38, 29]; d2.cell.styles.fillColor = [253, 236, 234]; d2.cell.styles.fontStyle = 'bold'; } }
          if (c.result && v && c.good && !c.good.includes(v)) { d2.cell.styles.textColor = [196, 38, 29]; d2.cell.styles.fontStyle = 'bold'; } } });
      if (!(s.rows || []).length) note('', 'No items recorded.');
      if (d.legend) { doc.setFontSize(6.5); doc.setTextColor(80); doc.text('Note: ' + d.legend, M, y, { maxWidth: W - 2 * M }); doc.setTextColor(20); y += 4; }
    } else if (s.mode === 'checklist') {
      const fields = (d.fields || []).filter(f => s.fields && s.fields[f.key]);
      if (fields.length) table({ body: chunk(fields, 3).map(r => r.flatMap(f => [{ content: f.label, styles: { fontStyle: 'bold', fillColor: [243, 245, 249] } }, s.fields[f.key]])), styles: { fontSize: 7.6, cellPadding: 1.2, lineColor: [154, 163, 181], lineWidth: 0.15, textColor: 20 } });
      const body = []; const rowItem = []; let lastG = null, n = 0;
      (d.items || []).forEach(it => { if (it.group && it.group !== lastG) { body.push([{ content: it.group, colSpan: 4, styles: { fontStyle: 'bold', fillColor: [240, 243, 248] } }]); rowItem.push(null); } lastG = it.group; const a = (s.answers || {})[it.id] || {};
        body.push([++n, it.text, it.readings ? DFItem.readingText(it, a) : (a.value || ''), DFItem.remarks(it, a)]); rowItem.push([it, a]); });
      table({ head: [['Sr.', 'Description', 'Result', 'Remarks']], body, columnStyles: { 0: { halign: 'center', cellWidth: 8 }, 2: { halign: 'center', cellWidth: 24 }, 3: { cellWidth: land ? 70 : 45 } },
        didParseCell: d2 => { if (d2.section !== 'body' || d2.column.index !== 2 || d2.cell.colSpan > 1) return; const v = d2.cell.raw; if (!v) return; const ia = rowItem[d2.row.index] || []; if (ia[0] && ia[0].readings) { d2.cell.styles.fontStyle = 'bold'; return; } if (!DFItem.bad(d, ia[0], { value: v })) { if (!/n\/?a|not app/i.test(v)) { d2.cell.styles.textColor = [13, 122, 82]; d2.cell.styles.fontStyle = 'bold'; } } else { d2.cell.styles.textColor = [196, 38, 29]; d2.cell.styles.fillColor = [253, 236, 234]; d2.cell.styles.fontStyle = 'bold'; } } });
      if (d.flowTest && window.DFFlow) { const c = DFFlow.calc(s); if (c.entered) { // 3.18: readings + pump curve
        table({ head: [['Point', `Flow (${c.fu})`, 'Suction', 'Discharge', 'Net', 'NFPA limit', 'rpm', 'Amps', 'Result']], body: c.pts.map(p => [p.name, p.id === 'p0' ? '0' : (p.f == null ? '' : String(p.f)), p.s == null ? '' : `${p.s} ${c.pu}`, p.d == null ? '' : `${p.d} ${c.pu}`, p.net == null ? '' : `${p.net} ${c.pu}`, p.lim == null ? '' : `${p.max ? 'max' : 'min'} ${p.lim} ${c.pu}`, p.rpm == null ? '' : String(p.rpm), p.a == null ? '' : String(p.a), p.pass === true ? 'Pass' : p.pass === false ? 'Fail' : '']),
          columnStyles: { 0: { cellWidth: 28 } }, didParseCell: d2 => { if (d2.section !== 'body') return; if (d2.column.index >= 1) d2.cell.styles.halign = 'center'; if (d2.column.index === 4) d2.cell.styles.fontStyle = 'bold'; if (d2.column.index === 8) { const v = d2.cell.raw; if (v === 'Pass') { d2.cell.styles.textColor = [13, 122, 82]; d2.cell.styles.fontStyle = 'bold'; } if (v === 'Fail') { d2.cell.styles.textColor = [196, 38, 29]; d2.cell.styles.fillColor = [253, 236, 234]; d2.cell.styles.fontStyle = 'bold'; } } } });
        const gh = 52, gw = 92; if (y + gh + 6 > H - BOT) { doc.addPage(); y = TOP; contBar(); y = TOP + (cont ? 7 : 0); }
        const k = flowCurve(c), L = M + 11, B = y + gh - 7, Tt = y + 3, Rr = M + gw, X = x => L + x * (Rr - L), Y = v => B - v * (B - Tt);
        doc.setDrawColor(154, 163, 181); doc.setLineWidth(0.2); doc.rect(M, y, gw + 2, gh); doc.setDrawColor(120); doc.line(L, B, Rr, B); doc.line(L, Tt, L, B);
        doc.setFontSize(6); doc.setTextColor(80); [0, k.rq, k.rq * 1.5].forEach(f => doc.text(String(Math.round(f)), X(f / k.xmax), B + 3, { align: 'center' })); [0, k.ymax / 2, k.ymax].forEach(v => doc.text(String(Math.round(v * 10) / 10), L - 1.5, Y(v / k.ymax) + 1, { align: 'right' }));
        doc.text(`Flow (${c.fu})`, (L + Rr) / 2, B + 6, { align: 'center' }); { const lb = `Net pressure (${c.pu})`; doc.text(lb, M + 3.5, (Tt + B) / 2 + doc.getTextWidth(lb) / 2, { angle: 90 }); }
        if (k.lim.length) { doc.setDrawColor(200, 16, 46); doc.setLineDashPattern([1.5, 1.2], 0); for (let i = 1; i < k.lim.length; i++) doc.line(X(k.lim[i - 1][0]), Y(k.lim[i - 1][1]), X(k.lim[i][0]), Y(k.lim[i][1])); doc.setLineDashPattern([], 0); }
        doc.setDrawColor(31, 111, 235); doc.setLineWidth(0.6); for (let i = 1; i < k.test.length; i++) doc.line(X(k.test[i - 1][0]), Y(k.test[i - 1][1]), X(k.test[i][0]), Y(k.test[i][1])); doc.setFillColor(31, 111, 235); k.test.forEach(([a, b]) => doc.circle(X(a), Y(b), 0.9, 'F'));
        doc.setLineWidth(0.2); doc.setFontSize(6.2); doc.setTextColor(31, 111, 235); doc.text('Test', Rr - 30, Tt + 2); doc.setTextColor(200, 16, 46); doc.text('NFPA limit', Rr - 20, Tt + 2); doc.setTextColor(20);
        const ox = M + gw + 6, ow = W - M - ox; const ok = c.overall === 'Satisfactory'; doc.setFontSize(8.5); doc.setFont('helvetica', 'bold'); doc.text('Overall result', ox, y + 5);
        doc.setTextColor(...(ok ? [13, 122, 82] : c.overall === 'Unsatisfactory' ? [196, 38, 29] : [80, 80, 80])); doc.setFontSize(10); doc.text(c.overall, ox, y + 11); doc.setTextColor(20); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.6);
        doc.text(c.issues.length ? c.issues.join('\n') : ok ? 'Pump meets NFPA 20 limits at all 3 points.' : '', ox, y + 16, { maxWidth: ow });
        doc.setFontSize(6.6); doc.setTextColor(90); doc.text('Limits (NFPA 20): no flow max 140% of rated, 100% flow min 95%, 150% flow min 65%. Net pressure = discharge - suction.', ox, y + gh - 8, { maxWidth: ow }); doc.setTextColor(20);
        y += gh + 4; } }
      note('Corrective actions:', s.corrective);
    } else {
      (d.groups || []).forEach(g => table({ head: [[{ content: g.title, colSpan: 2, styles: { halign: 'left' } }]], body: g.fields.map(f => [{ content: f.label, styles: { fontStyle: 'bold', fillColor: [243, 245, 249], cellWidth: 55 } }, fmtDT(valTxt((s.values || {})[f.key]))]), styles: { fontSize: 8.2, cellPadding: 1.6, lineColor: [154, 163, 181], lineWidth: 0.15, textColor: 20 } }));
      (d.lineTables || []).forEach(t => { const rows = (s.lines || {})[t.key] || []; if (rows.length) table({ head: [[{ content: t.title, colSpan: t.columns.length + 1, styles: { halign: 'left' } }], ['Sr.', ...t.columns.map(c => c.label)]], body: rows.map((r, i) => [i + 1, ...t.columns.map(c => r[c.key] || '')]) }); });
      if (d.checklist) table({ head: [[{ content: d.checklist.title, colSpan: 4, styles: { halign: 'left' } }], ['Sr.', 'Item', 'Result', 'Remarks']], body: d.checklist.items.map((it, i) => { const a = (s.answers || {})[it.id] || {}; return [i + 1, it.text, a.value || '', a.remarks || '']; }), columnStyles: { 0: { cellWidth: 8, halign: 'center' }, 2: { cellWidth: 18, halign: 'center' } } });
    }
    note(((d && d.commentsLabel) || 'Comments') + ':', s.comments || ' ');
  }
  cont = null;
  if (ppm && !CL) {
    newPage(); const defs = defectsOf(rep); bar('DEFICIENCIES & RECOMMENDATIONS'); cont = 'DEFICIENCIES & RECOMMENDATIONS';
    if (defs.length) table({ head: [['Sr.', 'System', 'Item / Location', 'Finding', 'Remarks']], body: defs.map((x, i) => [i + 1, x.section, x.item, x.issue, x.remarks]), columnStyles: { 0: { cellWidth: 8, halign: 'center' }, 3: { textColor: [196, 38, 29], fontStyle: 'bold' } } });
    else note('', 'No deficiencies found during this inspection. All inspected equipment was found in satisfactory condition.');
  }
  const drawSigs = () => {
  // signatures
  if (CL) { /* a site checklist has no results and no signatures */ } else {
  const sk = 1;
  if (y > H - BOT - 42 * sk) { doc.addPage(); y = TOP; }
  y += 3 * sk; const sw = (W - 2 * M - 10) / 2; const sig = rep.header.signatures || {};
  [['staff', company.staff_signature_label || 'DFFS Staff Signature'], ['customer', company.customer_signature_label || "Customer's Signature"]].forEach(([k, label], i) => {
    const x = M + i * (sw + 10); const cs = k === 'customer' ? custSig(rep) : staffSig(rep); const s = cs.s || {};
    doc.setDrawColor(154, 163, 181); doc.rect(x, y, sw, 38 * sk); doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.text(label, x + 3, y + 5 * sk);
    if (cs && cs.none) { doc.setFont('helvetica', 'italic'); doc.setFontSize(7.8); doc.setTextColor(90); doc.text(['Not required for this report.', 'Inspection carried out and certified by', company.name || 'Diamond Falcon for Safety'], x + 3, y + 15); doc.setTextColor(20); return; }
    if (cs && cs.note) { doc.setFont('helvetica', 'italic'); doc.setFontSize(6.8); doc.setTextColor(90); doc.text(cs.note, x + sw - 3, y + 5, { align: 'right' }); doc.setTextColor(20); }
    if (s.img) doc.addImage(s.img, 'PNG', x + 3, y + 7 * sk, 45 * sk, 17 * sk);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.8);
    doc.text(`Name: ${s.name || ''}`, x + 3, y + 28 * sk); doc.text(`Position: ${s.position || ''}`, x + 3, y + 32 * sk); doc.text(`Date: ${s.date ? fmtDate(s.date, true) : ''}`, x + 3, y + 36 * sk);
  }); }
  doc._main = doc.internal.getNumberOfPages(); };
  // photos
  const photos = (rep.attachments || []).filter(a => /^image/.test(a.mime));
  cont = null;
  if (photos.length && photoUrl) {
    newPage(); bar('PHOTO RECORD');
    const per = land ? 4 : 3, gap = 4, pw = (W - 2 * M - gap * (per - 1)) / per, ph = pw * 0.72;
    let col = 0;
    for (const a of photos) {
      let img; try { img = await imgData(photoUrl(a), 1000); } catch { continue; }
      if (y + ph + 9 > H - BOT) { doc.addPage(); y = TOP; col = 0; }
      const x = M + col * (pw + gap); const r = Math.min(pw / img.w, ph / img.h); const iw = img.w * r, ih = img.h * r;
      doc.setDrawColor(204, 210, 221); doc.rect(x, y, pw, ph + 7); doc.addImage(img.data, img.fmt, x + (pw - iw) / 2, y + (ph - ih) / 2, iw, ih, undefined, 'FAST');
      doc.setFontSize(6.5); doc.setTextColor(60); doc.text(doc.splitTextToSize(T(photoCaption(rep, a)), pw - 2).slice(0, 2), x + 1, y + ph + 3); doc.setTextColor(20);
      if (++col === per) { col = 0; y += ph + 10; }
    }
    if (col) y += ph + 10;
  }
  drawSigs();
  // header & footer on every page
  const n = doc.internal.getNumberOfPages(); const gen = fmtDate(new Date().toISOString(), true);
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    if (logo) { let lh = 17, lw = lh * logo.w / logo.h; if (lw > 60) { lw = 60; lh = 60 * logo.h / logo.w; } doc.addImage(logo.data, logo.fmt, M, 6, lw, lh); }
    if (nameBlock) { const nh = 9.5, nw = nh * nameBlock.w / nameBlock.h; doc.addImage(nameBlock.data, 'PNG', W - M - nw, 9, nw, nh); }
    else { doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...NAVY); doc.text(company.name || '', W - M, 14, { align: 'right' }); doc.setTextColor(20); }
    doc.setDrawColor(...RED); doc.setLineWidth(0.9); doc.line(M, 25, W - M, 25); doc.setLineWidth(0.2);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(90);
    const addr = [company.address, company.phone, company.email].filter(Boolean).join(' | ');
    if (addr) doc.text(addr, W / 2, H - 9.5, { align: 'center' });
    doc.setDrawColor(210, 214, 222); doc.line(M, H - 12.5, W - M, H - 12.5);
    doc.text(T(`${DF.repNo(rep)} · ${rep.site_name || ''} · Generated ${gen}`), M, H - 5.5);
    doc.text(`Page ${i} of ${n}`, W - M, H - 5.5, { align: 'right' }); doc.setTextColor(20);
  }
  // hidden copy of the site's equipment list (no results) – lets this PDF be imported back as a site checklist
  try {
    const keep = c => c.type === 'code' || c.registry || ['floor', 'location', 'level', 'qty', 'kind', 'valve_pos', 'mounting'].includes(c.key);
    const h = rep.header || {};
    const data = { v: 1, kind: rep.type, site: rep.site_name || '', client: h.client_name || rep.client_name || '', address: h.site_location || [rep.site_address, rep.site_city].filter(Boolean).join(', '), made_by: h.made_by || rep.created_by_name || '', report_no: rep.report_no, header: { engineer: h.engineer || '', technician1: h.technician1 || '', technician2: h.technician2 || '', client_name: h.client_name || '', site_location: h.site_location || '' },
      sections: rep.sections.map(x => ({ template: x.template, title: x.title, unit: x.unit || '', fields: x.mode === 'checklist' ? { ...(x.fields || {}) } : undefined,
        rows: x.mode === 'table' ? (x.rows || []).map(r => { const o = {}; (x.def.columns || []).forEach(c => { if (keep(c) && r[c.key] != null && r[c.key] !== '') o[c.key] = r[c.key]; }); return o; }) : undefined })) };
    doc.setProperties({ title: R.fileName(DF.repNo(rep), rep.site_name).replace(/\.pdf$/, ''), subject: 'Diamond Falcon Fire Safety report', creator: 'DF Fire Safety app', keywords: 'DFFSMS1:' + btoa(unescape(encodeURIComponent(JSON.stringify(data)))) });
  } catch (e) { console.warn('pdf data', e); }
  return doc;
};
// ------------------------------------------------------------------ Service / Work Completion Report (one page, English + Arabic) – signed by the customer on the visit day
R.SERVICE_SYSTEMS = [['fire_alarm', 'FIRE ALARM SYSTEM', 'نظام الإنذار'], ['extinguishers', 'FIRE EXTINGUISHERS', 'طفايات الحريق'], ['pa', 'PUBLIC ADDRESS SYSTEM', 'نظام الإذاعة العامة'],
  ['clean_agent', 'CLEAN AGENT SYSTEM (FM-200)', 'نظام الغاز النظيف'], ['pump', 'FIRE PUMP', 'مضخات الحريق'], ['wet', 'WET CHEMICAL SYSTEM', 'نظام الكيماويات الرطبة'],
  ['sprinkler', 'AUTOMATIC SPRINKLER SYSTEM', 'نظام الرشاشات'], ['deluge', 'DELUGE / PRE-ACTION SYSTEM', 'نظام الإطفاء المغمور'], ['hydrant', 'HYDRANT SYSTEM', 'نظام حنفيات الحريق'],
  ['hose', 'HOSE REELS / LANDING VALVES', 'بكرات الخراطيم'], ['emergency', 'EMERGENCY LIGHTS', 'إنارة الطوارئ'], ['other', 'OTHER', 'أخرى']];
R.SERVICE_ACTIVITIES = [['emergency', 'EMERGENCY', 'طارئة'], ['test', 'TEST', 'اختبار'], ['inspection', 'INSPECTION', 'فحص'], ['installation', 'INSTALLATION', 'تركيب'], ['ppm', 'PPM', 'دورية'], ['repair', 'REPAIR', 'إصلاح']];
// PPM visit: DF-PPM-2026-0001 → DF-SR-2026-0001; other visits keep their type so numbers never repeat: DF-ESR-2026-0001 → DF-SR-ESR-2026-0001
R.serviceNo = rep => { if ((DF.isSimple && DF.isSimple(rep)) || rep.type === 'service') return DF.repNo(rep) || 'SR'; const hd = rep.header || {}; if (hd.dfs || rep.dfs) return hd.dfs || rep.dfs; if (hd.dfs_need || rep.dfs_wait) return 'DFS (waiting for internet)'; const no = String(DF.repNo(rep) || ''); if (!no) return 'SR'; if (rep.type === 'ppm' || /-PPM-/i.test(no)) return no.replace(/-PPM-/i, '-SR-'); const m = no.match(/^([^-]+)-([A-Za-z]+)-(.+)$/); return m ? `${m[1]}-SR-${m[2]}-${m[3]}` : no + '-SR'; };
R.reportWord = rep => ({ technical: 'Technical report', flowtest: 'Flow test report', service: 'Service report', ppm: 'PPM report', emergency: 'Emergency report', installation: 'Installation report', repair: 'Repair report' })[rep.type] || 'Report';
async function arabicFont(doc) {
  const AR = /[؀-ۿ]/;
  const b64 = async u => { const buf = new Uint8Array(await (await fetch(u)).arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s); };
  doc.addFileToVFS('ArabicPdf.ttf', await b64('fonts/DejaVuSans.ttf')); doc.addFont('ArabicPdf.ttf', 'ArabicPdf', 'normal');
  doc.addFileToVFS('ArabicPdf-Bold.ttf', await b64('fonts/DejaVuSans-Bold.ttf')); doc.addFont('ArabicPdf-Bold.ttf', 'ArabicPdf', 'bold');
  const orig = doc.text.bind(doc);
  doc.text = function (t, x, y, o, ...rest) { const str = Array.isArray(t) ? t.join(' ') : String(t); if (!AR.test(str)) return orig(t, x, y, o, ...rest);
    if (o && typeof o === 'object') { o = { ...o }; ['isInputVisual', 'isOutputVisual', 'isInputRtl', 'isOutputRtl', 'isSymmetricSwapping'].forEach(k => delete o[k]); }
    const f = doc.getFont(); doc.setFont('ArabicPdf', /bold/i.test(f.fontStyle) ? 'bold' : 'normal'); const r = orig(t, x, y, o, ...rest); doc.setFont(f.fontName, f.fontStyle); return r; };
  return AR;
}
R.buildServicePdf = async function (rep, company, photoUrl) { // 3.25: always one page – smaller text when there is a lot to fit
  let doc; for (const k of FIT_K) { doc = await buildServiceOnce(rep, company, photoUrl, k); doc._k = k; if ((doc._main || 1) <= 1) return doc; }
  doc = await buildServiceOnce(rep, company, photoUrl, 0.82); doc._k = 0.82; return doc; }; // too much for one page: readable text, continues on page 2
async function buildServiceOnce(rep, company, photoUrl, K) {
  const SIMPLE = DF.isSimple && DF.isSimple(rep);
  await DF.loadPdfLibs();
  const sv = DF.Service.data(rep); const h = rep.header || {};
  const { jsPDF } = window.jspdf; const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const AR0 = await arabicFont(doc); fitScale(doc, K); const k = K || 1;
  const W = 210, H = 297, M = 12; const NAVY = [15, 33, 66], RED = [215, 25, 32], LG = [243, 245, 249];
  const AR = AR0;
  const logo = await imgData(company.logo_url).catch(() => null); const nameBlock = company.logo_file ? null : await imgData('img/name-block.png').catch(() => null);
  if (logo) { let lh = 18, lw = lh * logo.w / logo.h; if (lw > 60) { lw = 60; lh = 60 * logo.h / logo.w; } doc.addImage(logo.data, logo.fmt, M, 7, lw, lh); }
  if (nameBlock) { const nh = 10, nw = nh * nameBlock.w / nameBlock.h; doc.addImage(nameBlock.data, 'PNG', W - M - nw, 10, nw, nh); }
  else { doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...NAVY); doc.text(company.name || '', W - M, 15, { align: 'right' }); }
  doc.setDrawColor(...RED); doc.setLineWidth(0.9); doc.line(M, 27, W - M, 27); doc.setLineWidth(0.2); doc.setTextColor(20);
  { const no = R.serviceNo(rep); if (/^DFS/.test(no)) { doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...RED); doc.text(no, W / 2, 21, { align: 'center' }); doc.setTextColor(20); } } // 3.25: DFS number in red, like the paper form
  let y = 31;
  // title
  doc.setFillColor(...NAVY); doc.rect(M, y, W - 2 * M, 9, 'F'); doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5);
  const TT = R.svTitle(rep); doc.text(TT[0], M + 3, y + 6.1); doc.setFontSize(12); doc.text(TT[1], W - M - 3, y + 6.3, { align: 'right' }); doc.setTextColor(20); y += 11;
  const cell = (x, yy, w, hh, fill) => { if (fill) { doc.setFillColor(...fill); doc.rect(x, yy, w, hh, 'FD'); } else doc.rect(x, yy, w, hh); };
  doc.setDrawColor(150, 158, 175);
  // details: English label | value | Arabic label
  const rows = [['CUSTOMER NAME', sv.customer, 'اسم العميل'], ['SITE NAME', sv.site, 'اسم الموقع'], ['LOCATION', sv.location, 'موقع الزيارة'], ['DATE', fmtDate(sv.date), 'التاريخ'],
    ['VISIT PERIOD', [sv.time_in, sv.time_out].filter(Boolean).join('  to  '), 'وقت الزيارة'], ...R.svNoRows(rep)];
  const lw = 40, aw = 30, vw = W - 2 * M - lw - aw, rh = 7 * Math.max(k, 0.7);
  rows.forEach(([en, v, ar]) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(9); const ls = doc.splitTextToSize(String(v || '').toUpperCase(), vw - 5); const hh = Math.max(rh, 3 + ls.length * 4 * k); // long text wraps inside its row
    cell(M, y, lw, hh, LG); cell(M + lw, y, vw, hh); cell(M + lw + vw, y, aw, hh, LG);
    doc.setFontSize(8.6); doc.text(en, M + 2, y + 4.7); doc.setFontSize(9); doc.text(ls, M + lw + 2.5, y + 4.8);
    doc.setFontSize(9); doc.text(ar, M + lw + vw + aw - 2, y + 4.8, { align: 'right' }); y += hh; });
  y += 3;
  // tick box
  const box = (x, yy, on) => { doc.setDrawColor(40); doc.setLineWidth(0.3); doc.rect(x, yy, 3.6, 3.6); if (on) { doc.setLineWidth(0.6); doc.setDrawColor(13, 122, 82); doc.line(x + 0.6, yy + 1.9, x + 1.5, yy + 3); doc.line(x + 1.5, yy + 3, x + 3.2, yy + 0.5); } doc.setLineWidth(0.2); doc.setDrawColor(150, 158, 175); };
  // systems covered (2 columns)
  const SYS = R.SERVICE_SYSTEMS; const half = Math.ceil(SYS.length / 2); const sh = 6.2 * Math.max(k, 0.7); const lab = 28;
  const sysH = half * sh; cell(M, y, lab, sysH, LG); doc.setFont('helvetica', 'bold'); doc.setFontSize(8.4); doc.text(['TYPE OF', 'SYSTEM', 'COVERED'], M + lab / 2, y + sysH / 2 - 3.5, { align: 'center' }); doc.text('نوع النظام', M + lab / 2, y + sysH / 2 + 7.5, { align: 'center' });
  const cw = (W - 2 * M - lab) / 2;
  SYS.forEach(([k, en, ar], i) => { const col = i < half ? 0 : 1, rr = i % half; const x = M + lab + col * cw, yy = y + rr * sh; cell(x, yy, cw, sh);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(en.length > 24 ? 6.8 : 7.4); doc.text(en, x + 2, yy + 4.1); doc.setFontSize(7.6); doc.text(ar, x + cw - 8, yy + 4.2, { align: 'right' }); box(x + cw - 6, yy + 1.3, sv.systems.includes(k)); });
  y += sysH + 3;
  // type of activity
  const ah = 11 * Math.max(k, 0.7), ak = Math.max(k, 0.7); cell(M, y, W - 2 * M, ah + 6 * ak); doc.setFont('helvetica', 'bold'); doc.setFontSize(8.6); doc.text('TYPE OF ACTIVITY:', M + 2, y + 4.6); doc.text('نوع النشاط', W - M - 2, y + 4.6, { align: 'right' });
  const aw2 = (W - 2 * M - 4) / R.SERVICE_ACTIVITIES.length;
  R.SERVICE_ACTIVITIES.forEach(([k, en, ar], i) => { const x = M + 2 + i * aw2; box(x + 2, y + 9.2 * ak, sv.activities.includes(k)); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.6); doc.text(en, x + 7, y + 11.9 * ak); doc.setFontSize(7.6); doc.text(ar, x + 7, y + 15.6 * ak); });
  y += ah + 9 * ak;
  // services rendered
  doc.setFont('helvetica', 'bold'); doc.setFontSize(9); const BT = R.boxTitle(rep); doc.text(BT[0] + ':', M, y + 3.5); doc.text(BT[1], W - M, y + 3.5, { align: 'right' }); y += 5.5;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.6);
  const lines = doc.splitTextToSize(sv.rendered || '', W - 2 * M - 6); const shown = lines; const LH = 4.1 * k; // 3.25: all lines are printed (no cut-off)
  const rbH = Math.max(28 * k, shown.length * LH + 6 * k); cell(M, y, W - 2 * M, rbH);
  shown.forEach((l, i) => { if (AR.test(l)) { doc.setFont('ArabicPdf', 'normal'); doc.text(l, W - M - 3, y + 5 * k + i * LH, { align: 'right' }); doc.setFont('helvetica', 'normal'); } else doc.text(l, M + 3, y + 5 * k + i * LH); }); // Arabic lines from the right
  y += rbH + 4;
  // defective / spare parts required
  const parts = (sv.parts || []).filter(p => p.item);
  doc.autoTable({ startY: y, margin: { left: M, right: M, bottom: 16 }, theme: 'grid',
    head: [['Sr.', SIMPLE ? 'SPARE PARTS USED / REQUIRED   القطع المستخدمة' : 'DEFECTIVE / SPARE PARTS REQUIRED   القطع المطلوبة', 'QTY  الكمية', 'REMARKS   ملاحظات']],
    body: parts.length ? parts.map((p, i) => [i + 1, p.item, p.qty || '', p.remarks || '']) : [['', 'No defective or spare parts required.', '', '']],
    styles: { fontSize: 8.2, cellPadding: 1.4, lineColor: [150, 158, 175], lineWidth: 0.15, textColor: 20, valign: 'middle' }, headStyles: { fillColor: LG, textColor: 20, fontStyle: 'bold', halign: 'center', font: 'ArabicPdf', fontSize: 8 },
    columnStyles: { 0: { cellWidth: 10, halign: 'center' }, 2: { cellWidth: 24, halign: 'center' }, 3: { cellWidth: 46 } },
    didParseCell: d => { if (d.section === 'body' && AR.test(String(d.cell.raw))) { d.cell.styles.font = 'ArabicPdf'; d.cell.styles.halign = 'right'; } } });
  y = doc.lastAutoTable.finalY + 6 * k; const gk = Math.max(k, 0.72); // 3.25: signature block shorter when the page is full
  if (y > H - 16 - 29 * gk) { doc.addPage(); y = 20; }
  // signatures
  const sw = (W - 2 * M - 6) / 2;
  [[sv.df || {}, 'DIAMOND FALCON REPRESENTATIVE', 'مندوب الصقر الماسي'], [sv.client || {}, 'CLIENT REPRESENTATIVE', 'مندوب العميل']].forEach(([sg, en, ar], i) => {
    const x = M + i * (sw + 6); doc.setFont('helvetica', 'bold'); doc.setFontSize(8.2); doc.text(en, x, y); doc.setFontSize(8.6); doc.text(ar, x + sw, y, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.6); doc.text('NAME', x, y + 8 * gk); doc.text('الاسم', x + sw, y + 8 * gk, { align: 'right' }); doc.setFont('helvetica', 'bold'); doc.text(String(sg.name || ''), x + 14, y + 8 * gk);
    doc.setFont('helvetica', 'normal'); if (sg.position) { doc.setFontSize(7.6); doc.text(String(sg.position), x + 14, y + 12 * gk); doc.setFontSize(8.6); }
    doc.text('SIGN', x, y + 22 * gk); doc.text('التوقيع', x + sw, y + 22 * gk, { align: 'right' }); doc.setDrawColor(120); doc.line(x + 14, y + 23 * gk, x + sw - 14, y + 23 * gk);
    if (sg.img) doc.addImage(sg.img, 'PNG', x + 16, y + 12.5 * gk, 34 * gk, 11 * gk);
    if (sg.date) { doc.setFontSize(7); doc.setTextColor(90); doc.text(fmtDate(sg.date, true), x + 14, y + 27 * gk); doc.setTextColor(20); } });
  // footer
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(90); doc.setDrawColor(210, 214, 222); doc.line(M, H - 12.5, W - M, H - 12.5);
  const addr = [company.address, company.phone, company.email].filter(Boolean).join(' | '); if (addr) doc.text(addr, W / 2, H - 8.5, { align: 'center' });
  doc.text(`${R.serviceNo(rep)} · ${rep.site_name || ''}`, M, H - 4.5); doc.text(SIMPLE || rep.type === 'service' ? '' : rep.type === 'ppm' ? `Detailed PPM report: ${DF.repNo(rep)}` : `Detailed report: ${DF.repNo(rep)}`, W - M, H - 4.5, { align: 'right', maxWidth: 110 }); doc.setTextColor(20);
  doc._main = doc.internal.getNumberOfPages();
  // simple Emergency / Installation / Repair report: its photos on the next page(s)
  const phs = SIMPLE && photoUrl ? (rep.attachments || []).filter(a => /^image/.test(a.mime || '')) : [];
  if (phs.length) { doc.addPage(); let py = 16; doc.setFillColor(...NAVY); doc.rect(M, py, W - 2 * M, 8, 'F'); doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.text('PHOTO RECORD', M + 3, py + 5.6); doc.setTextColor(20); py += 12;
    const pw = (W - 2 * M - 6) / 2, ph = 68; let col = 0;
    for (const a of phs) { const d = await imgData(photoUrl(a), 1400).catch(() => null); if (!d) continue; if (py + ph + 10 > H - 16) { doc.addPage(); py = 16; }
      const x = M + col * (pw + 6); let w = pw, hh = pw * d.h / d.w; if (hh > ph) { hh = ph; w = ph * d.w / d.h; } doc.addImage(d.data, d.fmt, x + (pw - w) / 2, py, w, hh);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.8); if (a.description) doc.text(String(a.description), x, py + ph + 4, { maxWidth: pw }); col = 1 - col; if (!col) py += ph + 10; } }
  doc.setProperties({ title: R.fileName(R.serviceNo(rep), rep.site_name).replace(/\.pdf$/, ''), subject: 'Service / Work Completion Report', creator: 'DF Fire Safety app' });
  return doc;
}

// 3.25: the file is named once: "DF-PPM-2026-11-30-SITE.pdf" (the name already holds date and site); other reports "number - site.pdf"
const fileSafe = t => String(t || '').replace(/[\/\\:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
R.fileName = (no, site) => { const n = fileSafe(no), st = fileSafe(site); return (n && st && !n.toLowerCase().includes(st.toLowerCase()) ? `${n} - ${st}` : n || st || 'report') + '.pdf'; };
const pdfName = rep => R.fileName(DF.repNo(rep), rep.site_name);
R.downloadPdf = async function (id, rep) {
  const t = toastLoading('Generating PDF…');
  try { rep = rep || await api('GET', '/api/reports/' + id); const doc = await R.buildPdf(rep, S.company, DF.attUrl); await DF.saveFile(doc.output('blob'), pdfName(rep)); }
  catch (e) { console.error(e); toast('PDF failed: ' + e.message, 'err'); } finally { t.remove(); }
};
function toastLoading(msg) { const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = `<span class="row nowrap"><span class="spin" style="width:16px;height:16px;border-width:2px"></span>${esc(msg)}</span>`; $('#toasts').appendChild(t); return t; }

// ------------------------------------------------------------------ share / forward / history
R.shareDialog = async function (id, rep) {
  if (window.DF_LOCAL) { // phone app: share the PDF file itself (WhatsApp, email, Drive…)
    const t = toastLoading('Preparing PDF…');
    try { rep = rep || await api('GET', '/api/reports/' + id); const doc = await R.buildPdf(rep, S.company, DF.attUrl); const blob = doc.output('blob'); const file = new File([blob], pdfName(rep), { type: 'application/pdf' });
      if (!DF.native() && !window.DF_ART && navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: DF.repNo(rep) }).catch(() => {}); else await DF.saveFile(blob, pdfName(rep)); }
    catch (e) { toast(e.message, 'err'); } finally { t.remove(); }
    return;
  }
  rep = rep && rep.shares ? rep : await api('GET', '/api/reports/' + id);
  const base = location.origin;
  const m = modal({ title: 'Share report ' + esc(DF.repNo(rep)), wide: true, body: `<div class="stack">
    <div class="alert info small">Secure links are long random addresses that expire automatically and can be revoked at any time. Only people who have the link can open the read-only report.</div>
    <div class="row"><select class="inp" id="shD" style="width:auto">${[1, 3, 7, 14, 30, 90].map(d => `<option value="${d}" ${d === 7 ? 'selected' : ''}>Valid for ${d} day${d > 1 ? 's' : ''}</option>`).join('')}</select><button class="btn primary" id="shNew">${ic('share')} Create secure link</button></div>
    <div id="shOut"></div>
    <div><h3 style="margin-bottom:8px">Send the PDF file</h3><div class="row"><button class="btn navy" id="shFile">${ic('pdf')} Share PDF (WhatsApp, email…)</button><span class="small muted">Uses your phone's share menu; on a computer the PDF is downloaded.</span></div></div>
    <div><h3 style="margin-bottom:8px">Existing links</h3><div id="shList"></div></div></div>`, foot: '<button class="btn" data-close>Close</button>' });
  const list = () => { $('#shList', m.el).innerHTML = rep.shares.length ? `<table class="tbl"><tbody>${rep.shares.map(s => { const live = !s.revoked && new Date(s.expires_at.replace(' ', 'T') + 'Z') > new Date(); return `<tr><td class="small"><code style="word-break:break-all">${esc(base)}/s/${esc(s.token.slice(0, 10))}…</code><div class="xs muted">Created ${fmtDate(s.created_at, true)} · ${s.views} view(s)</div></td><td>${live ? `<span class="badge good">until ${fmtDate(s.expires_at)}</span>` : `<span class="badge">${s.revoked ? 'revoked' : 'expired'}</span>`}</td><td>${live ? `<button class="btn sm" data-copy="${esc(s.token)}">${ic('copy')}</button><button class="btn sm danger" data-rev="${s.id}">Revoke</button>` : ''}</td></tr>`; }).join('')}</tbody></table>` : '<div class="small muted">No links created yet.</div>';
    $$('[data-copy]', m.el).forEach(b => b.onclick = () => copy(`${base}/s/${b.dataset.copy}`));
    $$('[data-rev]', m.el).forEach(b => b.onclick = async () => { await api('DELETE', '/api/shares/' + b.dataset.rev); rep.shares.find(s => s.id === +b.dataset.rev).revoked = 1; list(); toast('Link revoked'); }); };
  list();
  $('#shNew', m.el).onclick = async () => {
    const r = await api('POST', `/api/reports/${rep.id}/share`, { days: +$('#shD', m.el).value }); const url = base + r.path;
    rep.shares.unshift({ id: Date.now(), token: r.token, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + r.days * 864e5).toISOString().slice(0, 19).replace('T', ' '), revoked: 0, views: 0 }); list();
    const txt = `${S.company.name} – ${reportTitle(rep)} ${DF.repNo(rep)} for ${rep.site_name}: ${url}`;
    $('#shOut', m.el).innerHTML = `<div class="card card-b stack"><input class="inp" readonly value="${esc(url)}" onclick="this.select()"><div class="row"><button class="btn" id="shCp">${ic('copy')} Copy link</button>
      <a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(txt)}">WhatsApp</a><a class="btn" href="mailto:?subject=${encodeURIComponent(DF.repNo(rep) + ' – ' + reportTitle(rep))}&body=${encodeURIComponent(txt)}">Email</a>
      ${navigator.share ? '<button class="btn" id="shNat">More…</button>' : ''}</div></div>`;
    $('#shCp', m.el).onclick = () => copy(url);
    if ($('#shNat', m.el)) $('#shNat', m.el).onclick = () => navigator.share({ title: DF.repNo(rep), text: txt, url }).catch(() => {});
  };
  $('#shFile', m.el).onclick = async () => {
    const t = toastLoading('Preparing PDF…');
    try { const doc = await R.buildPdf(rep, S.company, DF.attUrl); const file = new File([doc.output('blob')], pdfName(rep), { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: DF.repNo(rep), text: `${reportTitle(rep)} – ${rep.site_name}` }).catch(() => {});
      else await DF.saveFile(doc.output('blob'), pdfName(rep)); } catch (e) { toast(e.message, 'err'); } finally { t.remove(); }
  };
};
function copy(text) { (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast('Link copied')).catch(() => { DF.promptDlg('Copy this link', { value: text }); }); }

R.forwardDialog = async function (id) {
  const users = S.directory.filter(u => u.id !== S.me.id);
  const m = modal({ title: 'Forward report', body: `<label class="f">Send to</label><div class="chips" id="fwU">${users.map(u => `<button type="button" class="chip" data-u="${u.id}">${esc(u.name)} <span class="xs">(${esc(DF.ROLE_LABEL[u.role])})</span></button>`).join('') || '<span class="muted">No other active users</span>'}</div>
    <label class="f" style="margin-top:14px">Message</label><textarea class="inp" id="fwM" placeholder="e.g. Please review and approve"></textarea>`, foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="fwS">${ic('send')} Forward</button>` });
  $$('#fwU .chip', m.el).forEach(c => c.onclick = () => c.classList.toggle('on'));
  $('#fwS', m.el).onclick = async () => { const to = $$('#fwU .chip.on', m.el).map(c => +c.dataset.u); if (!to.length) return toast('Choose at least one person', 'warn');
    try { await api('POST', `/api/reports/${id}/forward`, { to, message: $('#fwM', m.el).value }); toast('Report forwarded'); m.close(); } catch (e) { toast(e.message, 'err'); } };
};
R.historyDialog = async function (id) {
  const rep = await api('GET', '/api/reports/' + id);
  const m = modal({ title: 'History – ' + esc(DF.repNo(rep)), wide: true, foot: '<button class="btn" data-close>Close</button>',
    body: `<table class="tbl"><thead><tr><th>Version</th><th>Action</th><th>By</th><th>When</th><th></th></tr></thead><tbody>${rep.history.map(h => `<tr><td>v${h.version}</td><td><b>${esc(h.action)}</b>${h.note ? `<div class="xs muted">${esc(h.note)}</div>` : ''}</td><td>${esc(h.user_name || '')}</td><td>${fmtDate(h.created_at, true)}</td><td><button class="btn sm" data-h="${h.id}">${ic('eye')}</button></td></tr>`).join('')}</tbody></table>` });
  $$('[data-h]', m.el).forEach(b => b.onclick = async () => { const snap = await api('GET', `/api/reports/${id}/history/${b.dataset.h}`); snap.attachments = rep.attachments;
    const canRestore = rep.type === 'checklist' && rep.can.edit && snap.version !== rep.version;
    const vm = modal({ title: `${esc(rep.type === 'checklist' ? 'Site checklist' : DF.repNo(rep))} – version ${snap.version}`, xl: true, foot: canRestore ? `<button class="btn" data-close>Close</button><button class="btn primary lg" id="hRestore">${ic('hist')} Restore this version</button>` : false, body: `<div class="rpt-bg" style="padding:10px;margin:-18px">${R.html(snap, S.company, DF.attUrl)}</div>` });
    if (canRestore) $('#hRestore', vm.el).onclick = async () => { try { await api('PUT', '/api/reports/' + id, { header: snap.header, sections: snap.sections, site_id: rep.site_id, force: true }); vm.close(); m.close(); toast('Older version restored'); DF.render(); } catch (e) { toast(e.message, 'err'); } }; });
};

// ------------------------------------------------------------------ public share page
R.sharePage = async function (token) {
  document.body.innerHTML = '<div id="toasts"></div><div id="app"><div class="loading"><div class="spin"></div> Loading report…</div></div>';
  try {
    const d = await api('GET', '/api/public/share/' + token); const rep = d.report; S.company = d.company;
    document.title = `${DF.repNo(rep)} – ${d.company.name}`;
    $('#app').innerHTML = `<div class="rpt-toolbar"><img src="${esc(d.company.logo_url)}" style="height:30px;background:#fff;border-radius:4px;padding:2px"><b class="grow ellipsis">${esc(DF.repNo(rep))} · ${esc(rep.site_name || '')}</b><span class="small hide-m">Link valid until ${fmtDate(d.expires_at)}</span>
      <button class="btn sm" id="pPdf">${ic('pdf')} PDF</button><button class="btn sm" id="pPrint">${ic('print')} Print</button></div><div class="rpt-bg">${R.html(rep, d.company, a => `/api/public/share/${token}/attachments/${a.id}`)}</div>`;
    setPageOrientation(rep);
    $('#pPrint').onclick = () => window.print();
    $('#pPdf').onclick = async () => { const t = toastLoading('Generating PDF…'); try { const doc = await R.buildPdf(rep, d.company, a => `/api/public/share/${token}/attachments/${a.id}`); await DF.saveFile(doc.output('blob'), pdfName(rep)); } catch (e) { toast(e.message, 'err'); } finally { t.remove(); } };
  } catch (e) { $('#app').innerHTML = `<div class="auth-wrap"><div class="auth"><div class="top"><img src="img/logo.png"></div><div class="body"><div class="alert err">${esc(e.message)}</div><p class="small muted">Please ask the sender for a new link.</p></div></div></div>`; }
};

// ------------------------------------------------------------------ QR labels
function qrPng(text) {
  const q = window.qrcode(0, 'M'); q.addData(text); q.make(); const n = q.getModuleCount(); const s = 8, pad = 2;
  const c = document.createElement('canvas'); c.width = c.height = (n + pad * 2) * s; const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) ctx.fillRect((k + pad) * s, (r + pad) * s, s, s);
  return c.toDataURL('image/png');
}
R.qrPng = qrPng;
R.qrLabels = async function (items) {
  if (!items.length) return toast('No equipment IDs to print', 'warn');
  const t = toastLoading('Creating QR labels…');
  try {
    await DF.loadPdfLibs(); const { jsPDF } = window.jspdf; const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const logo = await imgData(S.company.logo_url).catch(() => null);
    const cols = 3, rows = 8, lw = 63.5, lh = 33.9, mx = (210 - cols * lw) / 2, my = (297 - rows * lh) / 2;
    items.forEach((it, i) => {
      const p = i % (cols * rows); if (i && !p) doc.addPage();
      const x = mx + (p % cols) * lw, y = my + Math.floor(p / cols) * lh;
      doc.setDrawColor(220); doc.setLineDashPattern([1, 1], 0); doc.rect(x + 1, y + 1, lw - 2, lh - 2); doc.setLineDashPattern([], 0);
      doc.addImage(qrPng(it.code), 'PNG', x + 3, y + 4, 26, 26);
      if (logo) { let w = 9 * logo.w / logo.h, h = 9; if (w > 28) { w = 28; h = 28 * logo.h / logo.w; } doc.addImage(logo.data, logo.fmt, x + 31, y + 4, w, h); }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.text(it.code, x + 31, y + 18);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5);
      doc.text(doc.splitTextToSize([it.type, it.location].filter(Boolean).join(' | ') || ' ', 30).slice(0, 2), x + 31, y + 22);
      if (it.site) doc.text(doc.splitTextToSize(it.site, 30)[0], x + 31, y + 29);
    });
    await DF.saveFile(doc.output('blob'), `QR_Labels_${new Date().toISOString().slice(0, 10)}.pdf`);
  } catch (e) { toast(e.message, 'err'); } finally { t.remove(); }
};
// 3.20: in the report view a code such as FM-200 or FHC-001 never breaks at its dash (text between tags only)
{ const _html = R.html; R.html = function () { const out = _html.apply(this, arguments); return typeof out === 'string' ? out.replace(/>([^<]+)</g, (m, t) => '>' + t.replace(/([A-Za-z0-9])-(?=[A-Za-z0-9])/g, '$1\u2011') + '<') : out; }; }
})();
