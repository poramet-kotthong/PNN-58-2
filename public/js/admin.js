'use strict';
let user = null,
  section = 'dashboard',
  viewSeq = 0,
  topBusy = false;
const menu = [
  ['health', '+', 'สถานะระบบ'],
  ['dashboard', '▦', 'ภาพรวมระบบ'],
  ['events', '◷', 'จัดการกิจกรรม'],
  ['students', '♙', 'จัดการสมาชิก'],
  ['attendance', '✓', 'จัดการการเช็กชื่อ'],
  ['departments', '▤', 'จัดการฝ่าย'],
  ['reports', '▥', 'รายงานและสถิติ'],
  ['announcements', '◈', 'ประกาศข่าวสาร'],
  ['settings', '⚙', 'ตั้งค่าเว็บไซต์'],
  ['admins', '♜', 'จัดการผู้ดูแล'],
  ['audit', '◴', 'ประวัติการใช้งาน'],
];
menu.push(menu.shift());
const titles = Object.fromEntries(menu.map(([id, _, name]) => [id, name]));
const mayEdit = () => ['ADMIN', 'SUPER_ADMIN'].includes(user?.role);
const isSuper = () => user?.role === 'SUPER_ADMIN';
const W = $('workspace'),
  M = $('modal'),
  MB = $('modal-body');
const A = adminApi;
function pageHead(id, description, extra = '') {
  return (
    '<div class="page-head"><div><h1>' +
    esc(titles[id]) +
    '</h1><p>' +
    esc(description) +
    '</p></div><div class="row no-print">' +
    extra +
    '</div></div>'
  );
}
function button(label, id, cls = '') {
  return (
    '<button type="button" id="' + esc(id) + '" class="btn ' + esc(cls) + '">' + esc(label) + '</button>'
  );
}
function action(label, name, index, cls = 'secondary') {
  return (
    '<button class="btn small ' +
    esc(cls) +
    '" data-action="' +
    esc(name) +
    '" data-index="' +
    index +
    '">' +
    esc(label) +
    '</button>'
  );
}
function field(label, key, value = '', type = 'text', attrs = '') {
  return (
    '<label class="field"><span>' +
    esc(label) +
    '</span><input class="input" name="' +
    esc(key) +
    '" type="' +
    type +
    '" value="' +
    esc(value) +
    '" ' +
    attrs +
    '></label>'
  );
}
function selectField(label, key, values, value = '', blank = '') {
  return (
    '<label class="field"><span>' +
    esc(label) +
    '</span><select name="' +
    esc(key) +
    '">' +
    options(values, value, blank) +
    '</select></label>'
  );
}
function textArea(label, key, value = '') {
  return (
    '<label class="field span-2"><span>' +
    esc(label) +
    '</span><textarea name="' +
    esc(key) +
    '">' +
    esc(value) +
    '</textarea></label>'
  );
}
function data(form) {
  return Object.fromEntries(new FormData(form).entries());
}
function showModal(title, content) {
  $('modal-title').textContent = title;
  MB.innerHTML = content;
  if (!M.open) M.showModal();
}
function closeModal() {
  if (M.open) M.close();
}
$('modal-close').onclick = closeModal;
function modalForm(title, fields, onSave, notice = '') {
  showModal(
    title,
    (notice ? '<div class="notice spaced">' + esc(notice) + '</div>' : '') +
      '<form id="edit-form" class="stack"><div class="form-grid">' +
      fields +
      '</div><div class="modal-actions"><button type="button" class="btn secondary" id="cancel-edit">ยกเลิก</button><button class="btn" id="save-edit" type="submit">บันทึกข้อมูล</button></div></form>',
  );
  $('cancel-edit').onclick = closeModal;
  const form = $('edit-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    await busy($('save-edit'), async () => {
      const values = data(form);
      await collectImages(form, values);
      await onSave(values, form);
      closeModal();
      toast('บันทึกข้อมูลแล้ว', 'success');
    });
  });
  wireImages(form);
  return form;
}
function imageField(label, key, ref = '', privateImage = false) {
  return (
    '<fieldset class="field span-2 upload-field" data-image-field="' +
    esc(key) +
    '" data-private="' +
    privateImage +
    '"><legend>' +
    esc(label) +
    '</legend><img class="image-preview" alt="ตัวอย่างรูปภาพ" data-preview hidden><label class="field"><span>URL HTTPS หรือรูปที่บันทึก</span><input class="input" name="' +
    esc(key) +
    '" value="' +
    esc(ref) +
    '" placeholder="https://... หรืออัปโหลดไฟล์"></label><label class="field"><span>เลือก JPEG, PNG, WebP ไม่เกิน 500 KB</span><input type="file" accept="image/jpeg,image/png,image/webp" data-file></label><button type="button" class="btn secondary small" data-remove-image>นำรูปออก</button></fieldset>'
  );
}
function wireImages(root) {
  root.querySelectorAll('[data-image-field]').forEach((el) => {
    const key = el.dataset.imageField,
      inp = el.querySelector('[name="' + key + '"]'),
      img = el.querySelector('[data-preview]'),
      file = el.querySelector('[data-file]');
    const show = () => renderImage(img, inp.value, true);
    show();
    inp.onchange = show;
    file.onchange = () => {
      const x = file.files[0];
      if (!x) return;
      if (x.size > 512000 || !['image/jpeg', 'image/png', 'image/webp'].includes(x.type)) {
        toast('ไฟล์ต้องเป็น JPEG, PNG, WebP ไม่เกิน 500 KB', 'error');
        file.value = '';
        return;
      }
      const r = new FileReader();
      r.onload = () => {
        img.src = String(r.result);
        img.hidden = false;
      };
      r.readAsDataURL(x);
    };
    el.querySelector('[data-remove-image]').onclick = () => {
      inp.value = '';
      file.value = '';
      img.hidden = true;
      img.removeAttribute('src');
    };
  });
}
async function collectImages(form, values) {
  for (const el of form.querySelectorAll('[data-image-field]')) {
    const file = el.querySelector('[data-file]').files[0];
    if (!file) continue;
    const base64 = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1]);
      r.onerror = reject;
      r.readAsDataURL(file);
    });
    const res = await A('uploadImage', { mime: file.type, base64, private: el.dataset.private === 'true' });
    values[el.dataset.imageField] = res.ref;
  }
}
function loading() {
  return '<section class="card">' + skeleton() + '</section>';
}
function failView(e) {
  W.innerHTML =
    pageHead(section, 'ไม่สามารถโหลดข้อมูล') +
    '<section class="card"><p class="notice error">' +
    esc(e.message) +
    '</p>' +
    button('ลองอีกครั้ง', 'retry-view', 'secondary spaced') +
    '</section>';
  $('retry-view').onclick = () => navigate(section);
}
function visibleMenu() {
  return menu.filter(
    ([id]) =>
      isSuper() ||
      (mayEdit()
        ? !['admins', 'audit', 'settings'].includes(id)
        : ['dashboard', 'reports', 'events', 'departments', 'health'].includes(id)),
  );
}
function renderNav() {
  $('sidebar-nav').innerHTML = visibleMenu()
    .map(
      ([id, icon, name]) =>
        '<button class="nav-btn ' +
        (section === id ? 'selected' : '') +
        '" title="' +
        esc(name) +
        '" data-section="' +
        id +
        '"><span class="nav-icon">' +
        icons[id] +
        '</span>' +
        esc(name) +
        '</button>',
    )
    .join('');
  $('sidebar-nav').onclick = (e) => {
    const b = e.target.closest('[data-section]');
    if (b) navigate(b.dataset.section);
  };
}
function sidebar(open) {
  $('sidebar').classList.toggle('open', open);
  $('overlay').classList.toggle('show', open);
}
$('mobile-menu').onclick = () => sidebar(!$('sidebar').classList.contains('open'));
$('overlay').onclick = () => sidebar(false);
async function loadTop() {
  if (topBusy || !user) return;
  topBusy = true;
  try {
    const d = await api('getActiveEvent', {}, { retry: false });
    $('top-event').textContent = d.event?.event_name || 'ยังไม่มีกิจกรรม';
    $('top-state').innerHTML = badge(d.state);
    applySettings(d.settings);
  } catch (e) {
    $('top-state').innerHTML = badge('OFFLINE');
  } finally {
    topBusy = false;
  }
}
async function enter(info) {
  if (info.role === 'REGISTRATION_STAFF') {
    location.replace('list.html');
    return;
  }
  user = info;
  document.querySelector('.avatar').textContent = Array.from(info.display_name)[0];
  $('login').hidden = true;
  $('admin-app').hidden = false;
  $('user-name').textContent = info.display_name;
  $('user-role').textContent = info.role;
  renderNav();
  loadTop();
  await navigate('dashboard');
}
function leave() {
  imgCache.clear();
  W.replaceChildren();
  MB.replaceChildren();
  setToken('');
  user = null;
  viewSeq++;
  closeModal();
  $('admin-app').hidden = true;
  $('login').hidden = false;
  $('password').value = '';
}
window.addEventListener('pnn-auth-expired', () => {
  leave();
  $('login-error').textContent = 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่';
  $('login-error').hidden = false;
});
$('login-form').onsubmit = (e) => {
  e.preventDefault();
  busy($('login-btn'), async () => {
    try {
      const d = await api('login', { username: $('username').value, password: $('password').value });
      setToken(d.token);
      $('password').value = '';
      $('login-error').hidden = true;
      await enter(d.user);
    } catch (err) {
      $('login-error').textContent = err.message;
      $('login-error').hidden = false;
    }
  });
};
$('logout').onclick = () =>
  busy($('logout'), async () => {
    try {
      await A('logout');
    } catch {
      toast('ยังยืนยันการออกจากระบบบนเซิร์ฟเวอร์ไม่ได้ ปิดทุกแท็บและล้างคุกกี้บนเครื่องส่วนกลาง', 'error');
    } finally {
      leave();
    }
  });
