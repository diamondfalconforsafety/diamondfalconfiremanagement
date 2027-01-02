/* Diamond Falcon FSMS — core: API, offline queue, routing, auth pages, dashboard, lists */
(function () {
'use strict';
const DF = window.DF = { state: { me: null, company: null, templates: [], directory: [], sites: [], clients: [] } };
const S = DF.state;

// ------------------------------------------------------------------ icons
const P = {
  flow: 'M20.38 8.57l-1.23 1.85a8 8 0 0 1-.22 7.58H5.07A8 8 0 0 1 15.58 6.85l1.85-1.23A10 10 0 0 0 3.35 19a2 2 0 0 0 1.72 1h13.85a2 2 0 0 0 1.74-1 10 10 0 0 0-.27-10.44zm-9.79 6.84a2 2 0 0 0 2.83 0l5.66-8.49-8.49 5.66a2 2 0 0 0 0 2.83z',
  dash: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z',
  ppm: 'M9 2h6v2h3a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3V2zm0 4H7v14h10V6h-2v1H9V6zm1.5 9.6 4.9-4.9 1.4 1.4-6.3 6.3-3.3-3.3 1.4-1.4 1.9 1.9z',
  emergency: 'M12 2 1 21h22L12 2zm0 4.5L19.5 19h-15L12 6.5zM11 10v4h2v-4h-2zm0 6v2h2v-2h-2z',
  installation: 'M22.7 19 13.6 9.9c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z',
  repair: 'M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7 7 0 0 0-1.7-1L15 3h-4l-.4 2.9a7 7 0 0 0-1.7 1l-2.5-1-2 3.5L6.5 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7 7 0 0 0 1.7 1L11 21h4l.4-2.9a7 7 0 0 0 1.7-1l2.5 1 2-3.5-2.2-1.6zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',
  equip: 'M15 5V3h-2v2h-2V3H9v2a3 3 0 0 0-3 3v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8a3 3 0 0 0-3-3zm1 15H8V8a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v12zM10 10h4v2h-4z',
  site: 'M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z',
  inbox: 'M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 12h-4a3 3 0 0 1-6 0H5V5h14v10z',
  users: 'M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm0 2c-2.3 0-7 1.2-7 3.5V19h14v-2.5C15 14.2 10.3 13 8 13zm8 0c-.3 0-.6 0-1 .1 1.2.8 2 2 2 3.4V19h6v-2.5c0-2.3-4.7-3.5-7-3.5z',
  shield: 'M12 1 3 5v6c0 5.5 3.8 10.7 9 12 5.2-1.3 9-6.5 9-12V5l-9-4zm-1 15-4-4 1.4-1.4L11 13.2l5.6-5.6L18 9l-7 7z',
  tpl: 'M3 3h18v4H3V3zm0 6h8v12H3V9zm10 0h8v5h-8V9zm0 7h8v5h-8v-5z',
  gear: 'M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7 7 0 0 0-1.7-1L15 3h-4l-.4 2.9a7 7 0 0 0-1.7 1l-2.5-1-2 3.5L6.5 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7 7 0 0 0 1.7 1L11 21h4l.4-2.9a7 7 0 0 0 1.7-1l2.5 1 2-3.5-2.2-1.6zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',
  log: 'M13 3a9 9 0 0 0-9 9H1l3.9 3.9L9 12H6a7 7 0 1 1 2.1 5L6.7 18.4A9 9 0 1 0 13 3zm-1 5v5l4.3 2.5.7-1.2-3.5-2.1V8H12z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-2.7 0-8 1.3-8 4v2h16v-2c0-2.7-5.3-4-8-4z',
  logout: 'M10 17l1.4-1.4L8.8 13H20v-2H8.8l2.6-2.6L10 7l-5 5 5 5zM4 5h8V3H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8v-2H4V5z',
  plus: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z', search: 'M15.5 14h-.8l-.3-.3A6.5 6.5 0 1 0 14 15.5l.3.3v.8l5 5 1.5-1.5-5-5zm-6 0a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9z',
  qr: 'M3 11h8V3H3v8zm2-6h4v4H5V5zm8-2v8h8V3h-8zm6 6h-4V5h4v4zM3 21h8v-8H3v8zm2-6h4v4H5v-4zm13-2h-2v3h-3v2h3v3h2v-3h3v-2h-3v-3zm-5 0h2v2h-2v-2zm6 6h2v2h-2v-2z',
  cam: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM9 2 7.2 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3.2L15 2H9zm3 15a5 5 0 1 1 0-10 5 5 0 0 1 0 10z',
  save: 'M17 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7l-4-4zm-5 16a3 3 0 1 1 0-6 3 3 0 0 1 0 6zm3-10H5V5h10v4z',
  eye: 'M12 4.5C7 4.5 2.7 7.6 1 12c1.7 4.4 6 7.5 11 7.5s9.3-3.1 11-7.5c-1.7-4.4-6-7.5-11-7.5zM12 17a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm0-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  pdf: 'M20 2H8a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-8.5 7.5c0 .8-.7 1.5-1.5 1.5H9v2H7.5V7H10c.8 0 1.5.7 1.5 1.5v1zm5 2c0 .8-.7 1.5-1.5 1.5h-2.5V7H15c.8 0 1.5.7 1.5 1.5v3zm4-3H19v1h1.5V11H19v2h-1.5V7h3v1.5zM9 9.5h1v-1H9v1zM4 6H2v14a2 2 0 0 0 2 2h14v-2H4V6zm10 5.5h1v-3h-1v3z',
  print: 'M19 8H5a3 3 0 0 0-3 3v6h4v4h12v-4h4v-6a3 3 0 0 0-3-3zm-3 11H8v-5h8v5zm3-7a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm-1-9H6v4h12V3z',
  share: 'M18 16.1c-.8 0-1.4.3-2 .8l-7.1-4.2c.1-.2.1-.5.1-.7s0-.5-.1-.7L16 7.2c.5.5 1.2.8 2 .8a3 3 0 1 0-3-3c0 .2 0 .5.1.7L8 9.8A3 3 0 1 0 8 14.2l7.1 4.2c-.1.2-.1.4-.1.6a2.9 2.9 0 1 0 3-2.9z',
  send: 'M2 21 23 12 2 3v7l15 2-15 2v7z', check: 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z',
  x: 'M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4z',
  trash: 'M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
  edit: 'M3 17.2V21h3.8L17.8 9.9l-3.7-3.7L3 17.2zM20.7 7a1 1 0 0 0 0-1.4l-2.3-2.3a1 1 0 0 0-1.4 0l-1.8 1.8 3.7 3.7L20.7 7z',
  copy: 'M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11v14z',
  hist: 'M13 3a9 9 0 0 0-9 9H1l4 4 4-4H6a7 7 0 1 1 7 7 7 7 0 0 1-4.9-2l-1.4 1.4A9 9 0 1 0 13 3zm-1 5v5l4.3 2.5.7-1.2-3.5-2.1V8H12z',
  menu: 'M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z', more: 'M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  up: 'M7.4 15.4 12 10.8l4.6 4.6L18 14l-6-6-6 6z', down: 'M7.4 8.6 12 13.2l4.6-4.6L18 10l-6 6-6-6z', back: 'M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20v-2z', clock: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm.5-13H11v6l5.2 3.2.8-1.3-4.5-2.7z', fwd: 'M4 11h12.2l-5.6-5.6L12 4l8 8-8 8-1.4-1.4 5.6-5.6H4v-2z', chev: 'M8.6 16.6 13.2 12 8.6 7.4 10 6l6 6-6 6z',
  sign: 'M3 17.2V21h3.8l11-11-3.8-3.8L3 17.2zM21 21H11v-2h10v2z', bell: 'M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6V11c0-3.1-1.6-5.6-4.5-6.3V4a1.5 1.5 0 0 0-3 0v.7C7.6 5.4 6 7.9 6 11v5l-2 2v1h16v-1l-2-2z',
  fire: 'M13.5.7s.7 2.6.7 4.7c0 2-1.3 3.7-3.4 3.7-2 0-3.5-1.7-3.5-3.7l.1-.4C5.3 7.4 4 10.6 4 14a8 8 0 0 0 16 0c0-5.4-2.6-10.2-6.5-13.3zM11.7 19c-1.8 0-3.2-1.4-3.2-3.1 0-1.6 1-2.8 2.8-3.1 1.8-.4 3.6-1.2 4.6-2.6.4 1.3.6 2.6.6 4 0 2.6-2.1 4.8-4.8 4.8z',
  bolt: 'M7 2v11h3v9l7-12h-4l4-8z', download: 'M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z', upload: 'M5 20h14v-2H5v2zm0-10h4v6h6v-6h4l-7-7-7 7z',
  doc: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z',
  warn: 'M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z', refresh: 'M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z', wifi: 'M1 9l2 2c5-5 13-5 18 0l2-2C16.9 2.9 7.1 2.9 1 9zm8 8 3 3 3-3a4.2 4.2 0 0 0-6 0zm-4-4 2 2a7 7 0 0 1 10 0l2-2C15.1 9.1 8.9 9.1 5 13z',
};
const ic = (n, cls = 'ic') => `<svg class="${cls}${n === 'back' ? ' flipx' : ''}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${P[n] || P.doc}"/></svg>`;
DF.ic = ic;
// only PPM reports need the administrator's approval; Emergency, Installation and Repair are final when submitted
DF.needsApproval = r => !!r && r.type === 'ppm';
// Emergency / Installation / Repair made in the simple Service / Work Completion format (no long form)
DF.SIMPLE_TYPES = ['emergency', 'installation', 'repair'];
DF.isSimple = r => !!r && DF.SIMPLE_TYPES.includes(r.type) && !(r.sections || []).some(s => s.mode === 'form');
DF.stCls = r => r && r.status === 'submitted' && !DF.needsApproval(r) ? (r.correcting ? 'draft' : 'approved') : (r || {}).status;
DF.stLbl = r => r && r.status === 'submitted' && !DF.needsApproval(r) ? (r.correcting ? 'correcting' : 'generated') : (r || {}).status;

// ------------------------------------------------------------------ utils
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
function fmtDate(s, withTime) {
  if (!s) return '';
  const d = new Date(String(s).length <= 10 ? s + 'T00:00:00' : String(s).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? '' : 'Z'));
  if (isNaN(d)) return esc(s);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + (withTime ? ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
}
const TYPE_LABEL = { ppm: 'PPM Report', emergency: 'Emergency Service', installation: 'Installation', repair: 'Repair', service: 'Service Report', flowtest: 'Fire Pump Flow Test', technical: 'Technical Report' };
const TYPE_ICON = { technical: 'warn', flowtest: 'flow', ppm: 'ppm', emergency: 'emergency', installation: 'installation', repair: 'repair' };
const ROLE_LABEL = { super_admin: 'Super Admin', admin: 'Admin', engineer: 'Engineer', inspector: 'Inspector', technician: 'Technician', employee: 'Employee' };
const can = p => !!(S.me && S.me.perms.includes(p));
Object.assign(DF, { esc, $, $$, uid, debounce, today, fmtDate, TYPE_LABEL, ROLE_LABEL, can });

function toast(msg, kind = 'ok', ms = 3500) {
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = msg;
  $('#toasts').appendChild(t); setTimeout(() => t.remove(), ms);
}
function modal({ title, body, foot, wide, xl, onClose, cls }) {
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''} ${xl ? 'xl' : ''} ${cls || ''}" role="dialog" aria-modal="true">
    <div class="modal-h"><h2 class="grow">${title || ''}</h2><button class="btn ghost icon" data-close aria-label="Close">${ic('x')}</button></div>
    <div class="modal-b"></div>${foot !== false ? '<div class="modal-f"></div>' : ''}</div>`;
  const m = { el: bg, body: $('.modal-b', bg), foot: $('.modal-f', bg), close() { bg.remove(); document.removeEventListener('keydown', onKey); onClose && onClose(); } };
  if (typeof body === 'string') m.body.innerHTML = body; else if (body) m.body.appendChild(body);
  if (m.foot && foot) { if (typeof foot === 'string') m.foot.innerHTML = foot; else m.foot.appendChild(foot); }
  bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-close]')) m.close(); });
  const onKey = e => { if (e.key === 'Escape') m.close(); };
  document.addEventListener('keydown', onKey);
  document.body.appendChild(bg); return m;
}
function confirmDlg(msg, { ok = 'Confirm', danger, title = 'Please confirm' } = {}) {
  return new Promise(res => {
    const m = modal({ title, body: `<p style="margin:0;line-height:1.5">${msg}</p>`, foot: `<button class="btn" data-close>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(ok)}</button>`, onClose: () => res(false) });
    $('[data-ok]', m.el).onclick = () => { m.el.remove(); res(true); };
  });
}
function promptDlg(title, { label = '', value = '', textarea, ok = 'OK', placeholder = '' } = {}) {
  return new Promise(res => {
    const m = modal({ title, body: `<label class="f">${esc(label)}</label>${textarea ? `<textarea class="inp" placeholder="${esc(placeholder)}">${esc(value)}</textarea>` : `<input class="inp" value="${esc(value)}" placeholder="${esc(placeholder)}">`}`,
      foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" data-ok>${esc(ok)}</button>`, onClose: () => res(null) });
    const inp = $('.inp', m.el); inp.focus();
    const done = () => { const v = inp.value; m.el.remove(); res(v); };
    $('[data-ok]', m.el).onclick = done; if (!textarea) inp.onkeydown = e => { if (e.key === 'Enter') done(); };
  });
}
Object.assign(DF, { toast, modal, confirmDlg, promptDlg });

