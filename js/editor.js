/* Diamond Falcon FSMS — report editor, scanner, photos, signatures */
(function () {
'use strict';
const { api, esc, $, $$, uid, ic, toast, modal, confirmDlg, promptDlg, fmtDate, today, can, state: S, TYPE_LABEL } = DF;

const CHECK_CYCLE = { '': 'OK', OK: 'NO', NO: 'N/A', 'N/A': '' };
const ckCls = v => v === 'OK' ? 'OK' : v === 'NO' ? 'NO' : v === 'N/A' ? 'NA' : '';
const ckTxt = v => v === 'OK' ? '✓' : v === 'NO' ? '✗' : v === 'N/A' ? '—' : '';
const isMobile = () => window.innerWidth < 900;
const FREQ = ['Monthly', 'Quarterly', 'Semi-Annual', 'Annual'];

// ------------------------------------------------------------------ section factory
function newSection(tpl, extra = {}) {
  const def = JSON.parse(JSON.stringify(tpl.definition));
  const s = { key: uid(), template: tpl.key, mode: tpl.mode, title: def.title || tpl.name, def, comments: '', ...extra };
  if (tpl.mode === 'table') s.rows = s.rows || [];
  if (tpl.mode === 'checklist') { s.answers = s.answers || {}; s.fields = s.fields || {}; s.unit = s.unit || ''; }
  if (tpl.mode === 'technical') { s.tech = s.tech || { kind: def.kind }; s.findings = s.findings || []; } // 3.18
  if (def.flowTest) { s.flow = s.flow || {}; s.fields.flow_unit = s.fields.flow_unit || 'GPM'; s.fields.pressure_unit = s.fields.pressure_unit || 'bar'; } // 3.18
  if (tpl.mode === 'form') { s.values = s.values || {}; s.lines = s.lines || {}; s.answers = s.answers || {}; }
  return s;
}
// next cabinet number in a hose reel / landing valve section: FHR-11 → FHR-12 (FHC-01 when the list is empty)
function nextRef(sec) {
  let pre = 'FHC-', w = 2, max = 0;
  for (const r of sec.rows || []) { const m = String(r.ref || '').match(/^(.*?)(\d+)\s*$/); if (!m) continue; const n = +m[2]; if (n >= max) { max = n; pre = m[1]; w = m[2].length; } }
  return pre + String(max + 1).padStart(w, '0');
}
function blankRow(sec, base = {}) {
  const r = { k: uid() };
  (sec.def.columns || []).forEach(c => { if (c.default && r[c.key] == null) r[c.key] = c.default; });
  if (sec.template === 'hose_reel' && !('ref' in base) && (sec.def.columns || []).some(c => c.key === 'ref')) r.ref = nextRef(sec);
  return Object.assign(r, base);
}
// copy registry/static fields from a previous inspection, clear the check results
function carryRow(sec, old) {
  const r = blankRow(sec);
  (sec.def.columns || []).forEach(c => { if (c.type === 'code' || c.registry || ['floor', 'location', 'level', 'qty', 'delay', 'kind', 'valve_pos'].includes(c.key)) if (old[c.key] != null) r[c.key] = old[c.key]; });
  return r;
}
function rowDefects(sec, row) {
  return (sec.def.columns || []).some(c => (c.type === 'check' && row[c.key] === 'NO') || (c.result && row[c.key] && c.good && !c.good.includes(row[c.key])));
}
function sectionDefects(sec) {
  if (sec.mode === 'table') return (sec.rows || []).filter(r => rowDefects(sec, r)).length;
  if (sec.mode === 'technical' && DF.Tech) { const c = DF.Tech.calc({ sections: [sec] }); return c ? c.F.length : 0; }
  if (sec.mode === 'checklist') return (sec.def.items || []).filter(it => DFItem.bad(sec.def, it, sec.answers[it.id])).length + (sec.def.flowTest && window.DFFlow ? DFFlow.calc(sec).issues.length : 0);
  return 0;
}
function sectionProgress(sec) {
  if (sec.mode === 'table') { const checks = (sec.def.columns || []).filter(c => c.type === 'check'); const done = (sec.rows || []).filter(r => checks.every(c => r[c.key])).length; return `${done}/${(sec.rows || []).length} items complete`; }
  if (sec.mode === 'technical') return `${(sec.findings || []).length} finding(s)`;
  if (sec.mode === 'checklist') { const n = (sec.def.items || []).length; const d = (sec.def.items || []).filter(it => sec.answers[it.id] && sec.answers[it.id].value).length; if (sec.def.flowTest && window.DFFlow) { const c = DFFlow.calc(sec); return `${d}/${n} answered · ${c.entered}/3 test points`; } return `${d}/${n} answered`; }
  return '';
}
DF.sectionDefects = sectionDefects;

// ------------------------------------------------------------------ Editor
const Ed = DF.Editor = { rep: null, dirty: false, pendingPhotos: [] };
// 3.19: a photo taken offline has been uploaded – show it as a normal photo (not “waiting”) without reopening the report
Ed.onPhotoSynced = (it, rid, out) => { const r = Ed.rep; if (!r) return; const i = Ed.pendingPhotos.findIndex(p => p._q === it.id); if (i >= 0) Ed.pendingPhotos.splice(i, 1);
  if (r.id === rid && Array.isArray(out)) { out.forEach(a => { if (!r.attachments.some(x => x.id === a.id)) r.attachments.push(a); }); if (document.getElementById('sections')) renderSections(); if (document.getElementById('photoCard')) renderPhotos(); } };
Ed.markDirty = (...a) => markDirty(...a); Ed.refreshHead = s => refreshSectionHead(s); Ed.photoArea = (...a) => photoArea(...a); // 3.18: used by the technical report
function markDirty() {
  Ed.dirty = true; const b = $('#saveBtn'); if (b) b.classList.add('primary');
  const st = $('#saveState'); if (st) st.textContent = 'Unsaved changes';
  autosaveLocal(); autoSaveDevice();
}
const autoSaveDevice = DF.debounce(() => { if (Ed.dirty && Ed.rep && Ed.rep.id && $('#edbar') && !Ed.saving) save({ silent: true, auto: true }); }, window.DF_LOCAL && !window.DF_CLOUD ? 1500 : 2500);
const plain = v => JSON.parse(JSON.stringify(v, (k, x) => (k[0] === '_' ? undefined : x))); // drop UI-only fields
const snap = r => plain({ header: r.header, sections: r.sections });
// the phone's safety copy of a report being typed, and putting it back after the app was closed (crash, battery, swiped away)
DF.Draft = {
  write(rep, base) { try { localStorage.setItem('dfs_draft:' + rep.id, JSON.stringify({ at: Date.now(), base, rep: { ...rep, attachments: undefined, history: undefined } })); } catch {} },
  read: id => { try { return JSON.parse(localStorage.getItem('dfs_draft:' + id) || 'null'); } catch { return null; } },
  restore(server, local) { // → { header, sections } to show, or null when there is nothing of mine to put back
    if (!local || !local.base || !local.rep || !(server.can && server.can.edit)) return null;
    const mine = snap(local.rep); if (DFMerge.same(mine, local.base)) return null; // nothing typed since that save
    const srv = snap(server); const merged = plain(DFMerge.mergeReport(srv, local.base, mine));
    return DFMerge.same(merged, srv) ? null : merged; } // already on the server
};
// the phone's own copy of what is being typed: written at once when typing starts, then at most every quarter second
let lastLocal = 0;
const writeLocal = () => { const r = Ed.rep; if (!r) return; lastLocal = Date.now();
  try { localStorage.setItem('dfs_draft:' + (r.id || r.localId), JSON.stringify({ at: Date.now(), base: r.id ? Ed.base : undefined, rep: { ...r, attachments: undefined, history: undefined } })); } catch {} };
const autosaveLocalLater = DF.debounce(writeLocal, 250);
const autosaveLocal = () => { if (Date.now() - lastLocal > 1000) writeLocal(); autosaveLocalLater(); };
// the phone hides or closes the app (home button, a call, swiped away, battery): save at once, do not wait for the timers
function flushNow() {
  const r = Ed.rep; if (!Ed.dirty || !r) return;
  try { localStorage.setItem('dfs_draft:' + (r.id || r.localId), JSON.stringify({ at: Date.now(), base: r.id ? Ed.base : undefined, rep: { ...r, attachments: undefined, history: undefined } })); } catch {}
  if (r.id && $('#edbar') && !Ed.saving) save({ silent: true, auto: true });
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow(); });
window.addEventListener('pagehide', flushNow);
Ed.onSynced = (localId, rep) => {
  const r = Ed.rep; if (!r || !$('#edbar')) return;
  if (localId && r.localId === localId && !r.id) { r.id = rep.id; history.replaceState(null, '', '#/report/' + rep.id); }
  if (r.id === rep.id) { Object.assign(r, { report_no: rep.report_no, version: rep.version, status: rep.status, updated_at: rep.updated_at }); renderBar(); }
};

// ---- new report wizard
DF.route('/new/:type', async ({ type, params }) => {
  if (!TYPE_LABEL[type]) return DF.go('/dashboard');
  await DF.loadRef().catch(() => {});
  const ppm = type === 'ppm';
  const ppmTpls = S.templates.filter(t => t.scope === 'ppm' && !t.definition.retired);
  const formTpl = S.templates.find(t => t.scope === type && t.mode === 'form');
  const defaults = ['fire_extinguisher', 'hose_reel', 'fire_alarm', 'fire_pumps', 'clean_agent'];
  const preSite = params.get('site_id');
  $('#page').innerHTML = `<div class="page-h"><a class="btn ghost icon" href="#/reports/${type}">${ic('back')}</a><div><h1>New ${TYPE_LABEL[type]}${ppm || type === 'service' || type === 'technical' ? '' : ' Report'}</h1><div class="sub">Step 1 – General information</div></div></div>
  <form class="card" id="nf"><div class="card-b stack"><div class="msg"></div>
    ${type === 'technical' ? `<div class="field"><label class="f">Technical report for · التقرير الفني لـ</label><div class="tr-kinds">${[['fire_alarm', 'Fire alarm system', 'نظام إنذار الحريق', 'bell'], ['fire_pumps', 'Fire pumps', 'مضخات الحريق', 'flow']].map(([k, en, ar, icn], i) => `<label class="tr-kind"><input type="radio" name="tech_kind" value="${k}" ${(params.get('kind') || 'fire_alarm') === k ? 'checked' : ''}><span>${ic(icn)}<b>${en}</b><small>${ar}</small></span></label>`).join('')}</div></div>` : ''}
    <div class="grid g2"><div class="field"><label class="f">Client / Company</label><input class="inp" id="clientName" name="client_name" placeholder="Type client or company name"></div>
    <div class="field"><label class="f">Site Name *</label><input class="inp" id="siteName" name="site_name" required placeholder="Type site name"></div></div>
    <div class="field"><label class="f">Site Location / Address</label><input class="inp" name="site_location"></div>
    <div class="grid g3"><div class="field"><label class="f">Inspection Date *</label><input class="inp" type="date" name="inspection_date" value="${today()}" required></div>
      ${ppm ? `<div class="field"><label class="f">Frequency</label><select class="inp" name="frequency">${FREQ.map(f => `<option>${f}</option>`).join('')}</select></div>` : `<div class="field"><label class="f">Report Title</label><input class="inp" name="title" placeholder="${esc(formTpl ? formTpl.definition.title : '')}"></div>`}
      <div class="field"><label class="f">Inspector / Engineer Name</label><input class="inp" name="engineer" list="people"></div></div>
    <div class="grid g2"><div class="field"><label class="f">Technician-1 Name</label><input class="inp" name="technician1" list="people" value="${esc(S.me.name)}"></div><div class="field"><label class="f">Technician-2 Name</label><input class="inp" name="technician2" list="people"></div></div>
    <div class="field"><label class="f">Additional Remarks</label><textarea class="inp" name="remarks" rows="2"></textarea></div>${params.get('sched') ? `<input type="hidden" name="sched" value="${esc(params.get('sched'))}"><div class="alert info small">📅 From the schedule · من الجدول</div>` : ''}
    <datalist id="people">${S.directory.map(u => `<option value="${esc(u.name)}">`).join('')}</datalist>
    ${ppm ? `<label class="check cl-use hidden" id="clUseW"><input type="checkbox" name="use_checklist" id="clUse" checked> <b>Use this site's checklist</b> – all equipment is filled in for you</label>
      <div id="tplBox"><div><label class="f">Equipment to inspect (you can add more sections later)</label><div class="chips" id="tplChips">${ppmTpls.map(t => `<button type="button" class="chip ${defaults.includes(t.key) ? 'on' : ''}" data-k="${t.key}">${esc(t.name)}</button>`).join('')}</div></div>
      <label class="check"><input type="checkbox" name="prefill" checked> Pre-fill equipment lists from the previous inspection of this site (checks are cleared)</label></div>` : ''}
    <div class="row"><button class="btn primary lg" type="submit">${ic('check')} Start ${ppm ? 'Inspection' : 'Report'}</button><span class="small muted">Report ID, creation date and author are recorded automatically.</span></div></div></form>`;
  // client first, then site – both typed, with suggestions from earlier reports
  const lc = v => String(v || '').trim().toLowerCase();
  const clientNames = () => [...S.clients.map(c => c.name), ...S.sites.map(s => s.client_name)];
  const siteFor = name => S.sites.find(s => lc(s.name) === lc(name));
  const clientIn = $('#clientName'), siteIn = $('#siteName'), locIn = $('[name=site_location]');
  const showCl = () => { if (!ppm) return; const s = siteFor(siteIn.value); const has = !!(s && s.checklist_id); $('#clUseW').classList.toggle('hidden', !has); $('#tplBox').classList.toggle('hidden', has && $('#clUse').checked); };
  if (ppm) { $('#clUse').onchange = showCl; siteIn.addEventListener('input', showCl); }
  const fillFromSite = () => { showCl(); const s = siteFor(siteIn.value); if (!s) return; if (s.client_name && !clientIn.value) clientIn.value = s.client_name; if (!locIn.value) locIn.value = [s.address, s.city].filter(Boolean).join(', '); };
  DF.suggest(clientIn, clientNames);
  DF.suggest(siteIn, () => { const c = lc(clientIn.value); const list = c ? S.sites.filter(s => lc(s.client_name) === c) : S.sites; return (list.length ? list : S.sites).map(s => s.name); }, fillFromSite);
  siteIn.addEventListener('change', fillFromSite);
  ['engineer', 'technician1', 'technician2'].forEach(n => { const el = $(`[name=${n}]`); el.removeAttribute('list'); DF.suggest(el, () => S.directory.map(u => u.name)); });
  if (preSite) { const s = S.sites.find(x => x.id === +preSite); if (s) { siteIn.value = s.name; fillFromSite(); } }
  if (params.get('site') && !siteIn.value) { // 3.16: started from the schedule
    if (params.get('client')) clientIn.value = params.get('client'); siteIn.value = params.get('site'); if (params.get('loc')) locIn.value = params.get('loc'); fillFromSite(); }
  // find or create the client and the site from what was typed
  async function resolveSite(fd) {
    let s = siteFor(fd.site_name); const cname = (fd.client_name || '').trim();
    let client = cname ? S.clients.find(c => lc(c.name) === lc(cname)) : null;
    if (cname && !client) { const r = await api('POST', '/api/clients', { name: cname }); client = { id: r.id, name: cname }; }
    if (!s) { const r = await api('POST', '/api/sites', { name: fd.site_name.trim(), client_id: client ? client.id : null, address: fd.site_location || null }); await DF.loadRef(); s = S.sites.find(x => x.id === r.id); }
    else if (client && !s.client_id) { await api('PUT', '/api/sites/' + s.id, { ...s, client_id: client.id }).catch(() => {}); }
    await DF.loadRef().catch(() => {});
    return s.id;
  }
  $$('#tplChips .chip').forEach(c => c.onclick = () => c.classList.toggle('on'));
  $('#nf').onsubmit = async e => {
    e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)); const btn = $('button[type=submit]', e.target); btn.disabled = true;
    try {
      fd.site_id = await resolveSite(fd); delete fd.site_name;
      const open = await DF.findOpenReport(fd.site_id, type);
      if (open === false) return;
      if (open && open !== 'new') return DF.go('/report/' + open.id);
      const { site_id, title, prefill, use_checklist, tech_kind, ...header } = fd; header.signatures = {};
      const st = S.sites.find(x => x.id === +site_id);
      const how = ppm && DF.Team ? await DF.Team.askMode() : 'alone'; if (!how) return; const team = how === 'team' ? { team: { mode: 'none', members: [] } } : {}; const tq = how === 'team' ? '?team=setup' : '';
      if (ppm && use_checklist && st && st.checklist_id) { // made from the site checklist
        const saved = await api('POST', `/api/sites/${site_id}/checklist/start`, { type, header, ...team }); toast(`Report ${saved.report_no} created`); return DF.go('/report/' + saved.id + tq); }
      let sections = [];
      if (ppm) {
        const keys = $$('#tplChips .chip.on').map(c => c.dataset.k);
        for (const k of keys) {
          const tpl = DF.tpl(k); let added = false;
          if (prefill) {
            try {
              const prev = await api('GET', `/api/reports/previous?site_id=${site_id}&template=${k}`);
              if (prev.found) prev.sections.forEach(ps => { const s = newSection(tpl, { title: ps.title, unit: ps.unit, fields: ps.mode === 'checklist' ? { ...(ps.fields || {}) } : undefined });
                if (s.mode === 'table') s.rows = (ps.rows || []).map(r => carryRow(s, r)); sections.push(s); added = true; });
            } catch {}
            if (!added && tpl.mode === 'table') { // no previous report – load the registered equipment for the site
              try { const eq = await api('GET', `/api/equipment?site_id=${site_id}&category=${tpl.definition.equipmentCategory}`);
                if (eq.length) { const s = newSection(tpl); s.rows = eq.map(x => carryRow(s, { code: x.code, location: x.location, type: x.type, capacity: x.capacity, kind: x.type, ...x.attrs })); sections.push(s); added = true; } } catch {}
            }
          }
          if (!added) sections.push(newSection(tpl));
        }
      } else if (type === 'technical') { sections = [newSection(DF.tpl('technical_' + (tech_kind === 'fire_pumps' ? 'fire_pumps' : 'fire_alarm')))]; // 3.18: one system per technical report
      } else if (type === 'flowtest') { const ft = DF.tpl('fire_pump_flow_test'); const s = newSection(ft, { unit: 'Fire Pump 1' }); s.fields.pump_no = 'Fire Pump 1'; // 3.18: flow test on its own – pump details come from the last test of this site
        try { const prev = await api('GET', `/api/reports/previous?site_id=${site_id}&template=fire_pump_flow_test&type=flowtest`); if (prev.found && prev.sections.length) { sections = prev.sections.map(ps => newSection(ft, { unit: ps.unit, fields: { ...(ps.fields || {}) } })); } } catch {}
        if (!sections.length) sections = [s];
      } else if (formTpl && !DF.SIMPLE_TYPES.includes(type)) sections = [newSection(formTpl)]; // Emergency / Installation / Repair: simple one-page report, no long form
      const rep = { type, site_id: +site_id, title: title || null, header, sections, status: 'draft', version: 1, attachments: [], can: { edit: true, share: can('reports.share'), approve: can('reports.approve'), delete: can('reports.delete') } };
      try { const saved = await api('POST', '/api/reports', { type, site_id: +site_id, title: rep.title, header, sections, ...team }); Object.assign(rep, saved, { attachments: [], can: rep.can }); toast(`Report ${saved.report_no} created`); DF.go('/report/' + saved.id + (type === 'service' ? '/service' : tq)); }
      catch (err) {
        if (err.status !== 0) throw err;
        rep.localId = 'local-' + uid(); rep.report_no = 'Pending sync';
        await DF.Outbox.add({ kind: 'save', localId: rep.localId, payload: { type, site_id: +site_id, title: rep.title, header, sections } });
        localStorage.setItem('dfs_draft:' + rep.localId, JSON.stringify({ at: Date.now(), rep }));
        toast('You are offline – report saved on this device and will sync automatically', 'warn', 5000); DF.go('/report/' + rep.localId);
      }
    } catch (err) { DF.msgBox($('.msg'), err.message); } finally { btn.disabled = false; }
  };
}, { nav: 'ppm', perm: ['reports.create'] });

