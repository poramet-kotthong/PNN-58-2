'use strict';
const allStates = () => [
  ...new Set([
    ...attendanceStates,
    ...(siteSettings.extra_states || '')
      .split('|')
      .map((x) => x.trim())
      .filter(Boolean),
  ]),
];
$('compact').onclick = () => document.body.classList.toggle('compact');
$('alerts').innerHTML = icons.alerts;
$('alerts').onclick = () =>
  busy(null, async () => {
    const d = await api('getActiveEvent');
    showModal(
      'การแจ้งเตือน',
      '<p class="notice">' +
        esc(stateText[d.state]) +
        '</p>' +
        d.announcements.map((a) => '<h3>' + esc(a.title) + '</h3><p>' + esc(a.body) + '</p>').join('') +
        (d.announcements.length ? '' : '<p>ไม่มีประกาศใหม่</p>'),
    );
  });
async function drill(target, dept, id) {
  await navigate(target);
  if (section !== target) return;
  if (target === 'reports') {
    $('report-event').value = '';
    $('report-id').value = id || '';
    $('report-dept').value = dept;
    $('report-search').click();
  } else {
    $('student-dept').value = dept;
    $('student-dept').onchange();
  }
}
async function healthView(seq) {
  W.innerHTML =
    pageHead('health','ตรวจสอบการเชื่อมต่อ เวอร์ชัน และฐานข้อมูล',button('ทดสอบอีกครั้ง','retry')+(isSuper()?button('ตรวจฐานข้อมูล','diagnose','secondary')+button('สำรองฐานข้อมูล','backup','secondary'):'')) +
    '<section class="card" id="health">' +
    skeleton() +
    '</section>';
  $('retry').onclick = () => navigate('health');
  if(isSuper()){
    $('diagnose').onclick=()=>busy($('diagnose'),async()=>{const x=await A('diagnostics');showModal('ผลตรวจฐานข้อมูล','<p>'+esc(x.database?'พร้อมใช้งาน':'พบปัญหา')+'</p><pre>'+esc(JSON.stringify(x,null,2))+'</pre>');});
    $('backup').onclick=()=>busy($('backup'),async()=>{if(confirm('สร้างสำเนาฐานข้อมูลใน Google Drive ส่วนตัวของเจ้าของระบบ?')){await A('createBackup');toast('สำรองฐานข้อมูลแล้ว','success');}});
  }
  const info = [
    ['Frontend', RELEASE.version],
    ['Build ID', RELEASE.build],
  ];
  try {
    const d = await api('health');
    info.push(
      ['Netlify Function', d.proxy],
      ['Apps Script', d.backend + ' · ' + d.gasBuild],
      ['เวลาประเทศไทย', d.serverTime],
      ['ฐานข้อมูล', d.database ? 'ติดตั้งแล้ว (ตรวจละเอียดด้วยปุ่มตรวจฐานข้อมูล)' : 'ตรวจสอบ Schema และสิทธิ์ Spreadsheet'],
    );
  } catch (e) {
    info.push(['การเชื่อมต่อ', e.message]);
  }
  if (valid(seq)) $('health').innerHTML = table(['ส่วนประกอบ', 'สถานะ'], info, (r) => td(r[0]) + td(r[1]));
}
function teamCard(g, eventId) {
  const c = g.counts;
  return (
    '<a class="card team" href="list.html?e=' +
    encodeURIComponent(eventId) +
    '&amp;d=' +
    encodeURIComponent(g.key) +
    '"><div class="row spread"><strong>' +
    esc(g.name) +
    '</strong><span>↗</span></div><div class="row spread"><b class="ratio">' +
    g.attended +
    '<small> / ' +
    g.total +
    '</small></b><span>ยังไม่มา ' +
    g.remaining +
    ' คน</span></div><progress aria-label="มาแล้ว" max="' +
    Math.max(1, g.total) +
    '" value="' +
    g.attended +
    '"></progress><div class="breakdown">' +
    attendanceStates
      .map((s, i) => '<span><i></i>' + (i ? s : 'ตรงเวลา') + ' <b>' + fmtNum(c[s]) + '</b></span>')
      .join('') +
    '</div><strong class="go">ดูรายชื่อทั้งฝ่าย →</strong></a>'
  );
}
async function dashboard(seq) {
  const initial=await A('getDashboard',{includeOptions:true});
  const events=initial.eventOptions||[];
  if (!valid(seq)) return;
  W.innerHTML =
    pageHead(
      'dashboard',
      'ติดตามการเข้าร่วมและสถานะรายฝ่าย',
      '<a class="btn secondary" href="live.html">จอแสดงผล ↗</a><a class="btn" href="list.html">ศูนย์ทะเบียน →</a>',
    ) +
    '<div class="row spread toolbar"><select id="dash-event" aria-label="เลือกกิจกรรม">' +
    options(
      events.map((e) => ({
        value: e.event_id,
        label: e.event_name + ' · ' + e.event_date + ' · ' + e.event_id.slice(0, 6),
      })),
      '',
      'ติดตามกิจกรรมหลัก',
    ) +
    '</select><span id="asof" role="status"></span>' +
    button('รีเฟรช', 'refresh', 'secondary small') +
    '</div><div id="dash-data">' +
    skeleton() +
    '</div>';
  let pending = false,
    last = '', revision='', initialData=initial, failures = 0;
  async function update() {
    if (!valid(seq) || pending) return;
    pending = true;
    const eventId = $('dash-event').value;
    try {
      const x=initialData||await api('getDashboard',{eventId,revision,includeOptions:false},{admin:true,retry:false});initialData=null;
      if (!valid(seq) || eventId !== $('dash-event').value) return;
      failures = 0;
      $('asof').textContent = '● เชื่อมต่อแล้ว · ' + x.asOf;
      if(x.notModified)return; revision=x.revision||'';
      $('top-event').textContent=x.event?.event_name||'ยังไม่มีกิจกรรม';$('top-state').innerHTML=badge(x.event?.state||'NO_EVENT');
      const key = JSON.stringify({ ...x, asOf: null });
      if (key === last) return;
      last = key;
      const s = x.summary;
      $('dash-data').innerHTML =
        '<section class="spot"><div><div class="eyebrow">ATTENDANCE &nbsp; / &nbsp; ' +
        esc(x.event ? fmtDate(x.event.event_date) : 'PNN') +
        '</div><h2>' +
        esc(x.event?.event_name || 'ยังไม่มีกิจกรรมหลัก') +
        '</h2>' +
        badge(x.event?.state || 'NO_EVENT') +
        '</div><div><small>มาแล้ว / ผู้มีสิทธิ์</small><div class="big">' +
        s.attended +
        ' <small>/ ' +
        s.total +
        '</small></div></div><div><small>ยังไม่มา</small><div class="big">' +
        s.remaining +
        ' <small>คน</small></div></div></section>' +
        (x.legacy
          ? '<p class="notice warning">ข้อมูลสิทธิ์ย้อนหลังไม่สมบูรณ์ โปรดตรวจสอบกับทะเบียนเดิม</p>'
          : '') +
        '<div class="metrics">' +
        attendanceStates
          .map((v, i) => statsCard(i ? v : 'ตรงเวลา', s.counts[v], ['green', 'orange', 'red', 'blue', ''][i]))
          .join('') +
        '</div>' +
        '<div class="row spread spaced"><h2>การเข้าร่วมแยกตามฝ่าย</h2><small class="muted">ยังไม่มารวมผู้ลา ขาด และผู้ที่ยังไม่เช็กชื่อ</small></div><div class="teams">' +
        (x.byDepartment.map((g) => teamCard(g, x.event.event_id)).join('') ||
          '<p>ยังไม่มีรายชื่อผู้มีสิทธิ์</p>') +
        '</div>' +
        '<div class="metrics">' +
        [
          ['สมาชิกทั้งหมด', x.members],
          ['กำลังใช้งาน', x.activeMembers],
          ['ฝ่าย', x.departmentCount],
          ['กิจกรรมทั้งหมด', x.eventCount],
          ['กำลังเปิดรับ', x.ongoing],
        ]
          .map((v) => statsCard(...v))
          .join('') +
        '</div>' +
        '<section class="card"><h2>ภาพรวมกิจกรรมล่าสุด</h2><div class="trend-list">'+
        (x.trend||[]).map(t=>'<div class="trend-line"><span>'+esc(t.name)+(t.legacy?' · ข้อมูลไม่ครบ':'')+'</span><progress max="100" value="'+t.rate+'"></progress><b>'+t.rate+'% ('+t.attended+'/'+t.total+')</b></div>').join('')+
        '</div></section><section class="card"><h2>ผู้เช็กชื่อล่าสุด</h2>' +
        table(
          ['ชื่อ', 'ฝ่าย', 'เวลา', 'สถานะ'],
          x.recent,
          (r) => td(r.full_name) + td(r.department) + td(r.time) + '<td>' + badge(r.state) + '</td>',
        ) +
        '</section>';
    } catch (e) {
      failures++; revision='';
      if (valid(seq)) $('asof').textContent = 'ข้อมูลอาจเก่า · ' + e.message;
    } finally {
      pending = false;
      if (valid(seq) && eventId !== $('dash-event').value) update();
    }
  }
  $('refresh').onclick = ()=>{revision='';update();};$('dash-event').onchange=()=>{revision='';update();};
  async function tick() {
    if (!valid(seq)) return;
    if (!document.hidden) await update();
    if (valid(seq)) setTimeout(tick, pollDelay(failures));
  }
  await tick();
}
