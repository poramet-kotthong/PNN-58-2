# PNN Attendance System 4.0 — Optimized Edition

ระบบบริหารกิจกรรมและเช็กชื่อของชมรมประสานงานนักศึกษาเพื่อน้องผู้ด้อยโอกาสทางการศึกษา มหาวิทยาลัยขอนแก่น

**Release 4.0.0 · Schema 4 · HTML/CSS/Vanilla JS + Netlify Functions + Apps Script V8 + Google Sheets**

## เริ่มต้นใช้งาน
อ่าน [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) ก่อนติดตั้งหรือลบระบบเก่า โดยเฉพาะขั้นตอนสำรองข้อมูลและการสร้าง Super Admin
- อัปโหลดเนื้อหา ZIP Repository ทั้งหมดขึ้น GitHub ไม่ใช่โฟลเดอร์ ZIP ที่ซ้อนอยู่
- ใน Apps Script ให้มีเพียง `Code.gs`, `Attendance.gs`, `Admin.gs`, `appsscript.json` จากชุดเดียวกัน
- ไม่ต้องใช้ไฟล์ใดจาก Source Code เก่า และไม่มี AI API, Token หรือ CDN ที่ระบบต้องพึ่งพา
- ต้องตั้งค่าความลับใน Script Properties/Netlify ด้วยตนเองก่อนใช้งานจริง

## โครงสร้าง
```
public/
  index.html    เช็กชื่อ
  admin.html    Dashboard และ 11 เมนู
  list.html     สาธารณะ/ทีมทะเบียน
  live.html     จอสด + QR + เปอร์เซ็นต์ + รายการล่าสุด
  assets/       ฟอนต์ภาษาไทยและใบอนุญาต
  css/style.css
  js/           app, admin, overview, checkin, list, live, qr, icons, release
google-apps-script/  4 ไฟล์เท่านั้น
netlify/functions/api.js   Proxy, cookie, version, upstream
netlify/credentials.js    scrypt เฉพาะฝั่ง server
netlify/release.json      release metadata อัตโนมัติ
scripts/bootstrap-proof.cjs   สร้าง proof รหัสผ่านเริ่มต้นแบบไม่แสดงรหัส
tests/                    Emulator, integration, browser, benchmark
build.cjs                 ประทับ build ID ให้ทุกส่วนตรงกัน
```

## สถาปัตยกรรม
Browser → same-origin POST /api หรือ /.netlify/functions/api → HTTPS GAS /exec → Router → Service → Sheets

- Frontend ไม่รู้ GAS_URL, API_KEY, AUTH_PEPPER หรือ Spreadsheet ID; Session cookie HttpOnly/Secure/SameSite=Strict อยู่ในเบราว์เซอร์
- Router 40 actions: ตรวจ key, version/build, schema binding, input, auth/role ก่อน handler; ไม่ใช้ cache ตัดสินสิทธิ์หรือความซ้ำ
- อ่านช่วงข้อมูลของชีตที่จำเป็นเป็นชุดครั้งเดียวต่อ request, header mapping/row cache ใน memory; patch ช่วงที่เปลี่ยนจริง, group writes, batch import/rename/bulk status; Lock ที่มีการเขียนหรือทำ snapshot
- Cache นำเสนอแบบ TTL + revision แยกตามชีต: 45 วินาทีสำหรับ public/ฝ่าย; 20 วินาทีสำหรับ dashboard/roster. Cache miss อ่านฐานข้อมูลจริง. สิทธิ์ยังอ่าน Admins/Sessions ใหม่แม้มี cache
- Live/Check-in polling ปรับได้ 15–60 วินาที (เริ่ม 20), หยุดเรียกเมื่อแท็บไม่แสดงผล, backoff เมื่อขัดข้อง; revision ตรงกันจะไม่ส่ง dataset ซ้ำ
- รายงานและสมาชิกแบ่งหน้า, export โดยตรงหนึ่งคำขอ (สูงสุด 5,000 รายการตามตัวกรอง), CSV escape สูตร; รองรับพิมพ์รายงาน
- ใช้ข้อมูลจริงเท่านั้น ไม่มีตัวอย่าง production; fixture อยู่ใน tests ไม่ถูก publish
- ธีม Navy/Indigo/White/Gold, ฟอนต์ Noto Sans Thai ฝัง local, icon จากไฟล์ local, ธีมสีอ่อนเริ่มต้น/ปรับสีได้

