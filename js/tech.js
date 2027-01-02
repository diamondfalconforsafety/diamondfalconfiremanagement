/* Diamond Falcon FSMS — Technical Report (diagnosis test, findings and recommendations).
   One report per system kind (fire alarm OR fire pumps – never mixed). Data lives in one section (mode 'technical'):
   sec.tech = details, equipment, instruments, notifications, items OK, items not tested, access, impairment, texts
   sec.findings = [{ k, equip, read, unit, faults, other, cls, remedy, causes, cause_other, ana, rec, ref (+ _m = typed by hand), closed_by, closed_on, retest }]
   Photos are normal report attachments (row_key 'tf-<finding key>' for a finding, 'tech-site' for site photos). */
(function () {
'use strict';
const { api, esc, $, $$, uid, ic, toast, modal, confirmDlg, fmtDate, state: S } = DF;
const CLASSES = ['Impairment', 'Critical', 'Major', 'Minor'];
const CORR = { Impairment: 'Immediately', Critical: 'Within 30 days', Major: 'During repair works', Minor: 'Next maintenance' };
const CLS_AR = { Impairment: 'تعطل النظام', Critical: 'حرج', Major: 'رئيسي', Minor: 'ثانوي' };
const v = x => String(x == null ? '' : x).trim();

// ---------- what each kind of report asks for
const FA_READ = [['message', 'Panel message', 'text'], ['device', 'Device / loop', 'text'], ['zone', 'Zone', 'text'], ['logged', 'Fault logged (date / time)', 'text'],
  ['fault_led', 'FAULT light', 'seg', ['On', 'Off']], ['power_led', 'Power fault light', 'seg', ['On', 'Off']], ['system_led', 'System fault light', 'seg', ['On', 'Off']], ['fire_led', 'FIRE light', 'seg', ['On', 'Off']],
  ['buzzer', 'Buzzer', 'seg', ['Sounding', 'Cancelled']], ['battery', 'Battery on load', 'num', 'V'], ['charger', 'Charger output', 'num', 'V']];
const FP_READ = [['alarm', 'Controller alarm / message', 'text'], ['mode', 'Controller mode', 'seg', ['Auto', 'Manual', 'Off']], ['start', 'Start setting', 'press'], ['stop', 'Stop setting', 'press'],
  ['suction', 'Suction pressure', 'press'], ['discharge', 'Discharge pressure', 'press'], ['run', 'Run test', 'seg', ['Started', 'Did not start', 'Not tested']],
  ['bat1', 'Battery 1 on load', 'num', 'V'], ['bat2', 'Battery 2 on load', 'num', 'V'], ['charger', 'Charger output', 'num', 'V'], ['crank', 'Crank attempts', 'text'],
  ['rpm', 'Speed', 'num', 'rpm'], ['amps', 'Current', 'num', 'A'], ['volts', 'Voltage', 'num', 'V'], ['fuel', 'Fuel level', 'text'], ['hours', 'Engine hours', 'num', 'h']];
const R = (r, k) => v(r && r[k]);
const FA_FAULTS = {
  'Loop break / lost device': { cls: 'Critical', remedy: 'Repair the loop', causes: ['Damaged cable', 'Loose connection', 'Device removed or faulty'], effect: 'The device cannot report a fire to the panel',
    ana: r => `The diagnosis test found a break in the loop.${R(r, 'device') ? ` The display confirms a lost device: ${R(r, 'device')}${R(r, 'zone') ? `, Zone ${R(r, 'zone')}` : ''}.` : ''} While communication is lost, this device cannot report a fire to the panel.`,
    rec: 'Test the loop, find the break, and repair the cable, connection or device. Then test the loop.', ref: 'NFPA 72 – all faults shall be corrected; testing of initiating devices and circuits (Ch. 14)' },
  'No loop data': { cls: 'Critical', remedy: 'Program the panel', causes: ['Programming missing or incomplete'], effect: 'The panel cannot identify and manage the devices correctly',
    ana: () => 'No loop data was found in the panel configuration, so the panel cannot correctly identify and manage the devices on the loop.', rec: 'Program the panel with complete loop data and set the zones, date and time.', ref: 'NFPA 72 – testing of the control unit after programming changes (Ch. 14)' },
  'No device labels': { cls: 'Major', remedy: 'Label every device', causes: ['Location names not entered during programming'], effect: 'The panel shows a device number but not the room, which delays the response',
    ana: () => 'The devices have no location labels, so the panel shows a device number but not the room where an alarm or a fault occurs.', rec: 'Survey every room, record the location of each device, and enter a clear label for each one.', ref: 'NFPA 72 – records and documentation (Ch. 7)' },
  'Earth fault': { cls: 'Critical', remedy: 'Find and clear the earth fault', causes: ['Damaged cable insulation', 'Water ingress in a device or box'], effect: 'A second fault may disable a circuit',
    ana: () => 'The panel shows an earth fault. A second fault on the same circuit could stop devices from reporting.', rec: 'Isolate the circuits one by one, find the earth fault with an insulation tester and repair it.', ref: 'NFPA 72 – all faults shall be corrected (Ch. 14)' },
  'Battery fault': { cls: 'Critical', remedy: 'Replace the batteries', causes: ['Batteries past service life', 'Charger fault'], effect: 'The system may not work during a power failure',
    ana: r => `The standby batteries are faulty${R(r, 'battery') ? ` (${R(r, 'battery')} V on load)` : ''}. During a power failure the system may not work for the required time.`, rec: 'Replace the batteries, test the charger and carry out a battery load test.', ref: 'NFPA 72 – secondary power supply and battery tests (Ch. 10, 14)' },
  'Charger fault': { cls: 'Critical', remedy: 'Repair the charger', causes: ['Charger board fault', 'Fuse blown'], effect: 'The batteries will discharge and the system may stop',
    ana: r => `The charger output is not correct${R(r, 'charger') ? ` (${R(r, 'charger')} V)` : ''}, so the batteries are not being charged.`, rec: 'Repair or replace the charger and check the battery charge after 24 hours.', ref: 'NFPA 72 – secondary power supply (Ch. 10)' },
  'Sounder circuit fault': { cls: 'Critical', remedy: 'Repair the sounder circuit', causes: ['Open or short circuit', 'End-of-line device missing'], effect: 'Occupants may not hear the alarm',
    ana: () => 'A sounder circuit is in fault, so the occupants in that area may not hear the alarm.', rec: 'Test the sounder circuit, repair the open or short circuit and test every sounder.', ref: 'NFPA 72 – notification appliance circuits (Ch. 14, 18)' },
  'Network fault': { cls: 'Critical', remedy: 'Repair the panel network', causes: ['Network cable fault', 'Panel address setting'], effect: 'Events are not shared between panels',
    ana: () => 'The network between the panels is in fault, so an event at one panel may not be shown at the other panels.', rec: 'Test the network link, repair the cable or setting, and test that events are shown on every panel.', ref: 'NFPA 72 – interconnected systems (Ch. 14)' },
  'Detector dirty / contaminated': { cls: 'Major', remedy: 'Clean or replace detectors', causes: ['Dust from works', 'Detector age'], effect: 'False alarms or late detection',
    ana: () => 'Detectors report contamination, which can cause false alarms or late detection.', rec: 'Clean or replace the contaminated detectors and test their sensitivity.', ref: 'NFPA 72 – detector sensitivity testing (Ch. 14)' },
  'Device missing / damaged': { cls: 'Major', remedy: 'Replace the device', causes: ['Removed during works', 'Physical damage'], effect: 'The area is not covered',
    ana: () => 'A device is missing or damaged, so its area is not covered.', rec: 'Replace the device, program it and test it.', ref: 'NFPA 72 – inspection of initiating devices (Ch. 14)' }
};
const FP_FAULTS = {
  'Fails to start': { cls: 'Impairment', remedy: 'Repair and run test', causes: ['Battery failed', 'Starter motor fault', 'Fuel problem', 'Controller fault'], effect: 'The pump cannot supply water in a fire',
    ana: r => `On the run test the pump did not start${R(r, 'crank') ? ` (${R(r, 'crank')} crank attempts)` : ''}${R(r, 'alarm') ? ` and the controller shows “${R(r, 'alarm')}”` : ''}. The pump cannot supply water in a fire, so the system is impaired.`, rec: 'Repair the cause, then run the pump for at least 30 minutes and record the pressures and speed.', ref: 'NFPA 25 – weekly / monthly run test of fire pumps (Ch. 8)' },
  'Battery failed / low': { cls: 'Impairment', remedy: 'Replace the battery', causes: ['Battery past service life', 'Charger not charging'], effect: 'The diesel engine cannot be started',
    ana: r => `The engine batteries are weak${R(r, 'bat1') ? ` (battery 1: ${R(r, 'bat1')} V` : ''}${R(r, 'bat2') ? `${R(r, 'bat1') ? ', ' : ' ('}battery 2: ${R(r, 'bat2')} V` : ''}${R(r, 'bat1') || R(r, 'bat2') ? ' on load)' : ''}.`, rec: 'Replace the failed battery (and the other if older than 2 years), check the charger and the cranking circuit.', ref: 'NFPA 20 – engine batteries; NFPA 25 – battery inspection (Ch. 8)' },
  'Charger fault': { cls: 'Critical', remedy: 'Repair the charger', causes: ['Charger board fault', 'Fuse blown'], effect: 'The batteries will discharge',
    ana: r => `The battery charger output is not correct${R(r, 'charger') ? ` (${R(r, 'charger')} V)` : ''}.`, rec: 'Repair or replace the charger and check the batteries after 24 hours.', ref: 'NFPA 25 – controller and charger inspection (Ch. 8)' },
  'Start setting wrong': { cls: 'Critical', remedy: 'Correct the pressure settings', causes: ['Settings changed during earlier work', 'Pressure switch fault'], effect: 'The pump starts late or in the wrong order',
    ana: r => `The pump start pressure is set to ${R(r, 'start') ? R(r, 'start') + ' ' + (r.__unit || 'bar') : 'a wrong value'}, so the pump would start late or not in the right order with the other pumps.`, rec: 'Set the start and stop pressures so that the jockey, electric and diesel pumps start one after the other, and record the settings.', ref: 'NFPA 20 – pressure settings and pump sequence; NFPA 25 (Ch. 8)' },
  'Jockey pump short cycling': { cls: 'Major', remedy: 'Find and repair the leak', causes: ['Leaking check valve', 'System leak', 'Pressure switch setting'], effect: 'Pump wear; may hide a larger leak',
    ana: () => 'The jockey pump starts too often, which shows that water is leaking from the system or back through a valve.', rec: 'Find and repair the leak or the passing check valve, then confirm the jockey pump starts only a few times per hour.', ref: 'NFPA 25 – jockey pump and check valve inspection (Ch. 8)' },
  'Leaking check valve': { cls: 'Major', remedy: 'Repair the check valve', causes: ['Worn seat or clapper', 'Debris'], effect: 'System pressure drops',
    ana: () => 'Water passes back through the check valve, so the system pressure drops when the pumps stop.', rec: 'Repair or replace the check valve and hold the system pressure for 1 hour.', ref: 'NFPA 25 – valves (Ch. 13)' },
  'Packing / seal leak': { cls: 'Minor', remedy: 'Adjust or replace packing', causes: ['Worn packing', 'Shaft wear'], effect: 'Water on the floor; wear',
    ana: () => 'The pump packing leaks more than the normal drip.', rec: 'Adjust or replace the packing and check the drip rate on the next run.', ref: 'NFPA 25 – pump inspection (Ch. 8)' },
  'Gauge broken': { cls: 'Minor', remedy: 'Replace the gauge', causes: ['Mechanical damage', 'Gauge age'], effect: 'Pressure cannot be read',
    ana: () => 'A pressure gauge is broken, so the pressure cannot be read during tests.', rec: 'Replace the gauge and record the reading at the next test.', ref: 'NFPA 25 – gauges (Ch. 8, 13)' },
  'Overheating': { cls: 'Critical', remedy: 'Check cooling and ventilation', causes: ['Cooling water blocked', 'Ventilation blocked'], effect: 'The engine may stop during a fire',
    ana: () => 'The engine or pump overheated during the run.', rec: 'Check the cooling water line, heat exchanger and pump room ventilation, then run test again.', ref: 'NFPA 25 – diesel engine inspection (Ch. 8)' },
  'Low fuel': { cls: 'Critical', remedy: 'Fill the fuel tank', causes: ['Fuel not refilled after tests'], effect: 'The engine may stop during a fire',
    ana: r => `The diesel fuel tank is low${R(r, 'fuel') ? ` (${R(r, 'fuel')})` : ''}.`, rec: 'Fill the fuel tank and keep it at least two-thirds full.', ref: 'NFPA 25 – diesel fuel tank (Ch. 8)' },
  'Controller fault': { cls: 'Critical', remedy: 'Repair the controller', causes: ['Controller board fault', 'Power supply fault'], effect: 'The pump may not start automatically',
    ana: r => `The pump controller is in fault${R(r, 'alarm') ? ` (“${R(r, 'alarm')}”)` : ''}, so the pump may not start automatically.`, rec: 'Repair the controller and test automatic and manual starting.', ref: 'NFPA 20 – controllers; NFPA 25 (Ch. 8)' }
};
const KINDS = {
  fire_alarm: { title: 'Fire Alarm System', std: 'NFPA 72, National Fire Alarm and Signaling Code', read: FA_READ, faults: FA_FAULTS, equipHint: 'e.g. Fire Alarm Panel 1',
    instr: [['Digital multimeter', '', ''], ['Loop / insulation tester', '', ''], ['Laptop with panel configuration software', '', '']],
    scope: ['Check the condition, indicators and fault messages of the panels', 'Review the loop data and device list with the configuration software', 'Measure standby batteries and charger output', 'Identify the causes and the corrective work required'],
    tech: 'The indicator lights and fault messages were read and photographed on each panel. The panel configuration was opened on a laptop to check the loop data and device labels. Battery voltage was measured on load and the charger output at the panel terminals.' },
  fire_pumps: { title: 'Fire Pumps', are: true, std: 'NFPA 20 (installation of fire pumps) · NFPA 25 (inspection, testing and maintenance)', read: FP_READ, faults: FP_FAULTS, equipHint: 'e.g. Diesel Fire Pump',
    instr: [['Test pressure gauge', '', ''], ['Clamp meter / multimeter', '', ''], ['Tachometer', '', '']],
    scope: ['Check the controllers, alarms and settings of the pumps', 'Measure batteries, charger output, voltage and current', 'Carry out a run test of each pump and record pressures', 'Identify the causes and the corrective work required'],
    tech: 'Each controller was checked in Auto and Manual. Batteries were measured on load and the charger output at the terminals. Each pump was started by dropping the system pressure through the test drain, and the start and stop pressures, suction and discharge pressures, speed and current were recorded.' }
};
const ACCESS = [['keys', 'Keys or access cards for all rooms and service areas'], ['rep', 'A site representative to accompany our team'], ['times', 'Approved working dates and times'], ['notice', 'Notice to occupants / building team before testing'], ['permit', 'Approval for shutdown or test drain / pump running']];
const MEASURES = [['watch', 'Fire watch patrols every hour in the affected areas'], ['hotwork', 'No hot work until the system is restored'], ['ext', 'Extra fire extinguishers at high-risk areas'], ['auto', 'Keep the other pumps / panels in Auto']];

// ---------- calculations used by the editor, the preview and the PDF
const kindOf = sec => KINDS[(sec.tech && sec.tech.kind) || (sec.def && sec.def.kind)] || KINDS.fire_alarm;
const faultsOf = (K, f) => (f.faults || []).map(n => K.faults[n]).filter(Boolean);
function auto(K, f) {
  const fs = faultsOf(K, f); const r = { ...(f.read || {}), __unit: f.unit || 'bar' };
  const dev = [...(f.faults || []), v(f.other)].filter(Boolean).join('; ');
  return { dev, remedy: [...new Set(fs.map(x => x.remedy))].join('; ') || (v(f.other) ? 'Repair' : ''),
    ana: fs.map(x => x.ana(r)).join(' ') || (v(f.other) ? `${v(f.other)}.` : ''), rec: fs.map(x => x.rec).join(' '), ref: [...new Set(fs.map(x => x.ref))].join('; '),
    effect: [...new Set(fs.map(x => x.effect))].join('; '), cls: fs.reduce((a, x) => CLASSES.indexOf(x.cls) < CLASSES.indexOf(a) ? x.cls : a, 'Minor') };
}
function fin(K, f) { const a = auto(K, f); return { ...a, cls: f.cls || (f.faults && f.faults.length ? a.cls : ''), remedy: v(f.remedy) || a.remedy, ana: f.ana_m ? v(f.ana) : a.ana, rec: f.rec_m ? v(f.rec) : a.rec, ref: f.ref_m ? v(f.ref) : a.ref }; }
function calc(rep) {
  const sec = (rep.sections || []).find(s => s.mode === 'technical'); if (!sec) return null;
  const K = kindOf(sec), T = sec.tech || {}, F = (sec.findings || []).map(f => ({ f, x: fin(K, f) })).filter(o => o.x.cls || o.x.dev);
  const n = c => F.filter(o => o.x.cls === c).length;
  const status = n('Impairment') ? 'IMPAIRED' : F.length ? 'NOT NORMAL' : 'NORMAL';
  const name = o => v(o.f.equip) || 'Item';
  const list = F.map(o => `${name(o)}: ${o.x.dev.toLowerCase()}`).join('; ');
  const site = rep.site_name || '';
  const auto2 = {
    status_long: F.length ? `${[['Impairment', 'impairment'], ['Critical', 'critical'], ['Major', 'major'], ['Minor', 'minor']].filter(([c]) => n(c)).map(([c, w]) => `${n(c)} ${w}`).join(', ')} finding${F.length > 1 ? 's were' : ' was'} recorded.` : 'No deficiency was found.',
    key: F.length ? list + '.' : 'No deficiency was found during the diagnosis test.',
    action: F.length ? [...new Set(F.slice().sort((a, b) => CLASSES.indexOf(a.x.cls) - CLASSES.indexOf(b.x.cls)).map(o => o.x.remedy.toLowerCase()))].join(', ') + ', then test the system and record the results.' : 'No action is needed.',
    safety: n('Impairment') ? 'until the impaired equipment is restored, fire watch and the impairment measures in section 7 are required.' : n('Critical') ? 'until the critical items are corrected, the building team should check the system daily and report any new fault immediately.' : 'no special measures are needed.',
    concl: F.length ? `The ${K.title.toLowerCase()} at ${site} ${K.are ? 'are' : 'is'} ${status === 'IMPAIRED' ? '<b>impaired</b>' : '<b>not in normal condition</b>'}: ${list}. We recommend ${n('Impairment') ? 'restoring the impaired equipment immediately and keeping fire watch until it is restored, then ' : ''}correcting the critical items within 30 days and testing the complete system.` : `The ${K.title.toLowerCase()} at ${site} ${K.are ? 'were' : 'was'} found in normal condition.` };
  const txt = k => v(T[k]) || auto2[k];
  const steps = [];
  if (ACCESS.some(([k]) => (T.access || {})[k])) steps.push(['Arrange access and approvals as listed in section 8', 'Customer', F.some(o => o.x.cls === 'Impairment') ? 'Impairment' : 'Critical']);
  F.slice().sort((a, b) => CLASSES.indexOf(a.x.cls) - CLASSES.indexOf(b.x.cls)).forEach(o => steps.push([`${o.x.remedy} – ${name(o)}`, 'Diamond Falcon', o.x.cls]));
  (T.extra_steps || []).filter(x => v(x.work)).forEach(x => steps.push([v(x.work), v(x.by) || 'Diamond Falcon', x.cls || 'Major']));
  if (F.length) steps.push(['Test and commission; hand over the results', 'Diamond Falcon', 'Major']);
  return { sec, K, T, F, n, status, txt, steps, title: K.title };
}
const tagCls = c => ({ Impairment: 'imp', Critical: 'crit', Major: 'maj', Minor: 'min' })[c] || '';

// ---------- editor (inside the report page, one card per step)
function render(sec, body) {
  const Ed = DF.Editor; const T = sec.tech = sec.tech || {}; sec.findings = sec.findings || []; const K = kindOf(sec); const ro = Ed.rep.status !== 'draft' && !Ed.rep.correcting;
  T.kind = T.kind || sec.def.kind;
  ['equip', 'instr', 'notif', 'ok', 'notest', 'extra_steps'].forEach(k => { T[k] = T[k] || []; });
  if (!T.instr.length && !T._instrSet) { T.instr = K.instr.map(([name]) => ({ k: uid(), name, model: '', cal: '', used: true })); T._instrSet = 1; }
  const dirty = () => Ed.markDirty();
  const inp = (k, label, ph = '', ta = false) => `<div class="field"><label class="f">${label}</label>${ta ? `<textarea class="inp" rows="3" data-t="${k}" placeholder="${esc(ph)}">${esc(T[k] || '')}</textarea>` : `<input class="inp" data-t="${k}" value="${esc(T[k] || '')}" placeholder="${esc(ph)}">`}</div>`;
  const rows = (key, cols, addLabel) => `<div class="tr-rows" data-rows="${key}">${T[key].map(r => `<div class="tr-row" data-rk="${r.k}">${cols.map(([c, l, ph, type]) => type === 'check' ? `<label class="check tr-cb"><input type="checkbox" data-c="${c}" ${r[c] ? 'checked' : ''}> ${l}</label>` : type === 'cls' ? `<select class="inp" data-c="${c}">${CLASSES.map(x => `<option ${r[c] === x ? 'selected' : ''}>${x}</option>`).join('')}</select>` : `<label class="tr-f"><span>${l}</span><input class="inp" data-c="${c}" value="${esc(r[c] || '')}" placeholder="${esc(ph || '')}"></label>`).join('')}<button class="btn sm ghost icon" data-del title="Remove">${ic('trash')}</button></div>`).join('')}</div><button class="btn sm" data-add="${key}">${ic('plus')} ${addLabel}</button>`;
  const card = (n, title, inner, extra = '') => `<div class="tr-step ${extra}"><div class="tr-h"><span class="tr-n">${n}</span><b>${title}</b></div><div class="tr-b">${inner}</div></div>`;
  const draw = () => {
    const c = calc(Ed.rep); const imp = c.n('Impairment');
    body.innerHTML = `<div class="card-b tr-wrap ${ro ? 'tr-ro' : ''}">
    <div class="alert info small" style="margin-bottom:10px">${ic('doc')}<div><b>${esc(K.title)} technical report</b> · ${esc(K.std)}<div class="xs muted">Fill the 6 steps. Texts in grey boxes are written by the app – type over them to change. Status now: <b class="${c.status === 'IMPAIRED' ? 'tr-bad' : ''}">${c.status}</b></div></div></div>
    ${card(1, 'Visit details · تفاصيل الزيارة', `<div class="grid g2">${inp('rep_name', 'Customer representative', 'e.g. Eng. Khalid – Facility Manager')}${inp('reason', 'Reason for visit', 'e.g. Panels showing FAULT')}${inp('time', 'Visit time', 'e.g. 09:30 – 13:10')}${inp('team', 'Inspection team', 'e.g. Nazimul Islam (Maintenance Engineer), Anisur Rahman')}</div>${inp('condition', 'Site condition on arrival', 'What you found when you arrived', true)}`)}
    ${card(2, 'Equipment inspected · المعدات', rows('equip', [['name', 'Equipment', K.equipHint], ['model', 'Make / model', ''], ['location', 'Location', ''], ['details', 'Details', K === KINDS.fire_alarm ? 'loops, devices, software' : 'flow, pressure, speed']], 'Add equipment'))}
    ${card(3, 'Test equipment & notifications · أدوات الاختبار والإبلاغ', `<div class="sub-h">Test equipment used</div>${rows('instr', [['used', 'Used', '', 'check'], ['name', 'Instrument', ''], ['model', 'Model / serial', ''], ['cal', 'Calibration valid until', 'MM/YYYY']], 'Add instrument')}
      <div class="sub-h">Who was told on site</div>${rows('notif', [['who', 'Who', 'Name, position'], ['when', 'When', 'e.g. 27 Dec 12:30'], ['how', 'How', 'On site / phone'], ['subject', 'Subject', '']], 'Add notification')}`)}
    ${card(4, `Findings · الملاحظات <span class="badge">${sec.findings.length}</span>`, `<div class="tr-findings">${sec.findings.map(f => { const x = fin(K, f); const np = Ed.rep.attachments.filter(a => a.row_key === 'tf-' + f.k).length + Ed.pendingPhotos.filter(p => p.row_key === 'tf-' + f.k).length;
        return `<button class="tr-fc ${tagCls(x.cls)}" data-f="${f.k}"><span class="tr-tag ${tagCls(x.cls)}">${esc(x.cls || 'No class')}</span><b>${esc(f.equip || 'New finding')}</b><span class="xs muted">${esc(x.dev || 'Tap to fill in')} · ${np} photo${np === 1 ? '' : 's'}${f.retest === 'Passed' ? ' · ✓ closed' : ''}</span></button>`; }).join('') || '<div class="muted small">No finding yet.</div>'}</div>
      ${ro ? '' : `<button class="btn primary" data-addf>${ic('plus')} Add finding</button>`}
      <div class="sub-h">Checked – no deficiency</div>${rows('ok', [['text', 'Item and result', 'e.g. Batteries 26.8 V on load – normal']], 'Add item')}`)}
    ${card(5, 'Items not tested · بنود لم تختبر', rows('notest', [['item', 'Item', 'e.g. Devices on floors 3–6'], ['reason', 'Reason', 'e.g. Rooms locked'], ['next', 'Next step', 'e.g. Test during the repair visit']], 'Add item'))}
    ${card(6, 'Finish · الإنهاء', `${imp ? `<div class="sub-h tr-bad">Impairment – ${imp} finding${imp > 1 ? 's' : ''} out of service</div>${MEASURES.map(([k, l]) => `<label class="check"><input type="checkbox" data-m="${k}" ${(T.imp_m || {})[k] ? 'checked' : ''}> ${l}</label>`).join('')}<div class="grid g3">${inp('imp_who', 'Customer informed (name)')}${inp('imp_when', 'When')}${inp('imp_restored', 'Restored (date / time / by)')}</div>` : ''}
      <div class="sub-h">Access needed from the client</div>${ACCESS.map(([k, l]) => `<label class="check"><input type="checkbox" data-a="${k}" ${(T.access || {})[k] ? 'checked' : ''}> ${l}</label>`).join('')}${inp('access_other', 'Other access needed')}
      <div class="sub-h">Extra corrective steps (optional – the others are made from the findings)</div>${rows('extra_steps', [['work', 'Work', ''], ['by', 'By', 'Diamond Falcon / Customer'], ['cls', 'Priority', '', 'cls']], 'Add step')}
      <div class="sub-h">Texts for the report (leave empty to use the app's text)</div>
      ${['key', 'action', 'safety', 'concl'].map(k => `<div class="field"><label class="f">${{ key: 'Key findings', action: 'Action needed', safety: 'Safety note', concl: 'Conclusion' }[k]}</label><textarea class="inp" rows="2" data-t="${k}" placeholder="${esc(c.txt(k).replace(/<[^>]+>/g, ''))}">${esc(T[k] || '')}</textarea></div>`).join('')}
      <div class="small muted">Signatures are in the “Signatures” card below; site photos in the “Photos” card.</div>`)}</div>`;
    if (ro) $$('input,textarea,select,button[data-add],button[data-del]', body).forEach(e => { e.disabled = true; });
    if (Ed.refreshHead) try { Ed.refreshHead(sec); } catch {}
  };
  draw();
  const rowOf = el => { const box = el.closest('[data-rows]'); const r = el.closest('[data-rk]'); return box && r ? T[box.dataset.rows].find(x => x.k === r.dataset.rk) : null; };
  body.oninput = body.onchange = e => {
    const t = e.target;
    if (t.dataset.t) { T[t.dataset.t] = t.value; dirty(); return; }
    if (t.dataset.c) { const r = rowOf(t); if (!r) return; r[t.dataset.c] = t.type === 'checkbox' ? t.checked : t.value; dirty(); return; }
    if (t.dataset.a) { T.access = { ...(T.access || {}), [t.dataset.a]: t.checked }; dirty(); return; }
    if (t.dataset.m) { T.imp_m = { ...(T.imp_m || {}), [t.dataset.m]: t.checked }; dirty(); return; }
  };
  body.onclick = async e => {
    const add = e.target.closest('[data-add]'); if (add) { T[add.dataset.add].push({ k: uid(), ...(add.dataset.add === 'instr' ? { used: true } : {}), ...(add.dataset.add === 'extra_steps' ? { cls: 'Major' } : {}) }); dirty(); draw(); const last = $$(`[data-rows="${add.dataset.add}"] .tr-row`, body).pop(); if (last) { const i = $('input.inp', last); if (i) i.focus(); } return; }
    const del = e.target.closest('[data-del]'); if (del) { const box = del.closest('[data-rows]'); const r = rowOf(del); T[box.dataset.rows].splice(T[box.dataset.rows].indexOf(r), 1); dirty(); draw(); return; }
    if (e.target.closest('[data-addf]')) { const f = { k: uid(), equip: '', read: {}, unit: 'bar', faults: [] }; sec.findings.push(f); dirty(); draw(); openFinding(sec, f, draw); return; }
    const fb = e.target.closest('[data-f]'); if (fb) { const f = sec.findings.find(x => x.k === fb.dataset.f); if (f) openFinding(sec, f, draw); }
  };
}
// one finding: equipment, photos, readings, faults, class, causes, texts, close-out
function openFinding(sec, f, redraw) {
  const Ed = DF.Editor; const K = kindOf(sec); const T = sec.tech; const ro = Ed.rep.status !== 'draft' && !Ed.rep.correcting;
  f.read = f.read || {}; f.faults = f.faults || []; f.causes = f.causes || [];
  const dirty = () => { Ed.markDirty(); };
  const equipNames = (T.equip || []).map(x => v(x.name)).filter(Boolean);
  const field = ([k, label, type, opt]) => {
    const val = f.read[k] || '';
    if (type === 'seg') return `<div class="field"><label class="f">${label}</label><div class="seg" data-seg="${k}">${opt.map(o => `<button type="button" class="${val === o ? 'on' : ''}" data-sv="${esc(o)}">${esc(o)}</button>`).join('')}</div></div>`;
    const unit = type === 'press' ? `<span class="u" data-uu>${esc(f.unit || 'bar')}</span>` : type === 'num' ? `<span class="u">${esc(opt)}</span>` : '';
    return `<div class="field"><label class="f">${label}</label><div class="tr-in">${`<input class="inp" data-r="${k}" value="${esc(val)}" ${type !== 'text' ? 'inputmode="decimal"' : ''}>`}${unit}</div></div>`;
  };
  const m = modal({ title: 'Finding · ملاحظة', wide: true, foot: `${ro ? '' : '<button class="btn danger ghost" data-delf>Delete finding</button>'}<span class="grow"></span><button class="btn primary" data-close>Done</button>`, onClose: () => redraw(),
    body: `<div class="tr-fm">
      <div class="field"><label class="f">Equipment (from step 2, or type)</label><input class="inp" data-q="equip" list="trEq" value="${esc(f.equip || '')}" placeholder="${esc(K.equipHint)}"><datalist id="trEq">${equipNames.map(n => `<option value="${esc(n)}">`).join('')}</datalist></div>
      <div class="sub-h">Photos · الصور <span class="xs muted">– any number; tap ✎ on a photo to change its caption. The first photo is the main photo.</span></div><div data-photos></div>
      <div class="sub-h">Readings · القراءات</div>${K === KINDS.fire_pumps ? `<div class="field"><label class="f">Pressure unit</label><div class="seg" data-unit>${['bar', 'psi'].map(u => `<button type="button" class="${(f.unit || 'bar') === u ? 'on' : ''}" data-uv="${u}">${u}</button>`).join('')}</div></div>` : ''}
      <div class="grid g3 tr-read">${K.read.map(field).join('')}</div>
      <div class="sub-h">Faults found · الأعطال</div><div class="chips" data-faults>${Object.keys(K.faults).map(n => `<button type="button" class="chip ${f.faults.includes(n) ? 'on' : ''}" data-fault="${esc(n)}">${esc(n)}</button>`).join('')}</div>
      <div class="field"><label class="f">Other fault (type)</label><input class="inp" data-q="other" value="${esc(f.other || '')}"></div>
      <div class="sub-h">Class · التصنيف</div><div class="seg big tr-cls" data-cls>${CLASSES.map(c => `<button type="button" class="${tagCls(c)}" data-c="${c}">${c}<small>${CORR[c]}</small></button>`).join('')}</div>
      <div class="field"><label class="f">Remedy (short)</label><input class="inp" data-q="remedy" value="${esc(f.remedy || '')}"></div>
      <div class="sub-h">Root causes · الأسباب</div><div class="chips" data-causes></div><div class="field"><label class="f">Other cause</label><input class="inp" data-q="cause_other" value="${esc(f.cause_other || '')}"></div>
      ${['ana', 'rec', 'ref'].map(k => `<div class="field"><label class="f">${{ ana: 'Analysis', rec: 'Recommendation', ref: 'Reference (NFPA)' }[k]} <button type="button" class="btn sm ghost" data-reauto="${k}">↺ Write automatically</button></label><textarea class="inp ${f[k + '_m'] ? '' : 'tr-auto'}" rows="3" data-tx="${k}"></textarea></div>`).join('')}
      <div class="sub-h">Close-out (after the repair) · الإغلاق</div><div class="grid g3"><div class="field"><label class="f">Corrected by</label><input class="inp" data-q="closed_by" value="${esc(f.closed_by || '')}"></div><div class="field"><label class="f">Date</label><input class="inp" type="date" data-q="closed_on" value="${esc(f.closed_on || '')}"></div><div class="field"><label class="f">Re-test</label><div class="seg" data-retest>${['Passed', 'Failed'].map(o => `<button type="button" class="${f.retest === o ? 'on' : ''}" data-rv="${o}">${o}</button>`).join('')}</div></div></div></div>` });
  const b = m.body;
  DF.Editor.photoArea($('[data-photos]', b), { section_key: sec.key, row_key: 'tf-' + f.k, equipment_code: () => f.equip || '' });
  const sync = () => {
    const x = fin(K, f);
    $$('[data-cls] button', b).forEach(bt => bt.classList.toggle('on', x.cls === bt.dataset.c));
    $$('[data-tx]', b).forEach(t => { const k = t.dataset.tx; if (!f[k + '_m'] && document.activeElement !== t) t.value = x[k]; t.classList.toggle('tr-auto', !f[k + '_m']); });
    $('[data-q="remedy"]', b).placeholder = auto(K, f).remedy || '';
    const cs = [...new Set(faultsOf(K, f).flatMap(z => z.causes))];
    $('[data-causes]', b).innerHTML = cs.map(c => `<button type="button" class="chip ${f.causes.includes(c) ? 'on' : ''}" data-cause="${esc(c)}">${esc(c)}</button>`).join('') || '<span class="muted small">Pick a fault to see suggested causes.</span>';
    $$('[data-uu]', b).forEach(u => { u.textContent = f.unit || 'bar'; });
  };
  sync();
  if (ro) $$('input,textarea,button:not([data-close])', b).forEach(e => { e.disabled = true; });
  b.addEventListener('input', e => { const t = e.target;
    if (t.dataset.q) { f[t.dataset.q] = t.value; dirty(); if (t.dataset.q === 'other') sync(); }
    if (t.dataset.r) { f.read[t.dataset.r] = t.value; dirty(); sync(); }
    if (t.dataset.tx) { f[t.dataset.tx] = t.value; f[t.dataset.tx + '_m'] = true; t.classList.remove('tr-auto'); dirty(); } });
  b.addEventListener('change', e => { const t = e.target; if (t.dataset.q) { f[t.dataset.q] = t.value; dirty(); } });
  b.addEventListener('click', e => { const t = e.target.closest('button'); if (!t || ro) return;
    if (t.dataset.sv !== undefined) { const k = t.closest('[data-seg]').dataset.seg; f.read[k] = f.read[k] === t.dataset.sv ? '' : t.dataset.sv; $$('button', t.parentNode).forEach(x => x.classList.toggle('on', f.read[k] === x.dataset.sv)); dirty(); sync(); }
    else if (t.dataset.uv) { f.unit = t.dataset.uv; $$('[data-unit] button', b).forEach(x => x.classList.toggle('on', x.dataset.uv === f.unit)); dirty(); sync(); }
    else if (t.dataset.fault) { const n = t.dataset.fault; f.faults = f.faults.includes(n) ? f.faults.filter(x => x !== n) : [...f.faults, n]; t.classList.toggle('on'); dirty(); sync(); }
    else if (t.dataset.cause) { const n = t.dataset.cause; f.causes = f.causes.includes(n) ? f.causes.filter(x => x !== n) : [...f.causes, n]; t.classList.toggle('on'); dirty(); }
    else if (t.dataset.c) { f.cls = f.cls === t.dataset.c ? '' : t.dataset.c; dirty(); sync(); }
    else if (t.dataset.reauto) { const k = t.dataset.reauto; delete f[k + '_m']; f[k] = ''; dirty(); sync(); }
    else if (t.dataset.rv) { f.retest = f.retest === t.dataset.rv ? '' : t.dataset.rv; $$('[data-retest] button', b).forEach(x => x.classList.toggle('on', x.dataset.rv === f.retest)); dirty(); } });
  const del = $('[data-delf]', m.el); if (del) del.onclick = async () => { if (!(await confirmDlg('Delete this finding?', { danger: true, ok: 'Delete' }))) return; sec.findings.splice(sec.findings.indexOf(f), 1); dirty(); m.close(); };
}

// ---------- report text shared by the preview and the PDF
function model(rep) {
  const c = calc(rep); if (!c) return null; const T = c.T, K = c.K;
  const photosOf = k => (rep.attachments || []).filter(a => a.row_key === k && /^image/.test(a.mime));
  const items = c.F.map((o, i) => ({ no: i + 1, name: v(o.f.equip) || `Item ${i + 1}`, f: o.f, x: o.x, photos: photosOf('tf-' + o.f.k),
    read: K.read.filter(([k]) => v(o.f.read && o.f.read[k])).map(([k, l, type, opt]) => [l, v(o.f.read[k]) + (type === 'press' ? ' ' + (o.f.unit || 'bar') : type === 'num' ? ' ' + opt : '')]) }));
  const h = rep.header || {};
  return { c, K, T, items, site: rep.site_name || '', client: h.client_name || rep.client_name || '', date: h.inspection_date || rep.inspection_date || '', site_photos: (rep.attachments || []).filter(a => /^image/.test(a.mime) && !String(a.row_key || '').startsWith('tf-')) };
}
DF.Tech = { KINDS, CLASSES, CORR, CLS_AR, calc, fin, model, render, openFinding, kindOf };

// ---------- PDF (A4 portrait, PPM report colours: navy bars, grey table heads, red line under the logo)
DF.Tech.buildPdf = async function (rep, company, photoUrl) {
  const md = model(rep); const { c, K, items } = md; const R = DF.Render;
  await DF.loadPdfLibs(); const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const W = 210, H = 297, M = 12, TOP = 30, BOT = 18; const NAVY = [15, 33, 66], NAVY3 = [34, 57, 107], RED = [215, 25, 32], GREY = [230, 234, 242], LG = [243, 245, 249];
  const COL = { Impairment: [[196, 38, 29], [255, 255, 255]], Critical: [[253, 236, 235], [196, 38, 29]], Major: [[255, 244, 224], [163, 90, 0]], Minor: [[233, 246, 238], [13, 122, 82]], Satisfactory: [[233, 246, 238], [13, 122, 82]] };
  const T = x => String(x == null ? '' : x).replace(/[\u00b7]/g, '|').replace(/[≤]/g, '<=').replace(/[≥]/g, '>=').replace(/[–—]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/<[^>]+>/g, '').replace(/→/g, '->');
  const logo = await R.imgData(company.logo_url).catch(() => null); const nameBlock = company.logo_file ? null : await R.imgData('img/name-block.png').catch(() => null);
  const AR = /[\u0600-\u06FF]/; const hasAr = AR.test(JSON.stringify(rep)) || AR.test(company.name || '');
  if (hasAr) { const b64 = async u => { const buf = new Uint8Array(await (await fetch(u)).arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s); };
    doc.addFileToVFS('ArabicPdf.ttf', await b64('fonts/DejaVuSans.ttf')); doc.addFont('ArabicPdf.ttf', 'ArabicPdf', 'normal'); doc.addFileToVFS('ArabicPdf-Bold.ttf', await b64('fonts/DejaVuSans-Bold.ttf')); doc.addFont('ArabicPdf-Bold.ttf', 'ArabicPdf', 'bold'); }
  const arCell = d => { if (hasAr && d.cell && AR.test(String(d.cell.raw && d.cell.raw.content !== undefined ? d.cell.raw.content : d.cell.raw))) d.cell.styles.font = 'ArabicPdf'; };
  let y = TOP; const toc = []; const pg = () => doc.internal.getCurrentPageInfo().pageNumber;
  const newPage = () => { doc.addPage('a4', 'portrait'); y = TOP; };
  const need = h => { if (y + h > H - BOT) newPage(); };
  const bar = (t, right) => { need(16); doc.setFillColor(...NAVY3); doc.rect(M, y, W - 2 * M, 7, 'F'); doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.text(T(t), M + 2.5, y + 4.9); if (right) { doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.text(T(right), W - M - 2.5, y + 4.9, { align: 'right' }); } doc.setTextColor(20); y += 9.5; };
  const sec = (t, right) => { toc.push([t, pg()]); bar(t.toUpperCase(), right); };
  const sub = t => { need(12); doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...NAVY); doc.text(T(t), M, y + 3); doc.setTextColor(20); y += 5.5; };
  const para = (t, o = {}) => { if (!v(t)) return; doc.setFont('helvetica', o.bold ? 'bold' : 'normal'); doc.setFontSize(o.fs || 8.8); if (o.grey) doc.setTextColor(90); const lines = doc.splitTextToSize(T(t), W - 2 * M); lines.forEach(l => { need(5); doc.text(l, M, y + 3); y += 4.1; }); doc.setTextColor(20); y += 1.6; };
  const lead = (b, t) => { if (!v(t)) return; doc.setFontSize(8.8); const lines = doc.splitTextToSize(T(b + ' ' + t), W - 2 * M); lines.forEach((l, i) => { need(5); if (i === 0) { doc.setFont('helvetica', 'bold'); doc.text(T(b), M, y + 3); const bw = doc.getTextWidth(T(b) + ' '); doc.setFont('helvetica', 'normal'); doc.text(l.slice(T(b).length + 1), M + bw, y + 3); } else { doc.setFont('helvetica', 'normal'); doc.text(l, M, y + 3); } y += 4.1; }); y += 1.6; };
  const table = o => { const user = o.didParseCell; doc.autoTable({ startY: y, margin: { top: TOP, bottom: BOT, left: M, right: M }, theme: 'grid', rowPageBreak: 'avoid',
    styles: { fontSize: 8, cellPadding: 1.4, lineColor: [154, 163, 181], lineWidth: 0.15, textColor: 20, overflow: 'linebreak', valign: 'top' }, headStyles: { fillColor: GREY, textColor: 20, fontStyle: 'bold', halign: 'center' }, ...o,
    didParseCell: d => { arCell(d); const raw = d.cell.raw && d.cell.raw.content !== undefined ? d.cell.raw.content : d.cell.raw; if (d.section === 'body' && COL[raw] && o.clsCol !== false) { d.cell.styles.fillColor = COL[raw][0]; d.cell.styles.textColor = COL[raw][1]; d.cell.styles.fontStyle = 'bold'; d.cell.styles.halign = 'center'; } if (user) user(d); } }); y = doc.lastAutoTable.finalY + 3.5; };
  const kv = rows => table({ body: rows.map(r => r.map((x, i) => i % 2 === 0 ? { content: T(x), styles: { fontStyle: 'bold', fillColor: LG, cellWidth: rows[0].length > 2 ? 32 : 52 } } : T(x))) });
  const statusBox = (big, text) => { need(16); doc.setDrawColor(196, 38, 29); doc.setFillColor(253, 236, 235); const lines = doc.splitTextToSize(T(text), W - 2 * M - 62); const h = Math.max(12, lines.length * 4 + 6);
    if (c.status === 'NORMAL') { doc.setDrawColor(13, 122, 82); doc.setFillColor(233, 246, 238); } doc.setLineWidth(0.5); doc.rect(M, y, W - 2 * M, h, 'FD'); doc.setLineWidth(0.2);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); doc.setTextColor(...(c.status === 'NORMAL' ? [13, 122, 82] : [196, 38, 29])); doc.text(T(big), M + 3, y + h / 2 + 1.5); doc.setTextColor(20); doc.setFont('helvetica', 'normal'); doc.setFontSize(8.6); doc.text(lines, M + 60, y + 5.5); y += h + 4; };
  const pics = async (list, cols, ph, label) => { const gap = 4, pw = (W - 2 * M - gap * (cols - 1)) / cols; let col = 0;
    for (const [a, cap] of list) { let img = null; try { img = await R.imgData(photoUrl(a), 1400); } catch {} if (col === 0) need(ph + 9);
      const x = M + col * (pw + gap); doc.setDrawColor(154, 163, 181); doc.rect(x, y, pw, ph + 7);
      if (img) { const r = Math.min((pw - 2) / img.w, (ph - 2) / img.h); const iw = img.w * r, ih = img.h * r; doc.addImage(img.data, img.fmt, x + (pw - iw) / 2, y + 1 + (ph - 2 - ih) / 2, iw, ih, undefined, 'FAST'); }
      else { doc.setFillColor(223, 228, 236); doc.rect(x + 1, y + 1, pw - 2, ph - 2, 'F'); }
      doc.setFontSize(6.8); doc.setFont('helvetica', 'bold'); doc.setTextColor(...NAVY); const lab = T(cap[0]); doc.text(lab, x + 1.2, y + ph + 3.6); const lw = doc.getTextWidth(lab + ' ');
      doc.setFont('helvetica', 'normal'); doc.setTextColor(60); doc.text(doc.splitTextToSize('- ' + T(cap[1]), pw - 3 - lw)[0] || '', x + 1.2 + lw, y + ph + 3.6); doc.setTextColor(20);
      if (++col === cols) { col = 0; y += ph + 10; } }
    if (col) y += ph + 10; };
  const h = rep.header || {}; const T0 = md.T; const date = md.date ? fmtDate(md.date) : ''; const no = DF.repNo(rep) || '';
  // 1 cover
  if (logo) { let lh = 34, lw = lh * logo.w / logo.h; if (lw > 90) { lw = 90; lh = 90 * logo.h / logo.w; } doc.addImage(logo.data, logo.fmt, (W - lw) / 2, 30, lw, lh); }
  y = 82; doc.setFillColor(...NAVY); doc.rect(M, y, W - 2 * M, 22, 'F'); doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.text(T(K.title.toUpperCase()), W / 2, y + 9.5, { align: 'center' }); doc.text('TECHNICAL REPORT', W / 2, y + 17.5, { align: 'center' });
  doc.setTextColor(...RED); doc.setFontSize(12); doc.text('Diagnosis Test, Findings and Recommendations', W / 2, y + 30, { align: 'center' }); doc.setTextColor(20); y = 125;
  kv([['Submitted to', md.client], ['Site', md.site], ['System', K.title], ['Report No.', no], ['Visit date', date], ['Report date', fmtDate(new Date().toISOString())], ['Submitted by', (company.name || 'Diamond Falcon for Safety')]]);
  y += 6; statusBox('STATUS: ' + c.status, c.status === 'IMPAIRED' ? 'Part of the system is out of service. Fire watch and impairment measures are required until it is restored (see sections 1 and 7).' : c.status === 'NOT NORMAL' ? 'Deficiencies were found that need correction (see section 1).' : 'No deficiency was found during the diagnosis test.');
  // 2 details
  newPage(); bar('CONFIDENTIALITY'); para(`This report was prepared by ${company.name || 'Diamond Falcon for Safety'} for ${md.client || 'the customer'}. It is intended only for the evaluation of the ${K.title.toLowerCase()} at ${md.site}. Please do not copy it or share it with other parties without written approval from ${company.name || 'Diamond Falcon for Safety'}.`);
  bar('REPORT DETAILS'); kv([['Customer', md.client], ['Site / address', [md.site, h.site_location].filter(Boolean).join(', ')], ['Customer representative', T0.rep_name], ['System', K.title], ['Service', 'Diagnosis test'], ['Reason for visit', T0.reason], ['Visit date / time', [date, T0.time].filter(Boolean).join(', ')], ['Reference standards', K.std]].filter(r => v(r[1])));
  bar('DOCUMENT CONTROL'); table({ head: [['Rev.', 'Date', 'Description', 'Prepared by', 'Reviewed by']], body: [['0', fmtDate(rep.updated_at || new Date().toISOString()), 'Issue', T(((h.signatures || {}).staff || {}).name || rep.created_by_name || ''), '']], columnStyles: { 0: { halign: 'center', cellWidth: 14 }, 1: { cellWidth: 28 } } });
  // 3 contents (filled at the end)
  newPage(); const tocPage = pg(); bar('TABLE OF CONTENTS');
  // 4 summary
  newPage(); sec('1. Executive Summary'); para(`${company.name || 'Diamond Falcon for Safety'} would like to thank ${md.client || 'the customer'} for the opportunity to inspect the ${K.title.toLowerCase()} at ${md.site}.${date ? ` On ${date} our team carried out a diagnosis test.` : ''}`);
  statusBox(c.status, c.txt('status_long'));
  if (items.length) table({ head: [['Finding', 'Equipment', 'Class', 'Correct by']], body: items.map(it => [T(it.x.dev), T(it.name), it.x.cls, CORR[it.x.cls] || '']), columnStyles: { 0: { cellWidth: 74 }, 2: { cellWidth: 24 }, 3: { cellWidth: 32, halign: 'center' } } });
  lead('Key findings:', c.txt('key')); lead('Action needed:', c.txt('action')); lead('Safety note:', c.txt('safety'));
  para('Classes follow NFPA 25: an impairment means a system or part of it is out of service; a critical deficiency can affect operation in a fire; major and minor deficiencies do not stop the system from working. A generally accepted practice is to correct critical deficiencies within 30 days.', { fs: 7.2, grey: true });
  // 5 introduction
  newPage(); sec('2. Introduction'); sub('2.1 Inspection team'); para(T0.team || rep.created_by_name || '');
  const eq = (T0.equip || []).filter(r => v(r.name)); if (eq.length) { sub('2.2 Equipment inspected'); table({ head: [['Equipment', 'Make / model', 'Location', 'Details']], body: eq.map(r => [T(r.name), T(r.model), T(r.location), T(r.details)]) }); }
  if (v(T0.condition)) { sub('2.3 Site condition on arrival'); para(T0.condition); }
  sub('2.4 Notifications made'); const nf = (T0.notif || []).filter(r => v(r.who)); table({ head: [['Who', 'When', 'How', 'Subject']], body: nf.length ? nf.map(r => [T(r.who), T(r.when), T(r.how), T(r.subject)]) : [[{ content: 'No notification was needed.', colSpan: 4 }]] });
  // 6 scope
  newPage(); sec('3. Diagnosis Scope'); K.scope.forEach(t => para('•  ' + t)); sub('3.1 Inspection technique'); para(K.tech);
  const ins = (T0.instr || []).filter(r => r.used && v(r.name)); if (ins.length) { sub('3.2 Test equipment used'); table({ head: [['Instrument', 'Model / serial', 'Calibration valid until']], body: ins.map(r => [T(r.name), T(r.model), T(r.cal) || '-']) }); }
  sub('3.3 Evaluation criteria'); table({ head: [['Class', 'Meaning', 'Action']], body: [['Impairment', 'The system or a part of it is out of service', 'Restore immediately; fire watch and impairment procedure (NFPA 25 Ch. 15)'], ['Critical', 'Part of the system may not work correctly in a fire', 'Repair as soon as possible (generally within 30 days)'], ['Major', 'The system works, but the response may be delayed', 'Correct during the repair work'], ['Minor', 'No direct effect on the system in a fire', 'Correct at the next maintenance']], columnStyles: { 0: { cellWidth: 26 } } });
  const nt = (T0.notest || []).filter(r => v(r.item)); sub('3.4 Limitations and items not tested'); para('The results show the system condition at the time of the visit.'); if (nt.length) table({ head: [['Item', 'Reason', 'Next step']], body: nt.map(r => [T(r.item), T(r.reason), T(r.next)]) });
  // 7 results
  newPage(); sec('4. Inspection Results'); const resY = y, resPage = pg();
  const okl = (T0.ok || []).filter(r => v(r.text));
  const drawResults = pages => { table({ head: [['No.', 'Item', 'Deviation', 'Class', 'Remedy', 'Photos', 'Page']], body: items.map((it, i) => [String(it.no), T(it.name), T(it.x.dev), it.x.cls, T(it.x.remedy), String(it.photos.length), pages ? String(pages[i]) : '']), columnStyles: { 0: { cellWidth: 9, halign: 'center' }, 3: { cellWidth: 22 }, 5: { cellWidth: 13, halign: 'center' }, 6: { cellWidth: 11, halign: 'center' } } }); };
  if (items.length) drawResults(null); else para('No deficiency was found.');
  if (okl.length) { sub('Items checked with no deficiency'); table({ head: [['Item', 'Result']], body: okl.map(r => [T(r.text), 'Satisfactory']), columnStyles: { 1: { cellWidth: 32 } } }); }
  sub('Summary by class'); table({ head: [['Impairment', 'Critical', 'Major', 'Minor', 'Total']], body: [[...['Impairment', 'Critical', 'Major', 'Minor'].map(x => ({ content: String(c.n(x)), styles: { halign: 'center', fontStyle: 'bold', fillColor: COL[x][0], textColor: COL[x][1] } })), { content: String(items.length), styles: { halign: 'center', fontStyle: 'bold' } }]], clsCol: false });
  // item pages
  const itemPages = [];
  for (const it of items) {
    newPage(); itemPages.push(pg()); toc.push([`4.${it.no} Item ${it.no} - ${it.name}`, pg()]); bar(`4.${it.no} ITEM ${it.no} OF ${items.length} - ${it.name.toUpperCase()}`, K.std.split(',')[0].split(' (')[0]);
    const ph = it.photos.map((a, j) => [a, [`Photo ${it.no}.${j + 1}`, a.description || it.name]]);
    if (ph.length) await pics(ph.slice(0, 1), 1, 72);
    if (it.read.length) { const rr = []; for (let j = 0; j < it.read.length; j += 2) rr.push([it.read[j][0], it.read[j][1], (it.read[j + 1] || ['', ''])[0], (it.read[j + 1] || ['', ''])[1]]); kv(rr); }
    table({ body: [[{ content: 'Object', styles: { fontStyle: 'bold', fillColor: LG, cellWidth: 32 } }, T(it.name), { content: 'Class', styles: { fontStyle: 'bold', fillColor: LG, cellWidth: 20 } }, it.x.cls],
      [{ content: 'Deviation', styles: { fontStyle: 'bold', fillColor: LG } }, T(it.x.dev), { content: 'Remedy', styles: { fontStyle: 'bold', fillColor: LG } }, T(it.x.remedy)],
      ...[['Analysis', it.x.ana], ['Recommendation', it.x.rec], ['Reference', it.x.ref]].filter(r => v(r[1])).map(([k, t]) => [{ content: k, styles: { fontStyle: 'bold', fillColor: LG } }, { content: T(t), colSpan: 3 }])], columnStyles: { 3: { cellWidth: 40 } } });
    if (ph.length > 1) await pics(ph.slice(1, 3), 2, 46);
    for (let j = 3; j < ph.length; j += 6) { newPage(); bar(`4.${it.no} ITEM ${it.no} - ${it.name.toUpperCase()} - PHOTOS (CONTINUED)`, `Photos ${it.no}.${j + 1} - ${it.no}.${Math.min(ph.length, j + 6)}`); await pics(ph.slice(j, j + 6), 2, 62); }
  }
  // fill page numbers of the results table
  if (items.length) { const keep = y, kp = pg(); doc.setPage(resPage); y = resY; doc.setFillColor(255, 255, 255); drawResults(itemPages); doc.setPage(kp); y = keep; }
  // root cause + steps
  newPage(); sec('5. Root Cause Analysis');
  if (items.length) table({ head: [['Problem', 'Root cause', 'Effect']], body: items.map(it => [T(`${it.name}: ${it.x.dev}`), T([...(it.f.causes || []), v(it.f.cause_other)].filter(Boolean).join('; ') || 'To be confirmed during the repair'), T(it.x.effect || '-')]), columnStyles: { 0: { cellWidth: 60 } } }); else para('No deficiency was found.');
  sec('6. Corrective Steps'); if (c.steps.length) table({ head: [['Step', 'Work', 'By', 'Priority']], body: c.steps.map(([w, by, cl], i) => [String(i + 1), T(w), T(by), { content: CORR[cl] || cl, styles: { fillColor: COL[cl] ? COL[cl][0] : undefined, textColor: COL[cl] ? COL[cl][1] : 20, fontStyle: 'bold', halign: 'center' } }]), clsCol: false, columnStyles: { 0: { cellWidth: 12, halign: 'center' }, 2: { cellWidth: 32 }, 3: { cellWidth: 32 } } }); else para('No corrective work is needed.');
  // impairment + access
  newPage(); sec('7. Impairment and Safety Measures');
  const impItems = items.filter(it => it.x.cls === 'Impairment');
  if (impItems.length) { kv([['Impaired equipment', impItems.map(it => it.name).join(', ')], ['Impairment type', 'Emergency impairment - found during the diagnosis test'], ['Measures recommended', MEASURES.filter(([k]) => (T0.imp_m || {})[k]).map(([, l]) => l).join('; ') || 'Fire watch patrols until the system is restored'], ['Customer informed', [T0.imp_who, T0.imp_when].filter(Boolean).join(' - ') || '-'], ['Restored', T0.imp_restored || '__________ (date / time / by)']]);
    para('Until impairments are corrected, an impairment programme in line with NFPA 25 Chapter 15 should be followed, including notification of the parties concerned.', { fs: 7.2, grey: true }); }
  else para('No part of the system was found out of service.' + (c.n('Critical') ? ' Until the critical items are corrected, the building team should check the system daily and report any new fault immediately.' : ''));
  sec('8. Access Required from the Client'); const acc = ACCESS.filter(([k]) => (T0.access || {})[k]).map(([, l]) => l).concat(v(T0.access_other) ? [T0.access_other] : []);
  if (acc.length) { para('To carry out the corrective work, please arrange:'); acc.forEach(t => para('•  ' + t)); } else para('No special access is needed.');
  // conclusion + sign-off
  newPage(); sec('9. Conclusion and Recommendations'); para(c.txt('concl'));
  bar('SIGN-OFF'); const sig = h.signatures || {}; const ss = (R.staffSig(rep) || {}).s || {}, cs = (R.custSig(rep) || {}).s || {};
  table({ head: [['', 'Prepared by', 'Received by (customer)']], body: [['Name', T(ss.name || ''), T(cs.name || '')], ['Position', T(ss.position || ''), T(cs.position || '')], ['Company', T(company.name || ''), T(md.client)], ['Signature', '', ''], ['Date', ss.date ? fmtDate(ss.date) : '', cs.date ? fmtDate(cs.date) : '']], columnStyles: { 0: { fontStyle: 'bold', fillColor: LG, cellWidth: 30 } },
    didParseCell: d => { if (d.section === 'body' && d.row.index === 3) d.cell.styles.minCellHeight = 20; },
    didDrawCell: d => { if (d.section === 'body' && d.row.index === 3 && d.column.index > 0) { const s = d.column.index === 1 ? ss : cs; if (s.img) try { doc.addImage(s.img, 'PNG', d.cell.x + 2, d.cell.y + 1.5, 40, 16); } catch {} } } });
  // close-out
  newPage(); sec('10. Corrective Actions and Close-out'); para('This table is updated when each action is completed. An item is closed only after the corrected equipment has been re-tested and has passed.');
  const tgt = cl => { if (!md.date) return ''; const d = new Date(md.date); if (cl === 'Critical') d.setDate(d.getDate() + 30); else if (cl !== 'Impairment') return CORR[cl] || ''; return fmtDate(d.toISOString().slice(0, 10)); };
  if (items.length) table({ head: [['No.', 'Item', 'Class', 'Corrective action', 'Target', 'Corrected by', 'Date', 'Re-test']], body: items.map(it => [String(it.no), T(it.name), it.x.cls, T(it.x.remedy), tgt(it.x.cls), T(it.f.closed_by || ''), it.f.closed_on ? fmtDate(it.f.closed_on) : '', T(it.f.retest || '')]), columnStyles: { 0: { cellWidth: 9, halign: 'center' }, 2: { cellWidth: 21 } },
    didParseCell: d => { if (d.section === 'body' && d.column.index === 7) { if (d.cell.raw === 'Passed') { d.cell.styles.textColor = [13, 122, 82]; d.cell.styles.fontStyle = 'bold'; } if (d.cell.raw === 'Failed') { d.cell.styles.textColor = [196, 38, 29]; d.cell.styles.fontStyle = 'bold'; } } } });
  // appendix: site photos
  if (md.site_photos.length) { newPage(); sec('Appendix A - Photo record (site)'); await pics(md.site_photos.map((a, j) => [a, [`Photo A.${j + 1}`, a.description || 'Site photo']]), 3, 44); }
  // table of contents
  doc.setPage(tocPage); y = TOP + 9.5; doc.setFontSize(9.5); toc.forEach(([t, p]) => { doc.setFont('helvetica', 'normal'); doc.text(T(t), M + 2, y + 3); doc.text(String(p), W - M - 2, y + 3, { align: 'right' }); doc.setDrawColor(190); doc.setLineDashPattern([0.5, 0.8], 0); doc.line(M, y + 4.6, W - M, y + 4.6); doc.setLineDashPattern([], 0); y += 7; });
  // header and footer on every page except the cover
  const n = doc.internal.getNumberOfPages();
  for (let i = 1; i <= n; i++) { doc.setPage(i);
    if (i > 1) { if (logo) { let lh = 17, lw = lh * logo.w / logo.h; if (lw > 60) { lw = 60; lh = 60 * logo.h / logo.w; } doc.addImage(logo.data, logo.fmt, M, 6, lw, lh); }
      if (nameBlock) { const nh = 9.5, nw = nh * nameBlock.w / nameBlock.h; doc.addImage(nameBlock.data, 'PNG', W - M - nw, 9, nw, nh); } else { doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...NAVY); doc.text(company.name || '', W - M, 14, { align: 'right' }); doc.setTextColor(20); }
      doc.setDrawColor(...RED); doc.setLineWidth(0.9); doc.line(M, 25, W - M, 25); doc.setLineWidth(0.2); }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(90); doc.setDrawColor(210, 214, 222); doc.line(M, H - 12.5, W - M, H - 12.5);
    doc.text(T(`${no} | ${md.site} | ${K.title} Technical Report`), M, H - 7.5); doc.text(`Page ${i} of ${n}`, W - M, H - 7.5, { align: 'right' }); doc.setTextColor(20); }
  doc.setProperties({ title: DF.Render.fileName(no, md.site).replace(/\.pdf$/, ''), subject: `${K.title} Technical Report`, creator: 'DF Fire Safety app' });
  return doc;
};
// ---------- on-screen preview (same content as the PDF)
DF.Tech.html = function (rep, company, photoSrc) {
  const md = model(rep); const { c, K, items, T: T0 } = md; const e = esc; const h = rep.header || {};
  const cl = x => `<td class="c tr-${tagCls(x)}">${e(x)}</td>`;
  const bar = t => `<div class="sec-title">${e(t)}</div>`;
  const kv = rows => `<table class="info"><tbody>${rows.filter(r => v(r[1])).map(([k, x]) => `<tr><td class="k">${e(k)}</td><td>${e(x)}</td></tr>`).join('')}</tbody></table>`;
  const img = (a, cap) => `<figure class="tr-ph"><img src="${photoSrc(a)}" alt=""><figcaption><b>${e(cap[0])}</b> – ${e(cap[1])}</figcaption></figure>`;
  let o = `<div class="tr-cover"><h2>${e(K.title)} – Technical Report</h2><div class="tr-subt">Diagnosis Test, Findings and Recommendations</div>${kv([['Submitted to', md.client], ['Site', md.site], ['Report No.', DF.repNo(rep)], ['Visit date', md.date ? fmtDate(md.date) : ''], ['Reference standards', K.std]])}
    <div class="tr-status ${c.status === 'NORMAL' ? 'ok' : ''}"><b>STATUS: ${c.status}</b> ${e(c.txt('status_long'))}</div></div>`;
  o += bar('1. EXECUTIVE SUMMARY') + (items.length ? `<table><thead><tr><th>Finding</th><th>Equipment</th><th>Class</th><th>Correct by</th></tr></thead><tbody>${items.map(it => `<tr><td>${e(it.x.dev)}</td><td>${e(it.name)}</td>${cl(it.x.cls)}<td class="c">${e(CORR[it.x.cls] || '')}</td></tr>`).join('')}</tbody></table>` : '') +
    `<p><b>Key findings:</b> ${e(c.txt('key'))}</p><p><b>Action needed:</b> ${e(c.txt('action'))}</p><p><b>Safety note:</b> ${e(c.txt('safety'))}</p>`;
  o += bar('2. INTRODUCTION') + kv([['Customer representative', T0.rep_name], ['Reason for visit', T0.reason], ['Visit time', T0.time], ['Inspection team', T0.team], ['Site condition', T0.condition]]);
  const eq = (T0.equip || []).filter(r => v(r.name)); if (eq.length) o += `<table><thead><tr><th>Equipment</th><th>Make / model</th><th>Location</th><th>Details</th></tr></thead><tbody>${eq.map(r => `<tr><td>${e(r.name)}</td><td>${e(r.model)}</td><td>${e(r.location)}</td><td>${e(r.details)}</td></tr>`).join('')}</tbody></table>`;
  const nf = (T0.notif || []).filter(r => v(r.who)); if (nf.length) o += `<table><thead><tr><th>Who was told</th><th>When</th><th>How</th><th>Subject</th></tr></thead><tbody>${nf.map(r => `<tr><td>${e(r.who)}</td><td>${e(r.when)}</td><td>${e(r.how)}</td><td>${e(r.subject)}</td></tr>`).join('')}</tbody></table>`;
  const ins = (T0.instr || []).filter(r => r.used && v(r.name)); o += bar('3. DIAGNOSIS SCOPE') + `<ul>${K.scope.map(x => `<li>${e(x)}</li>`).join('')}</ul><p>${e(K.tech)}</p>` + (ins.length ? `<table><thead><tr><th>Test equipment</th><th>Model / serial</th><th>Calibration</th></tr></thead><tbody>${ins.map(r => `<tr><td>${e(r.name)}</td><td>${e(r.model)}</td><td>${e(r.cal)}</td></tr>`).join('')}</tbody></table>` : '');
  const nt = (T0.notest || []).filter(r => v(r.item)); if (nt.length) o += `<table><thead><tr><th>Not tested</th><th>Reason</th><th>Next step</th></tr></thead><tbody>${nt.map(r => `<tr><td>${e(r.item)}</td><td>${e(r.reason)}</td><td>${e(r.next)}</td></tr>`).join('')}</tbody></table>`;
  o += bar('4. INSPECTION RESULTS') + (items.length ? `<table><thead><tr><th>No.</th><th>Item</th><th>Deviation</th><th>Class</th><th>Remedy</th><th>Photos</th></tr></thead><tbody>${items.map(it => `<tr><td class="c">${it.no}</td><td>${e(it.name)}</td><td>${e(it.x.dev)}</td>${cl(it.x.cls)}<td>${e(it.x.remedy)}</td><td class="c">${it.photos.length}</td></tr>`).join('')}</tbody></table>` : '<p>No deficiency was found.</p>');
  const okl = (T0.ok || []).filter(r => v(r.text)); if (okl.length) o += `<table><thead><tr><th>Checked – no deficiency</th><th>Result</th></tr></thead><tbody>${okl.map(r => `<tr><td>${e(r.text)}</td><td class="c tr-min">Satisfactory</td></tr>`).join('')}</tbody></table>`;
  items.forEach(it => { o += `<div class="sec-block new-page">${bar(`4.${it.no} ITEM ${it.no} OF ${items.length} – ${it.name.toUpperCase()}`)}${it.photos[0] ? `<div class="tr-main">${img(it.photos[0], [`Photo ${it.no}.1`, it.photos[0].description || it.name])}</div>` : ''}
      ${it.read.length ? `<table class="info"><tbody>${it.read.map(([k, x]) => `<tr><td class="k">${e(k)}</td><td>${e(x)}</td></tr>`).join('')}</tbody></table>` : ''}
      <table class="info"><tbody><tr><td class="k">Class</td>${cl(it.x.cls)}</tr><tr><td class="k">Deviation</td><td>${e(it.x.dev)}</td></tr><tr><td class="k">Remedy</td><td>${e(it.x.remedy)}</td></tr><tr><td class="k">Analysis</td><td>${e(it.x.ana)}</td></tr><tr><td class="k">Recommendation</td><td>${e(it.x.rec)}</td></tr><tr><td class="k">Reference</td><td>${e(it.x.ref)}</td></tr></tbody></table>
      ${it.photos.length > 1 ? `<div class="tr-grid">${it.photos.slice(1).map((a, j) => img(a, [`Photo ${it.no}.${j + 2}`, a.description || it.name])).join('')}</div>` : ''}</div>`; });
  o += bar('5. ROOT CAUSE ANALYSIS') + (items.length ? `<table><thead><tr><th>Problem</th><th>Root cause</th><th>Effect</th></tr></thead><tbody>${items.map(it => `<tr><td>${e(it.name + ': ' + it.x.dev)}</td><td>${e([...(it.f.causes || []), v(it.f.cause_other)].filter(Boolean).join('; ') || 'To be confirmed')}</td><td>${e(it.x.effect)}</td></tr>`).join('')}</tbody></table>` : '<p>–</p>');
  o += bar('6. CORRECTIVE STEPS') + `<table><thead><tr><th>Step</th><th>Work</th><th>By</th><th>Priority</th></tr></thead><tbody>${c.steps.map(([w, by, x], i) => `<tr><td class="c">${i + 1}</td><td>${e(w)}</td><td>${e(by)}</td><td class="c tr-${tagCls(x)}">${e(CORR[x] || x)}</td></tr>`).join('')}</tbody></table>`;
  o += bar('7. IMPAIRMENT AND SAFETY MEASURES') + (c.n('Impairment') ? kv([['Measures', MEASURES.filter(([k]) => (T0.imp_m || {})[k]).map(([, l]) => l).join('; ') || 'Fire watch patrols until restored'], ['Customer informed', [T0.imp_who, T0.imp_when].filter(Boolean).join(' – ')], ['Restored', T0.imp_restored || '—']]) : '<p>No part of the system was found out of service.</p>');
  const acc = ACCESS.filter(([k]) => (T0.access || {})[k]).map(([, l]) => l).concat(v(T0.access_other) ? [T0.access_other] : []); o += bar('8. ACCESS REQUIRED FROM THE CLIENT') + (acc.length ? `<ul>${acc.map(x => `<li>${e(x)}</li>`).join('')}</ul>` : '<p>No special access is needed.</p>');
  o += bar('9. CONCLUSION AND RECOMMENDATIONS') + `<p>${e(c.txt('concl').replace(/<[^>]+>/g, ''))}</p>`;
  o += bar('10. CORRECTIVE ACTIONS AND CLOSE-OUT') + (items.length ? `<table><thead><tr><th>No.</th><th>Item</th><th>Class</th><th>Corrective action</th><th>Corrected by</th><th>Date</th><th>Re-test</th></tr></thead><tbody>${items.map(it => `<tr><td class="c">${it.no}</td><td>${e(it.name)}</td>${cl(it.x.cls)}<td>${e(it.x.remedy)}</td><td>${e(it.f.closed_by || '')}</td><td>${it.f.closed_on ? fmtDate(it.f.closed_on) : ''}</td><td>${e(it.f.retest || '')}</td></tr>`).join('')}</tbody></table>` : '');
  if (md.site_photos.length) o += bar('APPENDIX A – PHOTO RECORD (SITE)') + `<div class="tr-grid">${md.site_photos.map((a, j) => img(a, [`Photo A.${j + 1}`, a.description || 'Site photo'])).join('')}</div>`;
  return `<div class="tr-rep">${o}</div>`;
};
})();
