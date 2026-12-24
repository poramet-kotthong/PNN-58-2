# Test Report — PNN Attendance System 4.0 Optimized Edition

ทดสอบวันที่ 24 ธันวาคม 2569 (Asia/Bangkok) · Version **4.0.0** · Build **d7dd6784eccb** · GAS_BUILD **bbf969dfd628** · Schema **4**

## 1. สรุปผลที่ทดสอบจริง
| ประเภท | ผล | วิธี |
|---|---|---|
| Syntax JavaScript frontend/proxy/scripts/tests | ผ่าน | node --check ทุกไฟล์ JS/CJS |
| GAS syntax และ global initialization | ผ่านใน Node/V8 emulator | node --check และ vm โหลด Code.gs, Attendance.gs, Admin.gs ร่วมกัน |
| Manifest / Netlify TOML / 4 GAS files | ผ่านการตรวจ static | parse JSON/TOML, ตรวจ path, redirects, V8/TZ |
| Build ID | ผ่าน | node build.cjs รันซ้ำได้ fingerprint เดิม, frontend/proxy/GAS IDs ตรง |
| API routes | ผ่าน | 40 routes มี handler จริง, route/proxy allowlist ตรงกัน, scan frontend API callers |
| Backend/Proxy integration | **17/17 tests ผ่าน** | node --test + in-memory Apps Script service doubles |
| Browser integration | **1/1 suite ผ่าน** | Chromium จริงผ่าน Playwright + HTTPS local server + Netlify handler และ GAS emulator |
| Responsive | **20/20 checks ไม่พบ horizontal overflow** | index/list/admin/live ที่ 360, 390, 768, 1024, 1440 px; ตรวจ error runtime ใน browser |
| QR Code | ผ่าน | browser render canvas 360x360; decode live screenshot ด้วย jsQR ได้ URL HTTPS + event UUID ของ fixture |
| UI review | ผ่านการตรวจภาพที่ render | Desktop admin, mobile index, desktop live; ปรับ contrast ตัวหารและ progress label ก่อน rerun |

การทดสอบ Browser ใช้ Chromium binary จากแพ็กเกจทดสอบชั่วคราว เนื่องจาก binary ของระบบ/Playwright CDN ไม่พร้อมใช้งาน. ไม่เพิ่ม Chromium/decoder เป็น runtime dependency ของเว็บไซต์. Test screenshot และข้อมูล fixture ไม่ถูก publish

## 2. กรณีที่ทดสอบใน Emulator
- Fresh setupSystem, setup ซ้ำ, legacy migration append headers, missing snapshot flag, schema DB mismatch; backup marker และกรณี duplicate key ทำให้ migration หยุด
- Login/Session/Logout/เปลี่ยนรหัสผ่าน/เพิกถอน, role restrictions, can_correct, persistent account lockout หลัง cache ถูกล้าง, session expiry, API key ผิด
- เพิ่มฝ่ายและสมาชิก, CSV import preview/commit/duplicates, bulk status, กำหนดสมาชิกที่มีสิทธิ์โดยตรง, สร้างกิจกรรม, select/open/close/archive, snapshot
- เช็กชื่อจริงตาม fixture, ticket/PIN, duplicate receipt, ข้ามกิจกรรมไม่อนุญาต, inactive/ineligible, ปิดตามเวลา, แก้สถานะพร้อม audit
- 12 concurrent HTTP proxy calls (Promise.all ส่งคำขอซ้ำของสมาชิกเดียวกัน) ผ่าน emulator serialization: ผลใหม่ 1 รายการ, reference เดียว, Attendance 1 แถว. ทดสอบ busy lock ด้วย emulator; **ไม่ใช่ load test concurrent execution จริงบน GAS**
- Dashboard/progress/summary, รายงานกิจกรรม/ฝ่าย, export mode, public privacy/masked names, viewer permissions, ภาพ/ประกาศ, live revision
- Cache hit/miss, เรียก polling ซ้ำเมื่อ unchanged, invalidation หลังเช็กชื่อและเปลี่ยน privacy; auth ยังอ่านสด 2 ชีตเมื่อ dashboard cache hit
- Proxy invalid method/JSON/version, upstream redirect approved host เท่านั้น, timeout, network error, invalid upstream JSON