// ---- open editor
DF.route('/report/:id', async ({ id, params }) => {
  let rep;
  if (id.startsWith('local-')) { const d = JSON.parse(localStorage.getItem('dfs_draft:' + id) || 'null'); if (!d) { toast('This offline report was already synced', 'warn'); return DF.go('/reports/all'); } rep = d.rep; }
  else {
    rep = await api('GET', '/api/reports/' + id + '?light=1'); rep._serverSnap = snap(rep);
    const local = JSON.parse(localStorage.getItem('dfs_draft:' + id) || 'null');
    const back = DF.Draft.restore(rep, local); // 3.14: work typed before the app closed is put back by itself, merged with the team's saves
    if (back) { rep.header = back.header; rep.sections = back.sections; setTimeout(() => { markDirty(); autoSaveDevice(); }, 50); toast('Your work from before the app closed was put back · تم استرجاع عملك قبل إغلاق التطبيق', 'ok', 6000); }
    else if (local && !local.base && local.rep.version === rep.version && JSON.stringify(snap(local.rep)) !== JSON.stringify(rep._serverSnap) && rep.can.edit) { // header too (names, signatures, the simple reports' Services rendered)
      if (await confirmDlg('This device has <b>unsaved changes</b> for this report from an earlier session. Restore them?', { ok: 'Restore my changes', title: 'Unsaved changes found' })) { rep.header = local.rep.header; rep.sections = local.rep.sections; setTimeout(markDirty, 50); }
      else localStorage.removeItem('dfs_draft:' + id);
    }
  }
  if (rep.type === 'service' && !id.startsWith('local-')) return DF.go(`/report/${id}/service`); // 3.16: Service Report on its own has its own page
  if (!rep.can || !rep.can.edit) return DF.go(`/report/${id}/view`);
  DF.shell(rep.type === 'ppm' || rep.type === 'checklist' ? 'ppm' : rep.type);
  Ed.rep = rep; Ed.dirty = false; Ed.pendingPhotos = []; Ed.base = rep._serverSnap || snap(rep); delete rep._serverSnap; startSync();
  // 3.19: photos taken offline (still waiting in the phone's queue) are shown again after the app is reopened
  DF.Outbox.all().then(items => { const mine = items.filter(i => i.kind === 'photo' && ((rep.id && i.reportId === rep.id) || (rep.localId && i.localId === rep.localId)) && i.blob); if (!mine.length || Ed.rep !== rep) return; mine.forEach(i => { if (!Ed.pendingPhotos.some(x => x._q === i.id)) Ed.pendingPhotos.push({ _q: i.id, row_key: i.row_key, url: URL.createObjectURL(i.blob), description: i.description || '' }); }); if (DF.Tech && rep.type === 'technical') { const b = document.querySelector('.tr-wrap'); if (b) renderSections(); } }).catch(() => {});
  // a site checklist made before an app update gets the improved checklist layout (saved like any change)
  if ((rep.type === 'checklist' || rep.status === 'draft' || rep.status === 'returned') && DF.Local && DF.Local.upDefs && DF.Local.upDefs(rep.sections)) setTimeout(() => { if (Ed.rep === rep) markDirty(); }, 0);
  DF.setLeaveGuard(async () => { if (Ed.dirty && Ed.rep.id) { await save({ silent: true }); if (!Ed.dirty) return true; } return !Ed.dirty || await confirmDlg('You have unsaved changes. Leave without saving? (A copy is kept on this device.)', { ok: 'Leave', danger: true }); });
  renderEditor();
  if (params && params.get('gen') === '1') setTimeout(() => { const b = document.getElementById('subBtn'); if (b) b.click(); }, 400); // 'Generate' pressed on the preview page
  if (params && params.get('team') === 'setup' && DF.Team) { history.replaceState(null, '', '#/report/' + rep.id); setTimeout(() => DF.Team.setup(Ed.rep), 300); }
  // 3.14: every equipment item has its own number – empty numbers are filled (EXT-001, CA-001, FHC-001, EL-001…), existing ones kept
  if (Ed.rep.status === 'draft' && (Ed.rep.type === 'checklist' || Ed.rep.type === 'ppm') && Ed.rep.can && Ed.rep.can.edit && DF.Num) {
    const res = DF.Num.fill(Ed.rep.sections, Ed.rep.header, { addCol: Ed.rep.type === 'checklist' });
    if (res.filled || res.tidied) { markDirty(); renderSections(); toast(res.filled ? `${res.filled} equipment number(s) filled in (EXT-…, CA-…, FHC-…, EL-…). You can change them.` : `${res.tidied} number(s) written in the same style (e.g. FHC-001)`, 'ok', 5000); } }
}, { nav: 'ppm' });