## วิเคราะห์รุ่นเดิมและการตัดสินใจ
Repository ที่ตรวจได้: https://github.com/poramet-kotthong/PNN-58-2 commit `8c58efe780c9f18c9e7f548914ba3fd8ffd05ab1`, branch main. ดึง Git tree และไฟล์ tracked สำเร็จ (รวม source, test, Markdown และ assets). ตรวจโครงสร้าง, API handler, Schema จริงจาก Code.gs/เอกสาร, ส่วน check-in/admin/list/live, proxy, build และ test fixture; ไม่ได้เข้าถึง Google Sheets หรือ Apps Script deployment จริงของคุณ

| จุดเดิม | การดำเนินการรุ่น 4 |
|---|---|
| Integrity.gs แยกจาก 3 ไฟล์ ทำให้คัดลอกตกหล่นได้ | รวม health, ready, validateDatabase, modernHash, getDisplay, revokeAdmin และ integrity helpers ใน Code.gs |
| Header read ซ้ำและ patch ทีละ cell; bulk status audit ทีละแถว | Header/row cache ต่อ request + patchMany contiguous ranges, audit แบบหนึ่งชุด |
| Cache display 4 วินาทีไม่ invalidation เมื่อบันทึก | แยก revision ตามชีต เปลี่ยนทันทีหลัง flush; ไม่ใช้ cache ตรวจสิทธิ์ |
| Dashboard โหลดรายการกิจกรรมก่อน Dashboard | Dashboard bootstrap ส่งรายการกิจกรรมล่าสุดใน request เดียวและ trend |
| Poll ทุก 8–12 วินาที | 20 วินาทีเริ่มต้น + revision + backoff + visibility |
| ชื่อชีต Students/Events และ snapshot EventMembers | รักษาชื่อ/คีย์แทนการ rename ลดความเสี่ยง migration; เพิ่ม eligible_students |
| Roles REGISTRATION_STAFF และ can_correct | รักษาสิทธิ์เฉพาะทีมทะเบียนด้วย นอกเหนือจาก SUPER_ADMIN, ADMIN, VIEWER |
| รูป/ข่าวประกาศ/รหัส PIN/QR/รายงาน/ประวัติ | รักษาไว้ ปรับ UI และเส้นทาง API ทั้งชุด |
| Version/Build ID เดิม | GAS_BUILD + build fingerprint ใหม่ ตรวจ frontend/proxy/GAS ทุก request |
| scrypt proof เดิม s3 | รักษา algorithm domain เพื่อให้บัญชีเดิมล็อกอินได้; บัญชี legacy upgrade เมื่อ login |
| Cache-only login throttle | เพิ่ม counter/lockout ของบัญชีจริงใน Admins |

Source code นี้เป็นชุด **self-contained replacement ที่ refactor จากโครงการที่คุณให้มา**: ใช้โค้ดฟังก์ชันเดิมบางส่วนที่ทดสอบได้และมีประโยชน์ แล้วเปลี่ยน data access, cache, security, UI และ release protocol ไม่ใช่ patch ที่ต้อง merge กับซอร์สเก่า

