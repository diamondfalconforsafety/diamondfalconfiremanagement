/* Diamond Falcon Fire Management — 3.14 team work.
   - "Team checklists" access, given by the administrator: the company's sites, clients and site checklists are shared by
     everyone who has it, and anything they make is shared at once. A new account sees only its own work until it gets access.
   - Team report: the lead opens this month's report and invites the technicians who are with him on site. They join the
     lead's own report (not a copy), work at the same time in their part of the site, preview their part and tap Finish.
     Inside the app the lead (and admin) see who updated each item; the client's PDF and Service Report do not change. */
(function () {
'use strict';
if (!window.DF_OPEN || !window.DF_CLOUD) return;
const { esc, $, $$, ic, toast, modal, confirmDlg, promptDlg, fmtDate, today, api, state: S } = DF;
const C = () => DF.Cloud;
const AR = () => window.DF_LANG !== 'en';
const L = (en, ar) => AR() ? ar : en;
const B = (en, ar) => `${esc(en)} · <span class="no-tr" dir="rtl">${esc(ar)}</span>`; // both languages on one button / message
const nowIso = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const T = DF.Team = {};
T.on = () => !!(C() && C().tAccess);
T.uid = () => C().team.me().uid;

// ------------------------------------------------------------------ the administrator is told about new team sites / checklists
T.announce = (kind, info) => {
  try { C().feedAdd(kind === 'site' ? 'teamsite' : 'teamcl', { uid: T.uid(), by: C().me().name, tech_name: C().me().name, site_name: info.site_name || '', rid: info.rid || null, report_no: '' }); } catch (e) { console.warn('announce', e); }
};

// ------------------------------------------------------------------ first start with access: my own sites, clients and checklists join the team
T.migrate = async function () {
  const mem = C()._mem(); const key = 'dfs_tmig_' + T.uid(); try { if (localStorage.getItem(key) === '3') return; } catch {}
  const own = c => [...mem[c].values()].filter(x => !x._t && !x._own);
  const lc = v => String(v || '').trim().toLowerCase();
  const teamBy = (c, name) => [...mem[c].values()].find(x => x._t && lc(x.name) === lc(name));
  let moved = 0;
  // clients: same name in the team = the same client
  const cmap = new Map();
  for (const cl of own('clients')) { const t = teamBy('clients', cl.name); if (t) { cmap.set(cl.id, t.id); if (!t.name_ar && cl.name_ar) await C().team.toTeam('clients', { ...t, name_ar: cl.name_ar }); } else { await C().team.toTeam('clients', cl); cmap.set(cl.id, cl.id); moved++; } await C().team.dropOwn('clients', cl.id); }
  // sites: same name in the team = the same site; my reports then point to the team site
  const smap = new Map();
  for (const st of own('sites')) { const t = teamBy('sites', st.name); const cid = st.client_id ? cmap.get(st.client_id) || st.client_id : null;
    if (t) smap.set(st.id, t.id); else { await C().team.toTeam('sites', { ...st, client_id: cid }); smap.set(st.id, st.id); moved++; }
    await C().team.dropOwn('sites', st.id); }
  // reports that pointed to a site that already existed in the team
  for (const r of [...mem.reports.values()].filter(x => !x._t && !x._own)) {
    const ns = smap.get(r.site_id), nc = r.client_id ? cmap.get(r.client_id) : null;
    if ((ns && ns !== r.site_id) || (nc && nc !== r.client_id)) { if (r.type === 'checklist') continue; await DF.Local.handle && C().put('reports', { ...r, site_id: ns || r.site_id, client_id: nc || r.client_id }); }
  }
  // site checklists: one per site in the team (if the team already has one, the one with more equipment is kept; nothing is deleted)
  for (const cl of own('reports').filter(x => x.type === 'checklist' && !x.deleted)) {
    const sid = smap.get(cl.site_id) || cl.site_id; const t = [...mem.reports.values()].find(x => x._t && x.type === 'checklist' && x.site_id === sid && !x.deleted);
    const items = x => (x.sections || []).reduce((a, s) => a + ((s.rows || []).length || 1), 0);
    if (!t) { await C().team.toTeam('reports', { ...cl, site_id: sid, client_id: cl.client_id ? cmap.get(cl.client_id) || cl.client_id : null }); await C().team.dropOwn('reports', cl.id); moved++; }
    else if (items(cl) > items(t)) { await C().team.toTeam('reports', { ...t, sections: cl.sections, header: { ...t.header, ...cl.header }, version: (t.version || 0) + 1, updated_at: nowIso(), changes: [...(t.changes || []), { at: nowIso(), by: C().me().name, sec: '', item: '', change: 'Checklist joined with ' + C().me().name + '\'s own checklist' }] }); await C().team.dropOwn('reports', cl.id); }
    else await C().put('reports', { ...cl, deleted: 1 }); // the team's checklist is kept; mine stays in my account as deleted (can be restored by the administrator)
  }
  try { localStorage.setItem(key, '3'); } catch {}
  if (moved) { toast(L(`${moved} of your site(s) / checklist(s) are now shared with the team`, `تمت مشاركة ${moved} من مواقعك / قوائمك مع الفريق`), 'ok', 6000); await DF.loadRef(true).catch(() => {}); if (/#\/(sites|monthly|dashboard)/.test(location.hash)) DF.render(); }
};

// ------------------------------------------------------------------ banner for an account without team access (Sites, Monthly visit)
T.banner = () => {
  if (!C() || C().sup || C().filer) return C() && C().sup && C().rulesOld ? `<div class="alert err" style="margin-bottom:12px">${ic('warn')}<div><b>${L('Publish the database rules 3.14 in Firebase', 'انشر قواعد قاعدة البيانات 3.14 في Firebase')}</b><div class="small">${L('Until then team checklists and team reports are switched off – everything else works as before.', 'حتى ذلك الحين تكون قوائم الفريق وتقارير الفريق متوقفة – وكل شيء آخر يعمل كما كان.')}</div></div></div>` : '';
  if (T.on()) return `<div class="alert ok tm-banner" style="margin-bottom:12px">${ic('users')}<div>${B('Team checklists: shared with everyone who has access', 'قوائم الفريق: مشتركة مع كل من لديه صلاحية')}</div></div>`;
  return `<div class="alert warn tm-banner" style="margin-bottom:12px">${ic('shield')}<div><b>${B('Team checklists: not given yet', 'قوائم الفريق: لم تُمنح بعد')}</b><div class="small">${B('You see only the sites and checklists you make yourself. Ask the administrator for access to the company sites.', 'ترى فقط المواقع والقوائم التي تنشئها بنفسك. اطلب من المدير صلاحية الوصول إلى مواقع الشركة.')}</div></div></div>`;
};

// ------------------------------------------------------------------ checklist change history
T.historyDialog = function (rep) {
  const list = [...(rep.changes || [])].reverse();
  modal({ title: L('Checklist change history', 'سجل تغييرات القائمة') + ' · ' + esc(rep.site_name || ''), wide: true, body: list.length
    ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${L('When', 'متى')}</th><th>${L('Who', 'من')}</th><th>${L('Item', 'العنصر')}</th><th>${L('Change', 'التغيير')}</th><th class="hide-m">${L('From report', 'من التقرير')}</th></tr></thead><tbody>${list.slice(0, 300).map(x => `<tr><td class="small nowrap">${fmtDate(x.at, true)}</td><td class="small no-tr">${esc(x.by || '')}</td><td class="small no-tr">${esc(x.item || '')}<div class="xs muted">${esc(x.sec || '')}</div></td><td class="small no-tr">${esc(x.change || '')}</td><td class="hide-m xs muted no-tr">${esc(x.report || '')}</td></tr>`).join('')}</tbody></table></div>`
    : `<div class="empty">${ic('hist')}<div>${L('No changes yet.', 'لا توجد تغييرات بعد.')}</div></div>`, foot: `<button class="btn" data-close>${L('Close', 'إغلاق')}</button>` });
};
DF.onChecklistSynced = (n) => { if (DF.Editor && DF.Editor.rep && DF.Editor.rep.type !== 'checklist') toast(L(`Site checklist updated automatically – ${n} change(s)`, `تم تحديث قائمة الموقع تلقائياً – ${n} تغيير`), 'ok', 3500); };

// ================================================================== team report
// ---- parts of the site: by building, by floor, by system, or no split
const FLOOR_RE = /\b(basement\s*\d*|b\d+|lower\s*ground|ground(\s*floor)?|g\.?\s*f\.?|mezz(anine)?|roof(\s*top)?|podium|(\d{1,2})\s*(st|nd|rd|th)?\s*(floor|fl\.?)|(floor|level|lvl|fl\.?)\s*-?\s*(\d{1,2})|l\s*-?\s*(\d{1,2}))\b/i;
const floorOf = row => {
  const t = [row.floor, row.level, row.location].filter(Boolean).join(' '); const m = t.match(FLOOR_RE); if (!m) return '';
  const s = m[0].toLowerCase();
  if (/^b\d|basement/.test(s)) return 'Basement' + ((s.match(/\d+/) || [''])[0] ? ' ' + s.match(/\d+/)[0] : '');
  if (/ground|g\.?\s*f/.test(s)) return 'Ground floor'; if (/roof/.test(s)) return 'Roof'; if (/mezz/.test(s)) return 'Mezzanine'; if (/podium/.test(s)) return 'Podium';
  const n = (s.match(/\d+/) || [''])[0]; return n ? 'Floor ' + (+n) : '';
};
const buildingOf = (sec, row) => {
  if (sec.unit) return String(sec.unit).trim();
  const loc = String(row.location || '').trim(); const p = loc.split(/\s[-–]\s|,|\s\/\s/)[0].trim();
  return p && p !== loc ? p : '';
};
const rowText = (sec, row) => [sec.unit, row.floor, row.level, row.location, row.room].filter(Boolean).join(' ').toLowerCase();
T.inPart = (sec, row, part) => {
  if (!part) return true;
  if (part.secs && part.secs.length && !part.secs.includes(sec.key) && !part.secs.includes(sec.template)) return false;
  if (part.floors && part.floors.length) { const f = row ? floorOf(row) : ''; if (!part.floors.includes(f || '(no floor)')) return false; }
  if (part.match && part.match.length) { const t = row ? rowText(sec, row) : String(sec.unit || '').toLowerCase(); if (!part.match.some(m => t.includes(m))) return false; }
  return true;
};
// suggested parts from the report's equipment
T.suggestParts = (rep, mode) => {
  const secs = (rep.sections || []).filter(s => s.mode === 'table' || s.mode === 'checklist');
  const count = new Map(); const add = (k, n = 1) => count.set(k, (count.get(k) || 0) + n);
  if (mode === 'system') return secs.map(s => ({ id: 'p' + s.key, name: s.title + (s.unit ? ' – ' + s.unit : ''), secs: [s.key], n: s.mode === 'table' ? (s.rows || []).length : (s.def.items || []).length }));
  if (mode === 'floor') { secs.forEach(s => s.mode === 'table' ? (s.rows || []).forEach(r => add(floorOf(r) || '(no floor)')) : add('(no floor)', (s.def.items || []).length));
    const order = k => k === 'Basement' || /^Basement/.test(k) ? -10 + (+(k.match(/\d+/) || [0])[0]) : k === 'Ground floor' ? 0 : k === 'Mezzanine' ? 0.5 : /^Floor/.test(k) ? +k.slice(6) : k === 'Podium' ? 0.7 : k === 'Roof' ? 99 : 100;
    return [...count.entries()].sort((a, b) => order(a[0]) - order(b[0])).map(([k, n]) => ({ id: 'f' + k.replace(/\W+/g, ''), name: k === '(no floor)' ? L('No floor in location (pump room, panels…)', 'بدون طابق (غرفة المضخات، اللوحات…)') : k, floors: [k], n })); }
  if (mode === 'building') { secs.forEach(s => s.mode === 'table' ? (s.rows || []).forEach(r => add(buildingOf(s, r) || '(other)')) : add(String(s.unit || '').trim() || '(other)', (s.def.items || []).length));
    const big = [...count.entries()].filter(([k, n]) => k === '(other)' || n >= 2); const small = [...count.entries()].filter(([k, n]) => k !== '(other)' && n < 2);
    const parts = big.filter(([k]) => k !== '(other)').sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ id: 'b' + k.replace(/\W+/g, '').slice(0, 20), name: k, match: [k.toLowerCase()], n }));
    const other = (count.get('(other)') || 0) + small.reduce((a, x) => a + x[1], 0);
    if (other) parts.push({ id: 'bother', name: L('Other / not named', 'أخرى / بدون اسم'), other: true, n: other });
    return parts; }
  return [];
};
const partOf = (rep, uid) => { const t = rep.team || {}; const m = (t.members || []).find(x => x.uid === uid); const ids = m ? [].concat(m.part || []) : t.lead === uid ? [].concat(t.lead_part || []) : []; return (t.parts || []).filter(p => ids.includes(p.id)); };
const inAny = (rep, sec, row, parts) => { if (!parts.length) return true; const t = rep.team || {};
  return parts.some(p => p.other ? !(t.parts || []).filter(q => !q.other).some(q => T.inPart(sec, row, q)) : T.inPart(sec, row, p)); };
T.mine = (rep, sec, row) => inAny(rep, sec, row, partOf(rep, T.uid()));

// ---- choose: alone or team (only with access and internet)
T.askMode = async () => {
  if (!T.on() || !navigator.onLine) return 'alone';
  let others = []; try { others = (await C().team.access()).filter(p => p.uid !== T.uid()); } catch { return 'alone'; }
  if (!others.length) return 'alone'; // nobody else has team access yet: nothing to ask
  return T.askModeDlg(); };
T.askModeDlg = () => new Promise(res => {
  const m = modal({ title: L('Work alone or as a team?', 'العمل منفرداً أم كفريق؟'), foot: false, onClose: () => res(null), body: `<div class="stack">
    <button class="btn lg block mode-btn" data-m="alone">${ic('user')}<span><b>${B('Alone (as today)', 'منفرداً (كما هو اليوم)')}</b><small>${L('Only you fill this report.', 'أنت وحدك تملأ هذا التقرير.')}</small></span></button>
    <button class="btn primary lg block mode-btn" data-m="team">${ic('users')}<span><b>${B('Team – invite people', 'فريق – دعوة أشخاص')}</b><small>${L('Technicians with you on site fill this same report on their phones at the same time.', 'الفنيون معك في الموقع يملؤون نفس التقرير على هواتفهم في نفس الوقت.')}</small></span></button></div>` });
  $$('[data-m]', m.el).forEach(b => b.onclick = () => { m.el.remove(); res(b.dataset.m); });
});

// ---- setup: how to split, who is invited, which part for each person
T.setup = async function (rep) {
  if (!rep || !rep.id) return;
  let people = []; try { people = (await C().team.access()).filter(p => p.uid !== T.uid()); } catch (e) { toast(L('Could not load the list of people: ', 'تعذر تحميل قائمة الأشخاص: ') + (e.message || e), 'err'); return; }
  const t0 = rep.team || {}; let mode = t0.mode || 'none'; const chosen = new Map((t0.members || []).map(x => [x.uid, [].concat(x.part || [])])); let leadPart = [].concat(t0.lead_part || []);
  let parts = t0.parts && t0.parts.length ? t0.parts : [];
  const m = modal({ title: L('Team report – invite the team', 'تقرير الفريق – دعوة الفريق'), wide: true, foot: `<button class="btn" data-close>${L('Cancel', 'إلغاء')}</button><button class="btn primary" id="tmGo">${ic('send')} <span>${L('Save and send invitations', 'حفظ وإرسال الدعوات')}</span></button>`, body: '<div id="tmB"></div>' });
  const draw = () => {
    if (mode !== 'none' && !parts.length) parts = T.suggestParts(rep, mode);
    const pOpts = (sel, uid) => `<select class="inp tm-part" data-u="${esc(uid)}" multiple size="1" style="min-width:150px">${parts.map(p => `<option value="${esc(p.id)}" ${sel.includes(p.id) ? 'selected' : ''}>${esc(p.name)} (${p.n || 0})</option>`).join('')}</select>`;
    $('#tmB', m.el).innerHTML = `<div class="stack">
      <div><b>${L('1 · How to share the work', '1 · طريقة تقسيم العمل')}</b><div class="seg" id="tmMode" style="margin-top:6px">${[['building', L('By building', 'حسب المبنى')], ['floor', L('By floor', 'حسب الطابق')], ['system', L('By system', 'حسب النظام')], ['none', L('No split', 'بدون تقسيم')]].map(([k, n]) => `<button type="button" class="${mode === k ? 'on' : ''}" data-v="${k}">${n}</button>`).join('')}</div>
        <div class="xs muted" style="margin-top:4px">${mode === 'none' ? L('Everyone works anywhere – an item someone is checking shows his name, so nobody checks it twice.', 'الجميع يعمل في أي مكان – العنصر الذي يفحصه شخص يظهر باسمه حتى لا يُفحص مرتين.') : L('Parts are made from the report’s equipment. Give each person his part (hold Ctrl / long-press for more than one).', 'تُنشأ الأجزاء من معدات التقرير. أعطِ كل شخص جزءه.')}</div></div>
      ${mode !== 'none' && parts.length ? `<div class="xs muted">${parts.map(p => `<span class="badge" style="margin:2px">${esc(p.name)} · ${p.n || 0}</span>`).join('')}</div>` : ''}
      <div><b>${L('2 · Invite who is with you on site', '2 · ادعُ من معك في الموقع')}</b>
        ${people.length ? `<div class="tbl-wrap" style="margin-top:6px"><table class="tbl"><thead><tr><th></th><th>${L('User (checklist access)', 'المستخدم (صلاحية القوائم)')}</th>${mode !== 'none' ? `<th>${L('His part', 'جزؤه')}</th>` : ''}</tr></thead><tbody>
          ${mode !== 'none' ? `<tr><td>★</td><td><b>${esc(C().me().name)}</b> <span class="xs muted">${L('you – lead', 'أنت – القائد')}</span></td><td>${pOpts(leadPart, '_lead')}</td></tr>` : ''}
          ${people.map(p => `<tr><td><input type="checkbox" data-inv="${esc(p.uid)}" ${chosen.has(p.uid) ? 'checked' : ''}></td><td><b class="no-tr">${esc(p.name || p.email)}</b><div class="xs muted no-tr">${esc(p.email || '')}</div></td>${mode !== 'none' ? `<td>${pOpts(chosen.get(p.uid) || [], p.uid)}</td>` : ''}</tr>`).join('')}</tbody></table></div>`
        : `<div class="alert warn" style="margin-top:6px">${L('Nobody else has “Team checklists” access yet. The administrator gives it in All users.', 'لا أحد آخر لديه صلاحية «قوائم الفريق» بعد. يمنحها المدير من «كل المستخدمين».')}</div>`}
        <div class="xs muted" style="margin-top:4px">${L('Only accounts the administrator gave “Team checklists” access can be invited. Mr. Kamal (accountant) is not in this list.', 'يمكن دعوة الحسابات التي منحها المدير صلاحية «قوائم الفريق» فقط. الأستاذ كمال (المحاسب) ليس في هذه القائمة.')}</div></div></div>`;
    $$('#tmMode button', m.el).forEach(b => b.onclick = () => { mode = b.dataset.v; parts = mode === 'none' ? [] : T.suggestParts(rep, mode); leadPart = []; chosen.forEach((v, k) => chosen.set(k, [])); draw(); });
    $$('[data-inv]', m.el).forEach(cb => cb.onchange = () => { if (cb.checked) chosen.set(cb.dataset.inv, chosen.get(cb.dataset.inv) || []); else chosen.delete(cb.dataset.inv); });
    $$('.tm-part', m.el).forEach(sel => { sel.onfocus = () => { sel.size = Math.min(6, parts.length); }; sel.onblur = () => { sel.size = 1; }; sel.onchange = () => { const v = [...sel.selectedOptions].map(o => o.value); if (sel.dataset.u === '_lead') leadPart = v; else { chosen.set(sel.dataset.u, v); const cb = $(`[data-inv="${sel.dataset.u}"]`, m.el); if (cb && !cb.checked) cb.checked = true; } }; });
  };
  draw();
  return new Promise(res => {
    $('#tmGo', m.el).onclick = async () => {
      const members = [...chosen.entries()].map(([uid, part]) => { const p = people.find(x => x.uid === uid) || {}; return { uid, name: p.name || p.email || '', part }; });
      if (!members.length) return toast(L('Tick at least one person', 'اختر شخصاً واحداً على الأقل'), 'warn');
      $('#tmGo', m.el).disabled = true;
      try {
        const before = new Set((t0.members || []).map(x => x.uid));
        await api('PUT', `/api/reports/${rep.id}/team`, { mode, parts, members });
        await C().patchReport(rep.id, cur => ({ ...cur, team: { ...cur.team, lead_part: leadPart } }));
        const pname = ids => parts.filter(p => (ids || []).includes(p.id)).map(p => p.name).join(', ');
        for (const mb of members) { if (before.has(mb.uid)) continue;
          await C().team.inbox(mb.uid, { kind: 'invite', rid: rep.id, report_no: DF.repNo(rep) || rep.report_no || '', site_name: rep.site_name || '', site_name_ar: rep.site_name_ar || '', part: pname(mb.part) || '', type: rep.type }); }
        // people removed from the team: their invitation is withdrawn
        const now = new Set(members.map(x => x.uid));
        for (const inv of C().team.inboxList().filter(x => x.kind === 'invite' && x.rid === rep.id && x.from === T.uid() && !now.has(x.to))) await C().team.inboxDel(inv.id);
        try { const sent = await C().team.db().collection('inbox').where('from', '==', T.uid()).where('rid', '==', rep.id).get(); for (const d of sent.docs) if (!now.has(d.data().to)) await d.ref.delete(); } catch {}
        m.el.remove(); toast(L(`Invitations sent to ${members.filter(x => !before.has(x.uid)).length} person(s)`, `تم إرسال الدعوات إلى ${members.filter(x => !before.has(x.uid)).length} شخص`), 'ok', 5000); res(true);
        if (DF.Editor && DF.Editor.rep && DF.Editor.rep.id === rep.id) { const r2 = await api('GET', '/api/reports/' + rep.id); Object.assign(DF.Editor.rep, { team: r2.team, team_uids: r2.team_uids, who: r2.who, can: r2.can }); T.card(); }
      } catch (e) { $('#tmGo', m.el).disabled = false; toast(e.message, 'err'); }
    };
  });
};

// ---- the team card at the top of a team report (lead: progress and who updated; member: his part and Finish)
T.view = { filter: 'mine', who: '' };
const itemsOf = (rep, parts) => { let n = 0, d = 0; for (const sec of rep.sections || []) {
  if (sec.mode === 'table') { const checks = (sec.def.columns || []).filter(c => c.type === 'check'); (sec.rows || []).forEach(r => { if (!inAny(rep, sec, r, parts)) return; n++; if (checks.length ? checks.every(c => r[c.key]) : true) d++; }); }
  else if (sec.mode === 'checklist') { if (!inAny(rep, sec, null, parts)) continue; (sec.def.items || []).forEach(it => { n++; if ((sec.answers || {})[it.id] && sec.answers[it.id].value) d++; }); } }
  return { n, d }; };
const bar = (d, n) => `<div class="tm-bar"><i style="width:${n ? Math.round(100 * d / n) : 0}%"></i></div><span class="xs muted">${d}/${n}</span>`;
T.card = function () {
  const Ed = DF.Editor; const r = Ed && Ed.rep; const el = document.getElementById('teamCard'); if (!el) return;
  if (!r || !r.team) { el.innerHTML = ''; el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const t = r.team; const me = T.uid(); const lead = t.lead === me || (!r._own); const done = t.done || {};
  const myParts = partOf(r, me); const mine = itemsOf(r, myParts);
  const rows = [{ uid: t.lead, name: (t.lead_name || '') + ' ★', part: t.lead_part }, ...(t.members || [])].map(mb => { const ps = (t.parts || []).filter(p => [].concat(mb.part || []).includes(p.id)); const c = itemsOf(r, ps.length ? ps : (t.mode === 'none' ? [] : ps));
    const upd = Object.values(r.who || {}).filter(w => w.u === mb.uid).length;
    return `<tr><td class="no-tr"><b>${esc(mb.name)}</b>${ps.length ? `<div class="xs muted">${esc(ps.map(p => p.name).join(', '))}</div>` : ''}</td><td style="min-width:120px">${t.mode === 'none' ? `<span class="xs muted">${L(`${upd} item(s) updated`, `${upd} عنصر محدث`)}</span>` : bar(c.d, c.n)}</td><td>${done[mb.uid] ? `<span class="badge approved">✓ ${L('finished', 'انتهى')} ${esc(String(done[mb.uid]).slice(11, 16))}</span>` : mb.uid === t.lead ? '' : `<span class="badge submitted">${L('working', 'يعمل')}</span>`}</td>
      <td>${lead && done[mb.uid] && r.status === 'draft' && mb.uid !== t.lead ? `<button class="btn sm ghost" data-reopen="${esc(mb.uid)}">${L('Reopen', 'إعادة فتح')}</button>` : ''}${lead && mb.uid !== me ? `<button class="btn sm ghost" data-only="${esc(mb.uid)}" title="${L('Show only his items', 'عرض عناصره فقط')}">${ic('eye')}</button>` : ''}</td></tr>`; }).join('');
  el.innerHTML = `<div class="card-h"><span class="ttl">${ic('users')} ${lead ? B('Team report – you are the lead', 'تقرير الفريق – أنت القائد') : B(`${t.lead_name}'s report – you are in the team`, `تقرير ${t.lead_name} – أنت في الفريق`)}</span>${lead && r.status === 'draft' ? `<button class="btn sm" id="tmInv">${ic('plus')} ${L('Invite / parts', 'دعوة / الأجزاء')}</button>` : ''}</div>
    <div class="card-b stack">
      ${!lead ? `<div class="alert ${r.can && r.can.finished ? 'ok' : 'info'}">${r.can && r.can.finished ? B('You finished your part – the lead has it. Ask him to reopen it if something must change.', 'انتهيت من جزئك – وهو لدى القائد. اطلب منه إعادة فتحه إذا لزم تغيير شيء.') : B('You are working in the lead’s report – every answer is saved straight into it.', 'أنت تعمل في تقرير القائد – كل إجابة تُحفظ فيه مباشرة.')}</div>` : ''}
      ${myParts.length || t.mode !== 'none' ? `<div class="row" style="gap:8px;align-items:center"><b class="small">${L('My part', 'جزئي')}:</b> <span class="small no-tr">${esc(myParts.map(p => p.name).join(', ') || L('whole report', 'التقرير كله'))}</span> <div style="flex:1;max-width:260px">${bar(mine.d, mine.n)}</div></div>` : ''}
      <div class="seg" id="tmF">${[['mine', L('My part', 'جزئي')], ['all', L('All', 'الكل')], ['todo', L('Not done', 'غير المفحوص')]].map(([k, n]) => `<button type="button" class="${T.view.filter === k ? 'on' : ''}" data-f="${k}">${n}</button>`).join('')}</div>
      ${lead ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${L('Person', 'الشخص')}</th><th>${L('Progress', 'التقدم')}</th><th>${L('Status', 'الحالة')}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
        <div class="xs muted">${ic('shield')} ${L('Who updated what is shown only here in the app (you and the administrator). The PDF and the Service Report for the client do not show any names.', 'من حدّث ماذا يظهر هنا فقط داخل التطبيق (أنت والمدير). ملف PDF وتقرير الخدمة للعميل لا يظهران أي أسماء.')}</div>`
        : (r.status === 'draft' && !(r.can && r.can.finished) ? `<div class="row tm-acts" style="gap:8px;flex-wrap:wrap"><button class="btn" id="tmPrev">${ic('eye')} ${B('Preview my part', 'معاينة جزئي')}</button><button class="btn ok" id="tmFin">${ic('check')} ${B('Finish – send to ' + (t.lead_name || 'the lead'), 'إنهاء – إرسال إلى ' + (t.lead_name || 'القائد'))}</button></div>` : '')}
    </div>`;
  $$('#tmF button', el).forEach(b => b.onclick = () => { T.view.filter = b.dataset.f; T.view.who = ''; T.card(); T.applyAll(); });
  if ($('#tmInv', el)) $('#tmInv', el).onclick = async () => { if (await DF.Editor.ensureSaved()) T.setup(r); };
  $$('[data-reopen]', el).forEach(b => b.onclick = async () => { if (!(await confirmDlg(L('Reopen this person’s part so he can change it again?', 'إعادة فتح جزء هذا الشخص ليتمكن من تغييره مرة أخرى؟'), { ok: L('Reopen', 'إعادة فتح') }))) return;
    try { const rr = await api('POST', `/api/reports/${r.id}/finish`, { uid: b.dataset.reopen, on: false }); r.team = rr.team; T.card(); toast(L('Part reopened', 'تمت إعادة فتح الجزء')); C().team.inbox(b.dataset.reopen, { kind: 'reopen', rid: r.id, report_no: DF.repNo(r), site_name: r.site_name || '' }).catch(() => {}); } catch (e) { toast(e.message, 'err'); } });
  $$('[data-only]', el).forEach(b => b.onclick = () => { T.view.who = T.view.who === b.dataset.only ? '' : b.dataset.only; T.view.filter = 'all'; T.applyAll(); });
  if ($('#tmPrev', el)) $('#tmPrev', el).onclick = () => T.previewMine(r);
  if ($('#tmFin', el)) $('#tmFin', el).onclick = () => T.finish(r);
};
T.previewMine = function (r) {
  const parts = partOf(r, T.uid()); const me = T.uid(); const rows = [];
  for (const sec of r.sections || []) {
    if (sec.mode === 'table') (sec.rows || []).forEach(row => { const w = (r.who || {})[sec.key + '|' + row.k]; if (!(w && w.u === me) && !(parts.length && inAny(r, sec, row, parts))) return; const bad = DF.Local.analyse([{ ...sec, rows: [row] }]).defects.length;
      rows.push(`<tr class="${bad ? 'bad' : ''}"><td class="no-tr">${esc((DF.Num.col(sec) && row[DF.Num.col(sec).key]) || row.ref || '')}</td><td class="no-tr">${esc(row.location || '')}</td><td class="small">${esc(sec.title)}</td><td>${bad ? `<b style="color:var(--bad)">${L('Fault', 'عطل')}</b>` : L('OK', 'سليم')}</td></tr>`); });
  }
  const atts = (r.attachments || []).filter(a => a.by === C().me().name).length;
  modal({ title: B('Preview my part', 'معاينة جزئي'), wide: true, body: `<div class="small" style="margin-bottom:8px">${L(`${rows.length} item(s) · ${atts} photo(s)`, `${rows.length} عنصر · ${atts} صورة`)}</div>${rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>No.</th><th>${L('Location', 'الموقع')}</th><th>${L('System', 'النظام')}</th><th>${L('Result', 'النتيجة')}</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>` : `<div class="empty">${L('Nothing filled in yet.', 'لم يُملأ شيء بعد.')}</div>`}`,
    foot: `<button class="btn" data-close>${L('Back – change', 'رجوع – تعديل')}</button><button class="btn ok" id="pmFin">${ic('check')} ${L('Finish', 'إنهاء')}</button>` });
  $('#pmFin').onclick = () => { document.querySelectorAll('.modal-bg').forEach(x => x.remove()); T.finish(r); };
};
T.finish = async function (r) {
  if (!(await DF.Editor.ensureSaved())) return;
  let pend = 0; try { pend = await C().pendingCount(); } catch {} if (pend) return toast(L('Some changes are still waiting for internet – wait until they are uploaded, then tap Finish.', 'بعض التغييرات ما زالت بانتظار الإنترنت – انتظر حتى تُرفع ثم اضغط إنهاء.'), 'warn', 7000);
  if (!(await confirmDlg(B('Finish your part? Your work is already in the lead’s report. After this only the lead can reopen it.', 'إنهاء جزئك؟ عملك موجود في تقرير القائد. بعد ذلك فقط القائد يستطيع إعادة فتحه.'), { ok: L('Finish', 'إنهاء') }))) return;
  try { const rr = await api('POST', `/api/reports/${r.id}/finish`, { on: true }); Object.assign(r, { team: rr.team, can: rr.can });
    const mine = itemsOf(r, partOf(r, T.uid())); const faults = Object.entries(r.who || {}).filter(([, w]) => w.u === T.uid()).length;
    await C().team.inbox(r.team.lead, { kind: 'finished', rid: r.id, report_no: DF.repNo(r), site_name: r.site_name || '', items: mine.d, updated: faults });
    toast('Finished – sent to the lead. Thank you! · تم الإنهاء – أُرسل إلى القائد. شكراً لك!', 'ok', 6000); DF.render(); } catch (e) { toast(e.message, 'err', 7000); }
};

// ---- show only my part / one person / not done (screen filter only; nothing is removed from the report)
T.secHidden = (rep, sec) => { if (!rep || !rep.team) return false; const f = T.view.filter; if (f !== 'mine') return false; const parts = partOf(rep, T.uid()); if (!parts.length) return false;
  if (sec.mode === 'table') return !(sec.rows || []).some(r => inAny(rep, sec, r, parts)); return !inAny(rep, sec, null, parts); };
T.rowHidden = (rep, sec, row) => { if (!rep || !rep.team) return false; const f = T.view.filter;
  if (T.view.who) { const w = (rep.who || {})[sec.key + '|' + row.k]; return !(w && w.u === T.view.who); }
  if (f === 'mine') { const parts = partOf(rep, T.uid()); return parts.length ? !inAny(rep, sec, row, parts) : false; }
  if (f === 'todo') { const checks = (sec.def.columns || []).filter(c => c.type === 'check'); return checks.length ? checks.every(c => row[c.key]) : true; }
  return false; };
const initials = n => String(n || '?').split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
T.decorate = function (sec, rowsEl) {
  const r = DF.Editor && DF.Editor.rep; if (!r || !r.team || !rowsEl) return;
  const lead = !r._own; const claims = r.claims || {}; const now = Date.now();
  $$('[data-k]', rowsEl).forEach(el => { const row = (sec.rows || []).find(x => x.k === el.dataset.k); if (!row) return;
    el.style.display = T.rowHidden(r, sec, row) ? 'none' : '';
    const w = (r.who || {})[sec.key + '|' + row.k]; const cl = claims[sec.key + '|' + row.k];
    let b = el.querySelector('.who-b'); if (b) b.remove();
    let html = '';
    if (cl && cl.u !== T.uid() && now - Date.parse(String(cl.t).replace(' ', 'T') + 'Z') < 600000 && !(w && w.t > cl.t)) html = `<span class="who-b busy" title="${esc(cl.n)}">${ic('user')} ${esc(L(cl.n + ' is checking', cl.n + ' يفحصه'))}</span>`;
    else if (w && lead) html = `<span class="who-b" title="${esc(w.n + ' · ' + w.t)}">${esc(initials(w.n))} · ${esc(String(w.t).slice(11, 16))}</span>`;
    if (html) { const host = el.querySelector('.rc-h .grow, td.sr') || el; host.insertAdjacentHTML('beforeend', html); } });
};
T.applyAll = function () { const r = DF.Editor && DF.Editor.rep; if (!r) return; (r.sections || []).forEach(sec => { const card = document.getElementById('sec-' + sec.key); if (!card) return; card.style.display = T.secHidden(r, sec) ? 'none' : ''; if (sec.mode === 'table') T.decorate(sec, card.querySelector('.rows')); }); };
// "no split": the item a technician opens shows his name to the others for 10 minutes
T.claim = DF.debounce((rep, sec, row) => { if (!rep || !rep.team || rep.team.mode !== 'none' || rep.status !== 'draft' || !navigator.onLine) return; const k = sec.key + '|' + row.k; const me = C().me().name;
  C().patchReport(rep.id, cur => { const cl = { ...(cur.claims || {}) }; const cut = Date.now() - 600000; Object.keys(cl).forEach(x => { if (Date.parse(String(cl[x].t).replace(' ', 'T') + 'Z') < cut) delete cl[x]; }); cl[k] = { u: T.uid(), n: me, t: nowIso() }; return { ...cur, claims: cl }; })
    .then(nx => { if (DF.Editor.rep && DF.Editor.rep.id === rep.id) DF.Editor.rep.claims = nx.claims; }).catch(() => {}); }, 300);
T.busyBy = (rep, sec, row) => { const c = (rep.claims || {})[sec.key + '|' + row.k]; const w = (rep.who || {})[sec.key + '|' + row.k]; if (!c || c.u === T.uid()) return null; if (Date.now() - Date.parse(String(c.t).replace(' ', 'T') + 'Z') > 600000) return null; if (w && w.t > c.t) return null; return c.n; };

// ---- invitations: join / not now (Notifications page and a pop-up)
T.invites = () => C().team.inboxList().filter(x => x.kind === 'invite' && !x.accepted && !x.declined);
T.messages = () => C().team.inboxList().filter(x => (x.kind === 'finished' || x.kind === 'reopen') && !x.seen);
T.join = async inv => { try { await C().team.inboxUpdate(inv.id, { accepted: true, accepted_at: nowIso() }); inv.accepted = true; C().team.follow();
    toast(L('Joining the report…', 'جاري الانضمام إلى التقرير…'), 'ok', 2500);
    for (let i = 0; i < 40; i++) { if (C()._mem().reports.has(inv.rid)) break; await new Promise(r => setTimeout(r, 250)); }
    DF.go('/report/' + inv.rid); } catch (e) { toast(e.message, 'err'); } };
T.notNow = async inv => { try { await C().team.inboxUpdate(inv.id, { declined: true, declined_at: nowIso() }); toast(L('The invitation stays in Notifications until the report is submitted.', 'تبقى الدعوة في الإشعارات حتى يُرسل التقرير.')); } catch {} };
// ---- 3.14: "Continue team report" on the home screen – every team report I joined that is still open for me.
// Gone once I tapped Finish, the lead submitted it, or the lead took me out (then only the lead changes it).
T.active = async () => { const seen = new Set(), out = [];
  for (const x of C().team.inboxList().filter(y => y.kind === 'invite' && y.accepted && !y.declined && y.rid)) { if (seen.has(x.rid)) continue; seen.add(x.rid);
    try { const r = DF.Local && DF.Local.getReport ? await DF.Local.getReport(+x.rid, { light: true }) : await DF.api('GET', '/api/reports/' + x.rid); if (r && r.status === 'draft' && r.can && r.can.edit && !r.can.finished) out.push({ id: r.id, no: DF.repNo(r), site: r.site_name || x.site_name || '', site_ar: r.site_name_ar || x.site_name_ar || '', lead: (r.team || {}).lead_name || x.from_name || '' }); } catch {} }
  return out; };
T.fillContinue = async (el, simple) => { if (!el) return; const list = await T.active().catch(() => []); if (!el.isConnected) return;
  el.innerHTML = list.map(x => `<a class="${simple ? 'sm-cont' : 'card tm-cont'}" href="#/${simple ? 'inspect' : 'report'}/${x.id}" data-cont="${x.id}">${ic('users')}<span class="grow">${B('Continue team report', 'متابعة تقرير الفريق')}<small class="no-tr">${esc(x.site)}${x.site_ar ? ' (' + esc(x.site_ar) + ')' : ''} · ${esc(x.no)} · ${esc(x.lead)}</small></span>${ic('chev')}</a>`).join(''); };
T.inviteHtml = () => T.invites().map(inv => `<div class="nt-row new tm-inv" data-inv="${esc(inv.id)}"><span class="nt-ic">👥</span><div class="grow" style="min-width:0">
    <b>${B(`${inv.from_name} invites you to a team report`, `${inv.from_name} يدعوك إلى تقرير فريق`)}</b><div class="small no-tr">${esc(inv.report_no || '')} · ${esc(inv.site_name || '')}${inv.site_name_ar ? ' · ' + esc(inv.site_name_ar) : ''}${inv.part ? ` · ${L('your part', 'جزؤك')}: <b>${esc(inv.part)}</b>` : ''}</div><div class="xs muted">${fmtDate(inv.at, true)}</div></div>
    <div class="row nowrap" style="gap:6px"><button class="btn ok" data-join>${L('Join', 'انضم')} · <span class="no-tr">${AR() ? 'Join' : 'انضم'}</span></button></div></div>`).join('');
T.bindInvites = root => $$('.tm-inv', root || document).forEach(el => { const inv = T.invites().find(x => x.id === el.dataset.inv); if (!inv) return; $('[data-join]', el).onclick = () => T.join(inv); });
T.count = () => (C() && C().team ? T.invites().filter(x => !x.declined).length + T.messages().length : 0);
let seenInv = null;
const prevCC = DF.onCloudChange;
DF.onCloudChange = c => {
  if (prevCC) prevCC(c);
  if (c === 'inbox') {
    const list = C().team.inboxList(); const ids = new Set(list.map(x => x.id));
    if (seenInv) list.filter(x => !seenInv.has(x.id)).forEach(x => {
      if (x.kind === 'invite') { const t = L(`${x.from_name} invites you to a team report – ${x.site_name}${x.part ? ' – your part: ' + x.part : ''}`, `${x.from_name} يدعوك إلى تقرير فريق – ${x.site_name}${x.part ? ' – جزؤك: ' + x.part : ''}`); toast(t, 'ok', 9000); DF.sysNotify && DF.sysNotify(L('Team report invitation', 'دعوة إلى تقرير فريق'), t); }
      if (x.kind === 'finished') { const t = L(`${x.from_name} finished his part – ${x.report_no}`, `${x.from_name} انتهى من جزئه – ${x.report_no}`); toast(t, 'ok', 7000); DF.sysNotify && DF.sysNotify(L('Part finished', 'تم إنهاء جزء'), t); }
      if (x.kind === 'reopen') toast(L(`${x.from_name} reopened your part – ${x.report_no}`, `${x.from_name} أعاد فتح جزئك – ${x.report_no}`), 'warn', 7000); });
    seenInv = ids; if (DF.updateBell) DF.updateBell(); if (location.hash === '#/notices') DF.render();
  }
  if ((c === 'inbox' || c === 'reports') && document.getElementById('tmCont')) { clearTimeout(T._fc); T._fc = setTimeout(() => { const el = document.getElementById('tmCont'); if (el) T.fillContinue(el, !!document.querySelector('.sm-tiles')); }, 600); }
  if (c === 'reports' && DF.Editor && DF.Editor.rep && DF.Editor.rep.team && document.getElementById('teamCard')) {
    const cur = C()._mem().reports.get(DF.Editor.rep.id); if (cur) { const r = DF.Editor.rep; const before = JSON.stringify([r.team, r.status]); Object.assign(r, { team: cur.team, who: cur.who, claims: cur.claims, status: cur.status });
      if (r._own || cur._own) { DF.Local.getReport(r.id).then(g => { r.can = g.can; if (JSON.stringify([r.team, r.status]) !== before) DF.render(); else { T.card(); T.applyAll(); } }).catch(() => {}); } else { T.card(); T.applyAll(); } }
  }
};
setTimeout(() => { try { seenInv = new Set(C().team.inboxList().map(x => x.id)); } catch {} }, 4000);
// periodically: shared changes saved offline are merged into the server copy as soon as the internet is back
setInterval(() => { if (navigator.onLine && C() && C().flushShared && S.me) C().flushShared(); }, 10000);
})();
// the administrator: new accounts that signed up (they see nothing of the company until access is given)
(function () {
  if (!window.DF_OPEN || !window.DF_CLOUD) return;
  const prev = DF.afterStart;
  DF.afterStart = () => { if (prev) prev(); const C = DF.Cloud; if (!C || !C.sup || C.rulesOld) return;
    setTimeout(async () => { try { const [people, team] = await Promise.all([C.sv.people(), C.team.access()]); const has = new Set(team.map(t => t.uid));
      const key = 'dfs_newacc_' + C.team.me().uid; let seen = []; try { seen = JSON.parse(localStorage.getItem(key) || '[]'); } catch {}
      const fresh = people.filter(p => !has.has(p.uid) && p.uid !== C.team.me().uid && p.created && (Date.now() - Date.parse(p.created)) < 7 * 86400000 && !seen.includes(p.uid));
      if (fresh.length) { const ar = window.DF_LANG !== 'en'; DF.toast(ar ? `${fresh.length} حساب جديد – لا يرون مواقع الشركة حتى تمنحهم الصلاحية (كل المستخدمين)` : `${fresh.length} new account(s) signed up – they see no company sites until you give access (All users)`, 'ok', 9000);
        try { localStorage.setItem(key, JSON.stringify([...seen, ...fresh.map(p => p.uid)].slice(-200))); } catch {} } } catch {} }, 5000); };
})();
