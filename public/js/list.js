'use strict';
// Anonymous visitors retain the existing public privacy setting.
// Authenticated VIEWER/ADMIN/SUPER_ADMIN users get the complete current event roster.
let listPage = 1,
  loadSeq = 0,
  listBusy = false,
  rosterData = null,
  rosterFingerprint = '', rosterRevision='', publicRevision='',
  staffMode = !!sessionToken;
const params = new URLSearchParams(location.search);
let filtered = [],
  initial = true,
  failures = 0,
  queued = false,
  fixing,
  lastSuccess = 0;
const cols = [
  'student_id',
  'full_name',
  'nickname',
  'year',
  'faculty',
  'department',
  'time',
  'state',
  'reason',
];
const labels = [
  'รหัสนักศึกษา',
  'ชื่อ–นามสกุล',
  'ชื่อเล่น',
  'ชั้นปี',
  'คณะ',
  'ฝ่าย',
  'เวลา',
  'สถานะ',
  'เหตุผล',
];
const groupOpen = new Map();
const staffStates = ['มา', 'มาสาย', 'ยังไม่เช็กชื่อ', 'ขาด', 'ลา', 'สถานะอื่น'];
const waitingState = 'ยังไม่เช็กชื่อ';
function setStaffUI(staff) {
  $('controls').hidden = true;
  $('pick').replaceChildren();
  $('warning').textContent = '';
  filtered = [];
  $('correct').close();
  staffMode = staff;
  failures = 0;
  loadSeq++;
  listBusy = false;
  rosterData = null;
  rosterFingerprint = ''; rosterRevision=''; publicRevision='';
  groupOpen.clear();
  $('q').value = '';
  $('department').innerHTML = options([], '', 'ทุกฝ่าย');
  $('status').innerHTML = options(staff ? staffStates : ['มา', 'มาสาย'], '', 'ทุกสถานะ');
  $('list-eyebrow').textContent = staff ? 'ทีมทะเบียน · กิจกรรมที่เลือก' : 'กิจกรรมปัจจุบัน';
  $('list-heading').textContent = staff ? 'รายชื่อผู้มีสิทธิ์ทุกคน แยกตามฝ่าย' : 'รายชื่อผู้เข้าร่วม';
  $('registry-title').textContent = staff ? 'โหมดทีมทะเบียน' : 'สำหรับทีมทะเบียน';
  $('registry-help').textContent = staff
    ? 'บัญชีที่ได้รับอนุญาตสามารถดูรายชื่อทั้งหมด'
    : 'เข้าสู่ระบบเพื่อดูรายชื่อและสถานะของผู้มีสิทธิ์ทุกคนแยกตามฝ่าย';
  $('staff-toggle').hidden = staff;
  $('staff-pw').hidden = $('staff-logout').hidden = !staff;
  $('staff-login').hidden = true;
  $('list-filters').hidden = true;
  $('list-pages').hidden = true;
  $('roster-actions').hidden = true;
  $('live-update').hidden = true;
  $('list-stats').innerHTML = '';
  $('results').innerHTML = skeleton();
  $('updated').textContent = '';
  listPage = 1;
}
function renderTotal(s) {
  const c = s.counts || {};
  return (
    statsCard('มาแล้ว / ผู้มีสิทธิ์', fmtNum(s.attended) + '/' + fmtNum(s.total), 'green') +
    statsCard('ยังไม่มา', fmtNum(s.remaining ?? s.total - s.attended), 'orange') +
    statsCard('ตรงเวลา', fmtNum(c['มา']), 'green') +
    statsCard('มาสาย', fmtNum(c['มาสาย']), 'orange') +
    statsCard('ยังไม่เช็กชื่อ', fmtNum(c[waitingState]), 'accent') +
    statsCard('ขาด', fmtNum(c['ขาด']), 'red') +
    statsCard('ลา', fmtNum(c['ลา'])) +
    (s.unknown ? statsCard('สถานะอื่น', fmtNum(s.unknown)) : '')
  );
}
function updateOptions(groups) {
  const old = $('department').value;
  const values = groups.map((g) => ({ value: 'd:' + g.key, label: g.name }));
  const next = options(values, values.some((v) => v.value === old) ? old : '', 'ทุกฝ่าย');
  if ($('department').innerHTML !== next) $('department').innerHTML = next;
}
function rosterStatusLabel(state) {
  return state === 'มา' ? 'มาแล้ว' : state;
}
function groupSummary(g) {
  const s = g.summary,
    c = s.counts || {},
    total = Number(s.total) || 0,
    attended = Number(s.attended) || 0,
    remaining = Math.max(0, total - attended);
  const width = total ? Math.min(100, (attended / total) * 100) : 0;
  return (
    '<div class="roster-group-head"><div><strong class="roster-group-name">' +
    esc(g.name) +
    '</strong><p class="muted">ตรงเวลา ' +
    fmtNum(c['มา']) +
    ' · มาสาย ' +
    fmtNum(c['มาสาย']) +
    ' · ยังไม่เช็กชื่อ ' +
    fmtNum(c[waitingState]) +
    ' · ขาด ' +
    fmtNum(c['ขาด']) +
    ' · ลา ' +
    fmtNum(c['ลา']) +
    (s.unknown ? ' · อื่น ๆ ' + fmtNum(s.unknown) : '') +
    '</p></div><div class="roster-counts"><div><b>' +
    fmtNum(attended) +
    '/' +
    fmtNum(total) +
    '</b><small>มาแล้ว / ทั้งหมด</small></div><div><b class="remaining-number">' +
    fmtNum(remaining) +
    '</b><small>ยังไม่มา (คน)</small></div></div></div><div class="bar-track roster-track" role="progressbar" aria-label="' +
    esc(g.name) +
    ' มาแล้ว" aria-valuenow="' +
    attended +
    '" aria-valuemin="0" aria-valuemax="' +
    Math.max(1, total) +
    '"><div class="bar-fill" style="width:' +
    width +
    '%"></div></div>'
  );
}
function drawRoster() {
  if (!rosterData || !staffMode) return;
  const selected = $('department').value,
    status = $('status').value,
    q = $('q').value.trim().toLocaleLowerCase('th');
  const groups = rosterData.groups || [];
  $('results')
    .querySelectorAll('details.roster-group')
    .forEach((el) => groupOpen.set(el.dataset.group, el.open));
  filtered = [];
  const canEdit = rosterData.viewer.can_correct || ['SUPER_ADMIN', 'ADMIN'].includes(rosterData.viewer.role);
  const order = $('sort').value;
  let visible = 0,
    groupCount = 0;
  const html = groups
    .map((g) => {
      const key = 'd:' + g.key;
      if (selected && selected !== key) return '';
      const people = g.members.filter(
        (r) =>
          (!$('absent').checked || !['มา', 'มาสาย'].includes(r.state)) &&
          (!status || r.state === status) &&
          (!q ||
            [r.full_name, r.nickname, r.student_id, String(r.student_id).replace(/-/g, ''), g.name].some(
              (v) => String(v).toLocaleLowerCase('th').includes(q),
            )),
      );
      people.sort((a, b) => String(a[order] || '').localeCompare(b[order] || '', 'th', { numeric: true }));
      const base = filtered.length;
      filtered.push(...people);
      if (!people.length) return '';
      visible += people.length;
      groupCount++;
      const open = groupOpen.get(key) !== false;
      return (
        '<details class="roster-group" data-group="' +
        esc(key) +
        '" ' +
        (open ? 'open' : '') +
        '><summary>' +
        groupSummary(g) +
        '</summary><div class="roster-group-body">' +
        table(
          ['ลำดับ', ...labels, ...(canEdit ? ['จัดการ'] : [])],
          people,
          (r, i) =>
            td(i + 1) +
            cols.map((k) => (k === 'state' ? '<td>' + badge(r.state) + '</td>' : td(r[k]))).join('') +
            (canEdit
              ? '<td><button class="btn small secondary" data-correct="' +
                (base + i) +
                '">แก้ไข</button></td>'
              : ''),
        ) +
        '</div></details>'
      );
    })
    .join('');
  const scrolls = new Map(
      [...$('results').querySelectorAll('.table-wrap')].map((el) => [
        el.closest('details').dataset.group,
        [el.scrollLeft, el.scrollTop],
      ]),
    ),
    y = window.scrollY;
  const focus = document.activeElement?.closest('details')?.dataset.group;
  $('results').innerHTML =
    html ||
    '<p class="empty">' +
      esc(rosterData.event ? 'ไม่พบรายชื่อที่ตรงกับตัวกรอง' : 'ยังไม่มีกิจกรรมหลัก') +
      '</p>';
  $('results')
    .querySelectorAll('.table-wrap')
    .forEach((el, i) => {
      [el.scrollLeft, el.scrollTop] = scrolls.get(el.closest('details').dataset.group) || [0, 0];
      if (focus === el.closest('details').dataset.group)
        el.closest('details').querySelector('summary').focus({ preventScroll: true });
    });
  window.scrollTo({ top: y, behavior: 'instant' });
  $('roster-filter-count').textContent =
    'แสดง ' +
    fmtNum(visible) +
    ' จาก ' +
    fmtNum(rosterData.summary?.total) +
    ' คน · ' +
    fmtNum(groupCount) +
    ' ฝ่าย';
}
function showRoster(d) {
  const oldEvent = rosterData?.event?.event_id;
  if (oldEvent && oldEvent !== d.event?.event_id) {
    groupOpen.clear();
    $('results').innerHTML = '';
  }
  rosterData = d;
  lastSuccess = Date.now();
  $('controls').hidden = false;
  $('warning').textContent = d.legacy
    ? 'ข้อมูลสิทธิ์ย้อนหลังไม่ครบหรือสร้างย้อนหลัง โปรดตรวจสอบก่อนใช้งาน'
    : '';
  $('status').innerHTML = options(
    [...new Set([...staffStates, ...d.extra, ...d.groups.flatMap((g) => g.members.map((m) => m.state))])],
    $('status').value,
    'ทุกสถานะ',
  );
  $('list-event').textContent = d.event
    ? d.event.event_name + ' · ' + fmtDate(d.event.event_date)
    : 'ยังไม่มีกิจกรรมหลัก';
  $('list-state').innerHTML = badge(d.state);
  $('registry-help').textContent =
    (d.viewer?.display_name || d.viewer?.username || 'ทีมทะเบียน') +
    ' · ' +
    (d.viewer?.role || '') +
    ' · ข้อมูลสำหรับผู้ได้รับอนุญาต';
  $('list-stats').innerHTML = renderTotal(d.summary);
  $('list-mode').textContent =
    'แสดงผู้มีสิทธิ์ทั้งหมดในกิจกรรมที่เลือก • จำนวนมาแล้วรวมตรงเวลาและมาสาย • ยังไม่มารวมผู้ที่ยังไม่เช็กชื่อ ขาด ลา และสถานะอื่น';
  $('list-filters').hidden = false;
  $('list-pages').hidden = true;
  $('roster-actions').hidden = false;
  $('live-update').hidden = false;
  $('live-update').className = 'notice success';
  $('live-update').textContent =
    '● อัปเดตอัตโนมัติทุก '+ Math.round(pollDelay()/1000)+' วินาที · ' +
    (d.legacy ? 'รายชื่อกิจกรรมเดิมสร้างย้อนหลังจากข้อมูลที่มี' : 'กำลังติดตามสถานะจากเซิร์ฟเวอร์');
  updateOptions(d.groups || []);
  if (initial && params.has('d')) $('department').value = 'd:' + params.get('d');
  initial = false;
  // Keep expanded groups/scroll stable when no membership or status changed.
  const fingerprint = JSON.stringify([d.event?.event_id, d.state, d.groups]);
  if (rosterFingerprint !== fingerprint) {
    rosterFingerprint = fingerprint;
    drawRoster();
  }
  $('updated').textContent = 'ข้อมูลล่าสุดจากเซิร์ฟเวอร์: ' + d.asOf;
}
function showPublic(d) {
  $('list-event').textContent = d.event || 'ยังไม่มีกิจกรรม';
  $('list-state').innerHTML = badge(d.state);
  $('list-stats').innerHTML =
    d.mode === 'off'
      ? ''
      : statsCard('เข้าร่วมแล้ว', fmtNum(d.total), 'green') +
        statsCard('มาสาย', fmtNum(d.late), 'orange') +
        statsCard('ตรงเวลา', fmtNum(d.total - d.late), 'accent');
  $('list-mode').textContent =
    d.mode === 'off'
      ? 'ผู้ดูแลปิดหน้ารายชื่อสาธารณะ'
      : d.mode === 'count'
        ? 'แสดงจำนวนเท่านั้นเพื่อความเป็นส่วนตัว'
        : 'แสดงชื่อแบบย่อ โดยไม่เปิดเผยรหัสนักศึกษา';
  $('list-filters').hidden = d.mode !== 'names';
  $('list-pages').hidden = d.mode !== 'names';
  $('roster-actions').hidden = true;
  $('live-update').hidden = true;
  if (d.mode === 'names') {
    const old = $('department').value;
    $('department').innerHTML = options(d.departments || [], old, 'ทุกฝ่าย');
    $('results').innerHTML = table(
      ['ชื่อ', 'ฝ่าย', 'สถานะ'],
      d.items,
      (r) => td(r.name) + td(r.department) + '<td>' + badge(r.status) + '</td>',
    );
    pager($('list-pages'), { total: d.filteredTotal, page: d.page, limit: d.limit || 20 }, loadList);
  } else
    $('results').innerHTML =
      '<p class="empty">' +
      esc(d.mode === 'off' ? 'การแสดงข้อมูลถูกปิด' : 'ไม่มีการเปิดเผยรายชื่อสาธารณะ') +
      '</p>';
  $('updated').textContent =
    'อัปเดตล่าสุด ' + new Date().toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok' });
}
async function loadList(page = listPage) {
  if (listBusy) {
    queued = true;
    return;
  }
  const seq = ++loadSeq,
    privateView = staffMode;
  listBusy = true;
  listPage = page;
  try {
    if (privateView) {
      if (!$('pick').options.length) {
        let pageNo = 1,
          events = [],
          res;
        do {
          res = await adminApi('getEvents', { limit: 200, page: pageNo++, archived: 'all' });
          events.push(...res.items);
        } while (events.length < res.total && res.items.length);
        if (seq !== loadSeq) return;
        $('pick').innerHTML = options(
          events.map((e) => ({
            value: e.event_id,
            label: e.event_name + ' · ' + e.event_date + ' · ' + e.event_id.slice(0, 6),
          })),
          params.get('e') || '',
          'ติดตามกิจกรรมหลัก',
        );
      }
      const eventId = $('pick').value;
      const d = await api('getLiveRoster', { eventId,revision:rosterRevision }, { admin: true, retry: false });
      if (seq !== loadSeq || !staffMode || !sessionToken) return;
      if (eventId === $('pick').value) {
        rosterRevision=d.revision||'';
        if(d.notModified){lastSuccess=Date.now();$('updated').textContent='ข้อมูลล่าสุดจากเซิร์ฟเวอร์: '+d.asOf; $('live-update').className='notice success';}
        else showRoster(d);
        failures = 0;
      }
    } else {
      const d = await api(
        'getAttendees',
        { page, limit: 20, q: $('q').value, department: $('department').value, status: $('status').value,revision:publicRevision },
        { retry: false },
      );
      if (seq !== loadSeq || staffMode) return;
      publicRevision=d.revision||''; failures=0;
      if(!d.notModified)showPublic(d);
    }
  } catch (e) {
    if (seq !== loadSeq) return;
    failures++; rosterRevision=''; publicRevision='';
    if (privateView && ['AUTH', 'FORBIDDEN'].includes(e.code)) {
      setToken('');
      setStaffUI(false);
      $('staff-error').textContent = 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่';
      $('staff-error').hidden = false;
      $('staff-login').hidden = false;
      loadList(1);
      return;
    }
    $('list-state').innerHTML = badge('OFFLINE');
    $('updated').textContent = 'ข้อมูลอาจไม่เป็นปัจจุบัน — ' + e.message;
    if (privateView && rosterData) {
      $('live-update').hidden = false;
      $('live-update').className = 'notice warning';
      $('live-update').textContent = 'การเชื่อมต่อขัดข้อง ข้อมูลด้านล่างเป็นข้อมูลครั้งล่าสุด';
    } else $('results').innerHTML = '<div class="notice error">' + esc(e.message) + '</div>';
  } finally {
    if (seq === loadSeq) {
      listBusy = false;
      if (queued) {
        queued = false;
        loadList();
      }
    }
  }
}
$('staff-toggle').onclick = () => {
  $('staff-login').hidden = !$('staff-login').hidden;
  if (!$('staff-login').hidden) $('staff-user').focus();
};
$('staff-login').onsubmit = (e) => {
  e.preventDefault();
  $('staff-error').hidden = true;
  busy($('staff-submit'), async () => {
    try {
      const d = await api('login', {
        username: $('staff-user').value.trim(),
        password: $('staff-password').value,
      });
      $('staff-password').value = '';
      setToken(d.token);
      setStaffUI(true);
      await loadList(1);
    } catch (err) {
      $('staff-error').textContent = err.message;
      $('staff-error').hidden = false;
    }
  });
};
$('staff-logout').onclick = () => {
  const request = api('logout', {}, { admin: true, retry: false });
  setToken('');
  setStaffUI(false);
  loadList(1);
  request.catch(() =>
    toast('ปิดการแสดงข้อมูลในเครื่องนี้แล้ว แต่ไม่สามารถยืนยันการยกเลิกเซสชันบนเซิร์ฟเวอร์ได้', 'error'),
  );
};
window.addEventListener('pnn-auth-expired', () => {
  if (!staffMode) return;
  setStaffUI(false);
  $('staff-error').textContent = 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่';
  $('staff-error').hidden = false;
  $('staff-login').hidden = false;
  loadList(1);
});
$('q').oninput = debounce(() => (staffMode ? drawRoster() : loadList(1)), 200);
$('department').onchange = $('status').onchange = () => (staffMode ? drawRoster() : loadList(1));
$('refresh-list').onclick = () => {
  if (!listBusy) loadList();
};
$('expand-all').onclick = () => {
  $('results')
    .querySelectorAll('details.roster-group')
    .forEach((el) => {
      el.open = true;
      groupOpen.set(el.dataset.group, true);
    });
};
$('collapse-all').onclick = () => {
  $('results')
    .querySelectorAll('details.roster-group')
    .forEach((el) => {
      el.open = false;
      groupOpen.set(el.dataset.group, false);
    });
};
setStaffUI(staffMode);
api('getActiveEvent', {}, { retry: false })
  .then((d) => applySettings(d.settings))
  .catch(() => {});
