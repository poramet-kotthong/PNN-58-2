function normId(v) {
  const digits = String(v == null ? '' : v).replace(/[-\s]/g, '');
  require_(/^\d{10}$/.test(digits), 'VALIDATION', 'รหัสนักศึกษาต้องมี 10 หลัก');
  return digits.slice(0, 9) + '-' + digits.slice(9);
}
function matchingId(v) {
  try {
    return normId(v);
  } catch (e) {
    return '';
  }
}
function eventPhase(e, clock = new Date()) {
  if (!e || e.archived === 'true') return 'NO_EVENT';
  const t = now('yyyy-MM-dd HH:mm', clock),
    day = e.event_date,
    opening = day + ' ' + e.start_time,
    late = day + ' ' + e.late_time,
    closing = day + ' ' + e.end_time;
  const mode = e.mode || (e.event_status === 'closed' ? 'manual_closed' : 'auto');
  if (mode === 'manual_closed') return 'CLOSED';
  if (mode === 'manual_open' && t.slice(0,10) === day && t < closing) return t >= late ? 'LATE' : 'OPEN';
  if (t < opening) return 'WAITING';
  if (t >= closing) return 'CLOSED';
  return t >= late ? 'LATE' : 'OPEN';
}
const isOpen = (s) => s === 'OPEN' || s === 'LATE';
function getEvent(id) {
  const e = rows('Events').find((x) => x.event_id === id);
  require_(e, 'NOT_FOUND', 'ไม่พบกิจกรรม');
  return e;
}
function activeEvent() {
  const id = settings().active_event_id;
  return rows('Events').find((e) => e.event_id === id && e.archived !== 'true') || null;
}
function groups(e) {
  return String(e.eligible_departments || '')
    .split('|')
    .filter(Boolean);
}
function eligibility(e) {
  const g = new Set(groups(e)), ids = new Set(String(e.eligible_students || '').split('|').filter(Boolean));
  return s=>s.status==='active' && ((!ids.size&&!g.size)||g.has(s.department)||ids.has(matchingId(s.student_id)));
}
function eligible(s,e) { return eligibility(e)(s); }
function snapshotEvent(e, source = 'live', studentRows, attendanceRows) {
  if (e.snapshot_at) return;
  const students = studentRows || rows('Students'),
    att = attendanceRows || rows('Attendance'),
    existing = rows('EventMembers').filter((m) => m.event_id === e.event_id),
    seen = new Set(existing.map((m) => matchingId(m.student_id))),
    tracked = new Set(att.filter((a) => a.event_id === e.event_id).map((a) => matchingId(a.student_id)));
  const qualifies = eligibility(e);
  const wanted = students.filter((s) => qualifies(s) || tracked.has(matchingId(s.student_id)));
  const date = now(),
    payload = [];
  wanted.forEach((s) => {
    const id = matchingId(s.student_id);
    if (id && !seen.has(id)) {
      seen.add(id);
      payload.push({
        event_id: e.event_id,
        student_id: id,
        full_name: s.full_name,
        nickname: s.nickname,
        year: s.year,
        faculty: s.faculty,
        department: s.department,
        snapshot_at: date,
      });
    }
  });
  tracked.forEach((id) => {
    if (id && !seen.has(id)) {
      seen.add(id);
      payload.push({ event_id: e.event_id, student_id: id, full_name: '', snapshot_at: date });
    }
  });
  appendMany('EventMembers', payload);
  patch('Events', e, { snapshot_at: date, snapshot_source: source });
}
function eventPublic(e) {
  if (!e) return null;
  return {
    event_id: e.event_id,
    event_name: e.event_name,
    event_date: e.event_date,
    start_time: e.start_time,
    late_time: e.late_time,
    end_time: e.end_time,
    description: e.description,
    poster: e.poster,
    mode: e.mode,
    requiresPin: !!e.pin_hash && settings().pin_enabled === 'true',
    state:
      e?.archived === 'true' ||
      (e && e.event_id === settings().active_event_id && settings().checkin_enabled !== 'true')
        ? 'CLOSED'
        : eventPhase(e),
  };
}
function currentAnnouncements() {
  const t = now('yyyy-MM-dd HH:mm');
  return rows('Announcements')
    .filter((a) => a.status === 'active' && (!a.start_at || a.start_at <= t) && (!a.end_at || a.end_at > t))
    .map(plain);
}
const DISPLAY_DEPS = ['Settings','Events','Attendance','EventMembers','Students','Departments'];
function getActiveEvent(d,c) {
  if(c) rate('public-state:'+c.ip,240,60);
  // Presentation only: do not write a snapshot on page-open or trust this cache when checking in.
  const key = cacheKey('bootstrap',[...DISPLAY_DEPS,'Announcements'],String(Math.floor(Date.now()/60000)));
  const payload = cached(key,CACHE_TTL,()=>{
    const e = activeEvent(), s=settings();
    return {event:eventPublic(e),state:s.checkin_enabled==='true'?eventPhase(e):'CLOSED',
      settings:readPublicSettings(),summary:s.public_list==='off'?null:displayPayload().summary,
      announcements:currentAnnouncements()};
  });
  const revision = digest(JSON.stringify(payload));
  return d.revision===revision ? {notModified:true,revision,serverTime:Date.now()} :
    {...payload,revision,serverTime:Date.now()};
}
function requireOpen(id) {
  require_(settings().checkin_enabled === 'true', 'CLOSED', 'ระบบพักรับเช็กชื่อ');
  const e = activeEvent();
  require_(e && e.event_id === id, 'EVENT_CHANGED', 'กิจกรรมเปลี่ยนแล้ว กรุณาตรวจสอบใหม่');
  require_(isOpen(eventPhase(e)), 'CLOSED', 'กิจกรรมไม่ได้เปิดให้เช็กชื่อ');
  return e;
}
function studentForEvent(e, id) {
  require_(e.snapshot_at, 'REVERIFY', 'กรุณาให้ผู้ดูแลเปิดกิจกรรมก่อน');
  const m = rows('EventMembers').find((s) => s.event_id === e.event_id && matchingId(s.student_id) === id);
  const s = rows('Students').find((x) => matchingId(x.student_id) === id && x.status === 'active');
  require_(m && s, 'NOT_ELIGIBLE', 'ไม่พบสมาชิกที่มีสิทธิ์เข้าร่วมกิจกรรม');
  return m;
}
function eventFingerprint(e) {
  return digest(
    JSON.stringify([
      e.event_id,
      e.event_name,
      e.event_date,
      e.start_time,
      e.late_time,
      e.end_time,
      e.mode,
      e.pin_hash,
      e.description,
      e.eligible_departments,
      e.eligible_students,
    ]),
  );
}
function ticket(e, id) {
  const exp = Date.now() + 180000;
  const body = eventFingerprint(e) + '|' + id + '|' + exp;
  return exp + '.' + sign(body);
}
function verifyTicket(e, id, t) {
  const parts = String(t || '').split('.');
  return (
    parts.length === 2 &&
    Number(parts[0]) > Date.now() &&
    Number(parts[0]) < Date.now() + 180001 &&
    equal(parts[1], sign(eventFingerprint(e) + '|' + id + '|' + parts[0]))
  );
}
function getStudentById(d,c) {
  rate('student:'+c.ip,300,60);
  const id=normId(d.studentId);
  rate('student-id:'+id,12,60);
  let e=requireOpen(d.eventId);
  if(!e.snapshot_at) e=withLock(()=>{
    const latest=requireOpen(d.eventId);
    if(!latest.snapshot_at) snapshotEvent(latest);
    return getEvent(d.eventId);
  });
  const m=studentForEvent(e,id);
  return {student_id:id,full_name:initials(m.full_name),event:eventPublic(e),ticket:ticket(e,id)};
}
function saveAttendance(d, c) {
  rate('attendance:' + c.ip, 300, 60);
  const id = normId(d.studentId),
    e = requireOpen(d.eventId);
  require_(verifyTicket(e, id, d.ticket), 'REVERIFY', 'กรุณาตรวจสอบข้อมูลนักศึกษาใหม่');
  const m = studentForEvent(e, id);
  if (e.pin_hash && settings().pin_enabled === 'true') {
    rate('pin:' + c.ip + ':' + id, 6, 600);
    require_(
      equal(e.pin_hash, sign('pin|' + e.event_id + '|' + String(d.pin || ''))),
      'PIN',
      'PIN กิจกรรมไม่ถูกต้อง',
    );
  }
  const old = rows('Attendance').find((a) => a.event_id === e.event_id && matchingId(a.student_id) === id);
  if (old && !['มา', 'มาสาย', 'ยังไม่เช็กชื่อ', 'ยังไม่เช็คชื่อ'].includes(old.status))
    fail('RECORDED', 'มีสถานะแล้ว กรุณาติดต่อฝ่ายทะเบียน');
  if (old && old.status !== 'ยังไม่เช็กชื่อ' && old.status !== 'ยังไม่เช็คชื่อ')
    return receipt(e, m, old, true);
  const clock = new Date();
  const phase = eventPhase(e, clock);
  require_(isOpen(phase), 'CLOSED', 'ระบบปิดรับเช็กชื่อแล้ว');
  const a = {
    attendance_id: uid(),
    event_id: e.event_id,
    student_id: id,
    date: now('yyyy-MM-dd', clock),
    check_in_time: now('HH:mm:ss', clock),
    status: phase === 'LATE' ? 'มาสาย' : 'มา',
    created_at: now(null, clock),
    updated_at: now(null, clock),
    updated_by: 'SELF',
    reason: '',
  };
  if (old) {
    a.attendance_id = old.attendance_id;
    a.created_at = old.created_at;
    patch('Attendance', old, a);
    audit(null, 'selfCheckAfterPending', e.event_id + '/' + id, old, a);
  } else {
    add('Attendance', a);
    audit(null, 'checkIn', e.event_id + '/' + id, null, { reference: a.attendance_id, status: a.status });
  }
  return receipt(e, m, a, false);
}
function receipt(e, m, a, duplicate) {
  return {
    duplicate,
    name: initials(m.full_name),
    event: e.event_name,
    eventId: e.event_id,
    date: a.date,
    time: a.check_in_time,
    status: a.status,
    reference: a.attendance_id,
  };
}
function reportRows(e, allAttendance, allMembers, allStudents) {
  const aa = (allAttendance || rows('Attendance')).filter((a) => a.event_id === e.event_id);
  const map = new Map();
  aa.forEach((a) => {
    const id = matchingId(a.student_id);
    if (id && !map.has(id)) map.set(id, a);
  });
  const qualifies = eligibility(e);
  const roster =
    e.snapshot_at || eventPhase(e) === 'CLOSED' || e.archived === 'true'
      ? (allMembers || rows('EventMembers')).filter((m) => m.event_id === e.event_id)
      : (allStudents || rows('Students')).filter((s) => qualifies(s) || map.has(matchingId(s.student_id)));
  const ended = eventPhase(e) === 'CLOSED' || e.archived === 'true';
  const seen = new Set(),
    out = [];
  roster.forEach((m) => {
    const id = matchingId(m.student_id);
    if (!id || seen.has(id)) return;
    seen.add(id);
    const a = map.get(id) || {};
    out.push({
      event_id: e.event_id,
      event_name: e.event_name,
      event_date: e.event_date,
      student_id: id,
      full_name: m.full_name,
      nickname: m.nickname,
      department: m.department,
      faculty: m.faculty,
      year: m.year,
      time: ['มา', 'มาสาย'].includes(a.status) ? a.check_in_time || '' : '',
      date: a.date || '',
      state: finalState(a.status, ended),
      reference: a.attendance_id || '',
      updated_at: a.updated_at || '',
      reason: a.reason || '',
      snapshot_source: e.snapshot_source || 'current-preview',
    });
  });
  map.forEach((a, id) => {
    if (!seen.has(id))
      out.push({
        event_id: e.event_id,
        event_name: e.event_name,
        event_date: e.event_date,
        student_id: id,
        full_name: '',
        department: '',
        faculty: '',
        year: '',
        time: a.check_in_time,
        date: a.date,
        state: finalState(a.status, ended),
        reference: a.attendance_id,
        updated_at: a.updated_at,
        reason: a.reason,
        snapshot_source: e.snapshot_source || 'current-preview',
      });
  });
  return out;
}
function summarize(arr) {
  const counts = Object.fromEntries(STATUS.map((k) => [k, 0]));
  arr.forEach((r) => {
    if (Object.prototype.hasOwnProperty.call(counts, r.state)) counts[r.state]++;
  });
  const attended = counts['มา'] + counts['มาสาย'];
  return {
    total: arr.length,
    attended,
    remaining: Math.max(0, arr.length - attended),
    unknown: Math.max(0, arr.length - Object.values(counts).reduce((a, b) => a + b, 0)),
    counts,
    rate: arr.length ? Math.round((attended * 1000) / arr.length) / 10 : 0,
  };
}
function getAttendees(d,c) {
  if(c) rate('public-list:'+c.ip,240,60);
  const query={page:Math.max(1,Math.floor(Number(d.page)||1)),limit:Math.min(200,Math.max(1,Number(d.limit)||25)),
    q:clean(d.q,150),department:clean(d.department,150),status:clean(d.status,30)};
  const payload=cached(cacheKey('public-list',DISPLAY_DEPS,JSON.stringify(query)+'|'+Math.floor(Date.now()/60000)),
    CACHE_TTL,()=>attendeePayload(query));
  const revision=digest(JSON.stringify(payload));
  return d.revision===revision?{notModified:true,revision}:{...payload,revision};
}
function attendeePayload(d) {
  const e = activeEvent(),
    mode = settings().public_list;
  if (!e || mode === 'off')
    return {
      event: e ? e.event_name : '',
      eventId: e?.event_id || '',
      state:
        e?.archived === 'true' ||
        (e && e.event_id === settings().active_event_id && settings().checkin_enabled !== 'true')
          ? 'CLOSED'
          : eventPhase(e),
      mode,
      total: 0,
      late: 0,
      items: [],
      filteredTotal: 0,
      page: 1,
    };
  const all = reportRows(e).filter((r) => ['มา', 'มาสาย'].includes(r.state)),
    total = all.length,
    late = all.filter((r) => r.state === 'มาสาย').length;
  // Never publish IDs, nicknames, photographs, attendance times or faculty.
  const mask = initials;
  const items =
    mode === 'names'
      ? all
          .map((r) => ({ name: mask(r.full_name), department: r.department, status: r.state }))
          .filter(
            (r) =>
              contains_(r, d.q) &&
              (!d.department || r.department === d.department) &&
              (!d.status || r.status === d.status),
          )
      : [];
  const p = boundedPage(items, d);
  return {
    event: e.event_name,
    eventId: e.event_id,
    state:
      e?.archived === 'true' ||
      (e && e.event_id === settings().active_event_id && settings().checkin_enabled !== 'true')
        ? 'CLOSED'
        : eventPhase(e),
    mode,
    total,
    late,
    items: p.items,
    filteredTotal: p.total,
    page: p.page,
    limit: p.limit,
    departments: mode === 'names' ? [...new Set(all.map((r) => r.department).filter(Boolean))] : [],
  };
}
