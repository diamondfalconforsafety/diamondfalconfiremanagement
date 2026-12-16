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
const TYPE = { ppm: 'PPM', emergency: 'Emergency', installation: 'Installation', repair: 'Repair' };
let queue = [], unwatch = null, seenQueue = null, qErr = null;
const notices = () => { try { return [...DF.Cloud._mem().notices.values()].sort((a, b) => (b.at || '').localeCompare(a.at || '')); } catch { return []; } };

// ------------------------------------------------------------------ menu
DF.navExtra = () => {
  const out = [];
  if (isSup()) out.push(['sec', 'Supervisor'], ['sv_appr', 'Approvals', 'check', '/sv/approvals', queue.length || 0], ['sv_users', 'All users', 'users', '/sv/users']);
  const n = notices().length; out.push(['sec', 'Messages'], ['notices', 'Notifications', 'bell', '/notices', n || 0]);
  return out;
};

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
  if (isSup() && !unwatch) unwatch = C().sv.watchQueue(list => {
    const before = seenQueue; queue = list; seenQueue = new Set(list.map(q => q.id));
    if (before) { const fresh = list.filter(q => !before.has(q.id)); if (fresh.length) toast(fresh.length === 1 ? `New report for approval: ${fresh[0].report_no} from ${fresh[0].tech_name}` : `${fresh.length} new reports for approval`, 'ok', 6000); }
    qErr = null; updateCounts(); if (location.hash === '#/sv/approvals') DF.render();
  }, e => { qErr = e; if (location.hash === '#/sv/approvals') DF.render(); });
  if (C()._restored) { toast(`${C()._restored} change(s) saved on this phone earlier were sent to the cloud again`, 'ok', 6000); C()._restored = 0; }
  C().pendingCount().then(n => DF.onPendingChange(n)).catch(() => {});
  const n = notices(); if (n.length) setTimeout(() => toast(n.length === 1 ? noticeText(n[0]) : `You have ${n.length} new notifications – see Notifications`, n.length === 1 && n[0].act === 'return' ? 'warn' : 'ok', 7000), 2500);
};
function updateCounts() { // menu badges without redrawing the page
  const set = (href, v) => { const a = $(`#nav a[href="${href}"]`); if (!a) return; let c = $('.cnt', a); if (!v) { if (c) c.remove(); return; } if (!c) { c = document.createElement('span'); c.className = 'cnt'; a.appendChild(c); } c.textContent = v; };
  set('#/sv/approvals', queue.length); set('#/notices', notices().length);
}
const prevChange = DF.onCloudChange;
DF.onCloudChange = c => {
  if (prevChange) prevChange(c);
  if (c === 'reports') { clearTimeout(DF._psT); DF._psT = setTimeout(() => C().peopleStats(), 4000); }
  if (c === 'notices') { const n = notices(); const last = n[0]; const k = last && last.id;
    if (last && k !== DF._lastNotice) { DF._lastNotice = k; toast(noticeText(last), last.act === 'return' ? 'warn' : 'ok', 7000); }
    updateCounts(); if (location.hash === '#/notices') DF.render(); }
};
const noticeText = n => n.act === 'approve' ? `Report ${n.report_no} was approved by ${n.by}` : `Report ${n.report_no} was returned by ${n.by}${n.note ? ': ' + n.note : ''}`;

