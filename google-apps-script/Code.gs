/** PNN Attendance System 4.0 — Apps Script V8, Asia/Bangkok.
 * Keep existing columns in place. New columns are appended by migrate().
 */
const RELEASE = '4.0.0';
const GAS_BUILD = 'bbf969dfd628';
const TZ = 'Asia/Bangkok';
const SCHEMA_VERSION = '4';
const CACHE_TTL = 45;
const SCHEMA = {
  Students: 'student_id,full_name,nickname,year,faculty,department,status,profile_image,updated_at',
  Attendance:
    'attendance_id,event_id,student_id,date,check_in_time,status,created_at,updated_at,updated_by,reason',
  Events:
    'event_id,event_name,event_date,start_time,late_time,end_time,event_status,created_at,description,mode,archived,eligible_departments,pin_hash,poster,snapshot_at,snapshot_source,updated_at,eligible_students',
  Departments: 'department_id,department_name,status,updated_at',
  Settings: 'setting_key,setting_value',
  AuditLogs: 'log_id,admin_id,action,target_id,old_value,new_value,timestamp,reason',
  Admins: 'admin_id,username,display_name,role,status,salt,password_hash,created_at,updated_at,can_correct,failed_attempts,locked_until',
  Sessions: 'session_id,admin_id,token_hash,expires_at,revoked,created_at',
  EventMembers: 'event_id,student_id,full_name,nickname,year,faculty,department,snapshot_at',
  Announcements: 'announcement_id,title,body,image,start_at,end_at,status,updated_at',
  Images: 'image_id,drive_id,mime,visibility,created_at,owner_id',
};
const DEFAULTS = {
  organization_name: 'ชมรมประสานงานนักศึกษาเพื่อน้องผู้ด้อยโอกาสทางการศึกษา มหาวิทยาลัยขอนแก่น',
  footer: 'PNN Attendance System 4.0',
  live_groups: 'false',
  extra_states: '',
  checkin_enabled: 'true',
  site_name: 'PNN Attendance System 4.0',
  active_event_id: '',
  primary_color: '#1e3a8a',
  secondary_color: '#4338ca',
  welcome_text: 'ยินดีต้อนรับสู่ระบบเช็กชื่อออนไลน์',
  contact: '',
  logo: '',
  cover: '',
  background: '',
  dark_mode: 'true',
  poll_seconds: '20',
  public_list: 'count',
  pin_enabled: 'true',
};
const PUBLIC_SETTINGS = Object.keys(DEFAULTS).filter((k) => k !== 'active_event_id');
const STATUS = ['มา', 'มาสาย', 'ขาด', 'ลา', 'ยังไม่เช็กชื่อ'];
const ROLES = ['SUPER_ADMIN', 'ADMIN', 'REGISTRATION_STAFF', 'VIEWER'];
const prop = (k) => PropertiesService.getScriptProperties().getProperty(k);
const props = () => PropertiesService.getScriptProperties();
const now = (f, d) => {
  const date = d || new Date();
  return Utilities.formatDate(date, TZ, f || 'yyyy-MM-dd HH:mm:ss') +
    (f ? '' : '.' + String(date.getMilliseconds()).padStart(3, '0'));
};
const uid = () => Utilities.getUuid();
let DB_CACHE = null, ROW_CACHE = Object.create(null), TAB_CACHE = Object.create(null),
  HEADER_CACHE = Object.create(null), DIRTY = new Set();
