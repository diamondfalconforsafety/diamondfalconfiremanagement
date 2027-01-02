/* Diamond Falcon FSMS — on-device mode.
   When the app runs as the installed phone app (window.DF_LOCAL = true) there is no server:
   this module answers every /api/... call from data stored on the phone (IndexedDB),
   using the same rules as the server (report numbers, deficiencies, equipment register, versions). */
(function () {
'use strict';
if (!window.DF_LOCAL) return;
const DF = window.DF;
const STORES = ['kv', 'clients', 'sites', 'equipment', 'templates', 'reports', 'history', 'attachments', 'activity', 'blobs'];
const mem = {}; [...STORES, 'members', 'presence', 'notices'].forEach(s => { mem[s] = new Map(); });
const CLOUD = !!window.DF_CLOUD; // Google Firebase: shared by the whole team
let idb = null;
const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const clone = o => JSON.parse(JSON.stringify(o));
const err = (msg, status = 400) => { throw new DF.ApiError(msg, status); };
const clean = (v, max = 500) => (v == null ? null : String(v).trim().slice(0, max) || null);

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('dfs_local', 1);
    r.onupgradeneeded = () => STORES.forEach(s => { if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' }); });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
function txp(store, mode, fn) { return new Promise((res, rej) => { const t = idb.transaction(store, mode); fn(t.objectStore(store)); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); }
const sameRec = (a, b) => { if (!a || !b || a === b) return false; const x = { ...a, updated_at: 0 }, y = { ...b, updated_at: 0 }; return JSON.stringify(x) === JSON.stringify(y); };
const put = (store, obj) => { if (CLOUD && store !== 'blobs' && store !== 'history' && store !== 'reports' && sameRec(mem[store].get(obj.id), obj)) return Promise.resolve(); // nothing changed: no online write
  if (store !== 'blobs') mem[store].set(obj.id, obj); if (CLOUD && putBuf && store === 'equipment' && DF.Cloud.putMany) { putBuf.push(obj); return Promise.resolve(); }
  if (CLOUD) return DF.Cloud.put(store, obj); return txp(store, 'readwrite', s => s.put(obj)); };
let putBuf = null; // 3.14: equipment register changes of one save are sent together (a few uploads, not hundreds)
const del = (store, id) => { const o = mem[store].get(id); mem[store].delete(id); if (CLOUD) return DF.Cloud.del(store, id, o); return txp(store, 'readwrite', s => s.delete(id)); };
const putBlob = (id, blob, team) => CLOUD ? DF.Cloud.putBlob(id, blob, team) : txp('blobs', 'readwrite', s => s.put({ id, blob }));
const delBlob = (id, team) => CLOUD ? DF.Cloud.delBlob(id, team) : txp('blobs', 'readwrite', s => s.delete(id));
// 3.14: a new site / client / checklist of someone with team checklist access belongs to the company team (shared at once)
const teamOn = () => !!(CLOUD && DF.Cloud && DF.Cloud.tAccess);
const myUid = () => (CLOUD && DF.Cloud && DF.Cloud.team) ? DF.Cloud.team.me().uid : 'me';
// ---------------------------------------------------------------- 3.14 equipment numbers: every item has its own number in the site
// 3.17: pressure readings (bar or psi) – a reading of 0, or an outlet lower than the inlet, is a deficiency
window.DFPressureIssue = (def, row) => {
  const P = def && def.pressure; if (!P || !row) return '';
  const num = k => { const v = String(row[k] == null ? '' : row[k]).replace(',', '.').trim(); return v === '' ? null : Number(v); };
  const bar = (k, u) => { const v = num(k); return v == null || isNaN(v) ? null : (String(row[u] || 'bar').toLowerCase() === 'psi' ? v * 0.0689476 : v); };
  const out = [];
  (P.fields || []).forEach(({ v: k }) => { const v = num(k); if (v != null && (isNaN(v) || v <= 0)) out.push('No pressure (' + (row[k] === '' ? '0' : row[k]) + ')'); });
  if (P.compare) { const C = P.compare; const i = bar(C.in, C.uin), o = bar(C.out, C.uout); if (i != null && o != null && i > 0 && o > 0 && o < i - 0.05) out.push('Outlet pressure lower than inlet'); }
  return out.join('; ');
};
const NUM_PFX = { fire_extinguisher: 'EXT', clean_agent_ext: 'CA', clean_agent: 'FS', hose_reel: 'FHC', emergency_light: r => /exit/i.test(r.kind || '') ? 'ES' : 'EL', detectors: r => /call|mcp|manual/i.test(r.kind || '') ? 'MCP' : 'DET', alarm_panels: 'FACP', fire_pumps: 'FP' };
const NUM_W = { alarm_panels: 2, fire_pumps: 2 };
const numCol = sec => ((sec.def || {}).columns || []).find(c => c.type === 'code' || c.key === 'ref' || /^(id|no\.?|number)$/i.test(String(c.short || c.label || '').trim()));
const pfxOf = (sec, row) => { const p = NUM_PFX[sec.template]; return (typeof p === 'function' ? p(row) : p) || String((sec.def || {}).codePrefix || 'EQ').toUpperCase(); };
const numKey = v => String(v || '').toUpperCase().replace(/\s+/g, '').replace(/[-_]?0*(\d+)$/, '-$1');
const Num = DF.Num = {
  col: numCol, key: numKey, prefix: pfxOf,
  // the number column of a section; a section without one (e.g. extinguishers) gets an "ID" column first
  ensureCol(sec) { if (sec.mode !== 'table' || !sec.def) return null; let c = numCol(sec); if (!c) { c = { key: 'code', label: 'ID', short: 'ID', type: 'code' }; sec.def.columns = [c, ...(sec.def.columns || [])]; } return c; },
  // fill every empty number (existing numbers are kept; FHC-1 is written FHC-001); returns how many were filled / tidied
  width: sec => NUM_W[sec.template] || 3,
  parse: v => { const m = String(v || '').trim().match(/^([A-Za-z]+)[-_ ]?0*(\d+)$/); return m ? [m[1].toUpperCase(), +m[2]] : null; },
  // 3.24: numbers already used in the checklist ("EXT-12" keys), optionally leaving one section out
  usedKeys(sections, skip) { const u = new Map(); (sections || []).filter(x => x.mode === 'table' && x.def && x.template !== 'fire_pumps' && x !== skip).forEach(sec => { const c = numCol(sec) || { key: 'code' }; (sec.rows || []).forEach(r => { if (String(r[c.key] || '').trim()) u.set(numKey(r[c.key]), sec); }); }); return u; },
  // 3.24: the first number for new items of a section: after the highest number of THIS section (an empty section starts at 1), skipping numbers used elsewhere
  nextIn(sections, sec, P) { const c = numCol(sec) || { key: 'code' }; let n = 0; (sec.rows || []).forEach(r => { const q = c && Num.parse(r[c.key]); if (q && q[0] === P) n = Math.max(n, q[1]); }); const used = Num.usedKeys(sections); n++; while (used.has(`${P}-${n}`)) n++; return n; },
  // fill every empty number (existing numbers are kept; FHC-1 is written FHC-001); returns how many were filled / tidied
  // 3.24: each section continues its own series (a new section starts at 001); a number already used anywhere in the checklist is skipped
  fill(sections, header, opts = {}) {
    const max = {}; let filled = 0, tidied = 0, dup = 0; const h = header || {}; const keep = h.num_max || {};
    const tables = (sections || []).filter(x => x.mode === 'table' && x.def && x.template !== 'fire_pumps');
    const used = new Set(), seen = new Set();
    tables.forEach(sec => { const c = numCol(sec) || { key: 'code' }; (sec.rows || []).forEach(r => { const v = String(r[c.key] || '').trim(); if (v) used.add(numKey(v)); const q = Num.parse(v); if (q) max[q[0]] = Math.max(max[q[0]] || 0, q[1]); }); });
    for (const sec of tables) {
      if (!(sec.rows || []).length) continue;
      const c = numCol(sec) || (opts.addCol !== false ? Num.ensureCol(sec) : null); if (!c) continue;
      const smax = {}; sec.rows.forEach(r => { const q = Num.parse(r[c.key]); if (q) smax[q[0]] = Math.max(smax[q[0]] || 0, q[1]); });
      for (const r of sec.rows) { const v = String(r[c.key] || '').trim(); const P = pfxOf(sec, r); const w = NUM_W[sec.template] || 3;
        if (!v) { let n = (smax[P] || 0) + 1; while (used.has(`${P}-${n}`)) n++; smax[P] = n; r[c.key] = `${P}-${String(n).padStart(w, '0')}`; used.add(numKey(r[c.key])); filled++; }
        else { const m = v.match(/^([A-Za-z]+)[-_ ]?(\d+)$/); if (m && m[1].toUpperCase() === P && (m[2].length < w || v !== `${P}-${m[2]}`)) { const t = `${P}-${String(+m[2]).padStart(Math.max(w, String(+m[2]).length), '0')}`; if (t !== v) { r[c.key] = t; tidied++; } } }
        const k = numKey(r[c.key]); if (seen.has(k)) dup++; seen.add(k); } }
    h.num_max = { ...keep, ...max }; return { filled, tidied, dup };
  },
  // two items with the same number: the later ones get the next free number
  fixDuplicates(sections, header) { const seen = new Set(); let n = 0; const tables = (sections || []).filter(x => x.mode === 'table' && x.def && x.template !== 'fire_pumps');
    tables.forEach(sec => { const c = numCol(sec); if (!c) return; (sec.rows || []).forEach(r => { const k = numKey(r[c.key]); if (!r[c.key]) return; if (seen.has(k)) { r[c.key] = ''; n++; } else seen.add(k); }); });
    if (n) Num.fill(sections, header); return n; },
  missing(sections) { let n = 0; (sections || []).filter(x => x.mode === 'table' && x.def && x.template !== 'fire_pumps').forEach(sec => { const c = numCol(sec); (sec.rows || []).forEach(r => { if (!c || !String(r[c.key] || '').trim()) n++; }); }); return n; },
};
const all = store => [...mem[store].values()];
function nextId(store) { if (CLOUD) return DF.Cloud.uid(); const k = 'seq_' + store; const n = (kv(k) || 0) + 1; setKv(k, n); return n; }
const kv = k => { const r = mem.kv.get(k); return r ? r.value : null; };
const setKv = (k, value) => put('kv', { id: k, value });
const getBlob = id => CLOUD ? DF.Cloud.getBlob(id) : new Promise((res, rej) => { const t = idb.transaction('blobs', 'readonly'); const q = t.objectStore('blobs').get(id); q.onsuccess = () => res(q.result && q.result.blob); q.onerror = () => rej(q.error); });

const PERMS = ['reports.view_all', 'reports.create', 'reports.edit_own', 'reports.edit_all', 'reports.approve', 'reports.delete', 'reports.share', 'equipment.manage', 'sites.manage', 'templates.manage', 'settings.manage', 'activity.view'];
const urls = new Map(); // attachment id -> object URL
async function attUrl(a) { if (!urls.has(a.id)) { const b = await getBlob(a.id); if (b) urls.set(a.id, URL.createObjectURL(b)); } return urls.get(a.id) || ''; }

DF.Local = {
  async init() {
    if (CLOUD) await DF.Cloud.init(mem); else idb = await open();
    if (!CLOUD) for (const s of STORES) { if (s === 'blobs') continue; await new Promise((res, rej) => { const q = idb.transaction(s, 'readonly').objectStore(s).getAll(); q.onsuccess = () => { q.result.forEach(o => mem[s].set(o.id, o)); res(); }; q.onerror = () => rej(q.error); }); }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if (!kv('company')) await setKv('company', { name: 'Diamond Falcon for Safety', name_ar: 'مؤسسة الصقر الماسي للسلامة', app_name: 'Diamond Falcon Fire Safety Management System', address: 'Jeddah, Kingdom of Saudi Arabia', phone: '', email: '', report_prefix: { ppm: 'DF-PPM', emergency: 'DF-ESR', installation: 'DF-INS', repair: 'DF-REP' }, staff_signature_label: 'DFFS Staff Signature', customer_signature_label: "Customer's Signature", logo_data: null });
    // built-in templates (added once; later edits by the user are kept)
    for (const t of window.DF_BUILTIN_TEMPLATES || []) if (!all('templates').some(x => x.key === t.key)) await put('templates', { id: nextId('templates'), key: t.key, name: t.name, scope: t.scope, mode: t.mode, definition: t.definition, active: 1, sort: t.sort, builtin: 1, updated_at: nowSql() });
    const tv = window.DF_TEMPLATES_VERSION || 1;
    if ((kv('templates_version') || 1) < tv) { // app update: bring built-in templates to the new defaults
      for (const t of window.DF_BUILTIN_TEMPLATES || []) { const ex = all('templates').find(x => x.key === t.key && x.builtin); if (ex) await put('templates', { ...ex, name: t.name, definition: t.definition, sort: t.sort, updated_at: nowSql() }); }
      await setKv('templates_version', tv);
    }
  },
  company() { const c = kv('company') || {}; return { ...c, logo_url: c.logo_data || 'img/logo.png', logo_file: c.logo_data ? 'custom' : null }; },
  me() { if (CLOUD) return DF.Cloud.me(); const p = kv('profile'); return p && { id: 1, name: p.name, email: '', phone: p.phone || '', employee_no: p.employee_no || '', job_title: p.job_title || '', role: 'super_admin', status: 'active', created_at: p.created_at, perms: PERMS }; },
  logOnce(k) { const now = Date.now(); this._logAt = this._logAt || {}; if (this._logAt[k] && now - this._logAt[k] < 30 * 60000) return false; this._logAt[k] = now; return true; }, // online: one 'edited' entry per report per half hour
  log(action, entity, entity_id, details) { const id = nextId('activity'); put('activity', { id, user_id: CLOUD ? this.me().id : 1, user_name: CLOUD ? this.me().name : (kv('profile') || {}).name, action, entity, entity_id, details: details || null, created_at: nowSql() }); },

  async handle(method, url, body) {
    const u = new URL(url, 'http://x'); const p = u.pathname; const q = Object.fromEntries(u.searchParams); let m;
    const M = (re) => (m = p.match(re));
    // ---------------- profile / company
    if (p === '/api/setup/status') return { needsSetup: CLOUD ? false : !kv('profile'), company: this.company() };
    if (CLOUD && p === '/api/cloud/members') { if (method === 'GET') return DF.Cloud.members(); if (!this.me().perms.includes('members.manage')) err('Only the administrator can add members', 403); const m = await DF.Cloud.addMember(body); this.log('add_member', 'user', null, `${m.name} <${m.email}>`); return m; }
    if (CLOUD && M(/^\/api\/cloud\/members\/(.+)$/)) { if (!this.me().perms.includes('members.manage')) err('Only the administrator can change members', 403); await DF.Cloud.updateMember(decodeURIComponent(m[1]), body); return { ok: true }; }
    if (p === '/api/setup' && method === 'POST') { if (!clean(body.name)) err('Please enter your name'); await setKv('profile', { name: clean(body.name), job_title: clean(body.job_title), phone: clean(body.phone), created_at: nowSql() }); if (clean(body.company)) await setKv('company', { ...kv('company'), name: clean(body.company) }); this.log('setup', 'user', 1, 'App set up on this phone'); return { ok: true }; }
    if (p === '/api/auth/me') { const me = this.me(); if (!me) err('Set up required', 401); return { user: me, company: this.company(), unread: 0 }; }
    if (CLOUD && p === '/api/auth/profile') { await DF.Cloud.updateMe({ name: clean(body.name) || this.me().name, phone: clean(body.phone), job_title: clean(body.job_title) }); return { ok: true }; }
    if (p === '/api/auth/profile') { await setKv('profile', { ...kv('profile'), name: clean(body.name) || kv('profile').name, phone: clean(body.phone), employee_no: clean(body.employee_no), job_title: clean(body.job_title) }); return { ok: true }; }
    if (p === '/api/auth/logout') return { ok: true };
    if (p === '/api/users/directory') { const names = new Set([this.me().name]); if (CLOUD) all('members').filter(x => x.active !== false).forEach(x => names.add(x.name)); all('reports').forEach(r => ['engineer', 'inspector', 'technician1', 'technician2'].forEach(k => r.header && r.header[k] && names.add(r.header[k]))); return [...names].map((n, i) => ({ id: i + 1, name: n, role: 'technician' })); }
    if (p === '/api/inbox') return [];
    if (p === '/api/settings' && method === 'PUT') { const c = kv('company'); const n = { ...c }; ['name', 'name_ar', 'app_name', 'address', 'phone', 'email', 'cr', 'vat', 'staff_signature_label', 'customer_signature_label'].forEach(k => { if (body[k] !== undefined) n[k] = clean(body[k], 300) || ''; }); if (body.report_prefix) n.report_prefix = { ...c.report_prefix, ...Object.fromEntries(Object.entries(body.report_prefix).filter(([, v]) => v).map(([k, v]) => [k, String(v).replace(/[^A-Za-z0-9-]/g, '')])) }; await setKv('company', n); this.log('update_settings', 'settings'); return this.company(); }
    if (p === '/api/settings/logo') { if (method === 'DELETE') { await setKv('company', { ...kv('company'), logo_data: null }); return this.company(); } const f = body.get('logo'); if (!f || !/^image\//.test(f.type)) err('Choose a PNG or JPG image'); const data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); }); await setKv('company', { ...kv('company'), logo_data: data }); return this.company(); }
    // ---------------- clients & sites
    if (p === '/api/clients') {
      if (method === 'GET') return all('clients').map(c => ({ ...c, team: !!c._t, site_count: all('sites').filter(s => s.client_id === c.id).length })).sort((a, b) => a.name.localeCompare(b.name));
      if (!clean(body.name)) err('Client name is required');
      const dupC = all('clients').find(c => c.name.trim().toLowerCase() === clean(body.name).toLowerCase()); if (dupC) return { id: dupC.id };
      const id = nextId('clients'); await put('clients', { id, name: clean(body.name), name_ar: clean(body.name_ar), name_ar_auto: body.name_ar_auto ? 1 : 0, contact_person: clean(body.contact_person), phone: clean(body.phone), email: clean(body.email), address: clean(body.address), created_at: nowSql(), created_by_name: this.me().name, ...(teamOn() ? { _t: 1 } : {}) }); this.log('create_client', 'client', id, body.name); return { id };
    }
    if (M(/^\/api\/clients\/(\d+)$/)) { const id = +m[1]; if (method === 'DELETE') { await del('clients', id); for (const s of all('sites').filter(s => s.client_id === id)) await put('sites', { ...s, client_id: null }); return { ok: true }; } if (!clean(body.name)) err('Client name is required'); const old = mem.clients.get(id) || {}; const b2 = { ...body }; delete b2._t; await put('clients', { ...old, ...b2, id, name: clean(body.name), name_ar: body.name_ar !== undefined ? clean(body.name_ar) : old.name_ar || null, name_ar_auto: body.name_ar_auto !== undefined ? (body.name_ar_auto ? 1 : 0) : old.name_ar_auto || 0 }); return { ok: true }; }
    if (p === '/api/sites') {
      if (method === 'GET') return all('sites').map(s => ({ ...s, team: !!s._t, client_name: (mem.clients.get(s.client_id) || {}).name || null, client_name_ar: (mem.clients.get(s.client_id) || {}).name_ar || null, equipment_count: all('equipment').filter(e => e.site_id === s.id && e.active).length, checklist_id: (this.checklistOf(s.id) || {}).id || null, last_report: all('reports').filter(r => r.site_id === s.id && !r.deleted && r.type !== 'checklist').map(r => r.inspection_date).sort().pop() || null,
        ...(() => { const l = all('reports').filter(r => r.site_id === s.id && !r.deleted && r.type === 'ppm').sort((a, b) => (b.inspection_date || '').localeCompare(a.inspection_date || '') || b.id - a.id)[0]; return l ? { last_ppm_id: l.id, last_ppm: `${l.report_no}|${l.inspection_date || ''}|${l.status}` } : {}; })() })).sort((a, b) => a.name.localeCompare(b.name));
      if (!clean(body.name)) err('Site name is required');
      const dupS = all('sites').find(x => x.name.trim().toLowerCase() === clean(body.name).toLowerCase()); if (dupS) return { id: dupS.id };
      const id = nextId('sites'); await put('sites', { id, client_id: body.client_id ? +body.client_id : null, name: clean(body.name), name_ar: clean(body.name_ar), name_ar_auto: body.name_ar_auto ? 1 : 0, address: clean(body.address), city: clean(body.city), notes: clean(body.notes, 2000), created_at: nowSql(), created_by_name: this.me().name, ...(teamOn() ? { _t: 1 } : {}) }); this.log('create_site', 'site', id, body.name);
      if (teamOn() && DF.Team && DF.Team.announce) DF.Team.announce('site', { site_id: id, site_name: clean(body.name) });
      return { id };
    }
    if (M(/^\/api\/sites\/(\d+)$/)) { const id = +m[1]; if (method === 'DELETE') { if (all('reports').some(r => r.site_id === id && !r.deleted && r.type !== 'checklist')) err('This site has reports and cannot be deleted'); await del('sites', id); return { ok: true }; } if (!clean(body.name)) err('Site name is required'); const old = mem.sites.get(id) || {}; await put('sites', { ...old, id, client_id: body.client_id ? +body.client_id : null, name: clean(body.name), name_ar: body.name_ar !== undefined ? clean(body.name_ar) : old.name_ar || null, name_ar_auto: body.name_ar_auto !== undefined ? (body.name_ar_auto ? 1 : 0) : old.name_ar_auto || 0, address: clean(body.address), city: clean(body.city), notes: clean(body.notes, 2000) }); return { ok: true }; }
    // ---------------- equipment
    const eqOut = e => ({ ...e, site_name: (mem.sites.get(e.site_id) || {}).name || null });
    if (p === '/api/equipment' && method === 'GET') { const s = (q.q || '').toLowerCase(); return all('equipment').filter(e => e.active && (!q.site_id || e.site_id === +q.site_id) && (!q.category || e.category === q.category) && (!s || [e.code, e.location, e.type].join(' ').toLowerCase().includes(s))).map(eqOut).sort((a, b) => a.code.localeCompare(b.code)); }
    if (M(/^\/api\/equipment\/lookup\/(.+)$/)) { const k = numKey(decodeURIComponent(m[1]).trim()); const list = all('equipment').filter(x => x.active !== 0 && numKey(x.code) === k); const e = list.find(x => q.site_id && x.site_id === +q.site_id) || list[0]; return { found: !!e, equipment: e ? eqOut(e) : null }; }
    if (p === '/api/equipment/next-code') { const pre = String(q.prefix || 'EQ').replace(/[^A-Z0-9-]/gi, '').toUpperCase() || 'EQ'; let max = 0; all('equipment').forEach(e => { if (e.code.startsWith(pre + '-')) max = Math.max(max, parseInt(e.code.slice(pre.length + 1), 10) || 0); }); return { code: `${pre}-${String(max + 1).padStart(5, '0')}` }; }
    if (p === '/api/equipment' && method === 'POST') { if (all('equipment').some(e => numKey(e.code) === numKey(body.code) && (!body.site_id || !e.site_id || e.site_id === +body.site_id)) && !body.allowUpdate) err('This equipment ID is already registered'); return { id: await this.upsertEq(body) }; }
    if (M(/^\/api\/equipment\/(\d+)$/)) { const e = mem.equipment.get(+m[1]); if (!e) err('Not found', 404); if (method === 'DELETE') { await put('equipment', { ...e, active: 0 }); return { ok: true }; } if (e.location !== body.location) this.log('move_equipment', 'equipment', e.id, `${e.code}: ${e.location || '-'} → ${body.location}`); await put('equipment', { ...e, code: clean(body.code, 80) || e.code, site_id: body.site_id || null, category: body.category || e.category, location: clean(body.location), type: clean(body.type), capacity: clean(body.capacity), attrs: body.attrs || {}, updated_at: nowSql() }); return { ok: true }; }
    // ---------------- templates
    if (p === '/api/templates' && method === 'GET') return all('templates').filter(t => q.all || t.active).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)).map(clone);
    if (p === '/api/templates' && method === 'POST') { const id = nextId('templates'); await put('templates', { id, key: body.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40) + '_' + id, name: clean(body.name), scope: body.scope, mode: body.mode, definition: body.definition, active: 1, sort: 150, builtin: 0, updated_at: nowSql() }); return { id }; }
    if (M(/^\/api\/templates\/(\d+)\/restore$/)) { const t = mem.templates.get(+m[1]); const b = (window.DF_BUILTIN_TEMPLATES || []).find(x => x.key === t.key); if (!b) err('No built-in default'); await put('templates', { ...t, name: b.name, definition: b.definition, active: 1 }); return { ok: true }; }
    if (M(/^\/api\/templates\/(\d+)$/)) { const t = mem.templates.get(+m[1]); await put('templates', { ...t, name: clean(body.name) || t.name, definition: body.definition, active: body.active === false ? 0 : 1, sort: +body.sort || t.sort, updated_at: nowSql() }); return { ok: true }; }
    // ---------------- reports
    if (p === '/api/reports' && method === 'GET') return this.listReports(q);
    if (p === '/api/reports' && method === 'POST') return this.createReport(body);
    if (p === '/api/reports/previous') { const r = all('reports').filter(r => !r.deleted && r.type !== 'checklist' && r.site_id === +q.site_id && (',' + r.categories + ',').includes(',' + q.template + ',')).sort((a, b) => (b.inspection_date || '').localeCompare(a.inspection_date || '') || b.id - a.id)[0]; return r ? { found: true, report_no: r.report_no, inspection_date: r.inspection_date, sections: clone(r.sections).filter(s => s.template === q.template) } : { found: false }; }
    if (p === '/api/reports/open') return all('reports').filter(r => !r.deleted && r.status === 'draft' && r.site_id === +q.site_id && r.type === (q.type || 'ppm')).sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 5).map(r => ({ id: r.id, report_no: r.report_no, dfs: (r.header || {}).dfs || '', dfs_wait: !!((r.header || {}).dfs_need && !(r.header || {}).dfs), type: r.type, inspection_date: r.inspection_date, updated_at: r.updated_at, created_by_name: r.created_by_name }));
    if (M(/^\/api\/reports\/(\d+)\/head$/)) { const r = mem.reports.get(+m[1]); return { version: r.version, status: r.status, updated_by_name: r.updated_by_name, editors: CLOUD ? DF.Cloud.presence(r.id) : [] }; }
    // ---- site checklist: one master list per site; each month's report is made from it
    if (M(/^\/api\/sites\/(\d+)\/checklist$/)) { const site = mem.sites.get(+m[1]); if (!site) err('Site not found', 404); const ex = this.checklistOf(site.id);
      if (method === 'GET') return ex ? this.getReport(ex.id) : { id: null };
      let src = body.from_report_id ? mem.reports.get(+body.from_report_id) : null;
      if (!src && !body.empty) src = all('reports').filter(r => r.site_id === site.id && !r.deleted && r.type === 'ppm').sort((a, b) => (b.inspection_date || '').localeCompare(a.inspection_date || '') || b.id - a.id)[0];
      const sections = src ? this.repeatSections(src.sections, false) : []; const a = this.analyse(sections);
      const header = src ? { ...clone(src.header), inspection_date: null, signatures: {} } : { client_name: (mem.clients.get(site.client_id) || {}).name || '', site_location: site.address || '' };
      if (ex) { const n = { ...ex, header: { ...ex.header, ...header, inspection_date: null, signatures: {} }, sections, items_count: a.count, categories: a.cats, version: ex.version + 1, updated_by_name: this.me().name, updated_at: nowSql() };
        await put('reports', n); await this.snapshot(n, 'edited', src ? 'Checklist updated from ' + src.report_no : 'Checklist reset'); this.log('update_checklist', 'site', site.id, site.name); return this.getReport(ex.id); }
      const id = nextId('reports'); const name = this.me().name;
      Num.fill(sections, header);
      const r = { id, report_no: 'CHECKLIST-' + site.id, type: 'checklist', status: 'draft', site_id: site.id, client_id: site.client_id, title: 'Site checklist', inspection_date: null, header, sections, defects: [], defects_count: 0, items_count: a.count, categories: a.cats, version: 1, created_by_name: name, updated_by_name: name, created_at: nowSql(), updated_at: nowSql(), deleted: 0, changes: [], ...(site._t || teamOn() ? { _t: 1 } : {}) };
      if (r._t && DF.Team && DF.Team.announce) DF.Team.announce('checklist', { site_id: site.id, site_name: site.name, rid: id });
      await put('reports', r); await this.snapshot(r, 'created', src ? 'Made from ' + src.report_no : null); this.log('create_checklist', 'site', site.id, site.name); return this.getReport(id); }
    if (M(/^\/api\/sites\/(\d+)\/checklist\/start$/)) { const src = this.checklistOf(+m[1]); if (!src) err('This site has no checklist yet', 404);
      const h = body.header || {};
      const ch = clone(src.header); delete ch.made_by;
      return this.createReport({ type: body.type || 'ppm', site_id: src.site_id, title: body.title || null, team: body.team || null, header: { ...ch, ...h, inspection_date: h.inspection_date || body.inspection_date || DF.today(), signatures: {}, from_checklist: src.id }, sections: this.repeatSections(src.sections, false) }); }
    if (M(/^\/api\/reports\/(\d+)\/repeat$/)) { const src = mem.reports.get(+m[1]); const keep = body.keep_results !== false;
      const sections = this.repeatSections(src.sections, keep);
      return this.createReport({ type: src.type, site_id: src.site_id, title: src.title, header: { ...clone(src.header), inspection_date: body.inspection_date || DF.today(), signatures: {} }, sections }); }
    if (M(/^\/api\/reports\/(\d+)\/history\/(\d+)$/)) { const r = await this.getReport(+m[1]); const h = CLOUD ? await DF.Cloud.historyDoc(+m[2]) : mem.history.get(+m[2]); return { ...r, header: clone(h.snapshot.header), sections: clone(h.snapshot.sections), status: h.snapshot.status, version: h.version, historical: true }; }
    if (M(/^\/api\/reports\/(\d+)\/attachments$/)) return this.addPhotos(+m[1], body);
    // ---- 3.14 team report: a member finishes his part / the lead reopens it; the lead changes members and parts
    if (CLOUD && M(/^\/api\/reports\/(\d+)\/finish$/)) { const id = +m[1]; const r = mem.reports.get(id); if (!r || !r.team) err('Not a team report', 400); const uid = body.uid || myUid(); const on = body.on !== false;
      if (r._own && (uid !== myUid() || !on)) err('Only the lead can reopen a finished part', 403);
      await DF.Cloud.patchReport(id, cur => { if (cur.status !== 'draft') throw new DF.ApiError('The report was already submitted', 409); const t = { ...(cur.team || {}), done: { ...((cur.team || {}).done || {}) } }; if (on) t.done[uid] = nowSql(); else delete t.done[uid]; return { ...cur, team: t, updated_at: nowSql() }; });
      return this.getReport(id); }
    if (CLOUD && M(/^\/api\/reports\/(\d+)\/team$/)) { const id = +m[1]; const r = mem.reports.get(id); if (!r || r._own) err('Only the lead changes the team', 403);
      const members = (body.members || []).map(x => ({ uid: x.uid, name: x.name, part: x.part || null }));
      await DF.Cloud.patchReport(id, cur => ({ ...cur, team: { ...(cur.team || { lead: myUid(), lead_name: this.me().name, done: {} }), mode: body.mode || (cur.team || {}).mode || 'none', parts: body.parts || (cur.team || {}).parts || [], members }, team_uids: [myUid(), ...members.map(x => x.uid)], who: cur.who || {}, updated_at: nowSql() }));
      DF.Cloud.team.retagPhotos(id, [myUid(), ...members.map(x => x.uid)]).catch(e => console.warn('photos', e)); // waits for internet by itself
      return this.getReport(id); }
    if (M(/^\/api\/reports\/(\d+)\/(submit|approve|return)$/)) return this.setStatus(+m[1], m[2], body || {});
    // a generated Emergency / Installation / Repair report opened again for correction by its maker
    if (M(/^\/api\/reports\/(\d+)\/correct$/)) { const r = mem.reports.get(+m[1]); if (!r || r.deleted) err('Report not found', 404); if (r.type === 'ppm' || r.status !== 'submitted') err('Only a generated report can be corrected');
      const n = { ...r, correcting: true, updated_at: nowSql() }; await put('reports', n); await this.snapshot(n, 'correcting', clean((body || {}).note)); return this.getReport(n.id); }
    if (p === '/api/notdone') return this.notDone();          // 3.15: unfinished reports (mine + team reports I joined)
    if (p === '/api/notdone/bin') return this.notDoneBin();   // 3.15: unfinished reports I deleted in the last 30 days
    if (M(/^\/api\/reports\/(\d+)\/restore$/) && method === 'POST') { const r = mem.reports.get(+m[1]); if (!r || r._own || r._t) err('Not found', 404);
      await put('reports', { ...r, deleted: 0, deleted_at: null, deleted_by: null, updated_at: nowSql() }); this.log('restore_report', 'report', r.id, r.report_no); return { ok: true }; }
    if (M(/^\/api\/reports\/(\d+)$/)) { const id = +m[1]; if (method === 'GET') return this.getReport(id, { light: q.light === '1' }); if (method === 'PUT') return this.updateReport(id, body); if (method === 'DELETE') { const r = mem.reports.get(id); if (!r) err('Not found', 404); const ownDraft = r.status === 'draft' && !r._own && !r._t && r.type !== 'checklist';
      if (CLOUD && !ownDraft && !this.me().perms.includes('reports.delete')) err('Only the administrator can delete reports', 403); if (r._own) err('Only the lead can delete a team report', 403); if (r.status === 'approved' && !this.me().perms.includes('reports.approve')) err('An approved report is locked and cannot be deleted'); if (CLOUD && window.DF_OPEN && r.status === 'submitted' && !(DF.Cloud && DF.Cloud.sup)) err('A submitted report can only be deleted by the administrator'); await put('reports', { ...r, deleted: 1, deleted_at: nowSql(), deleted_by: this.me().name || '' }); if (CLOUD && window.DF_OPEN && r.status === 'submitted') DF.Cloud.unqueue(id); this.log('delete_report', 'report', id, r.report_no); return { ok: true }; } }
    if (M(/^\/api\/attachments\/(\d+)$/)) { const a = mem.attachments.get(+m[1]); if (!a) err('Not found', 404); if (method === 'PUT') { await put('attachments', { ...a, description: clean(body.description) }); return { ok: true }; } if (method === 'DELETE') { await del('attachments', a.id); await delBlob(a.id, !!a._t); return { ok: true }; } }
    if (p === '/api/dashboard') return this.dashboard(q);
    if (p === '/api/activity') { const s = (q.q || '').toLowerCase(); return all('activity').filter(a => (!s || (a.action + ' ' + (a.details || '')).toLowerCase().includes(s)) && (!q.from || a.created_at.slice(0, 10) >= q.from) && (!q.to || a.created_at.slice(0, 10) <= q.to)).sort((a, b) => b.id - a.id).slice(0, 500); }
    err('This feature is not available in the phone app', 404);
  },

  async upsertEq(e) {
    const code = clean(e.code, 80); if (!code) err('Equipment ID is required');
    const ex = all('equipment').find(x => numKey(x.code) === numKey(code) && (!e.site_id || !x.site_id || x.site_id === e.site_id));
    if (ex) { const nx = { ...ex, site_id: e.site_id || ex.site_id, category: e.category || ex.category, location: clean(e.location) || ex.location, type: clean(e.type) || ex.type, capacity: clean(e.capacity) || ex.capacity, attrs: { ...ex.attrs, ...(e.attrs || {}) }, active: 1, ...(e.extra || {}) };
      const same = ['site_id', 'category', 'location', 'type', 'capacity', 'active', ...Object.keys(e.extra || {})].every(k => (nx[k] ?? null) === (ex[k] ?? null)) && JSON.stringify(nx.attrs || {}) === JSON.stringify(ex.attrs || {});
      if (same) return ex.id; // 3.14: nothing changed → nothing sent (big sites: hundreds of items on every save)
      if (e.location && e.location !== ex.location) this.log('move_equipment', 'equipment', ex.id, `${code}: ${ex.location || '-'} → ${e.location}`);
      await put('equipment', { ...nx, updated_at: nowSql() }); return ex.id; }
    const id = nextId('equipment'); await put('equipment', { id, site_id: e.site_id || null, code, category: e.category || 'other', location: clean(e.location), type: clean(e.type), capacity: clean(e.capacity), attrs: e.attrs || {}, active: 1, last_status: null, last_inspected: null, ...(e.extra || {}), created_at: nowSql(), updated_at: nowSql() });
    if (!this._bulkEq) this.log('register_equipment', 'equipment', id, `${code} (${e.category})`); return id;
  },
  analyse(sections) {
    const defects = []; let count = 0; const cats = new Set();
    for (const s of sections || []) { const d = s.def || {}; cats.add(s.template); const title = s.title || d.title;
      if (s.mode === 'technical' && DF.Tech) { const tc = DF.Tech.calc({ sections: [s], site_name: '' }); (tc ? tc.F : []).forEach(o => { count++; defects.push({ section: title, item: o.f.equip || 'Item', issue: `${o.x.cls}: ${o.x.dev}`, remarks: o.x.remedy }); }); continue; } // 3.18
      if (s.mode === 'table') (s.rows || []).forEach(row => { count++; const iss = []; (d.columns || []).forEach(c => { const v = row[c.key]; if (c.type === 'check' && v === 'NO') iss.push(c.short || c.label); if (c.result && v && c.good && !c.good.includes(v)) iss.push(v); }); { const pi = window.DFPressureIssue(d, row); if (pi) iss.unshift(pi); } if (iss.length) defects.push({ section: title, item: [row.ref || (row.pump_type ? row.name || row.pump_type : ''), row.location, [row.type, row.capacity].filter(Boolean).join(' ')].filter(Boolean).join(' – ') || row.code || '(unnamed)', issue: [...new Set(iss)].join(', '), remarks: row.remarks || '' }); });
      else if (s.mode === 'checklist') { (d.items || []).forEach(it => { const a = (s.answers || {})[it.id]; if (!a || !a.value) return; count++; if (DFItem.bad(d, it, a)) defects.push({ section: title + (s.unit ? ` (${s.unit})` : ''), item: it.text, issue: a.value, remarks: DFItem.remarks(it, a) }); });
        if (d.flowTest && window.DFFlow) { const fc = DFFlow.calc(s); if (fc.entered) count++; fc.issues.forEach(i => defects.push({ section: title + (s.unit ? ` (${s.unit})` : ''), item: 'Flow meter test' + (s.fields && s.fields.pump_no ? ' – ' + s.fields.pump_no : ''), issue: i, remarks: '' })); } }
      else count++; }
    return { defects, count, cats: [...cats].join(',') };
  },
  async syncRegistry(r) {
    const n0 = mem.equipment.size; this._bulkEq = true; putBuf = [];
    try { await this._syncRegistry(r); } finally { this._bulkEq = false; const b = putBuf; putBuf = null; if (b.length) DF.Cloud.putMany('equipment', b); }
    const added = mem.equipment.size - n0; if (added > 0) this.log('register_equipment', 'equipment', null, `${added} item(s) added to the register (${r.report_no || 'checklist'})`); // one line, not one per item
  },
  async _syncRegistry(r) {
    for (const s of r.sections) { const cat = s.def && s.def.equipmentCategory; if (s.mode !== 'table' || !cat) continue; const rc = (s.def.columns || []).find(c => c.result);
      for (const row of s.rows || []) { if (!row.code) continue; const attrs = {}; (s.def.columns || []).filter(c => c.registry && !['location', 'type', 'capacity'].includes(c.key) && row[c.key]).forEach(c => { attrs[c.key] = row[c.key]; });
        const extra = r.type === 'checklist' ? {} : { last_status: rc ? row[rc.key] || null : null, last_inspected: r.inspection_date || null };
        await this.upsertEq({ code: row.code, site_id: r.site_id, category: cat, location: row.location, type: row.type || row.kind, capacity: row.capacity, attrs, extra }); } }
  },
  // 3.25: DFS report numbers (Service, Emergency, Repair, Installation; and the Service Report of a PPM)
  async dfsNext() { if (CLOUD) return DF.Cloud.dfsNext(); const yr = new Date().getFullYear(); const k = 'counter_dfs_' + yr; const v = (kv(k) || 0) + 1; await setKv(k, v); return `DFS ${String(yr).slice(2)}${String(v).padStart(3, '0')}`; },
  dfsPending() { return all('reports').filter(r => !r.deleted && r.header && r.header.dfs_need && !r.header.dfs && (!CLOUD || !r._own)).map(r => r.id); },
  async setDfs(id, no) { const r = mem.reports.get(+id); if (!r || !no || (r.header || {}).dfs) return null; const header = { ...(r.header || {}), dfs: no }; delete header.dfs_need;
    const n = { ...r, header, version: (r.version || 1) + 1, updated_at: nowSql() }; await put('reports', n); return n; },
  async nextNoAsync(type) { if (!CLOUD) return this.nextNo(type); const pre = (kv('company').report_prefix || {})[type] || (type === 'service' ? 'DF-SR' : type === 'flowtest' ? 'DF-FT' : type === 'technical' ? 'DF-TR' : 'DF-' + type.toUpperCase()); return DF.Cloud.nextNo(`${pre}-${new Date().getFullYear()}-`); },
  nextNo(type) { const pre = (kv('company').report_prefix || {})[type] || (type === 'service' ? 'DF-SR' : type === 'flowtest' ? 'DF-FT' : type === 'technical' ? 'DF-TR' : 'DF-' + type.toUpperCase()); const base = `${pre}-${new Date().getFullYear()}-`; let max = 0; all('reports').forEach(r => { if (r.report_no.startsWith(base)) max = Math.max(max, parseInt(r.report_no.slice(base.length), 10) || 0); }); return base + String(max + 1).padStart(4, '0'); },
  async snapshot(r, action, note) {
    if (CLOUD && action === 'edited') { const k = 'h_' + r.id; const last = this._snapAt && this._snapAt[k]; if (last && Date.now() - last < 30 * 60000) return; (this._snapAt = this._snapAt || {})[k] = Date.now(); }
    const id = nextId('history'); await put('history', { id, report_id: r.id, version: r.version, user_name: (kv('profile') || {}).name, action, note: note || null, snapshot: clone({ header: r.header, sections: r.sections, status: r.status }), created_at: nowSql() }); },
  async createReport(b) {
    const site = mem.sites.get(+b.site_id); if (!site) err('Please select a site');
    const a = this.analyse(b.sections); const id = nextId('reports'); const name = this.me().name;
    const header = b.header || {}; if (b.type === 'ppm') Num.fill(b.sections, header, { addCol: false });
    if ((b.type === 'service' || DF.SIMPLE_TYPES.includes(b.type)) && !(b.sections || []).some(x => x.mode === 'form') && !header.dfs) header.dfs_need = true; // 3.25: gets a DFS number
    const team = b.team && CLOUD ? { lead: myUid(), lead_name: name, mode: b.team.mode || 'none', members: (b.team.members || []).map(x => ({ uid: x.uid, name: x.name, part: x.part || null })), parts: b.team.parts || [], done: {}, started_at: nowSql() } : null;
    const r = { id, report_no: await this.nextNoAsync(b.type), type: b.type, status: 'draft', site_id: site.id, client_id: site.client_id, site_name: site.name, client_name: (mem.clients.get(site.client_id) || {}).name || null, title: clean(b.title), inspection_date: header.inspection_date || null, header, sections: b.sections || [], defects: a.defects, defects_count: a.defects.length, items_count: a.count, categories: a.cats, version: 1, created_by: 1, created_by_name: name, updated_by_name: name, created_at: nowSql(), updated_at: nowSql(), deleted: 0,
      ...(team ? { team, team_uids: [team.lead, ...team.members.map(x => x.uid)], who: {} } : {}) };
    await put('reports', r); await this.syncRegistry(r); await this.snapshot(r, 'created'); this.log('create_report', 'report', id, r.report_no);
    return this.getReport(id);
  },
  async updateReport(id, b) {
    const r = mem.reports.get(id); if (!r) err('Report not found', 404);
    if (r._own && r.status !== 'draft') err('The lead already submitted this team report – it cannot be changed any more', 409);
    if (r._own && r.team && (r.team.done || {})[myUid()] && !b.force) err('You finished your part – ask the lead to reopen it if something must change', 409);
    if (Array.isArray(b.sections) && (r.type === 'ppm' || r.type === 'checklist')) Num.fill(b.sections, b.header || r.header, { addCol: r.type === 'checklist' });
    // team report: who changed which item (seen by the lead and admin inside the app only – never printed)
    let whoNew = null; if (r.team && b.base && Array.isArray(b.sections)) { whoNew = this.whoDelta(b.base.sections, b.sections); }
    const clLog = r.type === 'checklist' && Array.isArray(b.sections) ? this.eqChanges(r.sections, b.sections) : [];
    if (CLOUD && window.DF_OPEN && r.status === 'approved' && !this.me().perms.includes('reports.approve')) err('This report was approved by the supervisor and is locked', 403);
    if (b.base && Array.isArray(b.sections)) { const mg = window.DFMerge.mergeReport({ header: r.header, sections: r.sections }, b.base, { header: b.header || r.header, sections: b.sections }); b.header = mg.header; b.sections = mg.sections; b.force = true; }
    if (b.base_version && +b.base_version !== r.version && !b.force) { const e = new DF.ApiError('This report was changed in another window. Save anyway to overwrite?', 409, { conflict: true, version: r.version }); throw e; }
    const site = b.site_id ? mem.sites.get(+b.site_id) : mem.sites.get(r.site_id); const a = this.analyse(b.sections);
    const n = { ...r, header: b.header || r.header, sections: b.sections || r.sections, title: b.title !== undefined ? clean(b.title) : r.title, inspection_date: (b.header || r.header).inspection_date || null, site_id: site ? site.id : r.site_id, client_id: site ? site.client_id : r.client_id, site_name: site ? site.name : r.site_name || null, client_name: site ? (mem.clients.get(site.client_id) || {}).name || null : r.client_name || null, defects: a.defects, defects_count: a.defects.length, items_count: a.count, categories: a.cats, version: r.version + 1, status: r.status === 'approved' ? 'submitted' : r.status, updated_by_name: this.me().name, updated_at: nowSql() };
    if (whoNew) { n.who = { ...(r.who || {}), ...whoNew }; n._whoNew = whoNew; }
    if (clLog.length) n.changes = [...(r.changes || []), ...clLog.map(x => ({ ...x, at: nowSql(), by: this.me().name }))].slice(-400);
    if (CLOUD) { // save on top of the latest cloud copy, keeping other technicians' changes
      const self = this, mine = { header: n.header, sections: n.sections };
      const saved = await DF.Cloud.mergeSave(id, b.base || null, mine, (cur, mg) => { const a2 = self.analyse(mg.sections); const o = { ...cur, ...n, header: mg.header, sections: mg.sections, defects: a2.defects, defects_count: a2.defects.length, items_count: a2.count, categories: a2.cats, version: (cur.version || 0) + 1 };
        if (cur.team) { o.team = { ...(n.team || {}), ...cur.team, done: { ...((n.team || {}).done || {}), ...(cur.team.done || {}) } }; o.team_uids = cur.team_uids || n.team_uids; o.status = cur.status; o.who = { ...(cur.who || {}), ...(whoNew || {}) }; }
        if (clLog.length) o.changes = [...(cur.changes || []), ...clLog.map(x => ({ ...x, at: nowSql(), by: self.me().name }))].slice(-400);
        return o; });
      const now = mem.reports.get(id); if (!now || (now.version || 0) <= (saved.version || 0)) mem.reports.set(id, saved); Object.assign(n, saved);
    } else { delete n._whoNew; await put('reports', n); }
    if (n.type === 'ppm' && n.header && n.header.from_checklist) this.syncChecklist(n).catch(e => console.warn('checklist sync', e));
    await this.syncRegistry(n); await this.snapshot(n, 'edited', r.status === 'approved' ? 'Approved report edited – returned for re-approval' : null); if (!CLOUD || this.logOnce('edit_' + id)) this.log('edit_report', 'report', id, `${n.report_no} v${n.version}`);
    return this.getReport(id, { light: true });
  },
  checklistOf(siteId) { return all('reports').filter(r => r.site_id === siteId && !r.deleted && r.type === 'checklist').sort((a, b) => (b._t ? 1 : 0) - (a._t ? 1 : 0) || b.id - a.id)[0] || null; },
  // ---- 3.14 helpers
  identCols(sec) { return ((sec.def || {}).columns || []).filter(c => c.type === 'code' || c.registry || ['floor', 'location', 'level', 'ref', 'qty', 'kind', 'valve_pos', 'mounting'].includes(c.key)); },
  itemLabel(sec, row) { const c = numCol(sec); return [(c && row[c.key]) || row.ref || row.name || '', row.location || ''].filter(Boolean).join(' – ') || (sec.title || ''); },
  // which rows / checklist items I changed since the copy I started from (team report: "updated by")
  whoDelta(baseSecs, secs) {
    const me = this.me().name, at = nowSql(), uid = myUid(), out = {}; const B = new Map((baseSecs || []).map(x => [x.key, x]));
    for (const sec of secs || []) { const b = B.get(sec.key);
      if (sec.mode === 'table') { const R = new Map(((b && b.rows) || []).map(r => [r.k, JSON.stringify(r)])); (sec.rows || []).forEach(r => { if (R.get(r.k) !== JSON.stringify(r)) out[sec.key + '|' + r.k] = { n: me, u: uid, t: at }; }); }
      else if (sec.mode === 'checklist') { const A = (b && b.answers) || {}; Object.entries(sec.answers || {}).forEach(([k, v]) => { if (JSON.stringify(A[k] || null) !== JSON.stringify(v || null)) out[sec.key + '|i:' + k] = { n: me, u: uid, t: at }; });
        if (JSON.stringify((b && b.fields) || {}) !== JSON.stringify(sec.fields || {})) out[sec.key + '|f'] = { n: me, u: uid, t: at }; } }
    return Object.keys(out).length ? out : null;
  },
  // equipment changes between two versions of a checklist (by row): added, removed, location / capacity / type …
  eqChanges(oldSecs, newSecs) {
    const out = []; const O = new Map((oldSecs || []).map(x => [x.key, x]));
    for (const sec of newSecs || []) { if (sec.mode !== 'table') continue; const o = O.get(sec.key); const title = sec.title || '';
      if (!o) { if ((sec.rows || []).length) out.push({ sec: title, item: title, change: `New system – ${(sec.rows || []).length} item(s)` }); continue; }
      const cols = this.identCols(sec); const R = new Map((o.rows || []).map(r => [r.k, r])); const keep = new Set();
      for (const r of sec.rows || []) { const p = R.get(r.k); if (!p) { out.push({ sec: title, item: this.itemLabel(sec, r), change: 'Added' }); continue; } keep.add(r.k);
        const ch = cols.filter(c => String(p[c.key] ?? '') !== String(r[c.key] ?? '')).map(c => `${c.short || c.label}: ${p[c.key] || '–'} → ${r[c.key] || '–'}`); if (ch.length) out.push({ sec: title, item: this.itemLabel(sec, r), change: ch.join(' · ') }); }
      (o.rows || []).filter(r => !keep.has(r.k) && !(sec.rows || []).some(x => x.k === r.k)).forEach(r => out.push({ sec: title, item: this.itemLabel(o, r), change: 'Removed' })); }
    for (const o of oldSecs || []) if (o.mode === 'table' && !(newSecs || []).some(x => x.key === o.key) && (o.rows || []).length) out.push({ sec: o.title || '', item: o.title || '', change: `System removed – ${(o.rows || []).length} item(s)` });
    return out;
  },
  // 3.14: equipment changed during a visit (location, capacity, type, new or removed items) is saved in the site checklist at once –
  // the check results (OK / faulty) are never copied. Only for reports started from the site checklist.
  syncChecklist(rep) { // one after another per checklist – two at once could leave this phone with the older copy
    this._clQ = this._clQ || {}; const k = rep.site_id; const run = () => this._syncChecklist(rep);
    const p = (this._clQ[k] || Promise.resolve()).then(run, run); this._clQ[k] = p.catch(() => {}); return p;
  },
  async _syncChecklist(rep) {
    const cl = this.checklistOf(rep.site_id); if (!cl || cl.id === rep.id) return;
    const sigOf = secs => JSON.stringify((secs || []).map(x => [x.template, x.unit || '', x.mode === 'table' ? (x.rows || []).map(r => [r.k, ...this.identCols(x).map(c => r[c.key] ?? '')]) : x.fields || {}]));
    this._clSig = this._clSig || {}; const sig = sigOf(rep.sections) + JSON.stringify((rep.header || {}).cl_removed || {}); if (this._clSig[rep.id] === sig) return; this._clSig[rep.id] = sig;
    const secs = clone(cl.sections || []); const log = []; const removed = (rep.header || {}).cl_removed || {}; const who = this.me().name; const no = rep.report_no || '';
    for (const rs of rep.sections || []) {
      if (rs.mode !== 'table' && rs.mode !== 'checklist') continue;
      let cs = secs.find(x => x.template === rs.template && (x.unit || '') === (rs.unit || '') && x.title === rs.title) || secs.find(x => x.template === rs.template && (x.unit || '') === (rs.unit || ''));
      if (!cs) { const n = clone(rs); n.key = Math.random().toString(36).slice(2, 12); n.comments = ''; n.corrective = '';
        if (n.mode === 'table') { const cols = this.identCols(n).map(c => c.key); n.rows = (n.rows || []).map(r => { const o = { k: r.k }; cols.forEach(c => { if (r[c] != null && r[c] !== '') o[c] = r[c]; }); return o; }); }
        if (n.mode === 'checklist') n.answers = {}; secs.push(n); log.push({ sec: rs.title || '', item: rs.title || '', change: 'New system added on site' }); continue; }
      if (rs.mode === 'checklist') { const f = rs.fields || {}; cs.fields = cs.fields || {}; const ch = Object.keys(f).filter(k => String(f[k] ?? '') !== String(cs.fields[k] ?? '')); if (ch.length) { ch.forEach(k => { cs.fields[k] = f[k]; }); log.push({ sec: rs.title || '', item: rs.unit || rs.title || '', change: 'Details: ' + ch.join(', ') }); } continue; }
      const rc = numCol(rs); if (rc && !numCol(cs)) cs.def.columns = [clone(rc), ...(cs.def.columns || [])];
      const cols = this.identCols(rs); const nc = numCol(cs); cs.rows = cs.rows || [];
      for (const rr of rs.rows || []) {
        let cr = cs.rows.find(x => x.k === rr.k) || (nc && rr[nc.key] ? cs.rows.find(x => numKey(x[nc.key]) === numKey(rr[nc.key])) : null);
        if (!cr) { const o = { k: rr.k }; cols.forEach(c => { if (rr[c.key] != null && rr[c.key] !== '') o[c.key] = rr[c.key]; }); cs.rows.push(o); log.push({ sec: rs.title || '', item: this.itemLabel(rs, rr), change: 'Added' }); continue; }
        const ch = cols.filter(c => String(cr[c.key] ?? '') !== String(rr[c.key] ?? '') && !(rr[c.key] == null || rr[c.key] === '') ).map(c => { const t = `${c.short || c.label}: ${cr[c.key] || '–'} → ${rr[c.key]}`; cr[c.key] = rr[c.key]; return t; });
        if (ch.length) log.push({ sec: rs.title || '', item: this.itemLabel(rs, rr), change: ch.join(' · ') });
      }
      for (const [k, v] of Object.entries(removed)) { const why = typeof v === 'string' ? v : (v && v.why) || ''; const no = v && typeof v === 'object' ? v.no : '';
        if ((rs.rows || []).some(x => x.k === k)) continue; // put back after removing: keep it
        const i = cs.rows.findIndex(x => x.k === k || (nc && no && numKey(x[nc.key]) === numKey(no))); if (i >= 0) { const gone = cs.rows.splice(i, 1)[0]; log.push({ sec: rs.title || '', item: this.itemLabel(cs, gone), change: 'Removed' + (why ? ' – ' + why : '') }); } }
    }
    if (!log.length) return;
    const entries = log.map(x => ({ ...x, at: nowSql(), by: who, report: no }));
    const build = (cur, mg) => ({ ...cur, header: mg.header, sections: mg.sections, version: (cur.version || 0) + 1, updated_by_name: who, updated_at: nowSql(), changes: [...(cur.changes || []), ...entries].slice(-400) });
    if (CLOUD) { const base = clone({ header: cl.header, sections: cl.sections }); const saved = await DF.Cloud.mergeSave(cl.id, base, { header: cl.header, sections: secs }, build); const now = mem.reports.get(cl.id); if (!now || (now.version || 0) <= (saved.version || 0)) mem.reports.set(cl.id, { ...saved, _t: cl._t }); }
    else await put('reports', build(cl, { header: cl.header, sections: secs }));
    if (DF.onChecklistSynced) DF.onChecklistSynced(entries.length, cl);
  },
  // an app update can improve a built-in checklist (its definition carries a 'rev'); sections copied from an older
  // checklist get the new layout, and the values they had are carried over. Returns true when something changed.
  upDefs(sections) {
    let changed = false;
    for (const n of sections || []) {
      const cands = [all('templates').find(x => x.key === n.template && x.definition), ((window.DF && DF.state && DF.state.templates) || []).find(x => x.key === n.template && x.definition)].filter(Boolean); // 3.23: also the app's current built-in template (cloud mode)
      const t = cands.sort((a, b) => ((b.definition.rev || 0) - (a.definition.rev || 0)))[0]; if (!t) continue; const nd = t.definition;
      if ((nd.rev || 0) <= ((n.def || {}).rev || 0)) continue;
      const oldTitle = (n.def || {}).title;
      if (n.mode === 'checklist') { const f = n.fields = n.fields || {};
        if (n.template === 'fire_alarm') { if (!f.panel_location && f.area) f.panel_location = f.area; if (f.panel_type === 'Stand-alone Panel') f.panel_type = 'Main Panel'; }
        const keep = new Set((nd.fields || []).map(x => x.key)); Object.keys(f).forEach(k => { if (!keep.has(k)) delete f[k]; }); }
      if (n.mode === 'table') { const now = new Set((nd.columns || []).map(c => c.key)); const gone = ((n.def || {}).columns || []).map(c => c.key).filter(k => !now.has(k)); // only the removed columns are dropped
        n.rows = (n.rows || []).map(r => { const o = { ...r }; gone.forEach(k => delete o[k]); return o; }); }
      n.def = clone(nd); if (!n.title || n.title === oldTitle) n.title = nd.title; changed = true;
    }
    return changed;
  },
  repeatSections(sections, keep) {
    const out = clone(sections); this.upDefs(out);
    return out.map(n => { n.key = Math.random().toString(36).slice(2, 12);
      if (!keep) { n.comments = ''; n.corrective = ''; if (n.mode === 'table') n.rows = (n.rows || []).map(row => { const o = { k: row.k }; (n.def.columns || []).forEach(c => { if ((c.type === 'code' || c.registry || ['floor', 'location', 'level', 'qty', 'delay', 'kind', 'valve_pos', 'mounting'].includes(c.key)) && row[c.key] != null) o[c.key] = row[c.key]; }); return o; });
        if (n.mode === 'checklist') n.answers = {}; if (n.mode === 'form') { n.values = {}; n.lines = {}; n.answers = {}; } }
      return n; });
  },
  async setStatus(id, act, body) {
    if ((mem.reports.get(id) || {}).type === 'checklist') err('A site checklist is not submitted. Start a report from it.');
    if (CLOUD && act !== 'submit' && !this.me().perms.includes('reports.approve')) err('Only the administrator can approve or return reports', 403);
    const r = mem.reports.get(id); const to = { submit: 'submitted', approve: 'approved', return: 'draft' }[act];
    if (r && r._own && act === 'submit') err('Only the lead (' + ((r.team || {}).lead_name || 'report owner') + ') submits a team report. Tap “Finish my part” when you are done.', 403);
    const again = act === 'submit' && r.type !== 'ppm' && r.status === 'submitted' && r.correcting; // generated again after a correction
    if (act === 'submit' && r.status !== 'draft' && !again) err('This report was already sent');
    const n = { ...r, ...(act === 'submit' ? { submitted_once: true, submitted_at: again ? r.submitted_at || nowSql() : nowSql(), correcting: false, ...(again ? { corrected_at: nowSql() } : {}) } : {}), status: to, updated_at: nowSql(), approved_by_name: act === 'approve' ? this.me().name : act === 'return' ? null : r.approved_by_name, approved_at: act === 'approve' ? nowSql() : r.approved_at };
    await put('reports', n); await this.snapshot(n, { submit: 'submitted', approve: 'approved', return: 'returned' }[act], clean(body.note)); this.log(act + '_report', 'report', id, n.report_no);
    if (CLOUD && window.DF_OPEN) { if (act === 'submit') { if (n.type === 'ppm') DF.Cloud.queue(n).catch(e => console.warn('queue', e)); DF.Cloud.submitted(n, again); } else DF.Cloud.unqueue(id); } // supervisor's Approvals list
    return this.getReport(id);
  },
  async getReport(id, opt = {}) { // opt.light: after a save – the version history is not fetched (it waited behind the uploads)
    const r = mem.reports.get(id); if (!r || r.deleted) err('Report not found', 404);
    const s = mem.sites.get(r.site_id) || {}; const atts = all('attachments').filter(a => a.report_id === id).sort((a, b) => a.id - b.id);
    for (const a of atts) a.url = await attUrl(a);
    return { ...clone(r), site_name: s.name || r.site_name, site_name_ar: s.name_ar || null, site_address: s.address, site_city: s.city, client_name: (mem.clients.get(r.client_id) || {}).name || r.client_name || null, client_name_ar: (mem.clients.get(r.client_id) || {}).name_ar || null,
      attachments: atts.map(a => ({ ...a })), history: opt.light ? [] : (CLOUD ? await DF.Cloud.history(id).catch(() => []) : all('history')).filter(h => h.report_id === id).sort((a, b) => b.id - a.id).map(({ snapshot, ...h }) => h), shares: [],
      can: CLOUD ? (() => { const pm = this.me().perms; const ap = pm.includes('reports.approve'); const locked = window.DF_OPEN && ((r.status === 'approved' && !ap) // approved by the supervisor: locked
          || (r.status === 'submitted' && r.type !== 'ppm' && !r.correcting)); // Emergency / Installation / Repair after Generate: locked until 'Correct'
        if (r._own) { const fin = !!(r.team && (r.team.done || {})[myUid()]); return { edit: r.status === 'draft' && !fin, approve: false, delete: false, share: false, member: true, finished: fin }; } // someone else's team report
        return { edit: !locked, approve: ap, delete: pm.includes('reports.delete') && !locked && !(r._t && r.type === 'checklist' && !ap), share: true, lead: !!r.team }; })() : { edit: true, approve: true, delete: true, share: true } };
  },
  async addPhotos(id, fd) {
    const out = [];
    const rep = mem.reports.get(id) || {}; const team = rep.team && rep.team_uids ? rep.team_uids : null;
    for (const f of fd.getAll('files')) { const aid = nextId('attachments');
      await putBlob(aid, f, team);
      const a = { id: aid, report_id: id, equipment_code: fd.get('equipment_code') || null, section_key: fd.get('section_key') || null, row_key: fd.get('row_key') || null, filename: f.name, original_name: f.name, mime: f.type || 'image/jpeg', size: f.size, description: fd.get('description') || null, created_at: nowSql(), ...(team ? { team_uids: team, by: this.me().name, _t: 1 } : {}) };
      await put('attachments', a); urls.set(aid, URL.createObjectURL(f)); out.push({ ...a, url: urls.get(aid) }); }
    return out;
  },
  // 3.15: "Not completed" – every report started and not yet submitted, with how far it is
  progressOf(r) { let n = 0, d = 0;
    for (const sec of r.sections || []) { const t = DF.tpl ? DF.tpl(sec.template) : null; const cols = ((t && t.columns) || []).filter(c => c.type === 'check').map(c => c.key);
      for (const row of sec.rows || []) { n++; if (cols.length ? cols.some(k => row[k]) : Object.values(row).some(v => v === 'OK' || v === 'NO' || v === 'NA')) d++; } }
    return n ? Math.round(d / n * 100) : 0; },
  notDoneRow(r) { const site = mem.sites.get(r.site_id) || {}; const t = r.team || null; const me = myUid();
    return { id: r.id, report_no: r.report_no, dfs: (r.header || {}).dfs || '', dfs_wait: !!((r.header || {}).dfs_need && !(r.header || {}).dfs), ppm_no: r.type === 'ppm' && DF.repNo ? DF.repNo(r) : '', type: r.type, title: r.title, status: r.status, site_name: site.name || r.site_name || '', site_name_ar: site.name_ar || r.site_name_ar || '',
      created_at: r.created_at, updated_at: r.updated_at, inspection_date: r.inspection_date, created_by_name: r.created_by_name || '', progress: this.progressOf(r),
      team: t ? { lead: t.lead_name || '', members: (t.members || []).map(x => x.name), lead_me: !r._own } : null, mine: !r._own,
      finished: !!(t && t.done && t.done[me]), deleted_at: r.deleted_at || null }; },
  notDone() {
    const me = myUid();
    return all('reports').filter(r => !r.deleted && r.type !== 'checklist' && r.status === 'draft' && !(r._own && r.team && r.team.done && r.team.done[me]))
      .map(r => this.notDoneRow(r)).sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  },
  notDoneBin() {
    const limit = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 19).replace('T', ' ');
    return all('reports').filter(r => r.deleted && r.status === 'draft' && r.type !== 'checklist' && !r._own && (r.deleted_at || '') >= limit)
      .map(r => this.notDoneRow(r)).sort((a, b) => (b.deleted_at || '').localeCompare(a.deleted_at || ''));
  },
  listReports(q) {
    const s = (q.q || '').toLowerCase();
    // Service Reports folder: every visit that has a Service Report (the client-signed page), whatever the report type
    const hasSvc = r => { if (r.type === 'service') return true; const v = (r.header || {}).service; return !!(v && Object.keys(v).length) && !DF.isSimple(r); };
    const svc = q.type === 'service';
    let rows = all('reports').filter(r => !r.deleted && r.type !== 'checklist').map(r => ({ ...r, site_name: (mem.sites.get(r.site_id) || {}).name, client_name: (mem.clients.get(r.client_id) || {}).name }))
      .filter(r => (svc ? hasSvc(r) : (!q.type || r.type === q.type)) && (!q.status || (q.status === 'pending' ? r.status !== 'approved' : r.status === q.status)) && (!q.site_id || r.site_id === +q.site_id)
        && (!q.from || (r.inspection_date || '') >= q.from) && (!q.to || (r.inspection_date || '') <= q.to) && (!q.category || (',' + r.categories + ',').includes(',' + q.category + ','))
        && (!s || (([r.report_no, r.site_name, r.client_name, r.title, (r.header || {}).dfs, DF.repNo ? DF.repNo(r) : ''].join(' ').toLowerCase()) + ' ' + String((r.header || {}).dfs || '').replace(/\s+/g, '').toLowerCase()).includes(s.trim()))) // 3.25: DFS number and the PPM name can be searched
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    const off = +q.offset || 0, lim = +q.limit || 50;
    return { total: rows.length, rows: rows.slice(off, off + lim).map(({ header, sections, defects, ...r }) => ({ ...r, svc_client: (((header || {}).service || {}).client || {}).name || '', svc_signed: !!((((header || {}).service || {}).client || {}).img) })) };
  },
  dashboard(q) {
    const rs = all('reports').filter(r => !r.deleted && r.type !== 'checklist' && (!q.from || (r.inspection_date || '') >= q.from) && (!q.to || (r.inspection_date || '') <= q.to));
    const byType = { ppm: 0, emergency: 0, installation: 0, repair: 0 }, byStatus = { draft: 0, submitted: 0, approved: 0 };
    rs.forEach(r => { byType[r.type]++; byStatus[r.status]++; });
    const mm = {}; rs.forEach(r => { if (!r.inspection_date) return; const k = r.inspection_date.slice(0, 7) + '|' + r.type; mm[k] = (mm[k] || 0) + 1; });
    const monthly = Object.entries(mm).map(([k, c]) => { const [m, type] = k.split('|'); return { m, type, c }; });
    const site = id => (mem.sites.get(id) || {}).name;
    const recent = [...rs].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 8).map(r => ({ id: r.id, report_no: r.report_no, type: r.type, status: r.status, inspection_date: r.inspection_date, site_name: site(r.site_id), defects_count: r.defects_count, updated_at: r.updated_at, created_by_name: r.created_by_name }));
    const latest = {}; rs.filter(r => r.type === 'ppm').forEach(r => { const c = latest[r.site_id]; if (!c || (r.inspection_date || '') > (c.inspection_date || '') || (r.inspection_date === c.inspection_date && r.id > c.id)) latest[r.site_id] = r; });
    const deficiencies = []; Object.values(latest).forEach(r => (r.defects || []).forEach(d => deficiencies.push({ ...d, report_id: r.id, report_no: r.report_no, site_name: site(r.site_id), date: r.inspection_date })));
    return { byType, byStatus, total: rs.length, monthly, recent, deficiencies: deficiencies.slice(0, 100), deficiencyCount: deficiencies.length,
      activities: all('activity').sort((a, b) => b.id - a.id).slice(0, 12), counts: { sites: mem.sites.size, equipment: all('equipment').filter(e => e.active).length, pendingUsers: 0, resetRequests: 0 } };
  },

  // ---------------- full backup to a file / restore from a file
  async exportAll() {
    const data = { app: 'dfsafety', version: 1, exported_at: new Date().toISOString(), stores: {} };
    STORES.filter(s => s !== 'blobs').forEach(s => { data.stores[s] = all(s); });
    data.blobs = [];
    for (const a of all('attachments')) { const b = await getBlob(a.id); if (b) data.blobs.push({ id: a.id, type: b.type, data: await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }) }); }
    return new Blob([JSON.stringify(data)], { type: 'application/json' });
  },
  // reports saved on this phone by the earlier app ("this phone only"), read without changing them
  async oldPhoneData() {
    try { if (indexedDB.databases) { const dbs = await indexedDB.databases(); if (!dbs.some(d => d.name === 'dfs_local')) return null; } } catch {}
    const db = await new Promise((res, rej) => { let created = false; const q = indexedDB.open('dfs_local'); q.onupgradeneeded = () => { created = true; }; q.onsuccess = () => { if (created) { q.result.close(); indexedDB.deleteDatabase('dfs_local'); res(null); } else res(q.result); }; q.onerror = () => rej(q.error); });
    if (!db) return null;
    const getAll = st => new Promise(r => { try { const q = db.transaction(st, 'readonly').objectStore(st).getAll(); q.onsuccess = () => r(q.result || []); q.onerror = () => r([]); } catch { r([]); } });
    const data = { app: 'dfsafety', version: 1, stores: {}, blobs: [] };
    for (const st of STORES) { if (st === 'blobs') continue; data.stores[st] = await getAll(st); }
    data.blobs = (await getAll('blobs')).map(b => ({ id: b.id, blob: b.blob }));
    db.close();
    const n = (data.stores.reports || []).filter(r => !r.deleted).length;
    return n ? { data, reports: n } : null;
  },
  async importAll(file) {
    const data = file && file.app ? file : JSON.parse(await file.text()); if (data.app !== 'dfsafety') err('This is not a Diamond Falcon backup file');
    if (CLOUD) { // add a phone's reports to the shared cloud (nothing is deleted)
      const off = DF.Cloud.uid(); const USER = /^(user_id|created_by|updated_by|approved_by)$/;
      const shift = o => { const n = { ...o }; for (const k of Object.keys(n)) if ((k === 'id' || k.endsWith('_id')) && !USER.test(k) && typeof n[k] === 'number') n[k] += off; return n; };
      for (const [st, rows] of Object.entries(data.stores)) {
        if (st === 'kv' || st === 'blobs' || !mem[st]) continue;
        for (const r of rows) { if (st === 'templates' && all('templates').some(t => t.key === r.key)) continue; const n = shift(r); if (st === 'history') await DF.Cloud.put('history', n); else await put(st, n); }
      }
      for (const b of data.blobs || []) { const blob = b.blob || await (await fetch(b.data)).blob(); await putBlob(b.id + off, blob).catch(() => {}); }
      return;
    }
    for (const s of STORES) { await txp(s, 'readwrite', st => st.clear()); mem[s].clear(); }
    for (const [s, rows] of Object.entries(data.stores)) for (const r of rows) await put(s, r);
    for (const b of data.blobs || []) { const blob = await (await fetch(b.data)).blob(); await txp('blobs', 'readwrite', st => st.put({ id: b.id, blob })); }
    urls.clear();
  },
};
})();
