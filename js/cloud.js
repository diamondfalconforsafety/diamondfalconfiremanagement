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
// 3.14 team data: sites, clients, site checklists and team-report photos shared by everyone with checklist access
const TEAM = { sites: 'tsites', clients: 'tclients', reports: 'tchecklists', attachments: 'tatt', blobs: 'tblobs' };
const strip = d => { if (!d || typeof d !== 'object') return d; const o = {}; for (const k of Object.keys(d)) if (k[0] !== '_') o[k] = d[k]; return o; }; // _t, _own, _whoNew, _merge: only on this phone
// 3.14: changes of a shared report / team checklist that are still waiting on this phone (weak signal or no internet).
// A newer copy from the server does not have them yet: they are put back on top of it, so they never disappear from the screen
// (and are not lost by the next save, which is built from the screen).
const pendMerge = new Map(); // report id → { base, mine }
const withMine = (id, data) => { const pm = pendMerge.get(+id); if (!pm || !data || !data.sections) return data;
  try { const mg = DFMerge.mergeReport({ header: data.header, sections: data.sections }, pm.base, pm.mine); return { ...data, header: mg.header, sections: mg.sections }; } catch (e) { return data; } };
// where a record is kept: a team record in the company collection, someone else's team report in his workspace, else my own
const pathOf = (c, id, data) => data && data._own ? `users/${data._own}/${c}/${id}` : data && data._t && TEAM[c] ? `${TEAM[c]}/${id}` : (OPEN ? `users/${user.uid}/${c}/${id}` : `${c}/${id}`);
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
  async add(c, id, data, p) { const e = { k: Pend.key(c, id), uid: user.uid, c, id: String(id), data, p: p || null, at: Date.now() + Math.random() }; try { await this.tx('readwrite', s => s.put(e)); } catch (x) { console.warn('pending', x);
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
  const p = pathOf(c, id, data); const ref = db.doc(p); const out = strip(data); const ready = Pend.add(c, id, data, p);
  const pr = ready.then(at => ref.set(out).then(() => Pend.done(c, id, at), e => { console.warn('save', c, id, e);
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
    if (OPEN) await C.roles();
    mem.inbox = mem.inbox || new Map();
    const teamReady = OPEN ? C.watchTeam() : Promise.resolve();
    await Promise.all(COLLS.map(c => new Promise((res, rej) => {
      let first = true, asked = false;
      let q = col(c); if (c === 'activity') q = q.orderBy('id', 'desc').limit(300);
      const t = setTimeout(() => { if (first) { first = false; res(); } }, 12000);
      q.onSnapshot(snap => {
        snap.docChanges().forEach(ch => { const id = idOf(ch.doc.id); if (ch.type === 'removed') { const o = mem[c].get(id); if (!o || (!o._t && !o._own)) mem[c].delete(id); } else { mem[c].set(id, c === 'reports' ? withMine(id, ch.doc.data()) : ch.doc.data()); if (c === 'reports' && !ch.doc.metadata.hasPendingWrites) reconcile(id, ch.doc.data()); } });
        if (first && snap.empty && snap.metadata.fromCache && navigator.onLine) { // wait for the server copy on a new phone
          // an empty list gets no second event from the server, so ask the server once instead of waiting 12 seconds
          if (!asked) { asked = true; q.get({ source: 'server' }).then(s => { if (first && s.empty) { first = false; clearTimeout(t); res(); } }).catch(() => {}); }
          return;
        }
        if (first) { first = false; clearTimeout(t); res(); } else if (DF.onCloudChange) DF.onCloudChange(c);
      }, e => { if (first) { first = false; rej(e); } else { console.warn(c, e); if (/permission/i.test(String(e && (e.code || e.message)))) C.checkGone(); } });
    })));
    await teamReady;
    member = mem.members.get(user.uid);
    await C.resendPending();
    if (OPEN) await C.afterOpenInit();
  },
  // open website: am I a supervisor? + my entry in the supervisor's user list + reports already waiting for approval
  async afterOpenInit() {
    if (C.sup === undefined) await C.roles();
    if (C.tAccess && DF.Team && DF.Team.migrate) DF.Team.migrate().catch(e => console.warn('team migrate', e));
    const reps = [...mem.reports.values()].filter(r => !r.deleted && r.type !== 'checklist' && !r._own && !r._t);
    C.peopleStats(true);
    C.syncQueue(reps).catch(e => console.warn('queue sync', e));
  },
  // who am I: supervisor (administrator), Report File (accountant), and – 3.14 – team checklist access given by the administrator
  async roles() {
    C.sup = (user.email || '').toLowerCase() === SUP_EMAIL;
    if (!C.sup) { try { C.sup = (await db.collection('supervisors').doc(user.uid).get()).exists; } catch { C.sup = false; } }
    // Report File account (accountant): reads every submitted report, prints / sends them, changes nothing
    C.filer = false; if (!C.sup) { try { C.filer = (await db.collection('filers').doc(user.uid).get()).exists; } catch { C.filer = false; } }
    C.tAccess = false; C.tInfo = null; C.rulesOld = false;
    try { const d = await db.collection('team').doc(user.uid).get(); C.tInfo = d.exists ? d.data() : null; C.tAccess = C.sup || d.exists; }
    catch (e) { C.tAccess = false; if (/permission/i.test(String(e && (e.code || e.message)))) C.rulesOld = true; } // database rules 3.14 not published yet: everyone works as before
    if (C.sup && C.rulesOld) C.tAccess = false;
    // the administrator is in the team list himself, so a technician can invite him into a team report
    if (C.sup && !C.rulesOld && !C.tInfo) db.collection('team').doc(user.uid).set({ uid: user.uid, email: user.email || '', name: C.me().name, sup: true, added_at: nowSql() }).catch(() => {});
  },
  // live copies of the company's team data (only with checklist access), my invitations and the team reports I joined
  // 3.15: this account was deleted by the administrator (or the database refuses it): sign out with a message
  gone(sure) { if (C._gone) return; C._gone = true;
    try { localStorage.setItem('dfs_gone', sure ? 'Your account was deleted by the administrator. You can create a new account with the same email. · تم حذف حسابك من قبل المدير. يمكنك إنشاء حساب جديد بنفس البريد.'
      : 'You are signed out: your account was deleted by the administrator, or your sign-in has ended. Sign in again or create a new account. · تم تسجيل خروجك: حُذف حسابك من قبل المدير أو انتهت جلستك.'); } catch {}
    firebase.auth().signOut().finally(() => location.reload()); },
  // 3.15: ask the database directly whether the administrator deleted this account (the live listener can miss it)
  checkGone() { const u = firebase.auth().currentUser; if (!u || C._gone || C._gChk || !navigator.onLine) return Promise.resolve(); C._gChk = true;
    const cfg = C.config(), pid = firebase.app().options.projectId;
    const base = cfg.emulator ? 'http://' + cfg.emulator + ':8080' : 'https://firestore.googleapis.com';
    return u.getIdToken().then(t => fetch(base + '/v1/projects/' + pid + '/databases/(default)/documents/deleted/' + u.uid, { headers: { Authorization: 'Bearer ' + t } })
      .then(r => { if (r.status === 200) C.gone(true); }),
      e => { if (/user-not-found|user-disabled|user-token-expired|invalid-user-token/.test(String(e && e.code))) C.gone(false); })
      .catch(() => {}).finally(() => { C._gChk = false; }); },
  watchTeam() {
    const tw = [];
    const live = (q, onDocs, label) => new Promise(res => { let first = true; const t = setTimeout(() => { if (first) { first = false; res(); } }, 12000);
      const off = q.onSnapshot(snap => { onDocs(snap); if (first) { first = false; clearTimeout(t); res(); } else if (DF.onCloudChange) DF.onCloudChange(label); },
        e => { console.warn('team', label, e); if (/permission/i.test(String(e && (e.code || e.message)))) C.checkGone(); if (/permission/i.test(String(e && (e.code || e.message))) && label !== 'inbox') { if (label === 'sites') { C.tAccess = false; C.teamErr = e; } } if (first) { first = false; clearTimeout(t); res(); } });
      C._offs.push(off); });
    C._offs = C._offs || [];
    // 3.15: the administrator deleted this account – sign out at once (the database already refuses it)
    if (C._goneOff) { try { C._goneOff(); } catch {} } // kept apart from the team listeners: removing team access must not stop it
    try { C._goneOff = (db.collection('deleted').doc(user.uid).onSnapshot(d => { if (d.exists && !d.metadata.hasPendingWrites) C.gone(true); }, () => C.checkGone())); } catch {}
    if (!C._gTimer) { C._gTimer = setInterval(() => C.checkGone(), 60000);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') C.checkGone(); });
      window.addEventListener('online', () => C.checkGone()); }
    // access given or removed by the administrator while the app is open: applied at once
    if (!C.rulesOld && !C.sup) { const off = db.collection('team').doc(user.uid).onSnapshot(d => {
        if (d.metadata.fromCache) return; C.tInfo = d.exists ? d.data() : null;
        if (!d.exists && C.tAccess) C.revokeTeam();
        else if (d.exists && !C.tAccess) { C.tAccess = true; if (DF.toast) DF.toast(window.DF_LANG !== 'en' ? 'تم منحك صلاحية قوائم الفريق – جاري التحميل…' : 'You now have team checklist access – loading the company sites…', 'ok', 5000); setTimeout(() => { if (!(DF.Editor && DF.Editor.dirty)) location.reload(); }, 2500); }
      }, () => C.checkGone()); C._selfOff = off; }
    if (C.tAccess) for (const [c, tc] of [['sites', 'tsites'], ['clients', 'tclients'], ['reports', 'tchecklists']]) tw.push(live(db.collection(tc), snap => snap.docChanges().forEach(ch => { const id = idOf(ch.doc.id); if (ch.type === 'removed') { if ((mem[c].get(id) || {})._t) mem[c].delete(id); } else mem[c].set(id, { ...(c === 'reports' ? withMine(id, ch.doc.data()) : ch.doc.data()), _t: 1 }); }), c));
    if (!C.rulesOld) {
      tw.push(live(db.collection('tatt').where('team_uids', 'array-contains', user.uid), snap => snap.docChanges().forEach(ch => { const id = idOf(ch.doc.id); if (ch.type === 'removed') mem.attachments.delete(id); else mem.attachments.set(id, { ...ch.doc.data(), _t: 1 }); }), 'attachments'));
      tw.push(live(db.collection('inbox').where('to', '==', user.uid), snap => { snap.docChanges().forEach(ch => { if (ch.type === 'removed') mem.inbox.delete(ch.doc.id); else mem.inbox.set(ch.doc.id, ch.doc.data()); }); C.followJoined(); }, 'inbox'));
    }
    return Promise.all(tw);
  },
  // the administrator removed my team access: the company's sites, clients and checklists disappear from this phone at once
  revokeTeam() {
    C.checkGone(); C.tAccess = false; (C._offs || []).forEach(f => { try { f(); } catch {} }); C._offs = [];
    for (const c of ['sites', 'clients', 'reports', 'attachments']) for (const [id, o] of [...mem[c].entries()]) if (o && o._t) mem[c].delete(id);
    if (DF.toast) DF.toast(window.DF_LANG !== 'en' ? 'أزال المدير صلاحية قوائم الفريق – مواقع الشركة لم تعد ظاهرة' : 'The administrator removed your team checklist access – the company sites are hidden', 'warn', 8000);
    if (DF.loadRef) DF.loadRef(true).then(() => { if (!(DF.Editor && DF.Editor.dirty)) DF.render(); }).catch(() => {});
  },
  // team reports of other leads that I joined: a live copy of each (the lead's own report – not a copy)
  followJoined() {
    C._joined = C._joined || new Map();
    for (const inv of mem.inbox.values()) {
      if (inv.kind !== 'invite' || !inv.accepted || C._joined.has(inv.rid)) continue;
      const rid = idOf(String(inv.rid)), lead = inv.from;
      const off = db.collection('users').doc(lead).collection('reports').doc(String(rid)).onSnapshot(d => {
        if (!d.exists || d.data().deleted) { mem.reports.delete(rid); } else mem.reports.set(rid, { ...withMine(rid, d.data()), _own: lead });
        if (DF.onCloudChange) DF.onCloudChange('reports');
      }, e => { console.warn('joined', rid, e); mem.reports.delete(rid); });
      C._joined.set(inv.rid, off);
    }
  },
  // ---- 3.14 team helpers (used by team.js)
  team: {
    // 3.14: people added to a team report later also see the photos taken before they joined (and people taken out no longer do)
    async retagPhotos(rid, uids) {
      const s = await db.collection('tatt').where('team_uids', 'array-contains', user.uid).where('report_id', '==', +rid).get();
      await Promise.all(s.docs.map(d => Promise.all([d.ref.update({ team_uids: uids }).catch(e => console.warn('tatt', d.id, e)),
        db.collection('tblobs').doc(d.id).update({ team_uids: uids }).catch(e => console.warn('tblobs', d.id, e))]))); // one by one: a picture still uploading is not blocked
      s.docs.forEach(d => { const a = mem.attachments.get(idOf(d.id)); if (a) a.team_uids = uids; });
      return s.docs.length;
    },
    db: () => db,
    me: () => ({ uid: user.uid, name: C.me().name, email: user.email }),
    async access() { const s = await db.collection('team').get(); return s.docs.map(d => d.data()); },
    async setAccess(p, on, extra) { const ref = db.collection('team').doc(p.uid); if (on) await ref.set({ uid: p.uid, email: p.email || '', name: p.name || '', added_by: C.me().name, added_at: nowSql(), ...(extra || {}) }, { merge: true }); else await ref.delete(); },
    async setPref(uid, patch) { await db.collection('team').doc(uid).set(patch, { merge: true }); },
    // a message for one person (invitation to a team report, "finished his part", new team checklist)
    async inbox(to, msg) { const id = String(C.uid()); await db.collection('inbox').doc(id).set(clean({ id, to, from: user.uid, from_name: C.me().name, at: nowSql(), ...msg })); return id; },
    async inboxUpdate(id, patch) { await db.collection('inbox').doc(String(id)).set(patch, { merge: true }); },
    async inboxDel(id) { await db.collection('inbox').doc(String(id)).delete().catch(() => {}); },
    inboxList: () => [...(mem.inbox || new Map()).values()].sort((a, b) => (b.at || '').localeCompare(a.at || '')),
    follow: () => C.followJoined(),
    // a team checklist / site / client: copy one of my own records into the company collection
    async toTeam(c, obj) { const o = { ...obj, _t: 1 }; mem[c].set(o.id, o); await new Promise(r => { send(c, o.id, clean(o)).then(r, r); setTimeout(r, 4000); }); return o; },
    async dropOwn(c, id) { await col(c).doc(String(id)).delete().catch(() => {}); },
    async names(id) { try { const d = await db.collection('tnames').doc(id).get(); return d.exists ? d.data() : null; } catch { return null; } },
    async allNames() { try { const s = await db.collection('tnames').get(); return s.docs.map(d => d.data()); } catch { return []; } },
    async saveName(id, v) { try { await db.collection('tnames').doc(id).set(v); } catch {} },
    async teamAttachments(rid) { try { const s = await db.collection('tatt').where('report_id', '==', rid).get(); return s.docs.map(d => d.data()); } catch { return []; } },
  },
  // my line in the supervisor's user list (written only when the numbers change)
  peopleStats(force) {
    const reps = [...mem.reports.values()].filter(r => !r.deleted && r.type !== 'checklist' && !r._own && !r._t);
    const v = { uid: user.uid, email: user.email, name: C.me().name, created: (member || {}).created_at || null, reports: reps.length, waiting: reps.filter(r => r.status === 'submitted' && r.type === 'ppm').length, approved: reps.filter(r => r.status === 'approved').length };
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
    C.feedAdd('submit', { uid: user.uid, rid: r.id, report_no: no, type: r.type, site_name: s.name || r.site_name || '', tech_name: C.me().name, by: C.me().name, ...((r.header || {}).sched ? { sched: String(r.header.sched) } : {}), ...(again ? { again: true } : {}) });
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
      const S = new Map(sites.docs.map(d => [d.data().id, d.data()])), K = new Map(clis.docs.map(d => [d.data().id, d.data()])); await C.teamNames(S, K);
      return reps.map(r => ({ ...r, site_name: (S.get(r.site_id) || {}).name || r.site_name || '', client_name: (K.get(r.client_id) || {}).name || r.client_name || '' }));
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
  // site and client names from the company's team collections (cached for a minute)
  async teamNames(S, K) {
    if (!C._tn || Date.now() - C._tn.at > 60000) { C._tn = { at: Date.now(), s: [], c: [] }; try { const [a, b] = await Promise.all([db.collection('tsites').get(), db.collection('tclients').get()]); C._tn.s = a.docs.map(d => d.data()); C._tn.c = b.docs.map(d => d.data()); } catch {} }
    C._tn.s.forEach(x => { if (!S.has(x.id)) S.set(x.id, x); }); C._tn.c.forEach(x => { if (!K.has(x.id)) K.set(x.id, x); });
  },
  // changes kept on this phone that the cloud never confirmed: put them back in the app and send them again
  async resendPending() {
    const list = (await Pend.mine()).sort((a, b) => a.at - b.at); if (!list.length) { Pend.changed(); return; }
    const one = e => (e.p ? db.doc(e.p) : col(e.c).doc(e.id)).set(strip(e.data)).then(() => Pend.done(e.c, e.id, e.at), x => { console.warn('resend', x); if (/permission|invalid/i.test(String(x && (x.code || x.message)))) Pend.done(e.c, e.id, e.at); });
    const group = []; // 3.14: small records (equipment register, activity) go up in groups of 400 – a day offline is sent in seconds
    for (const e of list) { const id = idOf(e.id); if (e.data && e.data._merge) { const d = { ...e.data }; pendMerge.set(+id, { base: e.data._merge.base, mine: e.data._merge.mine }); delete d._merge; mem[e.c].set(id, d); continue; } if (e.c !== 'blobs' && mem[e.c]) mem[e.c].set(id, e.data);
      if (e.c === 'equipment' || e.c === 'activity') group.push(e); else one(e); }
    for (let i = 0; i < group.length; i += 400) { const part = group.slice(i, i + 400); const b = db.batch(); part.forEach(e => b.set(e.p ? db.doc(e.p) : col(e.c).doc(e.id), strip(e.data)));
      b.commit().then(() => part.forEach(e => Pend.done(e.c, e.id, e.at)), x => { console.warn('resend group', x); part.forEach(one); }); }
    Pend.changed(); C._restored = list.filter(e => e.c !== 'blobs').length + list.filter(e => e.c === 'blobs').length;
    if (list.some(e => e.data && e.data._merge)) setTimeout(() => C.flushShared(), 500);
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
    // 3.15: the administrator deletes a person's account. The sign-in is removed by the email-code helper (it holds the company key);
    // then the account is listed as deleted (the database locks it out at once) and its access is taken away.
    async deleteAccount(p, opt = {}) {
      if (!p || !p.uid || p.uid === user.uid) throw new Error('You cannot delete your own account');
      if ((p.email || '').toLowerCase() === SUP_EMAIL) throw new Error('The main administrator cannot be deleted');
      const at = new Date().toISOString().slice(0, 19).replace('T', ' ');
      const why = { not_admin: 'Only the administrator can delete accounts', main_admin: 'The main administrator cannot be deleted', not_yourself: 'You cannot delete your own account',
        not_signed_in: 'Please sign in again', missing: 'Missing data' };
      // 1) remove the sign-in first (email-code helper): if that fails, nothing at all has changed and he keeps working
      let r = null;
      try { const idToken = await user.getIdToken(true); r = await C.otp('deleteUser', { idToken, uid: p.uid }); } catch (e) { r = { ok: false, error: 'network', message: e.message }; }
      if (!r || (!r.ok && r.error !== 'no_such_account'))
        throw new Error((r && why[r.error]) || (r && r.error === 'network' ? 'No internet – the account was not deleted. Try again.' : 'The account could not be deleted' + (r && r.error === 'server' ? ' – the email-code helper needs the 3.15 update' : '') + '. Nothing was changed; try again.'));
      // 2) mark the account deleted: the database refuses his old sign-in at once and his open app signs out with a message
      const b = db.batch();
      b.set(db.collection('deleted').doc(p.uid), { uid: p.uid, email: p.email || '', name: p.name || '', at, by: C.me().name || '', reports: opt.keep === false ? 'deleted' : 'kept' });
      b.delete(db.collection('team').doc(p.uid)); b.delete(db.collection('filers').doc(p.uid)); b.delete(db.collection('supervisors').doc(p.uid));
      try { await b.commit(); } catch (e) { throw new Error('His sign-in was removed, but the last step needs internet. Press Delete account again to finish.'); }
      const reps = (await C.sv.ucol(p.uid, 'reports').get()).docs.map(d => d.data()).filter(x => !x.deleted && x.type !== 'checklist');
      const drop = reps.filter(x => opt.keep === false || (opt.keepDrafts === false && x.status === 'draft'));
      for (const x of drop) await C.sv.remove(p.uid, x.id).catch(e => console.warn('remove', x.id, e));
      return { removed: drop.length, kept: reps.length - drop.length };
    },
    async deletedList() { try { const s = await db.collection('deleted').get(); return s.docs.map(d => d.data()).sort((a, b) => (b.at || '').localeCompare(a.at || '')); } catch { return []; } },
    // 3.15: every unfinished report of the company (administrator), and the ones deleted in the last 30 days
    async allDrafts(people) {
      const out = [], bin = [], limit = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 19).replace('T', ' ');
      await Promise.all(people.map(async p => { try {
        const s = await C.sv.ucol(p.uid, 'reports').where('status', '==', 'draft').get();
        for (const d of s.docs) { const r = d.data(); if (r.type === 'checklist') continue; const row = { ...r, _uid: p.uid, _who: p.name || p.email || '' };
          if (!r.deleted) out.push(row); else if ((r.deleted_at || r.updated_at || '') >= limit) bin.push(row); }
      } catch (e) { console.warn('drafts', p.uid, e); } }));
      return { open: out.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')), bin: bin.sort((a, b) => (b.deleted_at || b.updated_at || '').localeCompare(a.deleted_at || a.updated_at || '')) };
    },
    async restore(uid, id) { await C.sv.ucol(uid, 'reports').doc(String(id)).update({ deleted: 0, deleted_by: '', updated_at: new Date().toISOString().slice(0, 19).replace('T', ' ') }); },
    // administrator removes a report from the library (kept in the database, marked deleted)
    async remove(uid, id) { await C.sv.ucol(uid, 'reports').doc(String(id)).update({ deleted: 1, deleted_by: (user && user.email) || '', updated_at: new Date().toISOString().slice(0, 19).replace('T', ' ') }); },
    async reports(uid) { const s = await C.sv.ucol(uid, 'reports').get(); return s.docs.map(d => d.data()).filter(r => !r.deleted && r.type !== 'checklist').sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')); },
    // reports of one account with their site and client names (for the report library)
    async library(uid) {
      const [reps, sites, clis] = await Promise.all([C.sv.reports(uid), C.sv.ucol(uid, 'sites').get(), C.sv.ucol(uid, 'clients').get()]);
      const S = new Map(sites.docs.map(d => [d.data().id, d.data()])), K = new Map(clis.docs.map(d => [d.data().id, d.data()])); await C.teamNames(S, K);
      return reps.map(r => ({ ...r, site_name: (S.get(r.site_id) || {}).name || r.site_name || '', client_name: (K.get(r.client_id) || {}).name || r.client_name || '' }));
    },
    async report(uid, id) {
      const d = await C.sv.ucol(uid, 'reports').doc(String(id)).get(); if (!d.exists) return null;
      const r = d.data(); const [site, cli, comp, atts] = await Promise.all([
        r.site_id ? C.sv.ucol(uid, 'sites').doc(String(r.site_id)).get() : null, r.client_id ? C.sv.ucol(uid, 'clients').doc(String(r.client_id)).get() : null,
        C.sv.ucol(uid, 'kv').doc('company').get(), C.sv.ucol(uid, 'attachments').where('report_id', '==', r.id).get()]);
      const c = (comp.exists && comp.data().value) || {};
      let list = atts.docs.map(x => x.data());
      if (r.team) { try { const ta = await db.collection('tatt').where('report_id', '==', r.id).get(); list = list.concat(ta.docs.map(x => ({ ...x.data(), _t: 1 }))); } catch {} }
      list.sort((a, b) => a.id - b.id);
      await Promise.all(list.map(async a => { try { const b = await (a._t ? db.collection('tblobs') : C.sv.ucol(uid, 'blobs')).doc(String(a.id)).get(); a.url = b.exists ? b.data().data : ''; } catch { a.url = ''; } }));
      // sites and clients moved to the company's team collections (3.14): look there when the account has none
      let sd = site && site.exists ? site.data() : null, cd = cli && cli.exists ? cli.data() : null;
      if (!sd && r.site_id) { try { const t = await db.collection('tsites').doc(String(r.site_id)).get(); if (t.exists) sd = t.data(); } catch {} }
      if (!cd && r.client_id) { try { const t = await db.collection('tclients').doc(String(r.client_id)).get(); if (t.exists) cd = t.data(); } catch {} }
      const s2 = sd || {};
      return { ...r, site_name: s2.name || r.site_name, site_address: s2.address, site_city: s2.city, client_name: cd ? cd.name : (r.client_name || null), attachments: list,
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
  // many records of one collection in one go: each still gets its safety copy on the phone; sent in groups of 400 (one upload each)
  putMany(store, objs) {
    const list = objs.map(o => ({ o: clean(o), p: pathOf(store, o.id, o) }));
    (async () => { const ats = []; for (const x of list) ats.push(await Pend.add(store, x.o.id, x.o, x.p));
      for (let i = 0; i < list.length; i += 400) { const part = list.slice(i, i + 400), pa = ats.slice(i, i + 400); const b = db.batch(); part.forEach(x => b.set(db.doc(x.p), strip(x.o)));
        b.commit().then(() => part.forEach((x, j) => Pend.done(store, x.o.id, pa[j])), e => { console.warn('batch', e); part.forEach(x => send(store, x.o.id, x.o)); }); } })(); // a refused group falls back to one by one
    return Promise.resolve();
  },
  put(store, obj) { if (store === 'blobs') return C.putBlob(obj.id, obj.blob); send(store, obj.id, clean(obj)); return Promise.resolve(); }, // never waits for the internet
  del(store, id, obj) { return db.doc(pathOf(store, id, obj)).delete(); },
  // photos are stored inside the database (free plan has no file storage), compressed to stay small
  async shrink(blob, max, q) {
    try { const bmp = await createImageBitmap(blob); const sc = Math.min(1, max / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      return await new Promise(r => c.toBlob(r, 'image/jpeg', q)); } catch { return blob; }
  },
  async putBlob(id, blob, team) {
    if (/^image\//.test(blob.type || 'image/')) { if (blob.size > 520000) blob = await C.shrink(blob, 1400, 0.72); if (blob.size > 650000) blob = await C.shrink(blob, 1100, 0.6); }
    const data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
    if (data.length > 950000) throw new DF.ApiError('Photo is too large for the free cloud plan. Take it again a little further away.', 400);
    send('blobs', id, team ? { id, type: blob.type, data, team_uids: team, _t: 1 } : { id, type: blob.type, data }); // kept on the phone now, uploaded when online
  },
  async getBlob(id) {
    let d = null; try { d = await col('blobs').doc(String(id)).get(); } catch {}
    let data = d && d.exists ? d.data().data : null;
    if (!data && C.tAccess !== undefined) { try { const t = await db.collection('tblobs').doc(String(id)).get(); if (t.exists) data = t.data().data; } catch {} } // team report photo
    if (!data) { const p = (await Pend.mine()).find(e => e.c === 'blobs' && e.id === String(id)); data = p && p.data.data; } // photo taken offline, not uploaded yet
    return data ? (await fetch(data)).blob() : null;
  },
  delBlob(id, team) { return (team ? db.collection('tblobs') : col('blobs')).doc(String(id)).delete().catch(() => {}); },
  // 3.25: company-wide DFS numbers (DFS 27001, 27002 … – the series starts again every year); null when there is no internet
  async dfsNext() {
    if (!navigator.onLine) return null; const yr = new Date().getFullYear(); const ref = db.collection('counters').doc('dfs-' + yr);
    try {
      const n = await Promise.race([db.runTransaction(async t => { const d = await t.get(ref); const v = (d.exists ? d.data().value : 0) + 1; t.set(ref, { value: v, by: user.uid, at: new Date().toISOString() }); return v; }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 20000))]);
      return `DFS ${String(yr).slice(2)}${String(n).padStart(3, '0')}`;
    } catch (e) { console.warn('DFS number', e && e.message); return null; }
  },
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
    const cur0 = mem.reports.get(id) || {}; const ref = db.doc(pathOf('reports', id, cur0));
    const shared = !!(cur0.team || cur0._t); // a team report or a team checklist: other accounts write it too
    try {
      if (!navigator.onLine) throw new Error('offline');
      // own workspace (open website): only this account writes here – merge on the phone against the latest copy it has
      // (kept up to date live) and save through the safety copy. A server transaction could finish late on a weak signal
      // and overwrite newer work, so it is not used here.
      if (OPEN && !shared) throw new Error('local merge');
      // weak signal on site: do not wait more than 8 seconds for the server – and a transaction that gave up never writes later
      // 3.14: changes of earlier saves still waiting on this phone (weak signal) go with this save: it merges from the last copy
      // the server really had (the waiting copy's base), so nothing that is still only on the phone is taken as "already there"
      const q = shared && base ? (await Pend.mine()).find(e => e.c === 'reports' && e.id === String(id) && e.data && e.data._merge) : null;
      const b0 = q ? q.data._merge.base : base;
      let late = false;
      const next = await Promise.race([db.runTransaction(async t => {
        if (late) throw new Error('late');
        const d = await t.get(ref); const cur = d.exists ? { ...d.data(), _t: cur0._t, _own: cur0._own } : cur0; if (late) throw new Error('late');
        if (shared && cur.status && cur.status !== 'draft' && cur0.status === 'draft') throw Object.assign(new Error('This report was already submitted by the lead'), { stop: true });
        const merged = b0 ? DFMerge.mergeReport({ header: cur.header, sections: cur.sections }, b0, mine) : mine;
        const nx = clean(build(cur, merged));
        if (q) { const qm = q.data._merge; nx.who = { ...(nx.who || {}), ...(qm.who || {}), ...(nx._whoNew || {}) };
          if (qm.log && qm.log.length) { const have = new Set((nx.changes || []).map(x => JSON.stringify(x))); nx.changes = [...(nx.changes || []), ...qm.log.filter(x => !have.has(JSON.stringify(x)))].slice(-400); } }
        t.set(ref, strip(nx)); return nx;
      }), new Promise((_, rej) => setTimeout(() => { late = true; rej(new Error('slow network')); }, 8000))]);
      if (q) { await Pend.done(q.c, q.id, q.at); if (!(await Pend.mine()).some(x => x.c === q.c && x.id === q.id && x.data && x.data._merge)) pendMerge.delete(+id); } // sent with this save (kept if it changed meanwhile)
      return next;
    } catch (e) { // offline or weak signal: saved on the phone (safety copy) and sent when the internet is back
      if (e && e.stop) throw new DF.ApiError(e.message, 409);
      const cur = mem.reports.get(id); const merged = base ? DFMerge.mergeReport({ header: cur.header, sections: cur.sections }, base, mine) : mine;
      const next = clean(build(cur, merged));
      // a report written by several accounts: never send the whole copy blindly – merge on the server copy when the internet is back
      if (shared && base) { const added = (next.changes || []).slice((cur.changes || []).length); mem.reports.set(id, next); await C.queueShared(id, next, base, mine, added); return next; }
      send('reports', id, next); if (base) recent.set(id, { base, mine, build, at: Date.now(), n: 0 }); return next;
    }
  },
  // ---- shared reports (team report, team checklist) saved with no internet: kept on the phone, merged into the server copy later
  async queueShared(id, next, base, mine, added) {
    // several saves with no internet: keep the base of the first one, so the server receives all of them together
    const prev = (await Pend.mine()).find(e => e.c === 'reports' && e.id === String(id) && e.data && e.data._merge);
    const b = prev ? prev.data._merge.base : base; const who = { ...((prev && prev.data._merge.who) || {}), ...(next._whoNew || {}) };
    const log = [...((prev && prev.data._merge.log) || []), ...(added || [])].slice(-400); // checklist history lines made meanwhile – sent too
    const nx = { ...next }; delete nx._whoNew;
    await Pend.add('reports', id, { ...nx, _merge: { base: b, mine, who, log } }, pathOf('reports', id, next)); pendMerge.set(+id, { base: b, mine });
    if (navigator.onLine) C.flushShared();
  },
  async flushShared() {
    if (C._fs || !navigator.onLine) return; C._fs = true;
    try {
      for (const e of await Pend.mine()) {
        if (!e.data || !e.data._merge || !e.p) continue; const { base, mine, who, log } = e.data._merge; const ref = db.doc(e.p);
        try {
          let late = false; C._fsTry = C._fsTry || {}; const tk = e.c + '|' + e.id; const tries = C._fsTry[tk] || 0;
          const wait = Math.min(15000 * Math.pow(2, tries), 180000); // very weak signal: every new try waits longer (15 s → 3 min)
          const nx = await Promise.race([db.runTransaction(async t => {
            const d = await t.get(ref); if (late) throw new Error('late'); if (!d.exists) return null; const cur = d.data();
            if (cur.status && cur.status !== 'draft') return { ...cur, _stop: 1 }; // submitted meanwhile: my late change cannot be added any more
            const mg = DFMerge.mergeReport({ header: cur.header, sections: cur.sections }, base, mine);
            const a = DF.Local && DF.Local.analyse ? DF.Local.analyse(mg.sections) : { defects: cur.defects, count: cur.items_count, cats: cur.categories };
            const out = clean({ ...cur, header: mg.header, sections: mg.sections, defects: a.defects, defects_count: (a.defects || []).length, items_count: a.count, categories: a.cats, version: (cur.version || 0) + 1, updated_by_name: C.me().name, updated_at: nowSql(), who: { ...(cur.who || {}), ...(who || {}) }, ...(log && log.length ? { changes: (() => { const have = new Set((cur.changes || []).map(x => JSON.stringify(x))); return [...(cur.changes || []), ...log.filter(x => !have.has(JSON.stringify(x)))].slice(-400); })() } : {}) });
            t.set(ref, out); return out; }), new Promise((_, rej) => setTimeout(() => { late = true; C._fsTry[tk] = tries + 1; rej(new Error('slow')); }, wait))]);
          delete C._fsTry[tk]; await Pend.done(e.c, e.id, e.at); if (!(await Pend.mine()).some(x => x.c === e.c && x.id === e.id && x.data && x.data._merge)) pendMerge.delete(idOf(e.id));
          if (nx && nx._stop && DF.toast) DF.toast('A change could not be added: the lead had already submitted the report.', 'warn', 8000);
          if (nx && !nx._stop) { const old = mem.reports.get(idOf(e.id)) || {}; mem.reports.set(idOf(e.id), { ...nx, _t: old._t, _own: old._own }); if (DF.onCloudChange) DF.onCloudChange('reports'); }
        } catch (x) { console.warn('flushShared', x); if (/permission/i.test(String(x && (x.code || x.message)))) await Pend.done(e.c, e.id, e.at); }
      }
    } finally { C._fs = false; }
  },
  // change a few fields of a report on the server copy (team report: "finished my part", members, parts)
  async patchReport(id, fn) {
    const cur0 = mem.reports.get(id) || {}; const ref = db.doc(pathOf('reports', id, cur0));
    if (!navigator.onLine) throw new DF.ApiError('This needs internet – connect and try again. Your work is saved on this phone.', 0);
    let late = false;
    const nx = await Promise.race([db.runTransaction(async t => { const d = await t.get(ref); if (late) throw new Error('late'); if (!d.exists) throw new DF.ApiError('Report not found', 404); const n = clean(fn(d.data())); t.set(ref, strip(n)); return n; }),
      new Promise((_, rej) => setTimeout(() => { late = true; rej(new DF.ApiError('The internet is too slow – try again in a moment.', 0)); }, 15000))]);
    mem.reports.set(id, { ...nx, _t: cur0._t, _own: cur0._own }); return nx;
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
