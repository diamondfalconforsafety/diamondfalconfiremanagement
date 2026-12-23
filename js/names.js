/* Diamond Falcon Fire Management — 3.14 English + Arabic names, search and suggestions.
   Every site and client has an English and an Arabic name. Only the English name is typed: the Arabic is filled in
   automatically and free – (1) a correction someone in the team already made, (2) a fire-safety dictionary on the phone
   (works with no internet), (3) Google's free translation through the company's own Google helper (the email-code helper).
   Search finds sites, clients and reports by English or Arabic name, part of the name or a small spelling mistake. */
(function () {
'use strict';
const DF = window.DF; if (!DF) return;
const { esc, $, $$, ic, toast, modal, fmtDate, state: S } = DF;
const L = (en, ar) => window.DF_LANG !== 'en' ? ar : en;
const AR_RE = /[\u0600-\u06FF]/;

// ------------------------------------------------------------------ the dictionary (common words in site / client names)
const WORDS = {
  hotel: 'فندق', hotels: 'فنادق', resort: 'منتجع', suites: 'أجنحة', apartments: 'شقق', apartment: 'شقة', residence: 'سكن', residences: 'مساكن', residential: 'سكني', compound: 'مجمع سكني', complex: 'مجمع', villa: 'فيلا', villas: 'فلل', tower: 'برج', towers: 'أبراج',
  building: 'مبنى', buildings: 'مباني', bldg: 'مبنى', block: 'مبنى', wing: 'جناح', warehouse: 'مستودع', warehouses: 'مستودعات', store: 'مخزن', stores: 'مخازن', factory: 'مصنع', plant: 'مصنع', workshop: 'ورشة', office: 'مكتب', offices: 'مكاتب',
  hospital: 'مستشفى', clinic: 'عيادة', clinics: 'عيادات', medical: 'طبي', center: 'مركز', centre: 'مركز', school: 'مدرسة', schools: 'مدارس', university: 'جامعة', college: 'كلية', institute: 'معهد', academy: 'أكاديمية',
  mall: 'مول', market: 'سوق', mosque: 'مسجد', masjid: 'مسجد', restaurant: 'مطعم', kitchen: 'مطبخ', bank: 'بنك', branch: 'فرع', head: 'رئيسي', main: 'الرئيسي', new: 'الجديد', old: 'القديم', gate: 'بوابة', park: 'منتزه', parking: 'موقف سيارات',
  company: 'شركة', co: 'شركة', est: 'مؤسسة', establishment: 'مؤسسة', group: 'مجموعة', holding: 'القابضة', trading: 'للتجارة', contracting: 'للمقاولات', industries: 'للصناعات', industrial: 'الصناعية', factories: 'مصانع', steel: 'للصلب', food: 'للأغذية', foods: 'للأغذية',
  services: 'للخدمات', service: 'خدمات', safety: 'للسلامة', security: 'للأمن', farm: 'مزرعة', farms: 'مزارع', farming: 'الزراعية', division: 'قسم', department: 'إدارة', ministry: 'وزارة', authority: 'هيئة', municipality: 'أمانة', city: 'مدينة', district: 'حي', street: 'شارع', road: 'طريق',
  north: 'الشمالي', south: 'الجنوبي', east: 'الشرقي', west: 'الغربي', international: 'الدولي', national: 'الوطني', saudi: 'السعودية', arabia: 'العربية', arabian: 'العربية', gulf: 'الخليج', red: 'الأحمر', sea: 'البحر', corniche: 'الكورنيش', airport: 'المطار', port: 'الميناء', station: 'محطة',
  jeddah: 'جدة', makkah: 'مكة', mecca: 'مكة', madinah: 'المدينة', medina: 'المدينة', riyadh: 'الرياض', dammam: 'الدمام', khobar: 'الخبر', taif: 'الطائف', yanbu: 'ينبع', rabigh: 'رابغ', jubail: 'الجبيل', tabuk: 'تبوك', abha: 'أبها',
  al: 'ال', and: 'و', of: '', the: '',
};
// letters for names the dictionary does not know (a fair first try; the team corrects it once and the app remembers)
const LETTERS = [['sh', 'ش'], ['ch', 'تش'], ['kh', 'خ'], ['gh', 'غ'], ['th', 'ث'], ['dh', 'ذ'], ['ph', 'ف'], ['oo', 'و'], ['ee', 'ي'], ['ou', 'و'], ['ai', 'اي'], ['ay', 'اي'], ['ei', 'اي'], ['ie', 'ي'], ['qu', 'كو'],
  ['a', 'ا'], ['b', 'ب'], ['c', 'ك'], ['d', 'د'], ['e', 'ي'], ['f', 'ف'], ['g', 'ج'], ['h', 'ه'], ['i', 'ي'], ['j', 'ج'], ['k', 'ك'], ['l', 'ل'], ['m', 'م'], ['n', 'ن'], ['o', 'و'], ['p', 'ب'], ['q', 'ق'], ['r', 'ر'], ['s', 'س'], ['t', 'ت'], ['u', 'و'], ['v', 'ف'], ['w', 'و'], ['x', 'كس'], ['y', 'ي'], ['z', 'ز']];
function spell(w) {
  w = w.toLowerCase(); let out = ''; let i = 0;
  while (i < w.length) { const two = w.slice(i, i + 2); const p = LETTERS.find(([k]) => k.length === 2 && k === two); if (p) { out += p[1]; i += 2; continue; }
    const ch = w[i]; if (/\d/.test(ch)) { out += ch; i++; continue; } const q = LETTERS.find(([k]) => k === ch);
    // short vowels inside a word are mostly not written in Arabic
    if (q && /[aeiou]/.test(ch) && i > 0 && i < w.length - 1 && !/[aeiou]/.test(w[i - 1]) && !/[aeiou]/.test(w[i + 1]) && ch !== 'o' && ch !== 'u' && ch !== 'i') { i++; continue; }
    out += q ? q[1] : ''; i++; }
  return out;
}
const keyOf = s => String(s || '').toLowerCase().replace(/^al[\s-]+/, 'al ').replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
// offline: dictionary words translated, other words spelled; adjectives after a noun follow it (Main Building → المبنى الرئيسي)
function offline(en) {
  const words = String(en || '').trim().split(/[\s/]+/).filter(Boolean); if (!words.length) return '';
  const parts = []; let known = 0;
  for (let i = 0; i < words.length; i++) {
    const raw = words[i]; const w = raw.toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (/^al-/.test(w)) { parts.push('ال' + spell(w.slice(3))); continue; }
    if (w === 'al' && words[i + 1]) { const nx = words[++i].toLowerCase().replace(/[^a-z0-9]/g, ''); parts.push('ال' + (WORDS[nx] && !/^ال/.test(WORDS[nx]) ? WORDS[nx] : spell(nx))); continue; }
    if (WORDS[w] !== undefined) { known++; if (WORDS[w]) parts.push(WORDS[w]); continue; }
    if (/^\d+$/.test(w)) { parts.push(w); continue; }
    parts.push(spell(w));
  }
  // Arabic word order for "X Hotel / X Building / X Mall …": the kind of place comes first (فندق شيراتون)
  const KIND = ['فندق', 'مبنى', 'برج', 'مستودع', 'مستشفى', 'مول', 'مصنع', 'مجمع', 'مدرسة', 'جامعة', 'مسجد', 'مركز', 'سوق', 'فيلا', 'شركة', 'مؤسسة', 'مجموعة', 'مكتب', 'مطعم', 'عيادة', 'منتجع', 'سكن', 'مزرعة', 'محطة', 'بنك', 'فرع', 'جناح', 'ورشة', 'مخزن', 'مجمع سكني'];
  const k = parts.findIndex(p => KIND.includes(p)); if (k > 0) { const kind = parts.splice(k, 1)[0]; parts.unshift(kind); }
  return { ar: parts.join(' ').replace(/\s+/g, ' ').trim(), known };
}
// online: Google's free translation in the company's Google helper (no AI, nothing to pay)
async function viaHelper(list) {
  if (!window.DF_OTP_URL || !navigator.onLine || !DF.Cloud || !DF.Cloud.otp) return null;
  try { const u = firebase.auth().currentUser; if (!u) return null; const token = await u.getIdToken();
    const r = await Promise.race([DF.Cloud.otp('translate', { idToken: token, texts: list }), new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 9000))]);
    return r && r.ok && Array.isArray(r.ar) ? r.ar : null; } catch (e) { console.warn('translate', e); return null; }
}
const memo = new Map();
const AR = DF.Arabic = {
  offline: en => offline(en).ar || '',
  key: keyOf,
  // Arabic for one or more English names: team correction → helper (Google) → dictionary. Returns [{ ar, src }]
  async auto(names) {
    const list = [].concat(names); const out = list.map(() => null); const need = [];
    for (let i = 0; i < list.length; i++) { const en = String(list[i] || '').trim(); if (!en || AR_RE.test(en)) { out[i] = { ar: AR_RE.test(en) ? en : '', src: 'typed' }; continue; }
      const k = keyOf(en); if (memo.has(k)) { out[i] = memo.get(k); continue; }
      let t = null; if (DF.Cloud && DF.Cloud.tAccess && DF.Cloud.team) t = await DF.Cloud.team.names(k.replace(/\s+/g, '_').slice(0, 120)); else { try { t = JSON.parse(localStorage.getItem('dfs_ar_' + k) || 'null'); } catch {} }
      if (t && t.ar) { out[i] = { ar: t.ar, src: 'team' }; memo.set(k, out[i]); continue; }
      need.push(i); }
    if (need.length) {
      const g = await viaHelper(need.map(i => list[i]));
      need.forEach((i, j) => { const off = offline(list[i]); const google = g && g[j] && AR_RE.test(g[j]) ? g[j] : '';
        // keep the dictionary's words when Google spelled a common word, otherwise Google's version
        out[i] = google ? { ar: google, src: 'google' } : { ar: off.ar, src: 'dictionary' }; if (google) memo.set(keyOf(list[i]), out[i]); });
    }
    return out;
  },
  // a person corrected the Arabic: remembered for the whole team (or this phone without team access)
  async remember(en, ar) { const k = keyOf(en); if (!k || !ar) return; memo.set(k, { ar, src: 'team' });
    if (DF.Cloud && DF.Cloud.tAccess && DF.Cloud.team) await DF.Cloud.team.saveName(k.replace(/\s+/g, '_').slice(0, 120), { en, ar, by: DF.Cloud.me().name, at: new Date().toISOString() });
    else try { localStorage.setItem('dfs_ar_' + k, JSON.stringify({ ar })); } catch {} },
  // "English (Arabic)"
  both: (en, ar) => en && ar && ar !== en ? `${en} (${ar})` : (en || ar || ''),
};
// the Arabic box next to an English name box: filled automatically, marked "Auto" until changed
AR.pair = function (enInput, arInput, autoFlag) {
  let typedByHand = !!(arInput.value && !(autoFlag && autoFlag.value === '1'));
  const mark = on => { arInput.classList.toggle('ar-auto', on); if (autoFlag) autoFlag.value = on ? '1' : '0'; };
  mark(!!arInput.value && !typedByHand);
  const fill = DF.debounce(async () => { if (typedByHand) return; const en = enInput.value.trim(); if (!en) { arInput.value = ''; mark(false); return; }
    arInput.value = AR.offline(en); mark(true); const [r] = await AR.auto([en]); if (!typedByHand && enInput.value.trim() === en && r && r.ar) { arInput.value = r.ar; mark(true); } }, 450);
  enInput.addEventListener('input', fill);
  arInput.addEventListener('input', () => { typedByHand = !!arInput.value.trim(); mark(false); });
  arInput.addEventListener('change', () => { if (arInput.value.trim() && enInput.value.trim()) AR.remember(enInput.value.trim(), arInput.value.trim()).catch(() => {}); });
  if (!arInput.value && enInput.value) fill();
};

