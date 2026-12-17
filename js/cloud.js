/* Diamond Falcon FSMS — Google Firebase cloud mode (free Spark plan).
   Technicians sign in with email + password; all phones share one Firestore database, so the same
   report can be opened and filled on several phones at once. The on-phone engine (local.js) does the
   work; this file stores its records in Firestore instead of the phone, and keeps them in sync live. */
(function () {
'use strict';
if (!window.DF_CLOUD) return;
const DF = window.DF;
const COLLS = ['kv', 'clients', 'sites', 'equipment', 'templates', 'reports', 'attachments', 'activity', 'members', 'presence', ...(window.DF_OPEN ? ['notices'] : [])];
let app, auth, db, user = null, member = null, mem = null;
const clean = o => JSON.parse(JSON.stringify(o));
const idOf = s => (/^\d+$/.test(s) ? +s : s);
// Open website: anyone can create an account, and each account has its own private workspace (users/<uid>/…)
const OPEN = !!window.DF_OPEN; const OTP_DAYS = 30;
const col = c => (OPEN ? db.collection('users').doc(user.uid).collection(c) : db.collection(c));
// the company's supervisor (main administrator); more supervisors can be added from the app (collection supervisors/)
const SUP_EMAIL = 'diamondfalconforsafety@gmail.com';
const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

// ---- safety copy on this device: every change is kept here until the cloud confirms it received it,
// and sent again at the next start if the app was closed, signed out or restarted before that
const Pend = {
  db: null,
  open() { if (this.db) return this.db; this.db = new Promise((res, rej) => { const q = indexedDB.open('dfs_pending', 1); q.onupgradeneeded = () => q.result.createObjectStore('p', { keyPath: 'k' }); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); return this.db; },
  async tx(mode, fn) { const d = await this.open(); return new Promise((res, rej) => { const t = d.transaction('p', mode); const r = fn(t.objectStore('p')); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); }); },
  key: (c, id) => user.uid + '|' + c + '|' + id,
  async add(c, id, data) { const e = { k: Pend.key(c, id), uid: user.uid, c, id: String(id), data, at: Date.now() + Math.random() }; try { await this.tx('readwrite', s => s.put(e)); } catch (x) { console.warn('pending', x);
      // the phone could not keep its safety copy (storage full or blocked): say so at once, the cloud copy is still tried
      if (!Pend._warned && DF.toast) { Pend._warned = true; setTimeout(() => { Pend._warned = false; }, 60000); DF.toast('This phone\'s storage is full – free some space so work is kept safely when there is no internet', 'err', 10000); } }
    Pend.changed(); return e.at; },
  async done(c, id, at) { try { const d = await this.open(); await new Promise(res => { const t = d.transaction('p', 'readwrite'); const st = t.objectStore('p'); const g = st.get(Pend.key(c, id)); g.onsuccess = () => { if (g.result && g.result.at === at) st.delete(Pend.key(c, id)); }; t.oncomplete = res; t.onerror = res; }); } catch {} Pend.changed(); },
  async mine() { try { const all = await this.tx('readonly', s => s.getAll()); return (all || []).filter(e => e.uid === user.uid); } catch { return []; } },
  async count() { return (await this.mine()).length; },
  changed() { clearTimeout(Pend._t); Pend._t = setTimeout(async () => { const n = user ? await Pend.count() : 0; C.pending = n; if (DF.onPendingChange) DF.onPendingChange(n); }, 300); },
};
// write to the cloud: saved on the phone at once (works offline), confirmed later; a refusal is reported, never silent
// two phones of the same account saving the same report at the same moment: whichever write reached the server last
// would hide the other phone's change. For 2 minutes after a save, if the server copy no longer contains this phone's
// change, merge both and save again (at most 3 times per save, so two phones can never loop).
const recent = new Map();
function reconcile(id, cur) {
  const r = recent.get(id); if (!r) return;
  if (Date.now() - r.at > 120000 || r.n >= 3) { recent.delete(id); return; }
  try {
    const sv = { header: cur.header, sections: cur.sections };
    // the other phone's changes on top of mine (the other phone wins where both changed the same cell), in the server's order
    const both = DFMerge.mergeReport(sv, sv, DFMerge.mergeReport(r.mine, r.base, sv));
    if (DFMerge.same(both, sv)) return; // my change is already there
    const merged = both;
    if (cur.status === 'approved') { recent.delete(id); return; }
    r.n++; const next = clean(r.build(cur, merged)); mem.reports.set(id, next); send('reports', id, next);
    if (DF.onCloudChange) DF.onCloudChange('reports');
  } catch (e) { console.warn('reconcile', e); recent.delete(id); }
}
function send(c, id, data) {
  const ref = col(c).doc(String(id)); const ready = Pend.add(c, id, data);
  const pr = ready.then(at => ref.set(data).then(() => Pend.done(c, id, at), e => { console.warn('save', c, id, e);
    const why = String(e && (e.code || e.message));
    // refused by the database rules (e.g. an approved report): it can never be sent, so drop it and say so
    if (/permission/i.test(why)) { Pend.done(c, id, at); if (DF.toast) DF.toast('Could not save to the cloud: ' + (e.message || e.code), 'err', 8000); }
    // any other refusal (too large, invalid): keep the copy on this phone – never thrown away – and say so
    else if (/invalid|exceed|too large/i.test(why) && DF.toast) DF.toast('The cloud refused this save (' + (e.message || e.code) + '). It is kept on this phone – please tell the administrator.', 'err', 10000); }));
  return pr;
}
const C = DF.Cloud = {
  config() { if (OPEN) return window.DF_FB_CONFIG || null; try { return JSON.parse(localStorage.getItem('dfs_fb') || 'null') || window.DF_FB_CONFIG || null; } catch { return window.DF_FB_CONFIG || null; } },
  start() {
    if (app) return;
    const cfg = C.config(); if (!cfg) throw new Error('Firebase is not configured');
    app = firebase.initializeApp(cfg); auth = firebase.auth(); db = firebase.firestore();
    if (cfg.emulator) { auth.useEmulator('http://' + cfg.emulator + ':9099'); db.useEmulator(cfg.emulator, 8080); }
    db.enablePersistence({ synchronizeTabs: true }).catch(() => {}); // works offline, syncs when back online
    // ask the browser / phone to keep this app's saved data even when storage runs low (no automatic clearing)
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch {}
  },
  currentUser() { C.start(); return new Promise(res => { const off = auth.onAuthStateChanged(u => { off(); res(u); }); }); },
  async signIn(email, password) { C.start(); await auth.signInWithEmailAndPassword(email.trim(), password); },
  async signOut() { C.start(); await auth.signOut(); },
  async resetPassword(email) { C.start(); await auth.sendPasswordResetEmail(email.trim()); },
  // email code: step 1 checks the password and emails a code; step 2 exchanges the code for a sign-in pass
  async otp(action, data) {
    let r; try { r = await fetch(window.DF_OTP_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, ...data }) }); }
    catch { throw Object.assign(new Error('The code service is not reachable – check the internet and try again'), { code: 'network' }); }
    if (!r.ok) throw Object.assign(new Error('The code service is not reachable – check the internet and try again'), { code: 'network' });
    return r.json();
  },
  async signInWithPass(token) { C.start(); await auth.signInWithCustomToken(token); },
  async signUp(name, email, password) {
    C.start(); const cred = await auth.createUserWithEmailAndPassword(email.trim(), password);
    try { await cred.user.updateProfile({ displayName: name.trim() }); } catch {}
    try { localStorage.setItem('dfs_newname', name.trim()); } catch {}
  },
  // load every shared collection into the app's memory and keep it updated live
  async init(memRef) {
    mem = memRef; C.start(); user = await C.currentUser();
    if (!user) { const e = new Error('Please sign in'); e.auth = true; throw e; }
    if (OPEN && window.DF_OTP_URL) { // email-code sign-in: only a session opened with a code (claim otp) and less than 30 days old
      const key = 'dfs_otp_' + user.uid; let ok = false, net = false;
      try { const r = await user.getIdTokenResult(); ok = r.claims.otp === true && (Date.now() / 1000 - (+r.claims.auth_time || 0)) < OTP_DAYS * 86400; if (ok) try { localStorage.setItem(key, String(+r.claims.auth_time)); } catch {} }
      catch (e) { net = !navigator.onLine || /network/i.test(String(e && (e.code || e.message))); }
      if (!ok && net) { // no internet: keep working if this phone confirmed the email code within the last 30 days
        let t = 0; try { t = +localStorage.getItem(key) || 0; } catch {}
        ok = t > 0 && (Date.now() / 1000 - t) < OTP_DAYS * 86400;
      }
      if (!ok) { await auth.signOut(); user = null; const e = new Error('Please sign in'); e.auth = true; throw e; }
    }
    await C.ensureMember();
    await Promise.all(COLLS.map(c => new Promise((res, rej) => {
      let first = true, asked = false;
      let q = col(c); if (c === 'activity') q = q.orderBy('id', 'desc').limit(300);
      const t = setTimeout(() => { if (first) { first = false; res(); } }, 12000);
      q.onSnapshot(snap => {
        snap.docChanges().forEach(ch => { const id = idOf(ch.doc.id); if (ch.type === 'removed') mem[c].delete(id); else { mem[c].set(id, ch.doc.data()); if (c === 'reports' && !ch.doc.metadata.hasPendingWrites) reconcile(id, ch.doc.data()); } });
        if (first && snap.empty && snap.metadata.fromCache && navigator.onLine) { // wait for the server copy on a new phone
          // an empty list gets no second event from the server, so ask the server once instead of waiting 12 seconds
          if (!asked) { asked = true; q.get({ source: 'server' }).then(s => { if (first && s.empty) { first = false; clearTimeout(t); res(); } }).catch(() => {}); }
          return;
        }
        if (first) { first = false; clearTimeout(t); res(); } else if (DF.onCloudChange) DF.onCloudChange(c);
      }, e => { if (first) { first = false; rej(e); } else console.warn(c, e); });
    })));
    member = mem.members.get(user.uid);
    await C.resendPending();
    if (OPEN) await C.afterOpenInit();
  },
  // open website: am I a supervisor? + my entry in the supervisor's user list + reports already waiting for approval
  async afterOpenInit() {
    C.sup = (user.email || '').toLowerCase() === SUP_EMAIL;
    if (!C.sup) { try { C.sup = (await db.collection('supervisors').doc(user.uid).get()).exists; } catch { C.sup = false; } }
    // Report File account (accountant): reads every submitted report, prints / sends them, changes nothing
    C.filer = false; if (!C.sup) { try { C.filer = (await db.collection('filers').doc(user.uid).get()).exists; } catch { C.filer = false; } }
    const reps = [...mem.reports.values()].filter(r => !r.deleted && r.type !== 'checklist');
    C.peopleStats(true);
    C.syncQueue(reps).catch(e => console.warn('queue sync', e));
  },
  // my line in the supervisor's user list (written only when the numbers change)
  peopleStats(force) {
    const reps = [...mem.reports.values()].filter(r => !r.deleted && r.type !== 'checklist');
    const v = { uid: user.uid, email: user.email, name: C.me().name, reports: reps.length, waiting: reps.filter(r => r.status === 'submitted' && r.type === 'ppm').length, approved: reps.filter(r => r.status === 'approved').length };
    const k = JSON.stringify(v); if (!force && k === C._ps) return; C._ps = k;
    db.collection('people').doc(user.uid).set({ ...v, last_seen: nowSql() }, { merge: true }).catch(e => console.warn('people', e));
  },
  // a report submitted for approval appears in the supervisor's Approvals list
  queue(r) {
    const s = mem.sites.get(r.site_id) || {}; const m = C.me();
    return db.collection('queue').doc(user.uid + '_' + r.id).set({ id: user.uid + '_' + r.id, uid: user.uid, report_id: r.id, report_no: (DF.repNo ? DF.repNo({ ...r, site_name: s.name || r.site_name }) : r.report_no) || '', type: r.type, site_name: s.name || '', inspection_date: r.inspection_date || null, defects_count: r.defects_count || 0, tech_name: m.name, tech_email: user.email, submitted_at: nowSql() });
  },
  // every start: my submitted reports are in the Approvals list, and nothing else of mine is
  async syncQueue(reps) {
    const snap = await db.collection('queue').where('uid', '==', user.uid).get();
    const have = new Set(snap.docs.map(d => d.data().report_id)); const sub = new Set(reps.filter(r => r.status === 'submitted' && r.type === 'ppm').map(r => r.id)); // only PPM reports wait for approval
    await Promise.all([...reps.filter(r => sub.has(r.id) && !have.has(r.id)).map(r => C.queue(r)), ...snap.docs.filter(d => !sub.has(d.data().report_id)).map(d => d.ref.delete())]);
  },
  unqueue(id) { return db.collection('queue').doc(user.uid + '_' + id).delete().catch(() => {}); },
  // one line in the event list read by the administrator and the Report File account (submitted / approved / returned)
  feedAdd(kind, ev) { const id = String(C.uid()); return db.collection('feed').doc(id).set(clean({ id, kind, at: nowSql(), ...ev })).catch(e => console.warn('feed', e)); },
  // technician pressed Submit: event for the administrator and Mr. Kamal, and a 'received' notice for the technician himself
  submitted(r, again) {
    const s = mem.sites.get(r.site_id) || {}; const no = (DF.repNo ? DF.repNo({ ...r, site_name: s.name || r.site_name }) : r.report_no) || '';
    C.feedAdd('submit', { uid: user.uid, rid: r.id, report_no: no, type: r.type, site_name: s.name || '', tech_name: C.me().name, by: C.me().name, ...(again ? { again: true } : {}) });
    const nid = C.uid(); col('notices').doc(String(nid)).set({ id: nid, report_id: r.id, report_no: no, type: r.type, act: r.type === 'ppm' ? 'received' : 'final', note: null, by: '', at: nowSql() }).catch(e => console.warn('notice', e));
  },
  // ---- Report File account (accountant): read-only access to every submitted report, two ticks per report
  rf: {
    async filers() { const s = await db.collection('filers').get(); return s.docs.map(d => d.data()); },
    async setFiler(p, on) { const ref = db.collection('filers').doc(p.uid); if (on) await ref.set({ uid: p.uid, email: p.email || '', name: p.name || '', added_by: C.me().name, added_at: nowSql() }); else await ref.delete(); },
    // submitted and approved reports, and reports returned for correction after a submit (never plain drafts)
    async reports(uid) {
      const rc = db.collection('users').doc(uid).collection('reports');
      const [a, b] = await Promise.all([rc.where('status', 'in', ['submitted', 'approved']).get(), rc.where('submitted_once', '==', true).get()]);
      const m = new Map(); [...a.docs, ...b.docs].forEach(d => m.set(d.id, d.data()));
      return [...m.values()].filter(r => !r.deleted && r.type !== 'checklist');
    },
    async library(uid) {
      const [reps, sites, clis] = await Promise.all([C.rf.reports(uid), db.collection('users').doc(uid).collection('sites').get(), db.collection('users').doc(uid).collection('clients').get()]);
      const S = new Map(sites.docs.map(d => [d.data().id, d.data()])), K = new Map(clis.docs.map(d => [d.data().id, d.data()]));
      return reps.map(r => ({ ...r, site_name: (S.get(r.site_id) || {}).name || r.site_name || '', client_name: (K.get(r.client_id) || {}).name || '' }));
    },
    watchFiling(cb, onErr) { return db.collection('filing').onSnapshot(s => cb(new Map(s.docs.map(d => [d.id, d.data()]))), e => { console.warn('filing', e); if (onErr) onErr(e); }); },
    async filing() { const s = await db.collection('filing').get(); return new Map(s.docs.map(d => [d.id, d.data()])); },
    // one click: printed / sent to client (on or off); kept by the phone's database copy when there is no internet
    tick(uid, rid, which, on) {
      const ref = db.collection('filing').doc(uid + '_' + rid);
      return ref.set({ uid, rid, [which]: on ? { by: C.me().name, at: nowSql() } : null, updated_at: nowSql() }, { merge: true });
    },
    watchFeed(cb, onErr) { return db.collection('feed').orderBy('at', 'desc').limit(150).onSnapshot(s => cb(s.docs.map(d => d.data())), e => { console.warn('feed', e); if (onErr) onErr(e); }); },
    async history(uid, rid) { const s = await db.collection('feed').where('uid', '==', uid).where('rid', '==', rid).get(); return s.docs.map(d => d.data()).sort((a, b) => (a.at || '').localeCompare(b.at || '')); },
  },
  _mem: () => mem,
  // changes kept on this phone that the cloud never confirmed: put them back in the app and send them again
  async resendPending() {
    const list = (await Pend.mine()).sort((a, b) => a.at - b.at); if (!list.length) { Pend.changed(); return; }
    for (const e of list) { const id = idOf(e.id); if (e.c !== 'blobs' && mem[e.c]) mem[e.c].set(id, e.data); col(e.c).doc(e.id).set(e.data).then(() => Pend.done(e.c, e.id, e.at), x => { console.warn('resend', x); if (/permission|invalid/i.test(String(x && (x.code || x.message)))) Pend.done(e.c, e.id, e.at); }); }
    Pend.changed(); C._restored = list.filter(e => e.c !== 'blobs').length + list.filter(e => e.c === 'blobs').length;
  },
  pendingCount: () => Pend.count(),
  async seenNotice(id) { await col('notices').doc(String(id)).delete().catch(() => {}); },
  // ---- supervisor: other people's accounts (allowed by the database rules only for supervisors)
  sv: {
    ucol: (uid, c) => db.collection('users').doc(uid).collection(c),
    watchQueue(cb, onErr) { return db.collection('queue').onSnapshot(s => cb(s.docs.map(d => d.data()).sort((a, b) => (a.submitted_at || '').localeCompare(b.submitted_at || ''))), e => { console.warn('queue', e); if (onErr) onErr(e); }); },
    async people() { const s = await db.collection('people').get(); return s.docs.map(d => d.data()).sort((a, b) => (a.name || '').localeCompare(b.name || '')); },
    async supervisors() { const s = await db.collection('supervisors').get(); return [{ uid: '-', email: SUP_EMAIL, name: 'Main administrator', main: true }, ...s.docs.map(d => d.data())]; },
    async setSupervisor(p, on) { const ref = db.collection('supervisors').doc(p.uid); if (on) await ref.set({ uid: p.uid, email: p.email || '', name: p.name || '', added_by: C.me().name, added_at: nowSql() }); else await ref.delete(); },
    // administrator removes a report from the library (kept in the database, marked deleted)
    async remove(uid, id) { await C.sv.ucol(uid, 'reports').doc(String(id)).update({ deleted: 1, deleted_by: (user && user.email) || '', updated_at: new Date().toISOString().slice(0, 19).replace('T', ' ') }); },
    async reports(uid) { const s = await C.sv.ucol(uid, 'reports').get(); return s.docs.map(d => d.data()).filter(r => !r.deleted && r.type !== 'checklist').sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')); },
    // reports of one account with their site and client names (for the report library)
    async library(uid) {
      const [reps, sites, clis] = await Promise.all([C.sv.reports(uid), C.sv.ucol(uid, 'sites').get(), C.sv.ucol(uid, 'clients').get()]);
      const S = new Map(sites.docs.map(d => [d.data().id, d.data()])), K = new Map(clis.docs.map(d => [d.data().id, d.data()]));
      return reps.map(r => ({ ...r, site_name: (S.get(r.site_id) || {}).name || r.site_name || '', client_name: (K.get(r.client_id) || {}).name || '' }));
    },
    async report(uid, id) {
      const d = await C.sv.ucol(uid, 'reports').doc(String(id)).get(); if (!d.exists) return null;
      const r = d.data(); const [site, cli, comp, atts] = await Promise.all([
        r.site_id ? C.sv.ucol(uid, 'sites').doc(String(r.site_id)).get() : null, r.client_id ? C.sv.ucol(uid, 'clients').doc(String(r.client_id)).get() : null,
        C.sv.ucol(uid, 'kv').doc('company').get(), C.sv.ucol(uid, 'attachments').where('report_id', '==', r.id).get()]);
      const s = site && site.exists ? site.data() : {}; const c = (comp.exists && comp.data().value) || {};
      const list = atts.docs.map(x => x.data()).sort((a, b) => a.id - b.id);
      await Promise.all(list.map(async a => { try { const b = await C.sv.ucol(uid, 'blobs').doc(String(a.id)).get(); a.url = b.exists ? b.data().data : ''; } catch { a.url = ''; } }));
      return { ...r, site_name: s.name, site_address: s.address, site_city: s.city, client_name: cli && cli.exists ? cli.data().name : null, attachments: list,
        company: { ...c, logo_url: c.logo_data || 'img/logo.png', logo_file: c.logo_data ? 'custom' : null } };
    },
    // approve or return someone's report: status on the report, a line in its history, a notice for the technician
    async review(uid, id, act, note) {
      const ref = C.sv.ucol(uid, 'reports').doc(String(id)); const d = await ref.get(); if (!d.exists) throw new DF.ApiError('This report was deleted by its owner', 404);
      const r = d.data(); const me = C.me().name; const at = nowSql(); const ok = act === 'approve';
      if (ok && r.status === 'approved') throw new DF.ApiError('This report is already approved', 400);
      const b = db.batch(); const hid = C.uid(), nid = C.uid();
      b.update(ref, { status: ok ? 'approved' : 'draft', approved_by_name: ok ? me : null, approved_at: ok ? at : null, review: { act, note: note || null, by: me, at }, updated_at: at });
      b.set(C.sv.ucol(uid, 'history').doc(String(hid)), { id: hid, report_id: r.id, version: r.version || 1, user_name: me, action: ok ? 'approved' : 'returned', note: note || null, snapshot: clean({ header: r.header || {}, sections: r.sections || [], status: ok ? 'approved' : 'draft' }), created_at: at });
      b.set(C.sv.ucol(uid, 'notices').doc(String(nid)), { id: nid, report_id: r.id, report_no: (DF.repNo ? DF.repNo(r) : r.report_no) || '', type: r.type, act, note: note || null, by: me, at });
      b.delete(db.collection('queue').doc(uid + '_' + r.id));
      const fid = String(C.uid()); let tn = r.created_by_name || ''; try { const q = await db.collection('queue').doc(uid + '_' + r.id).get(); if (q.exists) tn = q.data().tech_name || tn; } catch {}
      b.set(db.collection('feed').doc(fid), clean({ id: fid, kind: ok ? 'approve' : 'return', uid, rid: r.id, report_no: (DF.repNo ? DF.repNo(r) : r.report_no) || '', type: r.type, site_name: r.site_name || '', tech_name: tn, by: me, note: note || null, at }));
      await b.commit();
    },
    dropQueue(qid) { return db.collection('queue').doc(qid).delete().catch(() => {}); },
  },
  async ensureMember() {
    const ref = col('members').doc(user.uid); const snap = await ref.get();
    if (OPEN) { // my own workspace: I am its administrator
      if (snap.exists) { member = snap.data(); return; }
      let nm = ''; try { nm = localStorage.getItem('dfs_newname') || ''; localStorage.removeItem('dfs_newname'); } catch {}
      member = { uid: user.uid, email: user.email, name: nm || user.displayName || user.email.split('@')[0], role: 'admin', active: true, created_at: new Date().toISOString() };
      await ref.set(member); return;
    }
    if (snap.exists) { member = snap.data(); if (member.active === false) { await auth.signOut(); throw new Error('Your account is disabled. Contact the administrator.'); } return; }
    // first person to sign in to a new company database becomes its administrator
    const owner = await col('kv').doc('owner').get();
    if (owner.exists) { await auth.signOut(); throw new Error('This account is not a member of the company. Ask the administrator to add you.'); }
    member = { uid: user.uid, email: user.email, name: user.displayName || user.email.split('@')[0], role: 'admin', active: true, created_at: new Date().toISOString() };
    const b = db.batch(); b.set(ref, member); b.set(col('kv').doc('owner'), { id: 'owner', value: user.uid }); await b.commit();
  },
  me() {
    const m = (mem && mem.members.get(user.uid)) || member || {};
    const admin = m.role === 'admin';
    const approve = OPEN ? !!C.sup : admin; // open website: only supervisors approve
    const perms = ['reports.view_all', 'reports.create', 'reports.edit_own', 'reports.edit_all', 'reports.share', 'equipment.manage', 'sites.manage', ...(approve ? ['reports.approve'] : []), ...(OPEN && C.sup ? ['supervisor'] : []), ...(admin ? ['reports.delete', 'templates.manage', 'settings.manage', 'activity.view', ...(OPEN ? [] : ['members.manage'])] : [])];
    return { id: user.uid, name: m.name || user.email, email: user.email, phone: m.phone || '', job_title: m.job_title || '', role: admin ? 'admin' : 'technician', status: 'active', created_at: m.created_at, perms };
  },
  uid: () => Date.now() * 1000 + Math.floor(Math.random() * 1000),
  put(store, obj) { if (store === 'blobs') return C.putBlob(obj.id, obj.blob); send(store, obj.id, clean(obj)); return Promise.resolve(); }, // never waits for the internet
  del(store, id) { return col(store).doc(String(id)).delete(); },
  // photos are stored inside the database (free plan has no file storage), compressed to stay small
  async shrink(blob, max, q) {
    try { const bmp = await createImageBitmap(blob); const sc = Math.min(1, max / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      return await new Promise(r => c.toBlob(r, 'image/jpeg', q)); } catch { return blob; }
  },
  async putBlob(id, blob) {
    if (/^image\//.test(blob.type || 'image/')) { if (blob.size > 520000) blob = await C.shrink(blob, 1400, 0.72); if (blob.size > 650000) blob = await C.shrink(blob, 1100, 0.6); }
    const data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
    if (data.length > 950000) throw new DF.ApiError('Photo is too large for the free cloud plan. Take it again a little further away.', 400);
    send('blobs', id, { id, type: blob.type, data }); // kept on the phone now, uploaded when online
  },
  async getBlob(id) {
    let d = null; try { d = await col('blobs').doc(String(id)).get(); } catch {}
    let data = d && d.exists ? d.data().data : null;
    if (!data) { const p = (await Pend.mine()).find(e => e.c === 'blobs' && e.id === String(id)); data = p && p.data.data; } // photo taken offline, not uploaded yet
    return data ? (await fetch(data)).blob() : null;
  },
  delBlob(id) { return col('blobs').doc(String(id)).delete(); },
  // sequential report numbers shared by all phones (DF-PPM-2026-0001, 0002, …)
  async nextNo(base) {
    const ref = col('kv').doc('counter_' + base.replace(/[^A-Za-z0-9-]/g, ''));
    try {
      if (!navigator.onLine) throw new Error('offline');
      const n = await db.runTransaction(async t => { const d = await t.get(ref); const v = (d.exists ? d.data().value : 0) + 1; t.set(ref, { id: ref.id, value: v }); return v; });
      return base + String(n).padStart(4, '0');
    } catch { return base + 'T' + String(Date.now()).slice(-6); } // offline: temporary number
  },
  // save my changes on top of the latest copy (other technicians' work is kept)
  async mergeSave(id, base, mine, build) {
    const ref = col('reports').doc(String(id));
    try {
      if (!navigator.onLine) throw new Error('offline');
      // own workspace (open website): only this account writes here – merge on the phone against the latest copy it has
      // (kept up to date live) and save through the safety copy. A server transaction could finish late on a weak signal
      // and overwrite newer work, so it is not used here.
      if (OPEN) throw new Error('local merge');
      // weak signal on site: do not wait more than 8 seconds for the server – and a transaction that gave up never writes later
      let late = false;
      const next = await Promise.race([db.runTransaction(async t => {
        if (late) throw new Error('late');
        const d = await t.get(ref); const cur = d.data(); if (late) throw new Error('late');
        const merged = base ? DFMerge.mergeReport({ header: cur.header, sections: cur.sections }, base, mine) : mine;
        const nx = clean(build(cur, merged)); t.set(ref, nx); return nx;
      }), new Promise((_, rej) => setTimeout(() => { late = true; rej(new Error('slow network')); }, 8000))]);
      return next;
    } catch (e) { // offline or weak signal: saved on the phone (safety copy) and sent when the internet is back
      const cur = mem.reports.get(id); const merged = base ? DFMerge.mergeReport({ header: cur.header, sections: cur.sections }, base, mine) : mine;
      const next = clean(build(cur, merged)); send('reports', id, next); if (base) recent.set(id, { base, mine, build, at: Date.now(), n: 0 }); return next;
    }
  },
  async history(reportId) { const s = await col('history').where('report_id', '==', reportId).get(); return s.docs.map(d => d.data()); },
  async historyDoc(id) { const d = await col('history').doc(String(id)).get(); return d.data(); },
  presence(reportId) {
    const now = Date.now();
    col('presence').doc(`${reportId}_${user.uid}`).set({ id: `${reportId}_${user.uid}`, report_id: reportId, uid: user.uid, name: C.me().name, at: now }).catch(() => {});
    return [...mem.presence.values()].filter(p => p.report_id === reportId && p.uid !== user.uid && now - p.at < 30000).map(p => p.name);
  },
  // ---- team members (administrator)
  members() { return [...mem.members.values()].sort((a, b) => (a.name || '').localeCompare(b.name || '')); },
  async addMember({ name, email, password, role }) {
    if (!name || !email || !password || password.length < 6) throw new DF.ApiError('Name, email and a password of at least 6 characters are required', 400);
    const second = firebase.apps.find(a => a.name === 'second') || firebase.initializeApp(C.config(), 'second'); // creates the login without signing the admin out
    const a2 = second.auth(); if (C.config().emulator && !a2._emu) { a2.useEmulator('http://' + C.config().emulator + ':9099'); a2._emu = true; }
    let cred; try { cred = await a2.createUserWithEmailAndPassword(email.trim(), password); }
    catch (e) { throw new DF.ApiError(e.code === 'auth/email-already-in-use' ? 'This email already has an account' : e.message, 400); }
    const m = { uid: cred.user.uid, email: email.trim(), name: name.trim(), role: role === 'admin' ? 'admin' : 'technician', active: true, created_at: new Date().toISOString() };
    await db.collection('members').doc(m.uid).set(m); await a2.signOut();
    return m;
  },
  async updateMember(uid, patch) { if (uid === user.uid && (patch.active === false || patch.role === 'technician')) throw new DF.ApiError('You cannot change your own role or disable yourself', 400); await col('members').doc(uid).set(patch, { merge: true }); },
  async updateMe(patch) { const m = { ...(mem.members.get(user.uid) || member || {}), ...patch }; mem.members.set(user.uid, m); send('members', user.uid, clean(m)); },
};
})();
