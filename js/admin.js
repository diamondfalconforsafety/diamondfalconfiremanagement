/* Diamond Falcon FSMS — equipment register & admin panel */
(function () {
'use strict';
const { api, esc, $, $$, ic, toast, modal, confirmDlg, promptDlg, fmtDate, can, state: S, ROLE_LABEL } = DF;
const CATS = () => { const m = {}; S.templates.filter(t => t.mode === 'table' && t.definition.equipmentCategory).forEach(t => { m[t.definition.equipmentCategory] = t.name; }); return m; };

// ------------------------------------------------------------------ equipment register
DF.route('/equipment', async ({ params }) => {
  const f = { site_id: params.get('site_id') || '', category: params.get('category') || '', q: params.get('q') || '' };
  const rows = await api('GET', `/api/equipment?${new URLSearchParams(f)}`); const cats = CATS();
  $('#page').innerHTML = `<div class="page-h"><div><h1>Equipment & QR Codes</h1><div class="sub">${rows.length} registered item(s) · every item has a unique ID printed as a QR sticker</div></div>
    <div class="row right"><button class="btn navy" id="eqScan">${ic('qr')} Scan</button>${can('equipment.manage') ? `<button class="btn primary" id="eqAdd">${ic('plus')} Register equipment</button>` : ''}</div></div>
    <div class="card"><form class="card-h" id="eqf" style="gap:8px"><div class="search grow" style="min-width:180px">${ic('search')}<input class="inp" name="q" value="${esc(f.q)}" placeholder="Search ID, location, type"></div>
      <select class="inp" name="site_id" style="width:auto;max-width:220px"><option value="">All sites</option>${S.sites.map(s => `<option value="${s.id}" ${+f.site_id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
      <select class="inp" name="category" style="width:auto"><option value="">All categories</option>${Object.entries(cats).map(([k, v]) => `<option value="${k}" ${f.category === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select><button class="btn navy">Apply</button>
      <button type="button" class="btn" id="eqLbl">${ic('print')} Print QR labels</button></form>
    ${rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th><input type="checkbox" id="eqAll"></th><th>Equipment ID</th><th>Category / Type</th><th>Location</th><th>Site</th><th>Last status</th><th></th></tr></thead><tbody>${rows.map(e => `<tr class="click" data-id="${e.id}"><td onclick="event.stopPropagation()"><input type="checkbox" class="eqSel" value="${e.id}"></td><td><b>${esc(e.code)}</b></td><td>${esc(cats[e.category] || e.category)}<div class="xs muted">${esc([e.type, e.capacity].filter(Boolean).join(' · '))}</div></td><td>${esc(e.location || '')}</td><td>${esc(e.site_name || '')}</td>
      <td>${e.last_status ? `<span class="badge ${/good|satisf|pass|replaced/i.test(e.last_status) ? 'good' : 'bad'}">${esc(e.last_status)}</span>` : '<span class="muted xs">—</span>'}<div class="xs muted">${fmtDate(e.last_inspected)}</div></td><td>${ic('eye')}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${ic('qr')}<div>No equipment found. Equipment is registered automatically when inspectors add it to a PPM report, or register it here.</div></div>`}</div>`;
  $('#eqf').onsubmit = e => { e.preventDefault(); DF.go('/equipment?' + new URLSearchParams([...new FormData(e.target)].filter(([, v]) => v))); };
  $$('tr[data-id]').forEach(tr => tr.onclick = () => DF.Equip.show(rows.find(r => r.id === +tr.dataset.id)));
  $('#eqScan').onclick = () => DF.Scanner.open(code => DF.equipmentLookup(code));
  if ($('#eqAdd')) $('#eqAdd').onclick = () => DF.Equip.edit({ site_id: +f.site_id || null, category: f.category });
  if ($('#eqAll')) $('#eqAll').onchange = e => $$('.eqSel').forEach(c => { c.checked = e.target.checked; });
  $('#eqLbl').onclick = () => { const sel = $$('.eqSel:checked').map(c => +c.value); const list = (sel.length ? rows.filter(r => sel.includes(r.id)) : rows);
    DF.Render.qrLabels(list.map(e => ({ code: e.code, type: [e.type, e.capacity].filter(Boolean).join(' '), location: e.location, site: e.site_name }))); };
}, { nav: 'equipment' });

DF.Equip = {
  show(e) {
    const cats = CATS();
    const m = modal({ title: esc(e.code), wide: true, body: `<div class="row" style="align-items:flex-start;gap:20px"><img src="${DF.Render.qrPng(e.code)}" style="width:140px;border:1px solid var(--line);border-radius:8px">
      <dl class="kv grow"><dt>Category</dt><dd>${esc(cats[e.category] || e.category)}</dd><dt>Type / capacity</dt><dd>${esc([e.type, e.capacity].filter(Boolean).join(' · ') || '—')}</dd><dt>Site</dt><dd>${esc(e.site_name || '—')}</dd><dt>Location</dt><dd>${esc(e.location || '—')}</dd>
      ${Object.entries(e.attrs || {}).map(([k, v]) => `<dt>${esc(k.replace(/_/g, ' '))}</dt><dd>${esc(v)}</dd>`).join('')}<dt>Last status</dt><dd>${esc(e.last_status || '—')} ${e.last_inspected ? '· ' + fmtDate(e.last_inspected) : ''}</dd><dt>Registered</dt><dd>${fmtDate(e.created_at)}</dd></dl></div>`,
      foot: `${can('equipment.manage') ? `<button class="btn danger" id="eqDel">${ic('trash')} Deactivate</button><span class="grow"></span><button class="btn" id="eqEd">${ic('edit')} Edit / move</button>` : '<span class="grow"></span>'}<a class="btn" href="#/reports/all?q=" id="eqRep">Reports at site</a><button class="btn primary" id="eqQr">${ic('print')} Print label</button>` });
    $('#eqRep', m.el).href = `#/reports/ppm?site_id=${e.site_id || ''}`; $('#eqRep', m.el).onclick = () => m.close();
    $('#eqQr', m.el).onclick = () => DF.Render.qrLabels([{ code: e.code, type: [e.type, e.capacity].filter(Boolean).join(' '), location: e.location, site: e.site_name }]);
    if ($('#eqEd', m.el)) { $('#eqEd', m.el).onclick = () => { m.close(); this.edit(e); };
      $('#eqDel', m.el).onclick = async () => { if (await confirmDlg(`Deactivate ${esc(e.code)}? It will no longer appear in lists (history is kept).`, { danger: true, ok: 'Deactivate' })) { await api('DELETE', '/api/equipment/' + e.id); m.close(); toast('Equipment deactivated'); DF.render(); } }; }
  },
  edit(e = {}) {
    const cats = CATS();
    const m = modal({ title: e.id ? 'Edit equipment ' + esc(e.code) : 'Register equipment', wide: true, body: `<form id="eqF" class="stack"><div class="msg"></div><div class="grid g2">
      <div class="field"><label class="f">Equipment ID (QR value) *</label><div class="row nowrap"><input class="inp" name="code" value="${esc(e.code || '')}" required style="text-transform:uppercase"><button type="button" class="btn" id="eqGen" title="Generate next ID">Auto</button><button type="button" class="btn" id="eqSc">${ic('qr')}</button></div></div>
      <div class="field"><label class="f">Category *</label><select class="inp" name="category">${Object.entries(cats).map(([k, v]) => `<option value="${k}" ${e.category === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
      <div class="field"><label class="f">Site</label><select class="inp" name="site_id"><option value="">—</option>${S.sites.map(s => `<option value="${s.id}" ${s.id === e.site_id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
      <div class="field"><label class="f">Location (manual entry)</label><input class="inp" name="location" value="${esc(e.location || '')}" placeholder="e.g. Ground Floor – Main Entrance"></div>
      <div class="field"><label class="f">Type</label><input class="inp" name="type" value="${esc(e.type || '')}"></div><div class="field"><label class="f">Capacity</label><input class="inp" name="capacity" value="${esc(e.capacity || '')}"></div>
      <div class="field"><label class="f">Serial number</label><input class="inp" name="a_serial" value="${esc((e.attrs || {}).serial || '')}"></div><div class="field"><label class="f">Manufacturer / brand</label><input class="inp" name="a_brand" value="${esc((e.attrs || {}).brand || '')}"></div>
      <div class="field"><label class="f">Manufacturing date</label><input class="inp" type="date" name="a_mfg_date" value="${esc((e.attrs || {}).mfg_date || '')}"></div><div class="field"><label class="f">Expiry date</label><input class="inp" type="date" name="a_expiry" value="${esc((e.attrs || {}).expiry || '')}"></div>
      </div></form>`, foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="eqS">Save</button>` });
    const F = $('#eqF', m.el);
    $('#eqGen', m.el).onclick = async () => { const t = S.templates.find(x => x.definition.equipmentCategory === F.category.value); const r = await api('GET', '/api/equipment/next-code?prefix=' + ((t && t.definition.codePrefix) || 'EQ')); F.code.value = r.code; };
    $('#eqSc', m.el).onclick = () => DF.Scanner.open(code => { F.code.value = code.toUpperCase(); });
    $('#eqS', m.el).onclick = async () => {
      const d = Object.fromEntries(new FormData(F)); const attrs = { ...(e.attrs || {}) };
      Object.keys(d).filter(k => k.startsWith('a_')).forEach(k => { if (d[k]) attrs[k.slice(2)] = d[k]; else delete attrs[k.slice(2)]; delete d[k]; });
      d.code = d.code.toUpperCase().trim(); d.attrs = attrs; d.site_id = d.site_id ? +d.site_id : null;
      try { e.id ? await api('PUT', '/api/equipment/' + e.id, d) : await api('POST', '/api/equipment', d); toast('Equipment saved'); m.close(); if (location.hash.startsWith('#/equipment')) DF.render(); }
      catch (err) { DF.msgBox($('.msg', F), err.message); }
    };
  },
};

// ------------------------------------------------------------------ users
DF.route('/admin/users', async () => {
  const { users, resets } = await api('GET', '/api/users');
  S.pendingUsers = users.filter(u => u.status === 'pending').length; DF.shell('users');
  $('#page').innerHTML = `<div class="page-h"><div><h1>Employees</h1><div class="sub">${users.length} account(s) · ${S.pendingUsers} awaiting approval</div></div><button class="btn primary right" id="uAdd">${ic('plus')} Create account</button></div>
    ${resets.length ? `<div class="card" style="margin-bottom:14px;border-color:#f5c27a"><div class="card-h"><h2>${ic('warn')} Password reset requests</h2></div><div class="card-b flush">${resets.map(r => `<div class="list-item" style="cursor:default"><div class="grow"><b>${esc(r.name)}</b> <span class="muted small">${esc(r.email)}</span><div class="xs muted">Requested ${fmtDate(r.requested_at, true)}</div></div><button class="btn sm primary" data-code="${r.user_id}">Issue reset code</button></div>`).join('')}</div></div>` : ''}
    <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Employee</th><th>Role</th><th>Status</th><th class="hide-m">Contact</th><th class="hide-m">Last login</th><th></th></tr></thead><tbody>${users.map(u => `<tr>
      <td><b>${esc(u.name)}</b><div class="xs muted">${esc(u.email)}${u.employee_no ? ' · ID ' + esc(u.employee_no) : ''}${u.job_title ? ' · ' + esc(u.job_title) : ''}</div></td>
      <td><select class="inp" data-role="${u.id}" style="min-width:140px" ${u.id === S.me.id || (u.role === 'super_admin' && S.me.role !== 'super_admin') ? 'disabled' : ''}>${Object.entries(ROLE_LABEL).filter(([k]) => k !== 'super_admin' || S.me.role === 'super_admin' || u.role === 'super_admin').map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
      <td><span class="badge ${u.status}">${u.status}</span></td><td class="hide-m small">${esc(u.phone || '')}</td><td class="hide-m small">${u.last_login ? fmtDate(u.last_login, true) : 'never'}</td>
      <td style="white-space:nowrap">${u.id === S.me.id ? '<span class="xs muted">you</span>' : `${u.status !== 'active' ? `<button class="btn sm ok" data-st="${u.id}:active">${u.status === 'pending' ? 'Approve' : 'Reactivate'}</button>` : `<button class="btn sm danger" data-st="${u.id}:suspended">Suspend</button>`}
        <button class="btn sm ghost" data-code="${u.id}" title="Issue password reset code">${ic('shield')}</button><button class="btn sm ghost" data-ed="${u.id}" title="Edit">${ic('edit')}</button>`}</td></tr>`).join('')}</tbody></table></div></div>`;
  const upd = async (id, body) => { try { await api('PUT', '/api/users/' + id, body); toast('Account updated'); DF.render(); } catch (e) { toast(e.message, 'err'); DF.render(); } };
  $$('[data-role]').forEach(s => s.onchange = () => upd(s.dataset.role, { role: s.value }));
  $$('[data-st]').forEach(b => b.onclick = async () => { const [id, st] = b.dataset.st.split(':'); const u = users.find(x => x.id === +id);
    if (st === 'suspended' && !(await confirmDlg(`Suspend <b>${esc(u.name)}</b>? They will be logged out immediately.`, { danger: true, ok: 'Suspend' }))) return; upd(id, { status: st }); });
  $$('[data-code]').forEach(b => b.onclick = async () => { const u = users.find(x => x.id === +b.dataset.code);
    if (!(await confirmDlg(`Issue a one-time password reset code for <b>${esc(u.name)}</b>? Any earlier code stops working.`, { ok: 'Issue code' }))) return;
    const r = await api('POST', `/api/users/${u.id}/reset-code`); const link = `${location.origin}/#/reset?code=${r.code}`;
    modal({ title: 'Reset code for ' + esc(u.name), body: `<p>Give this code to the employee. It is valid for <b>${r.expires}</b> and works once.</p><div style="font-size:1.8rem;font-weight:800;letter-spacing:.15em;text-align:center;padding:14px;background:#f3f5fa;border-radius:10px">${r.code}</div>
      <p class="small">Or send the direct link:</p><input class="inp" readonly value="${esc(link)}" onclick="this.select()">`, foot: `<a class="btn" target="_blank" rel="noopener" href="https://wa.me/${(u.phone || '').replace(/\D/g, '')}?text=${encodeURIComponent('Your Diamond Falcon password reset link: ' + link)}">WhatsApp</a><button class="btn primary" data-close>Done</button>` });
    DF.render(); });
  $$('[data-ed]').forEach(b => b.onclick = () => userDialog(users.find(x => x.id === +b.dataset.ed)));
  $('#uAdd').onclick = () => userDialog();
}, { nav: 'users', perm: ['users.manage'] });
function userDialog(u) {
  const m = modal({ title: u ? 'Edit ' + esc(u.name) : 'Create employee account', body: `<form class="stack" id="uF"><div class="msg"></div>
    <div class="field"><label class="f">Full name *</label><input class="inp" name="name" value="${esc(u ? u.name : '')}" required></div>
    ${u ? '' : `<div class="field"><label class="f">Email *</label><input class="inp" name="email" type="email" required></div>`}
    <div class="grid g2"><div class="field"><label class="f">Mobile</label><input class="inp" name="phone" value="${esc(u ? u.phone || '' : '')}"></div><div class="field"><label class="f">Employee ID</label><input class="inp" name="employee_no" value="${esc(u ? u.employee_no || '' : '')}"></div></div>
    <div class="field"><label class="f">Job title</label><input class="inp" name="job_title" value="${esc(u ? u.job_title || '' : '')}"></div>
    ${u ? '' : `<div class="field"><label class="f">Role</label><select class="inp" name="role">${Object.entries(ROLE_LABEL).filter(([k]) => k !== 'super_admin' || S.me.role === 'super_admin').map(([k, v]) => `<option value="${k}" ${k === 'technician' ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label class="f">Temporary password *</label><input class="inp" name="password" required minlength="8"><div class="hint">At least 8 characters with letters and numbers. Ask the employee to change it after first login.</div></div>`}</form>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="uS">Save</button>` });
  $('#uS', m.el).onclick = async () => { const d = Object.fromEntries(new FormData($('#uF', m.el)));
    try { u ? await api('PUT', '/api/users/' + u.id, d) : await api('POST', '/api/users', d); toast('Saved'); m.close(); DF.render(); } catch (e) { DF.msgBox($('.msg', m.el), e.message); } };
}

// ------------------------------------------------------------------ Google cloud team members (administrator)
DF.route('/admin/members', async () => {
  const list = await api('GET', '/api/cloud/members');
  $('#page').innerHTML = `<div class="page-h"><div><h1>Team members</h1><div class="sub">${list.length} member(s) · ${window.DF_ART ? 'each person opens the page link with their own account' : 'each person signs in with their own email and password'}</div></div><button class="btn primary right lg ${window.DF_ART ? 'hidden' : ''}" id="mAdd">${ic('plus')} Add technician</button></div>
    <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Role</th><th class="hide-m">Status</th><th></th></tr></thead><tbody>${list.map(m => `<tr>
      <td><b>${esc(m.name)}</b><div class="xs muted no-tr">${esc(m.email)}</div></td>
      <td><select class="inp" data-role="${esc(m.uid)}" ${m.uid === S.me.id ? 'disabled' : ''} style="min-width:130px"><option value="technician" ${m.role !== 'admin' ? 'selected' : ''}>Technician</option><option value="admin" ${m.role === 'admin' ? 'selected' : ''}>Administrator</option></select></td>
      <td class="hide-m"><span class="badge ${m.active === false ? 'suspended' : 'active'}">${m.active === false ? 'disabled' : 'active'}</span></td>
      <td>${m.uid === S.me.id ? '<span class="xs muted">you</span>' : `<button class="btn sm ${m.active === false ? 'ok' : ''}" data-act="${esc(m.uid)}">${m.active === false ? 'Enable' : 'Disable'}</button>`}</td></tr>`).join('')}</tbody></table></div></div>
    <div class="alert info" style="margin-top:14px">${window.DF_ART ? '<b>To add a technician:</b> open this page, tap <b>Share</b>, add the person and give them <b>“Contributor”</b> access. They open the link signed in to their own account and appear here after their first visit. Here you can make someone an administrator or switch their access off. To remove a person completely, also remove them in the Share menu.' : 'To give a technician access: tap Add technician, type their name, email and a password, then send them the email and password. They install the app, choose Google cloud and sign in.'}</div>`;
  const upd = async (uid, body) => { try { await api('PUT', '/api/cloud/members/' + encodeURIComponent(uid), body); toast('Saved'); } catch (e) { toast(e.message, 'err'); } DF.render(); };
  $$('[data-role]').forEach(x => x.onchange = () => upd(x.dataset.role, { role: x.value }));
  $$('[data-act]').forEach(b => b.onclick = async () => { const m = list.find(x => x.uid === b.dataset.act); const off = m.active !== false;
    if (off && !(await confirmDlg(`Disable <b>${esc(m.name)}</b>? They can no longer open the company reports.`, { danger: true, ok: 'Disable' }))) return; upd(m.uid, { active: !off }); });
  $('#mAdd').onclick = () => {
    const pw = Math.random().toString(36).slice(2, 6) + Math.floor(1000 + Math.random() * 9000);
    const md = modal({ title: 'Add technician', body: `<form class="stack" id="mF"><div class="msg"></div>
      <div class="field"><label class="f">Full name *</label><input class="inp" name="name" required></div>
      <div class="field"><label class="f">Email *</label><input class="inp no-tr" name="email" type="email" required dir="ltr"></div>
      <div class="field"><label class="f">Password *</label><input class="inp no-tr" name="password" value="${pw}" required minlength="6" dir="ltr"><div class="hint">At least 6 characters. Send it to the technician.</div></div>
      <div class="field"><label class="f">Role</label><select class="inp" name="role"><option value="technician">Technician</option><option value="admin">Administrator</option></select></div></form>`,
      foot: `<button class="btn" data-close>Cancel</button><button class="btn primary lg" id="mS">Add</button>` });
    $('#mS', md.el).onclick = async () => { const d = Object.fromEntries(new FormData($('#mF', md.el))); $('#mS', md.el).disabled = true;
      try { await api('POST', '/api/cloud/members', d); md.close(); await DF.render();
        const text = `Diamond Falcon Fire Safety app\nEmail: ${d.email}\nPassword: ${d.password}\nOpen the app, choose "Google cloud" and sign in.`;
        modal({ title: 'Technician added', body: `<p>Send these sign-in details to ${esc(d.name)}:</p><textarea class="inp no-tr" rows="4" readonly dir="ltr">${esc(text)}</textarea>`,
          foot: `<a class="btn ok lg" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}">WhatsApp</a><button class="btn" data-close>Done</button>` });
      } catch (e) { DF.msgBox($('.msg', md.el), e.message); $('#mS', md.el).disabled = false; } };
  };
}, { nav: 'members', perm: ['members.manage'] });

// ------------------------------------------------------------------ permissions
DF.route('/admin/permissions', async () => {
  const d = await api('GET', '/api/permissions'); const roles = d.roles.filter(r => r !== 'super_admin'); const sa = S.me.role === 'super_admin';
  $('#page').innerHTML = `<div class="page-h"><div><h1>Roles & Permissions</h1><div class="sub">Choose what each role can do. Super Admin always has every permission.</div></div>${sa ? '<button class="btn primary right" id="pS">Save permissions</button>' : ''}</div>
    ${sa ? '' : '<div class="alert warn" style="margin-bottom:12px">Only the Super Admin can change permissions.</div>'}
    <div class="card"><div class="tbl-wrap"><table class="tbl perm-tbl"><thead><tr><th>Permission</th><th>Super Admin</th>${roles.map(r => `<th>${ROLE_LABEL[r]}</th>`).join('')}</tr></thead><tbody>${Object.entries(d.permissions).map(([p, label]) => `<tr><td><b class="small">${esc(label)}</b><div class="xs muted">${p}</div></td><td>${ic('check')}</td>${roles.map(r => `<td><input type="checkbox" style="width:20px;height:20px;accent-color:var(--red)" data-r="${r}" value="${p}" ${(d.matrix[r] || []).includes(p) ? 'checked' : ''} ${sa ? '' : 'disabled'}></td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
  if (sa) $('#pS').onclick = async () => { const m = {}; roles.forEach(r => { m[r] = $$(`[data-r="${r}"]:checked`).map(c => c.value); }); await api('PUT', '/api/permissions', m); toast('Permissions saved – they apply on each user\'s next action'); };
}, { nav: 'perms', perm: ['users.manage'] });

// ------------------------------------------------------------------ templates
DF.route('/admin/templates', async () => {
  const list = await api('GET', '/api/templates?all=1');
  const scopeL = { technical: 'Technical Report', flowtest: 'Fire Pump Flow Test', ppm: 'PPM', emergency: 'Emergency', installation: 'Installation', repair: 'Repair' };
  $('#page').innerHTML = `<div class="page-h"><div><h1>Inspection Templates</h1><div class="sub">Add or change fields, checklist items and dropdown options without changing the software. Changes apply to new report sections.</div></div><button class="btn primary right" id="tAdd">${ic('plus')} New template</button></div>
    <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Template</th><th>Used in</th><th>Layout</th><th>Size</th><th>Status</th><th></th></tr></thead><tbody>${list.map(t => `<tr class="click" data-id="${t.id}"><td><b>${esc(t.name)}</b><div class="xs muted">${esc(t.definition.standard || '')}</div></td><td><span class="badge ${t.scope}">${scopeL[t.scope]}</span></td><td>${t.mode}</td>
      <td class="small">${t.mode === 'table' ? t.definition.columns.length + ' columns' : t.mode === 'checklist' ? t.definition.items.length + ' items' : (t.definition.groups || []).reduce((a, g) => a + g.fields.length, 0) + ' fields'}</td><td><span class="badge ${t.active ? 'active' : 'suspended'}">${t.active ? 'active' : 'hidden'}</span></td><td>${ic('edit')}</td></tr>`).join('')}</tbody></table></div></div>`;
  $$('tr[data-id]').forEach(tr => tr.onclick = () => DF.go('/admin/templates/' + tr.dataset.id));
  $('#tAdd').onclick = () => {
    const m = modal({ title: 'New template', body: `<div class="stack"><div class="field"><label class="f">Name</label><input class="inp" id="tN" placeholder="e.g. Fire Door Inspection"></div>
      <div class="field"><label class="f">Used in</label><select class="inp" id="tS">${Object.entries(scopeL).map(([k, v]) => `<option value="${k}">${v} reports</option>`).join('')}</select></div>
      <div class="field"><label class="f">Layout</label><select class="inp" id="tM"><option value="table">Equipment list (one row per item, e.g. extinguishers)</option><option value="checklist">Checklist (Yes / No / N/A items)</option><option value="form">Service form (fields & tables)</option></select></div>
      <div class="field"><label class="f">Copy from existing (optional)</label><select class="inp" id="tC"><option value="">— start blank —</option>${list.map(t => `<option value="${t.id}">${esc(t.name)} (${t.mode})</option>`).join('')}</select></div></div>`,
      foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="tOk">Create</button>` });
    $('#tOk', m.el).onclick = async () => {
      const name = $('#tN', m.el).value.trim(); if (!name) return toast('Enter a name', 'warn');
      const src = list.find(t => t.id === +$('#tC', m.el).value); const mode = src ? src.mode : $('#tM', m.el).value;
      const def = src ? { ...src.definition, title: name } : mode === 'table' ? { title: name, equipmentCategory: name.toLowerCase().replace(/[^a-z0-9]+/g, '_'), codePrefix: 'EQ', columns: [{ key: 'code', label: 'Equipment ID / QR', type: 'code' }, { key: 'location', label: 'Location', type: 'text', registry: true, wide: true }, { key: 'condition', label: 'Condition', type: 'check' }, { key: 'result', label: 'Result', type: 'select', options: ['Satisfactory', 'Unsatisfactory', 'Needs Maintenance'], good: ['Satisfactory'], result: true }, { key: 'remarks', label: 'Remarks', type: 'text', wide: true }] }
        : mode === 'checklist' ? { title: name, options: ['Yes', 'No', 'N/A'], goodOptions: ['Yes', 'N/A'], repeatable: true, unitLabel: 'Area', fields: [{ key: 'area', label: 'Area', type: 'text' }], items: [{ id: 'i1', text: 'First checkpoint' }] }
        : { title: name, groups: [{ title: 'Details', fields: [{ key: 'description', label: 'Description', type: 'textarea' }] }], lineTables: [] };
      const r = await api('POST', '/api/templates', { name, scope: $('#tS', m.el).value, mode, definition: def }); m.close(); DF.go('/admin/templates/' + r.id);
    };
  };
}, { nav: 'templates', perm: ['templates.manage'] });

const FTYPES = { text: 'Text', number: 'Number', date: 'Date', select: 'Dropdown', check: 'OK / NO / N/A', code: 'Equipment ID (QR)', textarea: 'Long text', multiselect: 'Multi-select', datetime: 'Date & time' };
DF.route('/admin/templates/:id', async ({ id }) => {
  const t = (await api('GET', '/api/templates?all=1')).find(x => x.id === +id); if (!t) return DF.go('/admin/templates');
  const d = JSON.parse(JSON.stringify(t.definition));
  const lines = a => (a || []).join('\n'); const unlines = s => s.split('\n').map(x => x.trim()).filter(Boolean);
  const draw = () => {
    let inner = `<div class="grid g2"><div class="field"><label class="f">Template name</label><input class="inp" id="tName" value="${esc(t.name)}"></div><div class="field"><label class="f">Report title (printed)</label><input class="inp" data-d="title" value="${esc(d.title || '')}"></div>
      <div class="field"><label class="f">Standard / reference</label><input class="inp" data-d="standard" value="${esc(d.standard || '')}"></div><div class="field"><label class="f">Display order</label><input class="inp" type="number" id="tSort" value="${t.sort}"></div></div>
      <label class="check" style="margin-top:10px"><input type="checkbox" id="tAct" ${t.active ? 'checked' : ''}> Active (available to inspectors)</label>`;
    if (t.mode === 'table') inner += `<div class="grid g3" style="margin-top:12px"><div class="field"><label class="f">Equipment category key</label><input class="inp" data-d="equipmentCategory" value="${esc(d.equipmentCategory || '')}"></div><div class="field"><label class="f">ID prefix for new items</label><input class="inp" data-d="codePrefix" value="${esc(d.codePrefix || '')}"></div><div class="field"><label class="f">Legend / note</label><input class="inp" data-d="legend" value="${esc(d.legend || '')}"></div></div>
      <h3 style="margin:18px 0 8px">Columns</h3><div class="drag-list">${d.columns.map((c, i) => `<div class="di" data-i="${i}"><b class="xs muted">${i + 1}</b><input class="inp" style="flex:2;min-width:150px" data-c="label" value="${esc(c.label)}" placeholder="Label"><input class="inp" style="flex:1;min-width:80px" data-c="short" value="${esc(c.short || '')}" placeholder="Short label">
        <select class="inp" style="width:auto" data-c="type">${['text', 'number', 'date', 'select', 'check', 'code'].map(x => `<option value="${x}" ${c.type === x ? 'selected' : ''}>${FTYPES[x]}</option>`).join('')}</select>
        <label class="check xs"><input type="checkbox" data-c="detail" ${c.detail ? 'checked' : ''}>details only</label><label class="check xs"><input type="checkbox" data-c="pdf" ${c.pdf === false ? '' : 'checked'}>in report</label><label class="check xs"><input type="checkbox" data-c="registry" ${c.registry ? 'checked' : ''}>save to register</label><label class="check xs"><input type="checkbox" data-c="result" ${c.result ? 'checked' : ''}>result</label>
        <button class="btn sm ghost" data-mv="-1">${ic('up')}</button><button class="btn sm ghost" data-mv="1">${ic('down')}</button><button class="btn sm ghost" data-rm>${ic('trash')}</button>
        ${c.type === 'select' ? `<div style="flex-basis:100%;display:grid;grid-template-columns:1fr 1fr;gap:8px"><div><label class="f xs">Dropdown options (one per line)</label><textarea class="inp" data-c="options" rows="3">${esc(lines(c.options))}</textarea><label class="check xs"><input type="checkbox" data-c="allowCustom" ${c.allowCustom ? 'checked' : ''}>allow typing custom values</label></div>${c.result ? `<div><label class="f xs">Options counted as GOOD (others = deficiency)</label><textarea class="inp" data-c="good" rows="3">${esc(lines(c.good))}</textarea></div>` : ''}</div>` : ''}</div>`).join('')}</div>
      <button class="btn sm" id="addCol">${ic('plus')} Add column</button>`;
    if (t.mode === 'checklist') inner += `<div class="grid g3" style="margin-top:12px"><div class="field"><label class="f">Answer options (one per line)</label><textarea class="inp" data-dl="options" rows="4">${esc(lines(d.options))}</textarea></div><div class="field"><label class="f">Options counted as GOOD</label><textarea class="inp" data-dl="goodOptions" rows="4">${esc(lines(d.goodOptions))}</textarea></div>
      <div class="field"><label class="f">Unit label (when repeated)</label><input class="inp" data-d="unitLabel" value="${esc(d.unitLabel || '')}"><label class="check xs" style="margin-top:8px"><input type="checkbox" id="tCorr" ${d.correctiveActions ? 'checked' : ''}> Corrective actions box</label></div></div>
      <h3 style="margin:18px 0 8px">Header fields</h3><div class="drag-list" id="fl">${(d.fields || []).map((f, i) => fieldRow(f, i, 'f')).join('')}</div><button class="btn sm" id="addFld">${ic('plus')} Add field</button>
      <h3 style="margin:18px 0 8px">Checklist items</h3><div class="drag-list">${d.items.map((it, i) => `<div class="di" data-ii="${i}"><b class="xs muted">${i + 1}</b><input class="inp" style="flex:3;min-width:220px" data-it="text" value="${esc(it.text)}"><input class="inp" style="flex:1;min-width:120px" data-it="group" value="${esc(it.group || '')}" placeholder="Group heading"><label class="check xs"><input type="checkbox" data-it="reading" ${it.reading ? 'checked' : ''}>reading</label>
        <button class="btn sm ghost" data-mvi="-1">${ic('up')}</button><button class="btn sm ghost" data-mvi="1">${ic('down')}</button><button class="btn sm ghost" data-rmi>${ic('trash')}</button></div>`).join('')}</div><button class="btn sm" id="addItem">${ic('plus')} Add item</button>`;
    if (t.mode === 'form') inner += (d.groups || []).map((g, gi) => `<h3 style="margin:18px 0 8px"><input class="inp" data-g="${gi}" value="${esc(g.title)}" style="max-width:360px"></h3><div class="drag-list">${g.fields.map((f, i) => fieldRow(f, i, 'g' + gi)).join('')}</div><button class="btn sm" data-addgf="${gi}">${ic('plus')} Add field</button>`).join('') + `<div style="margin-top:12px"><button class="btn sm" id="addGrp">${ic('plus')} Add field group</button></div>`;
    inner += `<details style="margin-top:20px"><summary class="small muted" style="cursor:pointer">Advanced: edit raw definition (JSON)</summary><textarea class="inp" id="tJson" rows="14" style="font-family:monospace;font-size:.8rem;margin-top:8px">${esc(JSON.stringify(d, null, 2))}</textarea><button class="btn sm" id="tJsonApply" style="margin-top:6px">Apply JSON</button></details>`;
    $('#page').innerHTML = `<div class="page-h"><a class="btn ghost icon" href="#/admin/templates">${ic('back')}</a><div><h1>${esc(t.name)}</h1><div class="sub">${t.scope.toUpperCase()} · ${t.mode} template${t.builtin ? ' · built-in' : ''}</div></div>
      <div class="row right">${t.builtin ? '<button class="btn" id="tRestore">Restore default</button>' : ''}<button class="btn primary" id="tSave">${ic('save')} Save template</button></div></div><div class="card"><div class="card-b">${inner}</div></div>`;
    bind();
  };
  function fieldRow(f, i, grp) {
    return `<div class="di" data-fi="${i}" data-grp="${grp}"><input class="inp" style="flex:2;min-width:160px" data-fd="label" value="${esc(f.label)}"><select class="inp" style="width:auto" data-fd="type">${['text', 'number', 'date', 'datetime', 'select', 'multiselect', 'textarea'].map(x => `<option value="${x}" ${f.type === x ? 'selected' : ''}>${FTYPES[x]}</option>`).join('')}</select>
      ${['select', 'multiselect'].includes(f.type) ? `<input class="inp" style="flex:2;min-width:160px" data-fd="options" value="${esc((f.options || []).join(', '))}" placeholder="Options, comma separated">` : ''}<button class="btn sm ghost" data-rmf>${ic('trash')}</button></div>`;
  }
  const fieldsOf = grp => grp === 'f' ? (d.fields = d.fields || []) : d.groups[+grp.slice(1)].fields;
  const keyOf = (label, list) => { let k = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'field'; let n = k, i = 2; while (list.some(x => x.key === n)) n = k + '_' + i++; return n; };
  function bind() {
    const P = $('#page');
    $$('[data-d]', P).forEach(el => el.oninput = () => { d[el.dataset.d] = el.value; });
    $$('[data-dl]', P).forEach(el => el.oninput = () => { d[el.dataset.dl] = unlines(el.value); });
    $$('[data-i]', P).forEach(row => { const c = d.columns[+row.dataset.i];
      $$('[data-c]', row).forEach(el => el.onchange = el.oninput = () => { const k = el.dataset.c;
        if (el.type === 'checkbox') { if (k === 'pdf') { if (el.checked) delete c.pdf; else c.pdf = false; } else c[k] = el.checked || undefined; if (k === 'result') draw(); }
        else if (k === 'options' || k === 'good') c[k] = unlines(el.value); else { c[k] = el.value; if (k === 'type') { if (el.value === 'select' && !c.options) c.options = []; draw(); } } });
      $('[data-rm]', row).onclick = () => { d.columns.splice(+row.dataset.i, 1); draw(); };
      $$('[data-mv]', row).forEach(b => b.onclick = () => { const i = +row.dataset.i, j = i + +b.dataset.mv; if (j < 0 || j >= d.columns.length) return; [d.columns[i], d.columns[j]] = [d.columns[j], d.columns[i]]; draw(); }); });
    $$('[data-ii]', P).forEach(row => { const it = d.items[+row.dataset.ii];
      $$('[data-it]', row).forEach(el => el.oninput = el.onchange = () => { it[el.dataset.it] = el.type === 'checkbox' ? el.checked || undefined : el.value; });
      $('[data-rmi]', row).onclick = () => { d.items.splice(+row.dataset.ii, 1); draw(); };
      $$('[data-mvi]', row).forEach(b => b.onclick = () => { const i = +row.dataset.ii, j = i + +b.dataset.mvi; if (j < 0 || j >= d.items.length) return; [d.items[i], d.items[j]] = [d.items[j], d.items[i]]; draw(); }); });
    $$('[data-fi]', P).forEach(row => { const list = fieldsOf(row.dataset.grp); const f = list[+row.dataset.fi];
      $$('[data-fd]', row).forEach(el => el.onchange = el.oninput = () => { const k = el.dataset.fd; if (k === 'options') f.options = el.value.split(',').map(x => x.trim()).filter(Boolean); else { f[k] = el.value; if (k === 'type') { if (['select', 'multiselect'].includes(f.type) && !f.options) f.options = []; draw(); } } });
      $('[data-rmf]', row).onclick = () => { list.splice(+row.dataset.fi, 1); draw(); }; });
    $$('[data-g]', P).forEach(el => el.oninput = () => { d.groups[+el.dataset.g].title = el.value; });
    $$('[data-addgf]', P).forEach(b => b.onclick = async () => { const l = await promptDlg('New field', { label: 'Field label' }); if (!l) return; const list = d.groups[+b.dataset.addgf].fields; list.push({ key: keyOf(l, list), label: l, type: 'text' }); draw(); });
    const on = (id, fn) => { const el = $('#' + id); if (el) el.onclick = fn; };
    on('addCol', async () => { const l = await promptDlg('New column', { label: 'Column label' }); if (!l) return; d.columns.splice(d.columns.length - 1, 0, { key: keyOf(l, d.columns), label: l, type: 'check' }); draw(); });
    on('addItem', async () => { const l = await promptDlg('New checklist item', { label: 'Checkpoint text', textarea: true }); if (!l) return; let n = d.items.length + 1; while (d.items.some(x => x.id === 'i' + n)) n++; d.items.push({ id: 'i' + n, text: l, group: (d.items[d.items.length - 1] || {}).group }); draw(); });
    on('addFld', async () => { const l = await promptDlg('New header field', { label: 'Field label' }); if (!l) return; (d.fields = d.fields || []).push({ key: keyOf(l, d.fields), label: l, type: 'text' }); draw(); });
    on('addGrp', async () => { const l = await promptDlg('New group', { label: 'Group title' }); if (!l) return; d.groups.push({ title: l, fields: [] }); draw(); });
    const corr = $('#tCorr'); if (corr) corr.onchange = () => { d.correctiveActions = corr.checked || undefined; };
    on('tJsonApply', () => { try { Object.keys(d).forEach(k => delete d[k]); Object.assign(d, JSON.parse($('#tJson').value)); draw(); toast('JSON applied – remember to save'); } catch (e) { toast('Invalid JSON: ' + e.message, 'err'); } });
    on('tRestore', async () => { if (await confirmDlg('Restore the built-in default for this template? Your changes to it will be lost.', { danger: true, ok: 'Restore' })) { await api('POST', `/api/templates/${t.id}/restore`); toast('Default restored'); await DF.loadRef(); DF.render(); } });
    on('tSave', async () => { try { await api('PUT', '/api/templates/' + t.id, { name: $('#tName').value, sort: +$('#tSort').value, active: $('#tAct').checked, definition: d }); t.name = $('#tName').value; await DF.loadRef(); toast('Template saved'); } catch (e) { toast(e.message, 'err'); } });
  }
  draw();
}, { nav: 'templates', perm: ['templates.manage'] });

// ------------------------------------------------------------------ settings
DF.route('/admin/settings', async () => {
  const c = S.company; const L = window.DF_LOCAL; const info = L ? { addresses: [] } : await api('GET', '/api/server-info'); const backups = L ? [] : await api('GET', '/api/admin/backups');
  const inp = (k, l) => `<div class="field"><label class="f">${l}</label><input class="inp" name="${k}" value="${esc(c[k] || '')}"></div>`;
  $('#page').innerHTML = `<div class="page-h"><div><h1>Company & System Settings</h1><div class="sub">Branding, report format and data backups</div></div></div>
  <div class="grid g2"><form class="card" id="cf"><div class="card-h"><h2>Company information</h2></div><div class="card-b stack"><div class="msg"></div>
    ${inp('name', 'Company name (English)')}<div class="field"><label class="f">Company name (Arabic)</label><input class="inp" name="name_ar" dir="rtl" value="${esc(c.name_ar || '')}"></div>${inp('app_name', 'Software name')}
    <div class="grid g2">${inp('phone', 'Phone')}${inp('email', 'Email')}</div>${inp('address', 'Address')}<div class="grid g2">${inp('cr', 'CR number')}${inp('vat', 'VAT number')}</div>
    <button class="btn primary" type="submit">Save company information</button></div></form>
  <div class="stack"><div class="card"><div class="card-h"><h2>Logo</h2></div><div class="card-b row"><img src="${esc(c.logo_url)}" style="height:70px;border:1px solid var(--line);border-radius:8px;padding:6px;background:#fff">
      <div class="stack"><label class="btn">${ic('upload')} Upload new logo<input type="file" accept="image/png,image/jpeg,image/webp" hidden id="logoIn"></label>${c.logo_file ? '<button class="btn ghost" id="logoRst">Use original Diamond Falcon logo</button>' : ''}<span class="xs muted">PNG with transparent background works best.</span></div></div></div>
    <form class="card" id="rf"><div class="card-h"><h2>Report format</h2></div><div class="card-b stack"><div class="grid g2">${['ppm', 'emergency', 'installation', 'repair'].map(t => `<div class="field"><label class="f">${DF.TYPE_LABEL[t]} number prefix</label><input class="inp" name="p_${t}" value="${esc((c.report_prefix || {})[t] || '')}"></div>`).join('')}</div>
      ${inp('staff_signature_label', 'Staff signature label')}${inp('customer_signature_label', 'Customer signature label')}<button class="btn primary" type="submit">Save report format</button></div></form></div></div>
  ${L && window.DF_CLOUD ? `<div class="card" style="margin-top:14px"><div class="card-h"><h2>Add reports from a phone backup</h2></div><div class="card-b stack small"><p style="margin:0">Reports made earlier in “this phone only” mode can be added to the shared cloud. On the old phone: Settings → Download backup. Then choose that file here. Nothing is deleted.</p><label class="btn lg">${ic('upload')} <span>Choose backup file</span><input type="file" id="cimp" accept=".json,application/json" hidden></label></div></div>` : ''}
  ${L && !window.DF_CLOUD ? `<div class="card" style="margin-top:14px"><div class="card-h"><h2>Backup & move to another phone</h2></div><div class="card-b stack small">
      <p style="margin:0">All reports, photos and equipment are stored on this phone. Make a backup file regularly and keep it in Google Drive or send it to your email – if the phone is lost or replaced, restore it on the new phone.</p>
      <div class="row"><button class="btn primary" id="lbk">${ic('download')} Create backup file</button><label class="btn">${ic('upload')} Restore from backup file<input type="file" accept=".json,application/json" hidden id="lrs"></label></div></div></div>` : ''}
  <div class="grid g2 ${L ? 'hidden' : ''}" style="margin-top:14px"><div class="card"><div class="card-h"><h2>Connect phones & tablets</h2></div><div class="card-b stack small">
      <p style="margin:0">On the same Wi-Fi, open one of these addresses on the phone (accept the security warning once – camera scanning needs https):</p>
      ${info.addresses.map(ip => `<div class="row"><code style="font-size:.95rem">https://${ip}:${info.httpsPort || info.port}</code><img src="${DF.Render.qrPng(`https://${ip}:${info.httpsPort || info.port}`)}" style="width:90px"></div>`).join('') || '<div class="muted">No network address found.</div>'}
      <p class="muted" style="margin:0">Then use the browser menu → <b>Add to Home screen / Install app</b>. For use outside the office network, host the server online (see README).</p></div></div>
    <div class="card"><div class="card-h"><h2>Backups</h2><button class="btn sm primary right" id="bk">${ic('download')} Download backup now</button></div><div class="card-b small"><p style="margin-top:0">An automatic backup is made every day (last 30 kept). Data folder: <code>${esc(info.dataDir || '')}</code></p>
      ${backups.slice(0, 6).map(b => `<div class="row" style="border-bottom:1px solid var(--line-2);padding:5px 0"><span class="grow">${esc(b.name)}</span><span class="muted">${(b.size / 1024 / 1024).toFixed(2)} MB</span></div>`).join('')}
      <p class="muted">Photos are stored in the <code>uploads</code> folder inside the data folder – include it in your regular backups.</p></div></div></div>`;
  DF.bindForm($('#cf'), async (d, msg) => { S.company = await api('PUT', '/api/settings', d); DF.msgBox(msg, 'Saved', 'ok'); });
  $('#rf').onsubmit = async e => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); const report_prefix = {}; Object.keys(d).filter(k => k.startsWith('p_')).forEach(k => { report_prefix[k.slice(2)] = d[k]; delete d[k]; });
    try { S.company = await api('PUT', '/api/settings', { ...d, report_prefix }); toast('Report format saved'); } catch (err) { toast(err.message, 'err'); } };
  $('#logoIn').onchange = async e => { const fd = new FormData(); fd.append('logo', e.target.files[0]); try { S.company = await api('POST', '/api/settings/logo', fd); toast('Logo updated'); location.reload(); } catch (err) { toast(err.message, 'err'); } };
  if ($('#logoRst')) $('#logoRst').onclick = async () => { S.company = await api('DELETE', '/api/settings/logo'); location.reload(); };
  if (L && window.DF_CLOUD) {
    $('#cimp').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { toast('Uploading reports…', 'ok', 8000); await DF.Local.importAll(f); toast('Reports added to the cloud'); setTimeout(() => location.reload(), 1500); } catch (err) { toast(err.message, 'err'); } };
    return;
  }
  if (L) {
    $('#lbk').onclick = async () => { try { toast('Preparing backup…'); await DF.saveFile(await DF.Local.exportAll(), `DiamondFalcon-backup-${DF.today()}.json`); } catch (e) { toast(e.message, 'err'); } };
    $('#lrs').onchange = async e => { const f = e.target.files[0]; if (!f) return; if (!(await confirmDlg('Restore this backup? <b>All data currently on this phone will be replaced</b> by the backup.', { danger: true, ok: 'Restore' }))) return;
      try { await DF.Local.importAll(f); toast('Backup restored'); setTimeout(() => location.reload(), 800); } catch (err) { toast(err.message, 'err'); } };
    return;
  }
  $('#bk').onclick = async () => { try { const res = await api('POST', '/api/admin/backup', undefined, { raw: true }); const blob = await res.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `dfsafety-backup-${DF.today()}.db`; a.click(); toast('Backup downloaded'); } catch (e) { toast(e.message, 'err'); } };
}, { nav: 'settings', perm: ['settings.manage'] });

// ------------------------------------------------------------------ activity
DF.route('/admin/activity', async ({ params }) => {
  const f = { q: params.get('q') || '', user_id: params.get('user_id') || '', from: params.get('from') || '', to: params.get('to') || '' };
  const rows = await api('GET', '/api/activity?' + new URLSearchParams(f));
  $('#page').innerHTML = `<div class="page-h"><div><h1>Activity Log</h1><div class="sub">Every login, report change, approval, share and admin action</div></div></div>
    <div class="card"><form class="card-h" id="af" style="gap:8px"><div class="search grow" style="min-width:180px">${ic('search')}<input class="inp" name="q" value="${esc(f.q)}" placeholder="Search action or details"></div>
      <select class="inp" name="user_id" style="width:auto"><option value="">All employees</option>${S.directory.map(u => `<option value="${u.id}" ${+f.user_id === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
      <input class="inp" type="date" name="from" value="${esc(f.from)}" style="width:auto"><input class="inp" type="date" name="to" value="${esc(f.to)}" style="width:auto"><button class="btn navy">Apply</button></form>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>When</th><th>Employee</th><th>Action</th><th>Details</th><th class="hide-m">IP</th></tr></thead><tbody>${rows.map(a => `<tr><td class="small" style="white-space:nowrap">${fmtDate(a.created_at, true)}</td><td>${esc(a.user_name || '—')}</td><td><span class="badge">${esc(a.action.replace(/_/g, ' '))}</span></td><td class="small">${a.entity === 'report' && a.entity_id ? `<a href="#/report/${a.entity_id}/view">${esc(a.details || '')}</a>` : esc(a.details || '')}</td><td class="hide-m xs muted">${esc(a.ip || '')}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No activity found</td></tr>'}</tbody></table></div></div>`;
  $('#af').onsubmit = e => { e.preventDefault(); DF.go('/admin/activity?' + new URLSearchParams([...new FormData(e.target)].filter(([, v]) => v))); };
}, { nav: 'activity', perm: ['activity.view'] });
})();
