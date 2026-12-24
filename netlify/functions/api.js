'use strict';
const { credentials } = require('../credentials');
const { version, build, gas } = require('../release.json');
const ACTIONS = new Set(
  'health getDisplay revokeAdmin getActiveEvent getAttendees getStudentById saveAttendance getImage login sessionInfo logout changePassword getDashboard getEvents getStudents getDepartments getReport getLiveRoster getAuditLogs getSettings getAnnouncements getPrivateImage saveEvent copyEvent selectEvent openEvent closeEvent archiveEvent saveStudent importStudents bulkStudents saveDepartment updateAttendanceStatus saveAnnouncement uploadImage saveSettings diagnostics createBackup getAdmins saveAdmin'.split(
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
    error: {code:errorCode,message},
    proxyVersion:version,
    timestamp: new Date().toISOString(),
  });
}
exports.handler = async function (event) {
  if (event.httpMethod === 'GET' && event.path?.endsWith('/health'))
    event = {
      ...event,
      headers: { 'x-pnn-client': '4' },
      httpMethod: 'POST',
      body: JSON.stringify({ action: 'pnn4', command: 'health', version, build }),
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
  if (body?.action === 'pnn4') body.action = body.command;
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
    event.headers?.['x-pnn-client'] !== '4' ||
    (event.headers?.['sec-fetch-site'] && event.headers['sec-fetch-site'] !== 'same-origin')
  )
    return err(403, 'FORBIDDEN', 'กรุณาใช้หน้าเว็บของระบบ');
  const token =
    (event.headers.cookie || '').match(/(?:^|; *)__Host-pnn4=([a-f0-9-]{40,150})(?:;|$)/i)?.[1] || '';
  let url;
  try {
    url = new URL(process.env.GAS_URL);
    if (url.protocol !== 'https:' || url.hostname !== 'script.google.com' || url.username || url.password || url.search || url.hash || !/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url.pathname))
      throw Error();
  } catch {
    return err(503, 'NOT_CONFIGURED', 'GAS_URL ต้องเป็น URL /exec ของ Apps Script');
  }
  const ip = event.headers?.['x-nf-client-connection-ip'] || 'unknown';
  try {
    const signal=AbortSignal.timeout(24000);
    let r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'v4',
        version,
        gas,
        command: body.action,
        data: await credentials(body.action, body.data || {}),
        token,
        key: process.env.API_KEY,
        ip,
      }),
      signal,
      redirect: 'manual',
    });
    // GAS ContentService returns an HTTPS redirect to a one-time response URL.
    // Never forward the request body, secret or session token to a redirect target.
    if ([301,302,303].includes(r.status)) {
      const next=new URL(r.headers.get('location'),url);
      if(next.protocol!=='https:' || next.hostname!=='script.googleusercontent.com'||next.username||next.password)
        return err(502,'UPSTREAM','ปลายทาง Redirect ไม่ถูกต้อง');
      r=await fetch(next,{method:'GET',signal,redirect:'error'});
    }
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
      error: j.success?null:{code:j.errorCode||'INTERNAL',message:j.message},
      timestamp: j.timestamp,
    });
    if (cookie !== undefined)
      response.headers = {
        ...headers,
        'Set-Cookie':
          '__Host-pnn4=' +
          cookie +
          '; Path=/; Max-Age=' +
          (cookie ? 21600 : 0) +
          '; Secure; HttpOnly; SameSite=Strict',
      };
    return response;
  } catch (e) {
    if(e?.name==='TimeoutError'||e?.name==='AbortError') return err(504,'TIMEOUT','ฐานข้อมูลตอบกลับช้า กรุณาลองใหม่');
    return err(502, 'OFFLINE', 'ไม่สามารถเชื่อมต่อ Apps Script ได้ กรุณาลองอีกครั้ง');
  }
};