function renderEditor() {
  const r = Ed.rep; const CL = r.type === 'checklist';
  if (DF.isSimple(r)) { // Emergency / Installation / Repair: one simple page in the Service / Work Completion Report format
    $('#page').innerHTML = `<div class="ed-bar" id="edbar"></div>${DF.reviewBanner ? DF.reviewBanner(r) : ''}<div id="simpleBody"></div><div class="card sec-card" id="photoCard"></div>
      ${r.id ? `<div class="small muted" style="text-align:center;padding:10px">Created ${fmtDate(r.created_at, true)} by ${esc(r.created_by_name || '')}</div>` : ''}`;
    renderBar(); renderSimple(); renderPhotos(); $('#photoCard .ttl').textContent = 'Photos (optional)';
    if (r.id && (r.header || {}).dfs_need && !(r.header || {}).dfs && DF.Dfs) DF.Dfs.assign(r.id).then(n => { if (!n || Ed.rep !== r) return; r.header.dfs = n; delete r.header.dfs_need; renderBar(); }); // 3.25: DFS number
    return;
  }
  const miss = DF.Num && (CL || r.type === 'ppm') ? DF.Num.missing(r.sections) : 0;
  $('#page').innerHTML = `<div class="ed-bar" id="edbar"></div>${DF.reviewBanner ? DF.reviewBanner(r) : ''}<div class="card sec-card hidden" id="teamCard"></div>
    ${CL && DF.Team ? DF.Team.banner() : ''}${CL && miss ? `<div class="alert warn" style="margin-bottom:12px">${ic('warn')}<div class="grow"><b>${miss} item(s) have no number</b><div class="small">Tap “Fill missing numbers” – existing numbers are not changed.</div></div><button class="btn sm" id="fillNo">${ic('check')} Fill missing numbers</button></div>` : ''}
    ${CL ? `<div class="alert info cl-note">${ic('tpl')}<div><b>Site checklist – ${esc(r.site_name || '')}</b><div class="small">This is the site's equipment list only – no results are entered here. Add, change or remove equipment here. To inspect, tap “Start this month's report” and tick OK / not OK in the report.</div><div class="xs" style="margin-top:6px"><span>Made by</span> <b class="no-tr">${esc(r.header.made_by || r.created_by_name || '')}</b>${r.header.made_by ? ` · <span>received by</span> <b class="no-tr">${esc(r.created_by_name || '')}</b>` : ''}${r.updated_by_name && r.updated_by_name !== r.created_by_name ? ` · <span>last change by</span> <b class="no-tr">${esc(r.updated_by_name)}</b>` : ''}${!window.DF_LOCAL || window.DF_CLOUD ? ' · <span>shared with your whole team</span>' : ''}</div>
      <div class="row" style="margin-top:10px"><button class="btn primary lg" id="startBtn2">${ic('copy')} <span>Start this month's report</span></button><button class="btn lg" id="shareCl">${ic('share')} <span>Share checklist</span></button><button class="btn lg" id="impBtn2">${ic('upload')} <span>Import old report (PDF)</span></button></div></div></div>` : ''}
    ${!CL && DF.Simple ? DF.Simple.editorButton(r) : ''}<div class="card sec-card" id="genCard"></div>
    ${!CL && r.sections.length && r.type !== 'technical' ? `<div class="card allok-card"><div class="card-b row" style="gap:10px;align-items:center"><button class="btn ok lg" id="allOkAll">${ic('check')} <span>Mark everything OK</span></button><div class="small muted grow" style="min-width:180px">Sets every empty box in all sections to ✓ OK / Yes. Then change only the items with a problem.</div></div></div>` : ''}
    <div id="sections"></div>
    <div class="card ${r.type === 'technical' ? 'hidden' : ''}" style="border-style:dashed;margin-bottom:16px"><div class="card-b row" style="justify-content:center"><button class="btn navy" id="addSec">${ic('plus')} Add inspection section</button>${(r.type === 'ppm' || CL) && r.sections.some(x => x.mode === 'table' && x.template !== 'fire_pumps' && DF.liveCols(x).some(c => c.type === 'code')) ? `<button class="btn" id="scanAny">${ic('qr')} Scan any equipment</button>` : ''}</div></div>
    <div class="card sec-card ${CL ? 'hidden' : ''}" id="photoCard"></div>
    <div class="card sec-card ${CL ? 'hidden' : ''}" id="sigCard"></div>
    ${r.id ? `<div class="small muted" style="text-align:center;padding:10px">Created ${fmtDate(r.created_at, true)} by ${esc(r.created_by_name || '')} · Last updated ${fmtDate(r.updated_at, true)}${r.updated_by_name ? ' by ' + esc(r.updated_by_name) : ''} · Version ${r.version}</div>` : ''}`;
  renderBar(); renderGeneral(); renderSections(); renderPhotos(); renderSigs();
  if (DF.Team) DF.Team.card();
  if ($('#fillNo')) $('#fillNo').onclick = () => numberTools();
  $('#addSec').onclick = addSectionDialog;
  if ($('#allOkAll')) $('#allOkAll').onclick = markEverythingOk;
  if ($('#startBtn2')) $('#startBtn2').onclick = async () => { if (await ensureSaved()) DF.startFromChecklist(r.site_id); };
  if ($('#shareCl')) $('#shareCl').onclick = async () => { if (await ensureSaved()) DF.shareChecklist(Ed.rep.id); };
  if ($('#impBtn2')) $('#impBtn2').onclick = async () => { if (await ensureSaved()) DF.importOldReport(r.site_id, { hasChecklist: true }); };
  if ($('#scanAny')) $('#scanAny').onclick = () => DF.Scanner.open(code => scanIntoReport(code));
}

// ------------------------------------------------------------------ simple Emergency / Installation / Repair report
function renderSimple() {
  const r = Ed.rep; const h = r.header = r.header || {};
  if (!h.service || !Object.keys(h.service).length) { h.service = DF.Service.data(r); markDirty(); }
  const sv = h.service; ['systems', 'activities', 'parts'].forEach(k => { if (!Array.isArray(sv[k])) sv[k] = []; }); if (!sv.activities.includes(r.type)) sv.activities.push(r.type);
  const R2 = DF.Render; const AR = window.DF_LANG === 'ar';
  const nm = ([, en, ar]) => AR ? ar : (en.charAt(0) + en.slice(1).toLowerCase()).replace('fm-200', 'FM-200');
  const sigBox = (k, label) => { const s = sv[k] || {}; return `<div class="sig-box"><div class="row"><b class="small grow">${esc(label)}</b><button class="btn sm ${s.img ? '' : 'primary'}" data-ssig="${k}">${ic('sign')} ${s.img ? 'Re-sign' : 'Sign'}</button></div>
    ${s.img ? `<img src="${s.img}" alt="signature"><div class="small"><b>${esc(s.name || '')}</b>${s.position ? ' · ' + esc(s.position) : ''}</div>` : `<div class="small muted" style="margin-top:8px">Not signed yet${s.name ? ' – ' + esc(s.name) : ''}</div>`}</div>`; };
  const el = $('#simpleBody');
  const draw = () => {
    el.innerHTML = `<div class="card"><div class="card-h"><span class="ttl">Visit details</span></div><div class="card-b grid g2">
        <div class="field"><label class="f">Customer name</label><input class="inp" data-sv="customer" value="${esc(sv.customer || '')}"></div>
        <div class="field"><label class="f">Site name</label><input class="inp" data-sv="site" value="${esc(sv.site || '')}"></div>
        <div class="field"><label class="f">Location</label><input class="inp" data-sv="location" value="${esc(sv.location || '')}"></div>
        <div class="field"><label class="f">Date</label><input class="inp" type="date" data-sv="date" value="${esc(sv.date || '')}"></div>
        <div class="field"><label class="f">Time in</label><div class="row nowrap"><input class="inp" type="time" data-sv="time_in" value="${esc(sv.time_in || '')}"><button class="btn sm" data-now="time_in">Now</button></div></div>
        <div class="field"><label class="f">Time out</label><div class="row nowrap"><input class="inp" type="time" data-sv="time_out" value="${esc(sv.time_out || '')}"><button class="btn sm" data-now="time_out">Now</button></div></div></div></div>
      <div class="card"><div class="card-h"><span class="ttl">Type of system</span></div><div class="card-b sv-chips">${R2.SERVICE_SYSTEMS.map(x => `<label class="sv-chip ${sv.systems.includes(x[0]) ? 'on' : ''}"><input type="checkbox" data-ssys="${x[0]}" ${sv.systems.includes(x[0]) ? 'checked' : ''}><span class="no-tr">${esc(nm(x))}</span></label>`).join('')}</div>
        <div class="card-b small muted" style="padding-top:0">Type of activity: <b>${esc(nm(R2.SERVICE_ACTIVITIES.find(a => a[0] === r.type) || ['', r.type, r.type]))} ✓</b></div></div>
      <div class="card"><div class="card-h"><span class="ttl">${esc(R2.boxTitle(r)[2])}</span><span class="small muted no-tr">${esc(R2.boxTitle(r)[1])}</span></div><div class="card-b"><textarea class="inp" id="svText" rows="8" dir="auto" placeholder="What was done on this visit – e.g. Replaced damaged smoke detector, panel reset and tested.">${esc(sv.rendered || '')}</textarea><div class="simple-hint">Write in English, Arabic or both.</div></div></div>
      <div class="card"><div class="card-h"><span class="ttl">Spare parts used / required (optional)</span></div><div class="card-b stack" id="svParts">${sv.parts.map((p, i) => `<div class="sv-part" data-p="${i}"><input class="inp" data-pf="item" placeholder="Part / material" value="${esc(p.item || '')}"><input class="inp" data-pf="qty" placeholder="Qty" value="${esc(p.qty || '')}" inputmode="numeric"><input class="inp" data-pf="remarks" placeholder="Remarks – e.g. Replaced" value="${esc(p.remarks || '')}"><button class="btn ghost icon sm" data-pdel="${i}" title="Remove">${ic('trash')}</button></div>`).join('')}<button class="btn" id="svAddPart">${ic('plus')} Add part</button></div></div>
      <div class="card"><div class="card-h"><span class="ttl">Signatures</span><span class="small muted">Draw on the screen or upload a photo of the signature</span></div><div class="card-b grid g2">${sigBox('df', 'Diamond Falcon representative')}${sigBox('client', 'Client representative')}</div></div>`;
    $$('[data-sv]', el).forEach(i => i.oninput = i.onchange = () => { sv[i.dataset.sv] = i.value; if (i.dataset.sv === 'date') { h.inspection_date = i.value; } markDirty(); });
    $$('[data-now]', el).forEach(b => b.onclick = () => { const d = new Date(); const v = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; sv[b.dataset.now] = v; $(`[data-sv=${b.dataset.now}]`, el).value = v; markDirty(); });
    $$('[data-ssys]', el).forEach(cb => cb.onchange = () => { const k = cb.dataset.ssys; sv.systems = cb.checked ? [...new Set([...sv.systems, k])] : sv.systems.filter(x => x !== k); cb.closest('.sv-chip').classList.toggle('on', cb.checked); markDirty(); });
    $('#svText', el).oninput = e => { sv.rendered = e.target.value; markDirty(); };
    $('#svAddPart', el).onclick = () => { sv.parts.push({ item: '', qty: '1', remarks: '' }); markDirty(); draw(); setTimeout(() => { const l = $$('.sv-part [data-pf=item]', el).pop(); if (l) l.focus(); }, 30); };
    $('#svParts', el).oninput = e => { const p = e.target.closest('[data-p]'); if (!p || !e.target.dataset.pf) return; sv.parts[+p.dataset.p][e.target.dataset.pf] = e.target.value; markDirty(); };
    $$('[data-pdel]', el).forEach(b => b.onclick = () => { sv.parts.splice(+b.dataset.pdel, 1); markDirty(); draw(); });
    $$('[data-ssig]', el).forEach(b => b.onclick = async () => { const k = b.dataset.ssig; const cur = sv[k] || {};
      const s = await DF.signPad({ title: k === 'df' ? 'Diamond Falcon representative' : 'Client representative', own: k === 'df', name: cur.name || (k === 'df' ? (S.me || {}).name || '' : ''), position: cur.position || (k === 'df' ? (S.me || {}).job_title || '' : ''), positionLabel: k === 'df' ? 'Position' : 'Position / company' });
      if (!s) return; sv[k] = s; markDirty(); draw(); });
  };
  draw();
}

function renderBar() {
  const r = Ed.rep; const el = $('#edbar'); if (!el) return;
  if (r.type === 'checklist') {
    const n = r.sections.reduce((a, s) => a + (s.mode === 'table' ? (s.rows || []).length : 1), 0);
    el.innerHTML = `<a class="btn ghost icon" href="#/monthly" title="Back">${ic('back')}</a>
      <div class="grow" style="min-width:0;flex-basis:100px"><div class="row nowrap" style="gap:6px"><b class="ellipsis">Site checklist</b><span class="badge submitted">${n} items</span></div>
      <div class="xs muted ellipsis"><span id="saveState">${Ed.dirty ? 'Unsaved changes' : 'All changes saved'}</span> · ${esc(r.site_name || '')}</div></div>
      <span id="editors" class="badge active hidden" title="Also working on this checklist"></span>
      <button class="btn ${Ed.dirty ? 'primary' : ''}" id="saveBtn">${ic('save')}<span class="hide-m">Save</span></button>
      <button class="btn primary" id="startBtn">${ic('copy')}<span class="hide-m">Start this month's report</span></button>
      <button class="btn icon" id="moreBtn" title="More actions">${ic('more')}</button>`;
    $('#saveBtn').onclick = () => save();
    $('#startBtn').onclick = async () => { if (await ensureSaved()) DF.startFromChecklist(r.site_id); };
    $('#moreBtn').onclick = moreMenu; return;
  }
  const defects = r.sections.reduce((a, s) => a + sectionDefects(s), 0);
  el.innerHTML = `<a class="btn ghost icon" href="#/reports/${r.type}" title="Back">${ic('back')}</a>
    <div class="grow" style="min-width:0;flex-basis:100px"><div class="row nowrap" style="gap:6px"><b class="ellipsis">${esc(DF.repNo(r) || "New report")}</b><span class="badge ${DF.stCls(r)}">${DF.stLbl(r)}</span>${r.localId && !r.id ? '<span class="badge pending">offline</span>' : ''}</div>
    <div class="xs muted ellipsis"><span id="saveState">${Ed.dirty ? 'Unsaved changes' : 'All changes saved'}</span> · ${defects ? `<b style="color:var(--bad)">${defects} deficienc${defects > 1 ? 'ies' : 'y'}</b>` : 'no deficiencies'}</div></div>
    <span id="editors" class="badge active hidden" title="Also working on this report"></span>
    <button class="btn ${Ed.dirty ? 'primary' : ''}" id="saveBtn">${ic('save')}<span class="hide-m">Save</span></button>
    <button class="btn" id="pvBtn" title="Preview">${ic('eye')}<span class="hide-m">Preview</span></button>
    ${r._own ? '' : r.status === 'draft' || (r.type !== 'ppm' && r.correcting) ? (r.type === 'ppm' ? `<button class="btn navy" id="subBtn">${ic('send')}<span class="hide-m">Submit</span></button>` : `<button class="btn ok" id="subBtn">${ic('check')}<span class="hide-m">Generate report</span></button>`) : ''}
    ${r.status === 'submitted' && r.can.approve && r.type === 'ppm' ? `<button class="btn ok" id="apBtn">${ic('check')}<span class="hide-m">Approve</span></button>` : ''}
    <button class="btn icon" id="moreBtn" title="More actions">${ic('more')}</button>`;
  $('#saveBtn').onclick = () => save();
  $('#pvBtn').onclick = async () => { if (await ensureSaved()) DF.go(`/report/${Ed.rep.id}/view`); };
  if ($('#subBtn')) $('#subBtn').onclick = async () => {
    if (!(await ensureSaved())) return;
    if (!(await submitDlg(r))) return;
    await statusAction('submit');
    if (r.type === 'ppm') DF.offerChecklistUpdate(r);
  };
  if ($('#apBtn')) $('#apBtn').onclick = async () => { if (!(await ensureSaved())) return; const note = await promptDlg('Approve report', { label: 'Approval note (optional)', textarea: true, ok: 'Approve' }); if (note !== null) await statusAction('approve', { note }); };
  $('#moreBtn').onclick = moreMenu;
}
// ------------------------------------------------------------------ warning before Submit (English / Arabic, by the app language)
const SUBMIT_TO = 'Mohamed Samy (Administrator)', SUBMIT_TO_AR = 'محمد سامي (المدير)';
function unansweredItems(r) {
  const out = [];
  if (DF.isSimple(r)) { const sv = (r.header || {}).service || {}; if (!String(sv.rendered || '').trim()) out.push(window.DF_LANG === 'ar' ? 'الخدمات المقدمة' : 'Services rendered'); if (!(sv.systems || []).length) out.push(window.DF_LANG === 'ar' ? 'نوع النظام' : 'Type of system'); return out; }
  (r.sections || []).forEach(sec => { const t = sec.title || (sec.def && sec.def.name) || '';
    if (sec.mode === 'checklist') (sec.def.items || []).forEach((it, i) => { const a = sec.answers[it.id] || {};
      const rd = it.readings && it.readings.length && it.readings.every(k => String((a.readings || {})[k.key || k] || '').trim());
      if (!a.value && !rd) out.push(`${t} – ${i + 1}. ${it.text || it.label || ''}`); });
    else if (sec.mode === 'form') (((sec.def || {}).groups) || []).forEach(g => (g.fields || []).forEach(f => { const v = (sec.values || {})[f.key]; if (v == null || v === '' || (Array.isArray(v) && !v.length)) out.push(`${g.title || t} – ${f.label || f.key}`); }));
    else if (sec.mode === 'table') { const checks = (sec.def.columns || []).filter(c => c.type === 'check');
      (sec.rows || []).forEach((row, i) => { if (checks.length && !checks.every(c => row[c.key])) out.push(`${t} – ${row.code || row.name || row.location || 'row ' + (i + 1)}`); }); } });
  return out;
}
async function submitDlg(r) {
  let ar = false; try { ar = (localStorage.getItem('dfs_lang') || 'ar') === 'ar'; } catch {}
  const T = ar ? {
    title: 'إرسال التقرير للاعتماد', to: 'سيتم إرسال هذا التقرير إلى', lock: 'بعد الاعتماد لا يمكن تعديل التقرير أو حذفه.',
    check: 'يرجى مراجعة التقرير مرة أخرى قبل الإرسال، فقد تؤدي مشاكل الشبكة إلى عدم حفظ بعض الإجابات أو الصور.', pv: 'مراجعة التقرير (معاينة)',
    autoH: 'فحص تلقائي', pendOk: 'تم رفع جميع التغييرات', pendBad: n => `${n} تغيير بانتظار الإنترنت`,
    unOk: 'تمت الإجابة على جميع البنود', unBad: n => `${n} بند بدون إجابة:`, more: n => `و ${n} بنود أخرى`,
    ph: n => `${n} صورة مرفوعة`, phPend: n => ` (${n} بانتظار الرفع)`, def: n => n ? `${n} ملاحظة / عطل` : 'لا توجد ملاحظات',
    tick: 'لقد راجعت التقرير', send: 'إرسال', cancel: 'إلغاء',
    wait: 'لا يمكن الإرسال الآن: بعض التغييرات ما زالت على الهاتف بانتظار الإنترنت. التقرير محفوظ بأمان على هذا الهاتف وسيُرفع تلقائياً عند عودة الإنترنت، ثم يمكنك الإرسال.', to2: SUBMIT_TO_AR
  } : {
    title: 'Submit report for approval', to: 'This report will be sent to', lock: 'After approval the report cannot be changed or deleted.',
    check: 'Please check the report again before you submit. Network problems can stop some answers or photos from saving.', pv: 'Check report (preview)',
    autoH: 'Automatic check', pendOk: 'All changes are uploaded', pendBad: n => `${n} change(s) waiting for internet`,
    unOk: 'All items answered', unBad: n => `${n} item(s) not answered:`, more: n => `and ${n} more`,
    ph: n => `${n} photo(s) uploaded`, phPend: n => ` (${n} waiting to upload)`, def: n => n ? `${n} deficiency item(s)` : 'No deficiencies',
    tick: 'I have checked the report', send: 'Submit', cancel: 'Cancel',
    wait: 'You cannot submit yet: some changes are still on this phone waiting for internet. The report is safe on this phone and uploads by itself when the internet is back – then submit.', to2: SUBMIT_TO
  };
  // Emergency / Installation / Repair: no approval – Generate makes the report final
  if (r.type !== 'ppm') Object.assign(T, ar ? { title: 'إنشاء التقرير النهائي', lock: 'لا يحتاج هذا التقرير اعتماداً: يُحفظ كتقرير نهائي ويظهر فوراً لدى المدير وملف التقارير (المحاسب). بعد الإنشاء يُقفل التقرير – استخدم «تصحيح» إذا لزم تغيير شيء.', to: 'سيتم إرسال هذا التقرير إلى', to2: SUBMIT_TO_AR + ' + ملف التقارير',
      check: 'راجع المعاينة قبل الإنشاء: هذا ما سيستلمه العميل والمكتب.', pv: 'معاينة التقرير', tick: 'لقد راجعت المعاينة', send: 'إنشاء', sigOk: 'وقّع العميل تقرير الخدمة', sigNo: 'لم يوقّع العميل تقرير الخدمة بعد (اختياري)',
      wait: 'لا يمكن الإنشاء الآن: بعض التغييرات ما زالت على الهاتف بانتظار الإنترنت. التقرير محفوظ بأمان على هذا الهاتف وسيُرفع تلقائياً عند عودة الإنترنت.' }
    : { title: 'Generate the final report', lock: 'No approval needed: this report is saved as final and appears at once for the administrator and the Report File (accountant). After Generate it is locked – use “Correct” if something must change.', to: 'This report will be sent to', to2: SUBMIT_TO + ' + Report File',
      check: 'Check the preview before you generate: this is what the client and the office will get.', pv: 'Preview the report', tick: 'I have checked the preview', send: 'Generate', sigOk: 'Client signed the Service Report', sigNo: 'Client has not signed the Service Report yet (optional)',
      wait: 'You cannot generate yet: some changes are still on this phone waiting for internet. The report is safe on this phone and uploads by itself when the internet is back.' });
  const un = unansweredItems(r), defs = r.sections.reduce((a, s) => a + sectionDefects(s), 0);
  const photos = (r.attachments || []).filter(a => /^image/.test(a.mime || '')).length;
  const pendCount = async () => { let n = 0; try { if (window.DF_CLOUD && DF.Cloud && DF.Cloud.pendingCount) n = await DF.Cloud.pendingCount(); } catch {} return n + ((Ed.pendingPhotos || []).length); };
  const li = (ok, txt, extra = '') => `<div class="sd-li ${ok ? 'ok' : 'bad'}"><span>${ok ? '✓' : '!'}</span><div>${txt}${extra}</div></div>`;
  return new Promise(res => {
    let done = false, pend = 0, timer = null;
    const m = modal({ title: T.title, cls: 'submit-dlg', body: '', foot: `<button class="btn" data-close>${T.cancel}</button><button class="btn ${r.type === 'ppm' ? 'navy' : 'ok'}" id="sdGo" disabled>${ic(r.type === 'ppm' ? 'send' : 'check')} ${T.send}</button>`,
      onClose: () => { clearInterval(timer); if (!done) res(false); } });
    m.el.querySelector('.modal').setAttribute('dir', ar ? 'rtl' : 'ltr');
    const draw = () => {
      m.body.innerHTML = `<div class="sd-to">${ic('send')}<div>${T.to}<br><b>${T.to2}</b><div class="xs muted" dir="ltr">${esc(DF.repNo(r))} · ${esc(r.site_name || '')}</div></div></div>
        <div class="sd-warn">⚠ ${T.lock}</div>
        <div class="sd-info">${T.check}<div style="margin-top:8px"><button class="btn sm" id="sdPv">${ic('eye')} ${T.pv}</button></div></div>
        <div class="sd-h">${T.autoH}</div>
        ${li(!pend, pend ? T.pendBad(pend) : T.pendOk)}
        ${li(!un.length, un.length ? T.unBad(un.length) : T.unOk, un.length ? `<ul class="sd-un" dir="ltr">${un.slice(0, 8).map(x => `<li>${esc(x)}</li>`).join('')}${un.length > 8 ? `<li class="muted">${T.more(un.length - 8)}</li>` : ''}</ul>` : '')}
        ${li(true, T.ph(photos), (Ed.pendingPhotos || []).length ? T.phPend(Ed.pendingPhotos.length) : '')}
        ${r.type !== 'ppm' ? li(!!((((r.header || {}).service || {}).client || {}).img), (((r.header || {}).service || {}).client || {}).img ? T.sigOk : T.sigNo) : ''}
        ${li(!defs, T.def(defs))}
        ${r.team ? (() => { const notDone = (r.team.members || []).filter(x => !(r.team.done || {})[x.uid]); return li(!notDone.length, notDone.length ? (ar ? `لم ينهِ جزءه بعد: ${notDone.map(x => esc(x.name)).join('، ')}` : `Not finished yet: ${notDone.map(x => esc(x.name)).join(', ')}`) : (ar ? 'أنهى كل الفريق أجزاءهم' : 'Every team member finished his part')); })() : ''}
        ${pend ? `<div class="sd-block" id="sdWait">${T.wait}</div>` : ''}
        <label class="sd-tick"><input type="checkbox" id="sdTick" ${m._tick ? 'checked' : ''} ${pend ? 'disabled' : ''}> <b>${T.tick}</b></label>`;
      const go = $('#sdGo', m.el); const tick = $('#sdTick', m.el);
      const upd = () => { go.disabled = !!pend || !tick.checked; }; tick.onchange = () => { m._tick = tick.checked; upd(); }; upd();
      $('#sdPv', m.el).onclick = () => { m.close(); DF.go(`/report/${r.id}/view`); };
    };
    const refresh = async () => { const n = await pendCount(); if (n !== pend || !m.body.innerHTML) { pend = n; if (pend) m._tick = false; draw(); } };
    $('#sdGo', m.el).onclick = async () => { if (await pendCount()) { refresh(); return; } done = true; clearInterval(timer); m.el.remove(); res(true); };
    refresh(); timer = setInterval(refresh, 2000);
  });
}
DF.submitDlg = submitDlg; DF.unansweredItems = unansweredItems;
async function statusAction(act, body = {}) {
  if (act === 'submit' && DF.Dfs && (Ed.rep.header || {}).dfs_need && !(Ed.rep.header || {}).dfs) { const n = await DF.Dfs.assign(Ed.rep.id); if (n) { Ed.rep.header.dfs = n; delete Ed.rep.header.dfs_need; } } // 3.25: number before Generate (without internet it comes later)
  try { const rep = await api('POST', `/api/reports/${Ed.rep.id}/${act}`, body); Object.assign(Ed.rep, { status: rep.status, version: rep.version, updated_at: rep.updated_at }); toast({ submit: Ed.rep.type === 'ppm' ? 'Report submitted for approval' : 'Report generated – sent to the administrator and the Report File (no approval needed)', approve: 'Report approved', return: 'Report returned to draft' }[act]); renderBar(); }
  catch (e) { toast(e.message, 'err'); }
}
async function ensureSaved() {
  if (Ed.dirty || !Ed.rep.id) await save();
  if (!Ed.rep.id) { toast('Please connect to the internet to sync this report first', 'warn'); return false; }
  return !Ed.dirty;
}
Ed.ensureSaved = ensureSaved;

function moreMenu() {
  const r = Ed.rep;
  if (r.type === 'checklist') {
    const m = modal({ title: 'Checklist actions', body: `<div class="stack">
      <button class="btn block lg primary" style="justify-content:flex-start" data-c="start">${ic('copy')} Start this month's report</button>
      <button class="btn block" style="justify-content:flex-start" data-c="share">${ic('share')} Share checklist (PDF – WhatsApp, email…)</button>
      <button class="btn block" style="justify-content:flex-start" data-c="import">${ic('upload')} Import old report (PDF)</button>
      <button class="btn block" style="justify-content:flex-start" data-c="reload">${ic('download')} Replace with the equipment of the latest report</button>
      <button class="btn block" style="justify-content:flex-start" data-c="changes">${ic('log')} Change history (who changed what)</button>
      <button class="btn block" style="justify-content:flex-start" data-c="numbers">${ic('qr')} Fill missing numbers / fix duplicates</button>
      <button class="btn block" style="justify-content:flex-start" data-c="history">${ic('hist')} Checklist history (restore an older version)</button>
      ${r.can.delete ? `<button class="btn block danger" style="justify-content:flex-start" data-c="delete">${ic('trash')} Delete checklist</button>` : ''}</div>`, foot: false });
    $$('[data-c]', m.el).forEach(b => b.onclick = async () => { m.close(); const a = b.dataset.c;
      if (a === 'changes') { if (DF.Team) DF.Team.historyDialog(Ed.rep); return; }
      if (!(await ensureSaved())) return;
      if (a === 'start') DF.startFromChecklist(r.site_id);
      if (a === 'import') DF.importOldReport(r.site_id, { hasChecklist: true });
      if (a === 'share') DF.shareChecklist(r.id);
      if (a === 'history') DF.Render.historyDialog(r.id);
      if (a === 'changes' && DF.Team) DF.Team.historyDialog(Ed.rep);
      if (a === 'numbers') numberTools();
      if (a === 'reload' && await confirmDlg('Replace this checklist with the equipment list of the latest PPM report for this site?', { ok: 'Replace' })) {
        try { await api('POST', `/api/sites/${r.site_id}/checklist`, {}); toast('Checklist updated'); Ed.dirty = false; DF.render(); } catch (e) { toast(e.message, 'err'); } }
      if (a === 'delete' && await confirmDlg('Delete the checklist of this site? Reports already made are not affected.', { danger: true, ok: 'Delete' })) {
        await api('DELETE', '/api/reports/' + r.id); Ed.dirty = false; DF.setLeaveGuard(null); toast('Checklist deleted'); DF.go('/monthly'); }
    }); return;
  }
  const items = [
    r.type !== 'checklist' && !DF.isSimple(r) && ['service', 'Service Report (customer signs on site)', 'sign'], ['pdf', 'Download PDF', 'pdf'], !window.DF_ART && ['print', 'Print', 'print'],
    r.can.share && ['share', window.DF_LOCAL ? 'Share PDF (WhatsApp, email…)' : 'Share secure link / send PDF', 'share'], r.can.share && !window.DF_LOCAL && ['forward', 'Forward to a colleague', 'send'],
    ['next', 'Start next inspection from this report', 'copy'], r.type === 'ppm' && ['tochk', 'Save as the site checklist', 'tpl'], ['history', 'Report history & versions', 'hist'],
    r.status !== 'draft' && r.can.approve && (r.type === 'ppm' || !window.DF_OPEN) && ['return', 'Return to draft (for correction)', 'back'],
    r.can.delete && !(window.DF_OPEN && r.status !== 'draft' && !(DF.Cloud && DF.Cloud.sup)) && ['delete', 'Delete report', 'trash'],
  ].filter(Boolean);
  const m = modal({ title: 'Report actions', body: `<div class="stack">${items.map(i => `<button class="btn block ${i[0] === 'delete' ? 'danger' : ''}" style="justify-content:flex-start" data-a="${i[0]}">${ic(i[2])} ${i[1]}</button>`).join('')}</div>`, foot: false });
  $$('[data-a]', m.el).forEach(b => b.onclick = async () => {
    m.close(); const a = b.dataset.a;
    if (['pdf', 'print', 'share', 'forward', 'history', 'return'].includes(a) && !(await ensureSaved())) return;
    if (a === 'service') { if (await ensureSaved()) DF.go(`/report/${Ed.rep.id}/service`); return; }
    if (a === 'pdf') DF.Render.downloadPdf(Ed.rep.id);
    if (a === 'print') { if (DF.native()) DF.Render.downloadPdf(Ed.rep.id); else DF.go(`/report/${Ed.rep.id}/view?print=1`); }
    if (a === 'share') DF.Render.shareDialog(Ed.rep.id);
    if (a === 'forward') DF.Render.forwardDialog(Ed.rep.id);
    if (a === 'history') DF.Render.historyDialog(Ed.rep.id);
    if (a === 'return') { const note = await promptDlg('Return to draft', { label: 'Reason / corrections needed', textarea: true, ok: 'Return' }); if (note !== null) statusAction('return', { note }); }
    if (a === 'next') { if (await ensureSaved()) DF.repeatReport(Ed.rep.id, Ed.rep.report_no); }
    if (a === 'tochk') { if (await ensureSaved()) DF.saveAsChecklist(Ed.rep); }
    if (a === 'delete' && await confirmDlg(`Delete report <b>${esc(DF.repNo(r))}</b>? This cannot be undone by regular users.`, { danger: true, ok: 'Delete' })) {
      await api('DELETE', '/api/reports/' + r.id); Ed.dirty = false; DF.setLeaveGuard(null); localStorage.removeItem('dfs_draft:' + r.id); toast('Report deleted'); DF.go('/reports/' + r.type);
    }
  });
}
async function startNext() {
  const r = Ed.rep;
  if (!(await confirmDlg('Create a new report for the same site with the same equipment lists and checklist units? All check results are cleared.', { ok: 'Create new report' }))) return;
  const sections = r.sections.map(s => { const n = { ...JSON.parse(JSON.stringify(s)), key: uid(), comments: '' };
    if (n.mode === 'table') n.rows = (s.rows || []).map(x => carryRow(n, x));
    if (n.mode === 'checklist') { n.answers = {}; n.corrective = ''; }
    if (n.mode === 'form') { n.values = {}; n.lines = {}; n.answers = {}; }
    return n; });
  const header = { ...r.header, inspection_date: today(), signatures: {} };
  const rep = await api('POST', '/api/reports', { type: r.type, site_id: r.site_id, title: r.title, header, sections });
  Ed.dirty = false; DF.setLeaveGuard(null); toast(`New report ${rep.report_no} created`); DF.go('/report/' + rep.id);
}

async function save({ silent, auto } = {}) {
  const r = Ed.rep; const btn = $('#saveBtn'); if (btn) btn.disabled = true; Ed.saving = true;
  const sent = snap(r);
  const payload = { type: r.type, site_id: r.site_id, title: r.title, header: plain(sent.header), sections: plain(sent.sections), base_version: r.version, base: r.id && Ed.base ? plain(Ed.base) : undefined, quiet: !!auto }; // header/sections: separate copies – the save may add numbers to them
  try {
    let rep;
    if (r.id) rep = await api('PUT', '/api/reports/' + r.id, payload);
    else if (r.localId) { await queueSave(payload); return; }
    else rep = await api('POST', '/api/reports', payload);
    Object.assign(r, { id: rep.id, report_no: rep.report_no, version: rep.version, status: rep.status, updated_at: rep.updated_at, updated_by_name: rep.updated_by_name });
    applyServer(rep, sent);
    localStorage.removeItem('dfs_draft:' + r.id);
    if (!silent) toast(navigator.onLine ? 'Report saved' : 'Saved on this phone (no internet) – it will upload automatically when the internet is back', navigator.onLine ? 'ok' : 'warn', navigator.onLine ? 3500 : 5000);
    renderBar();
  } catch (e) {
    if (e.status === 0) await queueSave(payload);
    else if (e.status === 409 && e.data && e.data.conflict) { r.version = e.data.version; Ed.saving = false; return save({ silent }); }
    else toast(e.message, 'err', 6000);
  } finally { if (btn) btn.disabled = false; Ed.saving = false; }
}
// Put the server's merged copy (which may contain other technicians' work) into the editor
// without losing anything typed while the save was on its way.
function applyServer(rep, sent) {
  const r = Ed.rep; const server = snap(rep); const now = snap(r);
  const typedMeanwhile = !DFMerge.same(now, sent);
  const othersChanged = !DFMerge.same(server, sent);
  const busy = document.querySelector('.modal-bg') || (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && document.activeElement.closest('#page'));
  if (!othersChanged) { Ed.base = server; Ed.dirty = typedMeanwhile; if (typedMeanwhile) autoSaveDevice(); return; }
  if (busy) { Ed.base = sent; Ed.dirty = typedMeanwhile; Ed.refreshPending = true; if (typedMeanwhile) autoSaveDevice(); return; } // everything sent is saved; the server's additions are shown after the dialog / typing ends
  // a separate copy: the editor's rows must never be the same objects as the saved base, or later taps would change both and be lost
  const merged = plain(typedMeanwhile ? DFMerge.mergeReport(server, sent, now) : server);
  const collapsed = new Set(r.sections.filter(x => x._collapsed).map(x => x.key));
  r.header = merged.header; r.sections = merged.sections; r.sections.forEach(x => { if (collapsed.has(x.key)) x._collapsed = true; });
  if (rep.attachments) r.attachments = rep.attachments;
  Ed.base = server; Ed.dirty = typedMeanwhile; Ed.refreshPending = false;
  const y = window.scrollY; renderEditor(); window.scrollTo(0, y);
  if (typedMeanwhile) autoSaveDevice();
}
// Team mode: every few seconds see who else is in the report and pull their changes
let syncTimer = null;
function startSync() {
  clearInterval(syncTimer); if (window.DF_LOCAL && !window.DF_CLOUD) return;
  const tick = async () => {
    const r = Ed.rep; if (!r || !r.id || !$('#edbar')) { clearInterval(syncTimer); return; }
    if (document.hidden || Ed.saving) return;
    let h; try { h = await api('GET', `/api/reports/${r.id}/head`); } catch { return; }
    const chip = $('#editors'); if (chip) { chip.innerHTML = h.editors.length ? `${ic('users')} <span>${esc(h.editors.join(', '))}</span>` : ''; chip.classList.toggle('hidden', !h.editors.length); }
    if (h.version > r.version || Ed.refreshPending) {
      if (Ed.dirty) { save({ silent: true, auto: true }); return; }
      if (document.querySelector('.modal-bg') || (document.activeElement && document.activeElement.closest('#page') && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) { Ed.refreshPending = true; return; }
      try { const rep = await api('GET', '/api/reports/' + r.id + '?light=1'); if (Ed.dirty || Ed.saving) return; Object.assign(r, { version: rep.version, status: rep.status, updated_at: rep.updated_at, updated_by_name: rep.updated_by_name }); applyServer(rep, snap(r)); if (h.updated_by_name && h.updated_by_name !== (DF.state.me || {}).name) toast(`${h.updated_by_name}: ${window.DF_TR ? window.DF_TR('updated the report') : 'updated the report'}`); renderBar(); } catch {}
    }
  };
  syncTimer = setInterval(tick, window.DF_CLOUD ? 4000 : 6000); setTimeout(tick, 800);
}
async function queueSave(payload) {
  const r = Ed.rep;
  const items = await DF.Outbox.all(); // keep only the newest queued save per report
  for (const it of items) if (it.kind === 'save' && ((r.id && it.reportId === r.id) || (r.localId && it.localId === r.localId))) await DF.Outbox.del(it.id);
  await DF.Outbox.add({ kind: 'save', reportId: r.id || null, localId: r.id ? null : r.localId, payload });
  Ed.dirty = false; autosaveLocal();
  toast('Offline – changes saved on this device and will sync automatically', 'warn', 4500); renderBar();
}
Ed.save = save;

// ------------------------------------------------------------------ general info
function renderGeneral() {
  const r = Ed.rep, h = r.header; const ppm = r.type === 'ppm';
  const site = S.sites.find(s => s.id === r.site_id);
  const f = (k, l, extra = '') => `<div class="field"><label class="f">${l}</label><input class="inp" data-h="${k}" value="${esc(h[k] || '')}" ${extra}></div>`;
  $('#genCard').innerHTML = `<div class="card-h" style="cursor:pointer" id="genH"><span class="ttl">General Information</span><span class="muted small ellipsis grow">${esc(site ? site.name : '')} · ${fmtDate(h.inspection_date)}</span>${ic('down')}</div>
  <div class="card-b stack ${r.sections.length && r.id ? 'hidden' : ''}" id="genB">
    <div class="grid g3"><div class="field"><label class="f">Site Name</label><select class="inp" id="gSite">${S.sites.map(s => `<option value="${s.id}" ${s.id === r.site_id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
      ${f('client_name', 'Client / Company', 'placeholder="Type client or company name"')}${f('site_location', 'Site Location / Address')}</div>
    <div class="grid g4"><div class="field"><label class="f">Inspection Date</label><input class="inp" type="date" data-h="inspection_date" value="${esc(h.inspection_date || '')}"></div>
      ${ppm ? `<div class="field"><label class="f">Frequency</label><div class="freq-pick">${FREQ.map(x => `<label><input type="radio" name="freqR" data-h="frequency" value="${x}" ${(FREQ.find(f => f.toLowerCase() === String(h.frequency || '').toLowerCase()) || 'Monthly') === x ? 'checked' : ''}>${x}</label>`).join('')}</div></div>` : `<div class="field"><label class="f">Report Title</label><input class="inp" id="gTitle" value="${esc(r.title || '')}"></div>`}
      <div class="field" style="grid-column:span 2"><label class="f">Inspector / Engineer Name</label><input class="inp" data-h="engineer" list="people" value="${esc(h.engineer || h.inspector || '')}"></div></div>
    <div class="grid g3">${f('technician1', 'Technician-1 Name', 'list="people"')}${f('technician2', 'Technician-2 Name', 'list="people"')}<div class="field"><label class="f">Report No. / Version</label><input class="inp" readonly value="${esc(r.report_no || '')} · v${r.version || 1}"></div></div>
    <div class="field"><label class="f">Additional Remarks</label><textarea class="inp" data-h="remarks" rows="2">${esc(h.remarks || '')}</textarea></div>
    <datalist id="people">${S.directory.map(u => `<option value="${esc(u.name)}">`).join('')}</datalist></div>`;
  $('#genH').onclick = () => $('#genB').classList.toggle('hidden');
  $$('[data-h]', $('#genCard')).forEach(el => el.addEventListener('input', () => { h[el.dataset.h] = el.value; markDirty(); }));
  $('#gSite').onchange = e => { r.site_id = +e.target.value; const s = S.sites.find(x => x.id === r.site_id); if (s && s.client_name) h.client_name = s.client_name; h.site_location = s ? [s.address, s.city].filter(Boolean).join(', ') : ''; markDirty(); renderGeneral(); $('#genB').classList.remove('hidden'); };
  if ($('#gTitle')) $('#gTitle').oninput = e => { r.title = e.target.value; markDirty(); };
}

// ------------------------------------------------------------------ sections
function addSectionDialog() {
  const r = Ed.rep;
  const list = S.templates.filter(t => (r.type === 'flowtest' ? t.scope === 'flowtest' : (t.scope === 'ppm' || t.scope === r.type)) && !t.definition.retired);
  const m = modal({ title: 'Add inspection section', wide: true, foot: false,
    body: `<p class="small muted" style="margin-top:0">Choose the equipment / system to inspect. Checklists can be added more than once (e.g. one per building or pump).</p><div class="tpl-pick">${list.map(t => `<button data-k="${t.key}"><b>${esc(t.name)}</b><span>${t.mode === 'table' ? 'Equipment list' : t.mode === 'checklist' ? 'Checklist' : 'Service form'}${t.definition.standard ? ' · ' + esc(t.definition.standard) : ''}</span></button>`).join('')}</div>` });
  $$('[data-k]', m.el).forEach(b => b.onclick = async () => {
    m.close(); const tpl = DF.tpl(b.dataset.k); const s = newSection(tpl);
    if (tpl.definition.repeatable) { const u = await promptDlg(tpl.name, { label: (tpl.definition.unitLabel || 'Building / Area') + ' (optional)', placeholder: tpl.definition.unitHint || 'e.g. Main Building', ok: 'Add' }); if (u === null) return; s.unit = u; if (tpl.key === 'fire_alarm' && u) s.fields.panel_name = u; s.fields = { area: u }; if (tpl.key === 'fire_telephone_panel' && u) s.fields.panel_location = u; if (tpl.definition.flowTest) s.fields = { pump_no: u, flow_unit: 'GPM', pressure_unit: 'bar' }; }
    r.sections.push(s); markDirty(); renderSections();
    setTimeout(() => document.getElementById('sec-' + s.key).scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  });
}
function renderSections() { $('#sections').innerHTML = ''; Ed.rep.sections.forEach((s, i) => $('#sections').appendChild(sectionCard(s, i))); renderBar(); if (DF.Team) DF.Team.applyAll(); }
// 3.14: fill missing numbers / fix duplicates
function numberTools() {
  const r = Ed.rep; const res = DF.Num.fill(r.sections, r.header, { addCol: r.type === 'checklist' }); const d = DF.Num.fixDuplicates(r.sections, r.header);
  markDirty(); renderEditor(); toast(res.filled || d || res.tidied ? `${res.filled} number(s) filled${d ? `, ${d} duplicate(s) renumbered` : ''}${res.tidied ? `, ${res.tidied} tidied` : ''}` : 'Every item already has its own number', 'ok', 5000);
}
Ed.numberTools = numberTools;

function sectionCard(sec, idx) {
  const el = document.createElement('div'); el.className = 'card sec-card'; el.id = 'sec-' + sec.key;
  const n = Ed.rep.sections.length; const d = sectionDefects(sec);
  el.innerHTML = `<div class="card-h"><button class="btn ghost icon sm" data-act="toggle">${ic(sec._collapsed ? 'down' : 'up')}</button>
    <div class="grow" style="min-width:0"><div class="ttl ellipsis">${esc(sec.title)}${sec.unit ? ` <span class="muted">— ${esc(sec.unit)}</span>` : ''}</div><div class="xs muted ellipsis">${esc(sec.def.standard || '')}${sec.def.standard ? ' · ' : ''}<span class="prog">${sectionProgress(sec)}</span></div></div>
    <span class="badge ${d ? 'bad' : 'good'} dcount">${d} defect${d === 1 ? '' : 's'}</span>
    <button class="btn ghost icon sm hide-m" data-act="up" ${idx === 0 ? 'disabled' : ''} title="Move up">${ic('up')}</button><button class="btn ghost icon sm hide-m" data-act="down" ${idx === n - 1 ? 'disabled' : ''} title="Move down">${ic('down')}</button>
    <button class="btn ghost icon sm" data-act="menu" title="Section options">${ic('more')}</button></div><div class="sec-body ${sec._collapsed ? 'hidden' : ''}"></div>`;
  const body = $('.sec-body', el);
  if (sec.mode === 'table') renderTable(sec, body);
  else if (sec.mode === 'checklist') renderChecklist(sec, body);
  else if (sec.mode === 'technical' && DF.Tech) DF.Tech.render(sec, body); // 3.18
  else renderForm(sec, body);
  const sameKind = Ed.rep.sections.filter(x => x.template === sec.template);
  if (sec.def.repeatable && sameKind[sameKind.length - 1] === sec && (sec.template === 'fire_alarm' || sec.template === 'fire_pumps' || sec.template === 'fire_telephone_panel' || sec.template === 'fire_pump_flow_test')) {
    const ab = document.createElement('div'); ab.className = 'card-b sec-add'; ab.innerHTML = `<button class="btn block lg">${ic('plus')} <span>${esc(sec.def.addSectionLabel || sec.def.addLabel || 'Add another')}</span></button>`;
    ab.querySelector('button').onclick = () => addAnother(sec); body.appendChild(ab);
  }
  $('.card-h', el).addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return; const a = b.dataset.act; const arr = Ed.rep.sections; const i = arr.indexOf(sec);
    if (a === 'toggle') { sec._collapsed = !sec._collapsed; body.classList.toggle('hidden'); b.innerHTML = ic(sec._collapsed ? 'down' : 'up'); return; }
    if (a === 'up' || a === 'down') { const j = a === 'up' ? i - 1 : i + 1; [arr[i], arr[j]] = [arr[j], arr[i]]; markDirty(); renderSections(); return; }
    if (a === 'menu') sectionMenu(sec);
  });
  return el;
}
// one tap for the whole report: every empty check → OK (or N/A where it does not apply), every empty checklist item → first answer (Yes)
function markEverythingOk() {
  let n = 0;
  for (const sec of Ed.rep.sections) {
    if (sec.mode === 'table') { const cols = DF.liveCols(sec); const checks = cols.filter(c => c.type === 'check');
      sec.rows.forEach(r => { checks.forEach(c => { if (!r[c.key]) { r[c.key] = isNA(c, r) ? 'N/A' : 'OK'; n++; } }); autoStatus(sec, r, cols); }); }
    else if (sec.mode === 'checklist') { const o = (sec.def.options || ['Yes'])[0]; (sec.def.items || []).forEach(it => { const a = sec.answers[it.id] = sec.answers[it.id] || {}; if (!a.value) { a.value = o; n++; } }); }
  }
  markDirty(); renderSections(); toast(n ? `${n} boxes marked OK – now change only the items with a problem` : 'Everything is already filled in', 'ok', 4000);
}
// another fire alarm panel / pump room: a separate section (own page in the report)
async function addAnother(sec) {
  const tpl = DF.tpl(sec.template) || { definition: sec.def, name: sec.title }; const d = tpl.definition;
  const n = Ed.rep.sections.filter(x => x.template === sec.template).length + 1;
  const u = await promptDlg(d.addSectionLabel || d.addLabel || 'Add another', { label: d.unitLabel || 'Name', value: sec.template === 'fire_pumps' ? `Pump Room ${n}` : sec.template === 'fire_pump_flow_test' ? `Fire Pump ${n}` : `Panel ${n}`, placeholder: d.unitHint || '', ok: 'Add' });
  if (u === null) return;
  const s2 = newSection(tpl, { unit: u.trim() }); if (sec.template === 'fire_alarm') s2.fields.panel_name = u.trim(); if (sec.template === 'fire_telephone_panel') s2.fields.panel_location = u.trim(); if (sec.template === 'fire_pump_flow_test') { s2.fields.pump_no = u.trim(); s2.fields.flow_unit = sec.fields.flow_unit || 'GPM'; s2.fields.pressure_unit = sec.fields.pressure_unit || 'bar'; }
  if (!sec.unit) { sec.unit = sec.template === 'fire_pumps' ? 'Pump Room 1' : sec.template === 'fire_pump_flow_test' ? 'Fire Pump 1' : 'Panel 1'; if (sec.template === 'fire_alarm' && !sec.fields.panel_name) sec.fields.panel_name = sec.unit; if (sec.template === 'fire_telephone_panel' && !sec.fields.panel_location) sec.fields.panel_location = sec.unit; } // name the first one too
  const arr = Ed.rep.sections; const last = arr.map(x => x.template).lastIndexOf(sec.template); arr.splice(last + 1, 0, s2);
  markDirty(); renderSections(); setTimeout(() => { const e = document.getElementById('sec-' + s2.key); if (e) e.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50);
}
// pumps: pick the type, the name is given automatically (Electric Pump 1, Electric Pump 2…) and can be changed
function pickPumpType() {
  return new Promise(res => { const m = modal({ title: 'Add pump', foot: false, onClose: () => res(null), body: `<div class="stack">${[['Electric Pump', 'bolt'], ['Jockey Pump', 'gear'], ['Diesel Pump', 'fuel']].map(([t]) => `<button class="btn lg block" data-pt="${t}" style="justify-content:flex-start">${ic('plus')} <span>${t}</span></button>`).join('')}</div>` });
    $$('[data-pt]', m.el).forEach(b => b.onclick = () => { const v = b.dataset.pt; m.el.remove(); res(v); }); });
}
const pumpNo = sec => String(Math.max(0, ...sec.rows.map(r => parseInt(r.code, 10) || 0)) + 1); // pumps numbered 1, 2, 3… in each pump room
function pumpName(sec, type, except) {
  const same = sec.rows.filter(r => r !== except && r.pump_type === type);
  if (!same.length) return type;
  same.forEach((r, i) => { if (r.name === type) r.name = `${type} 1`; });
  return `${type} ${same.length + 1}`;
}
function refreshSectionHead(sec) {
  const el = document.getElementById('sec-' + sec.key); if (!el) return;
  const d = sectionDefects(sec); const b = $('.dcount', el); b.className = `badge ${d ? 'bad' : 'good'} dcount`; b.textContent = `${d} defect${d === 1 ? '' : 's'}`;
  $('.prog', el).textContent = sectionProgress(sec); renderBarLight();
}
const renderBarLight = DF.debounce(() => renderBar(), 400);
function sectionMenu(sec) {
  const opts = [['rename', 'Rename section / unit', 'edit']];
  if (sec.def.repeatable && (sec.template === 'fire_alarm' || sec.template === 'fire_pumps' || sec.template === 'fire_telephone_panel' || sec.template === 'fire_pump_flow_test')) opts.push(['another', sec.def.addSectionLabel || sec.def.addLabel, 'plus']);
  if (sec.mode === 'checklist' && sec.def.repeatable) opts.push(['dup', `Duplicate for another ${sec.def.unitLabel || 'unit'}`, 'copy']);
  if (sec.mode === 'table') opts.push(['qr', 'Print QR labels for this list', 'qr']);
  const arr0 = Ed.rep.sections, i0 = arr0.indexOf(sec);
  if (i0 > 0) opts.push(['up', 'Move section up', 'up']); if (i0 < arr0.length - 1) opts.push(['down', 'Move section down', 'down']);
  opts.push(['remove', 'Remove section', 'trash']);
  const m = modal({ title: esc(sec.title), foot: false, body: `<div class="stack">${opts.map(o => `<button class="btn block ${o[0] === 'remove' ? 'danger' : ''}" style="justify-content:flex-start" data-a="${o[0]}">${ic(o[2])} ${o[1]}</button>`).join('')}</div>` });
  $$('[data-a]', m.el).forEach(b => b.onclick = async () => {
    m.close(); const a = b.dataset.a; const arr = Ed.rep.sections;
    if (a === 'rename') { const t = await promptDlg('Section title', { value: sec.title, label: 'Title' }); if (t) sec.title = t; if (sec.mode === 'checklist' || sec.def.repeatable) { const u = await promptDlg(sec.def.unitLabel || 'Building / Area', { value: sec.unit || '', label: 'Unit / area name (optional)' }); if (u !== null) sec.unit = u; } markDirty(); renderSections(); }
    if (a === 'another') return addAnother(sec);
    if (a === 'dup') { const u = await promptDlg('Duplicate section', { label: sec.def.unitLabel || 'Building / Area', placeholder: 'e.g. Atallah Building', ok: 'Duplicate' }); if (u === null) return; const n = JSON.parse(JSON.stringify(sec)); n.key = uid(); n.unit = u; n.answers = {}; n.comments = ''; n.corrective = ''; n.fields = { ...n.fields, area: u }; arr.splice(arr.indexOf(sec) + 1, 0, n); markDirty(); renderSections(); }
    if (a === 'qr') DF.Render.qrLabels((sec.rows || []).filter(r => r.code).map(r => ({ code: r.code, location: r.location, type: r.type || r.kind, site: (S.sites.find(s => s.id === Ed.rep.site_id) || {}).name })));
    if (a === 'up' || a === 'down') { const i = arr.indexOf(sec), j = a === 'up' ? i - 1 : i + 1; [arr[i], arr[j]] = [arr[j], arr[i]]; markDirty(); renderSections(); }
    if (a === 'remove' && await confirmDlg(`Remove the section <b>${esc(sec.title)}</b> and all its data from this report?`, { danger: true, ok: 'Remove' })) { arr.splice(arr.indexOf(sec), 1); markDirty(); renderSections(); }
  });
}

// ---- table mode
DF.grpOf = (cols, c) => { if (!c) return ''; let g = ''; for (const x of cols) { if (x.group) g = x.group; if (x.key === c.key) return g === 'PUMP DETAILS' || g === 'RESULT' ? '' : g; } return ''; }; // 3.23: check groups on the pump cards
function colInput(sec, c, v, cls = 'inp', ph = '') {
  const val = v == null ? '' : v;
  if (c.type === 'select' && !c.allowCustom) return `<select class="${cls}" data-c="${c.key}"><option value=""></option>${(c.options || []).map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}${val && !(c.options || []).includes(val) ? `<option selected>${esc(val)}</option>` : ''}</select>`;
  if (c.type === 'select') return `<input class="${cls}" data-c="${c.key}" list="dl-${sec.key}-${c.key}" value="${esc(val)}">`;
  if (c.type === 'date') return `<input class="${cls}" type="date" data-c="${c.key}" value="${esc(val)}">`;
  if (c.type === 'number') return `<input class="${cls}" type="number" inputmode="decimal" data-c="${c.key}" value="${esc(val)}">`;
  return `<input class="${cls}" data-c="${c.key}" value="${esc(val)}" ${ph ? `placeholder="${esc(ph)}"` : ''} ${c.type === 'code' ? 'style="text-transform:uppercase"' : ''}>`;
}
function datalists(sec) { return (sec.def.columns || []).filter(c => c.type === 'select' && c.allowCustom).map(c => `<datalist id="dl-${sec.key}-${c.key}">${(c.options || []).map(o => `<option value="${esc(o)}">`).join('')}</datalist>`).join(''); }
// site checklist shows only what identifies the equipment (location, capacity, cabinet no., pump details…)
const isIdent = c => c.type === 'code' || !!c.registry || ['floor', 'location', 'level', 'ref'].includes(c.key);
// status follows the checks: any ✗ → problem status, all filled and no ✗ → good status (unless chosen by hand)
function autoStatus(sec, row, cols) {
  cols = cols || DF.liveCols(sec); const rc = cols.find(c => c.result); if (!rc || row[rc.key + '_m']) return false;
  const vals = cols.filter(c => c.type === 'check' && !isNA(c, row)).map(c => row[c.key]); const good = rc.good || [(rc.options || [])[0]]; const before = row[rc.key];
  const pIss = window.DFPressureIssue ? window.DFPressureIssue(sec.def, row) : '';
  if (vals.some(v => v === 'NO') || pIss) { if (!row[rc.key] || good.includes(row[rc.key])) { row[rc.key] = (rc.options || []).find(o => !good.includes(o)) || row[rc.key]; if (pIss && !vals.some(v => v === 'NO')) row[rc.key + '_pa'] = true; } }
  else if (vals.length && vals.every(v => v)) { row[rc.key] = good[0]; delete row[rc.key + '_pa']; }
  else if (row[rc.key + '_pa']) { row[rc.key] = ''; delete row[rc.key + '_pa']; } // 3.17: pressure corrected before the checks are done
  return row[rc.key] !== before;
}
DF.autoStatus = autoStatus;
const photoCount = (sec, row) => Ed.rep.attachments.filter(a => a.row_key === row.k).length + Ed.pendingPhotos.filter(p => p.row_key === row.k).length;

function renderTable(sec, body) {
  const CL = Ed.rep.type === 'checklist'; // site checklist: equipment list only, results are filled in the monthly report
  const cols = DF.liveCols(sec); const main = cols.filter(c => !c.detail && (CL ? isIdent(c) : true)); const hasCode = cols.some(c => c.type === 'code'); const canScan = hasCode && !!((DF.tpl(sec.template) || {}).definition || sec.def).equipmentCategory; const hasFloor = cols.some(c => c.key === 'floor' || c.key === 'level'); const checks = CL ? [] : cols.filter(c => c.type === 'check');
  const resultCol = CL ? null : cols.find(c => c.result);
  body.innerHTML = `<div class="sec-tools">
      ${canScan ? `<button class="btn sm navy" data-t="scan">${ic('qr')} Scan</button>` : ''}<button class="btn sm ${canScan ? '' : 'navy'}" data-t="add">${ic('plus')} ${esc(sec.def.addLabel || 'Add equipment')}</button>
      ${canScan ? `<button class="btn sm" data-t="load" title="Add all equipment registered at this site">${ic('download')} Load site equipment</button>` : ''}
      ${sec.template !== 'fire_pumps' ? `<button class="btn sm" data-t="many">${ic('plus')} Add many</button>` : ''}
      ${CL ? '' : `<button class="btn sm ok" data-t="allok">${ic('check')} Mark all OK</button>`}
      <div class="search grow" style="min-width:140px">${ic('search')}<input class="inp" data-t="filter" placeholder="Filter ${sec.rows.length} items…" style="min-height:32px;padding-top:5px;padding-bottom:5px"></div></div>
    ${datalists(sec)}<div class="tap-hint ${CL ? 'hidden' : ''}"><span class="cb OK">✓</span> <span>Good</span> <span class="cb NO">✗</span> <span>Problem</span> <span class="cb NA">—</span> <span>Not applicable</span> <span class="muted">· Tap a box to change it</span></div><div class="rows"></div>
    <div class="card-b ${CL ? 'hidden' : ''}" style="border-top:1px solid var(--line-2)"><label class="f">Comments</label><textarea class="inp" data-sc="comments" rows="2" placeholder="Comments for this section (printed on the report)">${esc(sec.comments || '')}</textarea>
    <div class="xs muted" style="margin-top:6px">${esc(sec.def.legend || '')}</div></div>`;
  const rowsEl = $('.rows', body);
  const draw = () => {
    if (!sec.rows.length) { rowsEl.innerHTML = `<div class="empty small">${ic('equip')}<div>No equipment yet. Scan a QR code, add items manually, or load the site's registered equipment.</div></div>`; return; }
    if (isMobile()) {
      rowsEl.className = 'rows rowcards';
      rowsEl.innerHTML = sec.rows.map((r, i) => `<div class="rc ${rowDefects(sec, r) ? 'bad' : ''}" data-k="${r.k}"><div class="rc-h" data-open><div class="n">${i + 1}</div><div class="grow" style="min-width:0"><b class="ellipsis" style="display:block">${r.pump_type ? `${esc(r.name || r.pump_type)}${(r.name || '').startsWith(r.pump_type) && !r.power ? '' : ` <span class="muted small">· ${(r.name || '').startsWith(r.pump_type) ? '' : esc(r.pump_type) + ' '}${esc((DF.withUnitOf ? DF.withUnitOf(cols.find(x => x.key === 'power') || {}, r, r.power) : r.power) || '')}</span>`}` : `${esc((hasCode ? r.code : '') || r.ref || '')} ${r.type || r.kind || r.panel_type ? `<span class="${(hasCode && r.code) || r.ref ? 'muted small' : ''}">${(hasCode && r.code) || r.ref ? '· ' : ''}${esc(r.panel_type || r.type || r.kind)} ${esc(r.capacity || '')}</span>` : ''}`}</b><div class="xs muted ellipsis">${esc(r.pump_type ? [r.code && 'Pump No. ' + r.code, r.role, r.cut_in && 'Cut-in ' + r.cut_in, r.cut_out && 'Cut-out ' + r.cut_out].filter(Boolean).join(' · ') || 'Tap to enter pump details' : r.panel_type ? [r.location, r.make, r.loops && 'Loops ' + r.loops].filter(Boolean).join(' · ') || 'Tap to enter panel details' : [hasFloor ? r.floor || r.level : '', r.location].filter(Boolean).join(' – ') || 'Tap to enter location')}</div></div>
        ${photoCount(sec, r) ? `<span class="badge">${ic('cam')}${photoCount(sec, r)}</span>` : ''}${ic('edit')}</div>
        ${sec.def.pressure ? `<div class="small" style="padding:0 12px 6px">${sec.def.pressure.fields.map(({ v, u }) => { const c = cols.find(y => y.key === v) || { label: v }; return `${esc(c.short || c.label)}: <b>${r[v] !== '' && r[v] != null ? esc(r[v] + ' ' + (r[u] || 'bar')) : '—'}</b>`; }).join(' · ')}${window.DFPressureIssue && window.DFPressureIssue(sec.def, r) ? ` <span class="badge bad">${esc(window.DFPressureIssue(sec.def, r))}</span>` : ''}</div>` : ''}
        <div class="rc-checks">${checks.filter(c => !isNA(c, r)).map((c, ci, arr) => `${DF.grpOf(cols, c) && DF.grpOf(cols, c) !== DF.grpOf(cols, arr[ci - 1]) ? `<div class="rc-grp">${esc(DF.grpOf(cols, c))}</div>` : ''}<div class="ck"><button class="cb ${ckCls(r[c.key])}" data-ck="${c.key}">${ckTxt(r[c.key])}</button>${esc(c.short || c.label)}</div>`).join('')}</div>
        ${resultCol ? `<div style="padding:0 12px 12px">${colInput(sec, resultCol, r[resultCol.key])}</div>` : ''}</div>`).join('');
    } else {
      rowsEl.className = 'rows tbl-wrap';
      rowsEl.innerHTML = `<table class="et"><thead><tr><th>#</th>${main.map(c => `<th title="${esc(c.hint || c.label)}">${esc(c.short || c.label)}</th>`).join('')}<th></th></tr></thead><tbody>${sec.rows.map((r, i) => `<tr data-k="${r.k}" class="${rowDefects(sec, r) ? 'bad' : ''}"><td class="sr">${i + 1}</td>
        ${main.map(c => `<td class="${c.type === 'check' ? '' : 'l'}" style="${c.wide ? 'min-width:190px' : c.type === 'check' ? '' : 'min-width:110px'}">${isNA(c, r) ? '<span class="muted">—</span>' : c.type === 'check' ? `<button class="cb ${ckCls(r[c.key])}" data-ck="${c.key}">${ckTxt(r[c.key])}</button>` : colInput(sec, c, r[c.key], 'inp', DF.colUnit ? DF.colUnit(c, r) : '')}</td>`).join('')}
        <td style="white-space:nowrap"><button class="btn sm ghost" data-open title="Details & photos">${ic('cam')}<span class="pc">${photoCount(sec, r) || ''}</span></button><button class="btn sm ghost" data-del title="Remove">${ic('trash')}</button></td></tr>`).join('')}</tbody></table>`;
    }
    if (DF.Team) DF.Team.decorate(sec, rowsEl);
  };
  draw();
  sec._redraw = draw;
  const rowOf = el => { const k = el.closest('[data-k]').dataset.k; return sec.rows.find(r => r.k === k); };
  const touch = (row, el) => { markDirty(); const rEl = el.closest('[data-k]'); rEl.classList.toggle('bad', rowDefects(sec, row)); refreshSectionHead(sec); };
  rowsEl.addEventListener('click', async e => {
    const ck = e.target.closest('[data-ck]');
    if (ck) { const row = rowOf(ck); const v = CHECK_CYCLE[row[ck.dataset.ck] || '']; row[ck.dataset.ck] = v; ck.className = 'cb ' + ckCls(v); ck.textContent = ckTxt(v);
      if (resultCol && autoStatus(sec, row, cols)) { const se = ck.closest('[data-k]').querySelector(`[data-c="${resultCol.key}"]`); if (se) se.value = row[resultCol.key] || ''; }
      touch(row, ck); return; }
    if (e.target.closest('[data-open]')) { openRow(sec, rowOf(e.target)); return; }
    if (e.target.closest('[data-del]')) { const row = rowOf(e.target); if (await removeRow(sec, row)) { draw(); refreshSectionHead(sec); } }
  });
  const onInput = e => { const c = e.target.dataset.c; if (!c) return; const row = rowOf(e.target); row[c] = c === 'code' ? e.target.value.toUpperCase().trim() : e.target.value; if (resultCol && c === resultCol.key) row[c + '_m'] = !!row[c];
    else if (resultCol && sec.def.pressure && autoStatus(sec, row, cols)) { const se = e.target.closest('[data-k]').querySelector(`[data-c="${resultCol.key}"]`); if (se) se.value = row[resultCol.key] || ''; } // 3.17: pressure reading
    touch(row, e.target); };
  rowsEl.addEventListener('input', onInput); rowsEl.addEventListener('change', onInput);
  $('[data-sc=comments]', body).oninput = e => { sec.comments = e.target.value; markDirty(); };
  $('[data-t=filter]', body).oninput = e => { const t = e.target.value.toLowerCase(); $$('[data-k]', rowsEl).forEach(el => { const r = sec.rows.find(x => x.k === el.dataset.k); el.style.display = !t || JSON.stringify(r).toLowerCase().includes(t) ? '' : 'none'; }); };
  body.querySelector('.sec-tools').addEventListener('click', async e => {
    const t = e.target.closest('[data-t]'); if (!t || t.dataset.t === 'filter') return;
    if (t.dataset.t === 'scan') DF.Scanner.open(code => handleCode(sec, code), { title: 'Scan ' + sec.title });
    if (t.dataset.t === 'add' && sec.template === 'fire_pumps') { const pt = await pickPumpType(); if (!pt) return; const row = blankRow(sec, { code: pumpNo(sec), pump_type: pt, name: pumpName(sec, pt) }); sec.rows.push(row); markDirty(); draw(); refreshSectionHead(sec); openRow(sec, row); return; }
    if (t.dataset.t === 'add') { const code = hasCode ? await nextCode(sec) : undefined; const last = sec.rows[sec.rows.length - 1]; const row = blankRow(sec, { ...(hasCode ? { code } : {}), ...(last && last.room ? { room: last.room } : {}) }); sec.rows.push(row); markDirty(); draw(); refreshSectionHead(sec); openRow(sec, row); }
    if (t.dataset.t === 'load') loadSiteEquipment(sec);
    if (t.dataset.t === 'many') addMany(sec);
    if (t.dataset.t === 'allok') {
      // instant: every empty box becomes OK (✓) – boxes already marked ✗ or — are kept; then change only the problems
      sec.rows.forEach(r => { checks.forEach(c => { if (!r[c.key]) r[c.key] = isNA(c, r) ? 'N/A' : 'OK'; }); autoStatus(sec, r, cols); });
      markDirty(); draw(); refreshSectionHead(sec); toast(`${sec.rows.length} items marked OK – tap ✓ on any item with a problem to change it`, 'ok', 3500);
    }
  });
}
// 3.14: add many items in one go (e.g. 200 CO2 6 kg extinguishers, 20 per floor) – every row can be changed afterwards
function addMany(sec) {
  const cols = DF.liveCols(sec); const typeC = cols.find(c => c.key === 'type' || c.key === 'kind' || c.key === 'panel_type'); const capC = cols.find(c => c.key === 'capacity');
  const hasFloor = cols.find(c => c.key === 'floor' || c.key === 'level'); const nc = DF.Num.col(sec) || DF.Num.ensureCol(sec);
  const opt = c => c ? (c.type === 'select' && !c.allowCustom ? `<select class="inp" name="${c.key}"><option value=""></option>${(c.options || []).map(o => `<option>${esc(o)}</option>`).join('')}</select>` : `<input class="inp" name="${c.key}" list="am-${c.key}"><datalist id="am-${c.key}">${(c.options || []).map(o => `<option value="${esc(o)}">`).join('')}</datalist>`) : '';
  const m = modal({ title: 'Add many items · إضافة عناصر متعددة', wide: true, body: `<form id="amF" class="stack"><div class="small muted">${esc(sec.title)}</div>
    <div class="grid g3">${typeC ? `<div class="field"><label class="f">${esc(typeC.label)}</label>${opt(typeC)}</div>` : ''}${capC ? `<div class="field"><label class="f">${esc(capC.label)}</label>${opt(capC)}</div>` : ''}<div class="field"><label class="f">Quantity · العدد *</label><input class="inp" name="qty" type="number" min="1" max="2000" value="10" inputmode="numeric" required></div></div>
    <div class="grid g3"><div class="field"><label class="f">Locations</label><select class="inp" name="spread"><option value="one">All in one location</option><option value="floors">Spread over floors</option><option value="bld">Spread over buildings</option><option value="both">Buildings and floors</option></select></div>
      <div class="field am-fl"><label class="f">From floor</label><select class="inp" name="f1">${['B2', 'B1', 'G', ...Array.from({ length: 60 }, (_, i) => String(i + 1))].map(f => `<option ${f === 'G' ? 'selected' : ''}>${f}</option>`).join('')}</select></div>
      <div class="field am-fl"><label class="f">To floor</label><select class="inp" name="f2">${['B2', 'B1', 'G', ...Array.from({ length: 60 }, (_, i) => String(i + 1))].map(f => `<option ${f === '5' ? 'selected' : ''}>${f}</option>`).join('')}</select></div></div>
    <div class="field am-bl hidden"><label class="f">Buildings (one per line)</label><textarea class="inp" name="blds" rows="3" placeholder="Main Building
Villa
Attallah Building"></textarea></div>
    <div class="grid g3"><div class="field"><label class="f">Location text (optional)</label><input class="inp" name="loc" placeholder="e.g. Corridor"></div><div class="field"><label class="f">Start from · يبدأ من</label><input class="inp" name="start" type="number" min="1" max="99999" inputmode="numeric" id="amStart"></div><div class="field"><label class="f">Numbers</label><input class="inp" readonly id="amNo"></div></div>
    <div id="amWarn"></div><div id="amPv"></div></form>`, foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="amGo">${ic('plus')} <span id="amGoT">Add</span></button>` });
  const f = $('#amF', m.el); const FL = ['B2', 'B1', 'G', ...Array.from({ length: 60 }, (_, i) => String(i + 1))];
  const flName = x => x === 'G' ? 'Ground Floor' : /^B/.test(x) ? 'Basement ' + x.slice(1) : `Floor ${x}`;
  const build = () => { const d = Object.fromEntries(new FormData(f)); const qty = Math.max(0, Math.min(2000, parseInt(d.qty, 10) || 0));
    const fl = FL.slice(Math.min(FL.indexOf(d.f1), FL.indexOf(d.f2)), Math.max(FL.indexOf(d.f1), FL.indexOf(d.f2)) + 1); const bl = String(d.blds || '').split('\n').map(x => x.trim()).filter(Boolean);
    const places = d.spread === 'floors' ? fl.map(flName) : d.spread === 'bld' ? (bl.length ? bl : ['']) : d.spread === 'both' ? (bl.length ? bl : ['']).flatMap(b => fl.map(x => [b, flName(x)].filter(Boolean).join(' – '))) : [''];
    const per = Math.ceil(qty / places.length); const rows = [];
    for (let i = 0; i < qty; i++) { const pl = places[Math.min(places.length - 1, Math.floor(i / per))]; const base = { location: [pl, d.loc].filter(Boolean).join(' – ') || undefined };
      if (typeC && d[typeC.key]) base[typeC.key] = d[typeC.key]; if (capC && d.capacity) base.capacity = d.capacity; rows.push(blankRow(sec, base)); }
    // 3.24: numbers start from 001 for a new section (or after this section's last number); the user can change the start
    const P = rows.length ? DF.Num.prefix(sec, rows[0]) : DF.Num.prefix(sec, {}); const w = DF.Num.width(sec);
    if (!startSet || startP !== P) { startP = P; f.start.value = DF.Num.nextIn(Ed.rep.sections, sec, P); }
    const st = Math.max(1, parseInt(f.start.value, 10) || 1);
    rows.forEach((r, i) => { r[nc.key] = `${P}-${String(st + i).padStart(w, '0')}`; });
    const used = DF.Num.usedKeys(Ed.rep.sections); const clash = rows.filter(r => used.has(`${P}-${parseInt(r[nc.key].split('-').pop(), 10)}`));
    return { rows, per, places, P, w, clash, used }; };
  let startSet = false, startP = null, lastWarn = null;
  const draw = () => { const sp = f.spread.value; $$('.am-fl', f).forEach(x => x.classList.toggle('hidden', !['floors', 'both'].includes(sp))); $('.am-bl', f).classList.toggle('hidden', !['bld', 'both'].includes(sp));
    const { rows, per, places, P, w, clash, used } = build(); const added = rows;
    const where = clash.length ? used.get(`${P}-${parseInt(clash[0][nc.key].split('-').pop(), 10)}`) : null;
    const wh = clash.length ? `<div class="alert warn small" style="margin:0">${ic('warn')} <div><b>${clash.length} of these number(s) are already used</b> in “${esc(where && where !== sec ? where.title : sec.title)}” of this site (e.g. ${esc(clash[0][nc.key])}). Two items with the same number get mixed up in the equipment list and QR codes. · بعض هذه الأرقام مستخدمة مسبقاً
      <div style="margin-top:6px"><button type="button" class="btn sm" id="amFree">Use the next free numbers</button> <span class="muted">or keep these numbers if you are sure</span></div></div></div>` : '';
    if (wh !== lastWarn) { $('#amWarn', m.el).innerHTML = wh; lastWarn = wh; } // unchanged: keep the button (a redraw on blur would swallow the tap)
    const fb = $('#amFree', m.el); if (fb) fb.onclick = () => { let n = Math.max(1, parseInt(f.start.value, 10) || 1); const q = rows.length; const ok = k => { for (let i = 0; i < q; i++) if (used.has(`${P}-${k + i}`)) return false; return true; }; while (!ok(n)) n++; f.start.value = n; startSet = true; draw(); };
    $('#amNo', m.el).value = added.length ? `${added[0][nc.key]} → ${added[added.length - 1][nc.key]}` : '';
    $('#amGoT', m.el).textContent = `Add ${rows.length} item(s)`;
    $('#amPv', m.el).innerHTML = rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>No.</th><th>Location</th><th>${esc(typeC ? typeC.short || typeC.label : '')}</th><th>${capC ? 'Capacity' : ''}</th></tr></thead><tbody>${added.slice(0, 4).map(r => `<tr><td class="no-tr"><b>${esc(r[nc.key])}</b></td><td class="no-tr">${esc(r.location || '')}</td><td>${esc(typeC ? r[typeC.key] || '' : '')}</td><td>${esc(r.capacity || '')}</td></tr>`).join('')}${added.length > 4 ? `<tr><td colspan="4" class="muted small">… ${added.length - 4} more${places.length > 1 ? ` · about ${per} per ${['bld'].includes(f.spread.value) ? 'building' : 'floor'}` : ''} – every row can be changed after adding</td></tr>` : ''}</tbody></table></div>` : ''; };
  f.oninput = f.onchange = e => { if (e && e.target && e.target.name === 'start') startSet = true; draw(); }; draw();
  $('#amGo', m.el).onclick = () => { const { rows } = build(); if (!rows.length) return toast('Enter how many items', 'warn'); sec.rows.push(...rows); DF.Num.fill(Ed.rep.sections, Ed.rep.header, { addCol: false }); m.close(); markDirty(); sec._redraw(); refreshSectionHead(sec); toast(`${rows.length} item(s) added – change any row if needed`, 'ok', 4000); };
}
async function nextCode(sec) { // 3.24: the next number of THIS section (a new section starts at 001), skipping numbers used elsewhere in the checklist
  const last = (sec.rows || [])[sec.rows.length - 1] || {}; const P = DF.Num.prefix(sec, { kind: last.kind, type: last.type });
  return `${P}-${String(DF.Num.nextIn(Ed.rep.sections, sec, P)).padStart(DF.Num.width(sec), '0')}`;
}
async function loadSiteEquipment(sec) {
  const cat = sec.def.equipmentCategory; if (!cat) return toast('This section has no equipment category', 'warn');
  const eq = await api('GET', `/api/equipment?site_id=${Ed.rep.site_id}&category=${cat}`);
  const have = new Set(sec.rows.map(r => (r.code || '').toUpperCase()));
  const add = eq.filter(e => !have.has(e.code.toUpperCase()));
  if (!add.length) return toast(eq.length ? 'All registered equipment is already in this list' : 'No equipment of this type is registered for this site yet', 'warn');
  add.forEach(x => sec.rows.push(carryRow(sec, { code: x.code, location: x.location, type: x.type, kind: x.type, capacity: x.capacity, ...x.attrs })));
  markDirty(); sec._redraw(); refreshSectionHead(sec); toast(`${add.length} item(s) added from the equipment register`);
}
async function handleCode(sec, code) {
  code = code.trim().toUpperCase(); if (!code) return;
  const existing = sec.rows.find(r => (r.code || '').toUpperCase() === code);
  if (existing) { flashRow(existing); openRow(sec, existing); return; }
  let found = null; try { const r = await api('GET', '/api/equipment/lookup/' + encodeURIComponent(code)); if (r.found) found = r.equipment; } catch {}
  if (found) {
    if (found.category !== sec.def.equipmentCategory && !(await confirmDlg(`<b>${esc(code)}</b> is registered as <b>${esc(found.category)}</b>${found.site_name ? ` at ${esc(found.site_name)}` : ''}. Add it to this ${esc(sec.title)} list anyway?`, { ok: 'Add' }))) return;
    if (found.site_id && found.site_id !== Ed.rep.site_id) toast(`Note: ${code} is registered at ${found.site_name}. Saving will move it to this site.`, 'warn', 6000);
    const row = carryRow(sec, { code: found.code, location: found.location, type: found.type, kind: found.type, capacity: found.capacity, ...found.attrs });
    sec.rows.push(row); markDirty(); sec._redraw(); refreshSectionHead(sec); toast(`${code} found – details filled in`); openRow(sec, row);
  } else {
    if (!(await confirmDlg(`Equipment <b>${esc(code)}</b> is not registered yet.<br>Register it as a new ${esc(sec.title.replace(/inspection report/i, '').trim())} item?`, { ok: 'Register new equipment' }))) return;
    const row = blankRow(sec, { code }); sec.rows.push(row); markDirty(); sec._redraw(); refreshSectionHead(sec); openRow(sec, row);
  }
}
async function scanIntoReport(code) {
  code = code.trim().toUpperCase();
  for (const s of Ed.rep.sections) { const row = (s.rows || []).find(r => (r.code || '').toUpperCase() === code); if (row) { flashRow(row); return openRow(s, row); } }
  let found = null; try { const r = await api('GET', '/api/equipment/lookup/' + encodeURIComponent(code)); if (r.found) found = r.equipment; } catch {}
  const tables = Ed.rep.sections.filter(s => s.mode === 'table');
  let sec = found && tables.find(s => s.def.equipmentCategory === found.category);
  if (!sec && found) { const tpl = S.templates.find(t => t.mode === 'table' && t.definition.equipmentCategory === found.category); if (tpl) { sec = newSection(tpl); Ed.rep.sections.push(sec); renderSections(); } }
  if (!sec) {
    const opts = S.templates.filter(t => t.mode === 'table' && t.scope === 'ppm');
    const m = modal({ title: `Register ${esc(code)}`, foot: false, body: `<p class="small">This code is not registered. Which equipment type is it?</p><div class="tpl-pick">${opts.map(t => `<button data-k="${t.key}"><b>${esc(t.name)}</b></button>`).join('')}</div>` });
    $$('[data-k]', m.el).forEach(b => b.onclick = () => { m.close(); let s = tables.find(x => x.template === b.dataset.k); if (!s) { s = newSection(DF.tpl(b.dataset.k)); Ed.rep.sections.push(s); renderSections(); } const row = blankRow(s, { code }); s.rows.push(row); markDirty(); s._redraw(); refreshSectionHead(s); openRow(s, row); });
    return;
  }
  handleCode(sec, code);
}
function flashRow(row) { const el = document.querySelector(`[data-k="${row.k}"]`); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1700); } }

// item inspection dialog (one equipment item – used heavily on phones)
// a column that does not apply to this row (e.g. electrical supply for a jockey pump)
const isNA = (c, row) => !!(c.naFor && (c.naFor.values || []).includes(row[c.naFor.key]));
DF.isNA = isNA;
async function openRow(sec, row) {
  if (DF.Team && Ed.rep.team) { const by = DF.Team.busyBy(Ed.rep, sec, row);
    if (by && !(await confirmDlg(`<b>${esc(by)}</b> is checking this item now · <span class="no-tr" dir="rtl">${esc(by)} يفحص هذا العنصر الآن</span>`, { ok: 'Open anyway · عرض', title: 'Busy · مشغول' }))) return;
    DF.Team.claim(Ed.rep, sec, row); }
  return openRowNow(sec, row);
}
function openRowNow(sec, row) {
  const cols = DF.liveCols(sec); const hasCode = cols.some(c => c.type === 'code'); const canScan = hasCode && !!((DF.tpl(sec.template) || {}).definition || sec.def).equipmentCategory;
  const segFor = (c, v) => `<div class="seg big" data-seg="${c.key}">${['OK', 'NO', 'N/A'].map(o => `<button type="button" class="${v === o ? 'on ' + (o === 'OK' ? 'good' : o === 'NO' ? 'bad' : 'na') : ''}" data-v="${o}"><b class="sym">${o === 'OK' ? '✓' : o === 'NO' ? '✗' : '—'}</b> <span>${o}</span></button>`).join('')}</div>`;
  const idx = sec.rows.indexOf(row);
  const m = modal({ title: `${esc((hasCode ? row.code : '') || row.ref || row.name || row.location || 'Equipment')} <span class="muted small">· item ${idx + 1} of ${sec.rows.length}</span>`, wide: true,
    body: `${datalists(sec)}<div class="grid g2">${cols.filter(c => c.type !== 'check' && (Ed.rep.type !== 'checklist' || isIdent(c))).map(c => `<div class="field" data-col="${c.key}" ${c.wide ? 'style="grid-column:1/-1"' : ''}><label class="f">${esc(c.label)}${c.type === 'code' && canScan ? ' <a href="#" data-scan class="small">(scan)</a>' : ''}</label>${c.type === 'textarea' ? `<textarea class="inp" data-c="${c.key}">${esc(row[c.key] || '')}</textarea>` : colInput(sec, c, row[c.key])}${c.hint ? `<div class="hint">${esc(c.hint)}</div>` : ''}</div>`).join('')}</div>
      <div class="${Ed.rep.type === 'checklist' ? 'hidden' : ''}"><h3 style="margin:18px 0 8px">Inspection checks</h3><div class="stack">${cols.filter(c => c.type === 'check').map((c, ci, arr) => `${DF.grpOf(cols, c) && DF.grpOf(cols, c) !== DF.grpOf(cols, arr[ci - 1]) ? `<div class="rc-grp" style="margin-top:6px">${esc(DF.grpOf(cols, c))}</div>` : ''}<div class="row" data-col="${c.key}" style="justify-content:space-between;border-bottom:1px solid var(--line-2);padding-bottom:8px"><div><b class="small">${esc(c.label)}</b>${c.hint ? `<div class="xs muted">${esc(c.hint)}</div>` : ''}</div>${segFor(c, row[c.key])}</div>`).join('')}</div>
      <div class="row" style="margin-top:10px"><button type="button" class="btn sm" data-allok>${ic('check')} All checks OK</button></div></div>
      <div class="${Ed.rep.type === 'checklist' ? 'hidden' : ''}"><h3 style="margin:18px 0 8px">Photos</h3><div data-photos></div></div>`,
    foot: `<button class="btn danger" data-del>${ic('trash')}</button>${canScan ? `<button class="btn" data-qr title="Print QR label">${ic('qr')}</button>` : ''}<span class="grow"></span>${idx > 0 ? '<button class="btn" data-prev>Previous</button>' : ''}<button class="btn" data-close>Done</button>${idx < sec.rows.length - 1 ? `<button class="btn primary" data-next>Save & Next</button>` : `<button class="btn primary" data-newitem>${ic('plus')} Next item</button>`}`,
    onClose: () => { sec._redraw(); refreshSectionHead(sec); flashRow(row); } });
  const applyNA = () => cols.forEach(c => { const el = $(`[data-col="${c.key}"]`, m.body); if (el) el.classList.toggle('hidden', isNA(c, row)); });
  const upd = () => { markDirty(); applyNA(); if (sec.def.pressure && autoStatus(sec, row, cols) && typeof showStatus === 'function') showStatus(); }; applyNA();
  const rcol = cols.find(c => c.result);
  const showStatus = () => { if (!rcol) return; const el = $(`[data-c="${rcol.key}"]`, m.body); if (el) el.value = row[rcol.key] || ''; };
  $$('[data-c]', m.body).forEach(el => { const h = () => { const c = el.dataset.c; const old = row[c]; row[c] = c === 'code' ? el.value.toUpperCase().trim() : el.value; if (rcol && c === rcol.key) row[c + '_m'] = !!row[c];
      if (c === 'pump_type' && sec.template === 'fire_pumps' && (!row.name || /^(Electric|Jockey|Diesel) Pump( \d+)?$/.test(row.name)) && row.pump_type) { row.name = pumpName(sec, row.pump_type, row); const ne = $('[data-c=name]', m.body); if (ne) ne.value = row.name; }
      upd(); }; el.addEventListener('input', h); el.addEventListener('change', h); });
  $$('[data-seg]', m.body).forEach(seg => seg.onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; const k = seg.dataset.seg; row[k] = row[k] === b.dataset.v ? '' : b.dataset.v;
    $$('button', seg).forEach(x => x.className = row[k] === x.dataset.v ? 'on ' + (x.dataset.v === 'OK' ? 'good' : x.dataset.v === 'NO' ? 'bad' : 'na') : ''); if (autoStatus(sec, row, cols)) showStatus(); upd(); });
  $('[data-allok]', m.body).onclick = () => { cols.filter(c => c.type === 'check').forEach(c => { row[c.key] = isNA(c, row) ? 'N/A' : 'OK'; }); autoStatus(sec, row, cols); showStatus();
    $$('[data-seg]', m.body).forEach(seg => { const k = seg.dataset.seg; $$('button', seg).forEach(x => x.className = row[k] === x.dataset.v ? 'on ' + (x.dataset.v === 'OK' ? 'good' : x.dataset.v === 'NO' ? 'bad' : 'na') : ''); }); upd(); };
  const sc = $('[data-scan]', m.body); if (sc) sc.onclick = e => { e.preventDefault(); DF.Scanner.open(code => { row.code = code.toUpperCase(); $('[data-c=code]', m.body).value = row.code; upd(); }); };
  photoArea($('[data-photos]', m.body), { section_key: sec.key, row_key: row.k, equipment_code: () => row.code });
  $('[data-del]', m.el).onclick = async () => { if (await removeRow(sec, row)) m.close(); };
  if ($('[data-qr]', m.el)) $('[data-qr]', m.el).onclick = () => row.code ? DF.Render.qrLabels([{ code: row.code, location: row.location, type: row.type || row.kind, site: (S.sites.find(s => s.id === Ed.rep.site_id) || {}).name }]) : toast('Enter an equipment ID first', 'warn');
  const nx = $('[data-next]', m.el); if (nx) nx.onclick = () => { m.close(); openRow(sec, sec.rows[idx + 1]); };
  const pv = $('[data-prev]', m.el); if (pv) pv.onclick = () => { m.close(); openRow(sec, sec.rows[idx - 1]); };
  const ni = $('[data-newitem]', m.el); if (ni && sec.template === 'fire_pumps') ni.onclick = async () => { m.close(); const pt = await pickPumpType(); if (!pt) return; const r2 = blankRow(sec, { code: pumpNo(sec), pump_type: pt, name: pumpName(sec, pt) }); sec.rows.push(r2); markDirty(); sec._redraw(); openRow(sec, r2); };
  else if (ni) ni.onclick = async () => { m.close(); const r2 = blankRow(sec, { code: hasCode ? await nextCode(sec) : undefined, room: row.room || undefined, location: '', type: row.type, capacity: row.capacity }); sec.rows.push(r2); markDirty(); sec._redraw(); openRow(sec, r2); };
}