const loaded = {};
DF.loadScript = src => loaded[src] || (loaded[src] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => { delete loaded[src]; rej(new Error('Could not load ' + src)); }; document.head.appendChild(s); }));
DF.loadPdfLibs = async () => { await DF.loadScript('vendor/jspdf.umd.min.js'); await DF.loadScript('vendor/jspdf.plugin.autotable.min.js'); await DF.loadScript('vendor/qrcode.js'); };

// ------------------------------------------------------------------ API + offline
const CACHEABLE = /^\/api\/(auth\/me|templates|sites|clients|users\/directory|equipment(\?|$)|reports\/\d+$)/;
class ApiError extends Error { constructor(msg, status, data) { super(msg); this.status = status; this.data = data; } }
async function api(method, url, body, opts = {}) {
  if (window.DF_LOCAL) {
    try { const r = await DF.Local.handle(method, url, body); return r && typeof r === 'object' ? JSON.parse(JSON.stringify(r)) : r; }
    catch (e) { if (e instanceof ApiError) throw e; console.error(e); throw new ApiError(e.message || 'Something went wrong', 500); }
  }
  const init = { method, headers: { 'X-Requested-With': 'dfs' }, credentials: window.DF_API ? 'omit' : 'same-origin' };
  if (window.DF_API) { const tok = localStorage.getItem('dfs_token'); if (tok) init.headers.Authorization = 'Bearer ' + tok; if (url.startsWith('/api')) url = window.DF_API + url; }
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
  let res;
  try { res = await fetch(url, init); }
  catch (e) {
    if (method === 'GET' && CACHEABLE.test(url)) { const c = localStorage.getItem('dfs_c:' + url); if (c) { setNet(false); return JSON.parse(c); } }
    setNet(false); throw new ApiError('No connection to server', 0);
  }
  setNet(true);
  if (opts.raw) { if (!res.ok) throw new ApiError((await res.json().catch(() => ({}))).error || 'Request failed', res.status); return res; }
  const data = await res.json().catch(() => ({}));
  if (window.DF_API && res.ok && data && data.token) try { localStorage.setItem('dfs_token', data.token); } catch {}
  if (res.status === 401 && !opts.noRedirect) { S.me = null; if (!location.hash.match(/#\/(login|register|forgot|reset|setup)/)) go('/login'); throw new ApiError(data.error || 'Please log in', 401); }
  if (!res.ok) throw new ApiError(data.error || 'Request failed', res.status, data);
  if (method === 'GET' && CACHEABLE.test(url)) { try { localStorage.setItem('dfs_c:' + url, JSON.stringify(data)); } catch {} }
  return data;
}
DF.api = api; DF.ApiError = ApiError;
// columns shown for a section: those still in the current template (removed columns disappear from old checklists & reports too)
// 3.23: units that follow the row (pump power: HP for electric / jockey, GPM for diesel) and fixed suffixes (Run time: M)
DF.colUnit = (c, r) => c.unitBy ? (((c.unitBy.map || {})[(r || {})[c.unitBy.key]]) || '') : (c.suffix || '');
DF.withUnitOf = (c, r, v) => { const u = DF.colUnit(c, r); return u && v != null && /^\s*\d+([.,]\d+)?\s*$/.test(String(v)) ? `${String(v).trim()} ${u}` : v; };
DF.liveCols = sec => { const cols = (sec.def && sec.def.columns) || []; const t = ((DF.state && DF.state.templates) || []).find(x => x.key === sec.template);
  if (!t || !t.definition || !Array.isArray(t.definition.columns)) return cols; const keep = new Set(t.definition.columns.map(c => c.key)); const live = cols.filter(c => keep.has(c.key)); return live.length ? live : cols; };
DF.attUrl = a => a.url || (window.DF_API ? `${window.DF_API}/api/attachments/${a.id}?t=${encodeURIComponent(localStorage.getItem('dfs_token') || '')}` : '/api/attachments/' + a.id);
DF.native = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
// 3.25: update message in the Android app – the website keeps download/version.json; a newer version shows "Update now"
DF.Update = (() => {
  const SITE = 'https://diamondfalconforsafety.github.io/diamondfalconfiremanagement/';
  const url = () => { try { return localStorage.getItem('dfs_upd_url') || SITE; } catch (e) { return SITE; } };
  const on = () => DF.native() || (() => { try { return localStorage.getItem('dfs_upd_test') === '1'; } catch (e) { return false; } })();
  const num = v => String(v || '0').split('.').map(x => parseInt(x, 10) || 0);
  const newer = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
  const AR = () => window.DF_LANG === 'ar';
  let busy = false, last = 0;
  async function check(manual) {
    if (busy || (!manual && !on()) || !navigator.onLine) { if (manual && !navigator.onLine) toast(AR() ? 'لا يوجد اتصال بالإنترنت' : 'No internet connection', 'warn'); return; }
    if (!manual && Date.now() - last < 6 * 3600 * 1000) return; busy = true; last = Date.now();
    try { const v = await (await fetch(url() + 'download/version.json?t=' + Date.now(), { cache: 'no-store' })).json(); const mine = window.DF_VERSION || '0';
      if (!newer(v.version, mine)) { if (manual) toast(AR() ? `لديك أحدث إصدار (${mine})` : `You have the latest version (${mine})`); return; }
      let later = ''; try { later = localStorage.getItem('dfs_upd_later') || ''; } catch (e) {}
      if (!manual && later === v.version + '|' + new Date().toISOString().slice(0, 10)) return; // "Later" = ask again tomorrow
      show(v, mine);
    } catch (e) { if (manual) toast(AR() ? 'تعذر التحقق من التحديث' : 'Could not check for updates', 'warn'); } finally { busy = false; } }
  function show(v, mine) {
    const notes = ((AR() && v.notes_ar) || v.notes || []).map(n => `<li>${esc(n)}</li>`).join('');
    const m = modal({ title: AR() ? 'يتوفر إصدار جديد' : 'New version available', cls: 'upd-modal',
      body: `<div class="upd-top">${ic('download')}<div><b>Diamond Falcon Fire Management ${esc(v.version)}</b><div class="small muted">${AR() ? `لديك الإصدار ${esc(mine)}` : `You have version ${esc(mine)}`} · <span dir="ltr">${esc(v.size || '')}</span></div></div></div>
        ${notes ? `<div class="small" style="margin:10px 0 4px"><b>${AR() ? 'الجديد' : "What's new"}</b></div><ul class="upd-notes">${notes}</ul>` : ''}
        <div class="alert info small" style="margin-top:10px"><div>${AR() ? 'يتم تحديث نفس التطبيق – تبقى بياناتك وتسجيل دخولك.' : 'The same app is updated – your data and sign-in are kept.'}</div></div>`,
      foot: `<button class="btn" data-later>${AR() ? 'لاحقاً' : 'Later'}</button><button class="btn primary" data-upd>${ic('download')} ${AR() ? 'حدّث الآن' : 'Update now'}</button>` });
    $('[data-later]', m.el).onclick = () => { try { localStorage.setItem('dfs_upd_later', v.version + '|' + new Date().toISOString().slice(0, 10)); } catch (e) {} m.close(); };
    $('[data-upd]', m.el).onclick = () => { const apk = url() + (v.apk || 'download/DF-Fire-Safety.apk');
      m.body.innerHTML = `<div class="upd-top">${ic('download')}<div><b>${AR() ? 'جارٍ التنزيل…' : 'Downloading the update…'}</b><div class="small muted">DF-Fire-Safety.apk · ${esc(v.size || '')}</div></div></div>
        <ol class="upd-steps"><li>${AR() ? 'عند انتهاء التنزيل اضغط على الملف (أو «فتح»).' : 'When the download finishes, tap the file (or "Open").'}</li><li>${AR() ? 'اضغط «تحديث» / «تثبيت».' : 'Tap "Update" / "Install".'}</li><li>${AR() ? 'افتح التطبيق – تم.' : 'Open the app – done.'}</li></ol>
        <div class="small muted">${AR() ? 'في المرة الأولى قد يطلب أندرويد السماح بالتثبيت من هذا المصدر – اضغط «الإعدادات» ثم فعّل «السماح».' : 'The first time, Android may ask to allow installs from this source – tap "Settings" and turn on "Allow".'}</div>`;
      m.foot.innerHTML = `<button class="btn primary" data-close>${AR() ? 'حسناً' : 'OK'}</button>`;
      if (DF.native()) window.location.href = apk; else if (!(function () { try { return localStorage.getItem('dfs_upd_test') === '1'; } catch (e) { return false; } })()) window.open(apk, '_blank'); };
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(() => check(false), 1500); });
  return { check, newer };
})();
// save or share a generated file (PDF, backup). In the Android app: saved to Documents and the share menu opens.
DF.saveFile = async function (blob, name) {
  if (window.DF_ART) return DF.Art.save(blob, name);
  if (DF.native()) {
    const P = window.Capacitor.Plugins; const data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
    let uri;
    try { uri = (await P.Filesystem.writeFile({ path: 'DiamondFalcon/' + name, data, directory: 'DOCUMENTS', recursive: true })).uri; toast('Saved to Documents/DiamondFalcon/' + name); }
    catch { uri = (await P.Filesystem.writeFile({ path: name, data, directory: 'CACHE' })).uri; }
    try { await P.Share.share({ title: name, files: [uri], dialogTitle: 'Share ' + name }); } catch {}
    return;
  }
  const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && navigator.canShare && navigator.canShare({ files: [file] })) { // iPhone: share sheet needs a fresh tap
    const m = modal({ title: esc(name), body: '<p style="margin:0">' + esc(window.DF_TR ? DF_TR('The file is ready.') : 'The file is ready.') + '</p>', foot: '<button class="btn primary lg block" id="iosShare">' + ic('share') + ' <span>Share / Save</span></button>' });
    $('#iosShare', m.el).onclick = async () => { try { await navigator.share({ files: [file], title: name }); } catch {} m.close(); };
    return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
};
let online = true;
function setNet(v) { if (v !== online) { online = v; renderNet(); if (v) Outbox.flush(); } }
function renderNet() {
  const el = $('#net'); if (!el) return;
  Outbox.count().then(n => {
    if (!online) { el.className = 'net off'; el.textContent = `Offline${n ? ` · ${n} waiting` : ''}`; }
    else if (n) { el.className = 'net sync'; el.textContent = `Syncing ${n}…`; }
    else { el.className = 'net hidden'; el.textContent = ''; }
  });
}
window.addEventListener('online', () => { online = true; renderNet(); Outbox.flush(); });
window.addEventListener('offline', () => setNet(false));

// IndexedDB outbox: report saves & photos made while offline are synced automatically when back online
const Outbox = DF.Outbox = {
  db: null,
  open() { return this.db || (this.db = new Promise((res, rej) => { const r = indexedDB.open('dfs_outbox', 1); r.onupgradeneeded = () => r.result.createObjectStore('q', { keyPath: 'id', autoIncrement: true }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); })); },
  async tx(mode, fn) { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('q', mode); const st = t.objectStore('q'); const out = fn(st); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); }); },
  add(item) { return this.tx('readwrite', st => st.add({ ...item, at: Date.now() })).then(id => { renderNet(); return id; }); },
  all() { return this.tx('readonly', st => st.getAll()); },
  del(id) { return this.tx('readwrite', st => st.delete(id)); },
  put(item) { return this.tx('readwrite', st => st.put(item)); },
  async count() { try { return (await this.all()).length; } catch { return 0; } },
  busy: false,
  async flush() {
    if (this.busy || !S.me) return; this.busy = true;
    let synced = 0;
    try {
      const items = (await this.all()).sort((a, b) => a.id - b.id);
      const idMap = {};
      for (const it of items) {
        try {
          if (it.kind === 'save') {
            const target = idMap[it.localId] || it.reportId;
            let rep;
            if (target) rep = await api('PUT', `/api/reports/${target}`, { ...it.payload, force: true });
            else rep = await api('POST', '/api/reports', it.payload);
            if (it.localId) idMap[it.localId] = rep.id;
            localStorage.removeItem('dfs_draft:' + (it.localId || it.reportId));
            if (DF.Editor && DF.Editor.onSynced) DF.Editor.onSynced(it.localId, rep);
          } else if (it.kind === 'photo') {
            const rid = idMap[it.localId] || it.reportId; if (!rid) continue;
            const fd = new FormData(); fd.append('files', it.blob, it.name || 'photo.jpg');
            ['equipment_code', 'section_key', 'row_key', 'description'].forEach(k => it[k] && fd.append(k, it[k]));
            const out = await api('POST', `/api/reports/${rid}/attachments`, fd);
            if (DF.Editor && DF.Editor.onPhotoSynced) try { DF.Editor.onPhotoSynced(it, rid, out); } catch (e) { console.warn(e); } // 3.19
          }
          await this.del(it.id); synced++;
        } catch (e) { if (e.status === 0) break; if (e.status >= 400 && e.status < 500) { await this.del(it.id); toast('A queued change could not be synced: ' + e.message, 'err', 6000); } }
      }
    } finally { this.busy = false; renderNet(); }
    if (synced) toast(`${synced} offline change(s) synced to the server`);
  },
};
setInterval(() => { if (navigator.onLine) Outbox.flush(); }, 30000);

// ------------------------------------------------------------------ reference data
DF.loadRef = async function (force) {
  const [tpl, dir, sites, clients] = await Promise.all([
    api('GET', '/api/templates'), api('GET', '/api/users/directory'), api('GET', '/api/sites'), api('GET', '/api/clients'),
  ]);
  S.templates = tpl; S.directory = dir; S.sites = sites; S.clients = clients;
};
DF.tpl = key => S.templates.find(t => t.key === key);

