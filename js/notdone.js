/* Diamond Falcon Fire Management — 3.15 "Not completed".
   Every report that was started and not yet submitted, in one place (like a saved draft post). A visit of several days
   stays here with how far it is; after the app was closed: open the app → Not completed → Continue. Submitted reports leave
   the box. A report not needed any more can be deleted: it waits 30 days in the Recycle bin, then it is gone.
   The administrator also sees the unfinished reports of every technician. The accountant (Report File) does not see this box. */
(function () {
'use strict';
if (!window.DF_OPEN || !window.DF_CLOUD) return;
const { esc, $, $$, ic, toast, confirmDlg, fmtDate, api, state: S } = DF;
const C = () => DF.Cloud;
const AR = () => window.DF_LANG !== 'en';
const B = (en, ar) => `${esc(en)} <span class="nd-ar">· ${esc(ar)}</span>`;
const BT = (en, ar) => `${en} · ${ar}`;
const TYPES = { ppm: ['PPM Report', 'تقرير صيانة وقائية'], emergency: ['Emergency Service', 'خدمة طوارئ'], installation: ['Installation', 'تركيب'], repair: ['Repair', 'إصلاح'], service: ['Service Report', 'تقرير خدمة'] };
const typeOf = t => (TYPES[t] || [t, t])[AR() ? 1 : 0];
const sup = () => !!(C() && C().sup);
const ND = DF.NotDone = {
  show: () => !!(S.me && C() && !C().filer),
  list() { try { return DF.Local && DF.Local.notDone ? DF.Local.notDone() : []; } catch (e) { return []; } },
  count() { return ND.show() ? ND.list().length : 0; },
  refreshBadge() { const n = ND.count(); const a = document.querySelector('#nav a[href="#/notdone"]'); if (!a) return; let c = a.querySelector('.cnt');
    if (!n) { if (c) c.remove(); return; } if (!c) { c = document.createElement('span'); c.className = 'cnt'; a.appendChild(c); } c.textContent = n; },
  // home screen (full and simple): "You have 3 reports not completed"
  fillHome(el, simple) { if (!el || !ND.show()) return; const n = ND.count(); if (!n) { el.innerHTML = ''; return; }
    el.innerHTML = `<a class="${simple ? 'sm-cont nd-home-s' : 'card nd-home'}" href="#/notdone">${ic('clock')}<span class="grow">${B(n === 1 ? 'You have 1 report not completed' : `You have ${n} reports not completed`, `لديك ${n} ${n === 1 ? 'تقرير غير مكتمل' : 'تقارير غير مكتملة'}`)}<small>${B('Tap to continue', 'اضغط للمتابعة')}</small></span>${ic('chev')}</a>`; },
};
const days = s => { if (!s) return 1; const d = Math.floor((Date.now() - new Date(String(s).replace(' ', 'T') + 'Z').getTime()) / 864e5); return Math.max(1, d + 1); };
function card(r, o = {}) {
  const team = r.team ? `<span class="chip">${B('Team', 'فريق')}${r.team.lead ? ' · ' + esc(AR() ? 'القائد: ' : 'lead: ') + esc(r.team.lead) : ''}</span>` : '';
  const who = o.who ? `<span class="chip">${esc(o.who)}</span>` : '';
  const site = r.site_name ? esc(r.site_name) + (r.site_name_ar ? ` <span class="nd-ar">(${esc(r.site_name_ar)})</span>` : '') : esc(r.title || '');
  const pct = typeof r.progress === 'number' ? r.progress : null;
  return `<div class="card nd-card" data-id="${r.id}"${o.uid ? ` data-uid="${esc(o.uid)}"` : ''}>
    <div class="nd-top"><div class="grow"><b>${site}</b> <span class="badge draft">${B('Not completed', 'غير مكتمل')}</span> ${team} ${who}
      <div class="xs muted">${esc(typeOf(r.type))} · ${esc(DF.repNo(r) || r.report_no || '')} · ${AR() ? 'بدأ' : 'started'} ${esc(fmtDate(r.created_at))} · ${AR() ? 'اليوم' : 'day'} ${days(r.created_at)}</div></div>
      <div class="nd-btns">${o.bin ? `<button class="btn sm ok" data-restore>${ic('back')} ${B('Restore', 'استرجاع')}</button>`
        : `<button class="btn sm ok" data-open>${o.uid ? B('Open', 'فتح') : B('Continue', 'متابعة')} ▶</button>${o.canDel ? ` <button class="btn sm danger" data-del>${ic('trash')} ${B('Delete', 'حذف')}</button>` : ''}`}</div></div>
    ${pct !== null ? `<div class="nd-bar"><i style="width:${pct}%"></i></div>` : ''}
    <div class="xs muted">${pct !== null ? `${pct}% ${AR() ? 'من العناصر تم فحصها' : 'of items checked'} · ` : ''}${o.bin ? (AR() ? 'حُذف ' : 'deleted ') + esc(fmtDate(r.deleted_at || r.updated_at, true)) + (r.deleted_by ? ' · ' + esc(r.deleted_by) : '') + ` · ${AR() ? 'يُحذف نهائياً بعد 30 يوماً' : 'gone for good after 30 days'}` : (AR() ? 'آخر حفظ ' : 'last saved ') + esc(fmtDate(r.updated_at, true))}</div></div>`;
}
const pctOf = r => { try { return DF.Local.progressOf(r); } catch { return null; } };
DF.route('/notdone', async ({ params }) => {
  if (!ND.show()) return DF.go('/dashboard'); DF.shell('notdone');
  const tab = (params && params.get && params.get('t')) || 'mine';
  const tabs = `<div class="tabs nd-tabs"><a href="#/notdone" class="${tab === 'mine' ? 'on' : ''}">${B('Mine', 'تقاريري')}</a>${sup() ? `<a href="#/notdone?t=all" class="${tab === 'all' ? 'on' : ''}">${B('All technicians', 'كل الفنيين')}</a>` : ''}<a href="#/notdone?t=bin" class="${tab === 'bin' ? 'on' : ''}">${ic('trash')} ${B('Recycle bin', 'سلة المحذوفات')}</a></div>`;
  const head = n => `<div class="page-h"><div><h1>${B('Not completed', 'غير مكتمل')}${n !== null ? ` (${n})` : ''}</h1><div class="sub">${B('Reports started and not yet submitted. They are saved on this phone and on the server – nothing is lost when the app is closed.', 'تقارير بدأت ولم تُرسل بعد. محفوظة على الجوال وعلى الخادم – لا يضيع شيء عند إغلاق التطبيق.')}</div></div></div>${tabs}`;
  if (tab === 'mine') {
    const list = ND.list();
    $('#page').innerHTML = head(list.length) + (list.length ? list.map(r => card(r, { canDel: r.mine })).join('') : `<div class="empty">${ic('ok')}<div>${B('Nothing open – every report is submitted.', 'لا يوجد شيء مفتوح – كل التقارير مرسلة.')}</div></div>`);
    $$('.nd-card [data-open]').forEach(b => b.onclick = () => DF.go('/report/' + b.closest('.nd-card').dataset.id));
    $$('.nd-card [data-del]').forEach(b => b.onclick = async () => { const id = +b.closest('.nd-card').dataset.id; const r = list.find(x => x.id === id);
      if (!(await confirmDlg(`<b>${esc(r.site_name || r.title || '')}</b> · ${esc(DF.repNo(r) || r.report_no || '')} · ${r.progress}%<br><br>${BT('It goes to the Recycle bin for 30 days, then it is deleted for good.', 'سيُنقل إلى سلة المحذوفات لمدة 30 يوماً ثم يُحذف نهائياً.')}`, { title: BT('Delete this unfinished report?', 'حذف هذا التقرير غير المكتمل؟'), ok: BT('Delete', 'حذف'), danger: true }))) return;
      try { await api('DELETE', '/api/reports/' + id); toast(BT('Moved to the Recycle bin (30 days)', 'نُقل إلى سلة المحذوفات (30 يوماً)')); DF.render(); } catch (e) { toast(e.message, 'err'); } });
    return;
  }
  if (tab === 'bin') {
    let mine = []; try { mine = await api('GET', '/api/notdone/bin'); } catch {}
    let others = [];
    if (sup()) { try { const people = (await C().sv.people()).filter(p => p.uid !== S.me.id); others = (await C().sv.allDrafts(people)).bin; } catch {} }
    const n = mine.length + others.length;
    $('#page').innerHTML = head(null) + `<div class="alert info" style="margin-bottom:10px">${B('Deleted unfinished reports stay here 30 days. Restore puts one back in Not completed.', 'التقارير غير المكتملة المحذوفة تبقى هنا 30 يوماً. «استرجاع» يعيدها إلى غير مكتمل.')}</div>`
      + (n ? mine.map(r => card(r, { bin: true })).join('') + others.map(r => card({ ...r, progress: pctOf(r) }, { bin: true, uid: r._uid, who: r._who })).join('') : `<div class="empty">${ic('trash')}<div>${B('The Recycle bin is empty.', 'سلة المحذوفات فارغة.')}</div></div>`);
    $$('.nd-card [data-restore]').forEach(b => b.onclick = async () => { const c = b.closest('.nd-card'); const id = +c.dataset.id;
      try { if (c.dataset.uid) await C().sv.restore(c.dataset.uid, id); else await api('POST', `/api/reports/${id}/restore`); toast(BT('Restored – it is back in Not completed', 'تم الاسترجاع – عاد إلى غير مكتمل')); DF.render(); } catch (e) { toast(e.message, 'err'); } });
    return;
  }
  // administrator: every technician
  if (!sup()) return DF.go('/notdone');
  $('#page').innerHTML = head(null) + `<div class="empty"><span class="spin"></span></div>`;
  let res; try { const people = (await C().sv.people()).filter(p => p.uid !== S.me.id); res = await C().sv.allDrafts(people); } catch (e) { $('#page').innerHTML = head(null) + `<div class="empty">${esc(e.message)}</div>`; return; }
  const list = res.open;
  $('#page').innerHTML = head(list.length) + `<div class="alert info" style="margin-bottom:10px">${B('Unfinished reports of every technician, newest first. Open shows the report; Delete moves it to the Recycle bin.', 'التقارير غير المكتملة لكل الفنيين. «فتح» يعرض التقرير و«حذف» ينقله إلى سلة المحذوفات.')}</div>`
    + (list.length ? list.map(r => card({ ...r, progress: pctOf(r), team: r.team ? { lead: r.team.lead_name } : null, site_name: r.site_name || r.title }, { uid: r._uid, who: r._who, canDel: true })).join('') : `<div class="empty">${ic('ok')}<div>${B('No unfinished reports.', 'لا توجد تقارير غير مكتملة.')}</div></div>`);
  $$('.nd-card [data-open]').forEach(b => b.onclick = () => { const c = b.closest('.nd-card'); DF.go(`/sv/report/${c.dataset.uid}/${c.dataset.id}`); });
  $$('.nd-card [data-del]').forEach(b => b.onclick = async () => { const c = b.closest('.nd-card'); const r = list.find(x => x.id === +c.dataset.id && x._uid === c.dataset.uid);
    if (!(await confirmDlg(`<b>${esc(r.site_name || r.title || '')}</b> · ${esc(DF.repNo(r) || r.report_no || '')} · ${esc(r._who)}<br><br>${BT('It goes to the Recycle bin for 30 days, then it is deleted for good.', 'سيُنقل إلى سلة المحذوفات لمدة 30 يوماً ثم يُحذف نهائياً.')}`, { title: BT('Delete this unfinished report?', 'حذف هذا التقرير غير المكتمل؟'), ok: BT('Delete', 'حذف'), danger: true }))) return;
    try { await C().sv.remove(c.dataset.uid, +c.dataset.id); toast(BT('Moved to the Recycle bin (30 days)', 'نُقل إلى سلة المحذوفات (30 يوماً)')); DF.render(); } catch (e) { toast(e.message, 'err'); } });
}, { nav: 'notdone' });
// keep the count in the menu and on the home screen up to date
const prev = DF.onCloudChange;
DF.onCloudChange = function (c) { if (prev) prev.apply(this, arguments); if (c === 'reports' || c === 'inbox') { clearTimeout(ND._t); ND._t = setTimeout(() => { ND.refreshBadge(); const h = document.getElementById('ndHome'); if (h) ND.fillHome(h, !!document.querySelector('.sm-tiles')); }, 400); } };
})();
