/* Diamond Falcon Fire Management — supervisor (open website and app).
   A supervisor sees every account and its reports, and approves or returns reports that technicians submit.
   Technicians get a notice in the app and on the website when their report is approved or returned.
   The database rules (firebase/firestore-public.rules) allow these reads and changes only for supervisors. */
(function () {
'use strict';
if (!window.DF_OPEN || !window.DF_CLOUD) return;
const { esc, $, $$, ic, toast, modal, confirmDlg, promptDlg, fmtDate, state: S } = DF;
const C = () => DF.Cloud;
const isSup = () => !!(C() && C().sup);
const isFiler = () => !!(C() && C().filer);
const L = (en, ar) => window.DF_LANG !== 'en' ? ar : en; // messages in the language of this app
const ADMIN = () => L('Mohamed Samy', 'محمد سامي');
let rfCache = null, feed = [], feedIds = null, feedErr = null, filing = new Map(), filerCount = null, remindedQueue = false;
const seenKey = () => 'dfs_feedSeen_' + ((S.me || {}).id || '');
const feedSeen = () => { try { return localStorage.getItem(seenKey()) || ''; } catch { return ''; } };
const unreadFeed = () => { const s = feedSeen(); return isFiler() ? feed.filter(e => (e.at || '') > s).length : 0; };
const bellCount = () => (isSup() ? queue.length : 0) + unreadFeed() + notices().length + (DF.Team && DF.Team.count ? DF.Team.count() : 0) + (DF.Sched ? DF.Sched.count() : 0);
const utc = s => s ? new Date(String(s).replace(' ', 'T') + (/[zZ+]/.test(String(s).slice(10)) ? '' : 'Z')) : null;
const waitDays = s => { const d = utc(s); return d ? Math.floor((Date.now() - d) / 86400000) : 0; };
const ageLbl = s => { const n = waitDays(s); return n >= 1 ? `<span class="age-lbl">${L(`waiting ${n} day${n > 1 ? 's' : ''}`, `بانتظار ${n} يوم`)}</span>` : ''; };
// phone notification bar (Android app, while the app is running); in the website the message shows inside the page
let sysN = 0;
DF.sysNotify = (title, body) => { try { const P = window.Capacitor && window.Capacitor.Plugins; if (!DF.native() || !P || !P.LocalNotifications) return;
  P.LocalNotifications.schedule({ notifications: [{ id: (++sysN % 100000) + 1, title, body, schedule: { at: new Date(Date.now() + 300) } }] }).catch(() => {}); } catch {} };
const feedText = e => {
  const no = e.report_no || '', tech = e.tech_name || '', by = e.by || '';
  if (e.kind === 'teamcl') return L(`New team checklist: ${tech} made the checklist of ${e.site_name || ''}`, `قائمة فريق جديدة: أنشأ ${tech} قائمة ${e.site_name || ''}`);
  if (e.kind === 'teamsite') return L(`New team site: ${e.site_name || ''} – added by ${tech}`, `موقع فريق جديد: ${e.site_name || ''} – أضافه ${tech}`);
  if (e.kind === 'submit' && e.type && e.type !== 'ppm') return e.again ? L(`${tech} corrected ${TYPE[e.type] || ''} report ${no} and generated it again`, `صحّح ${tech} تقرير ${TYPE_AR[e.type] || ''} ${no} وأنشأه من جديد`)
    : L(`${tech} generated ${TYPE[e.type] || ''} report ${no} – no approval needed`, `أنشأ ${tech} تقرير ${TYPE_AR[e.type] || ''} ${no} – لا يحتاج اعتماد`);
  if (e.kind === 'submit') return isSup() ? L(`${tech} submitted ${no} – waiting for your approval`, `قدّم ${tech} التقرير ${no} – بانتظار اعتمادك`)
    : L(`New report submitted – ready to download / print: ${no} (${tech})`, `تقرير جديد مُقدَّم – جاهز للتحميل / الطباعة: ${no} (${tech})`);
  if (e.kind === 'approve') return L(`Report ${no} approved by ${by}`, `تم اعتماد التقرير ${no} من ${by}`);
  if (e.kind === 'return') return L(`Report ${no} returned to ${tech} for correction`, `أُعيد التقرير ${no} إلى ${tech} للتصحيح`);
  return no;
};
const TYPE = { technical: 'Technical', flowtest: 'Flow Test', service: 'Service', ppm: 'PPM', emergency: 'Emergency', installation: 'Installation', repair: 'Repair' };
const TYPE_AR = { technical: 'تقرير فني', flowtest: 'اختبار التدفق', service: 'الخدمة', ppm: 'الصيانة الدورية', emergency: 'الطوارئ', installation: 'التركيب', repair: 'الإصلاح' };
let queue = [], unwatch = null, seenQueue = null, qErr = null;
const notices = () => { try { return [...DF.Cloud._mem().notices.values()].sort((a, b) => (b.at || '').localeCompare(a.at || '')); } catch { return []; } };

// ------------------------------------------------------------------ menu
DF.navExtra = () => {
  const out = [];
  if (isSup()) out.push(['sec', 'Supervisor'], ['sv_appr', 'Approvals', 'check', '/sv/approvals', queue.length || 0], ['sv_lib', 'Report Library', 'doc', '/sv/library'], ['sv_users', 'All users', 'users', '/sv/users']);
  const n = bellCount(); out.push(['sec', 'Messages'], ['notices', 'Notifications', 'bell', '/notices', n || 0]);
  return out;
};
// the Report File account (accountant) sees his pages first, and opens on them
const rfCounts = () => { const l = rfCache || []; return { np: l.filter(r => !(filing.get(r._uid + '_' + r.id) || {}).printed).length, ns: l.filter(r => !(filing.get(r._uid + '_' + r.id) || {}).sent).length }; };
DF.navFirst = () => { if (!isFiler()) return []; const c = rfCounts();
  return [['sec', 'Report File'], ...(DF.Sched ? [['schedule', 'Schedule', 'clock', '/schedule']] : []), ['rf', 'Report File', 'doc', '/rf'], ['rf_np', 'Not printed yet', 'pdf', '/rf?pr=0', c.np || 0], ['rf_ns', 'Not sent to client', 'send', '/rf?se=0', c.ns || 0]]; };
DF.homeRoute = () => isFiler() ? '/rf' : '/dashboard';

// changes kept on this phone until the cloud confirms them: a counter in the top bar
DF.onPendingChange = n => {
  const hdr = document.querySelector('#shell header, header.top, header'); if (!hdr) return;
  let c = document.getElementById('pendChip');
  if (!n) { if (c) c.remove(); return; }
  if (!c) { c = document.createElement('span'); c.id = 'pendChip'; c.style.cssText = 'background:#fff4e5;color:#a65b00;border:1px solid #f0b35a;border-radius:14px;padding:2px 10px;font-size:12px;font-weight:700;white-space:nowrap;margin-inline:6px';
    const ref = document.getElementById('langBtn'); if (ref && ref.parentNode) ref.parentNode.insertBefore(c, ref); else hdr.appendChild(c); }
  c.textContent = navigator.onLine ? `⟳ Uploading ${n}…` : `☁ ${n} waiting for internet`; c.title = 'Saved on this phone. Sent automatically when the internet is back.';
};
['online', 'offline'].forEach(ev => window.addEventListener(ev, () => { if (DF.Cloud && DF.Cloud.pendingCount) DF.Cloud.pendingCount().then(n => DF.onPendingChange(n)).catch(() => {}); if (ev === 'online' && DF.Cloud && DF.Cloud.resendPending) setTimeout(() => DF.Cloud.resendPending(), 1500); }));
setInterval(() => { if (DF.Cloud && DF.Cloud.pendingCount && DF.state && DF.state.me) DF.Cloud.pendingCount().then(n => DF.onPendingChange(n)).catch(() => {}); }, 8000);
DF.afterStart = () => {
  if (DF.Sched) DF.Sched.start();
  if (DF.Push) setTimeout(() => DF.Push.start(), 1500);
  if (isSup() && !unwatch) unwatch = C().sv.watchQueue(list => {
    // only PPM reports wait for approval; an older Emergency / Installation / Repair entry is removed from the list
    list.filter(q => q.type && q.type !== 'ppm').forEach(q => C().sv.dropQueue(q.id)); list = list.filter(q => !q.type || q.type === 'ppm');
    const before = seenQueue; queue = list; seenQueue = new Set(list.map(q => q.id));
    if (before) { const fresh = list.filter(q => !before.has(q.id)); if (fresh.length) { const m = fresh.length === 1 ? L(`${fresh[0].tech_name} submitted ${DF.repNo(fresh[0])} – waiting for your approval`, `قدّم ${fresh[0].tech_name} التقرير ${DF.repNo(fresh[0])} – بانتظار اعتمادك`) : L(`${fresh.length} new reports waiting for your approval`, `${fresh.length} تقارير جديدة بانتظار اعتمادك`);
      toast(m, 'ok', 7000); DF.sysNotify(L('New report waiting for approval', 'تقرير جديد بانتظار الاعتماد'), m); } }
    else if (list.length && !remindedQueue) { remindedQueue = true; setTimeout(() => waitingReminder(), 2200); }
    qErr = null; updateCounts(); if (location.hash === '#/sv/approvals' || location.hash === '#/notices') DF.render();
  }, e => { qErr = e; if (location.hash === '#/sv/approvals') DF.render(); });
  // the Android app asks once for permission to show messages in the phone's notification bar
  try { const P = window.Capacitor && window.Capacitor.Plugins; if (DF.native() && P && P.LocalNotifications && !localStorage.getItem('dfs_notifAsk')) { localStorage.setItem('dfs_notifAsk', '1'); P.LocalNotifications.requestPermissions().catch(() => {}); } } catch {}
  if (isFiler() && /^#?\/?(dashboard)?$/.test(location.hash.replace(/^#\/?/, ''))) DF.go('/rf'); // the accountant opens on his Report File
  if ((isSup() || isFiler()) && !DF._feedW) DF._feedW = C().rf.watchFeed(list => {
    const before = feedIds; feed = list; feedIds = new Set(list.map(e => e.id)); feedErr = null; if (DF.Sched) DF.Sched.onFeed(list);
    // the administrator: a pop-up for Emergency / Installation / Repair reports generated (PPM reports come through Approvals)
    if (before && isSup()) list.filter(e => !before.has(e.id) && e.kind === 'submit' && e.type && e.type !== 'ppm').reverse().forEach(e => { toast(feedText(e), 'ok', 7000); DF.sysNotify(L('Report generated', 'تم إنشاء تقرير'), feedText(e)); });
    if (before && isSup()) list.filter(e => !before.has(e.id) && e.kind === 'teamcl').reverse().forEach(e => { toast(feedText(e), 'ok', 7000); DF.sysNotify(L('New team checklist', 'قائمة فريق جديدة'), feedText(e)); });
    if (before && isFiler()) list.filter(e => !before.has(e.id) && !/^team/.test(e.kind || '')).reverse().forEach(e => { toast(feedText(e), e.kind === 'return' ? 'warn' : 'ok', 7000); DF.sysNotify(e.kind === 'submit' ? L('New report submitted', 'تقرير جديد مُقدَّم') : e.kind === 'approve' ? L('Report approved', 'تم اعتماد التقرير') : L('Report returned', 'أُعيد التقرير'), feedText(e)); if (e.kind === 'submit') rfCache = null; });
    updateCounts(); if (location.hash === '#/notices') DF.render();
  }, e => { feedErr = e; });
  if ((isSup() || isFiler()) && !DF._filW) DF._filW = C().rf.watchFiling(m => { filing = m; updateCounts(); if (/^#\/(rf|sv\/library)/.test(location.hash) && !document.querySelector('.modal-bg')) DF.render(); }, () => {});
  if (isSup()) C().rf.filers().then(l => { filerCount = l.length; if (!filerCount) setTimeout(() => toast(L('Reminder: Mr. Kamal (accountant) has no Report File access yet – open All users and tick “Report File”.', 'تذكير: لم يتم منح الأستاذ كمال (المحاسب) صلاحية ملف التقارير بعد – افتح كل المستخدمين وفعّل «ملف التقارير».'), 'warn', 9000), 9000); }).catch(() => {});
  if (C()._restored) { toast(`${C()._restored} change(s) saved on this phone earlier were sent to the cloud again`, 'ok', 6000); C()._restored = 0; }
  C().pendingCount().then(n => DF.onPendingChange(n)).catch(() => {});
  const n = notices(); if (n.length) setTimeout(() => toast(n.length === 1 ? noticeText(n[0]) : `You have ${n.length} new notifications – see Notifications`, n.length === 1 && n[0].act === 'return' ? 'warn' : 'ok', 7000), 2500);
};
function updateCounts() { // menu badges without redrawing the page
  const set = (href, v) => { const a = $(`#nav a[href="${href}"]`); if (!a) return; let c = $('.cnt', a); if (!v) { if (c) c.remove(); return; } if (!c) { c = document.createElement('span'); c.className = 'cnt'; a.appendChild(c); } c.textContent = v; };
  set('#/sv/approvals', queue.length); set('#/notices', bellCount());
  if (isFiler()) { const c = rfCounts(); set('#/rf?pr=0', c.np); set('#/rf?se=0', c.ns); }
  const b = document.getElementById('nbell'); if (b) { const n = bellCount(); b.textContent = n || ''; b.classList.toggle('hidden', !n); }
}
DF.updateBell = () => updateCounts();
// reminder when the administrator opens the app and reports are waiting
function waitingReminder() {
  if (!queue.length || document.querySelector('.modal-bg') || location.hash.startsWith('#/sv/report')) return;
  const m = modal({ title: `${ic('bell')} ${L(`${queue.length} report(s) waiting for your approval`, `${queue.length} تقرير بانتظار اعتمادك`)}`, cls: 'wait-dlg',
    body: queue.slice(0, 8).map(q => `<div class="list-item" data-q="${esc(q.id)}" style="cursor:pointer"><div class="grow" style="min-width:0"><b class="ellipsis">${esc(DF.repNo(q))}</b><div class="xs muted">${esc(q.tech_name || '')} · ${fmtDate(q.submitted_at, true)} ${ageLbl(q.submitted_at)}</div></div></div>`).join('') + (queue.length > 8 ? `<div class="small muted" style="padding:6px 0">+ ${queue.length - 8}</div>` : ''),
    foot: `<button class="btn" data-close>${L('Later', 'لاحقاً')}</button><button class="btn navy" id="wGo">${L('Go to Approvals', 'الذهاب إلى الاعتمادات')}</button>` });
  $('#wGo', m.el).onclick = () => { m.close(); DF.go('/sv/approvals'); };
  $$('[data-q]', m.el).forEach(el => el.onclick = () => { const q = queue.find(x => x.id === el.dataset.q); m.close(); DF.go(`/sv/report/${q.uid}/${q.report_id}?from=appr`); });
}
// reminder for the administrator until the accountant has the Report File role
DF.rfReminder = () => isSup() && filerCount === 0 ? `<div class="alert warn rf-remind" style="margin-bottom:12px;display:flex;gap:10px;align-items:center">${ic('warn')}<div class="grow"><b>${L('Reminder: give Mr. Kamal (accountant) the Report File role', 'تذكير: امنح الأستاذ كمال (المحاسب) صلاحية ملف التقارير')}</b><div class="small">${L('Without it he cannot see the reports. All users → tick “Report File” next to his name.', 'بدونها لا يستطيع رؤية التقارير. كل المستخدمين ← فعّل «ملف التقارير» بجانب اسمه.')}</div></div><a class="btn sm navy" href="#/sv/users">${L('All users', 'كل المستخدمين')}</a></div>` : '';
const prevChange = DF.onCloudChange;
DF.onCloudChange = c => {
  if (prevChange) prevChange(c);
  if (c === 'reports') { clearTimeout(DF._psT); DF._psT = setTimeout(() => C().peopleStats(), 4000); }
  if (c === 'notices') { const n = notices(); const last = n[0]; const k = last && last.id;
    if (last && k !== DF._lastNotice) { DF._lastNotice = k; toast(noticeText(last), last.act === 'return' ? 'warn' : 'ok', 7000); if (last.act !== 'received') DF.sysNotify(last.act === 'approve' ? L('Report approved', 'تم اعتماد التقرير') : L('Report returned for correction', 'أُعيد التقرير للتصحيح'), noticeText(last)); }
    updateCounts(); if (location.hash === '#/notices') DF.render(); }
};
const noticeText = n => n.act === 'final' ? L(`Your ${TYPE[n.type] || ''} report ${n.report_no} was generated and sent to Mohamed Samy and the Report File – no approval needed`, `تم إنشاء تقرير ${TYPE_AR[n.type] || ''} ${n.report_no} وإرساله إلى محمد سامي وملف التقارير – لا يحتاج اعتماد`)
  : n.act === 'received' ? L(`Your report ${n.report_no} was received – waiting for approval by Mohamed Samy`, `تم استلام تقريرك ${n.report_no} – بانتظار اعتماد محمد سامي`)
  : n.act === 'approve' ? L(`Report ${n.report_no} was approved by ${n.by}`, `تم اعتماد التقرير ${n.report_no} من ${n.by}`)
  : L(`Report ${n.report_no} was returned by ${n.by} for correction${n.note ? ': ' + n.note : ''}`, `أُعيد التقرير ${n.report_no} للتصحيح من ${n.by}${n.note ? ': ' + n.note : ''}`);

// ------------------------------------------------------------------ technician: notifications
DF.route('/notices', async () => {
  DF.shell('notices'); const list = notices(); const prevSeen = feedSeen();
  const icon = k => ({ submit: '📥', approve: '✅', return: '↩', received: '📨', final: '✅' })[k] || '🔔';
  const waiting = isSup() ? queue : [];
  const fl = (isSup() || isFiler()) ? feed.filter(e => isFiler() || e.kind !== 'submit' || !waiting.some(q => q.uid === e.uid && q.report_id === e.rid)).slice(0, 60) : [];
  const card = (inner) => `<div class="card" style="margin-bottom:12px"><div class="card-b flush">${inner}</div></div>`;
  $('#page').innerHTML = `<div class="page-h"><div><h1>${L('Notifications', 'الإشعارات')}</h1><div class="sub">${isSup() ? L(`${waiting.length} report(s) waiting for your approval`, `${waiting.length} تقرير بانتظار اعتمادك`) : isFiler() ? L('Reports submitted, approved and returned', 'التقارير المُقدَّمة والمعتمدة والمُعادة') : L('Your reports: received, approved and returned', 'تقاريرك: الاستلام والاعتماد والإعادة')}</div></div>${list.length || unreadFeed() ? `<button class="btn right" id="nClear">${ic('check')} ${L('Mark all as read', 'تعليم الكل كمقروء')}</button>` : ''}</div>
    ${DF.rfReminder ? DF.rfReminder() : ''}
    ${DF.Sched && DF.Sched.messages().length ? `<h3 class="nt-h">${L('Schedule', 'الجدول')}</h3>` + card(DF.Sched.noticeHtml()) : ''}
    ${DF.Team && DF.Team.invites().length ? `<h3 class="nt-h">${L('Invitations to team reports', 'دعوات إلى تقارير الفريق')}</h3>` + card(DF.Team.inviteHtml()) : ''}
    ${DF.Team && DF.Team.messages().length ? `<h3 class="nt-h">${L('Team', 'الفريق')}</h3>` + card(DF.Team.messages().map(x => `<div class="nt-row new" data-tm="${esc(x.id)}"><span class="nt-ic">${x.kind === 'finished' ? '✅' : '↩'}</span><div class="grow" style="min-width:0">${esc(x.kind === 'finished' ? L(`${x.from_name} finished his part – ${x.report_no} · ${x.site_name}`, `${x.from_name} انتهى من جزئه – ${x.report_no} · ${x.site_name}`) : L(`${x.from_name} reopened your part – ${x.report_no}`, `${x.from_name} أعاد فتح جزئك – ${x.report_no}`))}<div class="xs muted">${fmtDate(x.at, true)}</div></div></div>`).join('')) : ''}
    ${waiting.length ? `<h3 class="nt-h">${L('Waiting for your approval', 'بانتظار اعتمادك')}</h3>` + card(waiting.map(q => `<div class="nt-row new" data-q="${esc(q.id)}"><span class="nt-ic">📥</span><div class="grow" style="min-width:0">${esc(L(`${q.tech_name} submitted ${DF.repNo(q)} – waiting for your approval`, `قدّم ${q.tech_name} التقرير ${DF.repNo(q)} – بانتظار اعتمادك`))}<div class="xs muted">${fmtDate(q.submitted_at, true)} ${ageLbl(q.submitted_at)}</div></div>
      <div class="row nowrap" style="gap:6px"><button class="btn sm" data-open>${L('Open', 'فتح')}</button><button class="btn sm ok" data-appr>${ic('check')} ${L('Approve', 'اعتماد')}</button></div></div>`).join('')) : ''}
    ${list.length ? (isSup() || isFiler() ? `<h3 class="nt-h">${L('My reports', 'تقاريري')}</h3>` : '') + card(list.map(n => `<div class="nt-row new" data-n="${n.id}"><span class="nt-ic">${icon(n.act)}</span><div class="grow" style="min-width:0">${esc(noticeText(n))}<div class="xs muted">${fmtDate(n.at, true)}</div></div></div>`).join('')) : ''}
    ${fl.length ? `<h3 class="nt-h">${isSup() ? L('Recent', 'الأحدث') : L('Reports', 'التقارير')}</h3>` + card(fl.map(e => `<div class="nt-row ${isFiler() && (e.at || '') > prevSeen ? 'new' : 'done'}" data-f="${esc(e.id)}"><span class="nt-ic">${icon(e.kind)}</span><div class="grow" style="min-width:0">${esc(feedText(e))}<div class="xs muted">${fmtDate(e.at, true)}</div></div>${isFiler() ? `<button class="btn sm" data-fo>${L('Open', 'فتح')}</button>` : ''}</div>`).join('')) : ''}
    ${!waiting.length && !list.length && !fl.length && !(DF.Sched && DF.Sched.messages().length) && !(DF.Team && (DF.Team.invites().length || DF.Team.messages().length)) ? `<div class="empty">${ic('bell')}<div>${L('No notifications', 'لا توجد إشعارات')}</div></div>` : ''}`;
  if (isFiler() && feed.length) { try { localStorage.setItem(seenKey(), feed[0].at || ''); } catch {} setTimeout(updateCounts, 50); }
  if (DF.Sched) { DF.Sched.bind($('#page')); setTimeout(() => DF.Sched.seen(), 1500); }
  if (DF.Team) { DF.Team.bindInvites($('#page')); $$('[data-tm]').forEach(el => el.onclick = async () => { const x = DF.Team.messages().find(y => y.id === el.dataset.tm); if (!x) return; await C().team.inboxUpdate(x.id, { seen: true }).catch(() => {}); DF.go('/report/' + x.rid); }); }
  $$('[data-q]').forEach(el => { const q = waiting.find(x => x.id === el.dataset.q); const open = () => DF.go(`/sv/report/${q.uid}/${q.report_id}?from=appr`);
    el.onclick = e => { if (!e.target.closest('[data-appr]')) open(); };
    const ab = $('[data-appr]', el); ab.onclick = async e => { e.stopPropagation(); const note = await promptDlg(L('Approve report', 'اعتماد التقرير') + ' ' + esc(DF.repNo(q)), { label: L('Note to the technician (optional)', 'ملاحظة للفني (اختياري)'), textarea: true, ok: L('Approve', 'اعتماد') }); if (note === null) return;
      try { await C().sv.review(q.uid, q.report_id, 'approve', note); toast(L(`Report ${DF.repNo(q)} approved – the technician is notified`, `تم اعتماد التقرير ${DF.repNo(q)} – تم إشعار الفني`)); } catch (x) { toast(errText(x), 'err'); } }; });
  $$('[data-n]').forEach(el => el.onclick = async () => { const n = list.find(x => String(x.id) === el.dataset.n); await C().seenNotice(n.id); DF.go('/report/' + n.report_id); });
  $$('[data-f]').forEach(el => el.onclick = () => { const e = feed.find(x => x.id === el.dataset.f); if (!e) return; if (isFiler()) DF.go(`/rf/report/${e.uid}/${e.rid}`); else if (isSup()) DF.go(`/sv/report/${e.uid}/${e.rid}?from=lib`); });
  if ($('#nClear')) $('#nClear').onclick = async () => { await Promise.all(list.map(n => C().seenNotice(n.id))); toast(L('Done', 'تم')); DF.render(); };
}, { nav: 'notices' });

// a returned report shows the supervisor's note at the top of the editor
DF.reviewBanner = r => r && r.review && r.review.act === 'return' && r.status === 'draft'
  ? `<div class="alert warn" style="margin-bottom:12px;display:flex;gap:10px">${ic('warn')}<div><b>Returned by ${esc(r.review.by)}</b> · ${fmtDate(r.review.at, true)}${r.review.note ? `<div>${esc(r.review.note)}</div>` : ''}<div class="small">Correct the report, then tap Submit again.</div></div></div>`
  : r && r.status === 'approved' && r.approved_by_name ? `<div class="alert info" style="margin-bottom:12px;display:flex;gap:10px">${ic('check')}<div><b>Approved by ${esc(r.approved_by_name)}</b>${r.approved_at ? ' · ' + fmtDate(r.approved_at, true) : ''}${r.review && r.review.note ? `<div>${esc(r.review.note)}</div>` : ''}${r.can && !r.can.edit ? '<div class="small">This report is locked. You can still download, print and share it.</div>' : ''}</div></div>` : '';

// ------------------------------------------------------------------ supervisor: approvals
const needSup = () => { if (isSup()) return true; DF.shell('dashboard'); $('#page').innerHTML = `<div class="empty">${ic('shield')}<div>Only the supervisor can open this page.</div></div>`; return false; };
DF.route('/sv/approvals', async () => {
  if (!needSup()) return; DF.shell('sv_appr');
  $('#page').innerHTML = `<div class="page-h"><div><h1>Approvals</h1><div class="sub">Reports submitted by technicians and waiting for your approval</div></div></div>
    ${DF.rfReminder()}${qErr ? `<div class="alert err" style="margin-bottom:12px"><b>${esc(errText(qErr))}</b></div>` : ''}
    <div class="card"><div class="card-b flush">${queue.length ? queue.map(q => `<div class="list-item" data-q="${esc(q.id)}"><span class="badge submitted">waiting</span>
      <div class="grow" style="min-width:0"><b>${esc(DF.repNo(q))}</b> <span class="xs muted">${esc(TYPE[q.type] || q.type || '')}</span><div class="small ellipsis">${esc(q.site_name || '')}${q.inspection_date ? ' · ' + esc(q.inspection_date) : ''}</div>
      <div class="xs muted">By ${esc(q.tech_name)} (${esc(q.tech_email || '')}) · sent ${fmtDate(q.submitted_at, true)} ${ageLbl(q.submitted_at)}${q.defects_count ? ` · <b style="color:var(--bad)">${q.defects_count} deficienc${q.defects_count > 1 ? 'ies' : 'y'}</b>` : ''}</div></div>${ic('back', 'ic flipx')}</div>`).join('')
      : `<div class="empty">${ic('check')}<div>Nothing is waiting for approval.</div></div>`}</div></div>`;
  $$('[data-q]').forEach(el => el.onclick = () => { const q = queue.find(x => x.id === el.dataset.q); DF.go(`/sv/report/${q.uid}/${q.report_id}?from=appr`); });
}, { nav: 'sv_appr' });

// ------------------------------------------------------------------ supervisor: users
DF.route('/sv/users', async () => {
  if (!needSup()) return; DF.shell('sv_users');
  $('#page').innerHTML = `<div class="empty"><span class="spin"></span></div>`;
  let people, sups, filers = [], team = [], teamErr = null, gone = []; try { [people, sups, filers, team, gone] = await Promise.all([C().sv.people(), C().sv.supervisors(), C().rf.filers().catch(() => []), C().team.access().catch(e => { teamErr = e; return []; }), C().sv.deletedList ? C().sv.deletedList() : []]); filerCount = filers.length; people = people.filter(p => !gone.some(g => g.uid === p.uid)); } catch (e) { $('#page').innerHTML = `<div class="empty">${esc(errText(e))}</div>`; return; }
  const tOf = p => team.find(t => t.uid === p.uid);
  const supOf = p => sups.find(s => s.uid === p.uid) || ((p.email || '').toLowerCase() === sups[0].email ? sups[0] : null);
  $('#page').innerHTML = `<div class="page-h"><div><h1>All users</h1><div class="sub">${people.length} account(s). An account appears here after its first sign-in with the updated app or website.</div></div></div>
    <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>User</th><th>Reports</th><th class="hide-m">Last seen</th><th>Supervisor</th><th title="View, download and print every submitted report (no edit, no approve, no delete)">Report File</th><th title="Sees all company sites and checklists, makes reports on them, joins team reports">Team checklists</th><th title="Big buttons, English + Arabic, one item at a time">Simple mode</th><th></th></tr></thead><tbody>${people.map(p => { const s = supOf(p); return `<tr>
      <td><b>${esc(p.name || '')}</b><div class="xs muted">${esc(p.email || '')}</div></td>
      <td class="small">${p.reports || 0}${p.waiting ? ` · <span class="badge submitted">${p.waiting} waiting</span>` : ''}${p.approved ? ` · <span class="badge approved">${p.approved} approved</span>` : ''}</td>
      <td class="hide-m small">${p.last_seen ? fmtDate(p.last_seen, true) : ''}</td>
      <td>${s && s.main ? '<span class="badge approved">main</span>' : p.uid === S.me.id ? '<span class="xs muted">you</span>' : `<label class="row nowrap" style="gap:6px"><input type="checkbox" data-sup="${esc(p.uid)}" ${s ? 'checked' : ''}> <span class="small">yes</span></label>`}</td>
      <td>${s ? '<span class="xs muted">–</span>' : `<label class="row nowrap" style="gap:6px"><input type="checkbox" data-rf="${esc(p.uid)}" ${filers.some(f => f.uid === p.uid) ? 'checked' : ''}> <span class="small">yes</span></label>`}</td>
      <td>${s ? '<span class="badge approved">admin</span>' : filers.some(f => f.uid === p.uid) ? '<span class="xs muted">– reports only</span>' : tOf(p) ? `<button class="btn sm ok" data-tm="${esc(p.uid)}" data-on="0">✓ ${L('Team checklists', 'قوائم الفريق')}</button>` : `<button class="btn sm" data-tm="${esc(p.uid)}" data-on="1">${L('Give access', 'منح الصلاحية')}</button>`}${!s && !tOf(p) && p.created && waitDays(p.created) < 7 ? ' <span class="badge submitted">New</span>' : ''}</td>
      <td>${s ? '' : `<label class="row nowrap" style="gap:6px"><input type="checkbox" data-sm="${esc(p.uid)}" ${!(tOf(p) && tOf(p).simple === false) ? 'checked' : ''} ${tOf(p) ? '' : 'disabled title="Give team access first"'}> <span class="small">on</span></label>`}</td>
      <td class="nowrap"><button class="btn sm" data-u="${esc(p.uid)}">${ic('doc')} Reports</button>${(s && s.main) || p.uid === S.me.id ? '' : ` <button class="btn sm danger" data-del="${esc(p.uid)}">${ic('trash')} ${L('Delete account', 'حذف الحساب')}</button>`}</td></tr>`; }).join('')}</tbody></table></div></div>
    ${gone.length ? `<details class="card" style="margin-top:10px;padding:10px 14px"><summary class="small"><b>${L('Deleted accounts', 'الحسابات المحذوفة')} (${gone.length})</b></summary><div class="small" style="margin-top:6px">${gone.map(g => `<div>${esc(g.name || '')} · <span class="muted">${esc(g.email || '')}</span> · ${L('deleted', 'حُذف')} ${esc(fmtDate(g.at, true))} ${L('by', 'بواسطة')} ${esc(g.by || '')} · ${L('reports', 'التقارير')}: ${g.reports === 'deleted' ? L('deleted', 'حُذفت') : L('kept', 'محفوظة')}</div>`).join('')}<div class="muted" style="margin-top:4px">${L('The same email can make a new account; it starts empty.', 'يمكن إنشاء حساب جديد بنفس البريد؛ يبدأ فارغاً.')}</div></div></details>` : ''}
    <div class="small muted" style="margin-top:8px">Report File: view, download, print and share every submitted report, and tick “Printed – hard copy saved” / “Sent to client”. Cannot edit, approve or delete. For the accountant (Mr. Kamal).</div>
    <div class="small muted" style="margin-top:4px">Team checklists: anyone can open an account, but sees only his own work until you give access. With access he sees all company sites and checklists, makes reports on them, and everything he makes is shared with the team at once. Removing it hides the company sites again; his reports stay.</div>
    ${teamErr ? `<div class="alert err" style="margin-top:8px">${L('Team checklists need the database rules 3.14 – publish them in Firebase (see the instructions).', 'قوائم الفريق تحتاج قواعد قاعدة البيانات 3.14 – انشرها في Firebase (راجع التعليمات).')}</div>` : ''}`;
  $('#page').insertAdjacentHTML('afterbegin', DF.rfReminder());
  $$('[data-u]').forEach(b => b.onclick = () => DF.go('/sv/user/' + b.dataset.u));
  // 3.15: delete an account (the same email can make a new account afterwards)
  $$('[data-del]').forEach(b => b.onclick = async () => { const p = people.find(x => x.uid === b.dataset.del); if (!p) return;
    let reps = []; try { reps = await C().sv.reports(p.uid); } catch {} const open = reps.filter(r => r.status === 'draft').length;
    const m = modal({ title: `${L('Delete the account of', 'حذف حساب')} ${esc(p.name || p.email)}?`, body: `<div class="small"><div class="muted">${esc(p.email || '')} · ${reps.length} ${L('report(s)', 'تقرير')} · ${open} ${L('not completed', 'غير مكتمل')}${tOf(p) ? ' · ' + L('team access', 'صلاحية الفريق') : ''}</div>
      <div style="margin-top:10px"><b>${L('His reports', 'تقاريره')}</b></div>
      <label class="row" style="gap:6px;margin-top:4px"><input type="radio" name="dk" value="keep" checked> ${L('Keep his reports (submitted reports stay in the Report Library, with his name)', 'الاحتفاظ بتقاريره (تبقى التقارير المرسلة في مكتبة التقارير باسمه)')} <span class="badge approved">${L('recommended', 'مقترح')}</span></label>
      <label class="row" style="gap:6px;margin-top:4px"><input type="radio" name="dk" value="del"> ${L('Delete all his reports (they go to the deleted list)', 'حذف كل تقاريره')}</label>
      <div style="margin-top:10px"><b>${L('His unfinished reports', 'تقاريره غير المكتملة')} (${open})</b></div>
      <label class="row" style="gap:6px;margin-top:4px"><input type="radio" name="dd" value="keep" checked> ${L('Keep (you see them in Not completed → All technicians)', 'الاحتفاظ (تراها في غير مكتمل ← كل الفنيين)')}</label>
      <label class="row" style="gap:6px;margin-top:4px"><input type="radio" name="dd" value="del"> ${L('Delete (Recycle bin, 30 days)', 'حذف (سلة المحذوفات 30 يوماً)')}</label>
      <div class="alert err" style="margin-top:10px">${L('His sign-in is removed and he is signed out at once. This cannot be undone. He can create a new account with the same email; it starts empty.', 'يُحذف تسجيل دخوله ويُسجَّل خروجه فوراً. لا يمكن التراجع. يمكنه إنشاء حساب جديد بنفس البريد ويبدأ فارغاً.')}</div>
      <label class="fld" style="margin-top:8px"><span>${L('Type DELETE to confirm', 'اكتب DELETE للتأكيد')}</span><input class="inp" id="dkTxt" autocomplete="off" style="max-width:180px"></label></div>`,
      foot: `<button class="btn" data-close>${L('Cancel', 'إلغاء')}</button><button class="btn primary" id="dkGo" disabled>${L('Delete account', 'حذف الحساب')}</button>` });
    const go = m.el.querySelector('#dkGo'), tx = m.el.querySelector('#dkTxt'); tx.oninput = () => { go.disabled = tx.value.trim().toUpperCase() !== 'DELETE'; };
    go.onclick = async () => { go.disabled = true; go.innerHTML = '<span class="spin"></span>';
      const keep = m.el.querySelector('[name=dk]:checked').value === 'keep', keepDrafts = m.el.querySelector('[name=dd]:checked').value === 'keep';
      try { const r = await C().sv.deleteAccount(p, { keep, keepDrafts }); m.close();
        toast(L(`Account deleted – ${p.name || p.email}` + (r.removed ? ` (${r.removed} report(s) removed)` : ''), `تم حذف الحساب – ${p.name || p.email}`)); DF.render(); }
      catch (e) { go.disabled = false; go.textContent = L('Delete account', 'حذف الحساب'); toast(errText(e), 'err'); } };
  });
  $$('[data-tm]').forEach(b => b.onclick = async () => { const p = people.find(x => x.uid === b.dataset.tm); const on = b.dataset.on === '1';
    const nSites = (S.sites || []).filter(x => x.team).length;
    if (!(await confirmDlg(on ? `Give <b>${esc(p.name)}</b> access to <b>team checklists</b>?<br><br>He will see <b>all ${nSites} company site(s)</b> and their checklists and can make reports on them. His own sites and checklists join the team, and everything he makes from now on is shared at once.` : `Remove team checklist access from <b>${esc(p.name)}</b>? The company sites are hidden from him at once (also in an app that is open). The reports he already made stay.`, { ok: on ? 'Give access' : 'Remove access', danger: !on }))) return;
    try { await C().team.setAccess(p, on); toast(on ? `${p.name} now has team checklist access – his app loads the company sites now` : 'Access removed'); DF.render(); } catch (e) { toast(errText(e), 'err'); } });
  $$('[data-sm]').forEach(cb => cb.onchange = async () => { try { await C().team.setPref(cb.dataset.sm, { simple: cb.checked }); toast(cb.checked ? 'Simple mode on' : 'Simple mode off'); } catch (e) { cb.checked = !cb.checked; toast(errText(e), 'err'); } });
  $$('[data-rf]').forEach(cb => cb.onchange = async () => { const p = people.find(x => x.uid === cb.dataset.rf); const on = cb.checked;
    if (!(await confirmDlg(on ? `Give <b>${esc(p.name)}</b> the <b>Report File</b> role?<br><br>They will see every submitted report of every technician and can download, print and share them, and tick “Printed” / “Sent to client”. They cannot edit, approve or delete.` : `Remove the Report File role from <b>${esc(p.name)}</b>? They will no longer see other people's reports.`, { ok: on ? 'Give Report File role' : 'Remove', danger: !on }))) { cb.checked = !on; return; }
    try { await C().rf.setFiler(p, on); filerCount = (filerCount || 0) + (on ? 1 : -1); toast(on ? 'Report File role given – it applies at their next sign-in (or when they reopen the app)' : 'Report File role removed'); DF.render(); } catch (e) { cb.checked = !on; toast(errText(e), 'err'); } });
  $$('[data-sup]').forEach(cb => cb.onchange = async () => { const p = people.find(x => x.uid === cb.dataset.sup);
    const on = cb.checked; if (!(await confirmDlg(on ? `Make <b>${esc(p.name)}</b> a supervisor? They will see every user and their reports, and can approve reports.` : `Remove <b>${esc(p.name)}</b> as supervisor?`, { ok: on ? 'Make supervisor' : 'Remove', danger: !on }))) { cb.checked = !on; return; }
    try { await C().sv.setSupervisor(p, on); toast(on ? 'Supervisor added – it applies at their next sign-in' : 'Supervisor removed'); } catch (e) { cb.checked = !on; toast(errText(e), 'err'); } });
}, { nav: 'sv_users' });

DF.route('/sv/user/:uid', async ({ uid }) => {
  if (!needSup()) return; DF.shell('sv_users');
  $('#page').innerHTML = `<div class="empty"><span class="spin"></span></div>`;
  let reps, people; try { [reps, people] = await Promise.all([C().sv.reports(uid), C().sv.people()]); } catch (e) { $('#page').innerHTML = `<div class="empty">${esc(errText(e))}</div>`; return; }
  const p = people.find(x => x.uid === uid) || {};
  const draw = f => { const list = reps.filter(r => !f || r.status === f);
    $('#svList').innerHTML = list.length ? list.map(r => `<tr data-r="${r.id}"><td><b>${esc(DF.repNo(r))}</b><div class="xs muted">${esc(TYPE[r.type] || r.type)}</div></td><td class="small">${esc(r.inspection_date || '')}</td><td><span class="badge ${DF.stCls(r)}">${DF.stLbl(r)}</span></td><td class="hide-m small">${fmtDate(r.updated_at, true)}</td></tr>`).join('') : '<tr><td colspan="4" class="empty">No reports</td></tr>';
    $$('#svList tr[data-r]').forEach(tr => tr.onclick = () => DF.go(`/sv/report/${uid}/${tr.dataset.r}`)); };
  $('#page').innerHTML = `<div class="page-h"><div><a class="btn sm ghost" href="#/sv/users">${ic('back')} All users</a><h1>${esc(p.name || 'User')}</h1><div class="sub">${esc(p.email || '')} · ${reps.length} report(s)</div></div>
    <select class="inp right" id="svF" style="max-width:180px"><option value="">All statuses</option><option value="submitted">Waiting approval</option><option value="approved">Approved</option><option value="draft">Draft</option></select></div>
    <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Report</th><th>Date</th><th>Status</th><th class="hide-m">Updated</th></tr></thead><tbody id="svList"></tbody></table></div></div>`;
  $('#svF').onchange = () => draw($('#svF').value); draw('');
}, { nav: 'sv_users' });

// ------------------------------------------------------------------ supervisor: report library (every report of every account, by folder)
const FOLDERS = [['ppm', 'PPM'], ['service', 'Service'], ['flowtest', 'Flow Test'], ['technical', 'Technical'], ['emergency', 'Emergency'], ['installation', 'Installation'], ['repair', 'Repair']];
const hasSvc = r => { if (r.type === 'service') return true; const v = (r.header || {}).service; return !!(v && Object.keys(v).length) && !DF.isSimple(r); };
let libCache = null;
DF.route('/sv/library', async ({ params }) => {
  if (!needSup()) return; DF.shell('sv_lib');
  const f = { t: params.get('t') || 'ppm', q: params.get('q') || '', u: params.get('u') || '', m: params.get('m') || '', s: params.get('s') || '' };
  $('#page').innerHTML = `<div class="empty"><span class="spin"></span><div>Loading all reports…</div></div>`;
  let people, all;
  try {
    people = await C().sv.people();
    const lists = await Promise.all(people.map(p => C().sv.library(p.uid).then(l => l.map(r => ({ ...r, _uid: p.uid, _maker: p.name || p.email || '' }))).catch(() => [])));
    all = lists.flat(); libCache = all;
  } catch (e) { $('#page').innerHTML = `<div class="empty">${esc(errText(e))}</div>`; return; }
  const inFolder = (r, t) => t === 'service' ? hasSvc(r) : r.type === t;
  const months = [...new Set(all.map(r => String(r.inspection_date || '').slice(0, 7)).filter(Boolean))].sort().reverse();
  const mName = m => { const [y, mo] = m.split('-'); return new Date(+y, +mo - 1, 1).toLocaleString('en', { month: 'short', year: 'numeric' }); };
  const num = r => f.t === 'service' ? DF.Render.serviceNo(r) : DF.repNo(r);
  const list = all.filter(r => inFolder(r, f.t) && (!f.u || r._uid === f.u) && (!f.m || String(r.inspection_date || '').startsWith(f.m)) && (!f.s || r.status === f.s)
    && (!f.q || [DF.repNo(r), DF.Render.serviceNo(r), r.site_name, r.client_name, (r.header || {}).client_name].join(' ').toLowerCase().includes(f.q.toLowerCase())))
    .sort((a, b) => String(b.inspection_date || b.updated_at || '').localeCompare(String(a.inspection_date || a.updated_at || '')));
  const link = o => '#/sv/library?' + new URLSearchParams(Object.entries({ ...f, ...o }).filter(([, v]) => v));
  try { filing = await C().rf.filing(); } catch {}
  $('#page').innerHTML = `${DF.rfReminder()}<div class="page-h"><div><h1>Report Library</h1><div class="sub">Every report of every technician – open, download or share at any time</div></div></div>
    <div class="lib-tabs">${FOLDERS.map(([k, n]) => `<a class="lib-tab ${f.t === k ? 'on' : ''}" href="${link({ t: k })}">${n}<i>${all.filter(r => inFolder(r, k)).length}</i></a>`).join('')}</div>
    <div class="card"><form class="card-h" id="libF" style="gap:8px;flex-wrap:wrap">
      <div class="search grow" style="min-width:200px">${ic('search')}<input class="inp" name="q" placeholder="Search site or report no." value="${esc(f.q)}"></div>
      <select class="inp" name="u" style="width:auto;max-width:200px"><option value="">All technicians</option>${people.map(p => `<option value="${esc(p.uid)}" ${f.u === p.uid ? 'selected' : ''}>${esc(p.name || p.email)}</option>`).join('')}</select>
      <select class="inp" name="m" style="width:auto"><option value="">All months</option>${months.map(m => `<option value="${m}" ${f.m === m ? 'selected' : ''}>${mName(m)}</option>`).join('')}</select>
      <select class="inp" name="s" style="width:auto"><option value="">All status</option>${['draft', 'submitted', 'approved'].map(x => `<option value="${x}" ${f.s === x ? 'selected' : ''}>${x[0].toUpperCase() + x.slice(1)}</option>`).join('')}</select>
      <input type="hidden" name="t" value="${f.t}"><button class="btn navy">Apply</button></form>
    <div id="libList">${list.length ? list.map((r, i) => `<div class="lib-row" data-k="${i}"><div class="grow" style="min-width:0"><div class="row nowrap" style="gap:8px"><b class="ellipsis">${esc(num(r))}</b><span class="badge ${DF.stCls(r)}">${DF.stLbl(r)}</span></div>
        <div class="small ellipsis">${esc(r.site_name || '')}${f.t === 'service' && ((r.header || {}).service || {}).client ? ` · signed by ${esc(((r.header.service.client) || {}).name || 'client')}` : ''}</div>
        <div class="xs muted">${esc(r._maker)} · ${fmtDate(r.inspection_date)}${r.approved_by_name ? ` · approved by ${esc(r.approved_by_name)}` : ''}</div>${r.status !== 'draft' || r.submitted_once ? trackLbls(r) : ''}</div>
        <div class="row nowrap lib-act"><button class="btn sm" data-a="open">${ic('eye')}<span class="hide-m">Open</span></button><button class="btn sm" data-a="pdf">${ic('pdf')}<span class="hide-m">PDF</span></button><button class="btn sm" data-a="share">${ic('share')}<span class="hide-m">Share</span></button><button class="btn sm ghost" data-a="del" title="Delete">${ic('trash')}</button></div></div>`).join('')
      : `<div class="empty">${ic('doc')}<div>No reports in this folder${f.q || f.u || f.m || f.s ? ' for these filters' : ''}.</div></div>`}</div>
    <div class="card-b small muted" style="text-align:center">${list.length} report(s)</div></div>`;
  $('#libF').onsubmit = e => { e.preventDefault(); DF.go('/sv/library?' + new URLSearchParams([...new FormData(e.target)].filter(([, v]) => v))); };
  const pdfOf = async r => { const rep = await C().sv.report(r._uid, r.id); return f.t === 'service' ? DF.Render.buildServicePdf(rep, rep.company || S.company) : DF.Render.buildPdf(rep, rep.company || S.company, a => a.url); };
  const fileName = r => `${num(r)}_${(r.site_name || 'site').replace(/[^\w]+/g, '_')}.pdf`.replace(/[^\w.\- ]+/g, '_');
  $$('.lib-row').forEach(row => row.onclick = async e => {
    const b = e.target.closest('[data-a]'); const r = list[+row.dataset.k]; const a = b ? b.dataset.a : 'open';
    if (a === 'open') { DF.go(`/sv/report/${r._uid}/${r.id}?from=lib${f.t === 'service' ? '&view=service' : ''}`); return; }
    if (a === 'pdf' || a === 'share') { const t = toast('Making the PDF…', 'ok', 2500);
      try { const doc = await pdfOf(r); const blob = doc.output('blob'); const name = fileName(r);
        if (a === 'share' && !DF.native() && navigator.canShare && navigator.canShare({ files: [new File([blob], name, { type: 'application/pdf' })] })) await navigator.share({ files: [new File([blob], name, { type: 'application/pdf' })], title: num(r) }).catch(() => {});
        else await DF.saveFile(blob, name); } catch (err) { toast('PDF failed: ' + err.message, 'err'); } finally { if (t && t.remove) t.remove(); } return; }
    if (a === 'del') { if (!(await confirmDlg(`Delete report <b>${esc(num(r))}</b> made by ${esc(r._maker)}? It is removed from the library and from the technician's list.`, { danger: true, ok: 'Delete' }))) return;
      try { await C().sv.remove(r._uid, r.id); C().sv.dropQueue(r._uid + '_' + r.id); toast('Report deleted'); DF.go(location.hash.slice(1)); } catch (err) { toast(errText(err), 'err'); } }
  });
}, { nav: 'sv_lib' });

const trackLbls = r => { const f = filing.get(r._uid + '_' + r.id) || {}; return `<div class="trk-l"><span class="tk ${f.printed ? 'on' : ''}">${f.printed ? '✓' : '☐'} ${L('Printed – hard copy saved', 'مطبوع – النسخة الورقية محفوظة')}</span><span class="tk ${f.sent ? 'on' : ''}">${f.sent ? '✓' : '☐'} ${L('Sent to client', 'أُرسل للعميل')}</span></div>`; };

// ------------------------------------------------------------------ Report File (accountant): every submitted report, read only
const stOf = r => r.status === 'approved' ? ['approved', L('Approved', 'معتمد')] : r.status === 'submitted' && r.type !== 'ppm' ? (r.correcting ? ['returned', L('Being corrected', 'قيد التصحيح')] : ['completed', L('Generated', 'نهائي')]) : r.status === 'submitted' ? ['submitted', L('Waiting approval', 'بانتظار الاعتماد')] : ['returned', L('Returned for correction', 'أُعيد للتصحيح')];
const needFiler = () => { if (isFiler() || isSup()) return true; DF.shell('dashboard'); $('#page').innerHTML = `<div class="empty">${ic('shield')}<div>${L('This page is for the Report File account. Ask the administrator to give you the Report File role.', 'هذه الصفحة لحساب ملف التقارير. اطلب من المدير منحك صلاحية ملف التقارير.')}</div></div>`; return false; };
async function rfLoad(force) {
  if (rfCache && !force) return rfCache;
  const people = await C().sv.people();
  const lists = await Promise.all(people.map(p => C().rf.library(p.uid).then(l => l.map(r => ({ ...r, _uid: p.uid, _maker: p.name || p.email || '' }))).catch(e => { console.warn('rf', p.uid, e); return []; })));
  rfCache = lists.flat(); return rfCache;
}
const rfNum = (r, svc) => svc ? DF.Render.serviceNo(r) : DF.repNo(r);
const rfFile = (r, svc) => `${rfNum(r, svc)}_${(r.site_name || 'site').replace(/[^\w]+/g, '_')}.pdf`.replace(/[^\w.\- ]+/g, '_');
async function rfPdf(r, svc) { const rep = await C().sv.report(r._uid, r.id); return svc ? DF.Render.buildServicePdf(rep, rep.company || S.company) : DF.Render.buildPdf(rep, rep.company || S.company, a => a.url); }
// print: the website opens the printer dialog; the app opens the share sheet (Print is one of its choices)
async function printBlob(blob, name) {
  if (DF.native() || window.DF_ART) return DF.saveFile(blob, name);
  const url = URL.createObjectURL(blob); const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0'; f.src = url; document.body.appendChild(f);
  f.onload = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch { window.open(url, '_blank'); } setTimeout(() => { f.remove(); URL.revokeObjectURL(url); }, 120000); };
}
// several PDFs in one ZIP file (stored, no extra library)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = t[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }; })();
function makeZip(files) { // files: [{ name, data: Uint8Array }]
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0; const used = new Set();
  const d = new Date(), dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF, dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF;
  for (const f of files) { let nm = f.name, k = 1; while (used.has(nm)) nm = f.name.replace(/(\.pdf)?$/, `_${++k}$1`); used.add(nm);
    const n = enc.encode(nm), crc = CRC(f.data), sz = f.data.length;
    const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(10, dt, true); h.setUint16(12, dd, true); h.setUint32(14, crc, true); h.setUint32(18, sz, true); h.setUint32(22, sz, true); h.setUint16(26, n.length, true);
    parts.push(new Uint8Array(h.buffer), n, f.data);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(12, dt, true); c.setUint16(14, dd, true); c.setUint32(16, crc, true); c.setUint32(20, sz, true); c.setUint32(24, sz, true); c.setUint16(28, n.length, true); c.setUint32(42, off, true);
    cen.push(new Uint8Array(c.buffer), n); off += 30 + n.length + sz; }
  const cs = cen.reduce((a, b) => a + b.length, 0); const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...cen, new Uint8Array(e.buffer)], { type: 'application/zip' });
}
DF.makeZip = makeZip;
async function rfTick(r, which) { const k = r._uid + '_' + r.id; const cur = filing.get(k) || {}; const on = !cur[which];
  filing.set(k, { ...cur, uid: r._uid, rid: r.id, [which]: on ? { by: (S.me || {}).name || '', at: new Date().toISOString().slice(0, 19).replace('T', ' ') } : null });
  C().rf.tick(r._uid, r.id, which, on).catch(e => toast(errText(e), 'err'));
  updateCounts(); return on; }

DF.route('/rf', async ({ params }) => {
  if (!needFiler()) return; DF.shell(params.get('pr') === '0' ? 'rf_np' : params.get('se') === '0' ? 'rf_ns' : 'rf');
  const f = { t: params.get('t') || 'ppm', q: params.get('q') || '', c: params.get('c') || '', m: params.get('m') || '', s: params.get('s') || '', pr: params.get('pr') || '', se: params.get('se') || '' };
  if (!rfCache) $('#page').innerHTML = `<div class="empty"><span class="spin"></span><div>${L('Loading all reports…', 'جاري تحميل كل التقارير…')}</div></div>`;
  let all; try { all = await rfLoad(params.get('reload') === '1'); } catch (e) { $('#page').innerHTML = `<div class="empty">${ic('warn')}<div>${esc(errText(e))}</div></div>`; return; }
  const fk = r => filing.get(r._uid + '_' + r.id) || {};
  const inFolder = (r, t) => t === 'service' ? hasSvc(r) : r.type === t;
  const anyTrack = f.pr || f.se; // the 'not printed / not sent' pages cover every folder
  const months = [...new Set(all.map(r => String(r.inspection_date || '').slice(0, 7)).filter(Boolean))].sort().reverse();
  const clients = [...new Set(all.map(r => r.client_name).filter(Boolean))].sort();
  const mName = m => { const [y, mo] = m.split('-'); return new Date(+y, +mo - 1, 1).toLocaleString(window.DF_LANG === 'en' ? 'en' : 'ar', { month: 'short', year: 'numeric' }); };
  const svc = f.t === 'service' && !anyTrack;
  const list = all.filter(r => (anyTrack || inFolder(r, f.t)) && (!f.c || r.client_name === f.c) && (!f.m || String(r.inspection_date || '').startsWith(f.m)) && (!f.s || stOf(r)[0] === f.s)
    && (f.pr !== '0' || !fk(r).printed) && (f.pr !== '1' || fk(r).printed) && (f.se !== '0' || !fk(r).sent) && (f.se !== '1' || fk(r).sent)
    && (!f.q || [DF.repNo(r), DF.Render.serviceNo(r), r.site_name, r.client_name].join(' ').toLowerCase().includes(f.q.toLowerCase())))
    .sort((a, b) => String(b.inspection_date || b.updated_at || '').localeCompare(String(a.inspection_date || a.updated_at || '')));
  const thisM = new Date().toISOString().slice(0, 7);
  const k = { month: all.filter(r => String(r.inspection_date || r.updated_at || '').startsWith(thisM)).length, wait: all.filter(r => r.status === 'submitted' && r.type === 'ppm').length, np: all.filter(r => !fk(r).printed).length, ns: all.filter(r => !fk(r).sent).length };
  const link = o => '#/rf?' + new URLSearchParams(Object.entries({ ...f, ...o }).filter(([, v]) => v));
  const sel = new Set();
  $('#page').innerHTML = `<div class="page-h"><div><h1>${f.pr === '0' ? L('Not printed yet', 'لم يُطبع بعد') : f.se === '0' ? L('Not sent to client', 'لم يُرسل للعميل') : L('Report File', 'ملف التقارير')}</h1><div class="sub">${L('All submitted reports – open, download, print and send to the client', 'كل التقارير المُقدَّمة – فتح وتحميل وطباعة وإرسال للعميل')}</div></div><a class="btn right" href="${link({ reload: '1' })}" title="Refresh">${ic('refresh')}</a></div>
    <div class="kpis rf-k"><a class="kpi" href="#/rf"><span>${L('This month', 'هذا الشهر')}</span><b>${k.month}</b></a><a class="kpi" href="${link({ s: 'submitted', pr: '', se: '' })}"><span>${L('Waiting approval', 'بانتظار الاعتماد')}</span><b style="color:#b06a00">${k.wait}</b></a><a class="kpi" href="#/rf?pr=0"><span>${L('Not printed yet', 'لم يُطبع بعد')}</span><b style="color:var(--bad)">${k.np}</b></a><a class="kpi" href="#/rf?se=0"><span>${L('Not sent to client', 'لم يُرسل للعميل')}</span><b style="color:var(--bad)">${k.ns}</b></a></div>
    ${anyTrack ? '' : `<div class="lib-tabs">${FOLDERS.map(([t, n]) => `<a class="lib-tab ${f.t === t ? 'on' : ''}" href="${link({ t })}">${n}<i>${all.filter(r => inFolder(r, t)).length}</i></a>`).join('')}</div>`}
    <div class="card"><form class="card-h" id="rfF" style="gap:8px;flex-wrap:wrap">
      <div class="search grow" style="min-width:200px">${ic('search')}<input class="inp" name="q" placeholder="Search site, client or report no." value="${esc(f.q)}"></div>
      <select class="inp" name="c" style="width:auto;max-width:200px"><option value="">All clients</option>${clients.map(c => `<option ${f.c === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      <select class="inp" name="m" style="width:auto"><option value="">All months</option>${months.map(m => `<option value="${m}" ${f.m === m ? 'selected' : ''}>${mName(m)}</option>`).join('')}</select>
      <select class="inp" name="s" style="width:auto"><option value="">All status</option><option value="submitted" ${f.s === 'submitted' ? 'selected' : ''}>${L('Waiting approval', 'بانتظار الاعتماد')}</option><option value="approved" ${f.s === 'approved' ? 'selected' : ''}>${L('Approved', 'معتمد')}</option><option value="completed" ${f.s === 'completed' ? 'selected' : ''}>${L('Generated (no approval needed)', 'نهائي (لا يحتاج اعتماد)')}</option><option value="returned" ${f.s === 'returned' ? 'selected' : ''}>${L('Returned for correction', 'أُعيد للتصحيح')}</option></select>
      <input type="hidden" name="t" value="${f.t}">${f.pr ? `<input type="hidden" name="pr" value="${f.pr}">` : ''}${f.se ? `<input type="hidden" name="se" value="${f.se}">` : ''}<button class="btn navy">Apply</button></form>
    <div class="rf-bulk"><label class="row nowrap" style="gap:6px"><input type="checkbox" id="rfAll"> <span class="small">${L('Select all', 'تحديد الكل')}</span></label><span class="small muted" id="rfSelN"></span><span class="grow"></span>
      <button class="btn sm navy" id="rfZip">${ic('download')} ${L('Download ZIP', 'تحميل ZIP')}</button><button class="btn sm ok" id="rfMp">✓ ${L('Mark printed', 'تعليم كمطبوع')}</button><button class="btn sm ok" id="rfMs">✓ ${L('Mark sent to client', 'تعليم كمُرسل للعميل')}</button></div>
    <div id="rfList">${list.length ? list.map((r, i) => { const st = stOf(r), fl = fk(r); return `<div class="lib-row rf-row" data-k="${i}"><input type="checkbox" class="rf-cb" data-sel="${i}">
      <div class="grow" style="min-width:0"><div class="row nowrap" style="gap:8px"><b class="ellipsis">${esc(rfNum(r, svc))}</b><span class="badge ${st[0] === 'returned' ? 'bad' : st[0] === 'completed' ? 'approved' : st[0]}">${st[1]}</span></div>
        <div class="small ellipsis">${esc(r.site_name || '')}${r.client_name ? ' · ' + esc(r.client_name) : ''}</div>
        <div class="xs muted">${esc(r._maker)} · ${fmtDate(r.inspection_date)}${r.approved_by_name && r.status === 'approved' ? ` · ${L('approved by', 'اعتمده')} ${esc(r.approved_by_name)}` : ''}</div>
        <div class="rf-tk"><button class="tk ${fl.printed ? 'on' : ''}" data-a="printed">${fl.printed ? '✓' : '☐'} ${L('Printed – hard copy saved', 'مطبوع – النسخة الورقية محفوظة')}</button><button class="tk ${fl.sent ? 'on' : ''}" data-a="sent">${fl.sent ? '✓' : '☐'} ${L('Sent to client', 'أُرسل للعميل')}</button></div></div>
      <div class="row nowrap lib-act"><button class="btn sm" data-a="open">${ic('eye')}<span class="hide-m">${L('Open', 'فتح')}</span></button><button class="btn sm" data-a="pdf">${ic('pdf')}<span class="hide-m">PDF</span></button><button class="btn sm" data-a="print">${ic('print')}<span class="hide-m">${L('Print', 'طباعة')}</span></button><button class="btn sm" data-a="share">${ic('share')}<span class="hide-m">${L('Share', 'مشاركة')}</span></button></div></div>`; }).join('')
      : `<div class="empty">${ic('doc')}<div>${L('No reports here.', 'لا توجد تقارير هنا.')}</div></div>`}</div>
    <div class="card-b small muted" style="text-align:center">${list.length} ${L('report(s)', 'تقرير')}</div></div>`;
  $('#rfF').onsubmit = e => { e.preventDefault(); DF.go('/rf?' + new URLSearchParams([...new FormData(e.target)].filter(([, v]) => v))); };
  const selN = () => { $('#rfSelN').textContent = sel.size ? L(`${sel.size} selected`, `${sel.size} محدد`) : ''; };
  $$('.rf-cb').forEach(cb => { cb.onclick = e => e.stopPropagation(); cb.onchange = () => { cb.checked ? sel.add(+cb.dataset.sel) : sel.delete(+cb.dataset.sel); selN(); }; });
  $('#rfAll').onchange = () => { $$('.rf-cb').forEach(cb => { cb.checked = $('#rfAll').checked; cb.checked ? sel.add(+cb.dataset.sel) : sel.delete(+cb.dataset.sel); }); selN(); };
  const chosen = () => sel.size ? [...sel].map(i => list[i]) : null;
  $('#rfZip').onclick = async () => { const l = chosen() || list; if (!l.length) return; if (l.length > 60 && !(await confirmDlg(L(`Make a ZIP of ${l.length} reports? This can take a few minutes.`, `إنشاء ملف ZIP لـ ${l.length} تقرير؟ قد يستغرق بضع دقائق.`)))) return;
    const t = toast(L('Making the ZIP…', 'جاري إنشاء ملف ZIP…'), 'ok', 600000); const files = [];
    try { for (let i = 0; i < l.length; i++) { if (t && t.firstChild) t.textContent = L(`Making PDF ${i + 1} of ${l.length}…`, `جاري إنشاء PDF ${i + 1} من ${l.length}…`); const doc = await rfPdf(l[i], svc); files.push({ name: rfFile(l[i], svc), data: new Uint8Array(doc.output('arraybuffer')) }); }
      await DF.saveFile(makeZip(files), `Reports_${(f.m || thisM)}_${l.length}.zip`); } catch (e) { toast('ZIP failed: ' + e.message, 'err'); } finally { if (t && t.remove) t.remove(); } };
  const bulk = which => async () => { const l = chosen(); if (!l) { toast(L('Select reports first (tick the boxes)', 'حدد التقارير أولاً'), 'warn'); return; } l.forEach(r => { const fl = fk(r); if (!fl[which]) rfTick(r, which); }); toast(L('Done', 'تم')); setTimeout(() => DF.render(), 200); };
  $('#rfMp').onclick = bulk('printed'); $('#rfMs').onclick = bulk('sent');
  $$('.rf-row').forEach(row => row.onclick = async e => {
    if (e.target.closest('.rf-cb')) return; const b = e.target.closest('[data-a]'); const r = list[+row.dataset.k]; const a = b ? b.dataset.a : 'open';
    if (a === 'printed' || a === 'sent') { const on = rfTick(r, a); b.classList.toggle('on', on); b.textContent = `${on ? '✓' : '☐'} ${a === 'printed' ? L('Printed – hard copy saved', 'مطبوع – النسخة الورقية محفوظة') : L('Sent to client', 'أُرسل للعميل')}`; return; }
    if (a === 'open') { DF.go(`/rf/report/${r._uid}/${r.id}${svc ? '?view=service' : ''}`); return; }
    const t = toast(L('Making the PDF…', 'جاري إنشاء ملف PDF…'), 'ok', 2500);
    try { const doc = await rfPdf(r, svc); const blob = doc.output('blob'); const name = rfFile(r, svc);
      if (a === 'print') await printBlob(blob, name);
      else if (a === 'share' && !DF.native() && navigator.canShare && navigator.canShare({ files: [new File([blob], name, { type: 'application/pdf' })] })) await navigator.share({ files: [new File([blob], name, { type: 'application/pdf' })], title: name }).catch(() => {});
      else await DF.saveFile(blob, name); } catch (err) { toast('PDF failed: ' + err.message, 'err'); } finally { if (t && t.remove) t.remove(); }
  });
}, { nav: 'rf' });

DF.route('/rf/report/:uid/:id', async ({ uid, id, params }) => {
  if (!needFiler()) return; DF.shell('rf');
  $('#page').innerHTML = `<div class="empty"><span class="spin"></span><div>${L('Loading the report…', 'جاري تحميل التقرير…')}</div></div>`;
  let rep; try { rep = await C().sv.report(uid, id); } catch (e) { $('#page').innerHTML = `<div class="empty">${esc(errText(e))}</div>`; return; }
  if (!rep || rep.deleted) { $('#page').innerHTML = `<div class="empty">${ic('warn')}<div>${L('This report was deleted by the administrator.', 'حذف المدير هذا التقرير.')}</div><a class="btn" href="#/rf">${ic('back')}</a></div>`; return; }
  const svcV = params.get('view') === 'service', r = { ...rep, _uid: uid }; const st = stOf(rep); const people = rfCache ? null : await C().sv.people().catch(() => []);
  r._maker = (rfCache && (rfCache.find(x => x._uid === uid) || {})._maker) || ((people || []).find(p => p.uid === uid) || {}).name || rep.created_by_name || '';
  const fl = () => filing.get(uid + '_' + rep.id) || {};
  const tkBtn = w => `<button class="tk ${fl()[w] ? 'on' : ''}" data-tk="${w}">${fl()[w] ? '✓' : '☐'} ${w === 'printed' ? L('Printed – hard copy saved', 'مطبوع – النسخة الورقية محفوظة') : L('Sent to client', 'أُرسل للعميل')}</button>`;
  $('#page').innerHTML = `<div class="rpt-toolbar no-print" style="margin:-20px -20px 0;border-radius:0;flex-wrap:wrap">
    <a class="btn sm" href="#/rf${svcV ? '?t=service' : ''}">${ic('back')}</a><b class="grow ellipsis">${esc(svcV ? DF.Render.serviceNo(rep) : DF.repNo(rep))} · ${esc(rep.site_name || '')}<span class="xs muted"> · ${esc(r._maker)}</span></b><span class="badge ${st[0] === 'returned' ? 'bad' : st[0] === 'completed' ? 'approved' : st[0]}">${st[1]}</span>
    <button class="btn sm" id="rPdf">${ic('pdf')}<span class="hide-m">PDF</span></button>${hasSvc(rep) ? `<button class="btn sm" id="rSvc">${ic('sign')}<span class="hide-m">${L('Service Report', 'تقرير الخدمة')}</span></button>` : ''}<button class="btn sm" id="rPrint">${ic('print')}<span class="hide-m">${L('Print', 'طباعة')}</span></button><button class="btn sm" id="rShare">${ic('share')}<span class="hide-m">${L('Share', 'مشاركة')}</span></button><button class="btn sm" id="rHist">${ic('hist')}<span class="hide-m">${L('History', 'السجل')}</span></button></div>
    <div class="card rf-tkbar"><div class="card-b row" style="gap:8px;flex-wrap:wrap"><span class="small muted">${L('Office record:', 'سجل المكتب:')}</span><span id="tkWrap">${tkBtn('printed')}${tkBtn('sent')}</span></div></div>
    <div class="rpt-bg" style="margin:0 -20px">${svcV ? DF.Render.serviceHtml(rep, rep.company, a => a.url) : DF.Render.html(rep, rep.company, a => a.url)}</div>`;
  const drawTk = () => { $('#tkWrap').innerHTML = tkBtn('printed') + tkBtn('sent'); $$('[data-tk]').forEach(b => b.onclick = () => { rfTick(r, b.dataset.tk); drawTk(); }); }; drawTk();
  const mk = async (svc) => { const doc = svc ? await DF.Render.buildServicePdf(rep, rep.company || S.company) : await DF.Render.buildPdf(rep, rep.company || S.company, a => a.url); return [doc.output('blob'), rfFile(r, svc)]; };
  const run = fn => async () => { const t = toast(L('Making the PDF…', 'جاري إنشاء ملف PDF…'), 'ok', 2500); try { await fn(); } catch (e) { toast('PDF failed: ' + e.message, 'err'); } finally { if (t && t.remove) t.remove(); } };
  $('#rPdf').onclick = run(async () => { const [b, n] = await mk(svcV); await DF.saveFile(b, n); });
  if ($('#rSvc')) $('#rSvc').onclick = run(async () => { const [b, n] = await mk(true); await DF.saveFile(b, n); });
  $('#rPrint').onclick = run(async () => { const [b, n] = await mk(svcV); await printBlob(b, n); });
  $('#rShare').onclick = run(async () => { const [b, n] = await mk(svcV); const file = new File([b], n, { type: 'application/pdf' }); if (!DF.native() && navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: n }).catch(() => {}); else await DF.saveFile(b, n); });
  $('#rHist').onclick = async () => {
    let ev = []; try { ev = await C().rf.history(uid, rep.id); } catch {}
    const rows = ev.map(e => [e.at, e.kind === 'submit' ? L(`Submitted by ${e.tech_name}`, `قدّمه ${e.tech_name}`) : e.kind === 'approve' ? L(`Approved by ${e.by}`, `اعتمده ${e.by}`) : L(`Returned for correction by ${e.by}`, `أعاده للتصحيح ${e.by}`)]);
    if (!ev.some(e => e.kind === 'approve') && rep.approved_at) rows.push([rep.approved_at, L(`Approved by ${rep.approved_by_name}`, `اعتمده ${rep.approved_by_name}`)]);
    if (!ev.some(e => e.kind === 'submit') && rep.submitted_at) rows.push([rep.submitted_at, L(`Submitted by ${r._maker}`, `قدّمه ${r._maker}`)]);
    const f = fl(); if (f.printed) rows.push([f.printed.at, '✓ ' + L(`Printed – hard copy saved – ${f.printed.by}`, `مطبوع – النسخة الورقية محفوظة – ${f.printed.by}`)]); if (f.sent) rows.push([f.sent.at, '✓ ' + L(`Sent to client – ${f.sent.by}`, `أُرسل للعميل – ${f.sent.by}`)]);
    rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    modal({ title: L('Report history', 'سجل التقرير') + ' · ' + esc(DF.repNo(rep)), body: rows.length ? `<div class="hist-l">${rows.map(x => `<div><span class="xs muted">${fmtDate(x[0], true)}</span><div>${esc(x[1])}</div></div>`).join('')}</div>` : `<div class="muted">${L('No history yet.', 'لا يوجد سجل بعد.')}</div>`, foot: `<button class="btn" data-close>${L('Close', 'إغلاق')}</button>` });
  };
}, { nav: 'rf' });

// ------------------------------------------------------------------ supervisor: one report
DF.route('/sv/report/:uid/:id', async ({ uid, id, params }) => {
  if (!needSup()) return; DF.shell(params.get('from') === 'appr' ? 'sv_appr' : params.get('from') === 'lib' ? 'sv_lib' : 'sv_users');
  $('#page').innerHTML = `<div class="empty"><span class="spin"></span><div>Loading the report…</div></div>`;
  let rep; try { rep = await C().sv.report(uid, id); } catch (e) { $('#page').innerHTML = `<div class="empty">${esc(errText(e))}</div>`; return; }
  const back = params.get('from') === 'appr' ? '#/sv/approvals' : params.get('from') === 'lib' ? '#/sv/library' + (params.get('view') === 'service' ? '?t=service' : '') : '#/sv/user/' + uid;
  if (!rep || rep.deleted) { C().sv.dropQueue(uid + '_' + id); $('#page').innerHTML = `<div class="empty">${ic('warn')}<div>This report was deleted by its owner.</div><a class="btn" href="${back}">${ic('back')} Back</a></div>`; return; }
  const p = (queue.find(q => q.uid === uid) || {});
  $('#page').innerHTML = `<div class="rpt-toolbar no-print" style="margin:-20px -20px 0;border-radius:0">
    <a class="btn sm" href="${back}">${ic('back')}</a><b class="grow ellipsis">${esc(DF.repNo(rep))} · ${esc(rep.site_name || '')}<span class="xs muted"> · ${esc(p.tech_name || rep.created_by_name || '')}</span></b><span class="badge ${DF.stCls(rep)}">${DF.stLbl(rep)}</span>
    <button class="btn sm" id="sPdf">${ic('pdf')}<span class="hide-m">PDF</span></button>
    ${rep.type === 'ppm' && rep.status !== 'draft' ? `<button class="btn sm" id="sRet">${ic('back')} Return</button>` : ''}
    ${rep.type === 'ppm' && rep.status !== 'approved' ? `<button class="btn sm ok" id="sAp">${ic('check')} Approve</button>` : ''}</div>
    <div style="padding:12px 0 0">${DF.reviewBanner(rep)}</div>
    <div class="rpt-bg" style="margin:0 -20px">${params.get('view') === 'service' ? DF.Render.serviceHtml(rep, rep.company, a => a.url) : DF.Render.html(rep, rep.company, a => a.url)}</div>`;
  const act = async (a, note) => { try { await C().sv.review(uid, rep.id, a, note); toast(a === 'approve' ? `Report ${DF.repNo(rep)} approved – the technician is notified` : `Report ${DF.repNo(rep)} returned to the technician`); DF.go(back.slice(1)); } catch (e) { toast(errText(e), 'err'); } };
  const svcView = params.get('view') === 'service';
  if (svcView) { const bn = document.createElement('div'); bn.className = 'card'; bn.style.margin = '12px 0 0'; bn.innerHTML = `<div class="card-b row" style="gap:10px"><div class="grow"><b>Service Report ${esc(DF.Render.serviceNo(rep))}</b><div class="small muted">The client-signed page of this visit. Shown below. The full PPM report is in the PPM folder.</div></div></div>`; const tb = $('#page .rpt-toolbar'); tb.after(bn); }
  $('#sPdf').onclick = async () => { try { if (svcView) { const doc = await DF.Render.buildServicePdf(rep, rep.company || S.company); await DF.saveFile(doc.output('blob'), `${DF.Render.serviceNo(rep)}_${(rep.site_name || 'site').replace(/[^\w]+/g, '_')}.pdf`); return; } const doc = await DF.Render.buildPdf(rep, rep.company, a => a.url); await DF.saveFile(doc.output('blob'), `${DF.repNo(rep)}_${(rep.site_name || 'site').replace(/[^\w]+/g, '_')}.pdf`); } catch (e) { toast('PDF failed: ' + e.message, 'err'); } };
  if ($('#sAp')) $('#sAp').onclick = async () => { const note = await promptDlg('Approve report ' + esc(DF.repNo(rep)), { label: 'Note to the technician (optional)', textarea: true, ok: 'Approve' }); if (note !== null) act('approve', note); };
  if ($('#sRet')) $('#sRet').onclick = async () => { const note = await promptDlg('Return report ' + esc(DF.repNo(rep)), { label: 'What must be corrected?', textarea: true, ok: 'Return to technician' }); if (note !== null) act('return', note); };
}, { nav: 'sv_appr' });

const errText = e => /permission|insufficient/i.test(String(e && (e.code || e.message))) ? 'Not allowed. Check that the new database rules are published, then sign in again.' : (e && e.message) || String(e);
})();