## 3. Browser integration
ใช้ไฟล์ index.html/admin.html/list.html/live.html ของระบบจริงกับ API proxy จริง แต่แหล่งข้อมูลเป็น Emulator เท่านั้น. Workflow: เช็กชื่อ/duplicate/PIN, public masked list, login และ cookie HttpOnly/Secure, รายชื่อทีมทะเบียน, เปลี่ยนสถานะและ auto refresh, offline/reconnect, CSV download, 11 เมนู Dashboard, preview/import CSV, QR render, สร้างกิจกรรมผ่าน modal, Live progress/percentage, 5 ขนาดจอ, theme, ปิดกิจกรรมและ logout. ไม่มี JavaScript page error ที่ตรวจพบใน suite.

## 4. ตัวเลข Performance: เปรียบเทียบ 3.0.0 → 4.0.0

Baseline มาจาก repository commit 8c58efe780c9f18c9e7f548914ba3fd8ffd05ab1; ใช้ backend v3 จริงกับ in-memory service doubles ที่เพิ่มตัวนับแบบเดียวกับ v4. Fixture: 30 สมาชิก, 1 ฝ่าย, 1 กิจกรรม, 1 การเช็กชื่อ. การเปรียบเทียบเป็น **จำนวน method operations ที่ instrument ได้** ไม่ใช่จำนวน network RPC, GAS quota หน่วยจริง หรือเวลารันบน Google.

Read = getDisplayValues, Write = setValues/setValue ผ่าน emulator, Services = openById/getSheetByName/getRange/read/write/format/flush รวม metadata/sheet-create ที่ instrument ได้; ไม่รวม CacheService/PropertiesService/Drive/Lock. Payload = JSON ของ data response ไม่รวม envelope, header และ compression. API request นับตาม operation ใน benchmark.

| ฟังก์ชัน/สถานการณ์ | API requests | Reads | Writes | Services รวม | Payload bytes |
|---|---:|---:|---:|---:|---:|
| นำเข้า 30 สมาชิก | 1 → 1 | 6 → 5 | 2 → 2 | 41 → 37 | 2928 → 2928 |
| สร้างกิจกรรม | 1 → 1 | 5 → 5 | 2 → 2 | 36 → 37 | 45 → 45 |
| เลือกกิจกรรม + snapshot 30 คน | 1 → 1 | 12 → 8 | 8 → 4 | 89 → 58 | 60 → 60 |
| เปิดหน้าเช็กชื่อ (cold) | 1 → 1 | 5 → 5 | 0 → 0 | 25 → 26 | 1191 → 1268 |
| เช็กชื่อ poll หลัง 20 วินาที | 1 → 1 | 5 → 0 | 0 → 0 | 25 → 0 | 1191 → 104 |
| ค้นหารหัสสมาชิก | 1 → 1 | 4 → 4 | 0 → 0 | 21 → 21 | 383 → 383 |
| บันทึกเช็กชื่อครั้งแรก | 1 → 1 | 7 → 6 | 2 → 2 | 46 → 42 | 227 → 227 |
| บันทึกซ้ำ | 1 → 1 | 5 → 5 | 0 → 0 | 26 → 26 | 226 → 226 |
| Live หลังการเขียนข้อมูล | 1 → 1 | 2 → 4 | 0 → 0 | 10 → 21 | 1199 → 1309 |
| Live poll 20 วินาที ไม่เปลี่ยน | 1 → 1 | 4 → 0 | 0 → 0 | 20 → 0 | 1201 → 104 |
| Dashboard เปิดครั้งแรก | 2 → 1 | 12 → 8 | 0 → 0 | 60 → 41 | 2081 → 1996 |
| Dashboard ไม่มีข้อมูลเปลี่ยน | 1 → 1 | 8 → 2 | 0 → 0 | 40 → 11 | 1538 → 110 |
| รายงานหน้าแรก | 1 → 1 | 6 → 6 | 0 → 0 | 30 → 31 | 11692 → 11700 |
| ระงับสมาชิก 20 คน | 1 → 1 | 43 → 4 | 60 → 3 | 436 → 33 | 12 → 12 |
| บันทึกตั้งค่า 4 ค่า | 1 → 1 | 12 → 4 | 5 → 3 | 78 → 33 | 473 → 493 |