// ------------------------------------------------------------------ search: English, Arabic, part of the name, small spelling mistakes
const norm = s => String(s || '').toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\bal[-\s]?/g, '').replace(/^ال|\sال/g, ' ').replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
function lev(a, b) { if (Math.abs(a.length - b.length) > 2) return 9; const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; }
// score of a text for a query: 0 = no match; whole-word prefix and spelling mistakes count
AR.score = function (q, ...texts) {
  const qn = norm(q); if (!qn) return 1; const qw = qn.split(' '); let best = 0;
  for (const t of texts) { const tn = norm(t); if (!tn) continue; if (tn.includes(qn)) { best = Math.max(best, tn.startsWith(qn) ? 100 : 80); continue; }
    const tw = tn.split(' '); let all = true, sc = 0;
    for (const w of qw) { const hit = tw.some(x => x.startsWith(w)) ? 3 : w.length >= 4 && tw.some(x => lev(w, x.slice(0, Math.max(w.length, x.length))) <= (w.length >= 7 ? 2 : 1)) ? 2 : 0; if (!hit) { all = false; break; } sc += hit; }
    if (all) best = Math.max(best, 40 + sc); }
  return best;
};
// the suggestion list under a text box shows "English (Arabic)" and finds Arabic, parts and small mistakes too
DF.suggest = function (input, getList, onPick) {
  const box = document.createElement('div'); box.className = 'sugg hidden'; input.parentElement.style.position = 'relative'; input.after(box);
  input.setAttribute('autocomplete', 'off');
  const arOf = name => { const k = String(name || '').trim().toLowerCase(); const x = (S.sites || []).find(s => (s.name || '').toLowerCase() === k) || (S.clients || []).find(c => (c.name || '').toLowerCase() === k); return x ? x.name_ar || '' : ''; };
  const show = () => {
    const t = input.value.trim();
    const items = [...new Set(getList().filter(Boolean))].map(x => ({ x, ar: arOf(x), s: t ? AR.score(t, x, arOf(x)) : 1 })).filter(o => o.s > 0 && o.x.toLowerCase() !== t.toLowerCase()).sort((a, b) => b.s - a.s).slice(0, 8);
    box.innerHTML = items.map(o => `<button type="button" class="no-tr" data-v="${esc(o.x)}">${esc(o.x)}${o.ar ? ` <span class="sg-ar" dir="rtl">(${esc(o.ar)})</span>` : ''}</button>`).join('');
    box.classList.toggle('hidden', !items.length);
  };
  input.addEventListener('input', show); input.addEventListener('focus', show);
  input.addEventListener('blur', () => setTimeout(() => box.classList.add('hidden'), 180));
  box.addEventListener('mousedown', e => e.preventDefault());
  box.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; input.value = b.dataset.v; box.classList.add('hidden'); input.dispatchEvent(new Event('change', { bubbles: true })); onPick && onPick(b.dataset.v); });
};

