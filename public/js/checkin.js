'use strict';
const requested = new URLSearchParams(location.search).get('e');
let current = null,
  phase = 'OFFLINE',
  selected = null,
  polling = false,
  lookupBusy = false,
  saving = false;
function allowed() {
  return ['OPEN', 'LATE'].includes(phase);
}
function refreshButtons() {
  const can = allowed() && !lookupBusy && !saving;
  $('find').disabled = !can;
  $('student-id').disabled = !can;
  $('save-check').disabled = !can || !selected || selected.event.event_id !== current?.event_id;
  $('pin').disabled = !can;
  $('back-check').disabled = saving;
}
function resetCheck() {
  selected = null;
  $('checking').hidden = false;
  $('confirm').hidden = true;
  $('receipt').hidden = true;
  $('pin').value = '';
  refreshButtons();
}
function displayState() {
  const b = $('event-state');
  b.className = 'badge ' + phase;
  b.textContent = stateText[phase];
  $('check-notice').className =
    'notice ' + (phase === 'OFFLINE' ? 'error' : allowed() ? 'success' : 'warning');
  $('check-notice').textContent = allowed()
    ? 'ระบบพร้อมบันทึกการเช็กชื่อ'
    : phase === 'OFFLINE'
      ? 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่ ระบบจะตรวจสอบอัตโนมัติ'
      : stateText[phase] + ' — ยังไม่สามารถตรวจสอบรหัสหรือบันทึกได้';
  $('clock').textContent = phase === 'OFFLINE' ? '--:--:--' : clock();
  $('count-label').textContent = phase === 'WAITING' ? 'เปิดในอีก' : 'ปิดในอีก';
  $('countdown').textContent = phase === 'OFFLINE' ? '—' : countdown(current, phase);
  refreshButtons();
}
let annKey = '', revision='', failures=0;
async function poll() {
  if (polling || document.hidden) return;
  polling = true;
  try {
    const d = await api('getActiveEvent', {revision}, { retry: false });
    serverOffset=d.serverTime-Date.now(); failures=0;
    if(d.notModified) return;
    revision=d.revision||'';
    const prev = current?.event_id;
    current = d.event;
    phase = d.state;
    if (requested && requested !== current?.event_id) {
      phase = 'NO_EVENT';
      current = null;
      $('welcome').textContent = 'QR นี้ไม่ตรงกับกิจกรรมหลัก';
    }
    $('late').textContent = current ? 'เริ่มสาย ' + current.late_time + ' น.' : '';
    $('came').textContent =
      d.summary && current ? 'มาแล้ว ' + d.summary.attended + '/' + d.summary.total + ' คน' : '';
    serverOffset = d.serverTime - Date.now();
    applySettings(d.settings);
    $('event-name').textContent = current?.event_name || 'ยังไม่มีกิจกรรม';
    $('description').textContent = current?.description || 'ตรวจสอบสถานะกิจกรรมและเวลาการเช็กชื่อ';
    $('event-date').textContent = current ? 'วันที่ ' + fmtDate(current.event_date) : 'วันที่ —';
    $('event-hours').textContent = current ? current.start_time + ' – ' + current.end_time + ' น.' : 'เวลา —';
    $('welcome').textContent =
      requested && !current
        ? 'QR นี้ไม่ตรงกับกิจกรรมหลัก'
        : d.settings.welcome_text || 'เช็กชื่อเข้าร่วมกิจกรรม';
    $('contact').textContent = d.settings.contact || '';
    renderImage($('cover'), d.settings.cover || current?.poster);
    $('poster-card').hidden = !current?.poster;
    renderImage($('poster'), current?.poster);
    if (selected && (!current || prev !== current.event_id)) {
      resetCheck();
      toast('กิจกรรมเปลี่ยนแล้ว โปรดตรวจสอบข้อมูลอีกครั้ง', 'error');
    }
    if (selected) {
      $('confirm-notice').hidden = allowed();
      $('confirm-notice').textContent = allowed() ? '' : 'ขณะนี้ไม่สามารถบันทึกได้';
    }
    const key = JSON.stringify(d.announcements);
    if (key !== annKey) {
      annKey = key;
      $('announcement-section').hidden = !d.announcements.length;
      $('announcements').innerHTML = d.announcements
        .map(
          (a, i) =>
            '<article class="card announcement"><img id="ann-' +
            i +
            '" alt="รูปประกาศ" hidden><h3>' +
            esc(a.title) +
            '</h3><p>' +
            esc(a.body) +
            '</p></article>',
        )
        .join('');
      d.announcements.forEach((a, i) => renderImage($('ann-' + i), a.image));
    }
  } catch (e) {
    phase = 'OFFLINE'; revision=''; failures++;
    if (selected) {
      $('confirm-notice').hidden = false;
      $('confirm-notice').textContent = 'การเชื่อมต่อขัดข้อง';
    }
  } finally {
    polling = false;
    displayState();
  }
}
$('student-id').addEventListener('input', (e) => (e.target.value = normalId(e.target.value)));
$('lookup').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!allowed() || lookupBusy) return;
  lookupBusy = true;
  refreshButtons();
  try {
    const id = $('student-id').value;
    if (id.replace(/\D/g, '').length !== 10) throw Error('กรุณากรอกรหัสนักศึกษา 10 หลัก');
    const eventId = current.event_id;
    const s = await api('getStudentById', { studentId: id, eventId });
    if (!allowed() || current?.event_id !== eventId) throw Error('กิจกรรมเปลี่ยนหรือปิดแล้ว');
    selected = s;
    $('student-details').innerHTML = [
      ['รหัสนักศึกษา', s.student_id],
      ['ชื่อย่อ', s.full_name],
      ['กิจกรรม', s.event.event_name],
      ['วันที่', fmtDate(s.event.event_date)],
    ]
      .map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v || '—') + '</dd>')
      .join('');
    $('pin-group').hidden = !s.event.requiresPin;
    $('pin').required = s.event.requiresPin;
    $('checking').hidden = true;
    $('confirm').hidden = false;
    $('confirm-notice').hidden = true;
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    lookupBusy = false;
    refreshButtons();
  }
});
$('back-check').onclick = resetCheck;
$('submit-check').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!allowed() || saving || !selected) return;
  saving = true;
  refreshButtons();
  try {
    const s = selected,
      r = await api('saveAttendance', {
        studentId: s.student_id,
        eventId: s.event.event_id,
        ticket: s.ticket,
        pin: $('pin').value,
      });
    $('receipt').innerHTML =
      '<div class="stack center"><div class="receipt-mark">✓</div><h2>' +
      esc(r.duplicate ? 'คุณเช็กชื่อไว้แล้ว' : 'บันทึกการเช็กชื่อสำเร็จ') +
      '</h2><p class="muted">' +
      esc(r.name) +
      '</p></div><dl class="pairs">' +
      [
        ['กิจกรรม', r.event],
        ['วันที่', fmtDate(r.date)],
        ['เวลา', r.time || '—'],
        ['สถานะ', r.status],
        ['รหัสอ้างอิง', r.reference],
      ]
        .map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd>')
        .join('') +
      '</dl><button id="home-check" class="btn wide">กลับหน้าแรก</button>';
    $('checking').hidden = true;
    $('confirm').hidden = true;
    $('receipt').hidden = false;
    $('home-check').onclick = () => {
      $('student-id').value = '';
      resetCheck();
    };
    selected = null;
  } catch (err) {
    toast(err.message, 'error');
    if (['EVENT_CHANGED', 'REVERIFY'].includes(err.code)) resetCheck();
    if (err.code === 'CLOSED') poll();
  } finally {
    saving = false;
    refreshButtons();
  }
});
setInterval(displayState, 1000);
async function loop(){await poll();setTimeout(loop,pollDelay(failures));}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll();});
window.addEventListener('online', poll);
window.addEventListener('offline', () => {
  phase = 'OFFLINE'; revision='';
  displayState();
});
loop();
