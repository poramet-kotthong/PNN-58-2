const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const { createEmulator } = require('./emulator.cjs');
const unwrap = (r) => {
  assert.equal(r.success, true, JSON.stringify(r));
  return r.data;
};
test('setup and migration preserve legacy data, append headers, mark missing historical roster and are idempotent', () => {
  const e = createEmulator();
  e.seed('Students', 'student_id,full_name,nickname,year,faculty,department,status'.split(','), [
    ['012345678-9', 'คนเดิม', '', '1', '', 'ฝ่ายเดิม', 'active'],
  ]);
  e.seed(
    'Events',
    'event_id,event_name,event_date,start_time,late_time,end_time,event_status,created_at'.split(','),
    [['OLD', 'เดิม', '2026-12-01', '08:00', '08:30', '10:00', 'closed', '2026-12-01']],
  );
  e.seed(
    'Attendance',
    'attendance_id,event_id,student_id,date,check_in_time,status,created_at,updated_at'.split(','),
    [['A', 'OLD', '012345678-9', '2026-12-01', '08:01:00', 'มา', '', '']],
  );
  e.seed(
    'Settings',
    ['setting_key', 'setting_value'],
    [
      ['organization_name', 'ชื่อเดิม'],
      ['active_event_id', 'OLD'],
    ],
  );
  assert.equal(e.run('migrate()').incomplete, 1);
  assert.equal(e.getRows('Students')[0].student_id, '012345678-9');
  assert.equal(e.getRows('Events')[0].snapshot_source, 'legacy-incomplete');
  assert.equal(e.getRows('EventMembers').length, 0);
  e.run('setup()');
  assert.equal(e.getRows('Students').length, 1);
  assert.equal(e.getRows('EventMembers').length, 0);
  assert.equal(
    e.getRows('Settings').find((x) => x.setting_key === 'organization_name').setting_value,
    'ชื่อเดิม',
  );
});
test('complete local API flow: auth, snapshots, PIN, attendance, privacy, report, import, roles, audit, images', () => {
  const e = createEmulator();
  e.run('setup()');
  assert.equal(e.getRows('Students').length, 0);
  e.run('bootstrapAdmin()');
  assert.equal(e.props.has('BOOTSTRAP_PASSWORD'), false);
  assert.equal(e.call('getStudents', {}, '').errorCode, 'AUTH');
  assert.equal(e.call('getActiveEvent', {}, '', 'wrong').errorCode, 'FORBIDDEN');
  const login = unwrap(e.call('login', { username: 'admin', password: 'test-only-password-123' }));
  const token = login.token,
    A = (a, d = {}) => e.call(a, d, token),
    ok = (a, d) => unwrap(A(a, d));
  assert.equal(login.user.role, 'SUPER_ADMIN');
  assert.ok(e.getRows('Admins')[0].password_hash);
  assert.ok(!JSON.stringify(e.getRows('Admins')).includes('test-only-password-123'));
  ok('saveDepartment', { department_name: 'วิชาการ', status: 'active' });
  const student = {
    student_id: '0123456789',
    full_name: 'นักศึกษา ทดสอบ',
    department: 'วิชาการ',
    status: 'active',
  };
  ok('saveStudent', student);
  assert.equal(A('saveStudent', student).errorCode, 'CONFLICT');
  const ev = {
    event_name: 'ปฐมนิเทศ',
    event_date: '2027-01-01',
    start_time: '09:00',
    late_time: '09:30',
    end_time: '10:00',
    eligible_departments: ['วิชาการ'],
    pinAction: 'set',
    pin: '1234',
  };
  const event = ok('saveEvent', ev).id;
  ok('selectEvent', { eventId: event });
  assert.equal(unwrap(e.call('getActiveEvent')).state, 'WAITING');
  assert.equal(
    e.call('getStudentById', { studentId: student.student_id, eventId: event }).errorCode,
    'CLOSED',
  );
  e.setTime('2027-01-01T02:00:00Z');
  const lookup = unwrap(e.call('getStudentById', { studentId: student.student_id, eventId: event }));
  assert.equal(lookup.student_id, '012345678-9');
  assert.equal(
    e.call('saveAttendance', {
      studentId: student.student_id,
      eventId: event,
      ticket: lookup.ticket,
      pin: '1111',
    }).errorCode,
    'PIN',
  );
  const payload = { studentId: student.student_id, eventId: event, ticket: lookup.ticket, pin: '1234' };
  let first = unwrap(e.call('saveAttendance', payload));
  assert.equal(first.status, 'มา');
  assert.equal(first.duplicate, false);
  const second = unwrap(e.call('saveAttendance', payload));
  assert.equal(second.duplicate, true);
  assert.equal(second.reference, first.reference);
  assert.equal(e.getRows('Attendance').length, 1);
  const list = unwrap(e.call('getAttendees'));
  assert.equal(list.total, 1);
  assert.equal(list.mode, 'count');
  assert.equal(list.items.length, 0);
  ok('saveSettings', { public_list: 'names' });
  const visible = unwrap(e.call('getAttendees'));
  assert.deepEqual(Object.keys(visible.items[0]).sort(), ['department', 'name', 'status']);
  assert.ok(!JSON.stringify(visible).includes('012345678'));
  // Existing attendance timestamp is retained, roster is frozen after selection.
  const s = e.getRows('Students')[0];
  ok('saveStudent', { ...student, full_name: 'แก้ชื่อ', overwrite: true, expected_updated_at: s.updated_at });
  assert.equal(ok('getReport', { eventId: event }).items[0].full_name, 'นักศึกษา ทดสอบ');
  e.setTime('2027-01-01T02:31:00Z');
  assert.equal(unwrap(e.call('getActiveEvent')).state, 'LATE');
  ok('updateAttendanceStatus', {
    eventId: event,
    studentId: student.student_id,
    status: 'ลา',
    reason: 'ทดสอบเหตุผล',
  });
  assert.equal(ok('getReport', { eventId: event }).items[0].state, 'ลา');
  assert.ok(e.getRows('AuditLogs').some((r) => r.reason === 'ทดสอบเหตุผล'));
  ok('closeEvent', { eventId: event });
  assert.equal(unwrap(e.call('getActiveEvent')).state, 'CLOSED');
  assert.equal(e.call('saveAttendance', payload).errorCode, 'CLOSED');
  const secondId = ok('saveEvent', { ...ev, event_name: 'อีกกิจกรรม', pinAction: 'remove' }).id;
  ok('openEvent', { eventId: secondId });
  assert.equal(unwrap(e.call('getActiveEvent')).event.event_id, secondId);
  assert.equal(e.call('saveAttendance', payload).errorCode, 'EVENT_CHANGED');
  const l2 = unwrap(e.call('getStudentById', { studentId: student.student_id, eventId: secondId }));
  assert.equal(
    unwrap(e.call('saveAttendance', { studentId: student.student_id, eventId: secondId, ticket: l2.ticket }))
      .status,
    'มาสาย',
  );
  const imports = [{ student_id: '0000000001', full_name: 'ทดสอบนำเข้า', status: 'active' }, { ...student }];
  assert.equal(ok('importStudents', { rows: imports, preview: true }).successCount, 1);
  assert.equal(e.getRows('Students').length, 1);
  assert.equal(ok('importStudents', { rows: imports }).successCount, 1);
  assert.equal(e.getRows('Students').length, 2);
  assert.equal(ok('importStudents', { rows: imports }).successCount, 0);
  const image = ok('uploadImage', {
    mime: 'image/png',
    base64: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]).toString('base64'),
    private: true,
  });
  assert.equal(e.call('getImage', { ref: image.ref }).errorCode, 'NOT_FOUND');
  assert.equal(ok('getPrivateImage', { ref: image.ref }).mime, 'image/png');
  const publicImage = ok('uploadImage', {
    mime: 'image/png',
    base64: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]).toString('base64'),
    private: false,
  });
  assert.equal(e.call('getImage', { ref: publicImage.ref }).errorCode, 'NOT_FOUND');
  ok('saveSettings', { logo: publicImage.ref });
  assert.equal(unwrap(e.call('getImage', { ref: publicImage.ref })).mime, 'image/png');
  const viewerId = ok('saveAdmin', {
    username: 'viewer',
    display_name: 'Viewer',
    role: 'VIEWER',
    status: 'active',
    password: 'viewer-test-password-123',
  }).id;
  const viewer = unwrap(e.call('login', { username: 'viewer', password: 'viewer-test-password-123' }));
  assert.equal(e.call('saveEvent', ev, viewer.token).errorCode, 'FORBIDDEN');
  assert.equal(e.call('getAdmins', {}, viewer.token).errorCode, 'FORBIDDEN');
  unwrap(e.call('getDashboard', {}, viewer.token));
  ok('saveAdmin', {
    admin_id: viewerId,
    username: 'viewer',
    display_name: 'Viewer',
    role: 'VIEWER',
    status: 'inactive',
  });
  assert.equal(e.call('getDashboard', {}, viewer.token).errorCode, 'AUTH');
  ok('logout');
  assert.equal(A('getDashboard').errorCode, 'AUTH');
});
test('proxy validates method, secrets, action, and only returns protocol fields', async () => {
  const { handler } = require('../netlify/functions/api.js');
  const ev = {
    httpMethod: 'POST',
    headers: { 'x-pnn-client': '4', 'x-nf-client-connection-ip': '127.0.0.1' },
    body: JSON.stringify({
      action: 'pnn4',
      command: 'getActiveEvent',
      ...require('../netlify/release.json'),
      data: {},
    }),
  };
  assert.equal((await handler({ ...ev, httpMethod: 'GET' })).statusCode, 405);
  process.env.GAS_URL = 'https://script.google.com/macros/s/TEST/exec';
  process.env.API_KEY = 'secret';
  assert.equal((await handler({ ...ev, body: '{"action":"unknown"}' })).statusCode, 400);
  const real = global.fetch;
  global.fetch = async (url, o) => {
    const body = JSON.parse(o.body);
    assert.equal(body.key, 'secret');
    return {
      ok: true,
      json: async () => ({
        ...require('../netlify/release.json'),
        success: true,
        message: 'ok',
        data: { state: 'OPEN' },
        timestamp: 'x',
        other: 'not forwarded',
      }),
    };
  };
  try {
    let res = await handler(ev);
    assert.equal(res.statusCode, 200);
    assert.equal(JSON.parse(res.body).data.state, 'OPEN');
    assert.equal(JSON.parse(res.body).other, undefined);
  } finally {
    global.fetch = real;
  }
});
test('frontend action and route allowlists stay consistent', () => {
  const code = fs.readFileSync(path.join(__dirname, '../google-apps-script/Code.gs'), 'utf8');
  const proxy = fs.readFileSync(path.join(__dirname, '../netlify/functions/api.js'), 'utf8');
  const allowed = proxy.match(/['"]([a-zA-Z ]*getActiveEvent [a-zA-Z ]+)['"]/)[1].split(' ');
  const emu = createEmulator();
  const routes = emu.run('Object.keys(routes())');
  assert.deepEqual([...routes].sort(), allowed.sort());
  for (const f of fs.readdirSync(path.join(__dirname, '../public/js')).filter((f) => f.endsWith('.js'))) {
    const body = fs.readFileSync(path.join(__dirname, '../public/js', f), 'utf8');
    for (const m of body.matchAll(/\b(?:api|A)\('([a-zA-Z]+)'/g))
      assert.ok(routes.includes(m[1]), f + ' ' + m[1]);
  }
});
test('automatic end, persistent manual close, expiring tickets, announcement dates, account password and role changes', () => {
  const e = createEmulator();
  e.run('setup()');
  e.run('bootstrapAdmin()');
  const token = unwrap(e.call('login', { username: 'admin', password: 'test-only-password-123' })).token;
  const A = (a, d = {}) => unwrap(e.call(a, d, token));
  A('saveDepartment', { department_name: 'ฝ่ายหนึ่ง' });
  A('saveStudent', { student_id: '0000000001', full_name: 'ทดสอบ ระบบ', department: 'ฝ่ายหนึ่ง' });
  const id = A('saveEvent', {
    event_name: 'เปิดอัตโนมัติ',
    event_date: '2027-01-01',
    start_time: '08:00',
    late_time: '08:15',
    end_time: '08:30',
  }).id;
  A('selectEvent', { eventId: id });
  assert.equal(unwrap(e.call('getActiveEvent')).state, 'OPEN');
  let l = unwrap(e.call('getStudentById', { studentId: '0000000001', eventId: id }));
  // A ticket expires after 3 minutes even if the event remains open.
  e.setTime('2027-01-01T01:04:00Z');
  assert.equal(
    e.call('saveAttendance', { studentId: '0000000001', eventId: id, ticket: l.ticket }).errorCode,
    'REVERIFY',
  );
  A('closeEvent', { eventId: id });
  e.setTime('2027-01-01T01:10:00Z');
  assert.equal(unwrap(e.call('getActiveEvent')).state, 'CLOSED');
  A('selectEvent', { eventId: id });
  assert.equal(unwrap(e.call('getActiveEvent')).state, 'OPEN');
  e.setTime('2027-01-01T01:15:00Z');
  assert.equal(unwrap(e.call('getActiveEvent')).state, 'LATE');
  e.setTime('2027-01-01T01:30:00Z');
  assert.equal(unwrap(e.call('getActiveEvent')).state, 'CLOSED');
  assert.equal(A('getReport', { eventId: id }).summary.counts['ขาด'], 1);
  A('saveAnnouncement', {
    title: 'แสดง',
    body: 'ข้อความ',
    start_at: '2027-01-01T08:00',
    end_at: '2027-01-01T09:00',
    status: 'active',
  });
  A('saveAnnouncement', { title: 'อนาคต', body: 'ข้อความ', start_at: '2027-01-02T08:00', status: 'active' });
  assert.deepEqual(
    unwrap(e.call('getActiveEvent')).announcements.map((a) => a.title),
    ['แสดง'],
  );
  A('bulkStudents', { ids: ['0000000001'], status: 'inactive' });
  assert.equal(A('getStudents', { status: 'inactive' }).total, 1);
  A('changePassword', { oldPassword: 'test-only-password-123', newPassword: 'new-test-password-123' });
  assert.equal(e.call('sessionInfo', {}, token).errorCode, 'AUTH');
  assert.equal(
    unwrap(e.call('login', { username: 'admin', password: 'new-test-password-123' })).user.role,
    'SUPER_ADMIN',
  );
});

test('registration live roster: full eligible groups, exact remaining counts, public privacy and report filters', () => {
  const e = createEmulator();
  e.run('setup()');
  e.run('bootstrapAdmin()');
  const token = unwrap(e.call('login', { username: 'admin', password: 'test-only-password-123' })).token;
  const A = (a, d = {}) => unwrap(e.call(a, d, token));
  A('saveDepartment', { department_name: 'ฝ่ายสวัสดิการ' });
  A('saveDepartment', { department_name: 'ฝ่ายทะเบียนและธุรการ' });
  const ids = Array.from({ length: 23 }, (_, i) => String(100 + i).padStart(10, '0'));
  ids.forEach((id, i) =>
    A('saveStudent', {
      student_id: id,
      full_name: 'ผู้ทดสอบ ' + i,
      department: i < 20 ? 'ฝ่ายสวัสดิการ' : 'ฝ่ายทะเบียนและธุรการ',
      status: 'active',
    }),
  );
  const event = A('saveEvent', {
    event_name: 'กิจกรรม B',
    event_date: '2027-01-01',
    start_time: '08:00',
    late_time: '08:30',
    end_time: '09:00',
  }).id;
  A('selectEvent', { eventId: event });
  for (const id of ids.slice(0, 2)) {
    const look = unwrap(e.call('getStudentById', { studentId: id, eventId: event }));
    unwrap(e.call('saveAttendance', { studentId: id, eventId: event, ticket: look.ticket }));
  }
  A('updateAttendanceStatus', { eventId: event, studentId: ids[2], status: 'ลา', reason: 'ทดสอบสถานะลา' });
  const newViewer = A('saveAdmin', {
    username: 'registry-view',
    display_name: 'ฝ่ายทะเบียน',
    role: 'VIEWER',
    status: 'active',
    password: 'test-registration-password',
  });
  const viewer = unwrap(
    e.call('login', { username: 'registry-view', password: 'test-registration-password' }),
  ).token;
  assert.equal(e.call('getLiveRoster').errorCode, 'AUTH');
  let live = unwrap(e.call('getLiveRoster', {}, viewer));
  assert.equal(live.summary.total, 23);
  assert.equal(live.summary.attended, 2);
  assert.equal(live.summary.remaining, 21);
  const welfare = live.groups.find((x) => x.name === 'ฝ่ายสวัสดิการ');
  assert.equal(welfare.summary.total, 20);
  assert.equal(welfare.summary.attended, 2);
  assert.equal(welfare.summary.remaining, 18);
  assert.equal(welfare.members.length, 20);
  assert.equal(welfare.members.filter((x) => x.state === 'มา').length, 2);
  assert.equal(welfare.members.filter((x) => x.state === 'ลา').length, 1);
  assert.equal(welfare.members.filter((x) => x.state === 'ยังไม่เช็กชื่อ').length, 17);
  assert.equal(live.groups.find((x) => x.name === 'ฝ่ายทะเบียนและธุรการ').summary.total, 3);
  assert.ok(!Object.hasOwn(welfare.members[0], 'reason'));
  assert.ok(!Object.hasOwn(welfare.members[0], 'profile_image'));
  assert.equal(
    e.call(
      'updateAttendanceStatus',
      { eventId: event, studentId: ids[3], status: 'มา', reason: 'viewer should not edit' },
      viewer,
    ).errorCode,
    'FORBIDDEN',
  );
  const shown = A('getReport', { eventId: event, status: 'มา', q: 'ผู้ทดสอบ 0' });
  assert.equal(shown.total, 1);
  assert.equal(shown.progressSummary.total, 23);
  assert.equal(shown.progressByDepartment.find((g) => g.name === 'ฝ่ายสวัสดิการ').total, 20);
  assert.equal(shown.progressByDepartment.find((g) => g.name === 'ฝ่ายสวัสดิการ').attended, 2);
  A('saveSettings', { public_list: 'count' });
  assert.equal(unwrap(e.call('getAttendees')).items.length, 0);
  A('saveSettings', { public_list: 'names' });
  const publicList = unwrap(e.call('getAttendees'));
  assert.equal(publicList.total, 2);
  assert.ok(!JSON.stringify(publicList).includes(ids[0]));
  assert.ok(!Object.hasOwn(publicList.items[0], 'student_id'));
  e.setTime('2027-01-01T01:35:00Z');
  const look = unwrap(e.call('getStudentById', { studentId: ids[3], eventId: event }));
  unwrap(e.call('saveAttendance', { studentId: ids[3], eventId: event, ticket: look.ticket }));
  live = unwrap(e.call('getLiveRoster', {}, viewer));
  assert.equal(live.summary.attended, 3);
  assert.equal(live.summary.counts['มาสาย'], 1);
  A('closeEvent', { eventId: event });
  live = unwrap(e.call('getLiveRoster', {}, viewer));
  assert.equal(live.state, 'CLOSED');
  assert.equal(live.summary.counts['ขาด'], 19);
  assert.equal(live.summary.counts['ลา'], 1);
  assert.equal(live.summary.remaining, 20);
  const second = A('saveEvent', {
    event_name: 'กิจกรรม C',
    event_date: '2027-01-01',
    start_time: '08:00',
    late_time: '08:30',
    end_time: '09:00',
    eligible_departments: ['ฝ่ายทะเบียนและธุรการ'],
  }).id;
  A('openEvent', { eventId: second });
  live = unwrap(e.call('getLiveRoster', {}, viewer));
  assert.equal(live.event.event_id, second);
  assert.equal(live.summary.total, 3);
  assert.equal(live.summary.attended, 0);
  assert.equal(live.groups.length, 1);
});
