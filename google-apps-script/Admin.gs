function recordStatus(s) {
  require_(!s || ['active', 'inactive'].includes(s), 'VALIDATION', 'สถานะบัญชีหรือรายการไม่ถูกต้อง');
  return s || 'active';
}
const editor = (c) => c.admin;
function getEvents(d) {
  const items = rows('Events')
    .filter(
      (e) =>
        (d.archived === 'all' || e.archived !== 'true') &&
        contains_([e.event_name, e.event_date, e.event_id], d.q),
    )
    .sort((a, b) => b.event_date.localeCompare(a.event_date) || b.created_at.localeCompare(a.created_at))
    .map((e) => {
      const a = plain(e);
      a.has_pin = !!a.pin_hash;
      delete a.pin_hash;
      a.state = e.archived === 'true' ? 'CLOSED' : eventPhase(e);
      return a;
    });
  return { ...boundedPage(items, d), active: settings().active_event_id };
}
function eventFields(d, old) {
  const name = clean(d.event_name, 200),
    date = clean(d.event_date, 10),
    start = clean(d.start_time, 5),
    late = clean(d.late_time, 5),
    end = clean(d.end_time, 5);
  require_(
    name &&
      dateValid(date) &&
      [start, late, end].every(timeValid) &&
      start <= late &&
      late <= end &&
      start < end,
    'VALIDATION',
    'ตรวจสอบชื่อ วันที่ และลำดับเวลาเปิด–สาย–ปิด',
  );
  const group = Array.isArray(d.eligible_departments)
    ? d.eligible_departments.map((s) => clean(s, 150))
    : String(d.eligible_departments || '')
        .split('|')
        .filter(Boolean);
  const allowed = rows('Departments')
    .filter((x) => old?.snapshot_at || x.status === 'active')
    .map((x) => x.department_name);
  require_(
    group.every((x) => (old?.snapshot_at || allowed.includes(x)) && !x.includes('|')),
    'VALIDATION',
    'ไม่พบฝ่ายที่เลือก',
  );
  const rawIds = Array.isArray(d.eligible_students) ? d.eligible_students :
    String(d.eligible_students ?? old?.eligible_students ?? '').split(/[|,\s]+/).filter(Boolean);
  require_(rawIds.length<=500,'VALIDATION','เลือกสมาชิกโดยตรงได้ไม่เกิน 500 คน');
  const selectedIds = [...new Set(rawIds.map(normId))].sort();
  if (!old?.snapshot_at && selectedIds.length) {
    const activeIds=new Set(rows('Students').filter(x=>x.status==='active').map(x=>matchingId(x.student_id)));
    require_(selectedIds.every(id=>activeIds.has(id)),'NOT_ELIGIBLE','รหัสสมาชิกที่เลือกไม่ถูกต้องหรือไม่ได้เปิดใช้งาน');
  }
  if (old?.snapshot_at) {
    require_(selectedIds.join('|') === String(old.eligible_students||''),'SNAPSHOT_LOCKED','เปลี่ยนรายชื่อผู้มีสิทธิ์ย้อนหลังไม่ได้');
  }
  if (old?.snapshot_at)
    require_(
      group.join('|') === (old.eligible_departments || ''),
      'SNAPSHOT_LOCKED',
      'รายชื่อสิทธิ์ถูกบันทึกแล้ว ไม่สามารถเปลี่ยนกลุ่มย้อนหลัง',
    );
  return {
    event_name: name,
    event_date: date,
    start_time: start,
    late_time: late,
    end_time: end,
    description: clean(d.description, 3000),
    eligible_departments: group.join('|'),
    eligible_students: selectedIds.join('|'),
    poster: imageRef(d.poster),
    updated_at: now(),
  };
}
function saveEvent(d, c) {
  const old = d.event_id ? getEvent(d.event_id) : null;
  if(old && d.expected_updated_at!==undefined) require_(d.expected_updated_at===old.updated_at,'CONFLICT','กิจกรรมถูกแก้ไขแล้ว');
  require_(!old || old.archived !== 'true', 'VALIDATION', 'กิจกรรมอยู่ในคลัง');
  const id = old ? old.event_id : uid(),
    fields = eventFields(d, old);
  if (d.pinAction === 'remove') fields.pin_hash = '';
  if (d.pinAction === 'set') {
    require_(/^\d{4,10}$/.test(String(d.pin || '')), 'VALIDATION', 'PIN ต้องมี 4–10 หลัก');
    fields.pin_hash = sign('pin|' + id + '|' + d.pin);
  }
  if (!old) {
    Object.assign(fields, {
      event_id: id,
      event_status: 'open',
      mode: 'auto',
      archived: 'false',
      created_at: now(),
    });
    add('Events', fields);
  } else patch('Events', old, fields);
  audit(editor(c), old ? 'updateEvent' : 'createEvent', id, old, fields);
  return { id };
}
function copyEvent(d, c) {
  const e = getEvent(d.eventId),
    id = uid();
  const v = Object.assign({}, plain(e), {
    event_id: id,
    event_name: clean(e.event_name + ' (สำเนา)', 200),
    mode: 'auto',
    event_status: 'open',
    archived: 'false',
    snapshot_at: '',
    snapshot_source: '',
    created_at: now(),
    updated_at: now(),
    pin_hash: '',
  });
  add('Events', v);
  audit(editor(c), 'copyEvent', id, null, { source: e.event_id });
  return { id };
}
function chooseEvent(e, c, mode) {
  require_(e.archived !== 'true', 'VALIDATION', 'กิจกรรมอยู่ในคลัง');
  if (mode === 'manual_open')
    require_(
      now('yyyy-MM-dd') === e.event_date && now('yyyy-MM-dd HH:mm') < e.event_date + ' ' + e.end_time,
      'CLOSED',
      'แก้เวลาปิดก่อนเปิดอีกครั้ง',
    );
  const previous = activeEvent();
  if (previous && previous.event_id !== e.event_id) {
    snapshotEvent(previous);
    patch('Events', previous, { mode: 'manual_closed', event_status: 'closed', updated_at: now() });
    audit(
      editor(c),
      'closePreviousEvent',
      previous.event_id,
      { mode: previous.mode },
      { mode: 'manual_closed' },
      'เลือกกิจกรรมหลักใหม่',
    );
  }
  snapshotEvent(e);
  patch('Events', e, { mode, event_status: mode === 'manual_closed' ? 'closed' : 'open', updated_at: now() });
  setSetting('active_event_id', e.event_id);
  audit(editor(c), 'setActiveEvent', e.event_id, { mode: e.mode }, { mode });
  return { id: e.event_id, state: eventPhase({ ...e, mode }) };
}
function selectEvent(d, c) {
  return chooseEvent(getEvent(d.eventId), c, 'auto');
}
function openEvent(d, c) {
  return chooseEvent(getEvent(d.eventId), c, 'manual_open');
}
function closeEvent(d, c) {
  const e = getEvent(d.eventId);
  snapshotEvent(e);
  patch('Events', e, { mode: 'manual_closed', event_status: 'closed', updated_at: now() });
  audit(editor(c), 'closeEvent', e.event_id, { mode: e.mode }, { mode: 'manual_closed' });
  return { id: e.event_id };
}
function archiveEvent(d, c) {
  const e = getEvent(d.eventId);
  snapshotEvent(e);
  patch('Events', e, { mode: 'manual_closed', event_status: 'closed', archived: 'true', updated_at: now() });
  if (settings().active_event_id === e.event_id) setSetting('active_event_id', '');
  audit(editor(c), 'archiveEvent', e.event_id, null, { archived: true });
  return { id: e.event_id };
}
function getStudents(d) {
  const items = rows('Students')
    .map(plain)
    .filter(
      (s) =>
        (contains_(s, d.q) || s.student_id.replace(/-/g, '').includes(clean(d.q))) &&
        (!d.department || d.department === s.department) &&
        (!d.faculty || d.faculty === s.faculty) &&
        (!d.year || d.year === s.year) &&
        (!d.status || d.status === s.status),
    );
  if(d.export===true) return exportItems(items.map(x=>Object.fromEntries(['student_id','full_name','nickname','year','faculty','department','status'].map(k=>[k,x[k]]))));
  return {
    ...boundedPage(items, d),
    departments: [
      ...new Set(
        rows('Departments')
          .filter((x) => x.status === 'active')
          .map((x) => x.department_name),
      ),
    ],
    filterDepartments: [
      ...new Set(
        [
          ...rows('Departments').map((x) => x.department_name),
          ...rows('Students').map((x) => x.department),
        ].filter(Boolean),
      ),
    ],
    faculties: [
      ...new Set(
        rows('Students')
          .map((x) => x.faculty)
          .filter(Boolean),
      ),
    ],
    years: [
      ...new Set(
        rows('Students')
          .map((x) => x.year)
          .filter(Boolean),
      ),
    ],
  };
}
function studentFields(d, departmentNames) {
  const id = normId(d.student_id),
    name = clean(d.full_name, 150),
    department = clean(d.department, 150);
  require_(name, 'VALIDATION', 'กรุณากรอกชื่อ–นามสกุล');
  require_(
    !department ||
      (
        departmentNames ||
        new Set(
          rows('Departments')
            .filter((x) => x.status === 'active')
            .map((x) => x.department_name),
        )
      ).has(department),
    'VALIDATION',
    'ไม่พบฝ่าย ' + department,
  );
  return {
    student_id: id,
    full_name: name,
    nickname: clean(d.nickname, 80),
    year: clean(d.year, 30),
    faculty: clean(d.faculty, 150),
    department,
    status: recordStatus(d.status),
    profile_image: imageRef(d.profile_image),
    updated_at: now(),
  };
}
function saveStudent(d, c) {
  const id = normId(d.student_id),
    old = rows('Students').find((s) => matchingId(s.student_id) === id),
    f = studentFields(
      d,
      new Set(
        rows('Departments')
          .filter((x) => x.status === 'active' || x.department_name === old?.department)
          .map((x) => x.department_name),
      ),
    );
  if (!old) require_(!d.overwrite, 'CONFLICT', 'ไม่พบรหัสเดิม');
  if (old)
    require_(
      d.overwrite === true && d.expected_updated_at === old.updated_at,
      'CONFLICT',
      'รหัสซ้ำหรือข้อมูลเปลี่ยนแล้ว กรุณาเปิดข้อมูลล่าสุดเพื่อแก้ไข',
    );
  if (old) {
    if (!Object.prototype.hasOwnProperty.call(d, 'profile_image')) f.profile_image = old.profile_image;
    patch('Students', old, f);
  } else add('Students', f);
  audit(editor(c), 'saveStudent', f.student_id, old, f);
  return { student_id: f.student_id };
}
function importStudents(d, c) {
  require_(
    Array.isArray(d.rows) && d.rows.length <= 100 && d.rows.length > 0,
    'VALIDATION',
    'นำเข้าครั้งละ 1–100 รายการ',
  );
  const existing = new Set(rows('Students').map((s) => matchingId(s.student_id))),
    departmentNames = new Set(
      rows('Departments')
        .filter((x) => x.status === 'active')
        .map((x) => x.department_name),
    ),
    seen = new Set(),
    result = [],
    valid = [];
  d.rows.forEach((v, i) => {
    try {
      const p = studentFields(v, departmentNames);
      require_(!seen.has(p.student_id), 'DUPLICATE', 'รหัสซ้ำภายในชุด');
      seen.add(p.student_id);
      require_(!existing.has(p.student_id), 'DUPLICATE', 'มีรหัสอยู่ในระบบแล้ว (จะไม่เขียนทับ)');
      valid.push(p);
      result.push({
        row: i + 1,
        student_id: p.student_id,
        success: true,
        message: d.preview ? 'พร้อมนำเข้า' : 'นำเข้าแล้ว',
      });
    } catch (e) {
      result.push({
        row: i + 1,
        student_id: clean(v.student_id),
        success: false,
        message: e.code ? e.message : 'ข้อมูลไม่ถูกต้อง',
      });
    }
  });
  if (!d.preview) {
    appendMany('Students', valid);
    audit(editor(c), 'importStudents', 'Students', null, {
      inserted: valid.map((x) => x.student_id),
      failed: result.length - valid.length,
    });
  }
  return { result, successCount: valid.length, failed: result.length - valid.length, preview: !!d.preview };
}
function bulkStudents(d, c) {
  require_(
    Array.isArray(d.ids) && d.ids.length <= 100 && ['active', 'inactive'].includes(d.status),
    'VALIDATION',
    'เลือกสมาชิกไม่เกิน 100 คน',
  );
  const ids = new Set(d.ids.map(normId)),
    students = rows('Students').filter((s) => ids.has(matchingId(s.student_id)));
  const changes=students.filter(s=>s.status!==d.status);
  patchMany('Students',changes.map(old=>({old,values:{status:d.status,updated_at:now()}})));
  if(changes.length) audit(editor(c),'bulkStudentStatus','Students',changes.map(s=>({student_id:s.student_id,status:s.status})),{status:d.status});
  return { count: students.length };
}
function getDepartments(d) {
  const query={q:clean(d.q,150),eventId:clean(d.eventId,100),page:Number(d.page)||1,limit:Number(d.limit)||25};
  return cached(cacheKey('departments',query.eventId?DISPLAY_DEPS:['Departments','Students'],
    JSON.stringify(query)+'|'+Math.floor(Date.now()/60000)),CACHE_TTL,()=>departmentPayload(query));
}
function departmentPayload(d) {
  const s = rows('Students'),counts=new Map();
  for(const x of s) if(x.status==='active') counts.set(x.department,(counts.get(x.department)||0)+1);
  let report = [];
  if (d.eventId) report = reportRows(getEvent(d.eventId));
  const items = rows('Departments')
    .filter((x) => contains_(x, d.q))
    .map((x) => ({
      ...plain(x),
      members: counts.get(x.department_name)||0,
      summary: summarize(report.filter((r) => r.department === x.department_name)),
    }));
  return { ...boundedPage(items, d), legacy: d.eventId ? incomplete(getEvent(d.eventId)) : false };
}
function saveDepartment(d, c) {
  const name = clean(d.department_name, 150);
  require_(name && !name.includes('|'), 'VALIDATION', 'ชื่อฝ่ายไม่ถูกต้อง');
  const all = rows('Departments'),
    old = d.department_id ? all.find((x) => x.department_id === d.department_id) : null;
  require_(!d.department_id || old, 'NOT_FOUND', 'ไม่พบฝ่าย');
  if(old&&d.expected_updated_at!==undefined) require_(d.expected_updated_at===old.updated_at,'CONFLICT','ฝ่ายถูกแก้ไขแล้ว');
  require_(
    !all.some((x) => deptKey(x.department_name) === deptKey(name) && x.department_id !== d.department_id),
    'DUPLICATE',
    'มีฝ่ายชื่อนี้อยู่แล้ว',
  );
  const similar = all.find(
    (x) => x.department_id !== d.department_id && nearName(deptKey(x.department_name), deptKey(name)),
  );
  require_(
    !similar || d.confirmSimilar === true,
    'SIMILAR',
    'ชื่อใกล้กับ ' + (similar?.department_name || '') + ' ต้องการใช้ชื่อใหม่นี้จริงหรือไม่',
  );
  const data = {
    department_id: old ? old.department_id : uid(),
    department_name: name,
    status: recordStatus(d.status),
    updated_at: now(),
  };
  if (old) {
    patch('Departments', old, data);
    if (old.department_name !== name) {
      patchMany('Students',rows('Students').filter(s=>s.department===old.department_name)
        .map(old=>({old,values:{department:name,updated_at:now()}})));
      const previous=old.department_name;
      patchMany('Events',rows('Events').filter(e=>!e.snapshot_at&&groups(e).includes(previous))
        .map(old=>({old,values:{eligible_departments:groups(old).map(v=>v===previous?name:v).join('|'),updated_at:now()}})));
    }
  } else add('Departments', data);
  audit(editor(c), 'saveDepartment', data.department_id, old, data);
  return { id: data.department_id };
}
function updateAttendanceStatus(d, c) {
  const e = getEvent(d.eventId),
    id = normId(d.studentId),
    state = clean(d.status, 30),
    reason = clean(d.reason, 500);
  require_([...STATUS, ...extras()].includes(state) && reason, 'VALIDATION', 'กรุณาระบุสถานะและเหตุผล');
  snapshotEvent(e);
  require_(
    rows('EventMembers').some((s) => s.event_id === e.event_id && matchingId(s.student_id) === id),
    'NOT_ELIGIBLE',
    'ไม่อยู่ในรายชื่อสิทธิ์ของกิจกรรม',
  );
  const old = rows('Attendance').find((a) => a.event_id === e.event_id && matchingId(a.student_id) === id);
  if(d.expected_updated_at!==undefined) require_(d.expected_updated_at===(old?.updated_at||''),'CONFLICT','สถานะเปลี่ยนแล้ว โปรดโหลดข้อมูลล่าสุด');
  const fields = { status: state, updated_at: now(), updated_by: c.admin.admin_id, reason };
  if (['มา', 'มาสาย'].includes(state) && (!old?.check_in_time || !['มา', 'มาสาย'].includes(old.status)))
    Object.assign(fields, { date: now('yyyy-MM-dd'), check_in_time: now('HH:mm:ss') });
  if (old) patch('Attendance', old, fields);
  else
    add('Attendance', {
      attendance_id: uid(),
      event_id: e.event_id,
      student_id: id,
      date: e.event_date,
      check_in_time: '',
      created_at: now(),
      ...fields,
    });
  audit(editor(c), 'updateAttendance', e.event_id + '/' + id, old, fields, reason);
  return { student_id: id };
}
/** Group event roster by the original snapshot department; preserve unassigned records. */
function departmentGroups(items) {
  const grouped = new Map();
  items.forEach((r) => {
    const key = String(r.department || '').trim();
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(r);
  });
  return [...grouped.entries()]
    .sort((a, b) => (a[0] ? (b[0] ? a[0].localeCompare(b[0], 'th') : -1) : 1))
    .map(([key, members]) => ({ key, name: key || 'ไม่ระบุฝ่าย', members }));
}
function getLiveRoster(d,c) {
  const eventId=clean(d.eventId,100);
  const data=cached(cacheKey('roster',DISPLAY_DEPS,c.admin.role+'|'+eventId+'|'+Math.floor(Date.now()/60000)),
    20,()=>rosterPayload({eventId},c));
  const revision=digest(JSON.stringify({...data,asOf:null}));
  const viewer=adminPublic(c.admin);
  return d.revision===revision?{notModified:true,revision,viewer,asOf:now()}:
    {...data,revision,viewer};
}
function rosterPayload(d,c) {
  const e = d.eventId ? getEvent(d.eventId) : activeEvent(),
    roster = e ? reportRows(e) : [];
  const editor = ['SUPER_ADMIN', 'ADMIN'].includes(c.admin.role);
  return {
    event: eventPublic(e),
    state: e && e.archived === 'true' ? 'CLOSED' : eventPhase(e),
    summary: summarize(roster),
    groups: departmentGroups(roster).map((g) => ({
      key: g.key,
      name: g.name,
      summary: summarize(g.members),
      members: g.members.map((r) => ({
        student_id: r.student_id,
        full_name: r.full_name,
        nickname: r.nickname,
        faculty: r.faculty,
        year: r.year,
        department: r.department,
        time: r.time,
        state: r.state,
        updated_at:r.updated_at, ...(editor ? { reason: r.reason } : {}),
      })),
    })),
    asOf: now(),
    legacy: e && incomplete(e),
    extra: extras(),
  };
}
function getReport(d, c) {
  let ev = rows('Events');
  require_(!d.from || !d.to || d.from <= d.to, 'VALIDATION', 'วันที่เริ่มต้นต้องไม่เกินวันสุดท้าย');
  if (d.eventId) ev = ev.filter((e) => e.event_id === d.eventId);
  if (d.from) {
    require_(dateValid(d.from), 'VALIDATION', 'วันที่ไม่ถูกต้อง');
    ev = ev.filter((e) => e.event_date >= d.from);
  }
  if (d.to) {
    require_(dateValid(d.to), 'VALIDATION', 'วันที่ไม่ถูกต้อง');
    ev = ev.filter((e) => e.event_date <= d.to);
  }
  const index = (items) => {
    const by = new Map();
    for (const x of items) {
      if (!by.has(x.event_id)) by.set(x.event_id, []);
      by.get(x.event_id).push(x);
    }
    return by;
  };
  const aa = index(rows('Attendance')),
    mm = index(rows('EventMembers')),
    ss = rows('Students');
  let all = [];
  const id = d.studentId ? normId(d.studentId) : '';
  ev.forEach((e) => {
    all.push(...reportRows(e, aa.get(e.event_id) || [], mm.get(e.event_id) || [], ss));
  });
  // Progress denominator follows event/date/department scope, never the status or text filter.
  if (c.admin.role === 'VIEWER') all.forEach((x) => delete x.reason);
  const progressScope = all.filter((r) => !d.department || r.department === d.department);
  const progressByDepartment = departmentGroups(progressScope).map((g) => ({
    name: g.name,
    ...summarize(g.members),
  }));
  const progressByEvent = ev
    .slice()
    .sort((a, b) => a.event_date.localeCompare(b.event_date))
    .map((e) => ({
      id: e.event_id,
      name: e.event_name,
      date: e.event_date,
      ...summarize(progressScope.filter((r) => r.event_id === e.event_id)),
    }));
  all = all.filter(
    (r) =>
      (!id || r.student_id === id) &&
      (!d.department || r.department === d.department) &&
      (!d.status || r.state === d.status) &&
      contains_(r, d.q),
  );
  all.sort(
    (a, b) => b.event_date.localeCompare(a.event_date) || a.full_name.localeCompare(b.full_name, 'th'),
  );
  if(d.export===true) return exportItems(all);
  const byDepartment = [...new Set(all.map((x) => x.department))].map((name) => ({
    key: name || '',
    name: name || 'ไม่ระบุฝ่าย',
    ...summarize(all.filter((r) => r.department === name)),
  }));
  const trend = ev
    .sort((a, b) => a.event_date.localeCompare(b.event_date))
    .map((e) => ({
      id: e.event_id,
      name: e.event_name,
      date: e.event_date,
      ...summarize(all.filter((r) => r.event_id === e.event_id)),
    }));
  return {
    ...boundedPage(all, d),
    summary: summarize(all),
    byDepartment,
    trend,
    progressByDepartment,
    progressByEvent,
    progressSummary: summarize(progressScope),
    legacy: ev.some(incomplete),
    asOf: now(),
    departments: [
      ...new Set(
        [...mm.values()]
          .flat()
          .map((r) => r.department)
          .filter(Boolean),
      ),
    ],
  };
}
function getDashboard(d,c) {
  const eventId=clean(d.eventId,100);
  const data=cached(cacheKey('dash',DISPLAY_DEPS,c.admin.role+'|'+eventId+'|'+Math.floor(Date.now()/60000)),
    20,()=>dashboardPayload({eventId},c));
  const revision=digest(JSON.stringify({...data,asOf:null}));
  if(d.revision===revision) return {notModified:true,revision,asOf:now()};
  if(d.includeOptions===false) {const {eventOptions,...rest}=data;return {...rest,revision};}
  return {...data,revision};
}
function dashboardPayload(d,c) {
  const event = d.eventId ? getEvent(d.eventId) : activeEvent(),
    students = rows('Students'),
    aa = rows('Attendance'),
    mm = rows('EventMembers'),
    events = rows('Events');
  const items = event ? reportRows(event, aa, mm, students) : [];
  const department = [...new Set(items.map((r) => r.department))].map((name) => ({
    key: name || '',
    name: name || 'ไม่ระบุฝ่าย',
    ...summarize(items.filter((r) => r.department === name)),
  }));

  if (c.admin.role === 'VIEWER') items.forEach((x) => delete x.reason);
  return {
    departmentCount: rows('Departments').length,
    eventCount: events.length,
    ongoing: settings().checkin_enabled === 'true' && isOpen(eventPhase(activeEvent())) ? 1 : 0,
    members: students.length,
    activeMembers: students.filter((s) => s.status === 'active').length,
    summary: summarize(items),
    event: eventPublic(event),
    byDepartment: department,
    recent: items
      .filter((r) => r.time)
      .sort((a, b) => (b.date + ' ' + b.time).localeCompare(a.date + ' ' + a.time))
      .slice(0, 10),
    latest: events
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 5)
      .map(eventPublic),
    legacy: event && incomplete(event),
    eventOptions: events.slice().sort((a,b)=>b.event_date.localeCompare(a.event_date)).slice(0,200)
      .map(e=>({event_id:e.event_id,event_name:e.event_name,event_date:e.event_date})),
    trend: events.slice().sort((a,b)=>b.event_date.localeCompare(a.event_date)).slice(0,8).reverse()
      .map(e=>({name:e.event_name,date:e.event_date,...summarize(reportRows(e,aa,mm,students)),legacy:incomplete(e)})),
    asOf: now(),
  };
}
function getSettings() {
  return readPublicSettings();
}
function saveSettings(d, c) {
  const old = readPublicSettings(),
    updated = {};
  PUBLIC_SETTINGS.forEach((k) => {
    if (!Object.prototype.hasOwnProperty.call(d, k)) return;
    let v = clean(d[k], k === 'welcome_text' ? 1000 : 500);
    if (['logo', 'cover', 'background'].includes(k)) v = imageRef(v);
    if (['primary_color', 'secondary_color'].includes(k))
      require_(/^#[0-9a-fA-F]{6}$/.test(v), 'VALIDATION', 'สีไม่ถูกต้อง');
    if (['dark_mode', 'pin_enabled', 'live_groups', 'checkin_enabled'].includes(k))
      require_(['true', 'false'].includes(v), 'VALIDATION', 'ค่าไม่ถูกต้อง');
    if(k==='poll_seconds') require_(/^\d+$/.test(v)&&Number(v)>=15&&Number(v)<=60,'VALIDATION','Polling 15–60 วินาที');
    if (k === 'public_list')
      require_(['off', 'count', 'names'].includes(v), 'VALIDATION', 'รูปแบบรายชื่อไม่ถูกต้อง');
    if (['site_name', 'organization_name'].includes(k)) require_(v, 'VALIDATION', 'กรุณาระบุชื่อ');
    if (k === 'extra_states')
      require_(
        !v || v.split('|').every((x) => x.trim() && x.length <= 30 && !STATUS.includes(x.trim())),
        'VALIDATION',
        'ตรวจสอบสถานะเพิ่มเติม',
      );
    updated[k] = v;
  });
  const existing=new Map(rows('Settings').map(x=>[x.setting_key,x]));
  const changes=[],creates=[];
  Object.keys(updated).forEach(k=>{
    if(existing.has(k)) changes.push({old:existing.get(k),values:{setting_value:updated[k]}});
    else creates.push({setting_key:k,setting_value:updated[k]});
  });
  patchMany('Settings',changes); appendMany('Settings',creates);
  audit(editor(c), 'saveSettings', 'Settings', old, updated);
  return readPublicSettings();
}
function getAnnouncements(d) {
  return boundedPage(
    rows('Announcements')
      .filter((a) => contains_(a, d.q))
      .map(plain)
      .reverse(),
    d,
  );
}
function saveAnnouncement(d, c) {
  const title = clean(d.title, 200),
    body = clean(d.body, 5000),
    start = clean(d.start_at, 16).replace('T', ' '),
    end = clean(d.end_at, 16).replace('T', ' ');
  const valid = (s) => !s || (dateValid(s.slice(0, 10)) && s[10] === ' ' && timeValid(s.slice(11)));
  require_(
    title && body && valid(start) && valid(end) && (!start || !end || start < end),
    'VALIDATION',
    'ข้อมูลประกาศหรือวันเวลาไม่ถูกต้อง',
  );
  const id = d.announcement_id || uid(),
    old = rows('Announcements').find((a) => a.announcement_id === id),
    f = {
      title,
      body,
      start_at: start,
      end_at: end,
      image: imageRef(d.image),
      status: recordStatus(d.status),
      updated_at: now(),
    };
  upsert('Announcements', 'announcement_id', id, f);
  audit(editor(c), 'saveAnnouncement', id, old, f);
  return { id };
}
function getAdmins(d) {
  return boundedPage(
    rows('Admins')
      .filter((a) => contains_(adminPublic(a), d.q))
      .map(adminPublic),
    d,
  );
}
function saveAdmin(d, c) {
  const username = clean(d.username, 50).toLowerCase(),
    display = clean(d.display_name, 100),
    role = d.role,
    status = recordStatus(d.status);
  validateUsername(username);
  require_(display && ROLES.includes(role), 'VALIDATION', 'ระบุชื่อและสิทธิ์');
  const all = rows('Admins'),
    old = d.admin_id ? all.find((a) => a.admin_id === d.admin_id) : null;
  require_(!d.admin_id || old, 'NOT_FOUND', 'ไม่พบบัญชี');
  if(old&&d.expected_updated_at!==undefined) require_(d.expected_updated_at===old.updated_at,'CONFLICT','บัญชีถูกแก้ไขแล้ว');
  require_(
    !all.some((a) => a.username === username && a.admin_id !== d.admin_id),
    'DUPLICATE',
    'ชื่อบัญชีซ้ำ',
  );
  if (
    old &&
    old.role === 'SUPER_ADMIN' &&
    old.status === 'active' &&
    (role !== 'SUPER_ADMIN' || status !== 'active')
  )
    require_(
      all.some((a) => a.admin_id !== old.admin_id && a.role === 'SUPER_ADMIN' && a.status === 'active'),
      'VALIDATION',
      'ต้องมี SUPER_ADMIN ที่ใช้งานได้อย่างน้อยหนึ่งบัญชี',
    );
  const id = old ? old.admin_id : uid(),
    f = {
      username,
      display_name: display,
      role,
      can_correct: String(role === 'REGISTRATION_STAFF' && String(d.can_correct) === 'true'),
      status,
      updated_at: now(),
    };
  if (!old || d.password) {
    validatePassword(d.password);
    f.salt = uid();
    f.password_hash = modernHash(d.proof, f.salt);
    f.failed_attempts='0'; f.locked_until='';
  }
  if (old) {
    patch('Admins', old, f);
    if (d.password || old.can_correct !== f.can_correct || old.role !== role || old.status !== status)
      revokeSessions(id);
  } else add('Admins', { admin_id: id, created_at: now(), ...f });
  audit(editor(c), 'saveAdmin', id, old, f);
  return { id };
}
function changePassword(d, c) {
  rate('change:' + c.admin.admin_id, 5, 600);
  validatePassword(d.newPassword);
  require_(
    equal(
      c.admin.password_hash.startsWith('s3.')
        ? modernHash(d.oldProof, c.admin.salt)
        : passwordHash(String(d.oldPassword || '').slice(0, 200), c.admin.salt),
      c.admin.password_hash,
    ),
    'AUTH',
    'รหัสผ่านเดิมไม่ถูกต้อง',
  );
  const salt = uid();
  patch('Admins', c.admin, { salt, password_hash: modernHash(d.proof, salt), updated_at: now() });
  revokeSessions(c.admin.admin_id);
  audit(editor(c), 'changePassword', c.admin.admin_id, null, null);
  return { changed: true };
}
function getAuditLogs(d) {
  return boundedPage(
    rows('AuditLogs')
      .reverse()
      .filter((x) => contains_(x, d.q))
      .map(plain),
    d,
  );
}
function folder() {
  const id = prop('IMAGE_FOLDER_ID');
  if (id) return DriveApp.getFolderById(id);
  const f = DriveApp.createFolder('PNN Attendance Private Images');
  props().setProperty('IMAGE_FOLDER_ID', f.getId());
  return f;
}
function uploadImage(d, c) {
  const mime = clean(d.mime, 40);
  require_(['image/jpeg', 'image/png', 'image/webp'].includes(mime), 'VALIDATION', 'รองรับ JPEG, PNG, WebP');
  const value = String(d.base64 || '');
  require_(
    value.length > 0 && value.length <= 700000 && /^[A-Za-z0-9+/=]+$/.test(value),
    'VALIDATION',
    'รูปต้องไม่เกิน 500 KB',
  );
  const bytes = Utilities.base64Decode(value);
  require_(bytes.length <= 512000, 'VALIDATION', 'รูปต้องไม่เกิน 500 KB');
  const b = bytes.map((v) => v & 255);
  const valid =
    mime === 'image/jpeg'
      ? b[0] === 255 && b[1] === 216 && b[2] === 255
      : mime === 'image/png'
        ? b.slice(0, 8).join(',') === '137,80,78,71,13,10,26,10'
        : b.slice(0, 4).join(',') === '82,73,70,70' && b.slice(8, 12).join(',') === '87,69,66,80';
  require_(valid, 'VALIDATION', 'ชนิดไฟล์ไม่ตรงกับข้อมูลรูปภาพ');
  const id = uid(),
    ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[mime];
  const file = folder().createFile(Utilities.newBlob(bytes, mime, id + '.' + ext));
  add('Images', {
    image_id: id,
    drive_id: file.getId(),
    mime,
    visibility: d.private ? 'private' : 'public',
    created_at: now(),
    owner_id: c.admin.admin_id,
  });
  audit(c.admin, 'uploadImage', id, null, { mime, private: !!d.private });
  return { ref: 'img:' + id };
}
function imageData(ref, priv) {
  require_(/^img:[a-zA-Z0-9-]+$/.test(String(ref || '')), 'VALIDATION', 'ไม่พบรูปภาพ');
  const id = ref.slice(4),
    r = rows('Images').find((x) => x.image_id === id);
  require_(r && (priv || r.visibility === 'public'), 'NOT_FOUND', 'ไม่พบรูปภาพ');
  if (!priv) {
    const s = settings(),
      e = activeEvent();
    const refs = [s.logo, s.cover, s.background, e?.poster, ...currentAnnouncements().map((a) => a.image)];
    require_(refs.includes(ref), 'NOT_FOUND', 'ไม่พบรูปภาพ');
  }
  const bytes = DriveApp.getFileById(r.drive_id).getBlob().getBytes();
  require_(bytes.length <= 512000, 'VALIDATION', 'ขนาดรูปไม่ถูกต้อง');
  return { mime: r.mime, base64: Utilities.base64Encode(bytes) };
}
function getImage(d, c) {
  if (c) rate('public-image:' + c.ip, 300, 60);
  return imageData(d.ref, false);
}
function getPrivateImage(d) {
  return imageData(d.ref, true);
}
