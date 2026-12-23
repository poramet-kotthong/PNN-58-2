# API รุ่น 3

เว็บใช้ POST /.netlify/functions/api หรือ /api ที่ rewrite ไป Function เดียวกัน รูปแบบคำสั่ง JSON มี action เป็น pnn3, command เป็นชื่อในตาราง, data เป็น object, version และ build จาก public/release.js ส่ง Content-Type application/json และ X-PNN-Client ค่า 3 ด้วย HTTPS จาก origin เดียวกัน ใช้ฟังก์ชัน api หรือ adminApi ใน public/app.js เพื่อตั้งค่าให้ตรงกัน

ตรวจ GET /api/health หรือ POST คำสั่ง health ในกรณีตรวจเส้นทาง การใช้งานปกติตรวจเวอร์ชันทั้งก่อนเรียก Function และก่อนทำงานใน Apps Script เส้นทางภายในใช้คำสั่ง v3 ควบคู่กับค่า GAS build API_KEY และ session token ที่ฝั่งเซิร์ฟเวอร์เท่านั้น

| ระดับต่ำสุดหรือกลุ่ม | คำสั่ง | ข้อมูลหลัก |
|---|---|---|
| สาธารณะ | health, getActiveEvent, getDisplay | ใช้ object ว่าง ดูสถานะ การตั้งค่าที่เปิดเผย และยอดรวมตามสิทธิ์ |
| สาธารณะ | getAttendees, getImage | q, department, status, page, limit หรือ ref ที่กำลังเผยแพร่ |
| สาธารณะ | getStudentById | eventId, studentId คืนชื่อย่อและ ticket อายุ 180 วินาที |
| สาธารณะ | saveAttendance | eventId, studentId, ticket, pin ตามกิจกรรม คืน reference, date, time, status, duplicate |
| สาธารณะ | login | username, password รับคุกกี้ __Host-pnn แบบ Secure, HttpOnly, SameSite Strict อายุ 6 ชั่วโมง token ใน JSON ของเว็บเป็นเพียงเครื่องหมาย signed-in |
| ทุกบัญชี | sessionInfo, logout, changePassword | สองคำสั่งแรกใช้ object ว่าง เปลี่ยนรหัสด้วย oldPassword, newPassword และยกเลิก Session ทั้งหมดของบัญชี |
| ทุกบัญชี | getEvents, getLiveRoster | archived ค่า all เพื่อรวมคลัง หรือ eventId เพื่อเลือกทะเบียน กรณีไม่เลือกติดตามกิจกรรมหลัก |
| VIEWER, ADMIN, SUPER_ADMIN | getDashboard, getDepartments, getReport | eventId, q, department, studentId, status, from, to ตามหน้าที่ กรณีไม่ระบุ eventId ใน getReport รวมทุกกิจกรรม |
| ADMIN และ SUPER_ADMIN | getStudents, saveStudent, importStudents, bulkStudents | ฟิลด์ Students, overwrite และ expected_updated_at เมื่อแก้, rows กับ preview สำหรับนำเข้า, ids กับ status สำหรับชุด |
| ADMIN และ SUPER_ADMIN | saveDepartment, saveEvent | ฟิลด์ตาม Schema, confirmSimilar หลังผู้ใช้ยืนยันชื่อ, eligible_departments เป็น array และ pinAction เป็น keep/set/remove |
| ADMIN และ SUPER_ADMIN | selectEvent, openEvent, closeEvent, copyEvent, archiveEvent | eventId การคัดลอกไม่คัดลอก PIN หรือทะเบียน |
| ADMIN, SUPER_ADMIN และทะเบียนที่มี can_correct | updateAttendanceStatus | eventId, studentId, status, reason จำเป็น ต้องอยู่ในทะเบียน |
| ADMIN และ SUPER_ADMIN | getAnnouncements, saveAnnouncement, uploadImage, getPrivateImage | ฟิลด์ประกาศ, mime และ base64 กับ private หรือ ref |
| SUPER_ADMIN | getSettings, saveSettings, getAdmins, saveAdmin, revokeAdmin, getAuditLogs | ฟิลด์ Settings หรือ Admins ใช้ admin_id เมื่อเพิกถอน Session ไม่ส่ง hash กลับ |

## ตัวอย่างเรียกจากหน้าเว็บของระบบ

```js
const current = await api('getActiveEvent');
const roster = await adminApi('getLiveRoster', { eventId: current.event.event_id });
console.table(roster.groups.map(({ name, summary }) => ({
  name, attended: summary.attended, total: summary.total, remaining: summary.remaining
})));
```

ตัวอย่างใช้เมื่อเข้าสู่ระบบและมีกิจกรรมหลักแล้ว รายการแบ่งหน้าใช้ page เริ่มที่ 1 และ limit สูงสุด 200 ยกเว้นทะเบียนสดที่ส่งทุกคนเพื่อให้กรองภายในหน้าเดียวกัน

ผลตอบมี success, message, data, errorCode, timestamp คำสั่งอ่านบางรายการลองซ้ำเมื่อขัดข้อง การเขียนที่หมดเวลาให้ตรวจจากรายงานก่อนทำซ้ำ AUTH ให้เข้าสู่ระบบใหม่ FORBIDDEN ตรวจบทบาท VERSION ตรวจการเผยแพร่ SCHEMA ตรวจการย้ายข้อมูล REVERIFY ขอ ticket ใหม่ RATE_LIMIT และ BUSY ให้รอ OFFLINE ตรวจการเชื่อมต่อ ห้ามบันทึก request body หรือคุกกี้ไว้ใน log
