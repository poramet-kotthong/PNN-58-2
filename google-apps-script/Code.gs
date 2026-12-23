/** PNN Attendance System 3.0 — Apps Script V8, Asia/Bangkok.
 * Keep existing columns in place. New columns are appended by migrate().
 */
const RELEASE = '3.0.0';
const GAS_BUILD = '30fc73ca4b9b';
const TZ = 'Asia/Bangkok';
const SCHEMA = {
  Students: 'student_id,full_name,nickname,year,faculty,department,status,profile_image,updated_at',
  Attendance:
    'attendance_id,event_id,student_id,date,check_in_time,status,created_at,updated_at,updated_by,reason',
  Events:
    'event_id,event_name,event_date,start_time,late_time,end_time,event_status,created_at,description,mode,archived,eligible_departments,pin_hash,poster,snapshot_at,snapshot_source,updated_at',
  Departments: 'department_id,department_name,status,updated_at',
  Settings: 'setting_key,setting_value',
  AuditLogs: 'log_id,admin_id,action,target_id,old_value,new_value,timestamp,reason',
  Admins: 'admin_id,username,display_name,role,status,salt,password_hash,created_at,updated_at,can_correct',
  Sessions: 'session_id,admin_id,token_hash,expires_at,revoked,created_at',
  EventMembers: 'event_id,student_id,full_name,nickname,year,faculty,department,snapshot_at',
  Announcements: 'announcement_id,title,body,image,start_at,end_at,status,updated_at',
  Images: 'image_id,drive_id,mime,visibility,created_at,owner_id',
};
const DEFAULTS = {
  organization_name: 'ชมรมประสานงานนักศึกษาเพื่อน้องผู้ด้อยโอกาสทางการศึกษา มหาวิทยาลัยขอนแก่น',
  footer: 'PNN Attendance System 3.0',
  live_groups: 'false',
  extra_states: '',
  checkin_enabled: 'true',
  site_name: 'PNN Attendance System 3.0',
  active_event_id: '',
  primary_color: '#5145cd',
  secondary_color: '#7c3aed',
  welcome_text: 'ยินดีต้อนรับสู่ระบบเช็กชื่อออนไลน์',
  contact: '',
  logo: '',
  cover: '',
  background: '',
  dark_mode: 'true',
  public_list: 'count',
  pin_enabled: 'true',
};
const PUBLIC_SETTINGS = Object.keys(DEFAULTS).filter((k) => k !== 'active_event_id');
const STATUS = ['มา', 'มาสาย', 'ขาด', 'ลา', 'ยังไม่เช็กชื่อ'];
const ROLES = ['SUPER_ADMIN', 'ADMIN', 'REGISTRATION_STAFF', 'VIEWER'];
const prop = (k) => PropertiesService.getScriptProperties().getProperty(k);
const props = () => PropertiesService.getScriptProperties();
const now = (f, d) => Utilities.formatDate(d || new Date(), TZ, f || 'yyyy-MM-dd HH:mm:ss');
const uid = () => Utilities.getUuid();
let DB_CACHE = null,
  ROW_CACHE = Object.create(null);
