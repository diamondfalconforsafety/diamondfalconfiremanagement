/* Diamond Falcon FSMS — Google Firebase cloud mode (free Spark plan).
   Technicians sign in with email + password; all phones share one Firestore database, so the same
   report can be opened and filled on several phones at once. The on-phone engine (local.js) does the
   work; this file stores its records in Firestore instead of the phone, and keeps them in sync live. */
(function () {
'use strict';
if (!window.DF_CLOUD) return;
const DF = window.DF;
const COLLS = ['kv', 'clients', 'sites', 'equipment', 'templates', 'reports', 'attachments', 'activity', 'members', 'presence'];
let app, auth, db, user = null, member = null, mem = null;
const clean = o => JSON.parse(JSON.stringify(o));
const idOf = s => (/^\d+$/.test(s) ? +s : s);
// Open website: anyone can create an account, and each account has its own private workspace (users/<uid>/…)
const OPEN = !!window.DF_OPEN; const OTP_DAYS = 30;
const col = c => (OPEN ? db.collection('users').doc(user.uid).collection(c) : db.collection(c));

const C = DF.Cloud = {
  config() { if (OPEN) return window.DF_FB_CONFIG || null; try { return JSON.parse(localStorage.getItem('dfs_fb') || 'null') || window.DF_FB_CONFIG || null; } catch { return window.DF_FB_CONFIG || null; } },
  start() {
    if (app) return;
    const cfg = C.config(); if (!cfg) throw new Error('Firebase is not configured');
    app = firebase.initializeApp(cfg); auth = firebase.auth(); db = firebase.firestore();
    if (cfg.emulator) { auth.useEmulator('http://' + cfg.emulator + ':9099'); db.useEmulator(cfg.emulator, 8080); }
    db.enablePersistence({ synchronizeTabs: true }).catch(() => {}); // works offline, syncs when back online
  },
  currentUser() { C.start(); return new Promise(res => { const off = auth.onAuthStateChanged(u => { off(); res(u); }); }); },
  async signIn(email, password) { C.start(); await auth.signInWithEmailAndPassword(email.trim(), password); },
  async signOut() { C.start(); await auth.signOut(); },
  async resetPassword(email) { C.start(); await auth.sendPasswordResetEmail(email.trim()); },
  // email code: step 1 checks the password and emails a code; step 2 exchanges the code for a sign-in pass
  async otp(action, data) {
    const r = await fetch(window.DF_OTP_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, ...data }) });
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
      let ok = false; try { const r = await user.getIdTokenResult(); ok = r.claims.otp === true && (Date.now() / 1000 - (+r.claims.auth_time || 0)) < OTP_DAYS * 86400; } catch {}
      if (!ok) { await auth.signOut(); user = null; const e = new Error('Please sign in'); e.auth = true; throw e; }
    }
    await C.ensureMember();
    await Promise.all(COLLS.map(c => new Promise((res, rej) => {
      let first = true;
      let q = col(c); if (c === 'activity') q = q.orderBy('id', 'desc').limit(300);
      const t = setTimeout(() => { if (first) { first = false; res(); } }, 12000);
      q.onSnapshot(snap => {
        snap.docChanges().forEach(ch => { const id = idOf(ch.doc.id); if (ch.type === 'removed') mem[c].delete(id); else mem[c].set(id, ch.doc.data()); });
        if (first && snap.empty && snap.metadata.fromCache && navigator.onLine) return; // wait for the server copy on a new phone
        if (first) { first = false; clearTimeout(t); res(); } else if (DF.onCloudChange) DF.onCloudChange(c);
      }, e => { if (first) { first = false; rej(e); } else console.warn(c, e); });
    })));
    member = mem.members.get(user.uid);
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
    const perms = ['reports.view_all', 'reports.create', 'reports.edit_own', 'reports.edit_all', 'reports.share', 'equipment.manage', 'sites.manage', ...(admin ? ['reports.approve', 'reports.delete', 'templates.manage', 'settings.manage', 'activity.view', ...(OPEN ? [] : ['members.manage'])] : [])];
    return { id: user.uid, name: m.name || user.email, email: user.email, phone: m.phone || '', job_title: m.job_title || '', role: admin ? 'admin' : 'technician', status: 'active', created_at: m.created_at, perms };
  },
  uid: () => Date.now() * 1000 + Math.floor(Math.random() * 1000),
  put(store, obj) { if (store === 'blobs') return C.putBlob(obj.id, obj.blob); return col(store).doc(String(obj.id)).set(clean(obj)); },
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
    return col('blobs').doc(String(id)).set({ id, type: blob.type, data });
  },
  async getBlob(id) { const d = await col('blobs').doc(String(id)).get(); if (!d.exists) return null; return (await fetch(d.data().data)).blob(); },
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
      return await db.runTransaction(async t => {
        const d = await t.get(ref); const cur = d.data();
        const merged = base ? DFMerge.mergeReport({ header: cur.header, sections: cur.sections }, base, mine) : mine;
        const next = clean(build(cur, merged)); t.set(ref, next); return next;
      });
    } catch (e) { // offline: write to the phone's cache, Firestore sends it when back online
      const cur = mem.reports.get(id); const merged = base ? DFMerge.mergeReport({ header: cur.header, sections: cur.sections }, base, mine) : mine;
      const next = clean(build(cur, merged)); ref.set(next); return next;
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
  async updateMe(patch) { await col('members').doc(user.uid).set(patch, { merge: true }); },
};
})();