// removing equipment: in a report made from the site checklist it is also removed from the checklist (with a short reason)
async function removeRow(sec, row) {
  const r = Ed.rep; const fromCl = r.type === 'ppm' && r.header && r.header.from_checklist; const nc = DF.Num && DF.Num.col(sec); const label = esc((nc && row[nc.key]) || row.code || row.ref || 'this item');
  if (fromCl) { const why = await promptDlg(`Remove ${label}`, { label: 'Why is it removed? (optional – kept in the site checklist history, e.g. “area demolished”, “moved to another site”)', ok: 'Remove from report and checklist' }); if (why === null) return false;
    r.header.cl_removed = { ...(r.header.cl_removed || {}), [row.k]: { why: why.trim(), no: row.code || row.ref || '' } }; }
  else if (!(await confirmDlg(`Remove <b>${label}</b> from this ${r.type === 'checklist' ? 'checklist' : 'inspection'}?`, { ok: 'Remove', danger: true }))) return false;
  sec.rows.splice(sec.rows.indexOf(row), 1); markDirty(); return true;
}
// ---- checklist mode
function renderChecklist(sec, body) {
  const d = sec.def; const opts = d.options || ['Yes', 'No', 'N/A']; const good = d.goodOptions || ['Yes', 'N/A'];
  const groups = []; (d.items || []).forEach(it => { let g = groups.find(x => x.name === (it.group || '')); if (!g) groups.push(g = { name: it.group || '', items: [] }); g.items.push(it); });
  const itemOf = id => (d.items || []).find(x => x.id === id) || {};
  const cls = (o, on, it) => on ? 'on ' + (DFItem.goodList(d, it).includes(o) ? (/n\/?a|not app/i.test(o) ? 'na' : 'good') : 'bad') : '';
  // one item's answer area: its own choices (or number readings), and a "next action" choice when there is a fault
  const answerHtml = (it, a) => it.readings
    ? `<div class="opts rds">${it.readings.map(r => `<label class="rd"><span>${esc(r.label)}</span><input class="inp" inputmode="decimal" data-rd="${r.key}" value="${esc(a[r.key] || '')}"></label>`).join('')}</div>`
    : `<div class="opts"><div class="seg big">${DFItem.opts(d, it).map(o => `<button type="button" class="${cls(o, a.value === o, it)}" data-v="${esc(o)}"><b class="sym">${/n\/?a|not app/i.test(o) ? '—' : DFItem.goodList(d, it).includes(o) ? '✓' : '✗'}</b> <span>${esc(o)}</span></button>`).join('')}</div>
       ${it.actions ? `<select class="inp act" data-act ${DFItem.bad(d, it, a) ? '' : 'hidden'}><option value="">Next action…</option>${it.actions.map(x => `<option ${a.action === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>` : ''}</div>`;
  if (Ed.rep.type === 'checklist') { // site checklist: only the panel / system details – the Yes/No items are answered in the monthly report
    body.innerHTML = `${(d.fields || []).length ? `<div class="card-b grid g3">${d.fields.map(f => `<div class="field"><label class="f">${esc(f.label)}</label>${f.type === 'select' ? `<select class="inp" data-f="${f.key}"><option></option>${f.options.map(o => `<option ${sec.fields[f.key] === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` : `<input class="inp" data-f="${f.key}" value="${esc(sec.fields[f.key] || '')}">`}</div>`).join('')}</div>` : ''}
      <div class="card-b small muted" style="border-top:1px solid var(--line-2)">${ic('tpl')} <span>${(d.items || []).length} NFPA check items – answered in the monthly report, not here.</span></div>`;
    body.oninput = body.onchange = e => { if (e.target.dataset.f) { sec.fields[e.target.dataset.f] = e.target.value; markDirty(); } };
    body.onclick = null; return;
  }
  let n = 0;
  body.innerHTML = `${(d.fields || []).length ? `<div class="card-b grid g3" style="border-bottom:1px solid var(--line-2)">${d.fields.map(f => `<div class="field"><label class="f">${esc(f.label)}</label>${f.type === 'select' ? `<select class="inp" data-f="${f.key}"><option></option>${f.options.map(o => `<option ${sec.fields[f.key] === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` : `<input class="inp" ${f.type === 'date' ? 'type="date"' : ''} data-f="${f.key}" value="${esc(sec.fields[f.key] || '')}">`}</div>`).join('')}</div>` : ''}
    <div class="sec-tools"><button class="btn sm" data-all="${esc(opts[0])}">${ic('check')} Mark all “${esc(opts[0])}”</button><button class="btn sm ghost" data-clear>Clear answers</button></div>
    ${groups.map(g => `${g.name ? `<div class="grp-h">${esc(g.name)}</div>` : ''}${g.items.map(it => { n++; const a = sec.answers[it.id] || {}; return `<div class="ci ${DFItem.bad(d, it, a) ? 'bad' : ''}" data-i="${it.id}"><div class="num">${n}</div><div class="txt">${esc(it.text)}</div>
      ${answerHtml(it, a)}
      <div class="rem"><input class="inp" data-rem placeholder="${it.reading ? 'Reading / remarks' : 'Remarks'}" value="${esc(a.remarks || '')}"></div></div>`; }).join('')}`).join('')}
    ${d.flowTest ? `<div class="fl-box" data-flow>${flowHtml(sec)}</div>` : ''}
    <div class="card-b stack" style="border-top:1px solid var(--line-2)"><div><label class="f">${esc(d.commentsLabel || 'Comments')}</label><textarea class="inp" data-sc="comments" rows="2">${esc(sec.comments || '')}</textarea></div>
    ${d.correctiveActions ? `<div><label class="f">Corrective actions / recommendations</label><textarea class="inp" data-sc="corrective" rows="2">${esc(sec.corrective || '')}</textarea></div>` : ''}
    <div class="row"><button class="btn sm" data-ph>${ic('cam')} Photos for this section</button><span class="small muted" data-phc></span></div></div>`;
  body.onclick = async e => {
    const b = e.target.closest('[data-v]'); if (b) { const ci = b.closest('[data-i]'); const id = ci.dataset.i; const it = itemOf(id); const a = sec.answers[id] = sec.answers[id] || {}; a.value = a.value === b.dataset.v ? '' : b.dataset.v;
      if (!DFItem.bad(d, it, a)) delete a.action;
      // an item that follows this one (e.g. item 22 "Trouble" when item 5 has a fault remaining)
      const follow = (d.items || []).filter(x => x.autoFrom && x.autoFrom.item === id); let redraw = false;
      follow.forEach(f => { if (a.value === f.autoFrom.when) { const fa = sec.answers[f.id] = sec.answers[f.id] || {}; fa.value = f.autoFrom.set; if (a.action && !fa.action) fa.action = a.action; redraw = true; } });
      if (redraw) { markDirty(); renderChecklist(sec, body); refreshSectionHead(sec); return; }
      $$('[data-v]', ci).forEach(x => x.className = cls(x.dataset.v, a.value === x.dataset.v, it)); ci.classList.toggle('bad', DFItem.bad(d, it, a));
      const sel = $('[data-act]', ci); if (sel) { sel.hidden = !DFItem.bad(d, it, a); if (sel.hidden) sel.value = ''; }
      markDirty(); refreshSectionHead(sec); return; }
    if (e.target.closest('[data-all]')) { const v = e.target.closest('[data-all]').dataset.all; (d.items || []).forEach(it => { if (it.readings) return; const a = sec.answers[it.id] = sec.answers[it.id] || {}; if (!a.value) a.value = DFItem.opts(d, it).includes(v) ? v : DFItem.goodList(d, it)[0]; }); markDirty(); renderChecklist(sec, body); refreshSectionHead(sec); return; }
    if (e.target.closest('[data-clear]') && await confirmDlg('Clear all answers in this section?', { ok: 'Clear', danger: true })) { sec.answers = {}; markDirty(); renderChecklist(sec, body); refreshSectionHead(sec); return; }
    if (e.target.closest('[data-ph]')) { const m = modal({ title: 'Photos – ' + esc(sec.title), wide: true, body: '<div data-photos></div>', foot: '<button class="btn primary" data-close>Done</button>', onClose: () => renderChecklist(sec, body) }); photoArea($('[data-photos]', m.body), { section_key: sec.key, row_key: 'sec-' + sec.key }); }
  };
  body.oninput = e => {
    if (e.target.dataset.rem !== undefined) { const id = e.target.closest('[data-i]').dataset.i; (sec.answers[id] = sec.answers[id] || {}).remarks = e.target.value; markDirty(); }
    if (e.target.dataset.rd) { const id = e.target.closest('[data-i]').dataset.i; const it = itemOf(id); const a = sec.answers[id] = sec.answers[id] || {}; a[e.target.dataset.rd] = e.target.value.trim(); a.value = DFItem.readingText(it, a); markDirty(); refreshSectionHead(sec); }
    if (e.target.dataset.f) { sec.fields[e.target.dataset.f] = e.target.value; markDirty(); if (d.flowTest) flowRefresh(sec, body); }
    if (e.target.dataset.fl) { const [pt, k] = e.target.dataset.fl.split('.'); sec.flow = sec.flow || {}; const o = sec.flow[pt] = sec.flow[pt] || {}; o[k] = e.target.value.trim(); markDirty(); flowRefresh(sec, body); refreshSectionHead(sec); }
    if (e.target.dataset.sc) { sec[e.target.dataset.sc] = e.target.value; markDirty(); }
  };
  body.onchange = e => { if (e.target.dataset.f) { sec.fields[e.target.dataset.f] = e.target.value; markDirty(); if (d.flowTest) { flowRefresh(sec, body); refreshSectionHead(sec); } }
    if (e.target.dataset.act !== undefined) { const id = e.target.closest('[data-i]').dataset.i; const a = sec.answers[id] = sec.answers[id] || {}; a.action = e.target.value;
      (d.items || []).filter(x => x.autoFrom && x.autoFrom.item === id).forEach(f => { const fa = sec.answers[f.id]; if (fa && fa.value === f.autoFrom.set) { fa.action = a.action; const fs = $(`[data-i="${f.id}"] [data-act]`, body); if (fs) fs.value = a.action; } });
      markDirty(); } };
  const c = Ed.rep.attachments.filter(a => a.row_key === 'sec-' + sec.key).length; $('[data-phc]', body).textContent = c ? `${c} photo(s)` : '';
}

// 3.18: fire pump flow meter test – readings at 3 points; net pressure and pass / fail are worked out by the app
function flowHtml(sec) {
  const c = DFFlow.calc(sec); const R = sec.flow || {};
  const unit = k => k === 'f' ? c.fu : k === 's' || k === 'd' ? c.pu : k === 'a' ? 'A' : 'rpm';
  return `<div class="card-b"><div class="grp-h" style="margin:0 0 8px">Test readings · قراءات الاختبار</div><div class="fl-grid">${c.pts.map(p => `<div class="fl-pt ${p.pass === false ? 'bad' : ''}" data-pt="${p.id}">
    <div class="fl-h"><b>${esc(p.name)}</b><span class="badge ${p.pass === true ? 'good' : p.pass === false ? 'bad' : ''}" data-res>${p.pass === true ? 'Pass' : p.pass === false ? 'Fail' : '—'}</span></div>
    <div class="fl-in">${DFFlow.READ.filter(r => !(p.id === 'p0' && r.k === 'f')).map(r => `<label><span>${esc(r.label)} <i class="muted">${esc(unit(r.k))}</i></span><input class="inp" type="text" inputmode="decimal" data-fl="${p.id}.${r.k}" value="${esc((R[p.id] || {})[r.k] || '')}"></label>`).join('')}</div>
    <div class="fl-net small">Net pressure: <b data-net>${p.net == null ? '—' : p.net + ' ' + esc(c.pu)}</b> <span class="muted" data-lim>${esc(p.limTxt ? 'limit ' + p.limTxt : 'enter rated pressure')}</span></div></div>`).join('')}</div>
    <div class="fl-all" data-all-res>${flowOverall(c)}</div></div>`;
}
const flowOverall = c => !c.overall ? '<span class="muted small">Enter suction and discharge pressure for each point – net pressure and the result are worked out automatically.</span>' : `<span class="badge ${c.overall === 'Satisfactory' ? 'good' : c.overall === 'Unsatisfactory' ? 'bad' : ''}">${c.overall}</span> <span class="small">${c.issues.length ? esc(c.issues.join(' · ')) : c.overall === 'Satisfactory' ? 'Pump meets NFPA 20 limits at all 3 points' : ''}</span>`;
function flowRefresh(sec, body) {
  const box = $('[data-flow]', body); if (!box) return; const c = DFFlow.calc(sec);
  c.pts.forEach(p => { const el = $(`[data-pt="${p.id}"]`, box); if (!el) return; el.classList.toggle('bad', p.pass === false);
    const r = $('[data-res]', el); r.className = 'badge ' + (p.pass === true ? 'good' : p.pass === false ? 'bad' : ''); r.textContent = p.pass === true ? 'Pass' : p.pass === false ? 'Fail' : '—';
    $('[data-net]', el).textContent = p.net == null ? '—' : p.net + ' ' + c.pu; $('[data-lim]', el).textContent = p.limTxt ? 'limit ' + p.limTxt : 'enter rated pressure';
    $$('[data-fl]', el).forEach(i => { const k = i.dataset.fl.split('.')[1]; const u = i.closest('label').querySelector('i'); if (u) u.textContent = k === 'f' ? c.fu : k === 's' || k === 'd' ? c.pu : u.textContent; }); });
  $('[data-all-res]', box).innerHTML = flowOverall(c);
}
DF.flowHtml = flowHtml; DF.flowRefresh = flowRefresh;

// ---- form mode (emergency / installation / repair)
function renderForm(sec, body) {
  const d = sec.def;
  const field = f => { const v = sec.values[f.key];
    if (f.type === 'textarea') return `<textarea class="inp" data-v="${f.key}" rows="3">${esc(v || '')}</textarea>`;
    if (f.type === 'select') return `<select class="inp" data-v="${f.key}"><option></option>${f.options.map(o => `<option ${v === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    if (f.type === 'multiselect') return `<div class="chips" data-ms="${f.key}">${f.options.map(o => `<button type="button" class="chip ${(v || []).includes(o) ? 'on' : ''}" data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
    return `<input class="inp" data-v="${f.key}" type="${f.type === 'datetime' ? 'datetime-local' : f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text'}" value="${esc(v || '')}">`; };
  body.innerHTML = (d.groups || []).map(g => `<div class="grp-h">${esc(g.title)}</div><div class="card-b grid g2">${g.fields.map(f => `<div class="field" ${['textarea', 'multiselect'].includes(f.type) ? 'style="grid-column:1/-1"' : ''}><label class="f">${esc(f.label)}</label>${field(f)}</div>`).join('')}</div>`).join('')
    + (d.lineTables || []).map(t => { const rows = sec.lines[t.key] = sec.lines[t.key] || []; return `<div class="grp-h">${esc(t.title)}</div><div class="card-b"><div class="tbl-wrap"><table class="et" data-lt="${t.key}"><thead><tr><th>#</th>${t.columns.map(c => `<th>${esc(c.label)}</th>`).join('')}<th></th></tr></thead><tbody>${rows.map((r, i) => `<tr data-r="${i}"><td class="sr">${i + 1}</td>${t.columns.map(c => `<td class="l" style="min-width:${c.wide ? 220 : 90}px"><input class="inp" data-lc="${c.key}" ${c.type === 'number' ? 'type="number"' : ''} value="${esc(r[c.key] || '')}"></td>`).join('')}<td><button class="btn sm ghost" data-ldel>${ic('trash')}</button></td></tr>`).join('')}</tbody></table></div><button class="btn sm" data-ladd="${t.key}" style="margin-top:8px">${ic('plus')} Add line</button></div>`; }).join('')
    + (d.checklist ? `<div class="grp-h">${esc(d.checklist.title)}</div>${d.checklist.items.map((it, i) => { const a = sec.answers[it.id] || {}; return `<div class="ci" data-ci="${it.id}"><div class="num">${i + 1}</div><div class="txt">${esc(it.text)}</div><div class="opts"><div class="seg">${d.checklist.options.map(o => `<button type="button" class="${a.value === o ? 'on ' + (o === 'Fail' ? 'bad' : o === 'N/A' ? 'na' : 'good') : ''}" data-cv="${esc(o)}">${esc(o)}</button>`).join('')}</div></div><div class="rem"><input class="inp" data-crem placeholder="Remarks" value="${esc(a.remarks || '')}"></div></div>`; }).join('')}` : '')
    + `<div class="card-b"><label class="f">Additional comments</label><textarea class="inp" data-sc="comments" rows="2">${esc(sec.comments || '')}</textarea></div>`;
  body.oninput = body.onchange = e => {
    const t = e.target;
    if (t.dataset.v) { sec.values[t.dataset.v] = t.value; markDirty(); }
    if (t.dataset.lc) { const tb = t.closest('[data-lt]').dataset.lt; sec.lines[tb][+t.closest('[data-r]').dataset.r][t.dataset.lc] = t.value; markDirty(); }
    if (t.dataset.crem !== undefined) { const id = t.closest('[data-ci]').dataset.ci; (sec.answers[id] = sec.answers[id] || {}).remarks = t.value; markDirty(); }
    if (t.dataset.sc) { sec[t.dataset.sc] = t.value; markDirty(); }
  };
  body.onclick = e => {
    const chip = e.target.closest('[data-ms] .chip'); if (chip) { const k = chip.parentElement.dataset.ms; const arr = sec.values[k] = sec.values[k] || []; const v = chip.dataset.o; const i = arr.indexOf(v); i >= 0 ? arr.splice(i, 1) : arr.push(v); chip.classList.toggle('on'); markDirty(); return; }
    const la = e.target.closest('[data-ladd]'); if (la) { sec.lines[la.dataset.ladd].push({}); markDirty(); renderForm(sec, body); return; }
    const ld = e.target.closest('[data-ldel]'); if (ld) { const tb = ld.closest('[data-lt]').dataset.lt; sec.lines[tb].splice(+ld.closest('[data-r]').dataset.r, 1); markDirty(); renderForm(sec, body); return; }
    const cv = e.target.closest('[data-cv]'); if (cv) { const id = cv.closest('[data-ci]').dataset.ci; const a = sec.answers[id] = sec.answers[id] || {}; a.value = a.value === cv.dataset.cv ? '' : cv.dataset.cv; markDirty(); renderForm(sec, body); }
  };
}

// ------------------------------------------------------------------ photos
async function compress(file) {
  if (!/^image\/(jpeg|png|webp)/.test(file.type) || file.size < 350 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file); const max = 1600; const sc = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82)); return new File([blob], (file.name || 'photo').replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch { return file; }
}
function photoArea(el, ctx) {
  const draw = () => {
    const list = Ed.rep.attachments.filter(a => a.row_key === ctx.row_key);
    const pend = Ed.pendingPhotos.filter(p => p.row_key === ctx.row_key);
    el.innerHTML = `<div class="photos">${list.map(a => `<div class="ph" data-id="${a.id}">${/^image/.test(a.mime) ? `<img src="${DF.attUrl(a)}" loading="lazy" alt="">` : `<div style="height:110px;display:grid;place-items:center">${ic('pdf')}</div>`}<button class="x" data-x title="Delete">✕</button><div class="cap ellipsis" data-cap title="Tap to edit description">${esc(a.description || 'Add description…')}</div></div>`).join('')}
      ${pend.map(p => `<div class="ph"><img src="${p.url}" alt=""><span class="badge pending pend">waiting to sync</span><div class="cap">${esc(p.description || '')}</div></div>`).join('')}</div>
      <div class="row" style="margin-top:10px"><label class="btn navy sm">${ic('cam')} Take photo<input type="file" accept="image/*" capture="environment" hidden data-in></label><label class="btn sm">${ic('upload')} Upload<input type="file" accept="image/*,application/pdf" multiple hidden data-in></label></div>`;
  };
  draw();
  el.onchange = async e => {
    if (!('in' in e.target.dataset)) return; const files = [...e.target.files]; if (!files.length) return;
    const desc = await promptDlg('Photo description', { label: 'Description (optional)', placeholder: 'e.g. Pressure gauge in red zone' }) || '';
    await uploadPhotos(files, { ...ctx, equipment_code: typeof ctx.equipment_code === 'function' ? ctx.equipment_code() : ctx.equipment_code, description: desc }); draw();
  };
  el.onclick = async e => {
    const ph = e.target.closest('[data-id]'); if (!ph) return; const a = Ed.rep.attachments.find(x => x.id === +ph.dataset.id);
    if (e.target.closest('[data-x]')) { if (await confirmDlg('Delete this photo?', { danger: true, ok: 'Delete' })) { await api('DELETE', '/api/attachments/' + a.id); Ed.rep.attachments.splice(Ed.rep.attachments.indexOf(a), 1); draw(); } return; }
    if (e.target.closest('[data-cap]')) { const t = await promptDlg('Photo description', { value: a.description || '', label: 'Description' }); if (t !== null) { await api('PUT', '/api/attachments/' + a.id, { description: t }); a.description = t; draw(); } return; }
    if (e.target.tagName === 'IMG') { const m = modal({ title: esc(a.description || 'Photo'), xl: true, foot: false, body: `<img src="${DF.attUrl(a)}" style="width:100%;border-radius:8px">` }); }
  };
}
async function uploadPhotos(files, ctx) {
  const r = Ed.rep;
  if (!r.id && !r.localId) await save({ silent: true });
  const list = await Promise.all(files.map(compress));
  if (r.id) {
    const fd = new FormData(); list.forEach(f => fd.append('files', f)); ['section_key', 'row_key', 'equipment_code', 'description'].forEach(k => ctx[k] && fd.append(k, ctx[k]));
    try { const out = await api('POST', `/api/reports/${r.id}/attachments`, fd); r.attachments.push(...out); toast(`${out.length} photo(s) uploaded`); return; }
    catch (e) { if (e.status !== 0) return toast(e.message, 'err'); }
  }
  for (const f of list) { const qid = await DF.Outbox.add({ kind: 'photo', reportId: r.id || null, localId: r.id ? null : r.localId, blob: f, name: f.name, section_key: ctx.section_key, row_key: ctx.row_key, equipment_code: ctx.equipment_code, description: ctx.description }); Ed.pendingPhotos.push({ _q: qid, row_key: ctx.row_key, url: URL.createObjectURL(f), description: ctx.description }); }
  toast('Offline – photos stored on this device and will upload automatically', 'warn', 4500);
}
function renderPhotos() {
  $('#photoCard').innerHTML = `<div class="card-h"><span class="ttl">General Site Photos</span><span class="small muted">Shown in the photo appendix of the report</span></div><div class="card-b" id="genPhotos"></div>`;
  photoArea($('#genPhotos'), { section_key: 'general', row_key: 'general' });
}

// ------------------------------------------------------------------ signatures
function renderSigs() {
  const sig = Ed.rep.header.signatures = Ed.rep.header.signatures || {}; const c = S.company;
  const dfs = (Ed.rep.header.service || {}).df || {};
  const box = (k, label) => { const s = sig[k] || {}; if (k === 'staff' && !s.img && dfs.img) return `<div class="sig-box"><div class="row"><b class="small grow">${esc(label)}</b><button class="btn sm" data-sig="staff">${ic('sign')} Sign here instead</button></div><img src="${dfs.img}" alt="signature"><div class="small"><b>${esc(dfs.name || '')}</b></div><div class="xs muted">Signed on the Service Report · ${fmtDate(dfs.date, true)}</div></div>`; return `<div class="sig-box"><div class="row"><b class="small grow">${esc(label)}</b><button class="btn sm" data-sig="${k}">${ic('sign')} ${s.img ? 'Re-sign' : 'Sign'}</button>${s.img ? `<button class="btn sm ghost" data-unsig="${k}">${ic('x')}</button>` : ''}</div>
    ${s.img ? `<img src="${s.img}" alt="signature"><div class="small"><b>${esc(s.name || '')}</b>${s.position ? ' · ' + esc(s.position) : ''}</div><div class="xs muted">${fmtDate(s.date, true)}</div>` : '<div class="small muted" style="margin-top:10px">Not signed yet</div>'}</div>`; };
  const h = Ed.rep.header; const svc = (h.service || {}).client || {}; const copy = h.cust_sig === 'service';
  const custLabel = esc(c.customer_signature_label || "Customer's Signature");
  const custBox = copy ? `<div class="sig-box"><div class="row"><b class="small grow">${custLabel}</b></div>${svc.img ? `<img src="${svc.img}" alt="signature"><div class="small"><b>${esc(svc.name || '')}</b>${svc.position ? ' · ' + esc(svc.position) : ''}</div><div class="xs muted">Copied from the Service Report · ${fmtDate(svc.date, true)}</div>` : '<div class="small muted" style="margin-top:10px">The customer has not signed the Service Report yet.</div>'}</div>`
    : sig.customer ? box('customer', c.customer_signature_label || "Customer's Signature")
    : `<div class="sig-box"><div class="row"><b class="small grow">${custLabel}</b></div><div class="small muted" style="margin-top:10px">Left blank – the client signs and stamps the printed report by hand.</div></div>`;
  $('#sigCard').innerHTML = `<div class="card-h"><span class="ttl">Signatures</span><span class="small muted">Draw on the screen or upload a photo of the signature</span></div>
    ${Ed.rep.type !== 'checklist' ? `<div class="card-b svc-cta"><div class="grow" style="min-width:200px"><b>Service Report</b><div class="small muted">One page for today's visit – the customer signs it on site. The PPM report is sent later.</div></div><button class="btn navy lg" id="goSvc">${ic('sign')} <span>${svc.img ? 'Open Service Report (signed)' : 'Service Report – customer signs'}</span></button></div>` : ''}
    <div class="card-b grid g2">${box('staff', c.staff_signature_label || 'DFFS Staff Signature')}${custBox}</div>
    <div class="card-b" style="padding-top:0"><label class="row" style="gap:8px;cursor:pointer"><input type="checkbox" id="custCopy" ${copy ? 'checked' : ''} style="width:18px;height:18px"><span>Copy client signature from Service Report</span></label><div class="xs muted">Leave unticked: the PPM report goes out with the client's box blank for a hand signature.</div></div>`;
  $('#custCopy').onchange = e => { h.cust_sig = e.target.checked ? 'service' : 'blank'; markDirty(); renderSigs(); };
  if ($('#goSvc')) $('#goSvc').onclick = async () => { if (await ensureSaved()) DF.go(`/report/${Ed.rep.id}/service`); };
  $$('[data-sig]', $('#sigCard')).forEach(b => b.onclick = () => signDialog(b.dataset.sig));
  $$('[data-unsig]', $('#sigCard')).forEach(b => b.onclick = () => { delete sig[b.dataset.unsig]; markDirty(); renderSigs(); });
}
// finger signature pad – used by the PPM report and the service report
// 3.22: a signature can be drawn, uploaded from a photo (paper background removed automatically) or – for your own
// signature – taken from the one saved on this device. Every report (PPM, Service, Flow Test, Technical, Emergency …) uses this window.
DF.sigKey = () => 'dfs_mysig_' + (((S && S.me) || {}).email || ((S && S.me) || {}).id || 'me');
DF.cleanSignature = function (img, rot = 0) { // photo of a signature on paper → transparent PNG 500×190, ink in dark blue
  const max = 1400; const sw = img.naturalWidth || img.width, sh = img.naturalHeight || img.height; const k = Math.min(1, max / Math.max(sw, sh));
  const w0 = Math.round(sw * k), h0 = Math.round(sh * k); const odd = rot % 180 !== 0;
  const c = document.createElement('canvas'); c.width = odd ? h0 : w0; c.height = odd ? w0 : h0; const x = c.getContext('2d');
  x.translate(c.width / 2, c.height / 2); x.rotate(rot * Math.PI / 180); x.drawImage(img, -w0 / 2, -h0 / 2, w0, h0);
  const d = x.getImageData(0, 0, c.width, c.height); const px = d.data; const n = c.width * c.height; const lum = new Uint8Array(n);
  for (let i = 0; i < n; i++) lum[i] = (px[i * 4] * 299 + px[i * 4 + 1] * 587 + px[i * 4 + 2] * 114) / 1000;
  const hist = new Array(256).fill(0); lum.forEach(v => hist[v]++); let acc = 0, paper = 255; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > n * 0.5) { paper = v; break; } }
  const cut = Math.max(40, paper - 45), soft = 30; let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let xx = 0; xx < c.width; xx++) { const i = y * c.width + xx; const v = lum[i];
    const a = v >= cut ? 0 : Math.min(255, Math.round(255 * (cut - v) / soft)); px[i * 4] = 11; px[i * 4 + 1] = 42; px[i * 4 + 2] = 107; px[i * 4 + 3] = a;
    if (a > 90) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  if (x1 < 0) return null; // nothing that looks like ink
  x.setTransform(1, 0, 0, 1, 0, 0); x.putImageData(d, 0, 0);
  const pad = 12; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(c.width - 1, x1 + pad); y1 = Math.min(c.height - 1, y1 + pad);
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1; const out = document.createElement('canvas'); out.width = 500; out.height = 190;
  const f = Math.min(480 / bw, 175 / bh); const dw = bw * f, dh = bh * f; out.getContext('2d').drawImage(c, x0, y0, bw, bh, (500 - dw) / 2, (190 - dh) / 2, dw, dh);
  return out.toDataURL('image/png');
};
DF.signPad = function ({ title = 'Signature', name = '', position = '', positionLabel = 'Position', own = false } = {}) {
  return new Promise(res => {
    let done = false; let saved = null; try { saved = JSON.parse(localStorage.getItem(DF.sigKey()) || 'null'); } catch (e) { saved = null; }
    const m = modal({ title, wide: true, onClose: () => { if (!done) res(null); },
      body: `<div class="grid g2"><div class="field"><label class="f">Name</label><input class="inp" id="sgN" value="${esc(name)}"></div><div class="field"><label class="f">${esc(positionLabel)}</label><input class="inp" id="sgP" value="${esc(position)}"></div></div>
        <div class="sg-tabs" role="tablist"><button type="button" class="on" data-sgt="draw">✍️ Draw</button><button type="button" data-sgt="photo">📷 Upload photo</button>${own ? `<button type="button" data-sgt="saved">⭐ Saved</button>` : ''}</div>
        <div data-sgp="draw"><label class="f">Sign below with a finger or the mouse</label><canvas class="sig-pad" id="sgC"></canvas></div>
        <div data-sgp="photo" class="hidden"><div class="small muted" style="margin-bottom:8px">Sign on white paper with a dark pen, then take a photo of it. The paper background is removed automatically.</div>
          <div class="row" style="gap:8px;flex-wrap:wrap"><label class="btn">📷 Take photo<input type="file" accept="image/*" capture="environment" id="sgCam" hidden></label><label class="btn">🖼️ Choose picture<input type="file" accept="image/*" id="sgFile" hidden></label><button type="button" class="btn hidden" id="sgRot">↻ Rotate</button></div>
          <div class="sig-prev hidden" id="sgPrevW"><img id="sgPrev" alt="Signature preview"></div><div class="small" id="sgMsg" aria-live="polite"></div></div>
        ${own ? `<div data-sgp="saved" class="hidden">${saved && saved.img ? `<div class="sig-prev"><img src="${esc(saved.img)}" alt="Saved signature"></div><div class="small muted">Saved on this device. <a href="#" id="sgForget">Remove saved signature</a></div>` : `<div class="small muted" style="padding:14px 0">No saved signature yet. Draw or upload yours once and tick “Save as my signature”.</div>`}</div>
          <label class="row small" style="gap:8px;margin-top:10px" id="sgRememberW"><input type="checkbox" id="sgRemember"> Save as my signature on this device (next time: one tap)</label>` : ''}`,
      foot: `<button class="btn" id="sgClr">Clear</button><span class="grow"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="sgOk">Save signature</button>` });
    let tab = 'draw', photoImg = null, photoRot = 0, photoData = null;
    const showTab = t => { tab = t; $$('[data-sgt]', m.el).forEach(b => { b.classList.toggle('on', b.dataset.sgt === t); b.setAttribute('aria-selected', b.dataset.sgt === t); }); $$('[data-sgp]', m.el).forEach(p => p.classList.toggle('hidden', p.dataset.sgp !== t)); $('#sgClr', m.el).classList.toggle('hidden', t === 'saved'); const rw = $('#sgRememberW', m.el); if (rw) rw.classList.toggle('hidden', t === 'saved'); if (t === 'draw') setTimeout(size, 30); };
    $$('[data-sgt]', m.el).forEach(b => b.onclick = () => showTab(b.dataset.sgt));
    const cv = $('#sgC', m.el); const ctx = cv.getContext('2d'); let drawn = false;
    const size = () => { const r = cv.getBoundingClientRect(); if (!r.width) return; const keep = drawn ? cv.toDataURL() : null; cv.width = r.width * 2; cv.height = r.height * 2; ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0b2a6b'; if (keep) { const im = new Image(); im.onload = () => { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(im, 0, 0, cv.width, cv.height); ctx.setTransform(2, 0, 0, 2, 0, 0); }; im.src = keep; } };
    setTimeout(size, 30);
    let last = null;
    const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); last = pos(e); };
    cv.onpointermove = e => { if (!last) return; const p = pos(e); ctx.beginPath(); ctx.moveTo(...last); ctx.lineTo(...p); ctx.stroke(); last = p; drawn = true; };
    cv.onpointerup = cv.onpointercancel = () => { last = null; };
    const msg = (t, bad) => { const e = $('#sgMsg', m.el); e.textContent = t; e.style.color = bad ? 'var(--red)' : ''; };
    const showPhoto = () => { photoData = photoImg ? DF.cleanSignature(photoImg, photoRot) : null; const w = $('#sgPrevW', m.el);
      if (!photoData) { w.classList.add('hidden'); $('#sgRot', m.el).classList.add('hidden'); return msg('No signature found in this photo – use white paper, a dark pen and good light, then try again.', true); }
      $('#sgPrev', m.el).src = photoData; w.classList.remove('hidden'); $('#sgRot', m.el).classList.remove('hidden'); msg('Background removed. Rotate if needed, then tap Save signature.'); };
    const pick = e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return; if (!/^image\//.test(f.type || 'image/')) return msg('Please choose a picture.', true);
      msg('Preparing the signature…'); const u = URL.createObjectURL(f); const im = new Image(); im.onload = () => { photoImg = im; photoRot = 0; showPhoto(); URL.revokeObjectURL(u); }; im.onerror = () => { msg('This picture could not be opened – try another one.', true); URL.revokeObjectURL(u); }; im.src = u; };
    $('#sgCam', m.el).onchange = pick; $('#sgFile', m.el).onchange = pick;
    $('#sgRot', m.el).onclick = () => { photoRot = (photoRot + 90) % 360; showPhoto(); };
    const fg = $('#sgForget', m.el); if (fg) fg.onclick = e => { e.preventDefault(); try { localStorage.removeItem(DF.sigKey()); } catch (er) { } saved = null; $('[data-sgp="saved"]', m.el).innerHTML = '<div class="small muted" style="padding:14px 0">Saved signature removed.</div>'; };
    $('#sgClr', m.el).onclick = () => { if (tab === 'photo') { photoImg = null; photoData = null; $('#sgPrevW', m.el).classList.add('hidden'); $('#sgRot', m.el).classList.add('hidden'); msg(''); } else { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.restore(); drawn = false; } };
    if (own && saved && saved.img) showTab('saved');
    $('#sgOk', m.el).onclick = () => {
      let img = null, how = tab;
      if (tab === 'draw') { if (!drawn) return toast('Please sign in the box', 'warn'); const out = document.createElement('canvas'); out.width = 500; out.height = 190; out.getContext('2d').drawImage(cv, 0, 0, 500, 190); img = out.toDataURL('image/png'); }
      else if (tab === 'photo') { if (!photoData) return toast('Please take or choose a photo of the signature', 'warn'); img = photoData; }
      else { if (!saved || !saved.img) return toast('No saved signature yet – draw or upload one', 'warn'); img = saved.img; }
      const rem = $('#sgRemember', m.el); if (own && rem && rem.checked && tab !== 'saved') { try { localStorage.setItem(DF.sigKey(), JSON.stringify({ img, at: new Date().toISOString() })); } catch (e) { } }
      done = true; res({ name: $('#sgN', m.el).value, position: $('#sgP', m.el).value, img, how, date: new Date().toISOString() }); m.close();
    };
  });
};
async function signDialog(k) {
  const sig = Ed.rep.header.signatures; const cur = sig[k] || {};
  const r = await DF.signPad({ title: k === 'staff' ? 'Staff signature' : 'Customer signature', own: k === 'staff', name: cur.name || (k === 'staff' ? S.me.name : ''), position: cur.position || (k === 'staff' ? S.me.job_title || '' : '') });
  if (!r) return; sig[k] = r; markDirty(); renderSigs();
}

// ------------------------------------------------------------------ QR / barcode scanner
DF.Scanner = {
  async open(onCode, { title = 'Scan barcode / QR code' } = {}) {
    let scanner = null; let done = false;
    const secure = window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
    const m = modal({ title, wide: true,
      body: `${secure ? '<div id="scanner-view"></div><p class="small muted" style="text-align:center">Point the camera at the QR code or barcode sticker</p>' : `<div class="alert warn">Live camera scanning needs a secure (https) connection. You can still <b>take a photo of the code</b> below, or type the ID. ${location.port === '3000' ? `<br>Tip: open <b>https://${esc(location.hostname)}:3443</b> instead to enable live scanning.` : ''}</div>`}
        <div class="row" style="margin-top:12px"><label class="btn">${ic('cam')} Scan from photo<input type="file" accept="image/*" capture="environment" hidden id="scF"></label></div>
        <form class="row nowrap" id="scM" style="margin-top:12px"><input class="inp" placeholder="Or type equipment ID, e.g. FE-00012" id="scI" style="text-transform:uppercase"><button class="btn primary">Go</button></form><div id="scMsg"></div>`,
      foot: false, onClose: () => { try { if (scanner && scanner.isScanning) scanner.stop().then(() => scanner.clear()).catch(() => {}); } catch {} } });
    const finish = code => { if (done || !code) return; done = true; try { if (navigator.vibrate) navigator.vibrate(80); m.close(); } catch {} onCode(String(code).trim()); };
    $('#scM', m.el).onsubmit = e => { e.preventDefault(); finish($('#scI', m.el).value.toUpperCase()); };
    try { await DF.loadScript('vendor/html5-qrcode.min.js'); } catch (e) { $('#scMsg', m.el).innerHTML = `<div class="alert err">${esc(e.message)}</div>`; return; }
    $('#scF', m.el).onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try { const tmp = document.createElement('div'); tmp.id = 'sc-tmp-' + uid(); tmp.style.display = 'none'; document.body.appendChild(tmp);
        const h = new Html5Qrcode(tmp.id); const txt = await h.scanFile(f, false); tmp.remove(); finish(txt); }
      catch { $('#scMsg', m.el).innerHTML = '<div class="alert err" style="margin-top:10px">No code found in the photo. Try again closer, with good light.</div>'; }
    };
    if (secure) {
      try { scanner = new Html5Qrcode('scanner-view');
        await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: (w, h) => { const s = Math.floor(Math.min(w, h) * 0.7); return { width: s, height: Math.floor(s * 0.75) }; } }, txt => finish(txt), () => {}); }
      catch (e) { $('#scanner-view', m.el).innerHTML = `<div class="alert err" style="margin:10px">Camera not available: ${esc(e.message || e)}. Allow camera access, or use “Scan from photo”.</div>`; }
    }
  },
};