function db() {
  const id = prop('SPREADSHEET_ID');
  if (!id) fail('NOT_CONFIGURED', 'ยังไม่ได้ตั้งค่า SPREADSHEET_ID');
  return DB_CACHE || (DB_CACHE = SpreadsheetApp.openById(id));
}
function fail(code, message) {
  const e = new Error(message);
  e.safe = true;
  e.code = code;
  throw e;
}
function require_(ok, code, msg) {
  if (!ok) fail(code, msg);
}
function clean(v, max = 250) {
  return String(v == null ? '' : v)
    .trim()
    .slice(0, max);
}
function safeCell(v) {
  const s = String(v == null ? '' : v);
  return /^[\s]*[=+\-@]/.test(s) ? "'" + s : s;
}
function tab(name) {
  const t = db().getSheetByName(name);
  require_(t, 'NOT_CONFIGURED', 'กรุณารัน setup() ก่อนใช้งาน');
  return t;
}
function headers(name) {
  const s = tab(name);
  return s.getRange(1, 1, 1, s.getLastColumn()).getDisplayValues()[0];
}
function rows(name) {
  if (ROW_CACHE[name]) return ROW_CACHE[name];
  const s = tab(name);
  const v = s.getDataRange().getDisplayValues();
  const h = v.shift(),
    known = new Set(SCHEMA[name].split(','));
  return (ROW_CACHE[name] = v
    .map((r, i) => {
      const o = { _row: i + 2 };
      h.forEach((k, j) => {
        if (known.has(k)) o[k] = r[j];
      });
      return o;
    })
    .filter((r) => h.some((k) => r[k] !== '' && r[k] != null)));
}
function plain(r) {
  if (!r) return null;
  const a = Object.assign({}, r);
  delete a._row;
  return a;
}
function appendMany(name, data) {
  if (!data.length) return;
  const s = tab(name),
    h = headers(name),
    start = s.getLastRow() + 1;
  const needed = start + data.length - 1 - s.getMaxRows();
  if (needed > 0) s.insertRowsAfter(s.getMaxRows(), needed);
  s.getRange(start, 1, data.length, h.length)
    .setNumberFormat('@')
    .setValues(data.map((r) => h.map((k) => safeCell(r[k]))));
  delete ROW_CACHE[name];
}
function add(name, r) {
  appendMany(name, [r]);
}
function patch(name, old, values) {
  const s = tab(name);
  const h = headers(name);
  Object.keys(values).forEach((k) => {
    require_(h.includes(k), 'SCHEMA', 'ไม่พบคอลัมน์ ' + k);
    s.getRange(old._row, h.indexOf(k) + 1)
      .setNumberFormat('@')
      .setValue(safeCell(values[k]));
  });
  delete ROW_CACHE[name];
  return Object.assign({}, old, values);
}
function upsert(name, key, value, fields) {
  const old = rows(name).find((r) => r[key] === value);
  if (old) return patch(name, old, fields);
  add(name, Object.assign({ [key]: value }, fields));
  return Object.assign({ [key]: value }, fields);
}
function settings() {
  const v = Object.assign({}, DEFAULTS);
  rows('Settings').forEach((x) => {
    if (Object.prototype.hasOwnProperty.call(DEFAULTS, x.setting_key)) v[x.setting_key] = x.setting_value;
  });
  return v;
}
function setSetting(key, value) {
  return upsert('Settings', 'setting_key', key, { setting_value: value });
}
function withLock(fn) {
  const l = LockService.getScriptLock();
  if (!l.tryLock(25000)) fail('BUSY', 'ระบบกำลังประมวลผล กรุณาลองอีกครั้ง');
  try {
    ROW_CACHE = Object.create(null);
    return fn();
  } finally {
    try {
      SpreadsheetApp.flush();
    } finally {
      l.releaseLock();
    }
  }
}
function audit(admin, action, target, before, after, reason = '') {
  const redact = (x) => {
    if (x == null) return '';
    const o =
      typeof x === 'object'
        ? JSON.stringify(x, (k, v) =>
            /password|salt|pin_hash|token_hash|token$/i.test(k) ? '[REDACTED]' : v,
          )
        : String(x);
    return o.slice(0, 35000);
  };
  add('AuditLogs', {
    log_id: uid(),
    admin_id: admin?.admin_id || 'SYSTEM',
    action,
    target_id: target,
    old_value: redact(before),
    new_value: redact(after),
    timestamp: now(),
    reason: clean(reason, 500),
  });
}
function readPublicSettings() {
  const s = settings();
  return Object.fromEntries(PUBLIC_SETTINGS.map((k) => [k, s[k]]));
}
function setup() {
  DB_CACHE = null;
  ROW_CACHE = Object.create(null);
  return withLock(() => {
    if (!prop('SPREADSHEET_ID')) {
      const active = SpreadsheetApp.getActiveSpreadsheet();
      require_(active, 'NOT_CONFIGURED', 'ตั้ง Script Property SPREADSHEET_ID ก่อน');
      props().setProperty('SPREADSHEET_ID', active.getId());
    }
    const spreadsheet = db();
    const upgrading = prop('SCHEMA_VERSION') !== '3' || prop('SCHEMA_DB') !== spreadsheet.getId();
    const original = {};
    if (upgrading) {
      if (prop('BACKUP_SOURCE') !== spreadsheet.getId() || !prop('BACKUP_ID')) {
        props().setProperty('BACKUP_ID', backupDatabase());
        props().setProperty('BACKUP_SOURCE', spreadsheet.getId());
      }
      for (const name of ['Students', 'Attendance', 'EventMembers', 'Admins']) {
        const t = spreadsheet.getSheetByName(name);
        if (t && t.getLastRow()) original[name] = t.getDataRange().getDisplayValues();
      }
    }
    if (
      !prop('AUTH_PEPPER') &&
      ['Admins', 'Events'].some((n) => {
        const t = spreadsheet.getSheetByName(n);
        return t && t.getLastRow() > 1 && rows(n).some((x) => x.pin_hash || x.password_hash);
      })
    )
      fail('CONFIG', 'ต้องใช้ AUTH_PEPPER เดิม');

    Object.keys(SCHEMA).forEach((name) => {
      const required = SCHEMA[name].split(',');
      let sheet = spreadsheet.getSheetByName(name);
      if (!sheet) sheet = spreadsheet.insertSheet(name);
      let old = sheet.getLastRow()
        ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0]
        : [];
      if (old.some((v, i) => v && old.indexOf(v) !== i))
        fail('SCHEMA', 'หัวคอลัมน์ซ้ำใน ' + name + ' กรุณาตรวจสอบก่อน Migration');
      const missing = required.filter((k) => !old.includes(k));
      if (missing.length) {
        const end = old.length + missing.length;
        if (end > sheet.getMaxColumns())
          sheet.insertColumnsAfter(sheet.getMaxColumns(), end - sheet.getMaxColumns());
        sheet.getRange(1, old.length + 1, 1, missing.length).setValues([missing]);
      }
      sheet.setFrozenRows(1);
    });
    const present = rows('Settings').map((x) => x.setting_key);
    appendMany(
      'Settings',
      Object.keys(DEFAULTS)
        .filter((k) => !present.includes(k))
        .map((k) => ({ setting_key: k, setting_value: DEFAULTS[k] })),
    );
    if (!prop('AUTH_PEPPER')) props().setProperty('AUTH_PEPPER', uid() + uid() + uid());
    const validation = validateDatabase();
    require_(!validation.errors.length, 'INTEGRITY', validation.errors.join(', '));
    let incomplete = 0;
    for (const e of rows('Events')) {
      const used =
        rows('Attendance').some((a) => a.event_id === e.event_id) ||
        rows('EventMembers').some((m) => m.event_id === e.event_id);
      if (
        !e.snapshot_at &&
        (used ||
          e.event_status === 'closed' ||
          eventPhase(e) === 'CLOSED' ||
          e.archived === 'true' ||
          (upgrading && e.event_id === settings().active_event_id))
      ) {
        patch('Events', e, { snapshot_at: now(), snapshot_source: 'legacy-incomplete' });
        incomplete++;
      }
    }
    SpreadsheetApp.flush();
    for (const [n, data] of Object.entries(original)) {
      const actual = tab(n).getRange(1, 1, data.length, data[0].length).getDisplayValues();
      require_(JSON.stringify(data) === JSON.stringify(actual), 'INTEGRITY', 'ตรวจข้อมูลเดิม ' + n);
    }
    if (upgrading)
      for (const session of rows('Sessions'))
        if (session.revoked !== 'true') patch('Sessions', session, { revoked: 'true' });
    props().setProperty('SCHEMA_VERSION', '3');
    props().setProperty('SCHEMA_DB', spreadsheet.getId());
    return { schemaVersion: 3, incomplete, validation, adminCount: rows('Admins').length };
  });
}
function migrate() {
  return setup();
}
function backupDatabase() {
  const copy = DriveApp.getFileById(db().getId()).makeCopy('PNN Backup ' + now('yyyyMMdd-HHmmss'));
  return copy.getId();
}
function bootstrapAdmin() {
  require_(ready(), 'SCHEMA', 'กรุณาติดตั้งฐานข้อมูลก่อน');
  return withLock(() => {
    require_(rows('Admins').length === 0, 'ALREADY_CONFIGURED', 'มีบัญชีผู้ดูแลแล้ว');
    const username = clean(prop('BOOTSTRAP_USERNAME'), 50) || 'admin',
      password = prop('BOOTSTRAP_PASSWORD') || '';
    validatePassword(password);
    validateUsername(username);
    const salt = uid();
    add('Admins', {
      admin_id: uid(),
      username: username.toLowerCase(),
      display_name: 'ผู้ดูแลระบบ',
      role: 'SUPER_ADMIN',
      status: 'active',
      salt,
      password_hash: passwordHash(password, salt),
      created_at: now(),
      updated_at: now(),
    });
    props().deleteProperty('BOOTSTRAP_PASSWORD');
    props().deleteProperty('ADMIN_PASSWORD');
    props().deleteProperty('BOOTSTRAP_USERNAME');
    return 'สร้าง SUPER_ADMIN สำเร็จ';
  });
}
function bytes64(b) {
  return Utilities.base64EncodeWebSafe(b).replace(/=+$/, '');
}
function digest(s) {
  return bytes64(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8),
  );
}
function sign(s) {
  require_(prop('AUTH_PEPPER'), 'NOT_CONFIGURED', 'ยังไม่ได้ตั้งค่าระบบ');
  return bytes64(
    Utilities.computeHmacSha256Signature(String(s), prop('AUTH_PEPPER'), Utilities.Charset.UTF_8),
  );
}
function equal(a, b) {
  a = String(a || '');
  b = String(b || '');
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
function passwordHash(password, salt) {
  let h = sign(salt + '|' + password);
  for (let i = 0; i < 6000; i++) h = digest(h + '|' + salt);
  return h;
}
function validatePassword(p) {
  require_(
    typeof p === 'string' && p.length >= 16 && p.length <= 200,
    'VALIDATION',
    'รหัสผ่านต้องมี 16–200 ตัวอักษร ใช้รหัสผ่านสุ่มยาวและไม่ใช้ซ้ำ',
  );
}
function validateUsername(u) {
  require_(/^[a-zA-Z0-9_.-]{3,50}$/.test(u), 'VALIDATION', 'ชื่อบัญชีต้องมี 3–50 ตัว: a-z, 0-9, _, . หรือ -');
}
function rate(key, max, seconds) {
  const c = CacheService.getScriptCache(),
    k = 'rate:' + digest(key);
  const raw = c.get(k),
    v = raw ? JSON.parse(raw) : { n: 0, t: Date.now() };
  if (Date.now() - v.t > seconds * 1000) {
    v.n = 0;
    v.t = Date.now();
  }
  require_(v.n < max, 'RATE_LIMIT', 'คำขอมากเกินไป กรุณาลองใหม่ภายหลัง');
  v.n++;
  c.put(k, JSON.stringify(v), seconds);
}
function login(d, ctx) {
  const username = clean(d.username, 51).toLowerCase();
  rate('login:' + ctx.ip, 10, 600);
  rate('account:' + username, 8, 600);
  const a = rows('Admins').find((r) => r.username === username && r.status === 'active');
  const candidate = typeof d.password === 'string' && d.password.length <= 200 ? d.password : '';
  const modern = a?.password_hash.startsWith('s3.');
  require_(
    typeof d.password === 'string' && d.password.length <= 200,
    'AUTH',
    'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง',
  );
  const hash = modern ? modernHash(d.proof, a.salt) : passwordHash(candidate, a ? a.salt : 'dummy-salt');
  require_(a && equal(hash, a.password_hash), 'AUTH', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  if (!modern && d.proof) patch('Admins', a, { password_hash: modernHash(d.proof, a.salt) });
  const token = uid() + uid() + uid();
  add('Sessions', {
    session_id: uid(),
    admin_id: a.admin_id,
    token_hash: digest(token),
    expires_at: String(Date.now() + 6 * 3600000),
    revoked: 'false',
    created_at: now(),
  });
  audit(a, 'login', a.admin_id, null, null);
  return { token, user: adminPublic(a), expiresAt: Date.now() + 6 * 3600000 };
}
function adminPublic(a) {
  return {
    admin_id: a.admin_id,
    username: a.username,
    display_name: a.display_name,
    role: a.role,
    status: a.status,
    can_correct: a.can_correct === 'true',
  };
}
function auth(token) {
  require_(
    typeof token === 'string' && token.length <= 150 && token.length >= 40,
    'AUTH',
    'กรุณาเข้าสู่ระบบ',
  );
  const hash = digest(token);
  const s = rows('Sessions').find(
    (r) => r.revoked !== 'true' && Number(r.expires_at) > Date.now() && equal(r.token_hash, hash),
  );
  require_(s, 'AUTH', 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
  const a = rows('Admins').find((r) => r.admin_id === s.admin_id && r.status === 'active');
  require_(a && ROLES.includes(a.role), 'AUTH', 'บัญชีถูกระงับ');
  return Object.assign({}, a, { session: s });
}
function logout(d, c) {
  audit(c.admin, 'logout', c.admin.admin_id, null, null);
  patch('Sessions', c.admin.session, { revoked: 'true' });
  return { loggedOut: true };
}
function sessionInfo(d, c) {
  return adminPublic(c.admin);
}
function revokeSessions(id) {
  rows('Sessions')
    .filter((s) => s.admin_id === id && s.revoked !== 'true')
    .forEach((s) => patch('Sessions', s, { revoked: 'true' }));
}
function boundedPage(items, d) {
  const limit = Math.min(200, Math.max(1, Math.floor(Number(d.limit) || 25))),
    page = Math.max(1, Math.floor(Number(d.page) || 1));
  return { items: items.slice((page - 1) * limit, page * limit), total: items.length, page, limit };
}
function contains_(obj, q) {
  q = clean(q, 200).toLowerCase();
  return !q || Object.values(obj).some((v) => String(v).toLowerCase().includes(q));
}
function dateValid(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  let d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}
function timeValid(s) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}
function imageRef(s) {
  s = clean(s, 1000);
  require_(
    !s || /^img:[a-zA-Z0-9-]+$/.test(s) || /^https:\/\/[^\s<>"']+$/.test(s),
    'VALIDATION',
    'URL รูปภาพต้องเป็น HTTPS หรือภาพที่อัปโหลด',
  );
  return s;
}
function routes() {
  return {
    health: [health, 'public'],
    getDisplay: [getDisplay, 'public'],
    revokeAdmin: [revokeAdmin, 'super', true],
    getActiveEvent: [getActiveEvent, 'public'],
    getAttendees: [getAttendees, 'public'],
    getStudentById: [getStudentById, 'public', true],
    saveAttendance: [saveAttendance, 'public', true],
    getImage: [getImage, 'public'],
    login: [login, 'public', true],
    sessionInfo: [sessionInfo, 'view'],
    logout: [logout, 'view', true],
    changePassword: [changePassword, 'view', true],
    getDashboard: [getDashboard, 'view'],
    getEvents: [getEvents, 'view'],
    getStudents: [getStudents, 'edit'],
    getDepartments: [getDepartments, 'view'],
    getReport: [getReport, 'view'],
    getLiveRoster: [getLiveRoster, 'view'],
    getAuditLogs: [getAuditLogs, 'super'],
    getSettings: [getSettings, 'super'],
    getAnnouncements: [getAnnouncements, 'edit'],
    getPrivateImage: [getPrivateImage, 'edit'],
    saveEvent: [saveEvent, 'edit', true],
    copyEvent: [copyEvent, 'edit', true],
    selectEvent: [selectEvent, 'edit', true],
    openEvent: [openEvent, 'edit', true],
    closeEvent: [closeEvent, 'edit', true],
    archiveEvent: [archiveEvent, 'edit', true],
    saveStudent: [saveStudent, 'edit', true],
    importStudents: [importStudents, 'edit', true],
    bulkStudents: [bulkStudents, 'edit', true],
    saveDepartment: [saveDepartment, 'edit', true],
    updateAttendanceStatus: [updateAttendanceStatus, 'correct', true],
    saveAnnouncement: [saveAnnouncement, 'edit', true],
    uploadImage: [uploadImage, 'edit', true],
    saveSettings: [saveSettings, 'super', true],
    getAdmins: [getAdmins, 'super'],
    saveAdmin: [saveAdmin, 'super', true],
  };
}
function doPost(e) {
  ROW_CACHE = Object.create(null);
  let out;
  try {
    const raw = e && e.postData && e.postData.contents;
    require_(raw && raw.length < 1400000, 'VALIDATION', 'ขนาดคำขอไม่ถูกต้อง');
    const q = JSON.parse(raw);
    require_(q && typeof q === 'object' && !Array.isArray(q), 'VALIDATION', 'คำขอไม่ถูกต้อง');
    require_(prop('API_KEY') && equal(q.key, prop('API_KEY')), 'FORBIDDEN', 'ไม่ได้รับอนุญาต');
    require_(
      q.version === RELEASE && q.gas === GAS_BUILD && q.action === 'v3' && typeof q.command === 'string',
      'VERSION',
      'อัปเดต Netlify และ Apps Script ให้ตรงกัน',
    );
    q.action = q.command;
    if (q.action !== 'health') require_(ready(), 'SCHEMA', 'ตรวจสอบฐานข้อมูลและรัน migrate ก่อนเปิดใช้');
    const table = routes(),
      r = Object.prototype.hasOwnProperty.call(table, q.action) ? table[q.action] : null;
    require_(r, 'NOT_FOUND', 'ไม่พบคำสั่ง');
    const data = q.data == null ? {} : q.data;
    require_(typeof data === 'object' && !Array.isArray(data), 'VALIDATION', 'ข้อมูลไม่ถูกต้อง');
    const execute = () => {
      const c = { ip: clean(q.ip, 100) || 'unknown', token: q.token, admin: null };
      if (r[1] !== 'public') {
        c.admin = auth(q.token);
        require_(
          (r[1] === 'view' &&
            (c.admin.role !== 'REGISTRATION_STAFF' ||
              ['logout', 'sessionInfo', 'changePassword', 'getLiveRoster', 'getEvents'].includes(
                q.action,
              ))) ||
            (['edit', 'correct'].includes(r[1]) && ['SUPER_ADMIN', 'ADMIN'].includes(c.admin.role)) ||
            (r[1] === 'correct' && c.admin.role === 'REGISTRATION_STAFF' && c.admin.can_correct === 'true') ||
            (r[1] === 'super' && c.admin.role === 'SUPER_ADMIN'),
          'FORBIDDEN',
          'ไม่มีสิทธิ์ดำเนินการ',
        );
      }
      return r[0](data, c);
    };
    out = {
      success: true,
      message: 'สำเร็จ',
      data: (r[2] ? withLock(execute) : execute()) ?? null,
      errorCode: null,
      timestamp: new Date().toISOString(),
    };
  } catch (err) {
    if (!err.code) console.error(err.stack || String(err));
    out = {
      success: false,
      message: err.safe ? err.message : 'ระบบขัดข้อง กรุณาติดต่อผู้ดูแล',
      data: null,
      errorCode: err.safe ? err.code : 'INTERNAL',
      timestamp: new Date().toISOString(),
    };
  }
  out.version = RELEASE;
  out.gas = GAS_BUILD;
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
function doGet() {
  return ContentService.createTextOutput('PNN Attendance API — POST only');
}