$('change-password').onclick = () =>
  modalForm(
    'เปลี่ยนรหัสผ่าน',
    field('รหัสผ่านเดิม', 'oldPassword', '', 'password', 'required autocomplete="current-password"') +
      field(
        'รหัสผ่านใหม่ (อย่างน้อย 16 ตัว)',
        'newPassword',
        '',
        'password',
        'required minlength="16" autocomplete="new-password"',
      ),
    async (v) => {
      await A('changePassword', v);
      leave();
      toast('เปลี่ยนรหัสผ่านแล้ว กรุณาเข้าสู่ระบบใหม่', 'success');
    },
  );
async function navigate(id) {
  if (!user) return;
  section = id;
  const seq = ++viewSeq;
  renderNav();
  sidebar(false);
  $('top-title').textContent = titles[id];
  W.innerHTML = loading();
  W.focus();
  try {
    await views[id](seq);
  } catch (e) {
    if (seq === viewSeq && user) failView(e);
  }
}
function valid(seq) {
  return seq === viewSeq && user;
}
/** Counts rather than a percentage, with the full eligible denominator. */
function chartCounts(items) {
  if (!items.length) return '<p class="empty">ยังไม่มีข้อมูล</p>';
  return (
    '<div class="count-progress-list">' +
    items
      .map((d) => {
        const total = Math.max(0, Number(d.total) || 0),
          attended = Math.max(0, Number(d.attended) || 0),
          remaining = Math.max(0, total - attended);
        const width = total ? Math.min(100, (attended / total) * 100) : 0;
        return (
          '<article class="count-progress"><div class="count-progress-head"><div><strong>' +
          esc(d.name) +
          '</strong>' +
          (d.date ? '<small class="muted"> · ' + esc(fmtDate(d.date)) + '</small>' : '') +
          '</div><div class="count-progress-value"><b>' +
          fmtNum(attended) +
          '/' +
          fmtNum(total) +
          '</b><small>มาแล้ว / ทั้งหมด</small></div></div><div class="bar-track" role="progressbar" aria-label="' +
          esc(d.name) +
          ' เข้าร่วมแล้ว" aria-valuenow="' +
          attended +
          '" aria-valuemin="0" aria-valuemax="' +
          Math.max(1, total) +
          '"><div class="bar-fill" style="width:' +
          width +
          '%"></div></div><div class="count-progress-foot"><span>เหลือ <strong class="remaining-number">' +
          fmtNum(remaining) +
          '</strong> คน</span><span>ตรงเวลา ' +
          fmtNum(d.counts?.['มา']) +
          ' · มาสาย ' +
          fmtNum(d.counts?.['มาสาย']) +
          '</span></div></article>'
        );
      })
      .join('') +
    '</div>'
  );
}
function reportStats(s) {
  return [
    statsCard('ผู้มีสิทธิ์', fmtNum(s.total)),
    statsCard('เข้าร่วมแล้ว', fmtNum(s.attended), 'green'),
    statsCard('ตรงเวลา', fmtNum(s.counts['มา']), 'green'),
    statsCard('มาสาย', fmtNum(s.counts['มาสาย']), 'orange'),
    statsCard('ขาด', fmtNum(s.counts['ขาด']), 'red'),
    statsCard('ลา', fmtNum(s.counts['ลา'])),
    statsCard('ยังไม่เช็กชื่อ', fmtNum(s.counts['ยังไม่เช็กชื่อ'])),
    statsCard('ยังไม่มา (รวมขาด/ลา)', fmtNum(s.remaining), 'orange'),
  ].join('');
}
async function eventEditor(e, departments) {
  const fields =
    field('ชื่อกิจกรรม', 'event_name', e?.event_name, 'text', 'required maxlength="200"') +
    field(
      'วันที่จัดกิจกรรม',
      'event_date',
      e?.event_date || new Date(Date.now() + serverOffset + 7 * 3600000).toISOString().slice(0, 10),
      'date',
      'required',
    ) +
    field('เวลาเปิด', 'start_time', e?.start_time || '08:00', 'time', 'required') +
    field('เริ่มมาสาย', 'late_time', e?.late_time || '08:30', 'time', 'required') +
    field('เวลาปิด', 'end_time', e?.end_time || '10:00', 'time', 'required') +
    textArea('รายละเอียดกิจกรรม', 'description', e?.description) +
    field('รหัสสมาชิกที่มีสิทธิ์ (เพิ่มจากฝ่ายที่เลือก; คั่นด้วย ,)', 'eligible_students', (e?.eligible_students||'').replaceAll('|',','), 'text', e?.snapshot_at?'disabled':'') +
    '<label class="field span-2"><span>ฝ่ายที่มีสิทธิ์เข้าร่วม (ไม่เลือก = ทุกฝ่าย)</span><select name="groups" id="event-groups" multiple size="5" ' +
    (e?.snapshot_at ? 'disabled' : '') +
    '>' +
    departments
      .filter((d) => d.status === 'active' || e?.snapshot_at)
      .map(
        (d) =>
          '<option value="' +
          esc(d.department_name) +
          '" ' +
          (String(e?.eligible_departments || '')
            .split('|')
            .includes(d.department_name)
            ? 'selected'
            : '') +
          '>' +
          esc(d.department_name) +
          '</option>',
      )
      .join('') +
    '</select><small>เลือกหลายฝ่ายด้วย Ctrl/Command หรือการแตะบนมือถือ</small></label>' +
    selectField(
      'PIN',
      'pinAction',
      [
        { value: 'keep', label: e?.has_pin ? 'คง PIN เดิม' : 'ไม่ใช้ PIN' },
        { value: 'set', label: 'กำหนด PIN ใหม่' },
        { value: 'remove', label: 'ลบ PIN' },
      ],
      'keep',
    ) +
    field(
      'PIN ใหม่ 4–10 หลัก',
      'pin',
      '',
      'password',
      'inputmode="numeric" minlength="4" maxlength="10" autocomplete="off"',
    ) +
    imageField('โปสเตอร์กิจกรรม', 'poster', e?.poster);
  modalForm(
    e ? 'แก้ไขกิจกรรม' : 'สร้างกิจกรรม',
    fields,
    async (v, form) => {
      v.eligible_departments = e?.snapshot_at
        ? String(e.eligible_departments || '')
            .split('|')
            .filter(Boolean)
        : Array.from(form.querySelector('#event-groups').selectedOptions).map((x) => x.value);
      if(e){v.event_id=e.event_id;v.expected_updated_at=e.updated_at;if(e.snapshot_at)v.eligible_students=e.eligible_students||'';}
      await A('saveEvent', v);
      await navigate('events');
    },
    e?.snapshot_at
      ? 'รายชื่อผู้มีสิทธิ์ถูกบันทึกแล้ว เพื่อรักษารายงานย้อนหลังจะไม่เปลี่ยนกลุ่มผู้มีสิทธิ์'
      : 'กิจกรรมใหม่จะยังไม่เปิดจนกว่าจะเลือกเป็นกิจกรรมหลักหรือสั่งเปิด',
  );
}
async function events(seq) {
  const depts = await catalog('getDepartments');
  if (!valid(seq)) return;
  W.innerHTML =
    pageHead(
      'events',
      'สร้างกิจกรรม กำหนดเวลาและควบคุมสถานะ',
      mayEdit() ? button('+ สร้างกิจกรรม', 'new-event') : '',
    ) +
    '<section class="card"><div class="toolbar"><input class="input search" id="event-q" placeholder="ค้นหากิจกรรม" aria-label="ค้นหากิจกรรม"><select id="archived" aria-label="สถานะคลัง"><option value="">กิจกรรมที่ใช้งาน</option><option value="all">รวมกิจกรรมในคลัง</option></select></div><div id="ev-res">' +
    skeleton() +
    '</div><div id="ev-page" class="pagination"></div></section>';
  let result = [];
  let requestSerial=0;
  async function load(page = 1) {
    const request=++requestSerial;
    try {
      const d = await A('getEvents', {
        page,
        limit: 15,
        q: $('event-q').value,
        archived: $('archived').value,
      });
      if(!valid(seq)||request!==requestSerial)return;
      result = d.items;
      $('ev-res').innerHTML = table(
        ['กิจกรรม', 'วันที่และเวลา', 'สถานะ', 'การจัดการ'],
        result,
        (r, i) =>
          '<td class="wrap-cell"><strong>' +
          esc(r.event_name) +
          '</strong><br><small>' +
          esc(d.active === r.event_id ? 'กิจกรรมหลัก · ' : '') +
          esc(r.archived === 'true' ? 'คลัง' : r.mode) +
          '</small></td>' +
          td(fmtDate(r.event_date) + ' ' + r.start_time + '–' + r.end_time) +
          '<td>' +
          badge(r.state) +
          '</td><td><div class="row">' +
          (mayEdit() && r.archived !== 'true'
            ? [
                action('แก้ไข', 'edit', i),
                action('อัตโนมัติ', 'auto', i),
                action('เปิด', 'open', i, 'success'),
                action('ปิด', 'close', i, 'danger'),
                action('คัดลอก', 'copy', i),
                action('เข้าคลัง', 'archive', i),
              ].join('')
            : '') +
          action('QR', 'qr', i) + action('ผู้เข้าร่วม','roster',i) +
          '</div></td>',
      );
      pager($('ev-page'), d, load);
    } catch (e) {
      if(!valid(seq)||request!==requestSerial)return;
      $('ev-res').innerHTML = '<p class="notice error">' + esc(e.message) + '</p>';
    }
  }
  $('event-q').oninput = debounce(() => load());
  $('archived').onchange = () => load();
  if ($('new-event')) $('new-event').onclick = () => eventEditor(null, depts.items);
  $('ev-res').onclick = async (n) => {
    const b = n.target.closest('[data-action]');
    if (!b) return;
    const e = result[Number(b.dataset.index)],
      a = b.dataset.action;
    if (a === 'edit') return eventEditor(e, depts.items);
    if (a === 'qr') return qrModal(e.event_id);
    if(a==='roster'){location.href='list.html?e='+encodeURIComponent(e.event_id);return;}
    const actions = {
      auto: [
        'selectEvent',
        'เลือกกิจกรรมนี้เป็นกิจกรรมหลักแบบอัตโนมัติ? ระบบจะปิดกิจกรรมหลักเดิมและบันทึก Snapshot',
      ],
      open: ['openEvent', 'เปิดแบบควบคุมด้วยตนเอง? ระบบจะปิดเมื่อถึงเวลาสิ้นสุดหรือเมื่อสั่งปิด'],
      close: ['closeEvent', 'ปิดกิจกรรมนี้? จะไม่เปิดเองจนกว่าจะสั่งเปิดหรืออัตโนมัติ'],
      copy: ['copyEvent', 'คัดลอกกิจกรรมโดยไม่คัดลอก PIN หรือรายชื่อเช็กชื่อ?'],
      archive: ['archiveEvent', 'เก็บกิจกรรมเข้าคลัง? ข้อมูลเดิมจะคงอยู่'],
    };
    if (actions[a] && confirm(actions[a][1]))
      busy(b, async () => {
        await A(actions[a][0], { eventId: e.event_id });
        await load();
        loadTop();
        toast('ดำเนินการสำเร็จ', 'success');
      });
  };
  await load();
}
function qrModal(id) {
  const url = location.origin + '/?e=' + encodeURIComponent(id);
  showModal(
    'QR Code หน้าเช็กชื่อ',
    '<div class="stack center qr-box"><canvas id="qr-canvas" aria-label="QR Code เข้าหน้าเช็กชื่อ"></canvas><p class="muted">' +
      esc(url) +
      '</p><a href="' +
      esc(url) +
      '" class="btn secondary" target="_blank" rel="noopener">เปิดหน้าเช็กชื่อ</a><button id="copy-link" class="btn secondary">คัดลอกลิงก์</button><button id="qr-download" class="btn">ดาวน์โหลด PNG</button></div>',
  );
  $('copy-link').onclick=()=>busy($('copy-link'),async()=>{await navigator.clipboard.writeText(url);toast('คัดลอกลิงก์แล้ว','success');});
  try {
    drawQR($('qr-canvas'), url);
    $('qr-download').onclick = () => {
      const a = document.createElement('a');
      a.href = $('qr-canvas').toDataURL('image/png');
      a.download = 'pnn-attendance-qr.png';
      a.click();
    };
  } catch (e) {
    $('qr-download').disabled = true;
    toast(e.message, 'error');
  }
}
const studentKeys = ['student_id', 'full_name', 'nickname', 'year', 'faculty', 'department', 'status'];
async function studentEditor(s, depts) {
  modalForm(
    s ? 'แก้ไขสมาชิก' : 'เพิ่มสมาชิก',
    field(
      'รหัสนักศึกษา',
      'student_id',
      s?.student_id || '',
      'text',
      'required maxlength="11" inputmode="numeric" ' + (s ? 'readonly' : ''),
    ) +
      field('ชื่อ–นามสกุล', 'full_name', s?.full_name || '', 'text', 'required') +
      field('ชื่อเล่น', 'nickname', s?.nickname || '') +
      field('ชั้นปี', 'year', s?.year || '') +
      field('คณะ', 'faculty', s?.faculty || '') +
      selectField('ฝ่าย', 'department', depts, s?.department || '', 'ไม่ระบุฝ่าย') +
      selectField(
        'สถานะ',
        'status',
        [
          { value: 'active', label: 'ใช้งาน' },
          { value: 'inactive', label: 'ระงับ' },
        ],
        s?.status || 'active',
      ) +
      imageField('รูปประจำตัว (เข้าถึงเฉพาะผู้ดูแล)', 'profile_image', s?.profile_image, true),
    async (v) => {
      if (s) {
        v.overwrite = true;
        v.expected_updated_at = s.updated_at;
      }
      await A('saveStudent', v);
      await navigate('students');
    },
  );
}
async function catalog(action, filter = {}) {
  const result = await A(action, { ...filter, limit: 200 });
  for (let page = 2; result.items.length < result.total; page++) {
    const batch = await A(action, { ...filter, limit: 200, page });
    if (!batch.items.length) break;
    result.items.push(...batch.items);
  }
  return result;
}
async function getAll(action, filter) {
  if(['getStudents','getReport'].includes(action)){const r=await A(action,{...filter,export:true});return r.items;}
  let page = 1,
    all = [],
    r;
  do {
    r = await A(action, { ...filter, page, limit: 200 });
    all.push(...r.items);
    page++;
    if (page > 100) throw new Error('ข้อมูลเกิน 20,000 รายการ กรุณากรองให้แคบลง');
  } while (all.length < r.total && r.items.length);
  return all;
}
async function students(seq) {
  const first = await A('getStudents', { limit: 25 });
  if (!valid(seq)) return;
  W.innerHTML =
    pageHead(
      'students',
      'ค้นหา เพิ่ม แก้ไข นำเข้า CSV และจัดการสมาชิก',
      button('ส่งออก CSV', 'export-students', 'secondary') +
        (mayEdit()
          ? button('นำเข้า CSV', 'import-students', 'secondary') + button('+ เพิ่มสมาชิก', 'new-student')
          : ''),
    ) +
    '<section class="card"><div class="toolbar"><input id="student-q" class="input search" placeholder="ค้นหาชื่อหรือรหัส" aria-label="ค้นหาสมาชิก"><select id="student-dept" aria-label="ฝ่าย">' +
    options(first.filterDepartments, '', 'ทุกฝ่าย') +
    '</select><select id="student-faculty" aria-label="คณะ">' +
    options(first.faculties, '', 'ทุกคณะ') +
    '</select><select id="student-year" aria-label="ชั้นปี">' +
    options(first.years, '', 'ทุกชั้นปี') +
    '</select><select id="student-status" aria-label="สถานะ">' +
    options(
      [
        { value: 'active', label: 'ใช้งาน' },
        { value: 'inactive', label: 'ระงับ' },
      ],
      '',
      'ทุกสถานะ',
    ) +
    '</select></div>' +
    (mayEdit()
      ? '<div class="row no-print">' +
        button('เปิดสถานะที่เลือก', 'bulk-active', 'secondary small') +
        button('ระงับที่เลือก', 'bulk-inactive', 'danger small') +
        '</div>'
      : '') +
    '<div id="stu-res" class="spaced">' +
    skeleton() +
    '</div><div id="stu-page" class="pagination"></div></section>';
  let items = [], initialStudents=first;
  const filter = () => ({
    q: $('student-q').value,
    department: $('student-dept').value,
    faculty: $('student-faculty').value,
    year: $('student-year').value,
    status: $('student-status').value,
  });
  let requestSerial=0;
  async function load(page = 1) {
    const request=++requestSerial;
    try {
      const d=initialStudents||await A('getStudents',{...filter(),page,limit:25});initialStudents=null;
      if(!valid(seq)||request!==requestSerial)return;
      items = d.items;
      $('stu-res').innerHTML = table(
        ['เลือก', 'รหัส', 'ชื่อ', 'ชั้นปี / คณะ', 'ฝ่าย', 'สถานะ', 'จัดการ'],
        items,
        (r, i) =>
          '<td><input type="checkbox" data-student="' +
          i +
          '" aria-label="เลือก ' +
          esc(r.full_name) +
          '"></td>' +
          td(r.student_id) +
          td(r.full_name) +
          td((r.year || '—') + ' / ' + (r.faculty || '—')) +
          td(r.department) +
          '<td>' +
          badge(r.status) +
          '</td><td>' +
          action('ประวัติ', 'history', i) +
          action(mayEdit() ? 'แก้ไข' : 'ดูข้อมูล', mayEdit() ? 'edit' : 'view', i) +
          '</td>',
      );
      pager($('stu-page'), d, load);
    } catch (e) {
      if(!valid(seq)||request!==requestSerial)return;
      $('stu-res').innerHTML = '<p class="notice error">' + esc(e.message) + '</p>';
    }
  }
  $('student-q').oninput = debounce(() => load());
  for (const id of ['student-dept', 'student-faculty', 'student-year', 'student-status'])
    $(id).onchange = () => load();
  $('export-students').onclick = () =>
    busy($('export-students'), async () => {
      const a = await getAll('getStudents', filter());
      csvDownload(
        'students.csv',
        studentKeys,
        a.map((x) => studentKeys.map((k) => x[k])),
      );
    });
  if (mayEdit()) {
    $('new-student').onclick = () => studentEditor(null, first.departments);
    $('import-students').onclick = importModal;
    ['active', 'inactive'].forEach((status) => {
      $('bulk-' + status).onclick = () =>
        busy($('bulk-' + status), async () => {
          const ids = [...$('stu-res').querySelectorAll('input:checked')].map(
            (x) => items[Number(x.dataset.student)].student_id,
          );
          if (!ids.length) throw Error('กรุณาเลือกสมาชิก');
          if (confirm('เปลี่ยนสถานะสมาชิก ' + ids.length + ' รายการ?')) {
            await A('bulkStudents', { ids, status });
            await load();
          }
        });
    });
  }
  $('stu-res').onclick = (e) => {
    const b = e.target.closest('[data-action]');
    if (!b) return;
    const s = items[Number(b.dataset.index)];
    if (b.dataset.action === 'history') return drill('reports', '', s.student_id);
    if (b.dataset.action === 'edit')
      studentEditor(s, [...new Set([...first.departments, s.department].filter(Boolean))]);
    else {
      showModal(
        'ข้อมูลสมาชิก',
        '<img id="view-profile" class="image-preview" alt="รูปประจำตัว" hidden><dl class="pairs">' +
          studentKeys.map((k) => '<dt>' + esc(k) + '</dt><dd>' + esc(s[k]) + '</dd>').join('') +
          '</dl>',
      );
      renderImage($('view-profile'), s.profile_image, true);
    }
  };
  await load();
}
function importModal() {
  showModal(
    'นำเข้าข้อมูล CSV',
    '<div class="stack"><p class="notice">ระบบตรวจสอบรูปแบบและข้อมูลซ้ำก่อนบันทึก จะไม่เขียนทับสมาชิกเดิม แบ่งคำขอครั้งละ 100 แถว</p><button class="btn secondary" id="csv-template">ดาวน์โหลด CSV ตัวอย่าง (เฉพาะหัวคอลัมน์)</button><label class="field"><span>ไฟล์ CSV UTF-8</span><input type="file" id="csv-file" accept=".csv,text/csv"></label><button class="btn secondary" id="preview-csv">ตรวจสอบข้อมูล</button><button class="btn" id="commit-csv" disabled>ยืนยันนำเข้ารายการที่ถูกต้อง</button><div id="csv-result"></div></div>',
  );
  let records = [],
    previewed = false;
  $('csv-template').onclick = () => csvDownload('students-template.csv', studentKeys, []);
  $('csv-file').onchange = () => {
    previewed = false;
    $('commit-csv').disabled = true;
    $('csv-result').innerHTML = '';
  };
  async function submit(preview) {
    const output = [];
    const seen = new Set(),
      eligible = [];
    records.forEach((r, i) => {
      const raw = String(r.student_id || '').replace(/[-\s]/g, '');
      if (seen.has(raw)) {
        output.push({ row: i + 1, student_id: r.student_id, success: false, message: 'รหัสซ้ำภายในไฟล์' });
      } else {
        seen.add(raw);
        eligible.push({ r, i });
      }
    });
    for (let i = 0; i < eligible.length; i += 100) {
      const part = eligible.slice(i, i + 100);
      const d = await A('importStudents', { rows: part.map((x) => x.r), preview });
      d.result.forEach((x) => output.push({ ...x, row: part[x.row - 1].i + 1 }));
      $('csv-result').textContent =
        'ประมวลผล ' + Math.min(i + 100, eligible.length) + ' / ' + eligible.length;
    }
    output.sort((a, b) => a.row - b.row);
    $('csv-result').innerHTML =
      '<p class="notice">' +
      output.filter((x) => x.success).length +
      ' รายการถูกต้อง · ' +
      output.filter((x) => !x.success).length +
      ' ไม่ผ่าน</p>' +
      table(
        ['แถวข้อมูล', 'รหัส', 'ชื่อ', 'ฝ่าย', 'ผล', 'รายละเอียด'],
        output,
        (x) =>
          td(x.row) +
          td(x.student_id) +
          td(records[x.row - 1]?.full_name) +
          td(records[x.row - 1]?.department) +
          td(x.success ? 'ผ่าน' : 'ไม่ผ่าน') +
          td(x.message),
      );
    return output;
  }
  $('preview-csv').onclick = () =>
    busy($('preview-csv'), async () => {
      const f = $('csv-file').files[0];
      if (!f || f.size > 2000000) throw Error('เลือก CSV ขนาดไม่เกิน 2 MB');
      const csv = parseCSV(await f.text()),
        h = csv.shift()?.map((x) => x.trim()) || [];
      if (new Set(h).size !== h.length) throw Error('หัวคอลัมน์ซ้ำ');
      if (!h.includes('student_id') || !h.includes('full_name'))
        throw Error('ต้องมีหัวคอลัมน์ student_id และ full_name');
      if (csv.length > 2000) throw Error('นำเข้าครั้งละไม่เกิน 2,000 แถว');
      records = csv.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] || ''])));
      if (!records.length) throw Error('ไม่พบข้อมูล');
      const result = await submit(true);
      previewed = result.some((x) => x.success);
      $('commit-csv').disabled = !previewed;
    });
  $('commit-csv').onclick = () =>
    busy($('commit-csv'), async () => {
      if (!previewed) return;
      if (!confirm('ยืนยันนำเข้าข้อมูลที่ตรวจสอบผ่าน?')) return;
      await submit(false);
      previewed = false;
      setTimeout(() => {
        if ($('commit-csv')) $('commit-csv').disabled = true;
      }, 0);
      toast('เสร็จสิ้นการนำเข้า', 'success');
      await navigate('students');
    });
}
async function reportsView(seq, attendanceMode) {
  const [events, depts] = await Promise.all([
    catalog('getEvents', { archived: 'all' }),
    catalog('getDepartments'),
  ]);
  if (!valid(seq)) return;
  const id = attendanceMode ? 'attendance' : 'reports';
  W.innerHTML =
    pageHead(
      id,
      attendanceMode
        ? 'ตรวจสอบเวลาและแก้ไขสถานะการเข้าร่วม พร้อมบันทึกเหตุผล'
        : 'รายงานรายกิจกรรม รายบุคคล แยกฝ่าย และเปรียบเทียบช่วงเวลา',
      '<a class="btn secondary" href="list.html">รายชื่อสดทีมทะเบียน ↗</a>' +
        button('รีเฟรช', 'report-refresh', 'secondary') +
        button('ส่งออก CSV', 'report-export', 'secondary') +
        button('พิมพ์ / บันทึก PDF', 'report-print', 'secondary'),
    ) +
    '<section class="card"><div class="toolbar"><select id="report-event" aria-label="กิจกรรม">' +
    options(
      events.items.map((e) => ({
        value: e.event_id,
        label: e.event_name + ' · ' + e.event_date + ' · ' + e.event_id.slice(0, 6),
      })),
      events.active || '',
      'ทุกกิจกรรม',
    ) +
    '</select><input class="input search" id="report-q" placeholder="ค้นหาชื่อหรือรหัส" aria-label="ค้นหา"><select id="report-dept" aria-label="ฝ่าย">' +
    options(
      depts.items.map((x) => x.department_name),
      '',
      'ทุกฝ่าย',
    ) +
    '</select><select id="report-status" aria-label="สถานะ">' +
    options(allStates(), '', 'ทุกสถานะ') +
    '</select></div><div class="toolbar"><label class="field"><span>ตั้งแต่วันที่</span><input class="input" id="report-from" type="date"></label><label class="field"><span>ถึงวันที่</span><input class="input" id="report-to" type="date"></label><label class="field grow"><span>รายบุคคล (รหัสนักศึกษา)</span><input class="input wide" id="report-id" placeholder="รหัส 10 หลัก"></label>' +
    button('ค้นหา', 'report-search') +
    '</div><div id="report-warnings"></div><div id="report-stats" class="stats spaced"></div><div id="report-charts"></div><div id="report-res">' +
    skeleton() +
    '</div><div id="report-page" class="pagination"></div><p id="report-updated" class="muted spaced"></p></section><section id="print-report" class="print-only"></section>';
  let items = [],
    reportPage = 1,
    reportRequest = 0,
    reportLoading = false;
  const filter = () => ({
    eventId: $('report-event').value,
    q: $('report-q').value,
    department: $('report-dept').value,
    status: $('report-status').value,
    from: $('report-from').value,
    to: $('report-to').value,
    studentId: $('report-id').value.trim(),
  });
  async function load(page = 1) {
    const request = ++reportRequest;
    reportLoading = true;
    reportPage = page;
    try {
      const d = await A('getReport', { ...filter(), page, limit: 25 });
      if (!valid(seq) || request !== reportRequest) return;
      items = d.items;
      const oldDept = $('report-dept').value;
      $('report-dept').innerHTML = options(
        [...new Set([...depts.items.map((x) => x.department_name), ...d.departments])],
        oldDept,
        'ทุกฝ่าย',
      );
      $('report-warnings').innerHTML =
        (d.legacy
          ? '<div class="notice warning">ข้อมูลสิทธิ์ย้อนหลังไม่ครบหรือสร้างย้อนหลัง โปรดตรวจต้นฉบับก่อนใช้ยอด</div>'
          : '') +
        (attendanceMode
          ? ''
          : '<p class="muted report-scope">ยอดสรุปและยอดฝ่ายคิดจากผู้มีสิทธิ์ทั้งหมดในกิจกรรม/ช่วงวันที่/ฝ่ายที่เลือก ตัวกรองชื่อและสถานะมีผลเฉพาะตาราง' +
            (!$('report-event').value ? ' (นับสิทธิ์เข้าร่วมสะสม คนเดียวอาจถูกนับหลายครั้ง)' : '') +
            '</p>');
      $('report-stats').innerHTML = reportStats(
        attendanceMode ? d.summary : d.progressSummary || d.summary,
        !attendanceMode,
      );
      $('report-charts').innerHTML = attendanceMode
        ? ''
        : '<div class="dashboard-grid spaced"><div><h3>มาแล้ว / ทั้งหมด แยกตามฝ่าย</h3>' +
          chartCounts(d.progressByDepartment || d.byDepartment) +
          '</div><div><h3>มาแล้ว / ทั้งหมด รายกิจกรรม</h3>' +
          chartCounts(d.progressByEvent || d.trend) +
          '</div></div>';
      $('report-res').innerHTML = table(
        ['กิจกรรม', 'รหัส', 'ชื่อ–นามสกุล', 'ฝ่าย', 'เวลา', 'สถานะ', 'เหตุผล', 'จัดการ'],
        items,
        (r, i) =>
          td(r.event_name) +
          td(r.student_id) +
          td(r.full_name) +
          td(r.department) +
          td(r.time) +
          '<td>' +
          badge(r.state) +
          '</td><td class="wrap-cell">' +
          esc(r.reason || '—') +
          '</td><td>' +
          (attendanceMode && mayEdit() ? action('แก้ไข / เพิ่มสถานะ', 'edit', i) : '—') +
          '</td>',
      );
      pager($('report-page'), d, load);
      $('report-updated').textContent = 'ผลลัพธ์ตามตัวกรอง · อัปเดต ' + d.asOf;
    } catch (e) {
      if (valid(seq) && request === reportRequest) {
        $('report-updated').textContent = 'ข้อมูลอาจไม่เป็นปัจจุบัน · ' + e.message;
        if (!items.length) $('report-res').innerHTML = '<p class="notice error">' + esc(e.message) + '</p>';
      }
    } finally {
      if (request === reportRequest) reportLoading = false;
    }
  }
  $('report-search').onclick = () => load();
  $('report-refresh').onclick = () => load(reportPage);
  for (const x of ['report-event', 'report-dept', 'report-status', 'report-from', 'report-to'])
    $(x).onchange = () => load();
  $('report-q').oninput = debounce(() => load());
  const keys = [
      'event_id',
      'event_name',
      'event_date',
      'student_id',
      'full_name',
      'faculty',
      'year',
      'department',
      'time',
      'state',
      'reason',
      'snapshot_source',
    ],
    labels = [
      'Event ID',
      'กิจกรรม',
      'วันที่กิจกรรม',
      'รหัสนักศึกษา',
      'ชื่อ–นามสกุล',
      'คณะ',
      'ชั้นปี',
      'ฝ่าย',
      'เวลา',
      'สถานะ',
      'เหตุผล',
      'ที่มารายชื่อ',
    ];
  $('report-export').onclick = () =>
    busy($('report-export'), async () => {
      const all = await getAll('getReport', filter());
      csvDownload(
        'attendance-report.csv',
        labels,
        all.map((r) => keys.map((k) => r[k])),
      );
    });
  $('report-print').onclick = () =>
    busy($('report-print'), async () => {
      const all = await getAll('getReport', filter()),
        node = $('print-report');
      node.innerHTML =
        '<div class="row"><img id="print-logo" width="55" height="55" alt="โลโก้" hidden><div><h1>รายงานการเข้าร่วมกิจกรรม</h1><p>' +
        esc(siteSettings.organization_name || 'องค์กรนักศึกษา') +
        ' · ' +
        esc(new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })) +
        ' · ' +
        all.length +
        ' สิทธิ์เข้าร่วมสะสม</p></div></div>' +
        ($('report-warnings').querySelector('.warning') ? '<p>ข้อมูลสิทธิ์ย้อนหลังอาจไม่สมบูรณ์</p>' : '') +
        table(labels, all, (r) => keys.map((k) => td(r[k])).join(''));
      await renderImage($('print-logo'), siteSettings.logo);
      W.classList.add('printing');
      window.print();
      W.classList.remove('printing');
    });
  $('report-res').onclick = (e) => {
    const b = e.target.closest('[data-action]');
    if (!b) return;
    const r = items[Number(b.dataset.index)];
    modalForm(
      'แก้ไขสถานะการเช็กชื่อ',
      '<p class="notice span-2">' +
        esc(r.event_name + ' · ' + r.full_name + ' · ' + r.student_id) +
        '</p>' +
        selectField('สถานะ', 'status', allStates(), r.state) +
        textArea('เหตุผลในการแก้ไข (จำเป็น)', 'reason', ''),
      async (v) => {
        if (!v.reason.trim()) throw Error('กรุณาระบุเหตุผล');
        await A('updateAttendanceStatus', {
          eventId: r.event_id,
          studentId: r.student_id,
          status: v.status,
          reason: v.reason, expected_updated_at:r.updated_at||'',
        });
        await load();
      },
    );
  };
  await load();
  // Refresh the selected current-event report without resetting filters or pagination.
  if (!attendanceMode) {
    const tick = () => {
      if (!valid(seq)) return;
      if (!document.hidden && !reportLoading && $('report-event')?.value === events.active && events.active) load(reportPage);
      setTimeout(tick,pollDelay());
    };
    setTimeout(tick,pollDelay());
  }
}
async function departments(seq) {
  const e = await catalog('getEvents');
  if (!valid(seq)) return;
  W.innerHTML =
    pageHead(
      'departments',
      'บริหารโครงสร้างฝ่ายและจำนวนสมาชิก โดยไม่ลบข้อมูลที่เชื่อมโยง',
      mayEdit() ? button('+ เพิ่มฝ่าย', 'new-dept') : '',
    ) +
    '<section class="card"><div class="toolbar"><input class="input search" id="dept-q" placeholder="ค้นหาฝ่าย" aria-label="ค้นหาฝ่าย"><select id="dept-event" aria-label="กิจกรรมสำหรับสถิติ">' +
    options(
      e.items.map((x) => ({ value: x.event_id, label: x.event_name })),
      e.active,
      'ไม่เลือกกิจกรรม',
    ) +
    '</select></div><div id="dept-res">' +
    skeleton() +
    '</div><div id="dept-page" class="pagination"></div></section>';
  let items = [];
  let requestSerial=0;
  async function load(page = 1) {
    const request=++requestSerial;
    const d = await A('getDepartments', { q: $('dept-q').value, eventId: $('dept-event').value, page });
    if(!valid(seq)||request!==requestSerial)return;
    items = d.items;
    $('dept-res').innerHTML =
      (d.legacy ? '<p class="notice warning">สิทธิ์ย้อนหลังอาจไม่ครบ โปรดตรวจสอบทะเบียนต้นฉบับ</p>' : '') +
      table(
        ['ฝ่าย', 'สมาชิกที่ใช้งาน', 'มาแล้ว / ทั้งหมด', 'ยังไม่มา', 'สถานะ', 'จัดการ'],
        items,
        (r, i) =>
          td(r.department_name) +
          td(fmtNum(r.members)) +
          td($('dept-event').value ? r.summary.attended + '/' + r.summary.total : '—') +
          td($('dept-event').value ? r.summary.remaining + ' คน' : '—') +
          '<td>' +
          badge(r.status) +
          '</td><td>' +
          action('ประวัติ', 'history', i) +
          (mayEdit() ? action('สมาชิก', 'members', i) + action('แก้ไข', 'edit', i) : '') +
          '</td>',
      );
    pager($('dept-page'), d, load);
  }
  function edit(r) {
    modalForm(
      r ? 'แก้ไขฝ่าย' : 'เพิ่มฝ่าย',
      field('ชื่อฝ่าย', 'department_name', r?.department_name || '', 'text', 'required') +
        selectField(
          'สถานะ',
          'status',
          [
            { value: 'active', label: 'ใช้งาน' },
            { value: 'inactive', label: 'ระงับ' },
          ],
          r?.status || 'active',
        ),
      async (v) => {
        if(r){v.department_id=r.department_id;v.expected_updated_at=r.updated_at;}
        try {
          await A('saveDepartment', v);
        } catch (e) {
          if (e.code !== 'SIMILAR' || !confirm(e.message)) throw e;
          await A('saveDepartment', { ...v, confirmSimilar: true });
        }
        await load();
      },
      'การระงับฝ่ายจะไม่ลบสมาชิกหรือรายงานเดิม',
    );
  }
  $('dept-q').oninput = debounce(() => load().catch((x) => toast(x.message, 'error')));
  $('dept-event').onchange = () => load().catch((x) => toast(x.message, 'error'));
  if ($('new-dept')) $('new-dept').onclick = () => edit(null);
  $('dept-res').onclick = (n) => {
    const b = n.target.closest('[data-action]');
    if (!b) return;
    const r = items[Number(b.dataset.index)];
    if (b.dataset.action === 'edit') edit(r);
    else drill(b.dataset.action === 'members' ? 'students' : 'reports', r.department_name);
  };
  await load();
}
async function announcements(seq) {
  W.innerHTML =
    pageHead(
      'announcements',
      'ตั้งช่วงเวลาการแสดงข่าวสารบนหน้าเช็กชื่อ',
      mayEdit() ? button('+ สร้างประกาศ', 'new-ann') : '',
    ) +
    '<section class="card"><div class="toolbar"><input class="input search" id="ann-q" placeholder="ค้นหาประกาศ" aria-label="ค้นหาประกาศ"></div><div id="ann-res">' +
    skeleton() +
    '</div><div id="ann-page" class="pagination"></div></section>';
  let items = [];
  let requestSerial=0;
  async function load(page = 1) {
    const request=++requestSerial;
    const d = await A('getAnnouncements', { q: $('ann-q').value, page });
    if(!valid(seq)||request!==requestSerial)return;
    items = d.items;
    $('ann-res').innerHTML = table(
      ['หัวข้อ', 'เริ่มแสดง', 'สิ้นสุด', 'สถานะ', 'จัดการ'],
      items,
      (a, i) =>
        td(a.title) +
        td(a.start_at) +
        td(a.end_at) +
        '<td>' +
        badge(a.status) +
        '</td><td>' +
        (mayEdit() ? action('แก้ไข', 'edit', i) : '—') +
        '</td>',
    );
    pager($('ann-page'), d, load);
  }
  function edit(r) {
    modalForm(
      r ? 'แก้ไขประกาศ' : 'สร้างประกาศ',
      field('หัวข้อ', 'title', r?.title || '', 'text', 'required') +
        selectField(
          'สถานะ',
          'status',
          [
            { value: 'active', label: 'เปิดเผย' },
            { value: 'inactive', label: 'ซ่อน' },
          ],
          r?.status || 'active',
        ) +
        textArea('เนื้อหา', 'body', r?.body || '') +
        field('เริ่มแสดง', 'start_at', r?.start_at?.replace(' ', 'T') || '', 'datetime-local') +
        field('สิ้นสุด', 'end_at', r?.end_at?.replace(' ', 'T') || '', 'datetime-local') +
        imageField('ภาพประกอบ', 'image', r?.image),
      async (v) => {
        if (r) v.announcement_id = r.announcement_id;
        await A('saveAnnouncement', v);
        await load();
      },
    );
  }
  if ($('new-ann')) $('new-ann').onclick = () => edit(null);
  $('ann-q').oninput = debounce(() => load().catch((e) => toast(e.message, 'error')));
  $('ann-res').onclick = (e) => {
    const b = e.target.closest('[data-action]');
    if (b) edit(items[Number(b.dataset.index)]);
  };
  await load();
}
async function settingsView(seq) {
  const d = await A('getSettings');
  if (!valid(seq)) return;
  const bool = [
    { value: 'true', label: 'เปิด' },
    { value: 'false', label: 'ปิด' },
  ];
  W.innerHTML =
    pageHead('settings', 'ปรับข้อมูลองค์กร รูปภาพ ธีม และการเปิดเผยข้อมูลสาธารณะ') +
    '<section class="card"><form id="settings-form" class="stack"><div class="form-grid">' +
    field('ชื่อเว็บไซต์', 'site_name', d.site_name, 'text', 'required') +
    field('ชื่อองค์กร', 'organization_name', d.organization_name, 'text', 'required') +
    field('สีหลัก', 'primary_color', d.primary_color, 'color') +
    field('สีรอง', 'secondary_color', d.secondary_color, 'color') +
    textArea('ข้อความต้อนรับ', 'welcome_text', d.welcome_text) +
    textArea('ข้อมูลติดต่อ', 'contact', d.contact) +
    field('ข้อความท้ายเว็บ', 'footer', d.footer) +
    field('สถานะเพิ่มเติม คั่นด้วย |', 'extra_states', d.extra_states) +
    selectField('รับเช็กชื่อ', 'checkin_enabled', bool, d.checkin_enabled) +
    selectField('เผยแพร่จำนวนแยกฝ่ายบนจอ', 'live_groups', bool, d.live_groups) +
    field('ช่วงอัปเดตอัตโนมัติ (15–60 วินาที)', 'poll_seconds',d.poll_seconds||'20','number','required min=15 max=60') +
    selectField('Dark Mode', 'dark_mode', bool, d.dark_mode) +
    selectField('การใช้ PIN กิจกรรม', 'pin_enabled', bool, d.pin_enabled) +
    selectField(
      'หน้ารายชื่อสาธารณะ',
      'public_list',
      [
        { value: 'off', label: 'ปิดการแสดง' },
        { value: 'count', label: 'แสดงเฉพาะจำนวน' },
        { value: 'names', label: 'ชื่อแบบย่อและฝ่าย' },
      ],
      d.public_list,
    ) +
    imageField('โลโก้องค์กร', 'logo', d.logo) +
    imageField('ภาพปก', 'cover', d.cover) +
    imageField('พื้นหลัง', 'background', d.background) +
    '</div><div class="notice">ค่าเริ่มต้นแสดงเฉพาะจำนวนผู้เข้าร่วม ไม่เผยรหัสหรือรูปนักศึกษา ผู้ดูแลควรได้รับอนุญาตก่อนเปิดแสดงรายชื่อ</div>' +
    (isSuper()
      ? '<button id="save-settings" class="btn">บันทึกการตั้งค่า</button>'
      : '<p class="notice">เฉพาะ SUPER_ADMIN ที่แก้ไขการตั้งค่าได้</p>') +
    '</form></section>';
  const form = $('settings-form');
  wireImages(form);
  if (!isSuper()) {
    form.querySelectorAll('input,select,textarea,button').forEach((x) => (x.disabled = true));
    return;
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    busy($('save-settings'), async () => {
      let values = data(form);
      await collectImages(form, values);
      const updated = await A('saveSettings', values);
      applySettings(updated);
      toast('บันทึกการตั้งค่าแล้ว', 'success');
      await navigate('settings');
    });
  };
}
async function admins(seq) {
  if (!isSuper()) throw Error('ไม่มีสิทธิ์');
  W.innerHTML =
    pageHead(
      'admins',
      'สร้างบัญชี กำหนดสิทธิ์ ระงับ และรีเซ็ตรหัสผ่าน',
      button('+ เพิ่มผู้ดูแล', 'new-admin'),
    ) +
    '<section class="card"><div class="toolbar"><input class="input search" id="admin-q" placeholder="ค้นหาบัญชี" aria-label="ค้นหาผู้ดูแล"></div><div id="admins-res">' +
    skeleton() +
    '</div><div id="admin-page" class="pagination"></div></section>';
  let items = [];
  let requestSerial=0;
  async function load(page = 1) {
    const request=++requestSerial;
    const d = await A('getAdmins', { page, q: $('admin-q').value });
    if(!valid(seq)||request!==requestSerial)return;
    items = d.items;
    $('admins-res').innerHTML = table(
      ['บัญชี', 'ชื่อ', 'สิทธิ์', 'สถานะ', 'จัดการ'],
      items,
      (a, i) =>
        td(a.username) +
        td(a.display_name) +
        td(a.role) +
        '<td>' +
        badge(a.status) +
        '</td><td>' +
        action('แก้ไข', 'edit', i) +
        action('ยกเลิกเซสชัน', 'revoke', i) +
        '</td>',
    );
    pager($('admin-page'), d, load);
  }
  function edit(a) {
    modalForm(
      a ? 'แก้ไขผู้ดูแล' : 'เพิ่มผู้ดูแล',
      field('ชื่อบัญชี', 'username', a?.username || '', 'text', 'required pattern="[a-zA-Z0-9_.\\-]{3,50}"') +
        field('ชื่อแสดงผล', 'display_name', a?.display_name || '', 'text', 'required') +
        selectField(
          'ระดับสิทธิ์',
          'role',
          ['SUPER_ADMIN', 'ADMIN', 'REGISTRATION_STAFF', 'VIEWER'],
          a?.role || 'VIEWER',
        ) +
        selectField(
          'ทีมทะเบียนแก้สถานะได้',
          'can_correct',
          [
            { value: 'false', label: 'ไม่ได้' },
            { value: 'true', label: 'ได้' },
          ],
          String(!!a?.can_correct),
        ) +
        selectField(
          'สถานะ',
          'status',
          [
            { value: 'active', label: 'ใช้งาน' },
            { value: 'inactive', label: 'ระงับ' },
          ],
          a?.status || 'active',
        ) +
        field(
          a ? 'รหัสผ่านใหม่ (เว้นว่างเพื่อคงเดิม)' : 'รหัสผ่านอย่างน้อย 16 ตัว',
          'password',
          '',
          'password',
          'minlength="16" autocomplete="new-password" ' + (a ? '' : 'required'),
        ),
      async (v) => {
        if(a){v.admin_id=a.admin_id;v.expected_updated_at=a.updated_at;}
        await A('saveAdmin', v);
        await load();
      },
    );
  }
  $('new-admin').onclick = () => edit(null);
  $('admin-q').oninput = debounce(() => load().catch((e) => toast(e.message, 'error')));
  $('admins-res').onclick = (e) => {
    const b = e.target.closest('[data-action]');
    if (!b) return;
    const a = items[Number(b.dataset.index)];
    if (b.dataset.action === 'edit') edit(a);
    else if (confirm('ออกจากระบบทุกเครื่องของ ' + a.username + '?'))
      busy(b, async () => {
        await A('revokeAdmin', { admin_id: a.admin_id });
        if (a.admin_id === user.admin_id) leave();
        else toast('ยกเลิกแล้ว');
      });
  };
  await load();
}
async function auditView(seq) {
  W.innerHTML =
    pageHead('audit', 'บันทึกผู้ดำเนินการ การเปลี่ยนแปลง และเหตุผล') +
    '<section class="card"><div class="toolbar"><input class="input search" id="audit-q" placeholder="ค้นหาการดำเนินการ" aria-label="ค้นหาประวัติ"></div><div id="audit-res">' +
    skeleton() +
    '</div><div id="audit-page" class="pagination"></div></section>';
  let items = [];
  let requestSerial=0;
  async function load(page = 1) {
    const request=++requestSerial;
    const d = await A('getAuditLogs', { page, q: $('audit-q').value });
    if(!valid(seq)||request!==requestSerial)return;
    items = d.items;
    $('audit-res').innerHTML = table(
      ['เวลา', 'ผู้ดำเนินการ', 'คำสั่ง', 'รายการ', 'เหตุผล', 'รายละเอียด'],
      items,
      (a, i) =>
        td(a.timestamp) +
        td(a.admin_id) +
        td(a.action) +
        td(a.target_id) +
        '<td class="wrap-cell">' +
        esc(a.reason || '—') +
        '</td><td>' +
        action('ดูการเปลี่ยนแปลง', 'view', i) +
        '</td>',
    );
    pager($('audit-page'), d, load);
  }
  $('audit-q').oninput = debounce(() => load().catch((e) => toast(e.message, 'error')));
  $('audit-res').onclick = (e) => {
    const b = e.target.closest('[data-action]');
    if (!b) return;
    const a = items[Number(b.dataset.index)];
    showModal(
      'รายละเอียด Audit Log',
      '<dl class="pairs">' +
        [
          ['เวลา', a.timestamp],
          ['ผู้ดำเนินการ', a.admin_id],
          ['คำสั่ง', a.action],
          ['รายการ', a.target_id],
          ['เหตุผล', a.reason],
        ]
          .map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v || '—') + '</dd>')
          .join('') +
        '</dl><h3>ค่าเดิม</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere">' +
        esc(a.old_value) +
        '</pre><h3>ค่าใหม่</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere">' +
        esc(a.new_value) +
        '</pre>',
    );
  };
  await load();
}
const views = {
  health: healthView,
  dashboard,
  events,
  students,
  attendance: (s) => reportsView(s, true),
  departments,
  reports: (s) => reportsView(s, false),
  announcements,
  settings: settingsView,
  admins,
  audit: auditView,
};
api('getActiveEvent', {}, { retry: false })
  .then((d) => applySettings(d.settings))
  .catch(() => {});
if (sessionToken)
  A('sessionInfo')
    .then(enter)
    .catch(() => leave());
async function topLoop(){if(!document.hidden&&section!=='dashboard')await loadTop();setTimeout(topLoop,pollDelay());}
setTimeout(topLoop,pollDelay());