// ------------------------------------------------------------------ router
const routes = [];
const route = (pattern, handler, opts = {}) => routes.push({ re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), handler, opts });
DF.route = route;
function go(path) { if (location.hash !== '#' + path) location.hash = '#' + path; else render(); }
DF.go = go;
let leaveGuard = null;
DF.setLeaveGuard = fn => { leaveGuard = fn; };
let lastHash = location.hash;
window.addEventListener('hashchange', async () => {
  if (leaveGuard && !(await leaveGuard())) { history.replaceState(null, '', lastHash); backPop = false; return; }
  leaveGuard = null; lastHash = location.hash;
  const h = location.hash || '#/';
  if (backPop) { backPop = false; navStack.pop(); if (navStack[navStack.length - 1] !== h) navStack.push(h); }
  else if (navStack[navStack.length - 1] !== h) { navStack.push(h); if (navStack.length > 60) navStack.shift(); }
  render();
});
// 3.15: the phone's own back (key or swipe gesture). Order: close a pop-up → close the menu → the page before → on the home page the app closes
const navStack = [location.hash || '#/']; let backPop = false;
const ROOTS = ['#', '#/', '#/dashboard', '#/home', '#/rf', '#/login', '#/setup'];
DF.handleBack = () => {
  try {
    const ms = $$('.modal-bg');
    if (ms.length) { const top = ms[ms.length - 1], x = top.querySelector('[data-close]'); if (x) x.click(); else top.remove(); return 'handled'; }
    const sh = $('#shell'); if (sh && sh.classList.contains('open')) { sh.classList.remove('open'); return 'handled'; }
    const h = location.hash || '#/', home = '#' + (S.me ? (DF.homeRoute ? DF.homeRoute() : '/dashboard') : '/login');
    if (ROOTS.includes(h) || h === home) return 'exit'; // home page: the phone closes the app, as every app does
    if (navStack.length >= 2) { backPop = true; location.hash = navStack[navStack.length - 2]; return 'handled'; }
    navStack.length = 0; navStack.push(home); location.hash = home; return 'handled';
  } catch (e) { return 'exit'; }
};
window.addEventListener('beforeunload', e => { if (leaveGuard && DF.Editor && DF.Editor.dirty) { e.preventDefault(); e.returnValue = ''; } });

async function render() {
  $$('.modal-bg').forEach(m => m.remove());
  const path = (location.hash.slice(1) || '/').split('?')[0];
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  for (const r of routes) {
    const m = path.match(r.re); if (!m) continue;
    if (r.opts.public) { $('#app').innerHTML = ''; return r.handler({ ...m.groups, params }); }
    if (!S.me) return go('/login');
    if (r.opts.perm && !r.opts.perm.some(can)) { shell(r.opts.nav); $('#page').innerHTML = `<div class="card empty">${ic('shield')}<h2>Access restricted</h2><p>Your role does not have permission to open this page.</p></div>`; return; }
    shell(r.opts.nav);
    $('#page').innerHTML = '<div class="loading"><div class="spin"></div> Loading…</div>';
    try { await r.handler({ ...m.groups, params }); }
    catch (e) { console.error(e); if (e.status !== 401) $('#page').innerHTML = `<div class="card empty">${ic('warn')}<h2>Could not load this page</h2><p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">Retry</button></div>`; }
    window.scrollTo(0, 0);
    return;
  }
  go(S.me ? '/dashboard' : '/');
}
DF.render = render;

// ------------------------------------------------------------------ shell
function shell(active) {
  const me = S.me, c = S.company;
  if (!$('#shell')) {
    $('#app').innerHTML = `<div class="shell" id="shell">
      <aside class="sidebar"><div class="brand"><img src="${esc(c.logo_url)}" alt=""><b>Fire Safety<br>Management System</b></div><nav class="nav" id="nav"></nav>
      <div class="side-foot"><div class="row nowrap"><div class="avatar">${esc((me.name || '?').split(' ').map(x => x[0]).slice(0, 2).join(''))}</div><div class="grow"><div class="ellipsis" style="color:#fff;font-weight:600">${esc(me.name)}</div><div class="xs">${esc(window.DF_LOCAL ? (me.job_title || '') : ROLE_LABEL[me.role])}</div></div></div></div></aside>
      <div class="scrim" id="scrim"></div>
      <div class="main"><header class="topbar"><button class="btn ghost icon burger" id="burger" aria-label="Menu">${ic('menu')}</button>
        <div class="grow ellipsis" style="font-weight:700;color:var(--navy)" id="topttl">${esc(window.DF_LANG !== 'en' && c.name_ar ? c.name_ar : c.name)}</div>
        <span id="net" class="net hidden"></span>
        ${DF.Arabic ? `<a class="btn ghost icon" href="#/search" id="srchBtn" title="Search">${ic('search')}</a>` : ''}
        <button class="btn ghost no-tr" id="langBtn" title="Language" style="font-weight:800;padding:6px 10px">${window.DF_LANG === 'en' ? 'عربي' : 'EN'}</button>
        ${window.DF_OPEN && window.DF_CLOUD ? `<a class="btn ghost icon bell-btn" href="#/notices" title="Notifications">${ic('bell')}<span id="nbell" class="nbell hidden"></span></a>` : window.DF_LOCAL ? '' : `<a class="btn ghost icon" href="#/inbox" title="Inbox">${ic('bell')}<span id="unread" class="badge bad hidden" style="margin-left:-8px"></span></a>`}
        <a class="btn ghost icon" href="#/profile" title="My profile">${ic('user')}</a>
        ${(window.DF_LOCAL && !window.DF_CLOUD) || window.DF_ART ? '' : `<button class="btn ghost icon" id="logout" title="Log out">${ic('logout')}</button>`}</header>
        <main class="page" id="page"></main></div></div>`;
    $('#burger').onclick = () => $('#shell').classList.toggle('open');
    $('#langBtn').onclick = async () => { if (DF.Editor && DF.Editor.dirty && DF.Editor.save) await DF.Editor.save({ silent: true }); try { localStorage.setItem('dfs_lang', window.DF_LANG === 'en' ? 'ar' : 'en'); } catch {} location.reload(); };
    $('#scrim').onclick = () => $('#shell').classList.remove('open');
    if ($('#logout')) $('#logout').onclick = async () => { let pn = 0; try { pn = window.DF_CLOUD && DF.Cloud.pendingCount ? await DF.Cloud.pendingCount() : 0; } catch {} if (await confirmDlg(pn ? `<b>${pn} change(s) on this phone are not uploaded yet.</b><br>Connect to the internet and wait until the top bar no longer shows “waiting for internet”, then log out. If you log out now they stay on this phone and are sent at your next sign-in here.` : 'Log out of the system?', { ok: 'Log out', danger: !!pn })) { if (window.DF_CLOUD) { await DF.Cloud.signOut(); location.hash = '#/'; location.reload(); return; } await api('POST', '/api/auth/logout').catch(() => {}); S.me = null; try { localStorage.removeItem('dfs_token'); } catch {} Object.keys(localStorage).filter(k => k.startsWith('dfs_c:')).forEach(k => localStorage.removeItem(k)); location.hash = '#/login'; location.reload(); } };
  }
  const items = [
    ['sec', 'Overview'], ['dashboard', 'Dashboard', 'dash', '/dashboard'], ...(DF.Sched ? [['schedule', 'Schedule', 'clock', '/schedule']] : []),
    ['sec', 'Reports'], ...(DF.NotDone && DF.NotDone.show() ? [['notdone', 'Not completed', 'clock', '/notdone']] : []), ['ppm', 'PPM Reports', 'ppm', '/reports/ppm'], ['service', 'Service Reports', 'sign', '/reports/service'], ['flowtest', 'Fire Pump Flow Test', 'flow', '/reports/flowtest'], ['technical', 'Technical Reports', 'warn', '/reports/technical'], ['emergency', 'Emergency Service', 'emergency', '/reports/emergency'],
    ['installation', 'Installation', 'installation', '/reports/installation'], ['repair', 'Repair', 'repair', '/reports/repair'], ['all', 'All Reports', 'doc', '/reports/all'],
    ['sec', 'Operations'], ['equipment', 'Equipment & QR', 'qr', '/equipment'], ['sites', 'Clients & Sites', 'site', '/sites'], ...(window.DF_LOCAL ? [] : [['inbox', 'Inbox', 'inbox', '/inbox']]),
  ];
  const adm = [];
  if (window.DF_CLOUD && can('members.manage')) adm.push(['members', 'Team members', 'users', '/admin/members']);
  if (can('users.manage')) adm.push(['users', 'Employees', 'users', '/admin/users'], ['perms', 'Roles & Permissions', 'shield', '/admin/permissions']);
  if (can('templates.manage')) adm.push(['templates', 'Inspection Templates', 'tpl', '/admin/templates']);
  if (can('settings.manage')) adm.push(['settings', 'Company & System', 'gear', '/admin/settings']);
  if (can('activity.view')) adm.push(['activity', 'Activity Log', 'log', '/admin/activity']);
  if (adm.length) items.push(['sec', 'Admin Panel'], ...adm);
  if (DF.navExtra) items.push(...DF.navExtra()); // supervisor pages, notifications (open website)
  if (DF.navFirst) items.unshift(...DF.navFirst()); // Report File account: its pages first
  $('#nav').innerHTML = items.map(i => i[0] === 'sec' ? `<div class="sec">${i[1]}</div>` : `<a href="#${i[3]}" class="${i[0] === active ? 'on' : ''}">${ic(i[2])}<span>${i[1]}</span>${i[0] === 'users' && S.pendingUsers ? `<span class="cnt">${S.pendingUsers}</span>` : ''}${i[0] === 'notdone' && DF.NotDone.count() ? `<span class="cnt" id="ndCnt">${DF.NotDone.count()}</span>` : ''}${i[0] === 'inbox' && S.unread ? `<span class="cnt">${S.unread}</span>` : ''}${i[4] ? `<span class="cnt">${i[4]}</span>` : ''}</a>`).join('');
  $('#shell').classList.remove('open');
  const u = $('#unread'); if (u) { u.textContent = S.unread || ''; u.classList.toggle('hidden', !S.unread); }
  renderNet(); if (DF.updateBell) DF.updateBell();
}
DF.shell = shell;

