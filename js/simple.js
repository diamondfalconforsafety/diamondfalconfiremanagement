/* Diamond Falcon Fire Management — 3.14 simple mode for technicians.
   Big buttons with pictures, English and Arabic together on every button and message, one item at a time,
   a green OK / red Faulty choice for each check, faults chosen by tapping (no typing), and short help on every screen.
   It fills the same report – the PPM report, the Service Report and their PDFs do not change. */
(function () {
'use strict';
const DF = window.DF; if (!DF) return;
const { esc, $, $$, ic, toast, modal, confirmDlg, fmtDate, today, api, state: S } = DF;
const B = (en, ar) => `<span class="bi"><span class="en">${esc(en)}</span><span class="ar no-tr" dir="rtl">${esc(ar)}</span></span>`;
const BT = (en, ar) => `${en} · ${ar}`; // both languages in one line (toasts)
const Simple = DF.Simple = {};
// on for technicians unless the administrator switched it off (All users) or the technician chose the full screens himself
Simple.on = () => { const C = DF.Cloud; if (!C || C.sup || C.filer || !window.DF_CLOUD) return false; let own = null; try { own = localStorage.getItem('dfs_simple'); } catch {} if (own === '0') return false; if (own === '1') return true; return !(C.tInfo && C.tInfo.simple === false); };
Simple.set = on => { try { localStorage.setItem('dfs_simple', on ? '1' : '0'); } catch {} };

// ------------------------------------------------------------------ pictures (drawn, no files needed)
const PIC = {
  fire_extinguisher: '<svg viewBox="0 0 40 64" width="64" height="100"><rect x="10" y="16" width="20" height="44" rx="6" fill="#d7192a"/><rect x="15" y="8" width="10" height="9" fill="#333"/><path d="M25 10h8v4" stroke="#333" stroke-width="3" fill="none"/><circle cx="20" cy="28" r="5" fill="#fff" stroke="#333"/><path d="M20 28l3-2" stroke="#1e8e4e" stroke-width="1.5"/><rect x="13" y="38" width="14" height="10" rx="2" fill="#fff" opacity=".9"/></svg>',
  clean_agent_ext: '<svg viewBox="0 0 64 64" width="90" height="90"><rect x="8" y="10" width="48" height="10" rx="3" fill="#666"/><ellipse cx="32" cy="38" rx="16" ry="16" fill="#d7192a"/><circle cx="32" cy="38" r="5" fill="#fff" stroke="#333"/><rect x="29" y="20" width="6" height="6" fill="#333"/></svg>',
  clean_agent: '<svg viewBox="0 0 64 64" width="90" height="90"><rect x="18" y="8" width="28" height="50" rx="8" fill="#d7192a"/><rect x="26" y="2" width="12" height="8" fill="#333"/><text x="32" y="38" font-size="9" text-anchor="middle" fill="#fff" font-family="Arial" font-weight="bold">FM-200</text></svg>',
  hose_reel: '<svg viewBox="0 0 64 64" width="90" height="90"><rect x="6" y="6" width="52" height="52" rx="4" fill="#d7192a"/><circle cx="32" cy="32" r="16" fill="none" stroke="#fff" stroke-width="5"/><circle cx="32" cy="32" r="5" fill="#fff"/></svg>',
  emergency_light: '<svg viewBox="0 0 64 64" width="90" height="90"><rect x="6" y="22" width="52" height="20" rx="4" fill="#1e8e4e"/><path d="M14 32h14l-4-4M28 32l-4 4" stroke="#fff" stroke-width="3" fill="none"/><text x="44" y="37" font-size="10" text-anchor="middle" fill="#fff" font-family="Arial" font-weight="bold">EXIT</text></svg>',
  detectors: '<svg viewBox="0 0 64 64" width="90" height="90"><ellipse cx="32" cy="24" rx="24" ry="8" fill="#ddd" stroke="#999"/><rect x="14" y="24" width="36" height="16" fill="#eee" stroke="#999"/><circle cx="32" cy="34" r="3" fill="#d7192a"/></svg>',
  alarm_panels: '<svg viewBox="0 0 64 64" width="90" height="90"><rect x="8" y="6" width="48" height="52" rx="4" fill="#c33"/><rect x="14" y="12" width="36" height="14" fill="#9fe0a8"/><circle cx="18" cy="36" r="3" fill="#ff0"/><circle cx="28" cy="36" r="3" fill="#0f0"/><circle cx="38" cy="36" r="3" fill="#f80"/></svg>',
  fire_pumps: '<svg viewBox="0 0 64 64" width="90" height="90"><circle cx="24" cy="36" r="14" fill="#d7192a"/><rect x="36" y="28" width="22" height="16" rx="3" fill="#555"/><rect x="18" y="12" width="12" height="12" fill="#d7192a"/></svg>',
  checklist: '<svg viewBox="0 0 64 64" width="90" height="90"><rect x="12" y="6" width="40" height="52" rx="4" fill="#fff" stroke="#0f2142" stroke-width="3"/><path d="M20 20l4 4 8-8M20 36l4 4 8-8" stroke="#1e8e4e" stroke-width="3" fill="none"/><path d="M36 22h10M36 38h10" stroke="#0f2142" stroke-width="3"/></svg>',
};
// ------------------------------------------------------------------ the questions, in English and Arabic, with the usual faults
const Q = {
  pressure: ['Pressure gauge in the green?', 'هل مؤشر الضغط في اللون الأخضر؟', [['Pressure low', 'الضغط منخفض'], ['Pressure high', 'الضغط مرتفع'], ['Gauge broken', 'المؤشر مكسور']]],
  seal: ['Seal in place?', 'هل الختم في مكانه؟', [['Seal broken', 'الختم مكسور'], ['Seal missing', 'الختم مفقود']]],
  pin: ['Safety pin in place?', 'هل مسمار الأمان في مكانه؟', [['Pin missing', 'مسمار الأمان مفقود']]],
  nozzle: ['Nozzle clear and good?', 'هل الفوهة سليمة وغير مسدودة؟', [['Nozzle blocked', 'الفوهة مسدودة'], ['Nozzle broken', 'الفوهة مكسورة']]],
  hose: ['Hose good?', 'هل الخرطوم سليم؟', [['Hose cracked', 'الخرطوم متشقق'], ['Hose missing', 'الخرطوم مفقود']]],
  corrosion: ['Body good – no rust, dent or leak?', 'هل الجسم سليم – بدون صدأ أو انبعاج أو تسريب؟', [['Rust', 'صدأ'], ['Dent', 'انبعاج'], ['Leak', 'تسريب']]],
  access: ['Easy to see and reach?', 'هل هي ظاهرة وسهلة الوصول؟', [['Hard to reach', 'يصعب الوصول إليه'], ['Sign missing', 'اللوحة مفقودة']]],
  label: ['Label / tag readable and in date?', 'هل البطاقة مقروءة وسارية؟', [['Expired', 'منتهي الصلاحية'], ['Label missing', 'البطاقة مفقودة']]],
  bulb: ['Glass bulb / sensing head good?', 'هل الرأس الزجاجي / الحساس سليم؟', [['Bulb broken', 'الرأس مكسور']]],
  bracket: ['Bracket / mounting secure?', 'هل الحامل / التثبيت سليم؟', [['Loose', 'غير مثبت']]],
  reel: ['Hose reel turns freely?', 'هل بكرة الخرطوم تدور بسهولة؟', [['Reel stuck', 'البكرة عالقة']]],
  valve: ['Valve good, no leak?', 'هل المحبس سليم وبدون تسريب؟', [['Valve stuck', 'المحبس عالق'], ['Valve leaking', 'المحبس يسرب']]],
  landing: ['Landing valve good?', 'هل محبس الحريق سليم؟', [['Landing valve faulty', 'محبس الحريق معطل']]],
  cabinet: ['Cabinet good (door, glass)?', 'هل الصندوق سليم (الباب، الزجاج)؟', [['Door broken', 'الباب مكسور'], ['Glass broken', 'الزجاج مكسور']]],
  leakage: ['No leakage?', 'لا يوجد تسريب؟', [['Leakage', 'يوجد تسريب']]],
  flow: ['Water flow OK?', 'هل تدفق الماء سليم؟', [['No water', 'لا يوجد ماء'], ['Low flow', 'تدفق ضعيف']]],
  power: ['Power on (green light)?', 'هل الكهرباء موصولة (الضوء الأخضر)؟', [['No power', 'لا توجد كهرباء']]],
  duration: ['Stays on for the test time?', 'هل يبقى مضاءً طوال مدة الاختبار؟', [['Battery weak', 'البطارية ضعيفة']]],
  lamp: ['Lamp works?', 'هل المصباح يعمل؟', [['Lamp not working', 'المصباح لا يعمل']]],
  auto: ['In AUTO mode?', 'هل هو على الوضع التلقائي؟', [['Not in auto', 'ليس على الوضع التلقائي']]],
  physical: ['Detector not damaged?', 'هل الكاشف غير متضرر؟', [['Damaged', 'متضرر'], ['Cover missing', 'الغطاء مفقود']]],
  clean: ['Clean and not covered?', 'هل هو نظيف وغير مغطى؟', [['Dirty', 'متسخ'], ['Covered', 'مغطى']]],
  functional: ['Works in the test?', 'هل يعمل عند الاختبار؟', [['No response', 'لا يستجيب']]],
  panel_signal: ['Signal reaches the panel?', 'هل تصل الإشارة إلى اللوحة؟', [['No signal', 'لا توجد إشارة']]],
  battery: ['Batteries good?', 'هل البطاريات سليمة؟', [['Battery weak', 'البطارية ضعيفة'], ['Battery faulty', 'البطارية معطلة']]],
  ac: ['Mains power normal?', 'هل الكهرباء الرئيسية طبيعية؟', [['No mains power', 'لا توجد كهرباء رئيسية']]],
  normal: ['Panel normal – no fire / fault?', 'هل اللوحة طبيعية – بدون حريق / عطل؟', [['Fault on panel', 'عطل على اللوحة'], ['Fire signal', 'إشارة حريق']]],
  sounders: ['Bells / sirens / strobes work?', 'هل الأجراس / الصفارات / الفلاشات تعمل؟', [['Sounder not working', 'الصفارة لا تعمل']]],
  devices: ['Call points and detectors tested OK?', 'هل نقاط النداء والكواشف سليمة عند الاختبار؟', [['Device faulty', 'جهاز معطل']]],
  network: ['Link to main panel OK?', 'هل الاتصال باللوحة الرئيسية سليم؟', [['No link', 'لا يوجد اتصال']]],
  interfaces: ['Interfaces work (AHU, lifts, doors)?', 'هل الربط يعمل (التكييف، المصاعد، الأبواب)؟', [['Interface faulty', 'الربط معطل']]],
  start: ['Starts by itself when pressure drops?', 'هل تعمل تلقائياً عند انخفاض الضغط؟', [['Does not start', 'لا تعمل']]],
  gauges: ['Pressure gauges OK?', 'هل مقاييس الضغط سليمة؟', [['Gauge broken', 'المقياس مكسور']]],
  leak: ['No leak at seals / joints?', 'لا يوجد تسريب في الوصلات؟', [['Leak', 'تسريب']]],
  noise: ['Noise / vibration normal?', 'هل الصوت / الاهتزاز طبيعي؟', [['Noisy', 'صوت عالٍ'], ['Vibration', 'اهتزاز']]],
  valves: ['Suction and discharge valves open?', 'هل محابس السحب والدفع مفتوحة؟', [['Valve closed', 'المحبس مغلق']]],
  fuel: ['Fuel at least 2/3 full?', 'هل الوقود ثلثي الخزان على الأقل؟', [['Fuel low', 'الوقود منخفض']]],
  doors: ['All doors close by themselves?', 'هل تغلق كل الأبواب تلقائياً؟', [['Door stays open', 'الباب يبقى مفتوحاً']]],
  detector: ['Detectors work?', 'هل الكواشف تعمل؟', [['Detector faulty', 'الكاشف معطل']]],
  bell: ['Bell works?', 'هل الجرس يعمل؟', [['Bell not working', 'الجرس لا يعمل']]],
  manual: ['Manual release OK?', 'هل التشغيل اليدوي سليم؟', [['Manual release faulty', 'التشغيل اليدوي معطل']]],
  sounder: ['Sounder with flasher works?', 'هل الصفارة مع الفلاش تعمل؟', [['Sounder not working', 'الصفارة لا تعمل']]],
  abort: ['Abort switch works?', 'هل مفتاح الإلغاء يعمل؟', [['Abort faulty', 'مفتاح الإلغاء معطل']]],
  actuator: ['Actuator OK?', 'هل المشغل سليم؟', [['Actuator faulty', 'المشغل معطل']]],
  panel: ['Panel normal?', 'هل اللوحة طبيعية؟', [['Fault on panel', 'عطل على اللوحة']]],
};
// 3.17: zone control valve, alarm check valve, fire hydrant (questions for these checklists only)
Object.assign(Q, {
  'zone_control_valve.open': ['Valve fully open?', 'هل المحبس مفتوح بالكامل؟', [['Valve closed', 'المحبس مغلق'], ['Partly open', 'مفتوح جزئياً']]],
  'zone_control_valve.sealed': ['Locked / sealed / supervised?', 'هل المحبس مقفل / مختوم / مراقب؟', [['Seal or lock missing', 'الختم أو القفل مفقود']]],
  'zone_control_valve.tamper': ['Tamper switch shows on fire panel?', 'هل مفتاح العبث يظهر على لوحة الإنذار؟', [['No signal on panel', 'لا توجد إشارة على اللوحة']]],
  'zone_control_valve.flow': ['Flow switch alarm works?', 'هل يعمل إنذار مفتاح التدفق؟', [['No alarm', 'لا يوجد إنذار']]],
  'zone_control_valve.drain': ['Drain & test valve OK?', 'هل محبس التصريف والاختبار سليم؟', [['Valve stuck', 'المحبس عالق'], ['Leaking', 'يوجد تسريب']]],
  'zone_control_valve.leak': ['No leak / corrosion?', 'لا يوجد تسريب أو صدأ؟', [['Leak', 'تسريب'], ['Corrosion', 'صدأ']]],
  'zone_control_valve.gauge': ['Pressure gauge OK?', 'هل مقياس الضغط سليم؟', [['Gauge broken', 'المقياس مكسور']]],
  'zone_control_valve.sign': ['Sign in place?', 'هل اللوحة الإرشادية موجودة؟', [['Sign missing', 'اللوحة مفقودة']]],
  'alarm_check_valve.main': ['Main valve open & supervised?', 'هل المحبس الرئيسي مفتوح ومراقب؟', [['Valve closed', 'المحبس مغلق'], ['Not supervised', 'غير مراقب']]],
  'alarm_check_valve.leak': ['Clapper / trim – no leak?', 'لا يوجد تسريب من البوابة أو التوصيلات؟', [['Leak', 'تسريب']]],
  'alarm_check_valve.retard': ['Retard chamber & drains OK?', 'هل غرفة التأخير والتصريف سليمة؟', [['Drain blocked', 'التصريف مسدود'], ['Leaking', 'يوجد تسريب']]],
  'alarm_check_valve.alarm': ['Alarm test – gong / pressure switch works?', 'هل يعمل الجرس / مفتاح الضغط عند الاختبار؟', [['No alarm', 'لا يوجد إنذار']]],
  'alarm_check_valve.gauge': ['Gauges OK?', 'هل مقاييس الضغط سليمة؟', [['Gauge broken', 'المقياس مكسور']]],
  'alarm_check_valve.sign': ['Sign in place?', 'هل اللوحة الإرشادية موجودة؟', [['Sign missing', 'اللوحة مفقودة']]],
  'fire_hydrants.access': ['Accessible & visible?', 'هل الحنفية ظاهرة ويسهل الوصول إليها؟', [['Blocked', 'مسدودة / معاقة'], ['Hidden', 'غير ظاهرة']]],
  'fire_hydrants.caps': ['Caps, threads & gaskets OK?', 'هل الأغطية والأسنان والجوانات سليمة؟', [['Cap missing', 'الغطاء مفقود'], ['Thread damaged', 'الأسنان تالفة']]],
  'fire_hydrants.leak': ['No leak?', 'لا يوجد تسريب؟', [['Leak', 'تسريب']]],
  'fire_hydrants.valve': ['Valve opens / closes freely?', 'هل المحبس يفتح ويغلق بسهولة؟', [['Valve stuck', 'المحبس عالق']]],
  'fire_hydrants.drain': ['Drains after use?', 'هل يتم التصريف بعد الاستخدام؟', [['Does not drain', 'لا يتم التصريف']]],
  'fire_hydrants.paint': ['Paint & marking OK?', 'هل الطلاء والعلامات سليمة؟', [['Paint faded', 'الطلاء باهت'], ['Rust', 'صدأ']]],
  'fire_hydrants.flow': ['Flow test (yearly) OK?', 'هل اختبار التدفق (سنوي) سليم؟', [['Low flow', 'تدفق ضعيف'], ['No water', 'لا توجد مياه']]]
});
const qOf = (c, t) => Q[t + '.' + c.key] || Q[c.key] || [c.label + '?', (window.DF_TR ? window.DF_TR(c.label) : c.label) + '؟', [['Not OK', 'غير سليم']]];

// ------------------------------------------------------------------ home: what to do today
Simple.home = function () {
  DF.shell('dashboard'); const me = S.me || {}; const inv = DF.Team ? DF.Team.invites() : [];
  const tile = (en, ar, icon, col, href, sub = '') => `<a class="sm-tile" style="background:${col}" href="${href}">${ic(icon, 'ic sm-ic')}${B(en, ar)}${sub ? `<small>${sub}</small>` : ''}</a>`;
  $('#page').innerHTML = `<div class="sm-head"><div>${B('Hello ' + (me.name || '').split(' ')[0], 'مرحباً ' + (me.name || '').split(' ')[0])}</div><button class="btn sm" id="smFull">${B('Full screens', 'الشاشات الكاملة')}</button></div>
    ${DF.Team ? DF.Team.banner() : ''}<div id="tmCont"></div><div id="schHome"></div><div id="ndHome"></div>
    ${inv.map(x => `<div class="alert ok sm-inv" data-inv="${esc(x.id)}"><div class="grow">${B(`New job: ${x.site_name}${x.part ? ' – your part: ' + x.part : ''}`, `عمل جديد: ${x.site_name_ar || x.site_name}${x.part ? ' – جزؤك: ' + x.part : ''}`)}<div class="xs muted">${esc(x.from_name)} · ${fmtDate(x.at, true)}</div></div><button class="btn ok lg" data-join>${B('Join', 'انضم')}</button></div>`).join('')}
    <div class="sm-tiles">${tile('Monthly visit', 'الزيارة الشهرية', 'hist', '#0f2142', '#/monthly')}${tile('My reports', 'تقاريري', 'doc', '#1d4f9a', '#/reports/all')}${tile('Service Report', 'تقرير خدمة', 'sign', '#0b6e4f', '#/new/service')}${tile('Pump flow test', 'اختبار تدفق المضخة', 'flow', '#0b6e8f', '#/new/flowtest')}${tile('Technical report', 'تقرير فني', 'warn', '#6b3fa0', '#/new/technical')}${tile('Emergency', 'طوارئ', 'emergency', '#c8102e', '#/new/emergency')}${tile('Repair / Installation', 'إصلاح / تركيب', 'repair', '#b06a00', '#/new/repair')}${DF.Sched ? tile('Schedule', 'الجدول', 'clock', '#22396b', '#/schedule') : ''}</div>
    <div class="card sm-help"><div class="card-b">${B('Your work saves by itself, even with no internet.', 'عملك يُحفظ تلقائياً حتى بدون إنترنت.')}<div style="margin-top:6px">${B('Green = good · Red = problem. Take a photo of every problem.', 'الأخضر = سليم · الأحمر = مشكلة. التقط صورة لكل مشكلة.')}</div></div></div>`;
  $$('.sm-inv').forEach(el => { const x = inv.find(i => i.id === el.dataset.inv); $('[data-join]', el).onclick = () => DF.Team.join(x); });
  $('#smFull').onclick = () => { Simple.set(false); DF.go('/dashboard?full=1'); };
  if (DF.Team) DF.Team.fillContinue($('#tmCont'), true);
  if (DF.NotDone) DF.NotDone.fillHome($('#ndHome'), true);
  if (DF.Sched && $('#schHome')) { $('#schHome').innerHTML = (DF.Push ? DF.Push.bannerHtml() : '') + DF.Sched.homeHtml(); if (DF.Push) DF.Push.bind($('#schHome')); }
};

// ------------------------------------------------------------------ one item at a time
let R = null, base = null, dirty = false, saving = false, idx = 0, redrawLater = false;
const plain = v => JSON.parse(JSON.stringify(v === undefined ? null : v));
const snap = r => JSON.parse(JSON.stringify({ header: r.header, sections: r.sections }, (k, x) => (k[0] === '_' ? undefined : x)));
const items = rep => { const out = [];
  (rep.sections || []).forEach(sec => {
    if (sec.mode === 'table' && sec.template !== 'fire_pumps') (sec.rows || []).forEach(row => { if (DF.Team && rep.team && DF.Team.view.filter === 'mine' && !DF.Team.mine(rep, sec, row)) return; out.push({ sec, row }); });
    else if (sec.mode === 'table') (sec.rows || []).forEach(row => out.push({ sec, row }));
    else if (sec.mode === 'checklist') { (sec.def.items || []).forEach(it => { if (DF.Team && rep.team && DF.Team.view.filter === 'mine' && !DF.Team.mine(rep, sec, null)) return; out.push({ sec, it }); }); if (sec.def.flowTest) out.push({ sec, flow: true }); } }); // 3.18: flow test readings = one more step
  return out; };
const done = x => x.flow ? DFFlow.calc(x.sec).entered === 3 : x.it ? !!((x.sec.answers || {})[x.it.id] || {}).value : (x.sec.def.columns || []).filter(c => c.type === 'check' && !DF.isNA(c, x.row)).every(c => x.row[c.key]);
const save = DF.debounce(() => doSave(), 1500);
async function doSave() {
  if (!R || !dirty || saving) return; saving = true; const sent = snap(R);
  try { DF.Draft.write(R, base);
    const rep = await api('PUT', '/api/reports/' + R.id, { type: R.type, site_id: R.site_id, title: R.title, header: plain(sent.header), sections: plain(sent.sections), base_version: R.version, base: plain(base), quiet: true }); // copies: the save may add numbers
    const now = snap(R); const typed = !DFMerge.same(now, sent); const server = snap(rep);
    const merged = plain(typed ? DFMerge.mergeReport(server, sent, now) : server); // a separate copy: the report on screen must never share objects with `base`, or later taps change both and are lost
    // only when the server copy brings something new (another member, new numbers) is the report on screen replaced – and the
    // screen is drawn again at once, so a tap never lands on an old copy of the item (that tap would be lost)
    if (!DFMerge.same(merged, now)) { R.header = merged.header; R.sections = merged.sections; if (document.querySelector('.sm-q') && !(document.activeElement && (document.activeElement.id === 'smRem' || document.activeElement.closest('.sm-pr, .sm-flow, .fl-in')))) draw(); else redrawLater = true; }
    Object.assign(R, { version: rep.version, status: rep.status, who: rep.who, team: rep.team, claims: rep.claims });
    base = server; dirty = typed; localStorage.removeItem('dfs_draft:' + R.id); stateLine(navigator.onLine ? 'ok' : 'off');
  } catch (e) { if (e.status === 409) toast(e.message, 'err', 7000); else stateLine('off'); }
  finally { saving = false; if (dirty) save(); }
}
const flush = () => { if (dirty && R) { DF.Draft.write(R, base); doSave(); } };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
window.addEventListener('pagehide', flush);
function stateLine(k) { const el = document.getElementById('smState'); if (!el) return; el.className = 'sm-state ' + k; el.innerHTML = k === 'ok' ? B('Saved ✓', 'تم الحفظ ✓') : k === 'off' ? B('Saved on phone – will send when internet is back', 'محفوظ في الجوال – سيُرسل عند عودة الإنترنت') : B('Saving…', 'جاري الحفظ…'); }
const touch = () => { dirty = true; if (R) DF.Draft.write(R, base); stateLine('busy'); save(); }; // the safety copy is written at every tap

DF.route('/inspect/:id', async ({ id, params }) => {
  DF.shell('ppm');
  let rep; try { rep = await api('GET', '/api/reports/' + id + '?light=1'); } catch (e) { $('#page').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  if (!rep.can || !rep.can.edit) return DF.go('/report/' + id + '/view');
  const back = DF.Draft.restore(rep, DF.Draft.read(rep.id)); base = snap(rep);
  if (back) { rep.header = back.header; rep.sections = back.sections; toast('Your work from before the app closed was put back · تم استرجاع عملك قبل إغلاق التطبيق', 'ok', 6000); }
  R = rep; dirty = !!back; if (back) save(); const list = items(R); idx = Math.max(0, Math.min(list.length - 1, +(params.get('i') || 0) || list.findIndex(x => !done(x)))); if (idx < 0) idx = 0;
  DF.setLeaveGuard(async () => { if (dirty) await doSave(); return true; });
  draw();
}, { nav: 'ppm' });
function draw() {
  const list = items(R); const n = list.length; if (!n) { $('#page').innerHTML = `<div class="empty">${B('No equipment in this report yet', 'لا توجد معدات في هذا التقرير بعد')}<a class="btn" href="#/report/${R.id}">${B('Open full report', 'فتح التقرير الكامل')}</a></div>`; return; }
  const x = list[idx]; const sec = x.sec; const nDone = list.filter(done).length;
  // the same item in the report as it is NOW (a save may have put a newer copy of the report on screen meanwhile)
  const X = () => { const y = items(R)[idx]; return y && y.sec.key === sec.key && (!x.row || (y.row && y.row.k === x.row.k)) ? y : (items(R).find(z => z.sec.key === sec.key && x.row && z.row && z.row.k === x.row.k) || x); };
  const pic = PIC[sec.template] || PIC[x.it ? 'checklist' : 'checklist'];
  const nc = DF.Num && DF.Num.col(sec); const no = x.row ? ((nc && x.row[nc.key]) || x.row.ref || x.row.name || x.row.code || '') : '';
  const kind = x.row ? [x.row.type || x.row.kind || x.row.pump_type || '', x.row.capacity || ''].filter(Boolean).join(' · ') : '';
  const where = x.row ? [x.row.floor || x.row.level, x.row.location].filter(Boolean).join(' – ') : (sec.unit || '');
  const busy = DF.Team && x.row && R.team ? DF.Team.busyBy(R, sec, x.row) : null;
  const room = x.row && x.row.location ? list.filter(y => y.row && y.sec === sec && y.row.location === x.row.location) : [];
  let qs = '';
  if (x.row) { const cols = DF.liveCols(sec).filter(c => c.type === 'check' && !DF.isNA(c, x.row));
    qs = cols.map(c => { const [en, ar, reasons] = qOf(c, sec.template); const v = x.row[c.key];
      return `<div class="sm-q ${v === 'NO' ? 'bad' : ''}" data-c="${c.key}"><div class="sm-qt">${B(en, ar)}</div><div class="sm-ans"><button class="sm-ok ${v === 'OK' ? 'on' : ''}" data-v="OK">✓ ${B('OK', 'سليم')}</button><button class="sm-no ${v === 'NO' ? 'on' : ''}" data-v="NO">✗ ${B('Faulty', 'به عطل')}</button><button class="sm-na ${v === 'N/A' ? 'on' : ''}" data-v="N/A" title="Not applicable · لا ينطبق">—</button></div>
        ${v === 'NO' ? `<div class="sm-why">${B('What is wrong? Tap one', 'ما هو العطل؟ اضغط على واحد')}<div class="sm-chips">${reasons.concat([['Other', 'أخرى']]).map(([e, a]) => `<button class="${String(x.row.remarks || '').includes(e) ? 'on' : ''}" data-r="${esc(e)}" data-ra="${esc(a)}">${B(e, a)}</button>`).join('')}</div></div>` : ''}</div>`; }).join(''); }
  if (x.flow) { const F = sec.fields || {}; const fd = (k, en, ar, opts) => { const f = (sec.def.fields || []).find(y => y.key === k) || {}; return `<label class="sm-fd"><span>${B(en, ar)}</span>${opts ? `<select class="inp" data-f="${k}">${opts.map(o => `<option ${F[k] === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` : `<input class="inp" inputmode="decimal" data-f="${k}" value="${esc(F[k] || '')}">`}</label>`; };
    qs = `<div class="card"><div class="card-b fl-in">${fd('rated_flow', 'Rated flow', 'التدفق المقنن')}${fd('flow_unit', 'Flow unit', 'وحدة التدفق', ['GPM', 'L/min'])}${fd('rated_pressure', 'Rated pressure', 'الضغط المقنن')}${fd('pressure_unit', 'Pressure unit', 'وحدة الضغط', ['bar', 'psi'])}</div></div><div class="sm-flow card" data-flow>${DF.flowHtml(sec)}</div>`; } // 3.18: the 3 test points, net pressure and result worked out by the app
  else if (x.row && sec.def.pressure) { // 3.17: pressure readings, bar or psi
    const AR_P = { pressure: 'الضغط', p_in: 'ضغط الدخول (التغذية)', p_out: 'ضغط الخروج (النظام)' };
    const pi = window.DFPressureIssue ? window.DFPressureIssue(sec.def, x.row) : '';
    qs = sec.def.pressure.fields.map(({ v: k, u }) => { const c = DF.liveCols(sec).find(y => y.key === k) || { label: k }; const un = x.row[u] || 'bar';
      return `<div class="sm-q sm-pr" data-pk="${k}"><div class="sm-qt">${B(c.label, AR_P[k] || c.label)}</div><div class="sm-ans" style="align-items:center"><input class="inp" type="number" inputmode="decimal" step="any" data-p="${k}" value="${esc(x.row[k] == null ? '' : x.row[k])}" style="font-size:20px;font-weight:700;max-width:150px"><button class="${un === 'bar' ? 'sm-ok on' : 'sm-ok'}" data-u="${u}" data-uv="bar">bar</button><button class="${un === 'psi' ? 'sm-ok on' : 'sm-ok'}" data-u="${u}" data-uv="psi">psi</button></div></div>`; }).join('')
      + (pi ? `<div class="alert warn small">⚠ ${esc(pi)} · <span dir="rtl">قراءة ضغط غير طبيعية</span></div>` : '') + qs;
  }
  else if (!x.row) { const d = sec.def; const a = (sec.answers || {})[x.it.id] || {}; const opts = DFItem.opts(d, x.it);
    qs = `<div class="sm-q" data-it="${esc(x.it.id)}"><div class="sm-qt">${B(x.it.text, window.DF_TR ? window.DF_TR(x.it.text) : '')}</div><div class="sm-ans">${opts.map(o => { const g = DFItem.goodList(d, x.it).includes(o); const na = /n\/?a|not app/i.test(o); return `<button class="${na ? 'sm-na' : g ? 'sm-ok' : 'sm-no'} ${a.value === o ? 'on' : ''}" data-o="${esc(o)}">${na ? '—' : g ? '✓' : '✗'} ${B(o, window.DF_TR ? window.DF_TR(o) : o)}</button>`; }).join('')}</div></div>`; }
  $('#page').innerHTML = `<div class="sm-top"><a class="btn" href="#/report/${R.id}">${ic('back')} ${B('Full report', 'التقرير الكامل')}</a><span class="grow"></span><span id="smState" class="sm-state ok">${B('Saved ✓', 'تم الحفظ ✓')}</span><button class="btn ghost icon" id="smHelp" title="Help · مساعدة">?</button></div>
    <div class="sm-prog"><div>${B(`${sec.title.replace(/inspection report/i, '').trim()} – ${idx + 1} of ${n}`, `${idx + 1} من ${n}`)}</div><div class="tm-bar"><i style="width:${Math.round(100 * nDone / n)}%"></i></div><span class="xs muted">${nDone}/${n} ${B('done', 'تم')}</span></div>
    ${busy ? `<div class="alert warn">${B(`${busy} is checking this item now`, `${busy} يفحص هذا العنصر الآن`)} <button class="btn sm" id="smSkip">${B('Skip – go to next', 'تخطَّ – التالي')}</button></div>` : ''}
    <div class="sm-item"><div class="sm-pic">${pic}</div><div class="grow" style="min-width:0">${no ? `<div class="sm-no-big no-tr">${esc(no)}</div>` : ''}<div class="sm-where no-tr">${esc(where)}</div><div class="small muted no-tr">${esc(kind)}</div></div></div>
    <div class="sm-qs">${qs}</div>
    ${x.row ? `<div class="sm-rem"><input class="inp" id="smRem" placeholder="Remark (optional) · ملاحظة (اختياري)" value="${esc(x.row.remarks || '')}" dir="auto">${('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) ? `<button class="btn icon" id="smMic" title="Speak · تحدث">🎤</button>` : ''}</div>` : ''}
    <div class="sm-tools">${x.row ? `<label class="btn lg">${ic('cam')} ${B('Photo', 'صورة')}<input type="file" accept="image/*" capture="environment" id="smPh" hidden></label>` : ''}${room.length > 1 ? `<button class="btn lg ok" id="smRoom">${B(`All ${room.length} items in “${x.row.location}” good`, `كل ${room.length} عناصر في «${x.row.location}» سليمة`)}</button>` : ''}</div>
    <div class="sm-nav"><button class="btn lg" id="smPrev" ${idx === 0 ? 'disabled' : ''}>← ${B('Back', 'السابق')}</button><button class="btn lg" id="smNext2">${B('Next not done', 'التالي غير المفحوص')}</button><button class="btn primary lg" id="smNext">${idx === n - 1 ? B('Finish', 'إنهاء') : B('Next', 'التالي')} →</button></div>`;
  if (DF.Team && x.row && R.team) DF.Team.claim(R, sec, x.row);
  $$('.sm-q [data-v]').forEach(b => b.onclick = () => { const c = b.closest('[data-c]').dataset.c; X().row[c] = X().row[c] === b.dataset.v ? '' : b.dataset.v; DF.autoStatus(X().sec, X().row); touch(); draw(); });
  $$('.sm-pr [data-p]').forEach(inp => { inp.oninput = () => { X().row[inp.dataset.p] = inp.value; DF.autoStatus(X().sec, X().row); touch(); redrawLater = true; }; inp.onblur = () => { if (redrawLater) { redrawLater = false; setTimeout(draw, 0); } }; });
  $$('.sm-pr [data-u]').forEach(b => b.onclick = () => { X().row[b.dataset.u] = b.dataset.uv; DF.autoStatus(X().sec, X().row); touch(); draw(); });
  if (x.flow) { const box = $('#page'); $$('[data-fl],[data-f]', box).forEach(inp => { const h = () => { const s2 = X().sec; if (inp.dataset.fl) { const [pt, k] = inp.dataset.fl.split('.'); s2.flow = s2.flow || {}; (s2.flow[pt] = s2.flow[pt] || {})[k] = inp.value.trim(); } else { s2.fields = s2.fields || {}; s2.fields[inp.dataset.f] = inp.value; } DF.flowRefresh(s2, box); touch(); }; inp.oninput = h; if (inp.tagName === 'SELECT') inp.onchange = h; }); }
  $$('.sm-q [data-o]').forEach(b => b.onclick = () => { const a = X().sec.answers[x.it.id] = X().sec.answers[x.it.id] || {}; a.value = a.value === b.dataset.o ? '' : b.dataset.o; touch(); draw(); });
  $$('.sm-chips [data-r]').forEach(b => b.onclick = async () => { const e = b.dataset.r, a = b.dataset.ra; const txt = `${e} · ${a}`; let rem = String(X().row.remarks || '');
    if (e === 'Other') { const t = await DF.promptDlg?.('Other · أخرى', { label: 'What is wrong? · ما هو العطل؟', ok: 'OK' }); if (!t) return; rem = [rem, t].filter(Boolean).join(' – '); }
    else rem = rem.includes(e) ? rem.replace(txt, '').replace(/\s*–\s*–\s*/g, ' – ').replace(/^\s*–\s*|\s*–\s*$/g, '') : [rem, txt].filter(Boolean).join(' – ');
    X().row.remarks = rem; touch(); draw(); });
  const rem = $('#smRem'); if (rem) { rem.oninput = () => { X().row.remarks = rem.value; touch(); }; rem.onblur = () => { if (redrawLater) { redrawLater = false; setTimeout(draw, 0); } }; }
  const mic = $('#smMic'); if (mic) mic.onclick = () => { try { const SR = window.SpeechRecognition || window.webkitSpeechRecognition; const r = new SR(); r.lang = window.DF_LANG === 'en' ? 'en-US' : 'ar-SA'; r.onresult = ev => { const t = ev.results[0][0].transcript; X().row.remarks = [X().row.remarks, t].filter(Boolean).join(' – '); touch(); draw(); }; r.start(); toast(BT('Speak now', 'تحدث الآن')); } catch { toast(BT('Speaking is not available here', 'التحدث غير متاح هنا'), 'warn'); } };
  const ph = $('#smPh'); if (ph) ph.onchange = async () => { const f = ph.files[0]; if (!f) return; const fd = new FormData(); fd.append('files', f); fd.append('section_key', sec.key); fd.append('row_key', X().row.k); if (no) fd.append('equipment_code', no);
    try { await api('POST', `/api/reports/${R.id}/attachments`, fd); toast(BT('Photo saved', 'تم حفظ الصورة')); } catch (e) { toast(e.message, 'err'); } };
  if ($('#smRoom')) $('#smRoom').onclick = () => { const loc = X().row.location; items(R).filter(y => y.row && y.sec.key === sec.key && y.row.location === loc).forEach(y => { DF.liveCols(y.sec).filter(c => c.type === 'check').forEach(c => { if (!y.row[c.key]) y.row[c.key] = DF.isNA(c, y.row) ? 'N/A' : 'OK'; }); DF.autoStatus(y.sec, y.row); }); touch(); toast(BT(`${room.length} items marked OK`, `تم تعليم ${room.length} عناصر سليمة`)); draw(); };
  const next = () => { const l2 = items(R); if (idx < l2.length - 1) { idx++; draw(); window.scrollTo(0, 0); } else { flush(); toast(R._own ? BT('All your items are done – check them, then tap Finish my part', 'تم فحص كل عناصرك – راجعها ثم اضغط إنهاء جزئي') : BT('All items done – open the full report to check and submit', 'تم فحص كل العناصر – افتح التقرير الكامل للمراجعة والإرسال'), 'ok', 6000); DF.go('/report/' + R.id); } };
  $('#smNext').onclick = next; if ($('#smSkip')) $('#smSkip').onclick = next;
  $('#smPrev').onclick = () => { if (idx > 0) { idx--; draw(); } };
  $('#smNext2').onclick = () => { const l2 = items(R); const j = l2.findIndex((y, k) => k > idx && !done(y)); const j2 = j >= 0 ? j : l2.findIndex(y => !done(y)); if (j2 >= 0) { idx = j2; draw(); window.scrollTo(0, 0); } else toast(BT('Everything is done', 'تم فحص كل شيء')); };
  $('#smHelp').onclick = () => modal({ title: 'Help · مساعدة', body: `<div class="stack">${B('Check each item. Green = good, red = problem.', 'افحص كل عنصر. الأخضر = سليم، الأحمر = مشكلة.')}${B('If something is wrong, tap the reason – no typing needed.', 'إذا كان هناك عطل، اضغط على السبب – لا حاجة للكتابة.')}${B('Take a photo of every problem.', 'التقط صورة لكل مشكلة.')}${B('Your work saves by itself, even with no internet.', 'عملك يُحفظ تلقائياً حتى بدون إنترنت.')}</div>`, foot: '<button class="btn primary" data-close>OK · حسناً</button>' });
}

// ------------------------------------------------------------------ hooks: home page, editor button
DF.route('/home', () => Simple.home(), { nav: 'dashboard' });
Simple.editorButton = r => r && (r.type === 'ppm' || r.type === 'checklist') && r.type !== 'checklist' && r.status === 'draft' && r.can && r.can.edit && r.sections.some(s => s.mode !== 'form')
  ? `<a class="btn ok lg block sm-insp" href="#/inspect/${r.id}" style="margin-bottom:12px">${ic('check')} ${B('Inspect one by one', 'فحص عنصر بعنصر')}</a>` : '';
})();