loadList(1);

async function poll() {
  if (!document.hidden && !listBusy) await loadList();
  setTimeout(poll, pollDelay(failures));
}
setTimeout(poll,pollDelay());
window.addEventListener('online', () => loadList());
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) loadList();
});
setInterval(() => {
  if (rosterData && Date.now() - lastSuccess > pollDelay()+15000) {
    $('live-update').className = 'notice warning';
    $('live-update').textContent = 'ข้อมูลอาจเก่า กำลังรอการเชื่อมต่อ';
  }
}, 2000);
$('pick').onchange = () => {
  rosterFingerprint = ''; rosterRevision=''; publicRevision='';
  rosterData = null;
  filtered = [];
  $('results').innerHTML = skeleton();
  $('list-stats').replaceChildren();
  $('list-event').textContent = 'กำลังโหลด…';
  loadList(1);
};
$('sort').onchange = $('absent').onchange = drawRoster;
$('export').onclick = () => {
  if (!rosterData?.event || !filtered.length) return toast('ไม่พบรายชื่อให้ส่งออก');
  csvDownload(
    'registration.csv',
    ['กิจกรรม', 'Event ID', ...labels],
    filtered.map((r) => [rosterData.event.event_name, rosterData.event.event_id, ...cols.map((k) => r[k])]),
  );
};
$('print').onclick = () => {
  if (!rosterData) return;
  const closed = [...document.querySelectorAll('details:not([open])')];
  closed.forEach((x) => (x.open = true));
  $('updated').textContent =
    rosterData.asOf + ' · พิมพ์ ' + new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' });
  window.print();
  closed.forEach((x) => (x.open = false));
};
$('results').onclick = (e) => {
  const b = e.target.closest('[data-correct]');
  if (!b) return;
  const r = filtered[b.dataset.correct];
  fixing = { eventId: rosterData.event.event_id, studentId: r.student_id };
  $('person').textContent = r.full_name + ' · ' + r.student_id;
  $('next').innerHTML = options([...attendanceStates, ...rosterData.extra], r.state);
  $('reason').value = '';
  $('fix-error').textContent = '';
  $('correct').showModal();
};
$('cancel').onclick = () => $('correct').close();
$('fix').onsubmit = (e) => {
  e.preventDefault();
  busy($('commit'), async () => {
    try {
      await adminApi('updateAttendanceStatus', {
        ...fixing,
        status: $('next').value,
        reason: $('reason').value,
      });
      $('correct').close();
      await loadList();
    } catch (x) {
      $('fix-error').textContent = x.message;
    }
  });
};

$('staff-pw').onclick = () => {
  $('password-form').reset();
  $('pw-error').textContent = '';
  $('password-dialog').showModal();
};
$('pw-cancel').onclick = () => $('password-dialog').close();
$('password-form').onsubmit = (e) => {
  e.preventDefault();
  busy($('pw-submit'), async () => {
    try {
      await adminApi('changePassword', { oldPassword: $('old-pw').value, newPassword: $('new-pw').value });
      setToken('');
      location.reload();
    } catch (err) {
      $('pw-error').textContent = err.message;
    }
  });
};