### ข้อสังเกต
- Live unchanged: reads 4 → 0, payload 1,201 → 104 bytes. หน้าสมาชิก unchanged: reads 5 → 0. Cache hit รอบนี้เกิดใน TTL และ minute bucket เดิม; cache miss/เปลี่ยนนาทีอ่านใหม่
- Dashboard เปิด: 2 → 1 API requests ในส่วน Dashboard, reads 12 → 8; warm dashboard reads 8 → 2 (ต้องตรวจ Sessions/Admins สด), payload ลดลงเหลือ revision เมื่อไม่เปลี่ยน
- Bulk 20: writes 60 → 3, services 436 → 33; AuditLog บันทึกสถานะก่อนเป็นกลุ่มแทน 20 รายการแยก
- Live หลังเขียน: v3 ตอบยอด attended=0 จาก cache ที่ยังไม่หมดอายุ, v4 ตอบ attended=1 ถูกต้องจากข้อมูลใหม่ จึงใช้ reads 2 → 4 โดยตั้งใจ. ความถูกต้องสำคัญกว่าการลด reads ทุกกรณี
- Cold check-in/create/report มี metadata/payload เพิ่มเล็กน้อยจาก schema checks/fields/revision; ไม่ใช่ทุก API เร็วขึ้นในทุกสภาวะ
- Poll เริ่ม 20 วินาทีแทน 8 วินาที ทำให้ตามทฤษฎี 3 ครั้ง/นาที เทียบ 7.5 ครั้ง/นาทีต่อแท็บ Live ที่มองเห็น (ลด 60%) ก่อน backoff, traffic ที่เปิดหน้าใหม่/refresh เองไม่รวม
- ไม่ได้วัด Execution Time จริงของ GAS, quota จริง หรือ SLA ในระบบ production. Emulator timings ไม่ใช่ตัวแทน latency ของ Google/Netlify

รายละเอียดดิบ: tests/performance-results.json, ทดสอบซ้ำ v4: npm run test:performance.

## 5. รายการที่ต้องทดสอบหลัง Deploy จริง (ยังไม่ได้ทดสอบ)
| รายการ | วิธี |
|---|---|
| Apps Script authorization และ manifest V8 จริง | Run setupSystem/verifyInstallation บน Sheets สำเนา ดู errors และ active Super Admin |
| Google Sheets I/O/format/formula injection | ทดสอบเลขศูนย์นำหน้า, อักขระไทย, cell ที่ขึ้นต้น =/+/-/@ และคอลัมน์เสริมบน Sheet จริง |
| Drive backup, quota และ migration ฐานจริง | สำรองก่อน, ตรวจข้อมูลจริงกับสำเนา, ระวัง AUTH_PEPPER และ image folder |
| GAS Web App redirect /exec และ deployment version จริง | GET /api/health ผ่าน Netlify และ Super Admin diagnostics |
| Cookie/CSRF ผ่านโดเมน HTTPS จริง | Login/Logout/revoke, ลองเรียก API จาก origin อื่น |
| เวลาไทยจริง/หลาย devices/PIN/QR | ทดสอบวันที่กิจกรรมและโทรศัพท์ iOS/Android, QR บนจอจริง |
| Concurrent submissions และ load | ทดสอบสมาชิกคนเดียวกันและหลายรหัสพร้อมกันตามขนาดงานจริง; ดู BUSY/timeout/duplicates |
| Network latency และ Netlify/GAS quota | วัด Execution Time, API latency, requests/min, memory, Sheets rows; ปรับ polling 30–60s หากจำเป็น |
| Privacy/retention | ตรวจสิทธิ์แชร์ Sheet/Drive, ตั้ง public_list=count, ขออนุญาตก่อนแสดงชื่อย่อ, กำหนดนโยบาย backups/export |

ไม่มีการประกาศว่า Production-Ready แบบรับประกันจนกว่าจะผ่าน smoke test บนระบบจริง. ไม่ได้ login บัญชีของผู้ใช้, ไม่ได้แก้ GitHub repository จริงหรือ Deploy ระบบให้โดยอัตโนมัติ. ไม่ได้ทดสอบความทนทานต่อการโจมตีด้วย pentest แบบเต็มรูปแบบ.

## 6. คำสั่งทดสอบ
```bash
npm run build
npm test
npm run test:performance
npm install
npx playwright install chromium
npm run test:browser
```
`CHROMIUM_PATH` ใช้ระบุ Chromium ที่ติดตั้งแล้วได้, `PNN_SCREENSHOT_DIR` เป็น optional directory สำหรับภาพ test. ก่อน deploy ให้ตรวจผล verifyInstallation และ smoke test ตาม DEPLOYMENT_GUIDE.md.
