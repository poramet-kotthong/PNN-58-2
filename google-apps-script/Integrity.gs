function ready() {
  return (
    prop('SCHEMA_VERSION') === '3' && !!prop('SPREADSHEET_ID') && prop('SCHEMA_DB') === prop('SPREADSHEET_ID')
  );
}
function health(d, c) {
  rate('health:' + c.ip, 30, 60);
  let database = false;
  try {
    database =
      ready() &&
      Object.entries(SCHEMA).every(([name, cols]) => {
        const h = headers(name);
        return cols.split(',').every((k) => h.includes(k));
      });
  } catch (_) {}
  return { database, gas: true, serverTime: now(), backend: RELEASE, gasBuild: GAS_BUILD };
}
function validateDatabase() {
  ROW_CACHE = Object.create(null);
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
  console.log(JSON.stringify(result));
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
function getDisplay(d, c) {
  rate('display:' + c.ip, 300, 60);
  const e = activeEvent(),
    s = settings(),
    state = s.checkin_enabled === 'true' ? eventPhase(e) : 'CLOSED';
  const base = {
    event: eventPublic(e),
    state,
    serverTime: Date.now(),
    settings: readPublicSettings(),
    groups: [],
    summary: null,
  };
  if (!e || s.public_list === 'off') return base;
  const cache = CacheService.getScriptCache(),
    key = 'v3display:' + digest(db().getId() + e.event_id + state + s.live_groups),
    hit = cache.get(key);
  if (hit) return { ...base, ...JSON.parse(hit) };
  const roster = reportRows(e),
    stats = {
      summary: summarize(roster),
      legacy: incomplete(e),
      groups:
        s.live_groups === 'true'
          ? departmentGroups(roster).map((g) => ({
              name: g.name,
              attended: summarize(g.members).attended,
              total: g.members.length,
            }))
          : [],
    };
  const value = JSON.stringify(stats);
  if (value.length < 24000) cache.put(key, value, 4);
  return { ...base, ...stats };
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