function resetRequest() {
  DB_CACHE = null; ROW_CACHE = Object.create(null); TAB_CACHE = Object.create(null);
  HEADER_CACHE = Object.create(null); DIRTY = new Set();
}
function db() {
  const id = prop('SPREADSHEET_ID');
  require_(id, 'NOT_CONFIGURED', 'ยังไม่ได้ตั้งค่า SPREADSHEET_ID');
  return DB_CACHE || (DB_CACHE = SpreadsheetApp.openById(id));
}
function revisions(names) {
  const all=props().getProperties();
  return names.map(n=>all['REV_'+n]||'0').join(':');
}
function cacheKey(scope, names, variant = '') {
  return 'p4:' + scope + ':' + digest([GAS_BUILD, prop('SPREADSHEET_ID'), revisions(names), variant].join('|'));
}
function cached(key, ttl, loader) {
  const c = CacheService.getScriptCache();
  try { const hit = c.get(key); if (hit) return JSON.parse(hit); } catch (_) {}
  const value = loader();
  // GAS cache has a 100 KB per-key limit; stay below it even with Thai UTF-8.
  try {
    const json = JSON.stringify(value);
    if (json.length < 29000) c.put(key, json, ttl);
  } catch (_) {}
  return value;
}
function invalidateWrites() {
  if (!DIRTY.size) return;
  const rev = uid();
  props().setProperties(Object.fromEntries([...DIRTY].map(n=>['REV_'+n,rev])));
  DIRTY.clear();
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
  require_(Object.prototype.hasOwnProperty.call(SCHEMA, name), 'SCHEMA', 'ไม่รู้จักชีต');
  if (TAB_CACHE[name]) return TAB_CACHE[name];
  const t = db().getSheetByName(name);
  require_(t, 'SCHEMA', 'ไม่พบชีต ' + name + ' กรุณาติดตั้งฐานข้อมูล');
  return TAB_CACHE[name] = t;
}
function verifyHeaders(name, h) {
  const required = SCHEMA[name].split(',');
  require_(new Set(h.filter(Boolean)).size === h.filter(Boolean).length &&
    required.every(k => h.includes(k)), 'SCHEMA', 'หัวคอลัมน์ไม่ตรง: ' + name);
  return h;
}
function headers(name) {
  if (HEADER_CACHE[name]) return HEADER_CACHE[name];
  const t = tab(name);
  require_(t.getLastColumn() > 0, 'SCHEMA', 'ชีตไม่มีหัวคอลัมน์: ' + name);
  return HEADER_CACHE[name] = verifyHeaders(name, t.getRange(1, 1, 1, t.getLastColumn()).getDisplayValues()[0]);
}
function rows(name) {
  if (ROW_CACHE[name]) return ROW_CACHE[name];
  const t = tab(name), width = t.getLastColumn(), height = t.getLastRow();
  require_(width && height, 'SCHEMA', 'ชีตไม่มีหัวคอลัมน์: ' + name);
  const v = t.getRange(1, 1, height, width).getDisplayValues();
  const h = HEADER_CACHE[name] = verifyHeaders(name, v.shift());
  const known = SCHEMA[name].split(','), positions = known.map(k => h.indexOf(k));
  return ROW_CACHE[name] = v.map((r, i) => {
    const o = { _row: i + 2 };
    known.forEach((k, j) => { o[k] = r[positions[j]]; });
    return o;
  }).filter(r => known.some(k => r[k] !== '' && r[k] != null));
}
function plain(r) {
  if (!r) return null;
  const a = Object.assign({}, r); delete a._row; return a;
}
function columnRuns(columns) {
  const groups = [];
  for (const n of [...columns].sort((a,b) => a-b)) {
    const g = groups[groups.length-1];
    if (g && n === g[g.length-1]+1) g.push(n); else groups.push([n]);
  }
  return groups;
}
function appendMany(name, data) {
  if (!data.length) return;
  const t = tab(name), h = headers(name), start = t.getLastRow() + 1;
  const needed = start + data.length - 1 - t.getMaxRows();
  if (needed > 0) t.insertRowsAfter(t.getMaxRows(), needed);
  // Append into known columns only, leaving new/unmanaged columns untouched.
  const known = SCHEMA[name].split(','); DIRTY.add(name);
  for (const g of columnRuns(known.map(k => h.indexOf(k)))) {
    t.getRange(start, 1+g[0], data.length, g.length).setNumberFormat('@')
      .setValues(data.map(r => g.map(j => safeCell(r[h[j]]))));
  }
  if (ROW_CACHE[name]) ROW_CACHE[name].push(...data.map((r,i) => ({
    _row: start+i, ...Object.fromEntries(known.map(k => [k, String(r[k] ?? '')]))
  })));
}
function add(name, r) { appendMany(name, [r]); }
function patchMany(name, updates) {
  if (!updates.length) return;
  const t = tab(name), h = headers(name), byColumn = new Map();
  for (const {old, values} of updates) {
    for (const k of Object.keys(values)) {
      require_(SCHEMA[name].split(',').includes(k) && h.includes(k), 'SCHEMA', 'ไม่พบคอลัมน์ ' + k);
      if (String(old[k] ?? '') === String(values[k] ?? '')) continue;
      const j = h.indexOf(k);
      if (!byColumn.has(j)) byColumn.set(j, []);
      byColumn.get(j).push([old._row, safeCell(values[k])]);
    }
  }
  if (!byColumn.size) return;
  DIRTY.add(name);
  // Group columns with identical affected row sets, then contiguous rows and columns.
  const patterns = new Map();
  for (const [j, cells] of byColumn) {
    cells.sort((a,b)=>a[0]-b[0]);
    const key = cells.map(x=>x[0]).join(',');
    if (!patterns.has(key)) patterns.set(key, []);
    patterns.get(key).push(j);
  }
  for (const [key, cols] of patterns) {
    const rowNums = key.split(',').map(Number), rowIndex = new Map(rowNums.map((r,i)=>[r,i]));
    for (const rg of columnRuns(rowNums)) for (const cg of columnRuns(cols)) {
      t.getRange(rg[0], cg[0]+1, rg.length, cg.length).setNumberFormat('@').setValues(
        rg.map(r=>cg.map(j=>byColumn.get(j)[rowIndex.get(r)][1])));
    }
  }
  if (ROW_CACHE[name]) {
    const byRow = new Map(updates.map(u=>[u.old._row,u.values]));
    ROW_CACHE[name] = ROW_CACHE[name].map(r=>byRow.has(r._row) ?
      Object.assign({},r,Object.fromEntries(Object.entries(byRow.get(r._row)).map(([k,v])=>[k,String(v??'')]))) : r);
  }
}
function patch(name, old, values) {
  patchMany(name, [{old,values}]); return Object.assign({}, old, values);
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
  if (!l.tryLock(5000)) fail('BUSY', 'ระบบกำลังประมวลผล กรุณาลองอีกครั้ง');
  try {
    ROW_CACHE = Object.create(null); HEADER_CACHE = Object.create(null);
    return fn();
  } finally {
    try {
      if (DIRTY.size) SpreadsheetApp.flush();
    } finally {
      try { invalidateWrites(); } finally { l.releaseLock(); }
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
  resetRequest();
  return withLock(() => {
    if (!prop('SPREADSHEET_ID')) {
      const active = SpreadsheetApp.getActiveSpreadsheet();
      require_(active, 'NOT_CONFIGURED', 'ตั้ง Script Property SPREADSHEET_ID ก่อน');
      props().setProperty('SPREADSHEET_ID', active.getId());
    }
    const spreadsheet = db();
    const upgrading = prop('SCHEMA_VERSION') !== SCHEMA_VERSION || prop('SCHEMA_DB') !== spreadsheet.getId();
    const original = {};
    if (upgrading) {
      if (spreadsheet.getSheets().some(t=>t.getLastRow()>0) &&
        (prop('BACKUP_SOURCE') !== spreadsheet.getId() || !prop('BACKUP_ID') || prop('BACKUP_TARGET_SCHEMA') !== SCHEMA_VERSION)) {
        props().setProperty('BACKUP_ID', backupDatabase());
        props().setProperty('BACKUP_SOURCE', spreadsheet.getId());
        props().setProperty('BACKUP_TARGET_SCHEMA', SCHEMA_VERSION);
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
        if (!t || t.getLastRow() < 2) return false;
        const values = t.getDataRange().getDisplayValues(), h = values.shift();
        const j = h.indexOf(n === 'Admins' ? 'password_hash' : 'pin_hash');
        return j >= 0 && values.some(r=>r[j]);
      })
    )
      fail('CONFIG', 'ต้องใช้ AUTH_PEPPER เดิม');

    if (upgrading) props().deleteProperty('SCHEMA_VERSION');
    for (const name of Object.keys(SCHEMA)) {
      const t = spreadsheet.getSheetByName(name);
      if (t && t.getLastRow()) {
        const h = t.getRange(1,1,1,t.getLastColumn()).getDisplayValues()[0];
        require_(new Set(h.filter(Boolean)).size === h.filter(Boolean).length, 'SCHEMA', 'หัวคอลัมน์ซ้ำ: '+name);
        const key = SCHEMA[name].split(',')[0];
        require_(t.getLastRow() < 2 || h.includes(key), 'SCHEMA', 'ไม่พบคีย์เดิม: '+name);
      }
    }
    spreadsheet.setSpreadsheetTimeZone(TZ);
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
        DIRTY.add(name);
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
    if (upgrading) {
      patchMany('Sessions', rows('Sessions').filter(s=>s.revoked!=='true').map(old=>({old,values:{revoked:'true'}})));
      for (const key of ['site_name','footer']) {
        if (settings()[key] === 'PNN Attendance System 3.0') setSetting(key, DEFAULTS[key]);
      }
    }
    props().setProperty('SCHEMA_VERSION', SCHEMA_VERSION);
    props().setProperty('SCHEMA_DB', spreadsheet.getId());
    return { schemaVersion: Number(SCHEMA_VERSION), incomplete, validation, adminCount: rows('Admins').length };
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
    const username = clean(prop('BOOTSTRAP_USERNAME'), 50),
      password = prop('BOOTSTRAP_PASSWORD') || '';
    const proof = prop('BOOTSTRAP_PROOF');
    require_(proof || password, 'CONFIG', 'ตั้ง BOOTSTRAP_PROOF หรือ BOOTSTRAP_PASSWORD ก่อน');
    if (!proof) validatePassword(password);
    validateUsername(username);
    const salt = uid();
    add('Admins', {
      admin_id: uid(),
      username: username.toLowerCase(),
      display_name: 'ผู้ดูแลระบบ',
      role: 'SUPER_ADMIN',
      status: 'active',
      salt,
      password_hash: proof ? modernHash(proof, salt) : passwordHash(password, salt),
      can_correct: 'true',
      created_at: now(),
      updated_at: now(),
    });
    props().deleteProperty('BOOTSTRAP_PASSWORD');
    props().deleteProperty('BOOTSTRAP_PROOF');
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
  rate('login:' + ctx.ip, 10, 600); rate('account:' + username, 8, 600);
  const a = rows('Admins').find(r => r.username === username && r.status === 'active');
  require_(!a || Number(a.locked_until || 0) <= Date.now(), 'RATE_LIMIT', 'ลองใหม่หลัง 10 นาที');
  const candidate = typeof d.password === 'string' && d.password.length <= 200 ? d.password : '';
  const modern = a?.password_hash.startsWith('s3.');
  const hash = modern ? modernHash(d.proof, a.salt) :
    a ? passwordHash(candidate, a.salt) : modernHash(d.proof, 'dummy-salt');
  const valid = !!a && !!candidate && equal(hash, a.password_hash);
  return withLock(()=>{
    const live = rows('Admins').find(r=>r.admin_id===a?.admin_id && r.status==='active');
    require_(!live || Number(live.locked_until || 0) <= Date.now(), 'RATE_LIMIT', 'ลองใหม่หลัง 10 นาที');
    if (!valid || !live || live.password_hash !== a.password_hash || live.username !== username) {
      if (live && live.password_hash === a.password_hash) {
        const n = Number(live.failed_attempts || 0)+1;
        patch('Admins',live,{failed_attempts:String(n>=8?0:n),locked_until:n>=8?String(Date.now()+600000):''});
      }
      fail('AUTH', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    }
    const fields = {failed_attempts:'0', locked_until:''};
    if (!modern && d.proof) fields.password_hash = modernHash(d.proof, live.salt);
    patch('Admins',live,fields);
    const token = uid()+uid()+uid(), expiry = Date.now()+21600000;
    add('Sessions',{session_id:uid(),admin_id:live.admin_id,token_hash:digest(token),
      expires_at:String(expiry), revoked:'false',created_at:now()});
    audit(live,'login',live.admin_id,null,null);
    return {token,user:adminPublic(live),expiresAt:expiry};
  });
}
function adminPublic(a) {
  return {
    admin_id: a.admin_id,
    username: a.username,
    display_name: a.display_name,
    role: a.role,
    status: a.status,
    can_correct: a.can_correct === 'true',
    updated_at: a.updated_at,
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
  patchMany('Sessions', rows('Sessions').filter(s=>s.admin_id===id && s.revoked!=='true').map(old=>({old,values:{revoked:'true'}})));
}
function exportItems(items) {
  require_(items.length<=5000,'LIMIT','ส่งออกได้สูงสุด 5,000 รายการต่อครั้ง กรุณากรองข้อมูลให้แคบลง');
  return {items,total:items.length};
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
    getStudentById: [getStudentById, 'public'],
    saveAttendance: [saveAttendance, 'public', true],
    getImage: [getImage, 'public'],
    login: [login, 'public'],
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
    diagnostics: [diagnostics, 'super'],
    createBackup: [createBackup, 'super', true],
    getAdmins: [getAdmins, 'super'],
    saveAdmin: [saveAdmin, 'super', true],
  };
}
function doPost(e) {
  resetRequest();
  let out;
  try {
    const raw = e && e.postData && e.postData.contents;
    require_(raw && raw.length < 1400000, 'VALIDATION', 'ขนาดคำขอไม่ถูกต้อง');
    let q; try { q = JSON.parse(raw); } catch (_) { fail('VALIDATION','JSON ไม่ถูกต้อง'); }
    require_(q && typeof q === 'object' && !Array.isArray(q), 'VALIDATION', 'คำขอไม่ถูกต้อง');
    require_(prop('API_KEY') && equal(q.key, prop('API_KEY')), 'FORBIDDEN', 'ไม่ได้รับอนุญาต');
    require_(
      q.version === RELEASE && q.gas === GAS_BUILD && q.action === 'v4' && typeof q.command === 'string',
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
      error: null,
      timestamp: new Date().toISOString(),
    };
  } catch (err) {
    if (!err.code) console.error('PNN internal error: ' + (err.name || 'Error'));
    out = {
      success: false,
      message: err.safe ? err.message : 'ระบบขัดข้อง กรุณาติดต่อผู้ดูแล',
      data: null,
      errorCode: err.safe ? err.code : 'INTERNAL',
      error: {code: err.safe ? err.code : 'INTERNAL', message: err.safe ? err.message : 'ระบบขัดข้อง'},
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
function ready() {
  return (
    prop('SCHEMA_VERSION') === SCHEMA_VERSION && !!prop('SPREADSHEET_ID') && prop('SCHEMA_DB') === prop('SPREADSHEET_ID')
  );
}
function health(d, c) {
  if (c) rate('health:' + c.ip, 30, 60);
  return {database:ready(), gas:true, serverTime:now(), backend:RELEASE, gasBuild:GAS_BUILD,
    schemaVersion:SCHEMA_VERSION, check:'installation-marker'};
}
function healthCheck() { resetRequest(); return health({}, null); }
function diagnostics() {
  const result = validateDatabase();
  let activeSuperAdmins=0;
  try{activeSuperAdmins=rows('Admins').filter(a=>a.role==='SUPER_ADMIN'&&a.status==='active'&&a.password_hash&&a.salt).length;}catch(_){}
  return {...result, database:result.errors.length===0 && ready(),
    schemaVersion:SCHEMA_VERSION, version:RELEASE, gasBuild:GAS_BUILD,
    routeCount:Object.keys(routes()).length,
    activeSuperAdmins};
}
function verifyInstallation() {
  resetRequest();
  const result = diagnostics();
  const readyToDeploy = result.database && result.activeSuperAdmins>0 && !!prop('API_KEY') && !!prop('AUTH_PEPPER');
  const out = {...result,readyToDeploy}; console.log(JSON.stringify(out)); return out;
}
function initializeDatabase() { return setup(); }
function setupSystem() {
  const installation = setup();
  if (!installation.adminCount && (prop('BOOTSTRAP_PASSWORD') || prop('BOOTSTRAP_PROOF'))) bootstrapAdmin();
  return verifyInstallation();
}
function createBackup(d,c) {
  backupDatabase();
  audit(c.admin,'backupDatabase','Database',null,{completed:true});
  return {completed:true,at:now()};
}
function validateDatabase() {
  ROW_CACHE = Object.create(null); HEADER_CACHE = Object.create(null);
  const problems = [];
  for (const name of Object.keys(SCHEMA)) {
    try { headers(name); } catch (err) { problems.push(name + ': ' + (err.code || 'ACCESS')); }
  }
  if (problems.length) return {errors:problems,warnings:[],counts:{}};
  const errors = [],
    warnings = [],
    counts = {},
    events = new Set(rows('Events').map((x) => x.event_id));
  const keys = {
    Students: 'student_id',
    Events: 'event_id',
    Admins: 'admin_id',
    Departments: 'department_id',
    Settings: 'setting_key',
    Sessions: 'session_id',
    Images: 'image_id',
    Announcements: 'announcement_id',
    Attendance: 'attendance_id',
  };
  for (const [name, cols] of Object.entries(SCHEMA)) {
    const h = headers(name);
    if (
      !cols.split(',').every((k) => h.includes(k)) ||
      new Set(h.filter(Boolean)).size !== h.filter(Boolean).length
    )
      errors.push(name + ' headers');
    const seen = new Set(),
      pairs = new Set();
    counts[name] = rows(name).length;
    for (const x of rows(name)) {
      const label = name + ' #' + x._row;
      const key = keys[name],
        v = x[key];
      if (key && (!v || seen.has(v))) errors.push(label + ' ' + key);
      seen.add(v);
      if (['Attendance', 'EventMembers', 'Students'].includes(name)) {
        const id = matchingId(x.student_id),
          pair = JSON.stringify([x.event_id, id]);
        if (!id || pairs.has(pair)) errors.push(label + ' student_id');
        pairs.add(pair);
        if (name !== 'Students' && !events.has(x.event_id)) errors.push(label + ' event_id');
      }
      if (name === 'Admins' && (!ROLES.includes(x.role) || !x.salt || !x.password_hash))
        errors.push(label + ' account');
      if (
        name === 'Events' &&
        (!dateValid(x.event_date) ||
          ![x.start_time, x.late_time, x.end_time].every(timeValid) ||
          x.start_time > x.late_time ||
          x.late_time > x.end_time ||
          x.start_time >= x.end_time)
      )
        errors.push(label + ' time');
    }
  }
  for (const [n, k, normalize] of [
    ['Departments', 'department_name', deptKey],
    ['Admins', 'username', (s) => s.trim().toLowerCase()],
  ]) {
    const seen = new Set();
    for (const x of rows(n)) {
      const v = normalize(x[k]);
      if (!v || seen.has(v)) errors.push(n + ' #' + x._row + ' ' + k);
      seen.add(v);
    }
  }
  if (settings().active_event_id && !events.has(settings().active_event_id)) errors.push('active_event_id');
  for (const e of rows('Events')) if (incomplete(e)) warnings.push('Snapshot #' + e._row);
  const result = { errors, warnings, counts };
  return result;
}
function incomplete(e) {
  if (/^legacy/.test(e.snapshot_source)) return true;
  if (!e.snapshot_at)
    return (
      eventPhase(e) === 'CLOSED' ||
      e.archived === 'true' ||
      rows('Attendance').some((a) => a.event_id === e.event_id)
    );
  const members = rows('EventMembers').filter((m) => m.event_id === e.event_id),
    ids = new Set(members.map((m) => matchingId(m.student_id)));
  return (
    !ids.size ||
    members.some((m) => !m.full_name) ||
    rows('Attendance').some((a) => a.event_id === e.event_id && !ids.has(matchingId(a.student_id)))
  );
}
function deptKey(v) {
  return String(v || '')
    .normalize('NFKC')
    .replace(/[\s\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase();
}
function nearName(a, b) {
  if (a.length > b.length) return nearName(b, a);
  if (b.length - a.length > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + (a.length === b.length ? 1 : 0)) === b.slice(i + 1);
}
function extras() {
  return settings()
    .extra_states.split('|')
    .map((v) => v.trim())
    .filter(Boolean);
}
function finalState(s, closed) {
  return !s || ['ยังไม่เช็คชื่อ', 'ยังไม่เช็กชื่อ'].includes(s) ? (closed ? 'ขาด' : 'ยังไม่เช็กชื่อ') : s;
}
function initials(s) {
  return String(s || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => Array.from(w)[0] + '.')
    .join(' ');
}
function modernHash(proof, salt) {
  require_(typeof proof === 'string' && /^[\da-f]{64}$/.test(proof), 'AUTH', 'ตรวจสอบระบบรหัสผ่าน');
  return 's3.' + sign(salt + '|' + proof);
}
function revokeAdmin(d, c) {
  require_(
    rows('Admins').some((x) => x.admin_id === d.admin_id),
    'NOT_FOUND',
    'ไม่พบบัญชี',
  );
  revokeSessions(d.admin_id);
  audit(c.admin, 'revokeSessions', d.admin_id, null, null);
  return { revoked: true };
}
function displayPayload() {
  return cached(cacheKey('display',DISPLAY_DEPS,String(Math.floor(Date.now()/60000))),CACHE_TTL,()=>{
    const e=activeEvent(),s=settings(),state=s.checkin_enabled==='true'?eventPhase(e):'CLOSED';
    const base={event:eventPublic(e),state,settings:readPublicSettings(),groups:[],summary:null,recent:[],legacy:false};
    if(!e || s.public_list==='off') return base;
    const roster=reportRows(e);
    const recent=roster.filter(r=>['มา','มาสาย'].includes(r.state)&&r.time)
      .sort((a,b)=>(b.date+' '+b.time).localeCompare(a.date+' '+a.time)).slice(0,5)
      .map(r=>({status:r.state,...(s.public_list==='names'?{name:initials(r.full_name)}:{})}));
    return {...base,summary:summarize(roster),legacy:incomplete(e),recent,
      groups:s.live_groups==='true'?departmentGroups(roster).map(g=>{
        const stats=summarize(g.members);return {name:g.name,attended:stats.attended,total:stats.total};
      }):[]};
  });
}
function getDisplay(d,c) {
  if(c) rate('display:'+c.ip,240,60);
  const payload=displayPayload(), revision=digest(JSON.stringify(payload));
  return d.revision===revision?{notModified:true,revision,serverTime:Date.now()}:
    {...payload,revision,serverTime:Date.now()};
}
// Optional initial setup, callable only from the script editor. Never used to compute eligibility.
function installDepartments() {
  return withLock(() => {
    require_(
      ready() && !rows('Departments').length && !rows('Students').length,
      'CONFLICT',
      'ใช้ได้เฉพาะฐานข้อมูลใหม่ที่ยังไม่มีฝ่ายและสมาชิก',
    );
    const names = [
      'สวัสดิการ',
      'นันทนาการ',
      'วิชาการ',
      'สถานที่',
      'ปกครอง',
      'โสตทัศนูปกรณ์',
      'พยาบาล',
      'ประสานงาน',
      'ทะเบียนและธุรการ',
      'พัสดุ',
      'จัดหาทุน',
    ];
    appendMany(
      'Departments',
      names.map((n) => ({
        department_id: uid(),
        department_name: 'ฝ่าย' + n,
        status: 'active',
        updated_at: now(),
      })),
    );
    audit(null, 'installDepartments', 'Departments', null, { count: names.length });
    return names.length;
  });
}
