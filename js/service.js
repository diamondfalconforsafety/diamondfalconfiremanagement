/* Diamond Falcon FSMS — Service / Work Completion Report.
   Made from the PPM inspection on the visit day and signed by the customer's representative on site.
   The detailed PPM report is sent later from the app. */
(function () {
'use strict';
const { api, esc, $, $$, ic, toast, modal, fmtDate, state: S } = DF;

const SYS_OF = { fire_alarm: 'fire_alarm', alarm_panels: 'fire_alarm', fire_alarm_panel: 'fire_alarm', detectors: 'fire_alarm', fire_extinguisher: 'extinguishers', clean_agent_ext: 'extinguishers',
  fm200_system: 'clean_agent', fire_pumps: 'pump', fire_pump: 'pump', diesel_pump: 'pump', electric_pump: 'pump', jockey_pump: 'pump', kitchen_hood: 'wet', sprinkler: 'sprinkler', hydrant: 'hydrant',
  hose_reel: 'hose', emergency_light: 'emergency', stairwell: 'other' };
const short = t => String(t || '').replace(/\s*(inspection report|inspection \/ checklist|inspection checklist|– detailed checklist.*|checklist \(general\)|portable)\s*/gi, ' ').replace(/\s+/g, ' ').trim();

// systems named in an Emergency / Installation / Repair form
const SYS_NAME = { 'fire alarm': 'fire_alarm', 'fire extinguishers': 'extinguishers', 'clean agent extinguishers': 'extinguishers', 'hose reels / cabinets': 'hose', 'fire pumps': 'pump', 'sprinkler system': 'sprinkler',
  'fm-200 / fire-pro suppression': 'clean_agent', 'wet chemical': 'wet', 'hydrants': 'hydrant', 'emergency lighting': 'emergency', 'stairwell pressurization': 'other', 'other': 'other' };
const formOf = rep => (rep.sections || []).find(s => s.mode === 'form') || null;
const fv = (rep, k) => { const f = formOf(rep); return f && f.values ? f.values[k] : undefined; };
function systemsOf(rep) {
  const set = new Set();
  const named = [fv(rep, 'systems'), fv(rep, 'system_type'), fv(rep, 'system')].flat().filter(Boolean);
  named.forEach(n => { const k = SYS_NAME[String(n).toLowerCase()]; if (k) set.add(k); });
  for (const s of rep.sections || []) {
    let k = SYS_OF[s.template];
    if (s.template === 'clean_agent') k = (s.rows || []).some(r => /wet|ansul|kitchen/i.test(r.type || '')) ? 'wet' : 'clean_agent';
    if (s.template === 'clean_agent' && (s.rows || []).some(r => /fm|novec|co2|fire-?pro|aerosol/i.test(r.type || ''))) set.add('clean_agent');
    if (k) set.add(k);
  }
  return [...set];
}
function renderedText(rep, systems) {
  const names = R().SERVICE_SYSTEMS.filter(x => systems.includes(x[0]) && x[0] !== 'other').map(x => x[1].toLowerCase().replace(/\b\w/g, c => c.toUpperCase()).replace(/\(Fm-200\)/, '(FM-200)'));
  const list = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0] || 'fire safety systems';
  const what = { technical: 'a diagnosis test', flowtest: 'a fire pump flow meter test', ppm: 'Planned Preventive Maintenance (PPM)', emergency: 'an emergency call-out', installation: 'installation work', repair: 'repair work' }[rep.type] || 'inspection';
  const defs = rep.defects || [];
  let t = `Site visited for ${what} of the ${list}.`;
  // Emergency / Installation / Repair: the work written in the form
  const parts = { emergency: [['Problem reported', 'problem'], ['Findings', 'findings'], ['Action taken', 'action'], ['Status after visit', 'system_status']],
    installation: [['Scope of work', 'scope'], ['Work carried out', 'work_done'], ['Installation status', 'status']], repair: [['Fault', 'fault'], ['Repair performed', 'repair_done'], ['Test after repair', 'test_result'], ['Equipment status', 'status']] }[rep.type] || [];
  const lines = parts.map(([l, k]) => { const v = fv(rep, k); return v ? `${l}: ${String(v).trim()}` : ''; }).filter(Boolean);
  if (lines.length) t += '\n' + lines.join('\n');
  if (defs.length) t += `\nDuring the inspection, the following issues were identified:\n` + defs.map((d, i) => `${i + 1}. ${short(d.section)}: ${d.item} – ${d.issue}${d.remarks ? ' (' + d.remarks + ')' : ''}`).join('\n');
  else if (rep.type === 'ppm') t += '\nAll inspected systems were found in normal working condition.';
  return t;
}
const partsOf = rep => { const f = formOf(rep); const ln = (f && f.lines) || {};
  const used = [...(ln.materials || []), ...(ln.equipment || [])].filter(x => x && x.item).map(x => ({ item: [x.item, x.model].filter(Boolean).join(' – '), qty: String(x.qty || '1'), remarks: x.remarks || x.location || (ln.equipment ? 'Installed' : 'Used') }));
  return [...used, ...(rep.defects || []).map(d => ({ item: `${d.item} – ${d.issue}`, qty: '1', remarks: d.remarks || 'Need replacement / repair' }))]; };
const R = () => DF.Render;

// the Diamond Falcon representative is the report's own technician – never the person who is only viewing it (admin, accountant)
const ownDf = rep => { const me = S.me || {}; const by = rep.created_by_name; return by && by !== me.name ? { name: by, position: '' } : { name: me.name || '', position: me.job_title || '' }; };
DF.Service = {
  defaults(rep) {
    const h = rep.header || {}; const systems = systemsOf(rep);
    return { customer: h.client_name || rep.client_name || '', site: rep.site_name || '', location: h.site_location || [rep.site_address, rep.site_city].filter(Boolean).join(', '),
      date: rep.inspection_date || h.inspection_date || '', time_in: '', time_out: '', systems, activities: rep.type === 'ppm' ? ['ppm', 'inspection'] : rep.type === 'service' ? ['inspection'] : [rep.type].filter(Boolean),
      rendered: DF.isSimple(rep) || rep.type === 'service' ? '' : renderedText(rep, systems), parts: DF.isSimple(rep) || rep.type === 'service' ? [] : partsOf(rep), df: ownDf(rep), client: {} };
  },
  data(rep) { const d = DF.Service.defaults(rep); const sv = (rep.header || {}).service || {}; return { ...d, ...sv, df: { ...d.df, ...(sv.df || {}) }, client: { ...(sv.client || {}) } }; },
  renderedText, partsOf, systemsOf,
};

// ------------------------------------------------------------------ screen
DF.route('/report/:id/service', async ({ id }) => {
  const rep = await api('GET', '/api/reports/' + id);
  if (DF.isSimple(rep)) return DF.go('/report/' + id); // a simple Emergency / Installation / Repair report is itself the Service / Work Completion Report
  const ALONE = rep.type === 'service'; // 3.16: a Service Report on its own, for a site with no checklist / no PPM
  if (ALONE && !(rep.can && rep.can.edit)) return DF.go('/report/' + id + '/view');
  const L = (en, ar) => window.DF_LANG === 'ar' ? ar : en;
  const base = JSON.parse(JSON.stringify({ header: rep.header, sections: rep.sections }));
  const sv = DF.Service.data(rep);
  const page = $('#page');
  let saving = null, dirty = false, version = rep.version;
  const save = async (quiet) => {
    if (saving) await saving; const header = { ...rep.header, service: JSON.parse(JSON.stringify(sv)) };
    saving = api('PUT', '/api/reports/' + id, { header, sections: rep.sections, base, site_id: rep.site_id, base_version: version, quiet: true })
      .then(r => { version = r.version; rep.header = r.header; base.header = JSON.parse(JSON.stringify(r.header)); base.sections = JSON.parse(JSON.stringify(r.sections)); rep.sections = r.sections; dirty = false; if (!quiet) toast('Service report saved'); const st = $('#svState'); if (st) st.textContent = 'All changes saved'; })
      .catch(e => toast(e.message, 'err')).finally(() => { saving = null; });
    return saving;
  };
  const later = DF.debounce(() => save(true), 1200);
  const changed = () => { dirty = true; const st = $('#svState'); if (st) st.textContent = 'Saving…'; later(); };
  DF.setLeaveGuard(async () => { if (dirty || saving) await save(true); return true; });
  const chips = (list, sel, attr) => list.map(([k, en, ar]) => `<label class="sv-chip ${sel.includes(k) ? 'on' : ''}"><input type="checkbox" ${attr}="${k}" ${sel.includes(k) ? 'checked' : ''}>${window.DF_LANG === 'ar' ? `<span class="no-tr">${esc(ar)}</span>` : `<span class="no-tr">${esc((en.charAt(0) + en.slice(1).toLowerCase()).replace('fm-200', 'FM-200').replace('Ppm', 'PPM'))}</span> <span class="ar no-tr">${esc(ar)}</span>`}</label>`).join('');
  const sigBox = (k, label) => { const s = sv[k] || {}; return `<div class="sig-box"><div class="row"><b class="small grow">${esc(label)}</b><button class="btn sm ${s.img ? '' : 'primary'}" data-sign="${k}">${ic('sign')} ${s.img ? 'Re-sign' : 'Sign'}</button></div>
    ${s.img ? `<img src="${s.img}" alt="signature"><div class="small"><b>${esc(s.name || '')}</b>${s.position ? ' · ' + esc(s.position) : ''}</div><div class="xs muted">${fmtDate(s.date, true)}</div>` : `<div class="small muted" style="margin-top:8px">Not signed yet${s.name ? ' – ' + esc(s.name) : ''}</div>`}</div>`; };
  const partRow = (p, i) => `<div class="sv-part" data-p="${i}"><input class="inp" data-pf="item" placeholder="Part / material – e.g. 6 kg DCP extinguisher" value="${esc(p.item || '')}"><input class="inp" data-pf="qty" placeholder="Qty" value="${esc(p.qty || '')}" inputmode="numeric"><input class="inp" data-pf="remarks" placeholder="Remarks – e.g. Need replacement" value="${esc(p.remarks || '')}"><button class="btn icon ghost" data-pdel="${i}" title="Remove">${ic('trash')}</button></div>`;
  const draw = () => {
    page.innerHTML = `<div class="ed-bar"><a class="btn ghost icon" href="#/${ALONE ? 'reports/service' : 'report/' + id}" title="Back">${ic('back')}</a>
        <div class="grow" style="min-width:0"><b class="ellipsis">Service Report</b><div class="xs muted ellipsis"><span id="svState">All changes saved</span> · <span class="no-tr">${esc(R().serviceNo(rep))}</span></div></div>
        <button class="btn primary" id="svPdf">${ic('share')} <span class="hide-m">PDF / Share</span></button></div>
      ${ALONE ? `<div class="alert info"><div><b>Service Report · تقرير خدمة</b> <span>${L('For a site without a checklist: write what was checked and done, the client signs, then tap Generate. No approval needed.', 'لموقع بدون قائمة فحص: اكتب ما تم فحصه وعمله، يوقّع العميل، ثم اضغط إنشاء. لا يحتاج اعتماد.')}</span></div></div>` : `<div class="alert info"><div><b>Signed on site today.</b> <span>This one-page report shows what was inspected and found. The customer's representative signs it now – the detailed PPM report is sent later.</span></div></div>`}
      <div class="card"><div class="card-h"><span class="ttl">Visit details</span></div><div class="card-b grid g2">
        <div class="field"><label class="f">Customer name</label><input class="inp" data-v="customer" value="${esc(sv.customer)}"></div>
        <div class="field"><label class="f">Site name</label><input class="inp" data-v="site" value="${esc(sv.site)}"></div>
        <div class="field"><label class="f">Location</label><input class="inp" data-v="location" value="${esc(sv.location)}"></div>
        <div class="field"><label class="f">Date</label><input class="inp" type="date" data-v="date" value="${esc(sv.date)}"></div>
        <div class="field"><label class="f">Time in</label><div class="row nowrap"><input class="inp" type="time" data-v="time_in" value="${esc(sv.time_in)}"><button class="btn sm" data-now="time_in">Now</button></div></div>
        <div class="field"><label class="f">Time out</label><div class="row nowrap"><input class="inp" type="time" data-v="time_out" value="${esc(sv.time_out)}"><button class="btn sm" data-now="time_out">Now</button></div></div></div></div>
      <div class="card"><div class="card-h"><span class="ttl">Type of system covered</span><span class="small muted">${ALONE ? '' : 'Ticked from the inspection'}</span></div><div class="card-b sv-chips">${chips(R().SERVICE_SYSTEMS, sv.systems, 'data-sys')}</div></div>
      <div class="card"><div class="card-h"><span class="ttl">Type of activity</span></div><div class="card-b sv-chips">${chips(R().SERVICE_ACTIVITIES, sv.activities, 'data-act')}</div></div>
      <div class="card"><div class="card-h"><span class="ttl grow">Services rendered</span>${ALONE ? '' : `<button class="btn sm" id="svRefill">${ic('copy')} Fill from inspection</button>`}</div><div class="card-b"><textarea class="inp" id="svText" rows="9" placeholder="${ALONE ? esc(L('Write what was inspected, found and done on site…', 'اكتب ما تم فحصه وما وُجد وما تم عمله في الموقع…')) : ''}">${esc(sv.rendered)}</textarea>${ALONE ? '' : '<div class="xs muted" style="margin-top:4px">Written from the inspection results – change anything you want.</div>'}</div></div>
      <div class="card"><div class="card-h"><span class="ttl grow">Defective / spare parts required</span>${ALONE ? '' : `<button class="btn sm" id="svFromDef">${ic('copy')} From deficiencies</button>`}</div><div class="card-b stack" id="svParts">${sv.parts.map(partRow).join('')}<button class="btn" id="svAddPart">${ic('plus')} Add part</button></div></div>
      <div class="card"><div class="card-h"><span class="ttl">Signatures</span><span class="small muted">Draw on the screen or upload a photo of the signature</span></div><div class="card-b grid g2">${sigBox('df', 'Diamond Falcon representative')}${sigBox('client', 'Client representative')}</div></div>
      ${ALONE ? `<div class="row" style="margin:6px 0 24px;gap:8px"><button class="btn lg grow" id="svPrev">${ic('eye')} ${L('Preview', 'معاينة')}</button><button class="btn ok lg grow" id="svGen">${ic('check')} ${L('Generate report', 'إنشاء التقرير')}</button></div>` : `<button class="btn primary lg block" id="svPdf2" style="margin:6px 0 24px">${ic('share')} <span>Make Service Report PDF</span></button>`}`;
    $$('[data-v]', page).forEach(el => el.oninput = el.onchange = () => { sv[el.dataset.v] = el.value; changed(); });
    $$('[data-now]', page).forEach(b => b.onclick = () => { const d = new Date(); const v = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; sv[b.dataset.now] = v; $(`[data-v=${b.dataset.now}]`, page).value = v; changed(); });
    const chipsBind = (attr, key) => $$(`[${attr}]`, page).forEach(cb => cb.onchange = () => { const k = cb.getAttribute(attr); sv[key] = cb.checked ? [...new Set([...sv[key], k])] : sv[key].filter(x => x !== k); cb.closest('.sv-chip').classList.toggle('on', cb.checked); changed(); });
    chipsBind('data-sys', 'systems'); chipsBind('data-act', 'activities');
    $('#svText', page).oninput = e => { sv.rendered = e.target.value; changed(); };
    if ($('#svRefill', page)) $('#svRefill', page).onclick = () => { sv.rendered = renderedText(rep, sv.systems); $('#svText', page).value = sv.rendered; changed(); toast('Filled from the inspection results'); };
    if ($('#svFromDef', page)) $('#svFromDef', page).onclick = () => { const add = partsOf(rep).filter(p => !sv.parts.some(q => q.item === p.item)); if (!add.length) return toast(rep.defects && rep.defects.length ? 'All deficiencies are already listed' : 'No deficiencies in this inspection', 'warn'); sv.parts.push(...add); changed(); draw(); };
    $('#svAddPart', page).onclick = () => { sv.parts.push({ item: '', qty: '1', remarks: '' }); changed(); draw(); setTimeout(() => { const l = $$('.sv-part [data-pf=item]', page).pop(); if (l) l.focus(); }, 30); };
    $('#svParts', page).oninput = e => { const p = e.target.closest('[data-p]'); if (!p || !e.target.dataset.pf) return; sv.parts[+p.dataset.p][e.target.dataset.pf] = e.target.value; changed(); };
    $$('[data-pdel]', page).forEach(b => b.onclick = () => { sv.parts.splice(+b.dataset.pdel, 1); changed(); draw(); });
    $$('[data-sign]', page).forEach(b => b.onclick = async () => { const k = b.dataset.sign; const cur = sv[k] || {};
      const r = await DF.signPad({ title: k === 'df' ? 'Diamond Falcon representative' : 'Client representative', own: k === 'df', name: cur.name || (k === 'df' ? (S.me || {}).name || '' : ''), position: cur.position || (k === 'df' ? (S.me || {}).job_title || '' : ''), positionLabel: k === 'df' ? 'Position' : 'Position / company' });
      if (!r) return; sv[k] = r; changed(); draw(); });
    const pdf = async () => { const t = toast('Making the service report…', 'ok', 2500); try { if (dirty) await save(true); const fresh = await api('GET', '/api/reports/' + id); const doc = await R().buildServicePdf(fresh, S.company);
      await DF.saveFile(doc.output('blob'), `${R().serviceNo(fresh)}_${(fresh.site_name || 'site').replace(/[^\w]+/g, '_')}.pdf`); } catch (e) { console.error(e); toast('PDF failed: ' + e.message, 'err'); } finally { if (t && t.remove) t.remove(); } };
    $('#svPdf', page).onclick = pdf; if ($('#svPdf2', page)) $('#svPdf2', page).onclick = pdf;
    if (ALONE) {
      $('#svPrev', page).onclick = async () => { if (dirty || saving) await save(true); DF.go('/report/' + id + '/view'); };
      $('#svGen', page).onclick = async () => {
        if (!String(sv.rendered || '').trim()) return toast(L('Write the services rendered first', 'اكتب الخدمات المقدمة أولاً'), 'warn');
        if (!(await DF.confirmDlg(L('Generate this Service Report? It is sent to the administrator and the Report File – no approval needed.', 'إنشاء تقرير الخدمة؟ يُرسل إلى المدير وملف التقارير – لا يحتاج اعتماد.'), { ok: L('Generate', 'إنشاء'), title: L('Generate report', 'إنشاء التقرير') }))) return;
        try { if (dirty || saving) await save(true); await api('POST', `/api/reports/${id}/submit`, {}); dirty = false; DF.setLeaveGuard(null);
          toast(L('Report generated – sent to the administrator and the Report File (no approval needed)', 'تم إنشاء التقرير – أُرسل إلى المدير وملف التقارير (لا يحتاج اعتماد)')); DF.go('/report/' + id + '/view'); }
        catch (e) { toast(e.message, 'err'); } };
    }
  };
  draw();
});
})();
