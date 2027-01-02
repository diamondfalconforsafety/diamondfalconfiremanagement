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
// 3.25: fire suppression systems are named by their real type only: FM-200, Fire-Pro, CO2, Wet Chemical (anything else: no type)
const SUPP_T = [[/fm-?200/i, 'FM-200'], [/fire-?pro|aerosol/i, 'Fire-Pro'], [/co2|carbon dioxide/i, 'CO2'], [/wet chem|ansul|r-?102|kitchen/i, 'Wet Chemical']];
const suppType = v => { const m = SUPP_T.find(([re]) => re.test(String(v || ''))); return m ? m[1] : ''; };
const isSupp = sec => /suppression|fm-?200|clean agent system/i.test(String(sec || '')) && !/extinguisher/i.test(String(sec || ''));
function supp(d) { if (!isSupp(d.section)) return null; let type = '';
  const TW = /^(fm-?200|fire-?pro.*|co2|wet chemical.*|novec.*|inergen|foam|other|.*aerosol.*|.*ansul.*)$/i; // the type written as part of the item name
  const rest = String(d.item || '').split(/\s+–\s+/).filter(x => { if (TW.test(x.trim())) { if (!type) type = suppType(x); return false; } return true; });
  if (!type && /detailed/i.test(d.section) && /fm-?200/i.test(d.section)) type = 'FM-200';
  return { name: `Fire Suppression System${type ? ` (${type})` : ''}`, item: rest.join(' – ') || d.item }; }
function suppTypes(rep) { const t = new Set(); (rep.sections || []).forEach(s => { if (!isSupp(s.title || s.template) || s.template === 'clean_agent_ext') return; (s.rows || []).forEach(r => { const x = suppType(r.type); if (x) t.add(x); }); if (s.template === 'fm200_system') t.add('FM-200'); }); return ['FM-200', 'Fire-Pro', 'CO2', 'Wet Chemical'].filter(x => t.has(x)); }
function renderedText(rep, systems) {
  const st = suppTypes(rep); const suppName = `Fire Suppression System${st.length ? ` (${st.join(', ')})` : ''}`;
  const names = R().SERVICE_SYSTEMS.filter(x => systems.includes(x[0]) && x[0] !== 'other' && !(x[0] === 'wet' && systems.includes('clean_agent'))).map(x => x[0] === 'clean_agent' || (x[0] === 'wet' && st.includes('Wet Chemical')) ? suppName : x[1].toLowerCase().replace(/\b\w/g, c => c.toUpperCase()).replace(/\(Fm-200\)/, '(FM-200)'));
  const list = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0] || 'fire safety systems';
  const what = { technical: 'a diagnosis test', flowtest: 'a fire pump flow meter test', ppm: 'Planned Preventive Maintenance (PPM)', emergency: 'an emergency call-out', installation: 'installation work', repair: 'repair work' }[rep.type] || 'inspection';
  const defs = rep.defects || [];
  let t = `Site visited for ${what} of the ${list}.`;
  // Emergency / Installation / Repair: the work written in the form
  const parts = { emergency: [['Problem reported', 'problem'], ['Findings', 'findings'], ['Action taken', 'action'], ['Status after visit', 'system_status']],
    installation: [['Scope of work', 'scope'], ['Work carried out', 'work_done'], ['Installation status', 'status']], repair: [['Fault', 'fault'], ['Repair performed', 'repair_done'], ['Test after repair', 'test_result'], ['Equipment status', 'status']] }[rep.type] || [];
  const lines = parts.map(([l, k]) => { const v = fv(rep, k); return v ? `${l}: ${String(v).trim()}` : ''; }).filter(Boolean);
  if (lines.length) t += '\n' + lines.join('\n');
  if (defs.length) t += `\nDuring the inspection, the following issues were identified:\n` + defs.map((d, i) => { const f = supp(d); return `${i + 1}. ${f ? f.name : short(d.section)}: ${f ? f.item : d.item} – ${d.issue}${d.remarks ? ' (' + d.remarks + ')' : ''}`; }).join('\n');
  else if (rep.type === 'ppm') t += '\nAll inspected systems were found in normal working condition.';
  return t;
}
const partsOf = rep => { const f = formOf(rep); const ln = (f && f.lines) || {};
  const used = [...(ln.materials || []), ...(ln.equipment || [])].filter(x => x && x.item).map(x => ({ item: [x.item, x.model].filter(Boolean).join(' – '), qty: String(x.qty || '1'), remarks: x.remarks || x.location || (ln.equipment ? 'Installed' : 'Used') }));
  return [...used, ...(rep.defects || []).map(d => { const f = supp(d); return { item: `${f ? f.name + ': ' + f.item : d.item} – ${d.issue}`, qty: '1', remarks: d.remarks || 'Need replacement / repair' }; })]; };
