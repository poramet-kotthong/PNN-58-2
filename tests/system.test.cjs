const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs');
const { createEmulator } = require('./emulator.cjs');
const rel = require('../netlify/release.json');
const { handler } = require('../netlify/functions/api');
const creds = { username: 'admin', password: 'test-only-password-123' };
function sample() {
  const e = createEmulator();
  e.run('setup()');
  e.run('bootstrapAdmin()');
  const token = e.call('login', creds).data.token;
  const call = (a, d = {}, t = token) => {
    const r = e.call(a, d, t);
    assert.ok(r.success, JSON.stringify(r));
    return r.data;
  };
  call('saveDepartment', { department_name: 'ฝ่ายสถานที่' });
  const studentId = '0000000001';
  call('saveStudent', {
    student_id: studentId,
    full_name: 'ทดสอบ ตัวอย่าง',
    department: 'ฝ่ายสถานที่',
    nickname: 'หนึ่ง',
    year: '2',
    faculty: 'คณะทดลอง',
  });
  const eventId = call('saveEvent', {
    event_name: 'งานอาสา',
    event_date: '2027-01-01',
    start_time: '08:00',
    late_time: '08:30',
    end_time: '10:00',
  }).id;
  call('selectEvent', { eventId });
  return { e, call, eventId, studentId, token };
}
test('staff permissions, revocation and explicit pending at close', () => {
  const { e, call, eventId, studentId } = sample();
  const rec = {
    username: 'desk',
    password: 'only-for-tests-13345',
    display_name: 'ทะเบียน',
    role: 'REGISTRATION_STAFF',
  };
  const admin_id = call('saveAdmin', rec).id;
  let staff = call('login', rec).token;
  const data = { eventId, studentId, status: 'ยังไม่เช็กชื่อ', reason: 'ตรวจสอบ' };
  for (const a of [
    'getReport',
    'getStudents',
    'getAdmins',
    'getSettings',
    'updateAttendanceStatus',
    'saveEvent',
    'getAuditLogs',
  ])
    assert.equal(e.call(a, data, staff).errorCode, 'FORBIDDEN');
  call('saveAdmin', { ...rec, admin_id, can_correct: true });
  assert.equal(e.call('sessionInfo', {}, staff).errorCode, 'AUTH');
  staff = call('login', rec).token;
  call('updateAttendanceStatus', data, staff);
  const r = call('getLiveRoster', { eventId }, staff).groups[0].members[0];
  assert.equal(r.nickname, 'หนึ่ง');
  assert.equal(r.state, data.status);
  assert.equal(r.reason, undefined);
  call('closeEvent', { eventId });
  assert.equal(call('getReport', { eventId }).summary.counts['ขาด'], 1);
  call('revokeAdmin', { admin_id });
  assert.equal(e.call('getLiveRoster', {}, staff).errorCode, 'AUTH');
});
test('privacy, PIN boundary, department spelling, public controls and archived snapshot', () => {
  const { e, call, eventId, studentId, token } = sample();
  const info = call('getStudentById', { eventId, studentId });
  assert.equal(info.full_name, 'ท. ต.');
  assert.equal(info.faculty, undefined);
  assert.equal(e.call('saveDepartment', { department_name: 'ฝ่าย สถานที่' }, token).errorCode, 'DUPLICATE');
  assert.equal(e.call('saveDepartment', { department_name: 'ฝ่ายสถานที' }, token).errorCode, 'SIMILAR');
  call('saveSettings', { live_groups: 'true', extra_states: 'ปฏิบัติงาน' });
  const d = call('getDisplay');
  assert.equal(d.groups.length, 1);
  assert.ok(!JSON.stringify(d).includes('ทดสอบ ตัวอย่าง'));
  call('saveSettings', { public_list: 'off', checkin_enabled: 'false' });
  assert.equal(call('getDisplay').summary, null);
  assert.equal(e.call('getStudentById', { studentId, eventId }).errorCode, 'CLOSED');
  call('updateAttendanceStatus', { eventId, studentId, status: 'ปฏิบัติงาน', reason: 'งาน' });
  call('archiveEvent', { eventId });
  assert.equal(call('getLiveRoster', { eventId }).groups[0].members[0].state, 'ปฏิบัติงาน');
});
test('migration backup, duplicate stop, rollback rehearsal on detached copy', () => {
  const e = createEmulator();
  e.seed(
    'Students',
    ['student_id', 'full_name', 'extra'],
    [
      ['0000000001', 'A', 'retain'],
      ['000000000-1', 'B', 'keep'],
    ],
  );
  const before = structuredClone(e.sheets.get('Students').data);
  assert.throws(() => e.run('migrate()'), /Students/);
  assert.equal(e.props.get('BACKUP_ID'), 'backup-test');
  assert.equal(e.call('getActiveEvent').errorCode, 'SCHEMA');
  const restored = createEmulator();
  restored.seed('Students', before[0], before.slice(1));
  assert.deepEqual(restored.sheets.get('Students').data, before);
  assert.equal(restored.sheets.size, 1);
});
test('proxy to GAS emulator, scrypt upgrade, HttpOnly cookie, stale release, offline and health', async (t) => {
  const e = createEmulator();
  e.run('setup()');
  e.run('bootstrapAdmin()');
  process.env.GAS_URL = 'https://script.google.com/macros/s/TEST/exec';
  process.env.API_KEY = e.props.get('API_KEY');
  const fetch = global.fetch;
  t.after(() => {
    global.fetch = fetch;
  });
  global.fetch = async (_, o) => ({
    ok: true,
    json: async () => JSON.parse(e.context.doPost({ postData: { contents: o.body } }).text),
  });
  const request = (action, data = {}, cookie = '', build = rel.build) =>
    handler({
      httpMethod: 'POST',
      headers: { 'x-pnn-client': '4', cookie },
      body: JSON.stringify({ action: 'pnn4', command: action, data, version: rel.version, build }),
    });
  assert.equal((await request('login', creds, '', 'stale')).statusCode, 409);
  const health = await handler({ httpMethod: 'GET', path: '/api/health' });
  assert.equal(JSON.parse(health.body).data.database, true);
  const a = await request('login', creds);
  assert.equal(a.statusCode, 200);
  const cookie = a.headers['Set-Cookie'];
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  assert.ok(!a.body.includes(cookie.split(';')[0].split('=')[1]));
  assert.ok(e.getRows('Admins')[0].password_hash.startsWith('s3.'));
  assert.equal((await request('sessionInfo', {}, cookie)).statusCode, 200);
  assert.equal((await request('logout', {}, cookie)).statusCode, 200);
  assert.equal((await request('sessionInfo', {}, cookie)).statusCode, 401);
  assert.equal((await request('login', creds)).statusCode, 200);
  global.fetch = async () => ({ ok: true, json: async () => ({ version: '2' }) });
  assert.equal((await request('getActiveEvent')).statusCode, 409);
  global.fetch = async () => {
    throw Error('test');
  };
  assert.equal((await request('getActiveEvent')).statusCode, 502);
});
test('12 concurrent proxy submissions with serialized emulator and busy lock', async (t) => {
  const { e, eventId, studentId, call } = sample(),
    ticket = call('getStudentById', { eventId, studentId }).ticket;
  const data = { eventId, studentId, ticket };
  assert.equal(
    e.run(
      'withLock(()=>JSON.parse(doPost({postData:{contents:' +
        JSON.stringify(
          JSON.stringify({
            ...rel,
            action: 'v4',
            command: 'saveAttendance',
            data,
            key: e.props.get('API_KEY'),
          }),
        ) +
        '}}).text).errorCode)',
    ),
    'BUSY',
  );
  const fetch = global.fetch;
  t.after(() => {
    global.fetch = fetch;
  });
  process.env.GAS_URL = 'https://script.google.com/macros/s/TEST/exec';
  process.env.API_KEY = e.props.get('API_KEY');
  global.fetch = async (_, o) => ({
    ok: true,
    json: async () => JSON.parse(e.context.doPost({ postData: { contents: o.body } }).text),
  });
  const replies = await Promise.all(
    Array.from({ length: 12 }, () =>
      handler({
        httpMethod: 'POST',
        headers: { 'x-pnn-client': '4' },
        body: JSON.stringify({ ...rel, action: 'pnn4', command: 'saveAttendance', data }),
      }),
    ),
  );
  const results = replies.map((r) => JSON.parse(r.body).data);
  assert.equal(results.filter((r) => !r.duplicate).length, 1);
  assert.equal(new Set(results.map((r) => r.reference)).size, 1);
  assert.equal(e.getRows('Attendance').length, 1);
});
test('release marker and cache key on every page', () => {
  for (const name of ['index', 'admin', 'list', 'live']) {
    const html = fs.readFileSync('public/' + name + '.html', 'utf8');
    assert.ok(html.includes('PNN-HTML-' + rel.version + ' ' + rel.build));
    for (const m of html.matchAll(/(?:src|href)="([^"]+\.(?:css|js)[^"]*)"/g))
      assert.ok(m[1].endsWith('?v=' + rel.build));
  }
});
test('optional initial departments, login expiry, API key and rate limit', () => {
  const e = createEmulator();
  e.run('setup()');
  assert.equal(e.run('installDepartments()'), 11);
  assert.throws(() => e.run('installDepartments()'));
  assert.equal(e.call('health', {}, '', 'wrong').errorCode, 'FORBIDDEN');
  e.run('bootstrapAdmin()');
  const token = e.call('login', creds).data.token;
  e.setTime('2027-01-01T07:00:01Z');
  assert.equal(e.call('sessionInfo', {}, token).errorCode, 'AUTH');
  for (let i = 0; i < 300; i++) e.call('getStudentById');
  assert.equal(e.call('getStudentById').errorCode, 'RATE_LIMIT');
});
