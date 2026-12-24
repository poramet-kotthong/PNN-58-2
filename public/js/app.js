'use strict';
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const stateText = {
  WAITING: 'รอเปิดระบบ',
  OPEN: 'เปิดรับเช็กชื่อ',
  LATE: 'เปิดรับช่วงมาสาย',
  CLOSED: 'ปิดรับเช็กชื่อ',
  NO_EVENT: 'ยังไม่มีกิจกรรม',
  OFFLINE: 'ไม่ได้เชื่อมต่อเซิร์ฟเวอร์',
};
const attendanceStates = ['มา', 'มาสาย', 'ขาด', 'ลา', 'ยังไม่เช็กชื่อ'];
const readActions = new Set(
  'getActiveEvent getDisplay getAttendees getImage sessionInfo getDashboard getEvents getStudents getDepartments getReport getLiveRoster getAuditLogs getSettings getAnnouncements getPrivateImage getAdmins health diagnostics'.split(
    ' ',
  ),
);
let toastTimer,
  siteSettings = {},
  serverOffset = 0;
let sessionToken = sessionStorage.getItem('pnn4_active') || '';
function setToken(t) {
  sessionToken = t || '';
  if (t) sessionStorage.setItem('pnn4_active', t);
  else sessionStorage.removeItem('pnn4_active');
}
class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}
const inFlight = new Map();
function api(action,data={},options={}) {
  if(!readActions.has(action)) return requestApi(action,data,options);
  const key=JSON.stringify([action,data,!!options.admin,sessionToken]);
  if(inFlight.has(key)) return inFlight.get(key);
  const request=requestApi(action,data,options).finally(()=>inFlight.delete(key));
  inFlight.set(key,request);return request;
}
function pollDelay(failures=0) {
  return Math.min(120000,Math.max(15,Math.min(60,Number(siteSettings.poll_seconds)||20))*1000*2**failures);
}
async function requestApi(action, data = {}, options = {}) {
  const retry = readActions.has(action) && options.retry !== false ? 1 : 0;
  for (let i = 0; ; i++) {
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 28000);
    try {
      const response = await fetch('/.netlify/functions/api', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PNN-Client': '4' },
        body: JSON.stringify({ action: 'pnn4', command: action, data, ...RELEASE }),
        signal: controller.signal,
        cache: 'no-store',
      });
      let result;
      try {
        result = await response.json();
      } catch {
        throw new ApiError('รูปแบบข้อมูลจากเซิร์ฟเวอร์ไม่ถูกต้อง', 'OFFLINE');
      }
      if (!result.proxyVersion && (response.ok || result.message === 'คำสั่งไม่ถูกต้อง'))
        result = { success: false, errorCode: 'VERSION', message: 'อัปเดต Netlify Function เป็นรุ่น 4.0' };
      if (result.errorCode === 'VERSION' || result.errorCode === 'SCHEMA') {
        let n = $('compat');
        if (!n) {
          n = document.createElement('div');
          n.id = 'compat';
          n.className = 'notice error';
          n.role = 'alert';
          document.body.prepend(n);
        }
        n.textContent =
          result.message + ' · โหลดหน้าใหม่ หากยังพบปัญหาให้ผู้ดูแลตรวจสอบ Deployment และ Schema';
      }
      if (!result.success)
        throw new ApiError(result.message || 'เกิดข้อผิดพลาด', result.errorCode || 'ERROR');
      return result.data;
    } catch (e) {
      const x =
        e instanceof ApiError
          ? e
          : new ApiError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ต', 'OFFLINE');
      if (i < retry && ['OFFLINE', 'UPSTREAM', 'BUSY', 'TIMEOUT'].includes(x.code)) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      if (options.admin && x.code === 'AUTH' && action !== 'changePassword') {
        setToken('');
        window.dispatchEvent(new Event('pnn-auth-expired'));
      }
      throw x;
    } finally {
      clearTimeout(timer);
    }
  }
}
const adminApi = (a, d) => api(a, d, { admin: true });
function toast(message, kind = '') {
  let t = $('toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    t.setAttribute('role', 'status');
    document.body.append(t);
  }
  t.className = 'toast ' + kind;
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 4600);
}
async function busy(btn, fn) {
  if (btn?.disabled) return;
  let text = btn?.textContent;
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'กำลังดำเนินการ…';
  }
  try {
    return await fn();
  } catch (e) {
    toast(e.message, 'error');
    return null;
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = text;
    }
  }
}
function badge(s) {
  return (
    '<span class="badge ' +
    esc(String(s).replaceAll(' ', '-')) +
    '">' +
    esc(stateText[s] || { active: 'ใช้งาน', inactive: 'ระงับ' }[s] || s) +
    '</span>'
  );
}
const fmtNum = (n) => Number(n || 0).toLocaleString('th-TH');
function fmtDate(v) {
  if (!v) return '—';
  const d = new Date(v.slice(0, 10) + 'T00:00:00+07:00');
  return isNaN(d)
    ? String(v)
    : new Intl.DateTimeFormat('th-TH', { dateStyle: 'long', timeZone: 'Asia/Bangkok' }).format(d);
}
function clock() {
  return new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(Date.now() + serverOffset);
}
function countdown(e, state) {
  if (!e || !['WAITING', 'OPEN', 'LATE'].includes(state)) return '—';
  let end = new Date(
    e.event_date + 'T' + (state === 'WAITING' ? e.start_time : e.end_time) + ':00+07:00',
  ).getTime();
  let sec = Math.max(0, Math.floor((end - Date.now() - serverOffset) / 1000));
  let h = Math.floor(sec / 3600),
    m = Math.floor((sec % 3600) / 60);
  return [h, m, sec % 60].map((n) => String(n).padStart(2, '0')).join(':');
}
function normalId(v) {
  let d = String(v).replace(/\D/g, '').slice(0, 10);
  return d.length > 9 ? d.slice(0, 9) + '-' + d.slice(9) : d;
}
function statsCard(label, value, cls = '') {
  return (
    '<div class="stat"><small>' +
    esc(label) +
    '</small><b class="' +
    esc(cls) +
    '">' +
    esc(value) +
    '</b></div>'
  );
}
function table(headers, items, fn) {
  return (
    '<div class="table-wrap"><table><thead><tr>' +
    headers.map((h) => '<th scope="col">' + esc(h) + '</th>').join('') +
    '</tr></thead><tbody>' +
    (items.length
      ? items.map((r, i) => '<tr>' + fn(r, i) + '</tr>').join('')
      : '<tr><td class="empty" colspan="' + headers.length + '">ไม่พบข้อมูล</td></tr>') +
    '</tbody></table></div>'
  );
}
function td(v) {
  return '<td>' + esc(v == null || v === '' ? '—' : v) + '</td>';
}
function options(arr, selected = '', blank = '') {
  return (
    (blank ? '<option value="">' + esc(blank) + '</option>' : '') +
    arr
      .map((x) => {
        let v = typeof x === 'object' ? x.value : x,
          t = typeof x === 'object' ? x.label : x;
        return (
          '<option value="' +
          esc(v) +
          '" ' +
          (String(v) === String(selected) ? 'selected' : '') +
          '>' +
          esc(t) +
          '</option>'
        );
      })
      .join('')
  );
}
function pager(container, res, fn) {
  const total = Math.max(1, Math.ceil(res.total / (res.limit || 25)));
  container.innerHTML =
    '<button class="btn secondary small" ' +
    (res.page <= 1 ? 'disabled' : '') +
    ' data-page="' +
    (res.page - 1) +
    '">ก่อนหน้า</button><span>หน้า ' +
    res.page +
    ' / ' +
    total +
    ' · ' +
    fmtNum(res.total) +
    ' รายการ</span><button class="btn secondary small" ' +
    (res.page >= total ? 'disabled' : '') +
    ' data-page="' +
    (res.page + 1) +
    '">ถัดไป</button>';
  container.onclick = (e) => {
    const b = e.target.closest('[data-page]');
    if (b && !b.disabled) fn(Number(b.dataset.page));
  };
}
function debounce(fn, ms = 300) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}
function csvCell(value) {
  let s = String(value ?? '');
  if (/^[\s]*[=+\-@]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
function csvDownload(name, headers, rows) {
  download(
    name,
    '\ufeff' + [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n'),
    'text/csv;charset=utf-8',
  );
}
function download(name, data, type) {
  let url = URL.createObjectURL(new Blob([data], { type })),
    a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function parseCSV(input) {
  const text = input.replace(/^\ufeff/, ''),
    rows = [];
  let row = [],
    field = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === ',' && !quoted) {
      row.push(field);
      field = '';
    } else if ((c === '\r' || c === '\n') && !quoted) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (quoted) throw new Error('เครื่องหมายอัญประกาศใน CSV ไม่ครบ');
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some(Boolean));
}
function skeleton() {
  return '<div class="skeleton" style="width:45%"></div><div class="skeleton"></div><div class="skeleton" style="width:80%"></div><div class="skeleton"></div>';
}
const imgCache = new Map();
async function imageSource(ref, priv = false) {
  if (!ref) return '';
  if (/^https:\/\//.test(ref)) return ref;
  if (!/^img:/.test(ref)) return '';
  let key = String(priv) + ref;
  if (!imgCache.has(key)) {
    const pending = api(priv ? 'getPrivateImage' : 'getImage', { ref }, { admin: priv })
      .then((d) => 'data:' + d.mime + ';base64,' + d.base64)
      .catch(() => {
        imgCache.delete(key);
        return '';
      });
    imgCache.set(key, pending);
  }
  return imgCache.get(key);
}
async function renderImage(img, ref, priv = false) {
  if (!img) return;
  if (img.dataset.ref === String(ref || '') && !img.hidden) return;
  img.dataset.ref = String(ref || '');
  img.hidden = true;
  if (!ref) {
    img.removeAttribute('src');
    return;
  }
  const src = await imageSource(ref, priv);
  if (img.dataset.ref !== ref) return;
  img.onerror = () => {
    img.hidden = true;
  };
  if (src) {
    img.src = src;
    img.hidden = false;
  }
}
function themeToggle() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('pnn_theme', next);
  document.documentElement.dataset.theme = next;
}
function applySettings(settings) {
  if(!settings) return;
  siteSettings = settings;
  document.querySelectorAll('[data-footer]').forEach((e) => (e.textContent = settings.footer || ''));
  document
    .querySelectorAll('[data-site-name]')
    .forEach((e) => (e.textContent = settings.site_name || 'PNN Attendance System 4.0'));
  document
    .querySelectorAll('[data-org]')
    .forEach((e) => (e.textContent = settings.organization_name || 'องค์กรนักศึกษา'));
  for (const [k, varName] of [
    ['primary_color', '--primary'],
    ['secondary_color', '--secondary'],
  ])
    if (/^#[\da-f]{6}$/i.test(settings[k] || ''))
      document.documentElement.style.setProperty(varName, settings[k]);
  document.querySelectorAll('[data-logo]').forEach((img) => renderImage(img, settings.logo));
  document
    .querySelectorAll('[data-theme-toggle]')
    .forEach((b) => (b.hidden = settings.dark_mode === 'false'));
  if (settings.dark_mode === 'false') document.documentElement.dataset.theme = 'light';
  if (document.body.dataset.public === 'true' && !settings.background)
    document.body.style.removeProperty('background-image');
  if (settings.background && document.body.dataset.public === 'true')
    imageSource(settings.background).then((src) => {
      if (src && siteSettings.background === settings.background)
        document.body.style.backgroundImage =
          'linear-gradient(var(--bg),transparent),url("' + src.replaceAll('"', '%22') + '")';
    });
}
document.documentElement.dataset.theme = localStorage.getItem('pnn_theme') === 'dark' ? 'dark' : 'light';
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-theme-toggle]')) themeToggle();
});