const R = () => DF.Render;
// 3.25: merge helpers – base = what the PPM gave last time, mine = the box now, fresh = what the PPM gives now
const AUTO_RE = /^(Site visited for |During the inspection|All inspected systems|\d+\.\s+[^:]+:\s|(Problem reported|Findings|Action taken|Status after visit|Scope of work|Work carried out|Installation status|Fault|Repair performed|Test after repair|Equipment status):\s)/;
const guessAuto = txt => String(txt || '').split('\n').filter(l => AUTO_RE.test(l.trim())).join('\n');
const nrm = l => String(l || '').replace(/^\s*\d+\.\s*/, '').replace(/\s+/g, ' ').trim().toLowerCase();
function mergeText(base, mine, fresh) {
  const B = new Set(String(base || '').split('\n').map(nrm).filter(Boolean)), FL = String(fresh || '').split('\n'), F = new Set(FL.map(nrm).filter(Boolean));
  const out = String(mine || '').split('\n').filter(l => !(nrm(l) && B.has(nrm(l)) && !F.has(nrm(l)))); // lines the PPM no longer has
  FL.forEach((l, i) => { const k = nrm(l); if (!k || B.has(k) || out.some(x => nrm(x) === k)) return; // new from the PPM (a line deleted in the box stays deleted)
    let at = -1; for (let j = i - 1; j >= 0 && at < 0; j--) { const pk = nrm(FL[j]); if (!pk) continue; for (let q = out.length - 1; q >= 0; q--) if (nrm(out[q]) === pk) { at = q; break; } }
    out.splice(at + 1, 0, l); });
  return renum(out.join('\n')).replace(/\n{3,}/g, '\n\n');
}
// 3.25: problem lines are numbered 1, 2, 3 … again (after a line is deleted or added)
function renum(txt) { let n = 0; return String(txt || '').split('\n').map(l => { const m = l.match(/^(\s*)\d+\.\s+(.*)$/); if (m && AUTO_RE.test(l.trim())) return `${m[1]}${++n}. ${m[2]}`; if (!m && l.trim()) n = 0; return l; }).join('\n'); }
// 3.25: the parts list follows the numbered problem lines of the box ("2. System: item – problem (remarks)"); rows added by hand are kept
const PROB_RE = /^\s*\d+\.\s+([^:\n]+:\s.+)$/;
const pkey = p => String((p && p.item) || '').replace(/\s+/g, ' ').trim().toLowerCase();
function lineParts(txt) { return String(txt || '').split('\n').map(l => l.match(PROB_RE)).filter(Boolean).map(m => { const t = m[1].trim(); const r = t.match(/^(.*\S)\s+\(([^()]*)\)\s*$/);
  return { item: r ? r[1] : t, qty: '1', remarks: r ? r[2].trim() : 'Need replacement / repair', auto: true }; }); }
function syncParts(text, parts, off, extra) {
  const offS = new Set(off || []), have = new Map((parts || []).filter(p => p.auto).map(p => [pkey(p), p])), seen = new Set();
  const auto = [...lineParts(text), ...(extra || [])].filter(d => { const k = pkey(d); if (!k || offS.has(k) || seen.has(k)) return false; seen.add(k); return true; })
    .map(d => { const h = have.get(pkey(d)); return h ? { ...d, qty: h.qty, remarks: h.remarksEdited ? h.remarks : d.remarks, remarksEdited: h.remarksEdited } : d; });
  return [...auto, ...(parts || []).filter(p => !p.auto)];
}
const matsOf = rep => { const f = formOf(rep); const ln = (f && f.lines) || {};
  return [...(ln.materials || []), ...(ln.equipment || [])].filter(x => x && x.item).map(x => ({ item: [x.item, x.model].filter(Boolean).join(' – '), qty: String(x.qty || '1'), remarks: x.remarks || x.location || (ln.equipment ? 'Installed' : 'Used'), auto: true })); };
