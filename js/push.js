/* Diamond Falcon Fire Management — phone notifications (3.16).
   Each phone registers its notification address in push/<account>; the email-code helper sends the schedule messages
   (new schedule, a visit assigned or changed, a reminder the day before) – they arrive even when the app is closed.
   Android app: needs google-services.json in the app build. Website: needs the Web Push key (vapidKey) in the settings. */
(function () {
'use strict';
if (!window.DF_OPEN || !window.DF_CLOUD) return;
const { esc, ic, toast } = DF;
const supportedWeb = () => !!(window.DF_PUSH_VAPID && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.firebase && firebase.messaging);
async function save(token, kind) {
  const u = firebase.auth().currentUser; if (!u || !token) return;
  const ref = firebase.firestore().collection('push').doc(u.uid);
  try { await firebase.firestore().runTransaction(async t => { const d = await t.get(ref); const list = (d.exists ? d.data().tokens || [] : []).filter(x => x.t !== token);
    list.push({ t: token, kind, at: new Date().toISOString().slice(0, 19).replace('T', ' ') });
    t.set(ref, { uid: u.uid, email: u.email || '', name: ((DF.Cloud && DF.Cloud.me()) || {}).name || '', tokens: list.slice(-5) }); });
    try { localStorage.setItem('dfs_push', kind); } catch {} } catch (e) { console.warn('push token', e); }
}
async function native() {
  if (!window.DF_PUSH_NATIVE) return; const P = window.Capacitor && window.Capacitor.Plugins; const PN = P && P.PushNotifications; if (!PN) return;
  try {
    let perm = await PN.checkPermissions(); if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await PN.requestPermissions();
    if (perm.receive !== 'granted') return;
    await PN.removeAllListeners().catch(() => {});
    PN.addListener('registration', t => save(t.value, 'android'));
    PN.addListener('registrationError', e => console.warn('push registration', e));
    PN.addListener('pushNotificationActionPerformed', a => { const l = ((a.notification || {}).data || {}).link; if (l) location.hash = l.replace(/^#/, ''); });
    await PN.register();
  } catch (e) { console.warn('push', e); }
}
async function web(ask) {
  if (!supportedWeb()) return false;
  try {
    if (Notification.permission === 'denied') return false;
    if (Notification.permission !== 'granted') { if (!ask) return false; const p = await Notification.requestPermission(); if (p !== 'granted') return false; }
    const reg = await navigator.serviceWorker.register('firebase-messaging-sw.js', { scope: './fcm-push/' });
    const token = await firebase.messaging().getToken({ vapidKey: window.DF_PUSH_VAPID, serviceWorkerRegistration: reg });
    if (token) { await save(token, 'web'); return true; }
  } catch (e) { console.warn('web push', e); }
  return false;
}
DF.Push = {
  start() { if (!firebase.auth().currentUser) return; if (DF.native()) native(); else web(false); },
  // a small card on the home page while the website has no permission yet
  bannerHtml() { if (DF.native() || !supportedWeb() || Notification.permission !== 'default') return '';
    return `<div class="sc-home" id="pushAsk" style="background:#fff8e6;border-color:#f0d08a">${ic('bell')}<div class="grow"><b>Turn on phone notifications · تفعيل إشعارات الجوال</b><div class="small">Schedule and visits, even when the website is closed · الجدول والزيارات حتى والموقع مغلق</div></div><button class="btn sm primary" id="pushGo">Turn on · تفعيل</button></div>`; },
  bind(el) { const b = el && el.querySelector('#pushGo'); if (b) b.onclick = async () => { const ok = await web(true); toast(ok ? 'Phone notifications are on · تم تفعيل الإشعارات' : 'Notifications not allowed in this browser · الإشعارات غير مسموحة', ok ? 'ok' : 'warn'); const c = el.querySelector('#pushAsk'); if (c) c.remove(); }; },
};
})();