// ------------------------------------------------------------------ import an old PPM report (PDF) into the site checklist
// Only the facilities are copied (numbers, locations, types, capacities, pumps, panels) – never the old ✓ / ✗ results.
const extType = t => { t = (t || '').toUpperCase(); return /DCPA|AUTO/.test(t) ? 'DCPA (Automatic DCP)' : /DCP|ABC|POWDER/.test(t) ? 'DCP (ABC Dry Powder)' : /CO2|CO 2/.test(t) ? 'CO2' : /FOAM|AFFF/.test(t) ? 'Foam (AFFF)' : /WET/.test(t) ? 'Wet Chemical' : /WATER/.test(t) ? 'Water' : /FM|NOVEC|FE-36|CLEAN/.test(t) ? 'Clean Agent' : (t ? t : ''); };
const capTxt = c => { const m = String(c || '').match(/(\d+(?:\.\d+)?)\s*(kg|lb|l|ltr)?/i); return m ? `${m[1]} ${(m[2] || 'kg').toUpperCase().replace('LTR', 'L')}` : (c || ''); };
function sectionsFromImport(res, chosen) {
  const out = [];
  for (const g of res.groups.filter((g, i) => chosen.includes(i))) {
    const key = g.key; const tpl = DF.tpl(key); if (!tpl) continue;
    if (key === 'fire_pumps' && !g.native) { // old reports: pumps per building -> one pump room section each
      const areas = [...new Set(g.rows.map(r => r.area || ''))];
      for (const ar of areas) { const ps = newSection(tpl, areas.length > 1 || ar ? { unit: ar ? `Pump Room – ${ar}` : '' } : {});
        g.rows.filter(r => (r.area || '') === ar).forEach(r => { const t = r.pump_type || 'Electric Pump'; ps.rows.push(blankRow(ps, { code: pumpNo(ps), pump_type: r.pump_type || undefined, name: r.title || pumpName(ps, t), cut_in: r.cut_in || undefined, cut_out: r.cut_out || undefined })); });
        out.push(ps); }
      continue;
    }
    const sec = newSection(tpl, g.unit ? { unit: g.unit } : {});
    if (g.native) { // PDF made by this app: rows already use the app's own fields
      if (g.title) sec.title = g.title;
      if (tpl.mode === 'checklist') { sec.fields = { ...(g.fields || {}) }; if (g.unit && !sec.fields.area && sec.def.fields && sec.def.fields.some(f => f.key === 'area')) sec.fields.area = g.unit; else if (g.unit && !sec.fields.panel_location && sec.def.fields && sec.def.fields.some(f => f.key === 'panel_location')) sec.fields.panel_location = g.unit; }
      if (tpl.mode === 'table') { const keep = (tpl.definition.columns || []).filter(isIdent).map(c => c.key);
        if (DF.Num && !DF.Num.col(sec) && (g.rows || []).some(r => r.code)) { DF.Num.ensureCol(sec); keep.push('code'); } // the old list had an ID column: keep its numbers
        sec.rows = (g.rows || []).map(r => blankRow(sec, Object.fromEntries(Object.entries(r).filter(([k]) => keep.includes(k))))); }
      out.push(sec); continue;
    }
    if (tpl.mode === 'checklist') { if (g.unit && sec.def.fields && sec.def.fields.some(f => f.key === 'area')) sec.fields.area = g.unit; else if (g.unit && sec.def.fields && sec.def.fields.some(f => f.key === 'panel_location')) sec.fields.panel_location = g.unit; out.push(sec); continue; }
    let cab = 0; // old reports without cabinet numbers (only "number of FHR/landing valves" per area): number them FHC-01, FHC-02…
    sec.rows = g.rows.map(r => {
      if (key === 'fire_extinguisher') return blankRow(sec, { location: [r.level, r.location].filter(Boolean).join(' – ') || r.location, type: extType(r.type) || undefined, capacity: capTxt(r.capacity) || undefined, ...(r.ref && DF.Num ? { [(DF.Num.col(sec) || DF.Num.ensureCol(sec)).key]: r.ref } : {}) });
      if (key === 'clean_agent_ext') return blankRow(sec, { location: [r.location, r.level].filter(Boolean).join(' – ') || r.location, capacity: capTxt(r.capacity) || undefined });
      if (key === 'hose_reel') { cab++; const q = parseInt(r.qty, 10); const loc = [r.level, r.location].filter(Boolean).join(' – ') || r.location || '';
        return blankRow(sec, { ref: (r.ref || '').trim() || 'FHC-' + String(cab).padStart(2, '0'), location: q > 1 ? `${loc} (${q} Nos.)` : loc }); }
      if (key === 'clean_agent') return blankRow(sec, { location: [r.location, r.level].filter(Boolean).join(' – ') || r.location, type: r.type || undefined });
      if (key === 'fire_pumps') return blankRow(sec, { pump_type: r.pump_type, name: r.name, room: r.area || undefined });
      return blankRow(sec, { location: r.location });
    });
    out.push(sec);
  }
  return out.sort((x, y) => ((DF.tpl(x.template) || {}).sort || 0) - ((DF.tpl(y.template) || {}).sort || 0)); // same order as the app's reports
}
// ---- 3.14: several files for one site → one equipment list. The same item is joined once (by its number, or by type + location +
// capacity when the old file has no number); where two files disagree the newest file is chosen and the person can change it.
const impNorm = v => String(v || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
const impNo = (g, r) => DF.Num.key(r.ref || (g.native ? r.code : '') || '');
function mergeImports(each) {
  const ok = each.filter(x => x.res && x.res.groups && x.res.groups.length);
  const order = [...ok].sort((a, b) => (a.file.lastModified || 0) - (b.file.lastModified || 0)); // oldest first: newer files win
  const out = { multi: true, groups: [], skipped: [], notes: [], files: each.map(x => ({ name: x.file.name, items: (x.res.groups || []).reduce((a, g) => a + (g.rows || []).length, 0), systems: (x.res.groups || []).length, error: x.res.error || (!(x.res.groups || []).length ? 'no inspection tables found' : '') })), joined: 0, conflicts: [] };
  const first = ok[0] ? ok[0].res : {}; ['project', 'client', 'address', 'location', 'engineer', 'tech1', 'tech2', 'madeBy'].forEach(k => { out[k] = (ok.find(x => x.res[k]) || { res: {} }).res[k]; });
  out.exact = ok.every(x => x.res.exact); out.app = ok.some(x => x.res.app); out.summary = ok.some(x => x.res.summary);
  const G = new Map();
  for (const { file, res } of order) for (const g of res.groups) {
    const gk = g.key + '|' + impNorm(g.unit); let tg = G.get(gk);
    if (!tg) { tg = { ...g, rows: [], pages: [], _by: new Map() }; G.set(gk, tg); out.groups.push(tg); }
    tg.native = tg.native && g.native; if (g.fields) tg.fields = { ...(tg.fields || {}), ...g.fields };
    tg.pages = [...tg.pages, ...(g.pages || []).map(p => `${file.name.slice(0, 18)} p${p}`)];
    const occ = new Map(); // the n-th look-alike in this file joins the n-th one from earlier files – never two items of the same file
    for (const r of g.rows || []) {
      const no = impNo(g, r); const base = no ? 'n:' + no : 'x:' + [r.location, r.level, r.type, r.capacity, r.pump_type, r.name].map(impNorm).join('|');
      const nth = occ.get(base) || 0; occ.set(base, nth + 1); const sig = base + '#' + nth;
      const prev = tg._by.get(sig);
      if (!prev) { const row = { ...r, _file: file.name }; tg._by.set(sig, row); tg.rows.push(row); continue; }
      out.joined++;
      if (no) { const diff = ['location', 'level', 'type', 'capacity'].filter(k => impNorm(prev[k]) && impNorm(r[k]) && impNorm(prev[k]) !== impNorm(r[k]));
        if (diff.length) { out.conflicts.push({ group: tg.label, no: r.ref || r.code, a: { ...prev }, b: { ...r, _file: file.name }, diff, target: prev, pick: 'b' }); Object.assign(prev, r, { _file: file.name }); } }
      else if (r.qty && prev.qty && +r.qty !== +prev.qty) out.conflicts.push({ group: tg.label, no: '', a: { ...prev }, b: { ...r, _file: file.name }, diff: ['qty'], target: prev, pick: 'b' });
    }
  }
  out.groups.forEach(g => delete g._by); out.skipped = order.flatMap(x => x.res.skipped || []); out.notes = order.flatMap(x => x.res.notes || []);
  return out;
}
function multiSummary(res) {
  const items = res.groups.reduce((a, g) => a + g.rows.length, 0);
  const show = r => esc([r.location, r.level, r.type, r.capacity, r.qty ? r.qty + ' Nos.' : ''].filter(Boolean).join(' · ') || '—');
  return `<div class="card"><div class="card-b stack"><b>${res.files.length} files read on this phone</b>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>File</th><th>Systems</th><th>Items</th></tr></thead><tbody>${res.files.map(x => `<tr><td class="no-tr small">${esc(x.name)}</td><td>${x.systems}</td><td>${x.error ? `<span class="xs" style="color:var(--bad)">${esc(x.error)}</span>` : x.items}</td></tr>`).join('')}</tbody></table></div>
    <div class="grid g3"><div class="kpi"><span>Merged</span><b>${items}</b></div><div class="kpi"><span>Same item joined</span><b>${res.joined}</b></div><div class="kpi"><span>To check</span><b style="color:${res.conflicts.length ? '#b06a00' : 'inherit'}">${res.conflicts.length}</b></div></div>
    ${res.conflicts.length ? `<div><b>Check the differences – which is right?</b><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Item</th><th>File 1 says</th><th>File 2 says</th></tr></thead><tbody>${res.conflicts.map((c, i) => `<tr><td class="no-tr small"><b>${esc(c.no || c.group)}</b><div class="xs muted">${esc(c.group)}</div></td>
      <td><label class="row nowrap" style="gap:6px"><input type="radio" name="cf${i}" value="a"><span class="small no-tr">${show(c.a)}<div class="xs muted">${esc(c.a._file || '')}</div></span></label></td><td><label class="row nowrap" style="gap:6px"><input type="radio" name="cf${i}" value="b" checked><span class="small no-tr">${show(c.b)}<div class="xs muted">${esc(c.b._file || '')} (newer)</div></span></label></td></tr>`).join('')}</tbody></table></div></div>` : ''}
    <div class="xs muted">The same equipment is recognised by its number, or by type + location + capacity when the old file has no number. Missing numbers are filled in the checklist (EXT-…, FHC-…).</div></div></div>`;
}
function applyConflicts(res, root) { res.conflicts.forEach((c, i) => { const v = (root.querySelector(`[name=cf${i}]:checked`) || {}).value || 'b'; if (v === 'a') { Object.keys(c.target).forEach(k => delete c.target[k]); Object.assign(c.target, c.a); } }); }
// share a site checklist with a colleague: a PDF list of the equipment that carries the full checklist inside
DF.shareChecklist = async function (id) {
  const t = toast('Preparing the checklist…', 'ok', 8000);
  try { const rep = await api('GET', '/api/reports/' + id); const doc = await DF.Render.buildPdf(rep, S.company, DF.attUrl);
    await DF.saveFile(doc.output('blob'), `Checklist_${(rep.site_name || 'site').replace(/[^\w]+/g, '_')}.pdf`);
    if (!DF.native()) toast('Checklist PDF saved. Send it by WhatsApp or email – the other person taps “Receive shared checklist” in his app.', 'ok', 7000);
  } catch (e) { toast(e.message, 'err'); } finally { if (t && t.remove) t.remove(); }
};
DF.importOldReport = function (siteId, opts = {}) {
  const receive = !siteId; // receiving a shared checklist / report: the site may not exist yet in this app
  const site = S.sites.find(x => x.id === siteId) || {};
  const m = modal({ title: receive ? 'Receive shared checklist' : 'Import old report (PDF or photo)', wide: true, foot: false, body: `<div id="impBody" class="stack">
    ${receive ? `<div class="alert info">Choose the checklist PDF a colleague sent you (or any report PDF made by this app, or an old PPM report). The site and its checklist are made in your app – then you make your own report from it.</div>` : `<div class="alert info">Choose last month's PPM report of ${esc(site.name || '')} (PDF made from Excel / Word). The app reads the extinguishers, hose cabinets, pumps, fire alarm, FM-200 and other systems with their numbers and locations, and builds the site checklist. Old ✓ / ✗ results are not copied.</div>`}
    <label class="btn primary lg block">${ic('upload')} <span>Choose PDF report(s) – one or several</span><input type="file" id="impFile" accept="application/pdf,.pdf" multiple hidden></label>
    <label class="btn lg block">${ic('cam')} <span>Photo or screenshot of a report</span><input type="file" id="impImg" accept="image/*" hidden></label>
    <div class="xs muted">PDF works without internet. A photo needs internet the first time (text recognition); take it straight, sharp and in good light.</div></div>` });
  const body = $('#impBody', m.el);
  $('#impImg', m.el).onchange = e => $('#impFile', m.el).onchange(e);
  $('#impFile', m.el).onchange = async e => {
    const files = [...(e.target.files || [])].slice(0, 10); const f = files[0]; if (!f) return; const isImg = /^image\//.test(f.type || '') || /\.(jpe?g|png|webp|heic|bmp)$/i.test(f.name || '');
    body.innerHTML = `<div class="center stack" style="padding:20px"><div class="spin" style="margin:auto"></div><div id="impProg">Reading the report…</div></div>`;
    let res;
    try {
      await DF.loadScript('js/import-old.js');
      if (files.length > 1) { // 3.14: several old reports / checklists of one site, read on the phone and merged into one list
        await DF.loadScript('vendor/pdf.min.js'); window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
        const each = [];
        for (let i = 0; i < files.length; i++) { const el = $('#impProg', m.el); if (el) el.textContent = `Reading file ${i + 1} of ${files.length}: ${files[i].name}…`;
          try { const pg = await DFImport.readPdf(files[i], (p, n) => { const x = $('#impProg', m.el); if (x) x.textContent = `File ${i + 1} of ${files.length} – page ${p} of ${n}…`; }); each.push({ file: files[i], res: DFImport.analyse(pg, { embedded: pg.embedded, templates: S.templates }) }); }
          catch (x) { each.push({ file: files[i], res: { groups: [], skipped: [], error: x.message || 'could not be read' } }); } }
        res = mergeImports(each);
      } else {
      let pages;
      if (isImg) { // photo / screenshot: text recognition (Tesseract), loaded only now
        try { await DF.loadScript((window.DF_OCR_BASE || 'vendor/ocr/') + 'tesseract.min.js'); } catch (x) { throw new Error(navigator.onLine ? 'Text recognition could not be loaded. Please try again.' : 'Reading a photo needs internet (the first time). Connect to the internet, or use the PDF of the report.'); }
        if (!window.DF_OCR_BASE) window.DF_OCR_BASE = new URL('vendor/ocr/', document.baseURI).href;
        const pr = $('#impProg', m.el); if (pr) pr.textContent = 'Reading the text in the photo… (about 10–30 seconds)';
        pages = await DFImport.readImage(f, pc => { const el = $('#impProg', m.el); if (el) el.textContent = `Reading the text in the photo… ${pc}%`; });
      } else {
        await DF.loadScript('vendor/pdf.min.js'); window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
        pages = await DFImport.readPdf(f, (p, n) => { const el = $('#impProg', m.el); if (el) el.textContent = `Reading page ${p} of ${n}…`; });
      }
      res = DFImport.analyse(pages, { embedded: pages.embedded, templates: S.templates });
      }
    } catch (err) { console.error(err); body.innerHTML = `<div class="alert err">${esc(err.message || 'Could not read this file')}</div><button class="btn lg block" id="impAgain">${ic('upload')} <span>Choose another file</span></button>`; $('#impAgain', m.el).onclick = () => { m.close(); DF.importOldReport(siteId, opts); }; return; }
    if (!res.groups.length) { body.innerHTML = `<div class="alert warn">No inspection tables were found in this ${isImg ? 'photo' : 'PDF'}. Please use one of your PPM reports (extinguisher, hose reel, fire alarm, pump… pages)${isImg ? ', or take the photo again straight and sharp' : ''}.</div><button class="btn lg block" id="impAgain">${ic('upload')} <span>Choose another file</span></button>`; $('#impAgain', m.el).onclick = () => { m.close(); DF.importOldReport(siteId, opts); }; return; }
    const sample = g => g.rows.slice(0, 4).map(r => esc([r.ref || (g.native ? r.code : ''), r.pump_type ? (r.name || r.pump_type) : r.location, r.type && g.key !== 'fire_pumps' ? r.type : '', r.capacity].filter(Boolean).join(' · '))).join('<br>');
    body.innerHTML = `${res.multi ? multiSummary(res) : res.exact ? `<div class="alert ok">${ic('check')} <span>This PDF was made by this app – the equipment list is copied exactly.</span></div>` : res.app ? `<div class="alert info"><span>PDF made by this app (older version) – the equipment list was read from the pages. Please check it.</span></div>` : ''}<div class="small muted">Found in <b class="no-tr">${esc(res.multi ? files.length + ' files' : f.name)}</b>${res.project ? ` – <span class="no-tr">${esc(res.project)}</span>` : ''}. Untick what you do not want.</div>
      <div class="stack imp-list">${res.groups.map((g, i) => `<label class="imp-g"><input type="checkbox" data-g="${i}" checked><div class="grow"><b>${esc(g.label)}</b>${g.unit ? ` <span class="badge no-tr">${esc(g.unit)}</span>` : ''}
        <div class="small">${g.rows.length ? `<b>${g.rows.length}</b> <span>${g.key === 'fire_pumps' ? 'pumps' : 'items'}</span>` : '<span>Checklist (NFPA items)</span>'} · ${g.pages.length ? `<span class="muted">page ${g.pages.join(', ')}</span>` : ''}</div>
        ${g.generic ? '<div class="xs" style="color:var(--warn,#b45309)">The old report does not name the pumps – electric, jockey and diesel pumps are added. Delete what is not on site.</div>' : ''}
        ${g.rows.length ? `<div class="xs muted no-tr imp-sample">${sample(g)}${g.rows.length > 4 ? '<br>…' : ''}</div>` : ''}</div></label>`).join('')}</div>
      ${res.summary ? `<div class="alert info"><span>This is a summary report (quantities, not one line per device). The extinguishers and hose cabinets are made from the quantities – their locations are empty: fill them during the first visit, they are kept for the next months.</span></div>` : ''}
      ${isImg ? `<div class="alert warn"><span>Read from a photo – please check the names and numbers.</span></div>` : ''}
      ${res.skipped.length ? (res.summary ? `<div class="xs" style="color:var(--warn,#b45309)"><span>Not added (no checklist for this system yet – add it by hand if needed):</span> <span class="no-tr">${res.skipped.map(x => esc(x.title)).join(' · ')}</span></div>` : `<div class="xs muted">Pages not used: ${res.skipped.map(x => x.page).join(', ')}</div>`) : ''}
      ${res.notes && res.notes.length ? `<details class="xs"><summary><span>Observations in the old report</span> (${res.notes.length})</summary><div class="no-tr" style="margin-top:6px">${res.notes.map(n => `<div style="margin-bottom:5px"><b>${esc(n.system)}</b>: ${esc(n.observation || '')}${n.recommendation ? ` – <i>${esc(n.recommendation)}</i>` : ''}</div>`).join('')}</div></details>` : ''}
      ${receive ? `<div class="grid g2"><div class="field"><label class="f">Client / Company</label><input class="inp" id="impClient" value="${esc(res.client || '')}"></div><div class="field"><label class="f">Site Name *</label><input class="inp" id="impSite" value="${esc(res.project || '')}"></div></div>${res.madeBy ? `<div class="xs muted"><span>Checklist made by</span> <b class="no-tr">${esc(res.madeBy)}</b></div>` : ''}<div class="xs muted" id="impSiteNote"></div>` : ''}
      ${opts.hasChecklist ? `<div class="seg" id="impMode"><button type="button" class="on" data-v="replace">Replace the checklist</button><button type="button" data-v="add">Add to the checklist</button></div>` : ''}
      <button class="btn primary lg block" id="impGo">${ic('check')} <span>Make the site checklist</span></button>
      <div class="xs muted">You can correct, add or delete anything afterwards. Results (✓ / ✗) are filled by the technician each month.</div>`;
    let mode = 'replace';
    const lc = v => String(v || '').trim().toLowerCase();
    if (receive) { const note = () => { const ex = S.sites.find(x => lc(x.name) === lc($('#impSite', m.el).value)); $('#impSiteNote', m.el).textContent = ex ? (ex.checklist_id ? 'This site is already in your app – its checklist will be replaced.' : 'This site is already in your app – the checklist will be added to it.') : 'A new site will be added to your app.'; };
      DF.suggest($('#impSite', m.el), () => S.sites.map(x => x.name), note); DF.suggest($('#impClient', m.el), () => S.clients.map(x => x.name)); $('#impSite', m.el).addEventListener('input', note); note(); }
    if ($('#impMode', m.el)) $$('#impMode button', m.el).forEach(b => b.onclick = () => { mode = b.dataset.v; $$('#impMode button', m.el).forEach(x => x.classList.toggle('on', x === b)); });
    $('#impGo', m.el).onclick = async () => {
      const chosen = $$('[data-g]', m.el).filter(x => x.checked).map(x => +x.dataset.g); if (!chosen.length) return toast('Tick at least one system', 'warn');
      if (res.multi) applyConflicts(res, m.el);
      $('#impGo', m.el).disabled = true;
      try {
        await DF.loadRef(true).catch(() => {});
        if (receive) { // find or make the client and the site
          const sn = $('#impSite', m.el).value.trim(), cn = $('#impClient', m.el).value.trim(); if (!sn) throw new Error('Please type the site name');
          let st = S.sites.find(x => lc(x.name) === lc(sn));
          if (!st) { let cli = cn ? S.clients.find(x => lc(x.name) === lc(cn)) : null; if (cn && !cli) cli = { id: (await api('POST', '/api/clients', { name: cn })).id };
            st = { id: (await api('POST', '/api/sites', { name: sn, client_id: cli ? cli.id : null, address: res.address || null })).id }; }
          siteId = st.id; await DF.loadRef(true).catch(() => {});
        }
        let cl = await api('GET', `/api/sites/${siteId}/checklist`);
        if (!cl.id) cl = await api('POST', `/api/sites/${siteId}/checklist`, { empty: true });
        const secs = sectionsFromImport(res, chosen);
        // every item has its own number: missing numbers are filled and a number used twice in the old files is renumbered
        const dupN = DF.Num ? DF.Num.fixDuplicates(secs, {}) : 0; if (dupN) toast(`${dupN} number(s) were used twice in the old file(s) – the second one got the next free number`, 'warn', 7000);
        const header = { ...cl.header };
        if (!header.engineer && res.engineer && !/incharge/i.test(res.engineer)) header.engineer = res.engineer;
        if (receive && res.madeBy && res.madeBy !== (S.me || {}).name) header.made_by = res.madeBy; // keep who made the checklist
        if (!header.client_name && res.client) header.client_name = res.client; if (!header.site_location && (res.address || res.location)) header.site_location = res.address || res.location;
        if (!header.technician1 && res.tech1) header.technician1 = res.tech1; if (!header.technician2 && res.tech2) header.technician2 = res.tech2;
        const sections = mode === 'add' ? [...(cl.sections || []), ...secs] : secs;
        await api('PUT', '/api/reports/' + cl.id, { header, sections, site_id: siteId, force: true });
        const n = secs.reduce((a, x) => a + (x.rows ? x.rows.length : 0), 0);
        m.close(); toast(`Site checklist made: ${secs.length} systems, ${n} items`, 'ok', 5000);
        await DF.loadRef(true).catch(() => {}); if (location.hash === '#/report/' + cl.id) DF.render(); else DF.go('/report/' + cl.id);
      } catch (err) { toast(err.message, 'err'); $('#impGo', m.el).disabled = false; }
    };
  };
};
})();