function mergeParts(base, mine, fresh) {
  const key = p => String((p && p.item) || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const B = new Set(base.map(key)), F = new Set(fresh.map(key));
  const out = mine.filter(p => !(key(p) && B.has(key(p)) && !F.has(key(p))));
  fresh.forEach(p => { if (!B.has(key(p)) && !out.some(x => key(x) === key(p))) out.push({ ...p }); });
  return out;
}

// the Diamond Falcon representative is the report's own technician – never the person who is only viewing it (admin, accountant)
const ownDf = rep => { const me = S.me || {}; const by = rep.created_by_name; return by && by !== me.name ? { name: by, position: '' } : { name: me.name || '', position: me.job_title || '' }; };
DF.Service = {
  defaults(rep) {
    const h = rep.header || {}; const systems = systemsOf(rep);
    return { customer: h.client_name || rep.client_name || '', site: rep.site_name || '', location: h.site_location || [rep.site_address, rep.site_city].filter(Boolean).join(', '),
      date: rep.inspection_date || h.inspection_date || '', time_in: '', time_out: '', systems, activities: rep.type === 'ppm' ? ['ppm', 'inspection'] : rep.type === 'service' ? ['inspection'] : [rep.type].filter(Boolean),
      rendered: DF.isSimple(rep) || rep.type === 'service' ? '' : renderedText(rep, systems), parts: DF.isSimple(rep) || rep.type === 'service' ? [] : partsOf(rep), df: ownDf(rep), client: {} };
  },
  data(rep) { const d = DF.Service.defaults(rep); const sv = (rep.header || {}).service || {}; const out = { ...d, ...sv, df: { ...d.df, ...(sv.df || {}) }, client: { ...(sv.client || {}) } };
    // 3.25: the box follows the PPM – lines that came from the PPM change with it; what people typed or deleted in the box stays as it is
    if (!DF.isSimple(rep) && rep.type !== 'service') { // (also the first time, so the box remembers what the PPM gave)
      const fresh = renderedText(rep, out.systems || d.systems);
      if (typeof sv.rendered === 'string') { const base = typeof sv.auto === 'string' ? sv.auto : guessAuto(sv.rendered); if (base !== fresh) out.rendered = mergeText(base, sv.rendered, fresh); }
      if (typeof out.rendered === 'string') out.rendered = renum(out.rendered);
      out.auto = fresh;
      // parts: rows from the box's problem lines (and the form's materials) + rows added by hand
      const cur = Array.isArray(sv.parts) ? sv.parts.map(p => p.auto === undefined && / – /.test(p.item || '') && String(p.qty || '1') === '1' ? { ...p, auto: true } : p) : [];
      out.parts = syncParts(out.rendered, cur, sv.partsOff, matsOf(rep)); delete out.autoParts;
    }
    return out; },
  renderedText, partsOf, systemsOf, mergeText, mergeParts, supp, suppTypes, syncParts, lineParts, matsOf,
};

// 3.25: DFS numbers – given online from the company-wide counter; without internet the report waits and gets it when the phone is online again
DF.Dfs = (() => { const busy = {};
  async function assign(id) { if (!DF.Local || !DF.Local.setDfs || !navigator.onLine) return ''; if (busy[id]) return busy[id];
    busy[id] = (async () => { try { const r = await api('GET', '/api/reports/' + id); const h = r.header || {}; if (h.dfs) return h.dfs;
      const no = await DF.Local.dfsNext(); if (!no) return ''; await DF.Local.setDfs(id, no); return no; } catch (e) { console.warn(e); return ''; } finally { setTimeout(() => { delete busy[id]; }, 0); } })();
    return busy[id]; }
  async function sweep() { if (!navigator.onLine || !DF.Local || !DF.Local.dfsPending) return; for (const id of DF.Local.dfsPending()) { const n = await assign(id); if (!n) break; } }
  window.addEventListener('online', () => setTimeout(() => sweep().catch(() => {}), 3000));
  return { assign, sweep };
})();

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
  let needSave = false;
  if (!(rep.header || {}).dfs) { rep.header = rep.header || {}; if (!rep.header.dfs_need) { rep.header.dfs_need = true; needSave = true; }
    DF.Dfs.assign(rep.id).then(n => { if (!n) return; rep.header.dfs = n; delete rep.header.dfs_need; const el = $('#svNo'); if (el) el.textContent = n; }); }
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
        <div class="grow" style="min-width:0"><b class="ellipsis">Service Report</b><div class="xs muted ellipsis"><span id="svState">All changes saved</span> · <span class="no-tr" id="svNo">${esc(R().serviceNo(rep))}</span></div></div>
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
    const ta = $('#svText', page), fit = () => { ta.style.height = 'auto'; ta.style.height = Math.max(ta.scrollHeight + 4, 150) + 'px'; }; // 3.25: the box grows with its text (no scrolling inside it)
    requestAnimationFrame(fit);
    const MATS = ALONE ? [] : matsOf(rep);
    const drawParts = () => { const el = $('#svParts', page); if (!el) return; el.innerHTML = sv.parts.map(partRow).join('') + `<button class="btn" id="svAddPart">${ic('plus')} Add part</button>`; bindParts(); };
    const follow = DF.debounce(() => { if (ALONE) return; sv.parts = syncParts(sv.rendered, sv.parts, sv.partsOff, MATS); drawParts(); changed(); }, 350);
    ta.oninput = e => { sv.rendered = e.target.value; fit(); changed(); follow(); };
    ta.onblur = () => { if (ALONE) return; const r = renum(ta.value); if (r !== ta.value) { ta.value = sv.rendered = r; fit(); changed(); } };
    if ($('#svRefill', page)) $('#svRefill', page).onclick = () => { sv.rendered = renderedText(rep, sv.systems); sv.auto = sv.rendered; $('#svText', page).value = sv.rendered; fit(); changed(); toast('Filled from the inspection results'); };
    if ($('#svFromDef', page)) $('#svFromDef', page).onclick = () => { sv.partsOff = []; sv.parts = syncParts(sv.rendered, sv.parts, [], MATS); if (!sv.parts.length) return toast('No problems in the Services rendered box', 'warn'); changed(); drawParts(); toast('Parts list made from the problems in the box'); };
    function bindParts() {
      $('#svAddPart', page).onclick = () => { sv.parts.push({ item: '', qty: '1', remarks: '' }); changed(); drawParts(); setTimeout(() => { const l = $$('.sv-part [data-pf=item]', page).pop(); if (l) l.focus(); }, 30); };
      $$('[data-pdel]', page).forEach(b => b.onclick = () => { const p = sv.parts[+b.dataset.pdel]; if (p && p.auto) sv.partsOff = [...new Set([...(sv.partsOff || []), pkey(p)])]; sv.parts.splice(+b.dataset.pdel, 1); changed(); drawParts(); });
    }
    $('#svParts', page).oninput = e => { const p = e.target.closest('[data-p]'); if (!p || !e.target.dataset.pf) return; const row = sv.parts[+p.dataset.p]; const f = e.target.dataset.pf;
      if (row.auto && f === 'item') { sv.partsOff = [...new Set([...(sv.partsOff || []), pkey(row)])]; row.auto = false; } // a row renamed by hand becomes your own row
      if (row.auto && f === 'remarks') row.remarksEdited = true;
      row[f] = e.target.value; changed(); };
    bindParts();
    $$('[data-sign]', page).forEach(b => b.onclick = async () => { const k = b.dataset.sign; const cur = sv[k] || {};
      const r = await DF.signPad({ title: k === 'df' ? 'Diamond Falcon representative' : 'Client representative', own: k === 'df', name: cur.name || (k === 'df' ? (S.me || {}).name || '' : ''), position: cur.position || (k === 'df' ? (S.me || {}).job_title || '' : ''), positionLabel: k === 'df' ? 'Position' : 'Position / company' });
      if (!r) return; sv[k] = r; changed(); draw(); });
    const pdf = async () => { const t = toast('Making the service report…', 'ok', 2500); try { if (dirty) await save(true); const fresh = await api('GET', '/api/reports/' + id); const doc = await R().buildServicePdf(fresh, S.company);
      await DF.saveFile(doc.output('blob'), R().fileName(R().serviceNo(fresh), fresh.site_name)); } catch (e) { console.error(e); toast('PDF failed: ' + e.message, 'err'); } finally { if (t && t.remove) t.remove(); } };
    $('#svPdf', page).onclick = pdf; if ($('#svPdf2', page)) $('#svPdf2', page).onclick = pdf;
    if (ALONE) {
      $('#svPrev', page).onclick = async () => { if (dirty || saving) await save(true); DF.go('/report/' + id + '/view'); };
      $('#svGen', page).onclick = async () => {
        if (!String(sv.rendered || '').trim()) return toast(L('Write the services rendered first', 'اكتب الخدمات المقدمة أولاً'), 'warn');
        if (!(await DF.confirmDlg(L('Generate this Service Report? It is sent to the administrator and the Report File – no approval needed.', 'إنشاء تقرير الخدمة؟ يُرسل إلى المدير وملف التقارير – لا يحتاج اعتماد.'), { ok: L('Generate', 'إنشاء'), title: L('Generate report', 'إنشاء التقرير') }))) return;
        try { if (dirty || saving) await save(true); if (!(rep.header || {}).dfs) await DF.Dfs.assign(id); await api('POST', `/api/reports/${id}/submit`, {}); dirty = false; DF.setLeaveGuard(null);
          toast(L('Report generated – sent to the administrator and the Report File (no approval needed)', 'تم إنشاء التقرير – أُرسل إلى المدير وملف التقارير (لا يحتاج اعتماد)')); DF.go('/report/' + id + '/view'); }
        catch (e) { toast(e.message, 'err'); } };
    }
  };
  draw();
  if (needSave) changed(); // keeps "waits for a DFS number" when there is no internet
});
})();
