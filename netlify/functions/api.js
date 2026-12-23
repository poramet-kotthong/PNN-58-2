'use strict';
const { credentials } = require('../credentials');
const { version, build, gas } = require('../release.json');
const ACTIONS = new Set(
  'health getDisplay revokeAdmin getActiveEvent getAttendees getStudentById saveAttendance getImage login sessionInfo logout changePassword getDashboard getEvents getStudents getDepartments getReport getLiveRoster getAuditLogs getSettings getAnnouncements getPrivateImage saveEvent copyEvent selectEvent openEvent closeEvent archiveEvent saveStudent importStudents bulkStudents saveDepartment updateAttendanceStatus saveAnnouncement uploadImage saveSettings getAdmins saveAdmin'.split(
    ' ',
  ),
);
const STATUS = {
  AUTH: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  RATE_LIMIT: 429,
  CONFLICT: 409,
  VALIDATION: 400,
  INTERNAL: 500,
  BUSY: 503,
};
const headers = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};
function reply(status, data) {
  return { statusCode: status, headers, body: JSON.stringify(data) };
}
function err(status, errorCode, message) {
  return reply(status, {
    success: false,
    message,
    data: null,
    errorCode,
    timestamp: new Date().toISOString(),
  });
}
exports.handler = async function (event) {
  if (event.httpMethod === 'GET' && event.path?.endsWith('/health'))
    event = {
      ...event,
      headers: { 'x-pnn-client': '3' },
      httpMethod: 'POST',
      body: JSON.stringify({ action: 'pnn3', command: 'health', version, build }),
    };
  if (event.httpMethod !== 'POST') return err(405, 'METHOD', 'รองรับ POST เท่านั้น');
  if (!event.body || event.isBase64Encoded || Buffer.byteLength(event.body, 'utf8') > 1000000)
    return err(413, 'VALIDATION', 'คำขอมีขนาดใหญ่เกินกำหนด');
  if (!process.env.GAS_URL || !process.env.API_KEY)
    return err(503, 'NOT_CONFIGURED', 'ยังไม่ได้ตั้งค่าการเชื่อมต่อเซิร์ฟเวอร์');
  let body;
  try {
    body = JSON.parse(event.body);
  } catch {
    return err(400, 'VALIDATION', 'JSON ไม่ถูกต้อง');
  }
  if (body?.action === 'pnn3') body.action = body.command;
  else if (body?.version) return err(409, 'VERSION', 'โหลดระบบใหม่อีกครั้ง');
  if (
    !body ||
    !ACTIONS.has(body.action) ||
    (body.data && (typeof body.data !== 'object' || Array.isArray(body.data)))
  )
    return err(400, 'VALIDATION', 'คำสั่งไม่ถูกต้อง');
  if (body.version !== version || body.build !== build)
    return err(409, 'VERSION', 'กรุณาโหลดหน้าใหม่และตรวจสอบเวอร์ชัน Netlify');
  if (
    event.headers?.['x-pnn-client'] !== '3' ||
    (event.headers?.['sec-fetch-site'] && event.headers['sec-fetch-site'] !== 'same-origin')
  )
    return err(403, 'FORBIDDEN', 'กรุณาใช้หน้าเว็บของระบบ');
  const token =
    (event.headers.cookie || '').match(/(?:^|; *)__Host-pnn=([a-f0-9-]{40,150})(?:;|$)/i)?.[1] || '';
  let url;
  try {
    url = new URL(process.env.GAS_URL);
    if (url.protocol !== 'https:' || url.hostname !== 'script.google.com' || !url.pathname.endsWith('/exec'))
      throw Error();
  } catch {
    return err(503, 'NOT_CONFIGURED', 'GAS_URL ต้องเป็น URL /exec ของ Apps Script');
  }
  const ip = event.headers?.['x-nf-client-connection-ip'] || 'unknown';
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'v3',
        version,
        gas,
        command: body.action,
        data: await credentials(body.action, body.data || {}),
        token,
        key: process.env.API_KEY,
        ip,
      }),
      signal: AbortSignal.timeout(24000),
      redirect: 'follow',
    });
    if (!r.ok) return err(502, 'UPSTREAM', 'เซิร์ฟเวอร์ฐานข้อมูลไม่ตอบสนอง');
    let j;
    try {
      j = await r.json();
    } catch {
      return err(502, 'UPSTREAM', 'Apps Script ส่งข้อมูลไม่ถูกต้อง ตรวจสอบการ Deploy');
    }
    if (j?.version !== version || j?.gas !== gas)
      return err(409, 'VERSION', 'กรุณาเผยแพร่ Apps Script เวอร์ชันเดียวกับ Netlify แล้วโหลดใหม่');
    if (body.action === 'health' && j.success) Object.assign(j.data, { build, proxy: version });
    if (typeof j.success !== 'boolean' || typeof j.message !== 'string' || typeof j.timestamp !== 'string')
      return err(502, 'UPSTREAM', 'รูปแบบ API จาก Apps Script ไม่ตรงกัน');
    let cookie;
    if (j.success && body.action === 'login') {
      cookie = j.data.token;
      j.data.token = 'signed-in';
    } else if (
      (j.success && ['logout', 'changePassword'].includes(body.action)) ||
      (j.errorCode === 'AUTH' && body.action !== 'changePassword')
    )
      cookie = '';
    const response = reply(j.success ? 200 : STATUS[j.errorCode] || 400, {
      proxyVersion: version,
      success: j.success,
      message: j.message,
      data: j.success ? j.data : null,
      errorCode: j.errorCode || null,
      timestamp: j.timestamp,
    });
    if (cookie !== undefined)
      response.headers = {
        ...headers,
        'Set-Cookie':
          '__Host-pnn=' +
          cookie +
          '; Path=/; Max-Age=' +
          (cookie ? 21600 : 0) +
          '; Secure; HttpOnly; SameSite=Strict',
      };
    return response;
  } catch (e) {
    return err(502, 'OFFLINE', 'ไม่สามารถเชื่อมต่อ Apps Script ได้ กรุณาลองอีกครั้ง');
  }
};
