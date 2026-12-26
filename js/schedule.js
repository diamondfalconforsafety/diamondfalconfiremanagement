/* Diamond Falcon Fire Management — monthly visit schedule (3.16).
   The schedule of each month is made automatically on the 1st from the Visit plan (sites + visit months):
   sites and weeks only. The administrator and Mr. Kamal (Report File) assign the technicians and the dates
   and can change everything; the people concerned get a notification (in the app, and on the phone).
   A visit turns "Submitted" by itself when its report is sent. Everything is in English and Arabic. */
(function () {
'use strict';
if (!window.DF_OPEN || !window.DF_CLOUD) return;
const { esc, $, $$, ic, toast, modal, confirmDlg } = DF;
const S = DF.state;
const C = () => DF.Cloud;
const db = () => firebase.firestore();
const isSup = () => !!(C() && C().sup), isFiler = () => !!(C() && C().filer);
const canEdit = () => isSup() || isFiler();
const myUid = () => (firebase.auth().currentUser || {}).uid || '';
const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const B2 = (en, ar) => `<span class="b2 no-tr"><bdi>${esc(en)}</bdi><bdi class="sc-ar" dir="rtl">${esc(ar)}</bdi></span>`; // two lines: English over Arabic
const B = (en, ar) => `<bdi class="no-tr">${esc(en)}</bdi> <span class="sc-ar no-tr">· <bdi dir="rtl">${esc(ar)}</bdi></span>`; // both languages, always
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MON_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], DAY_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const EVERY_AR = { 'Monthly': 'كل شهر', 'Quarterly': 'كل 3 أشهر', 'Every 2 months': 'كل شهرين', 'Every 6 months': 'كل 6 أشهر', 'Yearly': 'سنوياً' };
const EVERY = ['Monthly', 'Every 2 months', 'Quarterly', 'Every 6 months', 'Yearly'];
const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const addMonth = (m, k) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + k, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const monthEn = m => `${MON[+m.slice(5) - 1]} ${m.slice(0, 4)}`, monthAr = m => `${MON_AR[+m.slice(5) - 1]} ${m.slice(0, 4)}`;
const daysIn = m => new Date(+m.slice(0, 4), +m.slice(5), 0).getDate();
const dOf = s => { const [y, mo, d] = String(s).split('-').map(Number); return new Date(y, mo - 1, d); };
const dateEn = s => { if (!s) return ''; const d = dOf(s); return `${DAY[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()].slice(0, 3)}`; };
const dateAr = s => { if (!s) return ''; const d = dOf(s); return `${DAY_AR[d.getDay()]} ${d.getDate()} ${MON_AR[d.getMonth()]}`; };
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
const nameMatch = (a, b) => { const x = norm(a), y = norm(b); return !!x && !!y && (x === y || (x.length > 5 && y.includes(x)) || (y.length > 5 && x.includes(y))); };

// ---------------------------------------------------------------- weeks and the automatic schedule
// working weeks Saturday–Thursday (Friday off); a short first / last part joins the next / previous week
function weeksOf(m) {
  const n = daysIn(m), segs = []; let cur = null;
  for (let d = 1; d <= n; d++) { const wd = dOf(`${m}-${pad(d)}`).getDay(); if (wd === 5) { if (cur) { segs.push(cur); cur = null; } continue; } if (!cur) cur = { from: d, to: d, days: 0 }; cur.to = d; cur.days++; }
  if (cur) segs.push(cur);
  if (segs.length > 1 && segs[0].days < 3) { segs[1].from = segs[0].from; segs[1].days += segs[0].days; segs.shift(); }
  if (segs.length > 1 && segs[segs.length - 1].days < 3) { const l = segs.pop(); segs[segs.length - 1].to = l.to; segs[segs.length - 1].days += l.days; }
  return segs.map((s, i) => ({ n: i + 1, from: s.from, to: s.to }));
}
const weekOfDate = (m, date) => { if (!date || date.slice(0, 7) !== m) return 0; const d = +date.slice(8); const w = weeksOf(m).find(x => d >= x.from && d <= x.to) || weeksOf(m).find(x => d < x.from) || weeksOf(m).slice(-1)[0]; return w ? w.n : 0; };
function make(m, contracts, by) {
  const mo = +m.slice(5), first = `${m}-01`, last = `${m}-${pad(daysIn(m))}`;
  const due = contracts.filter(c => c.active !== false && (c.months || []).map(Number).includes(mo)).sort((a, b) => (a.order || 0) - (b.order || 0));
  const inTime = c => (!c.start || c.start <= last) && (!c.end || c.end >= first);
  const ok = due.filter(inTime);
  const check = due.filter(c => !inTime(c)).map(c => ({ cid: c.id, name: c.name, name_ar: c.name_ar || '', why: c.end && c.end < first ? 'ended' : 'not_started', end: c.end || '', start: c.start || '', every: c.every || '', report: c.report || 'ppm' }));
  const weeks = weeksOf(m); const load = weeks.map(() => 0); const groups = new Map();
  ok.forEach(c => { const k = norm(c.client || c.name); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); });
  const visits = [];
  [...groups.values()].sort((a, b) => b.length - a.length).forEach(g => { let w = 0; load.forEach((v, i) => { if (v < load[w]) w = i; }); load[w] += g.length;
    g.forEach(c => visits.push({ id: c.id, cid: c.id, name: c.name, name_ar: c.name_ar || '', client: c.client || '', location: c.location || '', every: c.every || '', report: c.report || 'ppm', week: w + 1, date: '', techs: [], note: '', done: false })); });
  visits.sort((a, b) => a.week - b.week);
  const at = nowSql();
  return { id: m, month: m, made_at: at, made_by: by || 'auto', updated_at: at, visits, check,
    log: [{ at, kind: 'ready', to: ['all'], en: `${monthEn(m)} schedule is ready`, ar: `جدول ${monthAr(m)} جاهز`, by: '' }] };
}