// ------------------------------------------------------------------ technician: notifications
DF.route('/notices', async () => {
  DF.shell('notices'); const list = notices();
  $('#page').innerHTML = `<div class="page-h"><div><h1>Notifications</h1><div class="sub">Approvals and returned reports from the supervisor</div></div>${list.length ? `<button class="btn right" id="nClear">${ic('check')} Mark all as read</button>` : ''}</div>
    <div class="card"><div class="card-b flush">${list.length ? list.map(n => `<div class="list-item" data-n="${n.id}"><span class="badge ${n.act === 'approve' ? 'approved' : 'submitted'}">${n.act === 'approve' ? 'approved' : 'returned'}</span>
      <div class="grow" style="min-width:0"><b>${esc(n.report_no)}</b> <span class="xs muted">${esc(TYPE[n.type] || '')}</span><div class="small">${n.act === 'approve' ? 'Approved' : 'Returned for correction'} by ${esc(n.by)} · ${fmtDate(n.at, true)}</div>${n.note ? `<div class="small" style="margin-top:3px"><b>Note:</b> ${esc(n.note)}</div>` : ''}</div>${ic('back', 'ic flipx')}</div>`).join('') : `<div class="empty">${ic('bell')}<div>No new notifications</div></div>`}</div></div>`;
  $$('[data-n]').forEach(el => el.onclick = async () => { const n = list.find(x => String(x.id) === el.dataset.n); await C().seenNotice(n.id); DF.go('/report/' + n.report_id); });
  if ($('#nClear')) $('#nClear').onclick = async () => { await Promise.all(list.map(n => C().seenNotice(n.id))); toast('Done'); DF.render(); };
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
    ${qErr ? `<div class="alert err" style="margin-bottom:12px"><b>${esc(errText(qErr))}</b></div>` : ''}
    <div class="card"><div class="card-b flush">${queue.length ? queue.map(q => `<div class="list-item" data-q="${esc(q.id)}"><span class="badge submitted">waiting</span>
      <div class="grow" style="min-width:0"><b>${esc(q.report_no)}</b> <span class="xs muted">${esc(TYPE[q.type] || q.type || '')}</span><div class="small ellipsis">${esc(q.site_name || '')}${q.inspection_date ? ' · ' + esc(q.inspection_date) : ''}</div>
      <div class="xs muted">By ${esc(q.tech_name)} (${esc(q.tech_email || '')}) · sent ${fmtDate(q.submitted_at, true)}${q.defects_count ? ` · <b style="color:var(--bad)">${q.defects_count} deficienc${q.defects_count > 1 ? 'ies' : 'y'}</b>` : ''}</div></div>${ic('back', 'ic flipx')}</div>`).join('')
      : `<div class="empty">${ic('check')}<div>Nothing is waiting for approval.</div></div>`}</div></div>`;
  $$('[data-q]').forEach(el => el.onclick = () => { const q = queue.find(x => x.id === el.dataset.q); DF.go(`/sv/report/${q.uid}/${q.report_id}?from=appr`); });
}, { nav: 'sv_appr' });

// ------------------------------------------------------------------ supervisor: users
DF.route('/sv/users', async () => {
  if (!needSup()) return; DF.shell('sv_users');
  $('#page').innerHTML = `<div class="empty"><span class="spin"></span></div>`;
  let people, sups; try { [people, sups] = await Promise.all([C().sv.people(), C().sv.supervisors()]); } catch (e) { $('#page').innerHTML = `<div class="empty">${esc(errText(e))}</div>`; return; }
  const supOf = p => sups.find(s => s.uid === p.uid) || ((p.email || '').toLowerCase() === sups[0].email ? sups[0] : null);
  $('#page').innerHTML = `<div class="page-h"><div><h1>All users</h1><div class="sub">${people.length} account(s). An account appears here after its first sign-in with the updated app or website.</div></div></div>
    <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>User</th><th>Reports</th><th class="hide-m">Last seen</th><th>Supervisor</th><th></th></tr></thead><tbody>${people.map(p => { const s = supOf(p); return `<tr>
      <td><b>${esc(p.name || '')}</b><div class="xs muted">${esc(p.email || '')}</div></td>
      <td class="small">${p.reports || 0}${p.waiting ? ` · <span class="badge submitted">${p.waiting} waiting</span>` : ''}${p.approved ? ` · <span class="badge approved">${p.approved} approved</span>` : ''}</td>
      <td class="hide-m small">${p.last_seen ? fmtDate(p.last_seen, true) : ''}</td>
      <td>${s && s.main ? '<span class="badge approved">main</span>' : p.uid === S.me.id ? '<span class="xs muted">you</span>' : `<label class="row nowrap" style="gap:6px"><input type="checkbox" data-sup="${esc(p.uid)}" ${s ? 'checked' : ''}> <span class="small">yes</span></label>`}</td>
      <td><button class="btn sm" data-u="${esc(p.uid)}">${ic('doc')} Reports</button></td></tr>`; }).join('')}</tbody></table></div></div>`;
  $$('[data-u]').forEach(b => b.onclick = () => DF.go('/sv/user/' + b.dataset.u));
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
    $('#svList').innerHTML = list.length ? list.map(r => `<tr data-r="${r.id}"><td><b>${esc(r.report_no || '')}</b><div class="xs muted">${esc(TYPE[r.type] || r.type)}</div></td><td class="small">${esc(r.inspection_date || '')}</td><td><span class="badge ${r.status}">${r.status}</span></td><td class="hide-m small">${fmtDate(r.updated_at, true)}</td></tr>`).join('') : '<tr><td colspan="4" class="empty">No reports</td></tr>';
    $$('#svList tr[data-r]').forEach(tr => tr.onclick = () => DF.go(`/sv/report/${uid}/${tr.dataset.r}`)); };
  $('#page').innerHTML = `<div class="page-h"><div><a class="btn sm ghost" href="#/sv/users">${ic('back')} All users</a><h1>${esc(p.name || 'User')}</h1><div class="sub">${esc(p.email || '')} · ${reps.length} report(s)</div></div>
    <select class="inp right" id="svF" style="max-width:180px"><option value="">All statuses</option><option value="submitted">Waiting approval</option><option value="approved">Approved</option><option value="draft">Draft</option></select></div>
    <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Report</th><th>Date</th><th>Status</th><th class="hide-m">Updated</th></tr></thead><tbody id="svList"></tbody></table></div></div>`;
  $('#svF').onchange = () => draw($('#svF').value); draw('');
}, { nav: 'sv_users' });

// ------------------------------------------------------------------ supervisor: one report
DF.route('/sv/report/:uid/:id', async ({ uid, id, params }) => {
  if (!needSup()) return; DF.shell(params.get('from') === 'appr' ? 'sv_appr' : 'sv_users');
  $('#page').innerHTML = `<div class="empty"><span class="spin"></span><div>Loading the report…</div></div>`;
  let rep; try { rep = await C().sv.report(uid, id); } catch (e) { $('#page').innerHTML = `<div class="empty">${esc(errText(e))}</div>`; return; }
  const back = params.get('from') === 'appr' ? '#/sv/approvals' : '#/sv/user/' + uid;
  if (!rep || rep.deleted) { C().sv.dropQueue(uid + '_' + id); $('#page').innerHTML = `<div class="empty">${ic('warn')}<div>This report was deleted by its owner.</div><a class="btn" href="${back}">${ic('back')} Back</a></div>`; return; }
  const p = (queue.find(q => q.uid === uid) || {});
  $('#page').innerHTML = `<div class="rpt-toolbar no-print" style="margin:-20px -20px 0;border-radius:0">
    <a class="btn sm" href="${back}">${ic('back')}</a><b class="grow ellipsis">${esc(rep.report_no)} · ${esc(rep.site_name || '')}<span class="xs muted"> · ${esc(p.tech_name || rep.created_by_name || '')}</span></b><span class="badge ${rep.status}">${rep.status}</span>
    <button class="btn sm" id="sPdf">${ic('pdf')}<span class="hide-m">PDF</span></button>
    ${rep.status !== 'draft' ? `<button class="btn sm" id="sRet">${ic('back')} Return</button>` : ''}
    ${rep.status !== 'approved' ? `<button class="btn sm ok" id="sAp">${ic('check')} Approve</button>` : ''}</div>
    <div style="padding:12px 0 0">${DF.reviewBanner(rep)}</div>
    <div class="rpt-bg" style="margin:0 -20px">${DF.Render.html(rep, rep.company, a => a.url)}</div>`;
  const act = async (a, note) => { try { await C().sv.review(uid, rep.id, a, note); toast(a === 'approve' ? `Report ${rep.report_no} approved – the technician is notified` : `Report ${rep.report_no} returned to the technician`); DF.go(back.slice(1)); } catch (e) { toast(errText(e), 'err'); } };
  $('#sPdf').onclick = async () => { try { const doc = await DF.Render.buildPdf(rep, rep.company, a => a.url); await DF.saveFile(doc.output('blob'), `${rep.report_no}_${(rep.site_name || 'site').replace(/[^\w]+/g, '_')}.pdf`); } catch (e) { toast('PDF failed: ' + e.message, 'err'); } };
  if ($('#sAp')) $('#sAp').onclick = async () => { const note = await promptDlg('Approve report ' + esc(rep.report_no), { label: 'Note to the technician (optional)', textarea: true, ok: 'Approve' }); if (note !== null) act('approve', note); };
  if ($('#sRet')) $('#sRet').onclick = async () => { const note = await promptDlg('Return report ' + esc(rep.report_no), { label: 'What must be corrected?', textarea: true, ok: 'Return to technician' }); if (note !== null) act('return', note); };
}, { nav: 'sv_appr' });

const errText = e => /permission|insufficient/i.test(String(e && (e.code || e.message))) ? 'Not allowed. Check that the new database rules are published, then sign in again.' : (e && e.message) || String(e);
})();