// ------------------------------------------------------------------ search page (top bar button on every screen)
DF.route('/search', async ({ params }) => {
  DF.shell('search'); await DF.loadRef().catch(() => {});
  const q0 = params.get('q') || '';
  $('#page').innerHTML = `<div class="page-h"><div><h1>${L('Search', 'بحث')}</h1><div class="sub">${L('Sites, clients and reports – English or Arabic, part of the name, small spelling mistakes are fine', 'المواقع والعملاء والتقارير – بالإنجليزية أو العربية، جزء من الاسم، الأخطاء الإملائية البسيطة مقبولة')}</div></div></div>
    <div class="search" style="margin-bottom:12px">${ic('search')}<input class="inp" id="gq" value="${esc(q0)}" placeholder="${L('Type a name – e.g. sheraton / شيراتون', 'اكتب اسماً – مثل sheraton / شيراتون')}" autofocus></div><div id="gr"></div>`;
  let reps = []; try { reps = (await DF.api('GET', '/api/reports?limit=400')).rows || []; } catch {}
  const draw = () => { const q = $('#gq').value.trim();
    if (!q) { $('#gr').innerHTML = `<div class="empty">${ic('search')}<div>${L('Type at least one letter', 'اكتب حرفاً واحداً على الأقل')}</div></div>`; return; }
    const sites = S.sites.map(s => ({ s, sc: AR.score(q, s.name, s.name_ar, s.client_name, s.client_name_ar) })).filter(x => x.sc).sort((a, b) => b.sc - a.sc).slice(0, 15);
    const clients = S.clients.map(c => ({ c, sc: AR.score(q, c.name, c.name_ar) })).filter(x => x.sc).sort((a, b) => b.sc - a.sc).slice(0, 10);
    const rs = reps.map(r => ({ r, sc: AR.score(q, DF.repNo(r), r.report_no, r.site_name, r.client_name, (S.sites.find(s => s.id === r.site_id) || {}).name_ar) })).filter(x => x.sc).sort((a, b) => b.sc - a.sc).slice(0, 15);
    const sec = (t, html) => html ? `<h3 class="nt-h">${t}</h3><div class="card" style="margin-bottom:12px"><div class="card-b flush">${html}</div></div>` : '';
    $('#gr').innerHTML = (sec(L('Sites', 'المواقع'), sites.map(({ s }) => `<div class="list-item" data-site="${s.id}"><span class="badge ${s.team ? 'approved' : ''}">${s.team ? L('Team', 'فريق') : L('Mine', 'خاص')}</span><div class="grow" style="min-width:0"><b class="no-tr">${esc(AR.both(s.name, s.name_ar))}</b><div class="xs muted no-tr">${esc(AR.both(s.client_name || '', s.client_name_ar || ''))}${s.checklist_id ? ' · ' + L('checklist ready', 'القائمة جاهزة') : ''}</div></div>${ic('back', 'ic flipx')}</div>`).join(''))
      + sec(L('Clients', 'العملاء'), clients.map(({ c }) => `<div class="list-item" data-cli="${c.id}"><div class="grow" style="min-width:0"><b class="no-tr">${esc(AR.both(c.name, c.name_ar))}</b><div class="xs muted">${c.site_count || 0} ${L('site(s)', 'موقع')}</div></div></div>`).join(''))
      + sec(L('Reports', 'التقارير'), rs.map(({ r }) => `<div class="list-item" data-rep="${r.id}"><span class="badge ${DF.stCls(r)}">${DF.stLbl(r)}</span><div class="grow" style="min-width:0"><b class="no-tr">${esc(DF.repNo(r))}</b><div class="xs muted no-tr">${esc(r.site_name || '')} · ${fmtDate(r.inspection_date)}</div></div></div>`).join('')))
      || `<div class="empty">${ic('search')}<div>${L('Nothing found', 'لا توجد نتائج')}</div></div>`;
    $$('[data-site]').forEach(el => el.onclick = () => { const s = S.sites.find(x => x.id === +el.dataset.site); if (s && s.checklist_id) DF.go('/report/' + s.checklist_id); else DF.go('/monthly'); });
    $$('[data-cli]').forEach(el => el.onclick = () => DF.go('/sites'));
    $$('[data-rep]').forEach(el => el.onclick = () => DF.go('/report/' + el.dataset.rep));
    try { history.replaceState(null, '', '#/search?q=' + encodeURIComponent(q)); } catch {} };
  $('#gq').oninput = DF.debounce(draw, 150); draw();
}, { nav: 'search' });
})();