// ---------------------------------------------------------------- live data
const Sc = { docs: new Map(), offs: new Map(), contracts: null, contractsOff: null, people: null, started: false, seenFirst: new Set() };
const seenKey = () => 'dfs_schedSeen_' + myUid();
const seenAt = () => { try { return localStorage.getItem(seenKey()) || ''; } catch { return ''; } };
const forMe = e => { const u = myUid(); if ((e.except || []).includes(u)) return false; return (e.to || []).includes('all') || (e.to || []).includes(u) || ((e.to || []).includes('staff') && canEdit()); };
function messages() { const all = []; Sc.docs.forEach(d => (d && d.log || []).forEach(e => { if (forMe(e)) all.push({ ...e, month: d.month }); })); return all.sort((a, b) => (b.at || '').localeCompare(a.at || '')); }
const unread = () => { const s = seenAt(); return messages().filter(e => (e.at || '') > s && e.by_uid !== myUid()).length; };
function watchMonth(m) {
  if (Sc.offs.has(m)) return;
  const off = db().collection('schedules').doc(m).onSnapshot(d => {
    const before = Sc.docs.get(m); const data = d.exists ? d.data() : null; Sc.docs.set(m, data);
    if (!d.metadata.fromCache) { if (!Sc.seenFirst.has(m)) { Sc.seenFirst.add(m); setTimeout(() => autoMake(m), 400); } }
    if (before !== undefined && data) { const old = new Set(((before || {}).log || []).map(e => e.at + e.kind + (e.to || []).join())); const fresh = (data.log || []).filter(e => !old.has(e.at + e.kind + (e.to || []).join()) && forMe(e) && e.by_uid !== myUid());
      fresh.forEach(e => { toast(`${e.en} · ${e.ar}`, 'ok', 8000); if (DF.sysNotify) DF.sysNotify(e.en, e.ar); }); }
    if (canEdit()) setTimeout(syncDone, 600);
    if (DF.updateBell) DF.updateBell();
    const hh = document.getElementById('schHome'); if (hh) { hh.innerHTML = (DF.Push ? DF.Push.bannerHtml() : '') + DF.Sched.homeHtml(); if (DF.Push) DF.Push.bind(hh); }
    if (/^#\/schedule(\?|$)/.test(location.hash) && !document.querySelector('.modal-bg')) DF.render();
  }, e => console.warn('schedule', m, e));
  Sc.offs.set(m, off);
}
function start() {
  if (Sc.started || !firebase.auth().currentUser) return; Sc.started = true;
  const m = thisMonth(); [addMonth(m, -1), m, addMonth(m, 1)].forEach(watchMonth);
  if (canEdit()) Sc.contractsOff = db().collection('contracts').onSnapshot(s => { Sc.contracts = s.docs.map(d => d.data()).sort((a, b) => (a.order || 0) - (b.order || 0));
    Sc.seenFirst.forEach(x => autoMake(x)); if (/^#\/schedule\/plan/.test(location.hash) && !document.querySelector('.modal-bg')) DF.render(); }, e => console.warn('contracts', e));
  setTimeout(remindTomorrow, 5000);
}
// on the 1st (or the first time the administrator / Mr. Kamal opens the app that month), when the helper has not made it yet
async function autoMake(m) {
  if (!canEdit() || m !== thisMonth() || Sc.docs.get(m) || !Sc.contracts || !Sc.contracts.length) return;
  const ref = db().collection('schedules').doc(m);
  try { await db().runTransaction(async t => { const d = await t.get(ref); if (d.exists) return; t.set(ref, make(m, Sc.contracts, 'auto')); }); notify(m); } catch (e) { console.warn('auto schedule', e); }
}
// change a month's schedule (latest copy) and add the notifications
async function change(m, fn) {
  const ref = db().collection('schedules').doc(m); let entries = [];
  await db().runTransaction(async t => { const d = await t.get(ref); if (!d.exists) throw new Error('This month has no schedule yet'); const doc = d.data(); entries = fn(doc) || [];
    const at = nowSql(); const by = (C().me() || {}).name || ''; entries.forEach(e => { e.at = at; e.by = by; e.by_uid = myUid(); });
    doc.log = [...(doc.log || []), ...entries].slice(-300); doc.updated_at = at; t.set(ref, doc); });
  if (entries.length) notify(m, entries[0].at);
}
// phone notifications (also when the app is closed) – sent by the email-code helper to the people concerned
async function notify(m, at) { try { const u = firebase.auth().currentUser; if (!u) return; const idToken = await u.getIdToken(); await C().otp('notify', { idToken, month: m, at: at || '' }); } catch (e) { console.warn('notify', e.message); } }
// a visit turns "Submitted" when its report is sent (from the reports feed – administrator and Mr. Kamal phones keep it up to date)
let feed = [];
async function syncDone() {
  if (!canEdit() || !feed.length) return;
  for (const [m, doc] of Sc.docs) {
    if (!doc) continue; const ev = feed.filter(e => e.kind === 'submit' && ((e.sched || '').startsWith(m + ':') || String(e.at || '').slice(0, 7) === m));
    const hits = (doc.visits || []).filter(v => !v.done).map(v => { const e = ev.find(x => x.sched === `${m}:${v.id}`) || ev.find(x => !x.sched && nameMatch(x.site_name, v.name)); return e ? [v.id, e] : null; }).filter(Boolean);
    if (!hits.length) continue;
    try { await db().runTransaction(async t => { const ref = db().collection('schedules').doc(m); const d = await t.get(ref); if (!d.exists) return; const x = d.data(); let ch = false;
      hits.forEach(([id, e]) => { const v = (x.visits || []).find(y => y.id === id); if (v && !v.done) { Object.assign(v, { done: true, done_at: e.at || '', done_no: e.report_no || '', done_uid: e.uid || '', done_rid: e.rid || '', done_type: e.type || '', done_by: e.tech_name || '' }); ch = true; } });
      if (ch) t.update(ref, { visits: x.visits }); }); } catch (e) { console.warn('schedule status', e); }
  }
}
function remindTomorrow() {
  const d = new Date(); d.setDate(d.getDate() + 1); const tm = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const doc = Sc.docs.get(tm.slice(0, 7)); if (!doc) return; const k = 'dfs_schedRem_' + tm;
  const mine = (doc.visits || []).filter(v => v.date === tm && !v.done && (v.techs || []).some(t => t.uid === myUid()));
  try { if (!mine.length || localStorage.getItem(k)) return; localStorage.setItem(k, '1'); } catch { return; }
  mine.forEach(v => toast(`Tomorrow: ${v.name} · غداً: ${v.name_ar || v.name}`, 'ok', 9000));
}
async function people() { if (Sc.people) return Sc.people; try { Sc.people = (await C().sv.people()).filter(p => p.uid && p.name); } catch { Sc.people = []; } return Sc.people; }

// ---------------------------------------------------------------- schedule page
const repLbl = r => r === 'service' ? B2('Service Report', 'تقرير خدمة') : B2('PPM', 'صيانة دورية');
const techLbl = v => (v.techs || []).length ? (v.techs || []).map(t => esc(t.name)).join(', ') : `<span class="sc-una">${B2('not assigned', 'غير معيّن')}</span>`;
function statusLbl(v) { return v.done ? `<span class="sc-st ok">${B2('✓ Submitted', 'تم الإرسال')}</span>` : `<span class="sc-st no">${B2('Not submitted', 'لم يُرسل')}</span>`; }
function startLink(m, v) { const q = new URLSearchParams({ sched: `${m}:${v.id}`, site: v.name, client: v.client || '', loc: v.location || '' }); return `#/new/${v.report === 'service' ? 'service' : 'ppm'}?${q}`; }
DF.route('/schedule', async ({ params }) => {
  DF.shell('schedule'); start();
  const m = /^\d{4}-\d{2}$/.test(params.get('m') || '') ? params.get('m') : thisMonth(); watchMonth(m);
  const mine = params.get('mine') === '1';
  const page = $('#page');
  if (!Sc.docs.has(m)) { page.innerHTML = `<div class="empty"><span class="spin"></span></div>`; let n = 0; while (!Sc.docs.has(m) && n++ < 40) await new Promise(r => setTimeout(r, 150)); if (location.hash.indexOf('#/schedule') !== 0) return; }
  const doc = Sc.docs.get(m); const weeks = weeksOf(m);
  const nav = `<div class="sc-nav no-tr"><a class="btn sm" href="#/schedule?m=${addMonth(m, -1)}">◀</a><b>${esc(monthEn(m))} <span class="sc-ar">· ${esc(monthAr(m))}</span></b><a class="btn sm" href="#/schedule?m=${addMonth(m, 1)}">▶</a></div>`;
  const tools = `${canEdit() ? `<a class="btn sm" href="#/schedule/plan">${ic('site')} ${B('Visit plan', 'خطة الزيارات')}</a>` : ''}${doc ? `<a class="btn sm ${mine ? 'primary' : ''}" href="#/schedule?m=${m}${mine ? '' : '&mine=1'}">${ic('user')} ${B('My visits', 'زياراتي')}</a>` : ''}${doc && canEdit() ? `<button class="btn sm" id="scAdd">${ic('plus')} ${B('Add visit', 'إضافة زيارة')}</button>` : ''}`;
  if (!doc) {
    page.innerHTML = `<div class="page-h"><div><h1>${B('Schedule', 'الجدول')}</h1></div>${nav}</div><div class="card"><div class="card-b empty">${ic('clock')}<div>${B(`No schedule for ${monthEn(m)} yet`, `لا يوجد جدول لشهر ${monthAr(m)} بعد`)}</div>
      <div class="small muted">${B('It is made automatically on the 1st of the month.', 'يُنشأ تلقائياً في أول الشهر.')}</div>
      ${canEdit() ? (Sc.contracts && Sc.contracts.length ? `<button class="btn primary" id="scMake" style="margin-top:10px">${ic('plus')} ${B('Make it now', 'أنشئه الآن')}</button>` : `<a class="btn primary" href="#/schedule/plan" style="margin-top:10px">${B('First add the sites in the Visit plan', 'أضف المواقع أولاً في خطة الزيارات')}</a>`) : ''}</div></div>`;
    if ($('#scMake')) $('#scMake').onclick = async () => { const b = $('#scMake'); b.disabled = true; const ref = db().collection('schedules').doc(m);
      try { await db().runTransaction(async t => { const d = await t.get(ref); if (!d.exists) t.set(ref, make(m, Sc.contracts, (C().me() || {}).name || '')); }); notify(m); toast(`${monthEn(m)} schedule made · تم إنشاء جدول ${monthAr(m)}`); } catch (e) { toast(e.message, 'err'); b.disabled = false; } };
    return;
  }
  const vis = (doc.visits || []).filter(v => !mine || (v.techs || []).some(t => t.uid === myUid()));
  const done = (doc.visits || []).filter(v => v.done).length, tot = (doc.visits || []).length, una = (doc.visits || []).filter(v => !(v.techs || []).length).length;
  const row = v => `<div class="sc-row ${v.done ? 'done' : ''} ${(v.techs || []).some(t => t.uid === myUid()) ? 'me' : ''}" data-v="${esc(v.id)}">
      <div class="sc-date">${v.date ? `<b>${esc(dateEn(v.date))}</b><div class="sc-ar">${esc(dateAr(v.date))}</div>` : `<span class="sc-una">${B2('no date', 'بدون تاريخ')}</span>`}</div>
      <div class="sc-site"><b>${esc(v.name)}</b>${v.name_ar ? `<span class="sc-ar" dir="rtl">${esc(v.name_ar)}</span>` : ''}<div class="sc-sub">${esc(v.every || '')}${EVERY_AR[v.every] ? ' · ' + esc(EVERY_AR[v.every]) : ''}</div>${v.note ? `<div class="xs muted">📝 ${esc(v.note)}</div>` : ''}</div>
      <div class="sc-tech">👤 ${techLbl(v)}</div>
      <div class="sc-ev">${esc(v.every || '')}<div class="sc-ar">${esc(EVERY_AR[v.every] || '')}</div></div>
      <div class="sc-rep"><span class="sc-rt ${v.report === 'service' ? 'svc' : 'ppm'}">${repLbl(v.report)}</span></div>
      <div class="sc-stc">${statusLbl(v)}${v.done && v.done_by ? `<div class="xs muted">👤 ${esc(v.done_by)}</div>` : ''}</div>
      <div class="sc-act">${v.done ? (canEdit() && v.done_uid && v.done_rid ? `<a class="btn sm" href="#/sv/report/${esc(v.done_uid)}/${esc(v.done_rid)}?from=sched">${ic('eye')} ${B2('View', 'عرض')}</a>` : v.done_uid === myUid() && v.done_rid ? `<a class="btn sm" href="#/report/${esc(v.done_rid)}/view">${ic('eye')} ${B2('View', 'عرض')}</a>` : '')
        : `${!isFiler() ? `<a class="btn sm ok" href="${startLink(m, v)}">${ic('fwd')} ${B2('Start', 'ابدأ')}</a>` : ''}${canEdit() ? `<button class="btn sm primary" data-ed="${esc(v.id)}">${ic('edit')} ${(v.techs || []).length ? B2('Edit', 'تعديل') : B2('Assign', 'تعيين')}</button><button class="btn sm icon ghost" data-rm="${esc(v.id)}" title="Remove · حذف">${ic('trash')}</button>` : ''}`}</div></div>`;
  const byWeek = weeks.map(w => ({ w, list: vis.filter(v => v.week === w.n) })).filter(x => x.list.length || !mine);
  const loose = vis.filter(v => !weeks.some(w => w.n === v.week));
  page.innerHTML = `<div class="page-h"><div><h1>${B('Schedule', 'الجدول')}</h1><div class="sub">${doc.made_by === 'auto' ? B(`Made automatically on ${String(doc.made_at || '').slice(0, 10)}`, 'أُنشئ تلقائياً') : B(`Made by ${doc.made_by}`, `أنشأه ${doc.made_by}`)}</div></div>${nav}</div>
    <div class="sc-tools">${tools}</div>
    <div class="sc-sum no-tr"><div><b>${tot}</b>${B('Visits', 'زيارة')}</div><div class="g"><b>${done}</b>${B('Submitted', 'تم الإرسال')}</div><div class="r"><b>${tot - done}</b>${B('Not submitted', 'لم يُرسل')}</div>${canEdit() ? `<div class="o"><b>${una}</b>${B('No technician', 'بدون فني')}</div>` : ''}</div>
    <div class="sc-wrap no-tr"><div class="sc-head"><div>${B2('Date', 'التاريخ')}</div><div>${B2('Site', 'الموقع')}</div><div>${B2('Technician', 'الفني')}</div><div class="sc-ev">${B2('Visit every', 'الزيارة')}</div><div>${B2('Report', 'التقرير')}</div><div>${B2('Status', 'الحالة')}</div><div></div></div>
    ${byWeek.map(({ w, list }) => `<div class="sc-week"><div class="sc-wh"><b>${B(`Week ${w.n}`, `الأسبوع ${w.n}`)}</b> <bdi class="muted" dir="ltr">${w.from} – ${w.to} ${esc(MON[+m.slice(5) - 1].slice(0, 3))}</bdi></div>${list.map(row).join('') || `<div class="sc-none muted">${B('No visits', 'لا توجد زيارات')}</div>`}</div>`).join('')}
    ${loose.length ? `<div class="sc-week"><div class="sc-wh"><b>${B('Other', 'أخرى')}</b></div>${loose.map(row).join('')}</div>` : ''}
    ${!mine && (doc.check || []).length ? `<div class="sc-week chk"><div class="sc-wh"><b>${B('Check – contract dates', 'للمراجعة – تاريخ العقد')}</b> <span class="muted">${B('due this month, but outside the contract dates – not in the schedule', 'مستحقة هذا الشهر لكن خارج فترة العقد – غير مدرجة')}</span></div>
      ${doc.check.map(c => `<div class="sc-row chk"><div class="sc-date"></div><div class="sc-site"><b>${esc(c.name)}</b><div class="sc-ar" dir="rtl">${esc(c.name_ar || '')}</div><div class="sc-red">${c.why === 'ended' ? B(`Contract ended ${c.end}`, 'انتهى العقد') : B(`Contract starts ${c.start}`, 'العقد يبدأ لاحقاً')}</div></div><div class="sc-tech"></div><div class="sc-ev">${esc(c.every || '')}</div><div class="sc-rep"></div><div class="sc-stc"></div><div class="sc-act">${canEdit() ? `<button class="btn sm" data-addchk="${esc(c.cid)}">${ic('plus')} ${B2('Add', 'إضافة')}</button>` : ''}</div></div>`).join('')}</div>` : ''}</div>`;
  $$('[data-ed]', page).forEach(b => b.onclick = () => editVisit(m, b.dataset.ed));
  $$('[data-rm]', page).forEach(b => b.onclick = async () => { const v = (doc.visits || []).find(x => x.id === b.dataset.rm); if (!v) return;
    if (!(await confirmDlg(`${B('Remove this visit from the schedule?', 'حذف هذه الزيارة من الجدول؟')}<br><b>${esc(v.name)}</b>`, { ok: 'Remove · حذف', danger: true, title: 'Remove visit · حذف زيارة' }))) return;
    try { await change(m, d => { const x = (d.visits || []).find(y => y.id === v.id); if (!x) return []; d.visits = d.visits.filter(y => y.id !== v.id);
      return [{ kind: 'remove', to: (x.techs || []).length ? x.techs.map(t => t.uid) : ['staff'], en: `Visit removed: ${x.name}`, ar: `تم حذف الزيارة: ${x.name_ar || x.name}` }]; }); toast('Removed · تم الحذف'); } catch (e) { toast(e.message, 'err'); } });
  $$('[data-addchk]', page).forEach(b => b.onclick = async () => { const c = (doc.check || []).find(x => x.cid === b.dataset.addchk); if (!c) return;
    try { await change(m, d => { d.check = (d.check || []).filter(x => x.cid !== c.cid); if ((d.visits || []).some(v => v.id === c.cid)) return [];
      d.visits = [...(d.visits || []), { id: c.cid, cid: c.cid, name: c.name, name_ar: c.name_ar || '', client: '', location: '', every: c.every || '', report: c.report || 'ppm', week: 1, date: '', techs: [], note: '', done: false }];
      return [{ kind: 'add', to: ['staff'], en: `Visit added: ${c.name}`, ar: `تمت إضافة زيارة: ${c.name_ar || c.name}` }]; }); } catch (e) { toast(e.message, 'err'); } });
  if ($('#scAdd')) $('#scAdd').onclick = () => addVisit(m);
}, { nav: 'schedule' });

async function editVisit(m, id) {
  const doc = Sc.docs.get(m); const v = doc && (doc.visits || []).find(x => x.id === id); if (!v) return;
  const ppl = await people(); const sel = new Set((v.techs || []).map(t => t.uid));
  const weeks = weeksOf(m);
  const mm = modal({ title: `${esc(v.name)}`, body: `<div class="stack no-tr">
      ${v.name_ar ? `<div class="sc-ar" dir="rtl">${esc(v.name_ar)}</div>` : ''}
      <div class="field"><label class="f">${B('Date', 'التاريخ')}</label><input class="inp" type="date" id="evDate" min="${m}-01" max="${m}-${pad(daysIn(m))}" value="${esc(v.date || '')}"></div>
      <div class="field"><label class="f">${B('Week', 'الأسبوع')}</label><select class="inp" id="evWeek">${weeks.map(w => `<option value="${w.n}" ${w.n === v.week ? 'selected' : ''}>Week ${w.n}: ${w.from}–${w.to} ${MON[+m.slice(5) - 1].slice(0, 3)} · ⁧الأسبوع ${w.n}⁩</option>`).join('')}</select></div>
      <div class="field"><label class="f">${B('Technicians', 'الفنيون')}</label><div class="sc-pp">${ppl.length ? ppl.map(p => `<label class="sc-pc ${sel.has(p.uid) ? 'on' : ''}"><input type="checkbox" value="${esc(p.uid)}" ${sel.has(p.uid) ? 'checked' : ''}> ${esc(p.name)}</label>`).join('') : `<span class="muted small">${B('No users found', 'لا يوجد مستخدمون')}</span>`}</div></div>
      <div class="field"><label class="f">${B('Report', 'التقرير')}</label><select class="inp" id="evRep"><option value="ppm" ${v.report !== 'service' ? 'selected' : ''}>PPM · صيانة دورية</option><option value="service" ${v.report === 'service' ? 'selected' : ''}>Service Report · تقرير خدمة</option></select></div>
      <div class="field"><label class="f">${B('Note', 'ملاحظة')}</label><input class="inp" id="evNote" value="${esc(v.note || '')}"></div>
      <div class="xs muted">${B('The technicians get a notification on their phones.', 'يصل إشعار إلى جوال الفنيين.')}</div></div>`,
    foot: `<button class="btn" data-close>Cancel · إلغاء</button><button class="btn primary" id="evSave">${ic('check')} Save · حفظ</button>` });
  const box = mm.el;
  $$('.sc-pc input', box).forEach(cb => cb.onchange = () => cb.closest('.sc-pc').classList.toggle('on', cb.checked));
  $('#evDate', box).onchange = e => { const w = weekOfDate(m, e.target.value); if (w) $('#evWeek', box).value = String(w); };
  $('#evSave', box).onclick = async () => {
    const b = $('#evSave', box); b.disabled = true;
    const techs = $$('.sc-pc input', box).filter(x => x.checked).map(x => ({ uid: x.value, name: (ppl.find(p => p.uid === x.value) || {}).name || '' }));
    const date = $('#evDate', box).value || ''; const week = +$('#evWeek', box).value || v.week;
    if (date && date.slice(0, 7) !== m) { b.disabled = false; return toast(`Choose a date in ${monthEn(m)} · اختر تاريخاً في ${monthAr(m)}`, 'warn'); } const report = $('#evRep', box).value; const note = $('#evNote', box).value.trim();
    try {
      await change(m, d => {
        const x = (d.visits || []).find(y => y.id === id); if (!x) throw new Error('This visit was removed');
        const before = new Set((x.techs || []).map(t => t.uid)), after = new Set(techs.map(t => t.uid));
        const added = techs.filter(t => !before.has(t.uid)).map(t => t.uid), removed = [...before].filter(u => !after.has(u)), kept = techs.filter(t => before.has(t.uid)).map(t => t.uid);
        const dateCh = (x.date || '') !== date, other = (x.report || 'ppm') !== report || (x.note || '') !== note || (x.week !== week);
        const dl = date ? ` · ${dateEn(date)}` : '', dla = date ? ` · ${dateAr(date)}` : '';
        Object.assign(x, { techs, date, week, report, note });
        const out = [];
        if (added.length) out.push({ kind: 'assign', to: added, en: `New visit for you: ${x.name}${dl}`, ar: `زيارة جديدة لك: ${x.name_ar || x.name}${dla}` });
        if (removed.length) out.push({ kind: 'unassign', to: removed, en: `Visit no longer yours: ${x.name}`, ar: `لم تعد الزيارة لك: ${x.name_ar || x.name}` });
        if (kept.length && (dateCh || other)) out.push({ kind: 'change', to: kept, en: `Your visit changed: ${x.name}${dl}`, ar: `تم تغيير زيارتك: ${x.name_ar || x.name}${dla}` });
        if (dateCh || other || added.length || removed.length) out.push({ kind: 'edit', to: ['staff'], except: [], en: `Schedule changed: ${x.name}${dl}${techs.length ? ' – ' + techs.map(t => t.name).join(', ') : ''}`, ar: `تم تعديل الجدول: ${x.name_ar || x.name}${dla}` });
        return out;
      });
      mm.close(); toast('Saved · تم الحفظ');
    } catch (e) { toast(e.message, 'err'); b.disabled = false; }
  };
}
async function addVisit(m) {
  const doc = Sc.docs.get(m); const have = new Set((doc.visits || []).map(v => v.cid || v.id));
  const list = (Sc.contracts || []).filter(c => !have.has(c.id));
  const mm = modal({ title: 'Add visit · إضافة زيارة', body: `<div class="stack no-tr"><div class="field"><label class="f">${B('Site from the Visit plan', 'موقع من خطة الزيارات')}</label><select class="inp" id="avC"><option value="">—</option>${list.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></div>
      <div class="small muted">${B('or a new site:', 'أو موقع جديد:')}</div><div class="grid g2"><input class="inp" id="avN" placeholder="Site name"><input class="inp" id="avA" dir="rtl" placeholder="اسم الموقع"></div>
      <div class="field"><label class="f">${B('Report', 'التقرير')}</label><select class="inp" id="avR"><option value="ppm">PPM · صيانة دورية</option><option value="service">Service Report · تقرير خدمة</option></select></div></div>`,
    foot: `<button class="btn" data-close>Cancel · إلغاء</button><button class="btn primary" id="avGo">${ic('plus')} Add · إضافة</button>` });
  $('#avC', mm.el).onchange = e => { const c = list.find(x => x.id === e.target.value); if (c) $('#avR', mm.el).value = c.report || 'ppm'; };
  $('#avGo', mm.el).onclick = async () => {
    const c = list.find(x => x.id === $('#avC', mm.el).value); const name = c ? c.name : $('#avN', mm.el).value.trim(); if (!name) return toast('Choose a site or type a name · اختر موقعاً أو اكتب اسماً', 'warn');
    const v = { id: c ? c.id : 'x' + Date.now().toString(36), cid: c ? c.id : '', name, name_ar: c ? c.name_ar || '' : $('#avA', mm.el).value.trim(), client: c ? c.client || '' : '', location: c ? c.location || '' : '', every: c ? c.every || '' : '', report: $('#avR', mm.el).value, week: 1, date: '', techs: [], note: '', done: false };
    try { await change(m, d => { if ((d.visits || []).some(x => x.id === v.id)) throw new Error('Already in the schedule · موجودة في الجدول'); d.visits = [...(d.visits || []), v];
      return [{ kind: 'add', to: ['staff'], en: `Visit added: ${v.name}`, ar: `تمت إضافة زيارة: ${v.name_ar || v.name}` }]; }); mm.close(); setTimeout(() => editVisit(m, v.id), 300); } catch (e) { toast(e.message, 'err'); }
  };
}

// ---------------------------------------------------------------- visit plan (sites + visit months) – administrator and Mr. Kamal
DF.route('/schedule/plan', async () => {
  DF.shell('schedule'); start();
  if (!canEdit()) return DF.go('/schedule');
  const page = $('#page');
  if (Sc.contracts === null) { page.innerHTML = `<div class="empty"><span class="spin"></span></div>`; let n = 0; while (Sc.contracts === null && n++ < 40) await new Promise(r => setTimeout(r, 150)); }
  const list = Sc.contracts || []; const mn = 'JFMAMJJASOND'.split('');
  const chips = c => mn.map((x, i) => `<span class="sc-mc ${(c.months || []).map(Number).includes(i + 1) ? 'on' : ''}" title="${MON[i]}">${x}</span>`).join('');
  const today = new Date().toISOString().slice(0, 10);
  page.innerHTML = `<div class="page-h"><a class="btn ghost icon" href="#/schedule">${ic('back')}</a><div><h1>${B('Visit plan', 'خطة الزيارات')}</h1><div class="sub">${B('Sites and the months they are visited – the schedule of each month is made from this list', 'المواقع وأشهر زيارتها – يُنشأ جدول كل شهر من هذه القائمة')}</div></div>
    <button class="btn primary right" id="cpAdd">${ic('plus')} ${B('Add site', 'إضافة موقع')}</button></div>
    ${!list.length ? `<div class="card"><div class="card-b empty">${ic('site')}<div>${B('No sites yet', 'لا توجد مواقع بعد')}</div><button class="btn primary" id="cpSeed" style="margin-top:10px">${ic('plus')} ${B(`Load the company's ${(window.DF_SCHED_SEED || []).length} sites (Maintenance Contracts 2026)`, `تحميل مواقع الشركة (${(window.DF_SCHED_SEED || []).length})`)}</button></div></div>` : ''}
    ${list.length ? `<div class="card"><div class="tbl-wrap"><table class="tbl sc-plan no-tr"><thead><tr><th>${B('Site', 'الموقع')}</th><th>${B('Visit every', 'الزيارة')}</th><th>${B('Months', 'الأشهر')}</th><th>${B('Contract', 'العقد')}</th><th>${B('Report', 'التقرير')}</th><th></th></tr></thead><tbody>
      ${list.map(c => `<tr class="${c.active === false ? 'muted' : ''}"><td><b>${esc(c.name)}</b><div class="sc-ar" dir="rtl">${esc(c.name_ar || '')}</div><div class="xs muted">${esc([c.client, c.location].filter(Boolean).join(' · '))}</div></td>
        <td>${esc(c.every || '')}<div class="sc-ar">${esc(EVERY_AR[c.every] || '')}</div></td><td class="nowrap">${chips(c)}</td>
        <td class="small">${esc(c.start || '')} → ${esc(c.end || '')}${c.end && c.end < today ? `<div class="sc-red">${B('ended', 'انتهى')}</div>` : ''}${c.active === false ? `<div class="sc-red">${B('paused', 'متوقف')}</div>` : ''}</td>
        <td><span class="sc-rt ${c.report === 'service' ? 'svc' : 'ppm'}">${repLbl(c.report)}</span></td><td class="nowrap"><button class="btn sm" data-ce="${esc(c.id)}">${ic('edit')}</button></td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
  if ($('#cpSeed')) $('#cpSeed').onclick = async () => { const b = $('#cpSeed'); b.disabled = true;
    try { const batch = db().batch(); (window.DF_SCHED_SEED || []).forEach((r, i) => { const id = 'c' + String(i + 1).padStart(3, '0');
        batch.set(db().collection('contracts').doc(id), { id, name: r[0], name_ar: r[1], client: r[2], location: r[3], every: r[4], months: r[5], start: r[6], end: r[7], report: r[8], active: true, order: i + 1, at: nowSql() }); });
      await batch.commit(); toast('Sites loaded · تم تحميل المواقع'); } catch (e) { toast(e.message, 'err'); b.disabled = false; } };
  $('#cpAdd').onclick = () => editContract(null);
  $$('[data-ce]', page).forEach(b => b.onclick = () => editContract((Sc.contracts || []).find(c => c.id === b.dataset.ce)));
}, { nav: 'schedule' });
function editContract(c) {
  const x = c ? { ...c } : { id: 'c' + Date.now().toString(36), name: '', name_ar: '', client: '', location: '', every: 'Monthly', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], start: '', end: '', report: 'ppm', active: true, order: (Sc.contracts || []).length + 1 };
  const mm = modal({ title: c ? 'Edit site · تعديل موقع' : 'Add site · إضافة موقع', body: `<div class="stack no-tr">
      <div class="grid g2"><div class="field"><label class="f">Site name</label><input class="inp" id="ccN" value="${esc(x.name)}"></div><div class="field"><label class="f">اسم الموقع</label><input class="inp" id="ccA" dir="rtl" value="${esc(x.name_ar || '')}"></div></div>
      <div class="grid g2"><div class="field"><label class="f">${B('Client', 'العميل')}</label><input class="inp" id="ccC" value="${esc(x.client || '')}"></div><div class="field"><label class="f">${B('Location', 'الموقع الجغرافي')}</label><input class="inp" id="ccL" value="${esc(x.location || '')}"></div></div>
      <div class="field"><label class="f">${B('Visit every', 'الزيارة')}</label><select class="inp" id="ccE">${EVERY.map(e => `<option ${e === x.every ? 'selected' : ''} value="${e}">${e} · ${EVERY_AR[e]}</option>`).join('')}</select></div>
      <div class="field"><label class="f">${B('Visit months', 'أشهر الزيارة')}</label><div class="sc-pp">${MON.map((n, i) => `<label class="sc-pc ${(x.months || []).map(Number).includes(i + 1) ? 'on' : ''}"><input type="checkbox" value="${i + 1}" ${(x.months || []).map(Number).includes(i + 1) ? 'checked' : ''}> ${n.slice(0, 3)} · ${MON_AR[i]}</label>`).join('')}</div></div>
      <div class="grid g2"><div class="field"><label class="f">${B('Contract start', 'بداية العقد')}</label><input class="inp" type="date" id="ccS" value="${esc(x.start || '')}"></div><div class="field"><label class="f">${B('Contract end', 'نهاية العقد')}</label><input class="inp" type="date" id="ccT" value="${esc(x.end || '')}"></div></div>
      <div class="field"><label class="f">${B('Report for this site', 'تقرير هذا الموقع')}</label><select class="inp" id="ccR"><option value="ppm" ${x.report !== 'service' ? 'selected' : ''}>PPM · صيانة دورية</option><option value="service" ${x.report === 'service' ? 'selected' : ''}>Service Report only · تقرير خدمة فقط</option></select></div>
      <label class="check"><input type="checkbox" id="ccOn" ${x.active !== false ? 'checked' : ''}> ${B('Active (put in the schedule)', 'نشط (يُدرج في الجدول)')}</label></div>`,
    foot: `${c ? `<button class="btn danger" id="ccDel" style="margin-inline-end:auto">${ic('trash')} Delete · حذف</button>` : ''}<button class="btn" data-close>Cancel · إلغاء</button><button class="btn primary" id="ccGo">${ic('check')} Save · حفظ</button>` });
  const box = mm.el;
  $$('.sc-pc input', box).forEach(cb => cb.onchange = () => cb.closest('.sc-pc').classList.toggle('on', cb.checked));
  $('#ccE', box).onchange = e => { const k = { 'Monthly': 1, 'Every 2 months': 2, 'Quarterly': 3, 'Every 6 months': 6, 'Yearly': 12 }[e.target.value]; const s = $$('.sc-pc input', box).find(i => i.checked); const f = s ? +s.value : 1;
    $$('.sc-pc input', box).forEach(i => { const on = ((+i.value - f) % k + k) % k === 0; i.checked = on; i.closest('.sc-pc').classList.toggle('on', on); }); };
  $('#ccGo', box).onclick = async () => {
    const out = { ...x, name: $('#ccN', box).value.trim(), name_ar: $('#ccA', box).value.trim(), client: $('#ccC', box).value.trim(), location: $('#ccL', box).value.trim(), every: $('#ccE', box).value,
      months: $$('.sc-pc input', box).filter(i => i.checked).map(i => +i.value), start: $('#ccS', box).value, end: $('#ccT', box).value, report: $('#ccR', box).value, active: $('#ccOn', box).checked, at: nowSql() };
    if (!out.name) return toast('Type the site name · اكتب اسم الموقع', 'warn');
    if (!out.months.length) return toast('Choose at least one month · اختر شهراً واحداً على الأقل', 'warn');
    try { await db().collection('contracts').doc(out.id).set(out); mm.close(); toast('Saved · تم الحفظ'); } catch (e) { toast(e.message, 'err'); }
  };
  if ($('#ccDel', box)) $('#ccDel', box).onclick = async () => { if (!(await confirmDlg(`${B('Delete this site from the Visit plan?', 'حذف هذا الموقع من خطة الزيارات؟')}<br><b>${esc(x.name)}</b><br><span class="small muted">${B('Schedules already made are not changed.', 'لا تتغير الجداول التي أُنشئت.')}</span>`, { ok: 'Delete · حذف', danger: true }))) return;
    try { await db().collection('contracts').doc(x.id).delete(); mm.close(); } catch (e) { toast(e.message, 'err'); } };
}

// ---------------------------------------------------------------- for the rest of the app
DF.Sched = {
  start, messages, count: unread,
  seen() { const l = messages(); if (l.length) { try { localStorage.setItem(seenKey(), l[0].at || ''); } catch {} } if (DF.updateBell) DF.updateBell(); },
  noticeHtml() { const s = seenAt(); return messages().slice(0, 30).map(e => `<div class="nt-row ${(e.at || '') > s ? 'new' : ''}" data-sch="${esc(e.month)}"><span class="nt-ic">📅</span><div class="grow"><div>${esc(e.en)}</div><div class="sc-ar" dir="rtl">${esc(e.ar)}</div><div class="xs muted">${esc(String(e.at || '').slice(0, 16))}${e.by ? ' · ' + esc(e.by) : ''}</div></div></div>`).join(''); },
  bind(el) { $$('[data-sch]', el).forEach(r => r.onclick = () => DF.go('/schedule?m=' + r.dataset.sch)); },
  onFeed(list) { feed = list || []; syncDone(); },
  homeHtml() { const m = thisMonth(), doc = Sc.docs.get(m); if (!doc) return ''; const mine = (doc.visits || []).filter(v => !v.done && (v.techs || []).some(t => t.uid === myUid())).sort((a, b) => (a.date || 'z').localeCompare(b.date || 'z'));
    return `<a class="sc-home" href="#/schedule?m=${m}${mine.length ? '&mine=1' : ''}">${ic('clock')}<div class="grow"><b>${mine.length ? B(`My visits this month: ${mine.length}`, `زياراتي هذا الشهر: ${mine.length}`) : B(`${monthEn(m)} schedule`, `جدول ${monthAr(m)}`)}</b>${mine[0] ? `<div class="small">${esc(mine[0].name)}${mine[0].date ? ' · ' + esc(dateEn(mine[0].date)) : ''}</div>` : ''}</div>${ic('chev')}</a>`; },
  _make: make, _weeks: weeksOf,
};
})();