## ข้อจำกัดที่ตั้งใจ
- รองรับ **กิจกรรมหลักที่รับเช็กชื่อ 1 กิจกรรมต่อเวลา** ตามระบบเดิม; ตั้งเวลาหลายกิจกรรมล่วงหน้าได้ แต่ผู้ดูแลต้องเลือกกิจกรรมหลัก
- รหัสนักศึกษา 10 หลัก + PIN (เมื่อกำหนด) + signed ticket อายุ 3 นาที ไม่ใช่ระบบยืนยันตัวตนสมาชิกด้วยบัญชีมหาวิทยาลัยหรือหลักฐานการอยู่ในสถานที่; เปิด PIN สำหรับกิจกรรมสำคัญ
- Snapshot สิทธิ์เมื่อเลือก/เปิดกิจกรรม: ไม่สร้างประวัติย้อนหลังปลอม; ชีตเก่าที่ขาด snapshot มี warning ในรายงาน. ผู้ถูกระงับหลัง snapshot เช็กชื่อเองไม่ได้ แต่ยังปรากฏในประวัติ
- รายชื่อสาธารณะจำกัดกิจกรรมหลัก: ค่าเริ่มต้นเฉพาะจำนวน; ถ้าเปิดชื่อก็ชื่อย่อเท่านั้น. รายชื่อเต็ม/กิจกรรมย้อนหลังต้องเข้าสู่ระบบ. Roster ทีมทะเบียนส่งทั้ง roster ของกิจกรรมเดียวเมื่อเปลี่ยนแปลง, จัดกลุ่ม/ค้นในเครื่อง; รายงานจำนวนมากใช้ pagination
- Sheet ไม่มี transaction หลายชีตเต็มรูปแบบ; ภายใน API ใช้ ScriptLock และตรวจ duplicate จากข้อมูลจริง. ไม่ควรแก้ฐานข้อมูลด้วยมือระหว่างระบบเปิดให้บริการ
- Google Sheets เหมาะกับชมรมขนาดเล็ก–กลาง; อ่าน Students, Attendance, EventMembers ตาม action ไม่ได้ทำดัชนีฐานข้อมูลจริง จึงต้องทดสอบปริมาณข้อมูลและผู้ใช้พร้อมกันบน deployment จริง
- QR encoder local V5-L รับ URL UTF-8 สูงสุด 106 bytes; ใช้โดเมน Netlify/โดเมน custom ที่สั้น. ไม่ fallback ไป QR ของกิจกรรมอื่น
- Rate limit แบบ CacheService เป็น best effort; persistent 8 ครั้ง/10 นาทีต่อบัญชีช่วยเสริม. IP ที่ใช้ NAT ร่วมกันผ่านข้อจำกัด lookup/check-in 300 ครั้งต่อนาทีต่อ IP; PIN/lookup ต่อบัญชีมีข้อจำกัดเพิ่ม
- Cache อาจค้างชั่วคราวถ้าแก้ Sheet นอก API; หน้าสาธารณะใช้ TTL ไม่เกิน 45 วินาที แต่ขั้นตอนเขียน/สิทธิ์ตรวจจาก Sheet เสมอ
- ไม่มีการ deploy หรือเข้าถึงข้อมูลจริงขององค์กร และไม่รับประกัน production load/Quota จนกว่าจะผ่าน checklist ใน [TEST_REPORT.md](TEST_REPORT.md)

## ทดสอบและพัฒนา
Node.js 22+ แนะนำ (ขั้นต่ำ Node 20); ไม่ต้องติดตั้ง Node เพื่อใช้ระบบที่ deploy แล้ว
```bash
npm run build
npm test
npm run test:performance
npm install
npx playwright install chromium
npm run test:browser
```
หากแก้ไฟล์ runtime แล้ว ให้รัน build ก่อนคัดลอก GAS และอัปโหลด GitHub ใหม่ทุกครั้ง. ห้ามนำ ZIP คนละ release มาผสมกัน.

เอกสาร: [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) · [API_DOCUMENTATION.md](API_DOCUMENTATION.md) · [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) · [TEST_REPORT.md](TEST_REPORT.md)