// ------------------------------------------------------------------ start
DF.start = async function () {
  try { const gone = localStorage.getItem('dfs_gone'); if (gone) { localStorage.removeItem('dfs_gone'); setTimeout(() => toast(gone, 'err', 15000), 1500); } } catch {} // 3.15: account deleted by the administrator
  if (window.DF_CLOUD) {
    S.company = JSON.parse(localStorage.getItem('dfs_company') || 'null') || { name: 'Diamond Falcon for Safety', logo_url: 'img/logo.png' };
    let ok = false, why = '';
    try { if (DF.Cloud.config()) { await DF.Local.init(); ok = true; } } catch (e) { if (!e.auth) why = e.message || String(e); }
    if (!ok) { const sp = $('#splash'); if (sp) sp.remove(); return DF.cloudLogin(why); }
  } else if (window.DF_LOCAL) { try { await DF.Local.init(); } catch (e) { $('#app').innerHTML = '<div class="empty">Storage is not available on this device: ' + esc(e.message) + '</div>'; return; } }
  if (!window.DF_ART && (!window.DF_APP || window.DF_WEB) && !DF.native() && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register(window.DF_OPEN ? 'sw.js' : '/sw.js').catch(() => {});
  setTimeout(() => { try { DF.Update.check(false); } catch (e) {} }, 4000); // 3.25: Android app – is there a newer version?
  setTimeout(() => { try { if (DF.Dfs) DF.Dfs.sweep().catch(() => {}); } catch (e) {} }, 6000); // 3.25: reports made without internet get their DFS number
  const shareMatch = location.pathname.match(/^\/s\/([\w-]+)/);
  const t0 = Date.now();
  if (shareMatch) { $('#splash').remove(); return DF.Render.sharePage(shareMatch[1]); }
  let setup = null;
  try { setup = await api('GET', '/api/setup/status'); S.company = setup.company; } catch { S.company = JSON.parse(localStorage.getItem('dfs_company') || 'null') || { name: 'Diamond Falcon for Safety', logo_url: 'img/logo.png' }; }
  const fixLogo = () => { if (window.DF_API && S.company && /^\/api\//.test(S.company.logo_url || '')) S.company.logo_url = window.DF_API + S.company.logo_url; };
  fixLogo(); localStorage.setItem('dfs_company', JSON.stringify(S.company));
  try { const me = await api('GET', '/api/auth/me', undefined, { noRedirect: true }); S.me = me.user; S.company = me.company; fixLogo(); S.unread = me.unread; await DF.loadRef(); } catch (e) { S.me = null; }
  await new Promise(r => setTimeout(r, window.DF_ART ? 0 : Math.max(0, 1300 - (Date.now() - t0)))); // let the splash animation play (not on the web page)
  const sp = $('#splash'); sp.style.opacity = 0; setTimeout(() => sp.remove(), 400);
  if (setup && setup.needsSetup) return go('/setup');
  if (S.me) { Outbox.flush(); refreshCounts(); }
  render();
  if (S.me && window.DF_OPEN) setTimeout(offerPhoneMove, 1500);
  if (S.me && DF.afterStart) DF.afterStart();
};
async function refreshCounts() {
  if (!S.me) return;
  try { const me = await api('GET', '/api/auth/me'); S.unread = me.unread; } catch {}
}
DF.refreshCounts = refreshCounts;

// ------------------------------------------------------------------ public pages
const feat = (i, t) => `<div class="feat">${ic(i)}<span>${t}</span></div>`;
route('/', () => {
  if (S.me || window.DF_LOCAL) return go(S.me ? (DF.homeRoute ? DF.homeRoute() : '/dashboard') : '/setup');
  const c = S.company;
  $('#app').innerHTML = `<div class="landing"><header><img src="${esc(c.logo_url)}" alt="${esc(c.name)}"><img class="nm" src="img/name-block.png" alt="">
    <div class="right row"><a class="btn" href="#/register">Employee Registration</a><a class="btn primary" href="#/login">Login</a></div></header>
    <section class="hero"><div><div class="badge" style="background:rgba(243,156,31,.15);color:var(--orange);margin-bottom:14px">FIRE PROTECTION · INSPECTION · MAINTENANCE</div>
      <h1>${esc(c.app_name || 'Fire Safety Management System')}<br><em>Inspect. Report. Protect.</em></h1>
      <p>Digital PPM inspections, emergency call-outs, installation and repair reports for every client site — with QR-coded equipment, photo evidence, NFPA-based checklists and professional PDF reports ready for client submission.</p>
      <div class="row" style="margin-top:22px"><a class="btn primary lg" href="#/login">${ic('user')} Login</a><a class="btn lg" href="#/register">${ic('plus')} Open an Account</a></div>
      <div class="feats">${feat('qr', 'Barcode / QR equipment scanning')}${feat('cam', 'Photo evidence from site')}${feat('pdf', 'A4 PDF reports with signatures')}${feat('shield', 'Role-based secure access')}${feat('wifi', 'Works offline on site, syncs later')}${feat('ppm', 'NFPA 10 · 25 · 72 · 2001 checklists')}</div></div>
      <div class="art"><div class="ring"><img src="img/icon-512.png" alt="" style="width:62%;border-radius:50%;box-shadow:0 20px 60px rgba(0,0,0,.4)"></div></div></section>
    <footer>© ${new Date().getFullYear()} ${esc(c.name)} · ${esc(c.address || '')}</footer></div>`;
}, { public: true });

function authPage(title, inner) {
  $('#app').innerHTML = `<div class="auth-wrap"><div class="auth"><div class="top"><a href="#/"><img src="${esc(S.company.logo_url)}" alt=""></a><h2 style="margin-top:8px;color:var(--navy)">${title}</h2></div><div class="body">${inner}</div></div></div>`;
}
const msgBox = (el, text, kind = 'err') => { el.innerHTML = text ? `<div class="alert ${kind}">${esc(text)}</div>` : ''; };
function bindForm(form, fn) {
  form.onsubmit = async e => {
    e.preventDefault(); const btn = $('button[type=submit]', form); const msg = $('.msg', form); msgBox(msg, '');
    const data = Object.fromEntries(new FormData(form)); btn.disabled = true;
    try { await fn(data, msg); } catch (err) { msgBox(msg, err.message); } finally { btn.disabled = false; }
  };
}
const fld = (name, label, type = 'text', extra = '') => `<div class="field"><label class="f">${label}</label><input class="inp" name="${name}" type="${type}" ${extra}></div>`;

route('/login', () => {
  if (window.DF_OPEN && !S.me && DF.cloudLogin) return DF.cloudLogin(); // 3.16: online version – its own sign-in page (no loop with /setup)
  if (S.me || window.DF_LOCAL) return go(S.me ? (DF.homeRoute ? DF.homeRoute() : '/dashboard') : '/setup');
  authPage('Sign in to your account', `<form class="stack"><div class="msg"></div>${fld('email', 'Email', 'email', 'required autocomplete="username"')}${fld('password', 'Password', 'password', 'required autocomplete="current-password"')}
    <button class="btn primary block lg" type="submit">Login</button>
    <div class="row small"><a href="#/forgot">Forgot password?</a><a class="right" href="#/register">Employee registration</a></div>
    ${window.DF_APP ? `<div class="small muted" style="text-align:center">Server: ${esc(window.DF_API || '')} · <a href="#" id="chgSrv">Change</a></div>` : ''}</form>`);
  if ($('#chgSrv')) $('#chgSrv').onclick = e => { e.preventDefault(); DF.resetMode(); };
  bindForm($('form'), async d => { await api('POST', '/api/auth/login', d); location.hash = '#/dashboard'; location.reload(); });
}, { public: true });

route('/register', () => {
  if (window.DF_OPEN && !S.me && DF.cloudLogin) return DF.cloudLogin();
  authPage('Employee Registration', `<form class="stack"><div class="msg"></div>${fld('name', 'Full name *', 'text', 'required')}${fld('email', 'Work email *', 'email', 'required')}
    <div class="grid g2">${fld('phone', 'Mobile number', 'tel')}${fld('employee_no', 'Employee ID')}</div>${fld('job_title', 'Job title (e.g. Technician)')}
    ${fld('password', 'Password *', 'password', 'required minlength="8" autocomplete="new-password"')}<div class="hint small muted">At least 8 characters with letters and numbers.</div>
    <button class="btn primary block lg" type="submit">Create account</button><div class="small">Already registered? <a href="#/login">Login</a></div></form>`);
  bindForm($('form'), async (d, msg) => { const r = await api('POST', '/api/auth/register', d); $('form').innerHTML = `<div class="alert ok">${esc(r.message)}</div><a class="btn block" href="#/login">Back to login</a>`; });
}, { public: true });

route('/forgot', () => {
  authPage('Forgot password', `<form class="stack"><div class="msg"></div><p class="small muted" style="margin:0">Enter your email. Your administrator will receive the request and give you a reset code.</p>${fld('email', 'Email', 'email', 'required')}
    <button class="btn primary block" type="submit">Request password reset</button><div class="row small"><a href="#/login">Back to login</a><a class="right" href="#/reset">I have a reset code</a></div></form>`);
  bindForm($('form'), async (d, msg) => { const r = await api('POST', '/api/auth/forgot', d); msgBox(msg, r.message, 'ok'); });
}, { public: true });

route('/reset', ({ params }) => {
  authPage('Reset password', `<form class="stack"><div class="msg"></div>${fld('token', 'Reset code (from administrator)', 'text', `required value="${esc(params.get('code') || '')}" style="text-transform:uppercase;letter-spacing:.1em"`)}
    ${fld('password', 'New password', 'password', 'required minlength="8" autocomplete="new-password"')}${fld('password2', 'Confirm new password', 'password', 'required')}
    <button class="btn primary block" type="submit">Set new password</button><a class="small" href="#/login">Back to login</a></form>`);
  bindForm($('form'), async (d, msg) => {
    if (d.password !== d.password2) throw new Error('Passwords do not match');
    await api('POST', '/api/auth/reset', d); $('form').innerHTML = '<div class="alert ok">Password changed. You can now log in.</div><a class="btn primary block" href="#/login">Login</a>';
  });
}, { public: true });

route('/setup', async () => {
  if (window.DF_OPEN && !S.me && DF.cloudLogin) return DF.cloudLogin();
  const st = await api('GET', '/api/setup/status'); if (!st.needsSetup) return go('/login');
  if (window.DF_LOCAL && !localStorage.getItem('dfs_lang_chosen')) {
    authPage('اختر اللغة · Choose language', `<div class="stack"><button class="btn primary block lg no-tr" id="lAr" style="font-size:1.3rem;min-height:64px">العربية</button><button class="btn navy block lg no-tr" id="lEn" style="font-size:1.3rem;min-height:64px">English</button></div>`);
    const pick = l => { try { localStorage.setItem('dfs_lang', l); localStorage.setItem('dfs_lang_chosen', '1'); } catch {} location.reload(); };
    $('#lAr').onclick = () => pick('ar'); $('#lEn').onclick = () => pick('en');
    return;
  }
  if (window.DF_APP && !localStorage.getItem('dfs_mode')) return DF.modeScreen();
  if (window.DF_LOCAL) {
    authPage('Welcome', `<form class="stack"><div class="alert info">Set up the app on this phone. Your reports, photos and equipment are saved on this device.</div><div class="msg"></div>
      ${fld('name', 'Your full name *', 'text', 'required')}${fld('job_title', 'Job title', 'text', 'placeholder="e.g. Fire Safety Engineer"')}${fld('phone', 'Mobile number', 'tel')}
      ${fld('company', 'Company name', 'text', `value="${esc(S.company.name || '')}"`)}<button class="btn primary block lg" type="submit">Start using the app</button></form>`);
    bindForm($('form'), async d => { await api('POST', '/api/setup', d); location.hash = '#/dashboard'; location.reload(); });
    return;
  }
  authPage('First-time setup', `<form class="stack"><div class="alert info">Create the <b>Super Admin</b> account. This account manages employees, roles, templates and company settings.</div><div class="msg"></div>
    ${fld('name', 'Full name', 'text', 'required')}${fld('email', 'Email', 'email', 'required')}${fld('job_title', 'Job title', 'text', 'value="Chief Executive Officer"')}
    ${fld('password', 'Password', 'password', 'required minlength="8" autocomplete="new-password"')}${fld('password2', 'Confirm password', 'password', 'required')}
    <button class="btn primary block lg" type="submit">Create Super Admin & continue</button></form>`);
  bindForm($('form'), async d => { if (d.password !== d.password2) throw new Error('Passwords do not match'); await api('POST', '/api/setup', d); location.hash = '#/dashboard'; location.reload(); });
}, { public: true });

// ------------------------------------------------------------------ dashboard
const TYPE_COLORS = { technical: '#6b3fa0', flowtest: '#0b6e8f', ppm: '#22396b', emergency: '#d71920', installation: '#1f5fbf', repair: '#f39c1f' };
route('/dashboard', async ({ params }) => {
  if (DF.Simple && DF.Simple.on() && params.get('full') !== '1') return DF.Simple.home(); // 3.14: technicians – big buttons, English + Arabic
  const from = params.get('from') || '', to = params.get('to') || '';
  const d = await api('GET', `/api/dashboard?from=${from}&to=${to}`);
  S.pendingUsers = d.counts.pendingUsers; shell('dashboard');
  const kpi = (cls, icon, v, l, href) => `<div class="card kpi ${cls}" onclick="location.hash='${href}'"><div class="ico">${ic(icon)}</div><div><div class="v">${v}</div><div class="l">${l}</div></div></div>`;
  const pending = d.byStatus.draft + d.byStatus.submitted;
  // monthly chart (last 12 months)
  const months = []; const now = new Date(); for (let i = 11; i >= 0; i--) { const x = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`); }
  const mm = {}; d.monthly.forEach(r => { (mm[r.m] = mm[r.m] || {})[r.type] = r.c; });
  const maxM = Math.max(1, ...months.map(m => Object.values(mm[m] || {}).reduce((a, b) => a + b, 0)));
  const chart = months.map(m => { const t = mm[m] || {}; const tot = Object.values(t).reduce((a, b) => a + b, 0);
    return `<div class="col" title="${m}: ${tot} report(s)"><span class="xs muted">${tot || ''}</span><div class="stack" style="height:${(tot / maxM) * 130}px">${Object.keys(TYPE_COLORS).map(k => t[k] ? `<div style="height:${(t[k] / tot) * 100}%;background:${TYPE_COLORS[k]}"></div>` : '').join('')}</div><span class="lbl">${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m.slice(5) - 1]}</span></div>`; }).join('');
  $('#page').innerHTML = `${DF.rfReminder ? DF.rfReminder() : ''}
    <div class="page-h"><div><h1>Welcome, ${esc(S.me.name.split(' ')[0])}</h1><div class="sub">${esc(window.DF_LOCAL ? (S.me.job_title || "") : ROLE_LABEL[S.me.role])} · ${new Date().toLocaleDateString(window.DF_LANG === 'en' ? 'en-GB' : 'ar-u-nu-latn-ca-gregory', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div></div>
      <form class="row right ${window.DF_LOCAL ? 'hidden' : ''}" id="dfilter"><input class="inp" type="date" name="from" value="${esc(from)}" style="width:auto" title="From"><input class="inp" type="date" name="to" value="${esc(to)}" style="width:auto" title="To"><button class="btn">Filter</button>${from || to ? '<a class="btn ghost" href="#/dashboard">Clear</a>' : ''}</form></div>
    ${d.counts.pendingUsers || d.counts.resetRequests ? `<div class="alert warn row" style="margin-bottom:14px">${ic('users')}<span class="grow">${d.counts.pendingUsers ? `<b>${d.counts.pendingUsers}</b> employee registration(s) awaiting approval. ` : ''}${d.counts.resetRequests ? `<b>${d.counts.resetRequests}</b> password reset request(s).` : ''}</span><a class="btn sm" href="#/admin/users">Review</a></div>` : ''}
    <div id="tmCont"></div><div id="schHome"></div><div id="ndHome"></div>${can('reports.create') ? `<div class="tiles">
      <a class="tile t-green" href="#/monthly">${ic('hist')}<b>Monthly Visit</b><small>Report from the site checklist</small></a>
      <a class="tile t-red" href="#/new/ppm">${ic('ppm')}<b>New PPM Inspection</b></a>
      <a class="tile t-green" href="#/new/service" id="tSvc">${ic('sign')}<b>Service Report</b><small>For a site without a checklist</small></a>
      <a class="tile t-blue" href="#/new/flowtest" id="tFlow">${ic('flow')}<b>Fire Pump Flow Test</b><small>Flow meter test only</small></a>
      <a class="tile t-dark" href="#/new/technical" id="tTech">${ic('warn')}<b>Technical Report</b><small>Diagnosis &amp; findings</small></a>
      <a class="tile t-navy" href="#/reports/ppm">${ic('doc')}<b>My Reports</b></a>
      <button class="tile t-dark" id="scanBtn">${ic('qr')}<b>Scan Equipment</b></button>
      <a class="tile t-orange" href="#/new/emergency">${ic('emergency')}<b>Emergency Call-out</b></a>
      <a class="tile t-blue" href="#/new/installation">${ic('installation')}<b>Installation</b></a>
      <a class="tile t-amber" href="#/new/repair">${ic('repair')}<b>Repair</b></a>
      <a class="tile t-grey" href="#/sites">${ic('site')}<b>Sites</b></a>${DF.Sched ? `<a class="tile t-navy" href="#/schedule">${ic('clock')}<b>Schedule</b><small>الجدول</small></a>` : ''}</div>` : ''}
    <div class="kpis">${kpi('', 'doc', d.total, 'Total Reports', '#/reports/all')}${kpi('', 'ppm', d.byType.ppm, 'PPM Inspections', '#/reports/ppm')}${kpi('red', 'emergency', d.byType.emergency, 'Emergency Service', '#/reports/emergency')}${kpi('blue', 'installation', d.byType.installation, 'Installation Reports', '#/reports/installation')}
      ${kpi('warn', 'repair', d.byType.repair, 'Repair Reports', '#/reports/repair')}${kpi('warn', 'hist', pending, 'Pending (Draft / Submitted)', '#/reports/all?status=pending')}${kpi('ok', 'check', d.byStatus.approved, 'Completed (Approved)', '#/reports/all?status=approved')}${kpi('red', 'warn', d.deficiencyCount, 'Open Deficiencies', '#/dashboard?def=1')}</div>
    <div class="grid" style="grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);margin-top:14px" id="dgrid">
      <div class="card"><div class="card-h"><h2>Reports per month</h2><div class="legend right">${Object.entries(TYPE_COLORS).map(([k, c]) => `<span><i style="background:${c}"></i>${TYPE_LABEL[k]}</span>`).join('')}</div></div><div class="card-b"><div class="chart-bars">${chart}</div></div></div>
      <div class="card"><div class="card-h"><h2>Recent activity</h2>${can('activity.view') ? '<a class="right small" href="#/admin/activity">View all</a>' : ''}</div><div class="card-b flush">${d.activities.length ? d.activities.map(a => `<div class="list-item" style="cursor:default"><div class="avatar" style="width:28px;height:28px;font-size:.7rem">${esc((a.user_name || 'S').split(' ').map(x => x[0]).slice(0, 2).join(''))}</div><div class="grow small"><b>${esc(a.user_name || 'System')}</b> ${esc(a.action.replace(/_/g, ' '))}<div class="muted xs ellipsis">${esc(a.details || '')} · ${fmtDate(a.created_at, true)}</div></div></div>`).join('') : '<div class="empty small">No activity yet</div>'}</div></div>
      <div class="card"><div class="card-h"><h2>Recently generated reports</h2><a class="right small" href="#/reports/all">All reports</a></div><div class="card-b flush">${reportRows(d.recent)}</div></div>
      <div class="card" id="defcard"><div class="card-h"><h2>Open deficiencies</h2><span class="muted small">latest PPM per site</span></div><div class="card-b flush" style="max-height:420px;overflow:auto">${d.deficiencies.length ? `<table class="tbl"><tbody>${d.deficiencies.map(x => `<tr class="click" onclick="location.hash='#/report/${x.report_id}'"><td><b class="small">${esc(x.site_name || '')}</b><div class="xs muted">${esc(x.section)} · ${esc(x.item)}</div></td><td><span class="badge bad">${esc(x.issue)}</span>${x.remarks ? `<div class="xs muted">${esc(x.remarks)}</div>` : ''}</td></tr>`).join('')}</tbody></table>` : `<div class="empty small">${ic('check')}<div>No open deficiencies 🎉</div></div>`}</div></div>
    </div>`;
  if (window.innerWidth < 960) $('#dgrid').style.gridTemplateColumns = '1fr';
  if (DF.Team && DF.Team.fillContinue) DF.Team.fillContinue($('#tmCont'), false);
  if (DF.NotDone) DF.NotDone.fillHome($('#ndHome'), false);
  if (DF.Sched && $('#schHome')) { $('#schHome').innerHTML = (DF.Push ? DF.Push.bannerHtml() : '') + DF.Sched.homeHtml(); if (DF.Push) DF.Push.bind($('#schHome')); }
  $('#dfilter').onsubmit = e => { e.preventDefault(); const f = new FormData(e.target); go(`/dashboard?from=${f.get('from')}&to=${f.get('to')}`); };
  if ($('#scanBtn')) $('#scanBtn').onclick = () => DF.Scanner.open(code => DF.equipmentLookup(code));
  if (params.get('def')) $('#defcard').scrollIntoView({ behavior: 'smooth' });
}, { nav: 'dashboard' });

function reportRows(rows, empty = 'No reports yet') {
  if (!rows.length) return `<div class="empty">${ic('doc')}<div>${empty}</div></div>`;
  return rows.map(r => `<div class="list-item" onclick="location.hash='#/report/${r.id}'"><div class="kpi" style="padding:0"><div class="ico" style="width:36px;height:36px">${ic(TYPE_ICON[r.type])}</div></div>
    <div class="grow"><div class="row nowrap"><b class="ellipsis">${esc(r.site_name || 'No site')}</b><span class="badge ${DF.stCls(r)} right">${DF.stLbl(r)}</span></div>
    <div class="xs muted ellipsis">${esc(DF.repNo(r))} · ${fmtDate(r.inspection_date)} · ${esc(r.created_by_name || '')}${r.defects_count ? ` · <span style="color:var(--bad);font-weight:700">${r.defects_count} deficienc${r.defects_count > 1 ? 'ies' : 'y'}</span>` : ''}</div></div></div>`).join('');
}
DF.reportRows = reportRows;

// ------------------------------------------------------------------ reports list
route('/reports/:type', async ({ type, params }) => {
  const isAll = type === 'all'; const isSvc = type === 'service'; shell(isAll ? 'all' : type);
  const f = { q: params.get('q') || '', status: params.get('status') || '', site_id: params.get('site_id') || '', from: params.get('from') || '', to: params.get('to') || '', category: params.get('category') || '' };
  const ppmTpls = S.templates.filter(t => t.scope === 'ppm');
  $('#page').innerHTML = `<div class="page-h"><div><h1>${isAll ? 'All Reports' : isSvc ? 'Service Reports' : TYPE_LABEL[type] + (type === 'ppm' ? 's' : ' Reports')}</h1><div class="sub">${isSvc ? 'The client-signed page of each visit' : type === 'ppm' ? 'Preventive Planned Maintenance inspections' : isAll ? 'Every report you have access to' : 'Create, edit, approve and share reports'}</div></div>
    ${isSvc && can('reports.create') ? `<a class="btn primary right" href="#/new/service">${ic('plus')} New Service Report · تقرير خدمة جديد</a>` : ''}${!isAll && !isSvc && can('reports.create') ? `<a class="btn primary right" href="#/new/${type}">${ic('plus')} New ${type === 'ppm' ? 'PPM Report' : TYPE_LABEL[type] + ' Report'}</a>` : ''}</div>
    <div class="card"><form class="card-h" id="rf" style="gap:8px">
      <div class="search grow" style="min-width:200px">${ic('search')}<input class="inp" name="q" placeholder="Search site, client or report no." value="${esc(f.q)}"></div>
      <select class="inp" name="status" style="width:auto"><option value="">All statuses</option>${['pending', 'draft', 'submitted', 'approved'].map(s => `<option ${f.status === s ? 'selected' : ''} value="${s}">${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}</select>
      <select class="inp" name="site_id" style="width:auto;max-width:220px"><option value="">All sites</option>${S.sites.map(s => `<option value="${s.id}" ${+f.site_id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
      ${type === 'ppm' || isAll ? `<select class="inp" name="category" style="width:auto;max-width:220px"><option value="">All equipment types</option>${ppmTpls.map(t => `<option value="${t.key}" ${f.category === t.key ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>` : ''}
      <input class="inp" type="date" name="from" value="${esc(f.from)}" style="width:auto" title="From date"><input class="inp" type="date" name="to" value="${esc(f.to)}" style="width:auto" title="To date">
      <button class="btn navy">Apply</button></form><div id="rlist"></div><div class="card-b" style="text-align:center" id="rmore"></div></div>`;
  let offset = 0; const qs = new URLSearchParams({ ...f, ...(isAll ? {} : { type }) });
  const load = async (append) => {
    const d = await api('GET', `/api/reports?${qs}&limit=40&offset=${offset}`);
    const rows = d.rows.map(r => `<tr class="click" data-id="${r.id}"><td><b>${esc(isSvc ? DF.Render.serviceNo(r) : DF.repNo(r))}</b><div class="xs muted">${isSvc ? (r.svc_signed ? 'Signed by ' + esc(r.svc_client || 'client') : 'Not signed yet') : TYPE_LABEL[r.type] + ' · v' + r.version}</div></td><td>${esc(r.site_name || '')}<div class="xs muted">${esc(r.client_name || '')}</div></td>
      <td>${fmtDate(r.inspection_date)}</td><td><span class="badge ${DF.stCls(r)}">${DF.stLbl(r)}</span></td><td>${r.defects_count ? `<span class="badge bad">${r.defects_count}</span>` : '<span class="badge good">0</span>'}<span class="xs muted"> / ${r.items_count}</span></td>
      <td class="hide-m">${esc(r.created_by_name || '')}<div class="xs muted">${fmtDate(r.updated_at, true)}</div></td><td style="white-space:nowrap"><a class="btn sm ghost" href="#/report/${r.id}/${isSvc ? 'service' : 'view'}" onclick="event.stopPropagation()" title="Preview">${ic('eye')}</a></td></tr>`).join('');
    if (!append) $('#rlist').innerHTML = d.total ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Report</th><th>Site / Client</th><th>Date</th><th>Status</th><th>Defects</th><th class="hide-m">Created by</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="empty">${ic('doc')}<div>No reports match these filters.</div></div>`;
    else $('#rlist tbody').insertAdjacentHTML('beforeend', rows);
    offset += d.rows.length;
    $('#rmore').innerHTML = offset < d.total ? `<button class="btn">Load more (${d.total - offset} remaining)</button>` : (d.total ? `<span class="small muted">${d.total} report(s)</span>` : '');
    const b = $('#rmore button'); if (b) b.onclick = () => load(true);
    $$('#rlist tr[data-id]').forEach(tr => tr.onclick = () => go('/report/' + tr.dataset.id + (isSvc ? '/service' : '')));
  };
  $('#rf').onsubmit = e => { e.preventDefault(); const p = new URLSearchParams([...new FormData(e.target)].filter(([, v]) => v)); go(`/reports/${type}?${p}`); };
  await load();
}, { nav: 'ppm' });

// ------------------------------------------------------------------ equipment lookup from scan (dashboard / registry)
DF.equipmentLookup = async function (code) {
  const r = await api('GET', '/api/equipment/lookup/' + encodeURIComponent(code));
  if (!r.found) {
    if (can('equipment.manage') && await confirmDlg(`Equipment <b>${esc(code)}</b> is not registered. Register it now?`, { ok: 'Register' })) DF.Equip.edit({ code });
    return;
  }
  DF.Equip.show(r.equipment);
};

// ------------------------------------------------------------------ inbox
route('/inbox', async () => {
  const rows = await api('GET', '/api/inbox');
  $('#page').innerHTML = `<div class="page-h"><div><h1>Inbox</h1><div class="sub">Reports forwarded to you</div></div></div><div class="card">${rows.length ? rows.map(r => `<div class="list-item" data-id="${r.id}" data-r="${r.report_id}" style="${r.read ? '' : 'background:#fffbf2'}">
    <div class="kpi" style="padding:0"><div class="ico" style="width:36px;height:36px">${ic(TYPE_ICON[r.type])}</div></div><div class="grow"><div class="row nowrap"><b class="ellipsis">${esc(DF.repNo(r))} · ${esc(r.site_name || '')}</b>${r.read ? '' : '<span class="badge pending right">New</span>'}</div>
    <div class="small">${esc(r.message || '(no message)')}</div><div class="xs muted">From ${esc(r.from_name || '')} · ${fmtDate(r.created_at, true)}</div></div></div>`).join('') : `<div class="empty">${ic('inbox')}<div>Nothing here yet.</div></div>`}</div>`;
  $$('.list-item[data-id]').forEach(el => el.onclick = async () => { await api('POST', `/api/inbox/${el.dataset.id}/read`).catch(() => {}); S.unread = Math.max(0, (S.unread || 1) - 1); go('/report/' + el.dataset.r); });
}, { nav: 'inbox' });

// ------------------------------------------------------------------ profile
route('/profile', async () => {
  const me = (await api('GET', '/api/auth/me')).user;
  $('#page').innerHTML = `<div class="page-h"><div><h1>My Profile</h1><div class="sub">${esc(ROLE_LABEL[me.role])} · member since ${fmtDate(me.created_at)}</div></div></div>
  <div class="grid g2"><form class="card" id="pf"><div class="card-h"><h2>Personal details</h2></div><div class="card-b stack"><div class="msg"></div>
    <div class="field"><label class="f">Full name</label><input class="inp" name="name" value="${esc(me.name)}" required></div>
    ${window.DF_LOCAL ? '' : `<div class="field"><label class="f">Email</label><input class="inp" value="${esc(me.email)}" readonly></div>`}
    <div class="grid g2"><div class="field"><label class="f">Mobile</label><input class="inp" name="phone" value="${esc(me.phone || '')}"></div><div class="field"><label class="f">Employee ID</label><input class="inp" name="employee_no" value="${esc(me.employee_no || '')}"></div></div>
    <div class="field"><label class="f">Job title</label><input class="inp" name="job_title" value="${esc(me.job_title || '')}"></div><button class="btn primary" type="submit">Save profile</button></div></form>
  <form class="card ${window.DF_LOCAL ? 'hidden' : ''}" id="cp"><div class="card-h"><h2>Change password</h2></div><div class="card-b stack"><div class="msg"></div>
    ${fld('current', 'Current password', 'password', 'required autocomplete="current-password"')}${fld('password', 'New password', 'password', 'required minlength="8" autocomplete="new-password"')}${fld('password2', 'Confirm new password', 'password', 'required')}
    <button class="btn navy" type="submit">Change password</button><p class="xs muted" style="margin:0">Changing your password signs you out on all other devices.</p></div></form></div>
  <div class="card" style="margin-top:14px"><div class="card-h"><h2>Language</h2></div><div class="card-b row"><select class="inp no-tr" id="langSel" style="max-width:260px"><option value="ar" ${window.DF_LANG === 'en' ? '' : 'selected'}>العربية</option><option value="en" ${window.DF_LANG === 'en' ? 'selected' : ''}>English</option></select></div></div>
  ${DF.Simple && DF.Cloud && !DF.Cloud.sup && !DF.Cloud.filer ? `<div class="card" style="margin-top:14px"><div class="card-h"><h2>Simple mode · الوضع المبسط</h2></div><div class="card-b"><label class="check"><input type="checkbox" id="smOn" ${DF.Simple.on() ? 'checked' : ''}> <span>Big buttons, English and Arabic together, one item at a time · أزرار كبيرة، الإنجليزية والعربية معاً، عنصر واحد في كل مرة</span></label></div></div>` : ''}
  ${window.DF_APP ? `<div class="card" style="margin-top:14px"><div class="card-h"><h2>How the app works</h2></div><div class="card-b stack">
    <div><b>${window.DF_OPEN ? 'Online account – your own workspace' : window.DF_ART ? 'Web page – shared with the team (account sign-in)' : window.DF_CLOUD ? 'Google cloud – shared with the team' : window.DF_LOCAL ? 'This phone only' : 'Company team'}</b>${window.DF_CLOUD ? ` · <span class="small muted no-tr">${esc(me.email)}</span>` : ''}${window.DF_API ? ` · <span class="small muted">${esc(window.DF_API)}</span>` : ''}</div>
    ${window.DF_OPEN ? '<div class="small muted">Your reports, sites and checklists are saved in your own account. Sign in on any phone or computer to open them.</div>' : window.DF_ART ? '<div class="small muted">Everyone works on the same data from this one link. The owner adds people with the Share button of the page (give technicians “Contributor” access).</div>' : window.DF_CLOUD ? `${me.role === 'admin' ? `<div class="small muted">Technicians need these Google cloud settings once. Send them by WhatsApp:</div><button class="btn lg" id="cfgShare">${ic('share')} <span>Send settings to a technician</span></button>` : ''}<button class="btn lg" id="toTeam">${ic('gear')} <span>Change how the app works</span></button>` : window.DF_LOCAL ? `<button class="btn navy lg" id="toTeam">${ic('users')} <span>Connect to company server</span></button>` : `<button class="btn lg" id="toLocal">${ic('user')} <span>This phone only</span></button>`}</div></div>` : ''}
  ${DF.native() || (() => { try { return localStorage.getItem('dfs_upd_test') === '1'; } catch (e) { return false; } })() ? `<div class="card" style="margin-top:14px"><div class="card-h"><h2>App version · إصدار التطبيق</h2></div><div class="card-b row" style="gap:10px;align-items:center"><b class="grow">Version ${esc(window.DF_VERSION || '')}</b><button class="btn" id="updChk">${ic('download')} Check for updates</button></div></div>` : ''}
  <div class="card ${window.DF_LOCAL ? 'hidden' : ''}" style="margin-top:14px"><div class="card-h"><h2>My permissions</h2></div><div class="card-b chips">${me.perms.map(p => `<span class="chip on" style="cursor:default">${esc(p)}</span>`).join('') || '<span class="muted">No special permissions</span>'}</div></div>`;
  if ($('#updChk')) $('#updChk').onclick = () => DF.Update.check(true);
  if ($('#cfgShare')) $('#cfgShare').onclick = () => DF.shareCloudConfig();
  if ($('#toTeam')) $('#toTeam').onclick = () => { try { localStorage.removeItem('dfs_mode'); } catch {} DF.modeScreen(); };
  if ($('#toLocal')) $('#toLocal').onclick = async () => { if (await confirmDlg('Switch to this phone only? Team reports stay on the server.', { ok: 'Switch' })) { try { localStorage.setItem('dfs_mode', 'local'); localStorage.removeItem('dfs_token'); } catch {} location.hash = '#/dashboard'; location.reload(); } };
  $('#langSel').onchange = e => { try { localStorage.setItem('dfs_lang', e.target.value); } catch {} location.reload(); };
  if ($('#smOn')) $('#smOn').onchange = e => { DF.Simple.set(e.target.checked); toast(e.target.checked ? 'Simple mode on · الوضع المبسط مفعل' : 'Simple mode off · الوضع المبسط متوقف'); };
  bindForm($('#pf'), async (d, msg) => { await api('PUT', '/api/auth/profile', d); S.me.name = d.name; msgBox(msg, 'Profile saved', 'ok'); });
  bindForm($('#cp'), async (d, msg) => { if (d.password !== d.password2) throw new Error('Passwords do not match'); await api('POST', '/api/auth/change-password', d); $('#cp').reset(); msgBox(msg, 'Password changed', 'ok'); });
}, { nav: 'profile' });

// ------------------------------------------------------------------ clients & sites
route('/sites', async () => {
  await DF.loadRef();
  const edit = can('sites.manage');
  $('#page').innerHTML = `<div class="page-h"><div><h1>Clients & Sites</h1><div class="sub">${S.clients.length} client(s) · ${S.sites.length} site(s)</div></div>
    ${edit || can('reports.create') ? `<div class="row right"><button class="btn" id="rcvCl2">${ic('download')} <span>Receive shared checklist</span></button><button class="btn" id="addC">${ic('plus')} Client</button><button class="btn primary" id="addS">${ic('plus')} Site</button></div>` : ''}</div>
    ${DF.Team ? DF.Team.banner() : ''}<div class="tabs"><a href="#" class="on" data-t="s">Sites</a><a href="#" data-t="c">Clients</a></div><div id="tab"></div>`;
  const showSites = () => { $('#tab').innerHTML = `<div class="card">${S.sites.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Site</th><th>Client</th><th>Location</th><th>Equipment</th><th>Last report</th><th></th></tr></thead><tbody>${S.sites.map(s => `<tr><td><b class="no-tr">${esc(s.name)}</b>${s.name_ar ? `<div class="xs no-tr" dir="rtl" style="text-align:start">${esc(s.name_ar)}</div>` : ''}${s.team ? ' <span class="badge approved xs">Team</span>' : ''}</td><td class="no-tr">${esc(s.client_name || '-')}${s.client_name_ar ? `<div class="xs" dir="rtl" style="text-align:start">${esc(s.client_name_ar)}</div>` : ''}</td><td>${esc([s.address, s.city].filter(Boolean).join(', '))}</td><td><a href="#/equipment?site_id=${s.id}">${s.equipment_count}</a></td><td>${s.last_report ? `<a href="#/reports/all?site_id=${s.id}">${fmtDate(s.last_report)}</a>` : '-'}</td>
    <td style="white-space:nowrap">${can('reports.create') ? `<button class="btn sm ${s.checklist_id ? '' : 'ghost'}" data-cl="${s.id}" title="Site checklist">${ic('tpl')}<span class="hide-m">Checklist</span></button>` : ''}${edit ? `<button class="btn sm ghost" data-es="${s.id}">${ic('edit')}</button><button class="btn sm ghost" data-ds="${s.id}">${ic('trash')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${ic('site')}<div>No sites yet. Add your first client site.</div></div>`}</div>`;
    $$('[data-cl]').forEach(b => b.onclick = () => DF.openChecklist(+b.dataset.cl));
    $$('[data-es]').forEach(b => b.onclick = () => DF.siteDialog(S.sites.find(s => s.id === +b.dataset.es)).then(r => r && DF.render()));
    $$('[data-ds]').forEach(b => b.onclick = async () => { if (await confirmDlg('Delete this site? Sites with reports cannot be deleted.', { danger: true, ok: 'Delete' })) { try { await api('DELETE', '/api/sites/' + b.dataset.ds); toast('Site deleted'); DF.render(); } catch (e) { toast(e.message, 'err'); } } }); };
  const showClients = () => { $('#tab').innerHTML = `<div class="card">${S.clients.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Client</th><th>Contact</th><th>Phone / Email</th><th>Sites</th><th></th></tr></thead><tbody>${S.clients.map(c => `<tr><td><b class="no-tr">${esc(c.name)}</b>${c.name_ar ? `<div class="xs no-tr" dir="rtl" style="text-align:start">${esc(c.name_ar)}</div>` : ''}<div class="xs muted">${esc(c.address || '')}</div></td><td>${esc(c.contact_person || '')}</td><td>${esc(c.phone || '')}<div class="xs muted">${esc(c.email || '')}</div></td><td>${c.site_count}</td>
    <td>${edit ? `<button class="btn sm ghost" data-ec="${c.id}">${ic('edit')}</button><button class="btn sm ghost" data-dc="${c.id}">${ic('trash')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${ic('users')}<div>No clients yet.</div></div>`}</div>`;
    $$('[data-ec]').forEach(b => b.onclick = () => DF.clientDialog(S.clients.find(c => c.id === +b.dataset.ec)).then(r => r && DF.render()));
    $$('[data-dc]').forEach(b => b.onclick = async () => { if (await confirmDlg('Delete this client? Its sites will remain but without a client.', { danger: true, ok: 'Delete' })) { await api('DELETE', '/api/clients/' + b.dataset.dc); toast('Client deleted'); DF.render(); } }); };
  $$('.tabs a').forEach(a => a.onclick = e => { e.preventDefault(); $$('.tabs a').forEach(x => x.classList.toggle('on', x === a)); a.dataset.t === 's' ? showSites() : showClients(); });
  showSites();
  if ($('#rcvCl2')) $('#rcvCl2').onclick = () => DF.importOldReport(null);
  if ($('#addC')) { $('#addC').onclick = () => DF.clientDialog().then(r => r && DF.render()); $('#addS').onclick = () => DF.siteDialog().then(r => r && DF.render()); }
}, { nav: 'sites' });

DF.clientDialog = (c = {}) => new Promise(res => {
  const m = modal({ title: c.id ? 'Edit client' : 'New client', body: `<form class="stack" id="cf"><div class="msg"></div>${['name|Client / company name *', 'name_ar|Arabic name · الاسم بالعربية (filled in automatically)', 'contact_person|Contact person', 'phone|Phone', 'email|Email', 'address|Address'].map(x => { const [k, l] = x.split('|'); return `<div class="field"><label class="f">${l}</label><input class="inp" name="${k}" value="${esc(c[k] || '')}" ${k === 'name' ? 'required' : ''}></div>`; }).join('')}<button class="hidden" type="submit"></button></form>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="cfs">Save</button>`, onClose: () => res(null) });
  const f = $('#cf', m.el); $('#cfs', m.el).onclick = () => f.requestSubmit();
  if (DF.Arabic) { const ar = $('[name=name_ar]', f); ar.setAttribute('dir', 'rtl'); ar.classList.add('no-tr'); f.insertAdjacentHTML('beforeend', `<input type="hidden" name="name_ar_auto" value="${c.name_ar_auto ? 1 : 0}">`); DF.Arabic.pair($('[name=name]', f), ar, $('[name=name_ar_auto]', f)); }
  f.onsubmit = async e => { e.preventDefault(); const d = Object.fromEntries(new FormData(f)); try { const r = c.id ? await api('PUT', '/api/clients/' + c.id, d) : await api('POST', '/api/clients', d); await DF.loadRef(); toast('Client saved'); m.el.remove(); res(r.id || c.id); } catch (err) { msgBox($('.msg', f), err.message); } };
});
DF.siteDialog = (s = {}) => new Promise(res => {
  const m = modal({ title: s.id ? 'Edit site' : 'New site', body: `<form class="stack" id="sf"><div class="msg"></div>
    <div class="field"><label class="f">Site / project name *</label><input class="inp" name="name" value="${esc(s.name || '')}" required></div>
    <div class="field"><label class="f">Arabic name · اسم الموقع بالعربية <span class="xs muted">(filled in automatically – correct it if needed)</span></label><input class="inp no-tr" name="name_ar" dir="rtl" value="${esc(s.name_ar || '')}"><input type="hidden" name="name_ar_auto" value="${s.name_ar_auto ? 1 : 0}"></div>
    <div class="field"><label class="f">Client</label><div class="row nowrap"><select class="inp" name="client_id"><option value="">— none —</option>${S.clients.map(c => `<option value="${c.id}" ${c.id === s.client_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select><button type="button" class="btn" id="nc" title="New client">${ic('plus')}</button></div></div>
    <div class="field"><label class="f">Address / location</label><input class="inp" name="address" value="${esc(s.address || '')}"></div>
    <div class="field"><label class="f">City</label><input class="inp" name="city" value="${esc(s.city || 'Jeddah')}"></div>
    <div class="field"><label class="f">Notes</label><textarea class="inp" name="notes">${esc(s.notes || '')}</textarea></div><button class="hidden" type="submit"></button></form>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="sfs">Save site</button>`, onClose: () => res(null) });
  const f = $('#sf', m.el); $('#sfs', m.el).onclick = () => f.requestSubmit();
  if (DF.Arabic) DF.Arabic.pair($('[name=name]', f), $('[name=name_ar]', f), $('[name=name_ar_auto]', f));
  $('#nc', m.el).onclick = async () => { const id = await DF.clientDialog(); if (id) { const sel = $('[name=client_id]', f); sel.innerHTML = `<option value="">— none —</option>` + S.clients.map(c => `<option value="${c.id}" ${c.id === id ? 'selected' : ''}>${esc(c.name)}</option>`).join(''); } };
  f.onsubmit = async e => { e.preventDefault(); const d = Object.fromEntries(new FormData(f)); try { const r = s.id ? await api('PUT', '/api/sites/' + s.id, d) : await api('POST', '/api/sites', d); await DF.loadRef(); toast('Site saved'); m.el.remove(); res(r.id || s.id); } catch (err) { msgBox($('.msg', f), err.message); } };
});
DF.msgBox = msgBox; DF.bindForm = bindForm; DF.fld = fld;

// Type-ahead suggestions under a text box (works in the Android app, where <datalist> is unreliable)
DF.suggest = function (input, getList, onPick) {
  const box = document.createElement('div'); box.className = 'sugg hidden'; input.parentElement.style.position = 'relative'; input.after(box);
  input.setAttribute('autocomplete', 'off');
  const show = () => {
    const t = input.value.trim().toLowerCase();
    const items = [...new Set(getList().filter(Boolean))].filter(x => !t || x.toLowerCase().includes(t)).filter(x => x.toLowerCase() !== t).slice(0, 8);
    box.innerHTML = items.map(x => `<button type="button" class="no-tr">${esc(x)}</button>`).join('');
    box.classList.toggle('hidden', !items.length);
  };
  input.addEventListener('input', show); input.addEventListener('focus', show);
  input.addEventListener('blur', () => setTimeout(() => box.classList.add('hidden'), 180));
  box.addEventListener('mousedown', e => e.preventDefault());
  box.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; input.value = b.textContent; box.classList.add('hidden'); input.dispatchEvent(new Event('change', { bubbles: true })); onPick && onPick(b.textContent); });
};

// ------------------------------------------------------------------ installed app: how to work (alone / with the team)
DF.resetMode = () => { ['dfs_mode', 'dfs_server', 'dfs_token'].forEach(k => { try { localStorage.removeItem(k); } catch {} }); location.hash = '#/setup'; location.reload(); };
DF.modeScreen = function () {
  authPage('How will you use the app?', `<div class="stack">
    <button class="btn block lg mode-btn" id="mLocal">${ic('user')}<span><b>On this phone only</b><small>Your reports are saved on this phone. No internet needed.</small></span></button>
    <button class="btn block lg mode-btn" id="mCloud">${ic('wifi')}<span><b>Google cloud – email &amp; password</b><small>Free. Every technician signs in and works on the same reports from any phone.</small></span></button>
    <button class="btn block lg mode-btn" id="mTeam">${ic('users')}<span><b>Company team (server)</b><small>All technicians work on the same reports together. Needs the company server address.</small></span></button>
    <form id="srvF" class="stack hidden"><div class="msg"></div>${fld('server', 'Company server address', 'url', 'required placeholder="https://fsms.yourcompany.com" inputmode="url"')}
      <div class="small muted">Ask your administrator for this address.</div><button class="btn primary block lg" type="submit">Connect</button></form></div>`);
  $('#mLocal').onclick = () => { try { localStorage.setItem('dfs_mode', 'local'); } catch {} location.hash = '#/setup'; location.reload(); };
  $('#mCloud').onclick = () => { try { localStorage.setItem('dfs_mode', 'cloud'); } catch {} location.hash = '#/'; location.reload(); };
  $('#mTeam').onclick = () => { $('#srvF').classList.remove('hidden'); $('[name=server]').focus(); };
  bindForm($('#srvF'), async (d, msg) => {
    let u = d.server.trim().replace(/\/+$/, ''); if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    let ok = false; try { const r = await fetch(u + '/api/setup/status'); ok = r.ok; } catch {}
    if (!ok) throw new Error('Could not reach this server. Check the address and the internet connection.');
    localStorage.setItem('dfs_server', u); localStorage.setItem('dfs_mode', 'team'); location.hash = '#/login'; location.reload();
  });
};

// ------------------------------------------------------------------ joining an open report (team) instead of starting a second one
DF.findOpenReport = async function (site_id, type) {
  let open = []; try { open = await api('GET', `/api/reports/open?site_id=${site_id}&type=${type}`); } catch {}
  if (!open.length) return null;
  const r = open[0];
  return new Promise(res => {
    const m = modal({ title: 'This site already has an open report', body: `<p style="margin-top:0">${esc(DF.repNo(r))} · ${fmtDate(r.inspection_date)} · ${esc(r.created_by_name || '')}</p><p class="small muted">Join it so everyone works in the same report.</p>`,
      foot: `<button class="btn" id="jNew">Create a new report</button><button class="btn primary lg" id="jJoin">${ic('users')} Join this report</button>`, onClose: () => res(false) });
    $('#jJoin', m.el).onclick = () => { m.el.remove(); res(r); };
    $('#jNew', m.el).onclick = () => { m.el.remove(); res('new'); };
  });
};

// ------------------------------------------------------------------ monthly visit: repeat last report for a site
DF.repeatReport = async function (reportId, label) {
  return new Promise(res => {
    const m = modal({ title: 'Monthly visit', body: `<p style="margin-top:0">Copy <b>${esc(label || '')}</b> to a new report for today.</p>`,
      foot: `<div class="stack" style="width:100%"><button class="btn primary lg block" id="rKeep">${ic('copy')} <span>Keep last results – I only change what is different</span></button><button class="btn lg block" id="rClear">${ic('check')} <span>Clear results – I inspect everything again</span></button></div>`, onClose: () => res(null) });
    const go2 = async keep => { m.el.remove(); try { const rep = await api('POST', `/api/reports/${reportId}/repeat`, { keep_results: keep, inspection_date: today() }); toast(`Report ${rep.report_no} created`); go('/report/' + rep.id); res(rep); } catch (e) { toast(e.message, 'err'); res(null); } };
    $('#rKeep', m.el).onclick = () => go2(true); $('#rClear', m.el).onclick = () => go2(false);
  });
};
// ------------------------------------------------------------------ site checklist (master list per site)
DF.openChecklist = async function (siteId) {
  try {
    const site = S.sites.find(x => x.id === siteId) || {};
    if (site.checklist_id) return go('/report/' + site.checklist_id);
    const c = await api('GET', `/api/sites/${siteId}/checklist`); if (c.id) return go('/report/' + c.id);
    const fromLast = !!site.last_ppm_id;
    const m = modal({ title: 'Make the site checklist', foot: false, body: `<p style="margin-top:0" class="small">How should the checklist of <b class="no-tr">${esc(site.name || '')}</b> be made? You can change it any time.</p><div class="stack">
      <button class="btn primary lg block mode-btn" data-w="pdf">${ic('upload')}<span><b>From an old PDF report</b><small>Upload last month's report – equipment, numbers and locations are read automatically.</small></span></button>
      ${fromLast ? `<button class="btn lg block mode-btn" data-w="last">${ic('copy')}<span><b>From the latest report in the app</b><small>Copy the equipment of the last report made in this app.</small></span></button>` : ''}
      <button class="btn lg block mode-btn" data-w="empty">${ic('plus')}<span><b>Empty checklist</b><small>Add the sections and equipment yourself once.</small></span></button></div>` });
    $$('[data-w]', m.el).forEach(b => b.onclick = async () => { m.close(); const w = b.dataset.w;
      if (w === 'pdf') return DF.importOldReport(siteId);
      try { const r = await api('POST', `/api/sites/${siteId}/checklist`, w === 'last' ? {} : { empty: true }); toast('Site checklist created'); await DF.loadRef(true).catch(() => {}); go('/report/' + r.id); } catch (e) { toast(e.message, 'err'); } });
  } catch (e) { toast(e.message, 'err'); }
};
DF.startFromChecklist = async function (siteId) {
  const open = await DF.findOpenReport(siteId, 'ppm');
  if (open === false) return; if (open && open !== 'new') return go('/report/' + open.id);
  const how = DF.Team ? await DF.Team.askMode() : 'alone'; if (!how) return;
  try { const rep = await api('POST', `/api/sites/${siteId}/checklist/start`, { type: 'ppm', header: { inspection_date: today(), technician1: S.me.name }, ...(how === 'team' ? { team: { mode: 'none', members: [] } } : {}) }); toast(`Report ${rep.report_no} created`); go('/report/' + rep.id + (how === 'team' ? '?team=setup' : '')); }
  catch (e) { toast(e.message, 'err'); }
};
DF.saveAsChecklist = async function (rep) {
  if (!(await confirmDlg(`Save the equipment and sections of ${esc(DF.repNo(rep))} as the checklist of this site? Results are not copied. Next month's report will be made from it.`, { ok: 'Save as checklist', title: 'Site checklist' }))) return;
  try { await api('POST', `/api/sites/${rep.site_id}/checklist`, { from_report_id: rep.id }); await DF.loadRef(true).catch(() => {}); toast('Site checklist saved'); } catch (e) { toast(e.message, 'err'); }
};
// after a monthly report: if equipment was added or removed, offer to update the checklist
const eqSig = secs => JSON.stringify((secs || []).map(s => [s.template, s.unit || '', (s.rows || []).map(r => [r.code || '', r.location || '', r.floor || ''])]));
DF.offerChecklistUpdate = async function (rep) {
  try {
    const c = await api('GET', `/api/sites/${rep.site_id}/checklist`);
    if (!c.id) { if (await confirmDlg('Save this report\'s equipment as the site checklist? Next month the report is made from it in one tap.', { ok: 'Save as checklist', title: 'Site checklist' })) { await api('POST', `/api/sites/${rep.site_id}/checklist`, { from_report_id: rep.id }); await DF.loadRef(true).catch(() => {}); toast('Site checklist saved'); } return; }
    if (eqSig(c.sections) === eqSig(rep.sections)) return;
    if (await confirmDlg('The equipment in this report is different from the site checklist (added, removed or moved). Update the site checklist?', { ok: 'Update checklist', title: 'Site checklist' })) { await api('POST', `/api/sites/${rep.site_id}/checklist`, { from_report_id: rep.id }); toast('Site checklist updated'); }
  } catch {}
};
route('/monthly', async () => {
  await DF.loadRef();
  const list = [...S.sites].sort((a, b) => (b.last_ppm ? 1 : 0) - (a.last_ppm ? 1 : 0) || a.name.localeCompare(b.name));
  $('#page').innerHTML = `<div class="page-h"><div><h1>Monthly Visit</h1><div class="sub">Choose the site. The report is made from the site checklist – you only fill in the results.</div></div><button class="btn right" id="rcvCl">${ic('download')} <span>Receive shared checklist</span></button></div>
    ${DF.Team ? DF.Team.banner() : ''}<div class="search" style="margin-bottom:12px">${ic('search')}<input class="inp" id="mvq" placeholder="Search site · ابحث عن موقع"></div>
    <div class="mv-list">${list.map(s => { const [no, date, st] = (s.last_ppm || '').split('|'); return `<div class="card mv" data-n="${esc((s.name + ' ' + (s.client_name || '') + ' ' + (s.name_ar || '') + ' ' + (s.client_name_ar || '')).toLowerCase())}" data-id="${s.id}"><div class="mv-h"><div class="grow"><b class="no-tr">${esc(s.name)}</b>${s.name_ar ? ` <span class="small no-tr" dir="rtl">(${esc(s.name_ar)})</span>` : ''}${s.team ? ' <span class="badge approved xs">Team</span>' : ''}<div class="small muted no-tr">${esc(DF.Arabic ? DF.Arabic.both(s.client_name || '', s.client_name_ar || '') : s.client_name || '')}</div>
      <div class="small">${no ? `<span>Last report</span>: ${esc(no)} · ${fmtDate(date)}` : '<span class="muted">No report yet</span>'}</div></div></div>
      <div class="small">${s.checklist_id ? `<span class="badge active">${ic('tpl')} <span>Checklist ready</span></span>` : '<span class="muted">No checklist yet</span>'}</div></div></div>
      ${s.checklist_id ? `<button class="btn primary lg block" data-start="${s.id}">${ic('copy')} <span>Start this month's report</span></button>
        <div class="row" style="margin-top:8px"><button class="btn grow" data-cl="${s.id}">${ic('edit')} <span>Edit checklist</span></button>${no ? `<button class="btn grow" data-site="${s.id}" data-last="${s.last_ppm_id || ''}" data-no="${esc(no)}">${ic('copy')} <span>Copy last report</span></button>` : ''}</div>`
      : `<button class="btn navy lg block" data-cl="${s.id}">${ic('tpl')} <span>Make the site checklist</span></button>
        <button class="btn block" style="margin-top:8px" data-site="${s.id}" data-last="${s.last_ppm_id || ''}" data-no="${esc(no || '')}">${ic(no ? 'copy' : 'plus')} <span>${no ? 'Copy last report' : 'Start first inspection'}</span></button>`}</div>`; }).join('') || `<div class="card empty">${ic('site')}<div>No sites yet.</div><a class="btn primary" href="#/sites">Add a site</a></div>`}</div>`;
  $$('[data-start]').forEach(b => b.onclick = () => DF.startFromChecklist(+b.dataset.start));
  $('#rcvCl').onclick = () => DF.importOldReport(null);
  $$('[data-cl]').forEach(b => b.onclick = () => DF.openChecklist(+b.dataset.cl));
  $('#mvq').oninput = e => { const t = e.target.value; $$('.mv').forEach(c => { const st = S.sites.find(x => x.id === +c.dataset.id) || {}; c.style.display = !t.trim() || (DF.Arabic ? DF.Arabic.score(t, st.name, st.name_ar, st.client_name, st.client_name_ar) : c.dataset.n.includes(t.toLowerCase())) ? '' : 'none'; }); };
  $$('[data-site]').forEach(b => b.onclick = async () => {
    const open = await DF.findOpenReport(b.dataset.site, 'ppm');
    if (open && open !== 'new') return go('/report/' + open.id);
    if (open === false) return;
    if (b.dataset.last) DF.repeatReport(b.dataset.last, b.dataset.no); else go('/new/ppm?site_id=' + b.dataset.site);
  });
}, { nav: 'dashboard', perm: ['reports.create'] });
// ------------------------------------------------------------------ Google cloud (Firebase): sign in with email + password
DF.parseFbConfig = function (txt) {
  txt = (txt || '').trim(); if (!txt) return null;
  try { const j = JSON.parse(txt.startsWith('DFFB:') ? atob(txt.slice(5)) : txt); if (j.apiKey && j.projectId) return j; } catch {}
  const o = {}; txt.replace(/(\w+)\s*:\s*["']([^"']+)["']/g, (_, k, v) => { o[k] = v; });
  return o.apiKey && o.projectId ? { apiKey: o.apiKey, authDomain: o.authDomain || o.projectId + '.firebaseapp.com', projectId: o.projectId, storageBucket: o.storageBucket || '', messagingSenderId: o.messagingSenderId || '', appId: o.appId || '' } : null;
};
DF.shareCloudConfig = async function () {
  const code = 'DFFB:' + btoa(JSON.stringify(DF.Cloud.config()));
  const text = `Diamond Falcon Fire Safety – cloud settings. Open the app, choose "Google cloud", tap "Paste settings" and paste this:\n\n${code}`;
  if (navigator.share) { try { await navigator.share({ text }); return; } catch {} }
  try { await navigator.clipboard.writeText(text); toast('Settings copied. Paste them in WhatsApp.'); } catch { modal({ title: 'Cloud settings', body: `<textarea class="inp no-tr" rows="6" readonly>${esc(text)}</textarea>` }); }
};
DF.cloudLogin = function (why) {
  if (window.DF_OPEN) return openLogin(why);
  const cfg = DF.Cloud.config();
  const cfgForm = `<form id="cfgF" class="stack ${cfg ? 'hidden' : ''}"><div class="msg"></div>
      <div class="alert info">${cfg ? 'Paste new settings to change the cloud database.' : 'One-time step: paste the cloud settings your administrator sent you.'}</div>
      <div class="field"><label class="f">Cloud settings</label><textarea class="inp no-tr" name="cfg" rows="5" required placeholder="DFFB:…  or  const firebaseConfig = { apiKey: … }" dir="ltr"></textarea></div>
      <button class="btn primary block lg" type="submit">Save settings</button></form>`;
  authPage('Sign in', `${why ? `<div class="alert err">${esc(why)}</div>` : ''}${cfgForm}
    <form id="liF" class="stack ${cfg ? '' : 'hidden'}"><div class="msg"></div>
      ${fld('email', 'Email', 'email', 'required autocomplete="username" inputmode="email" dir="ltr"')}${fld('password', 'Password', 'password', 'required autocomplete="current-password" dir="ltr"')}
      <button class="btn primary block lg" type="submit">${ic('user')} Sign in</button>
      <div class="row" style="justify-content:space-between"><a href="#" id="fgt" class="small">Forgot password?</a><a href="#" id="chgCfg" class="small muted">Cloud settings</a></div>
      <div class="small muted">New technician? Ask your administrator to add you, then sign in with the email and password they give you. The first person to sign in becomes the administrator.</div></form>
    <div class="center" style="margin-top:14px"><a href="#" id="chgMode" class="small muted">Change how the app works</a></div>`);
  bindForm($('#cfgF'), async (d) => {
    const c = DF.parseFbConfig(d.cfg); if (!c) throw new Error('These settings are not correct. Copy them again from the administrator.');
    localStorage.setItem('dfs_fb', JSON.stringify(c)); location.reload();
  });
  bindForm($('#liF'), async (d) => {
    try { await DF.Cloud.signIn(d.email, d.password); }
    catch (e) { const c = e.code || ''; throw new Error(/invalid-credential|wrong-password|user-not-found|invalid-email/.test(c) ? 'Wrong email or password' : /network/.test(c) ? 'No internet connection. Connect to the internet to sign in the first time.' : /too-many/.test(c) ? 'Too many tries. Wait a few minutes and try again.' : (e.message || 'Could not sign in')); }
    location.hash = '#/dashboard'; location.reload();
  });
  $('#fgt').onclick = async e => { e.preventDefault(); const em = $('[name=email]').value.trim(); if (!em) return toast('Type your email first', 'warn');
    try { await DF.Cloud.resetPassword(em); toast('A password reset email was sent to ' + em, 'ok', 5000); } catch (er) { toast(er.message, 'bad'); } };
  $('#chgCfg').onclick = e => { e.preventDefault(); $('#cfgF').classList.toggle('hidden'); };
  $('#chgMode').onclick = e => { e.preventDefault(); try { localStorage.removeItem('dfs_mode'); } catch {} location.hash = '#/setup'; location.reload(); };
};

// Phones that used the earlier app (data on the phone only): offer once to add those reports to the new account
async function offerPhoneMove() {
  const key = 'dfs_moved_' + S.me.id; try { if (localStorage.getItem(key)) return; } catch { return; }
  let old = null; try { old = await DF.Local.oldPhoneData(); } catch {}
  if (!old) { try { localStorage.setItem(key, 'none'); } catch {} return; }
  const m = modal({ title: 'Reports on this phone', body: `<p style="margin:0">This phone has ${old.reports} report${old.reports > 1 ? 's' : ''} from the earlier app. Add them, with their sites and checklists, to your account? Nothing on the phone is deleted.</p>`,
    foot: `<button class="btn" id="pmLater">Not now</button><button class="btn primary" id="pmGo">${ic('upload')} <span>Add to my account</span></button>` });
  $('#pmLater', m.el).onclick = () => { try { localStorage.setItem(key, 'later'); } catch {} m.close(); };
  $('#pmGo', m.el).onclick = async () => { const b = $('#pmGo', m.el); b.disabled = true; b.querySelector('span').textContent = 'Adding…';
    try { await DF.Local.importAll(old.data); localStorage.setItem(key, 'done'); m.close(); toast('Your phone reports were added to your account', 'ok', 5000); setTimeout(() => location.reload(), 1200); }
    catch (e) { b.disabled = false; b.querySelector('span').textContent = 'Add to my account'; toast(e.message, 'err', 6000); } };
}

// Open website: sign in, or create your own account (each account has its own workspace)
function openLogin(why) {
  const tab = (/signup|register/.test(location.hash) ? 'up' : 'in');
  authPage('Diamond Falcon Fire Management', `${why ? `<div class="alert err">${esc(why)}</div>` : ''}
    <div class="seg-tabs row" style="gap:6px;margin-bottom:12px"><button class="btn grow ${tab === 'in' ? 'primary' : ''}" id="tIn" type="button">${ic('user')} Sign in</button><button class="btn grow ${tab === 'up' ? 'primary' : ''}" id="tUp" type="button">${ic('plus')} Create account</button></div>
    <form id="liF" class="stack ${tab === 'in' ? '' : 'hidden'}"><div class="msg"></div>
      ${fld('email', 'Email', 'email', 'required autocomplete="username" inputmode="email" dir="ltr"')}${fld('password', 'Password', 'password', 'required autocomplete="current-password" dir="ltr"')}
      <button class="btn primary block lg" type="submit">${ic('user')} Sign in</button>
      <a href="#" id="fgt" class="small">Forgot password?</a></form>
    <form id="suF" class="stack ${tab === 'up' ? '' : 'hidden'}"><div class="msg"></div>
      <div class="alert info">Create your free account. Your reports, sites and checklists are saved online in your own account – you can open them from any phone or computer.</div>
      ${fld('name', 'Your full name', 'text', 'required autocomplete="name"')}${fld('email', 'Email', 'email', 'required autocomplete="username" inputmode="email" dir="ltr"')}
      ${fld('password', 'Password (at least 8 characters, letters and numbers)', 'password', 'required minlength="8" autocomplete="new-password" dir="ltr"')}${fld('password2', 'Confirm password', 'password', 'required minlength="8" autocomplete="new-password" dir="ltr"')}
      <button class="btn primary block lg" type="submit">${ic('plus')} Create my account</button></form>
    <div class="row no-tr" style="justify-content:center;gap:8px;margin-top:14px"><button class="btn sm" type="button" data-lang="en">English</button><button class="btn sm" type="button" data-lang="ar">العربية</button></div>
    ${DF.native() ? '' : `<a class="btn block" href="download/" style="margin-top:12px">${ic('download')} Download the app (Android / iPhone)</a>`}`);
  $$('[data-lang]').forEach(b => b.onclick = () => { try { localStorage.setItem('dfs_lang', b.dataset.lang); localStorage.setItem('dfs_lang_chosen', '1'); } catch {} location.reload(); });
  const show = up => { $('#liF').classList.toggle('hidden', up); $('#suF').classList.toggle('hidden', !up); $('#tIn').classList.toggle('primary', !up); $('#tUp').classList.toggle('primary', up); };
  $('#tIn').onclick = () => show(false); $('#tUp').onclick = () => show(true);
  const why2 = e => { const c = e.code || ''; return /invalid-credential|wrong-password|user-not-found|invalid-login/.test(c) ? 'Wrong email or password' : /email-already-in-use/.test(c) ? 'This email already has an account – use Sign in' : /invalid-email/.test(c) ? 'Please type a correct email address' : /weak-password/.test(c) ? 'The password must have at least 6 characters' : /network/.test(c) ? 'No internet connection' : /too-many/.test(c) ? 'Too many tries – wait a few minutes and try again' : /operation-not-allowed|admin-restricted/.test(c) ? 'New accounts are switched off. In the Firebase console open Authentication → Sign-in method and enable Email/Password.' : (e.message || String(e)); };
  const OTP = !!window.DF_OTP_URL;
  const otpErr = r => ({ wrong_password: 'Wrong email or password', too_many: 'Too many tries – wait a few minutes and try again', disabled: 'This account has been switched off', expired: 'The code has expired – tap “Send a new code”', missing: 'Type your email and password' })[r.error] || (r.error === 'wrong_code' ? `Wrong code – ${r.left} tr${r.left === 1 ? 'y' : 'ies'} left` : 'Could not sign in – please try again');
  // step 2: the 6-digit code from the email
  const codeStep = (email, password, first) => {
    const box = $('.auth .body') || $('#liF').parentElement;
    const draw = r => {
      box.innerHTML = `<div class="stack"><div class="alert info">We sent a 6-digit code to <b class="no-tr" dir="ltr">${esc(r.to || email)}</b>. Check the inbox (and spam). The code works for ${r.minutes || 10} minutes.</div>
        <form id="cdF" class="stack"><div class="msg"></div>${fld('code', 'Code from the email', 'text', 'required inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" dir="ltr" style="font-size:26px;letter-spacing:10px;text-align:center"')}
        <button class="btn primary block lg" type="submit">${ic('check')} Confirm and sign in</button></form>
        <div class="row" style="justify-content:space-between"><a href="#" id="cdNew" class="small">Send a new code</a><a href="#" id="cdBack" class="small">Use another account</a></div></div>`;
      setTimeout(() => { const c = $('#cdF [name=code]'); if (c) c.focus(); }, 50);
      let ticket = r.ticket;
      bindForm($('#cdF'), async d => {
        const v = await DF.Cloud.otp('verify', { ticket, code: d.code });
        if (!v.ok) throw new Error(otpErr(v));
        await DF.Cloud.signInWithPass(v.token); location.hash = '#/dashboard'; location.reload();
      });
      $('#cdNew').onclick = async e => { e.preventDefault(); try { const n = await DF.Cloud.otp('start', { email, password, lang: window.DF_LANG || 'en' }); if (!n.ok) return toast(otpErr(n), 'bad'); ticket = n.ticket; toast('A new code was sent', 'ok'); } catch (er) { toast(er.message, 'bad'); } };
      $('#cdBack').onclick = e => { e.preventDefault(); location.reload(); };
    };
    draw(first);
  };
  const startCode = async (email, password) => {
    let r; try { r = await DF.Cloud.otp('start', { email: email.trim(), password, lang: window.DF_LANG || 'en' }); } catch (e) { throw new Error(why2(e)); }
    if (!r.ok) throw new Error(otpErr(r));
    codeStep(email.trim(), password, r);
  };
  bindForm($('#liF'), async d => {
    if (OTP) return startCode(d.email, d.password);
    try { await DF.Cloud.signIn(d.email, d.password); } catch (e) { throw new Error(why2(e)); } location.hash = '#/dashboard'; location.reload(); });
  bindForm($('#suF'), async d => {
    if (!String(d.name || '').trim()) throw new Error('Please type your name');
    if (d.password !== d.password2) throw new Error('The two passwords are not the same');
    if (String(d.password).length < 8 || !/[A-Za-z]/.test(d.password) || !/[0-9]/.test(d.password)) throw new Error('The password must have at least 8 characters with letters and numbers');
    try { await DF.Cloud.signUp(d.name, d.email, d.password); } catch (e) { throw new Error(why2(e)); }
    if (OTP) { await DF.Cloud.signOut(); return startCode(d.email, d.password); } // the first code also proves the email is real
    location.hash = '#/dashboard'; location.reload();
  });
  $('#fgt').onclick = async e => { e.preventDefault(); const em = $('#liF [name=email]').value.trim(); if (!em) return toast('Type your email first', 'warn');
    try { await DF.Cloud.resetPassword(em); toast('A password reset email was sent to ' + em, 'ok', 6000); } catch (er) { toast(why2(er), 'bad'); } };
}

})();
