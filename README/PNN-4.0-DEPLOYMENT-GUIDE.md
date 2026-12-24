# คู่มือติดตั้ง PNN Attendance System 4.0 — Optimized Edition

## 0. ก่อนลบระบบเดิม (สำคัญ)
1. ดาวน์โหลด source/deployment เดิมเก็บไว้ รวมถึง GitHub commit และ Apps Script Project (อย่านำ secret มาใส่ ZIP)
2. Google Sheets เดิมให้ทำ File → Make a copy ตั้งชื่อ `PNN Backup ก่อน v4` และจำกัดสิทธิ์ Drive เฉพาะผู้ดูแล. สำรองไฟล์ภาพจาก Drive หากมี
3. จด Script Properties เดิมของตนเองในที่ปลอดภัย โดยเฉพาะ AUTH_PEPPER (ถ้าเปลี่ยนจะใช้รหัสผ่านและ PIN เดิมไม่ได้), SPREADSHEET_ID, IMAGE_FOLDER_ID. **ห้ามโพสต์ลง GitHub หรือบทสนทนา**
4. ปิดรับเช็กชื่อและหยุด Netlify/Apps Script deployment รุ่นเดิมระหว่างย้ายข้อมูล. ทดสอบ migration บนสำเนาก่อนใช้ฐานจริง

## 1. เลือกวิธีติดตั้ง
- Fresh Install: สร้าง Google Sheets ใหม่ (ว่าง) และสร้าง Apps Script จาก Extensions → Apps Script
- Migration: ใช้ Spreadsheet **สำเนาที่ทำไว้** เป็นฐานทดสอบ. หากสำเร็จค่อยกลับไปติดตั้งบนฐานจริงในช่วง maintenance; ต้องเก็บ AUTH_PEPPER เดิม และ IMAGE_FOLDER_ID เดิมหากใช้รูปเก่า. ถ้าไม่รู้ pepper เดิม อย่า reset โดยไม่ตรวจ; ติดต่อเจ้าของเดิม/เตรียมกู้บัญชีและ PIN ใหม่.

## 2. ลง Google Apps Script ทั้ง 4 ไฟล์
1. เปิด Google Sheets → Extensions (ส่วนขยาย) → Apps Script
2. ลบเฉพาะ source files เก่าเมื่อมี backup แล้ว. สร้าง `Code.gs`, `Attendance.gs`, `Admin.gs` และคัดลอกไฟล์ที่ชื่อเดียวกันจาก ZIP Apps Script (ชื่อใน Editor จะแสดงโดยไม่มี .gs ได้)
3. Project Settings → เปิด **Show "appsscript.json" manifest file in editor** จากนั้นแทน manifest ด้วยไฟล์ใน ZIP. V8, Asia/Bangkok, OAuth Sheets + Drive (จำเป็นสำหรับ backup/รูป)
4. ตรวจว่าไม่มี `Integrity.gs` หรือ .gs เก่าค้างอยู่. Save project.

## 3. Script Properties
Apps Script → Project Settings → Script Properties → Add script property

| ชื่อ | ต้องใส่ | ค่าที่ใช้ |
|---|---|---|
| SPREADSHEET_ID | ใช่ | ID จาก URL ระหว่าง /d/ และ /edit (ฐานที่เลือก) |
| API_KEY | ใช่ | secret สุ่มอย่างน้อย 32 bytes; ใส่ค่าเดียวกันที่ Netlify |
| AUTH_PEPPER | ฐานเดิมต้องใส่; ฐานใหม่สร้างอัตโนมัติ | ค่าเดิม ห้ามเปลี่ยนหากใช้ account/PIN เดิม |
| BOOTSTRAP_USERNAME | Fresh เท่านั้น | ชื่อบัญชีที่คุณกำหนดเอง ไม่ใช่บัญชีตัวอย่าง |
| BOOTSTRAP_PROOF | Fresh แนะนำ | ค่าจากสคริปต์สร้าง proof (ด้านล่าง) |
| BOOTSTRAP_PASSWORD | Fresh ทางเลือกแทน PROOF | รหัสผ่านสุ่มยาว 16–200 ตัว; ถูกลบเมื่อสร้างบัญชี; upgrade hash หลัง login แรก |
| IMAGE_FOLDER_ID | ไม่บังคับ | ID โฟลเดอร์ภาพเดิม (private) ถ้าจะใช้รูปเดิม |

Script Properties ที่ระบบจัดการเอง **ไม่ต้องสร้าง**: SCHEMA_VERSION, SCHEMA_DB, BACKUP_ID, BACKUP_SOURCE, BACKUP_TARGET_SCHEMA, REV_*, IMAGE_FOLDER_ID เมื่ออัปโหลดรูปครั้งแรก. อย่าแก้ marker ให้ผ่านแบบฝืน.

วิธีสร้าง API_KEY สุ่มบนเครื่องที่มี Node.js:
```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
คัดลอกค่า secret นี้ไป Script Properties และ Netlify เท่านั้น.

### สร้าง Super Admin แรกแบบแนะนำ
ในโฟลเดอร์ที่แตก ZIP Repository บนเครื่องของคุณ (Terminal/PowerShell):
```powershell
node scripts/bootstrap-proof.cjs
```
ป้อนรหัสผ่านใหม่และยืนยัน (ไม่แสดงใน terminal). ใส่ข้อความ hex ที่ได้ใน BOOTSTRAP_PROOF และกำหนด BOOTSTRAP_USERNAME. Proof เป็นความลับชั่วคราว; ไม่ต้องใส่ BOOTSTRAP_PASSWORD ร่วมกัน. ถ้าไม่สะดวกใช้ Node ให้ใช้ BOOTSTRAP_PASSWORD ชั่วคราวแบบตาราง; ระบบจะลบเมื่อสำเร็จและอัปเกรด hash เมื่อ login ครั้งแรก. ไม่มีรหัสผ่านเริ่มต้นสาธารณะ.

## 4. ติดตั้งฐานข้อมูล
1. ใน Apps Script เลือกฟังก์ชัน `setupSystem` จาก dropdown แล้วกด Run
2. อนุญาต OAuth ด้วยบัญชีเจ้าของ Spreadsheet/Drive. ตรวจบัญชีให้ถูกต้อง
3. ดู Execution log ของ `verifyInstallation()` (setupSystem เรียกแล้ว) ต้องมี:
   - version: 4.0.0; schemaVersion: "4"; database: true
   - routeCount: 40; activeSuperAdmins ≥ 1; readyToDeploy: true; errors: []
   - warning snapshot ที่พบใน legacy หมายถึงต้องตรวจต้นฉบับ ไม่ใช่ให้ระบบสร้างข้อมูลใหม่เอง
4. ถ้าฐานใหม่และยังไม่ได้สร้างบัญชี: ใส่ Bootstrap Properties แล้วรัน setupSystem ซ้ำได้
5. ถ้าอยากสร้างรายชื่อฝ่ายมาตรฐาน 11 ฝ่ายของชมรม (เฉพาะ Fresh ที่ Students/Departments ว่าง) รัน `installDepartments()` หรือเพิ่มผ่านหน้า Admin เอง
6. ตรวจชื่อชีตและ headers ตาม DATABASE_SCHEMA.md. `validateDatabase()` ตรวจ schema/records, `verifyInstallation()` แสดงความพร้อม, `healthCheck()` แสดง version/marker, `backupDatabase()` สร้างสำเนา Drive. setupSystem เรียกซ้ำได้โดยไม่สร้าง records/headers/admin ซ้ำ และไม่ลบข้อมูลเดิม
7. ถ้า migration ล้มเหลว **หยุดการ Deploy** ตรวจ backup/ข้อมูลก่อนแก้ไข. ห้ามแก้ SCHEMA_VERSION/SCHEMA_DB ด้วยมือ

## 5. Deploy Google Apps Script Web App
1. Deploy → New deployment → Select type → Web app
2. Execute as: **Me** (เจ้าของระบบที่ได้รับสิทธิ์ Spreadsheet)
3. Who has access: **Anyone** (ต้องการให้ Netlify server เรียกได้โดยไม่ login Google; API_KEY และ Router ป้องกันข้อมูล)
4. กด Deploy แล้วอนุญาต จากนั้นคัดลอก URL ลงท้าย `/exec` (ไม่ใช่ /dev)
5. ถ้า Google Workspace ไม่อนุญาต Anonymous Web App ให้ตรวจนโยบายองค์กร/ผู้ดูแล Workspace ก่อน; ไม่สามารถใช้ proxy แบบนี้โดยเปิดเฉพาะ Google account ได้
6. เมื่อแก้ Apps Script ให้ Deploy → Manage deployments → Edit → New version → Deploy. Save ใน Editor อย่างเดียวไม่เปลี่ยน code ของ /exec

## 6. อัปโหลด Repository ใหม่
1. แตก ZIP GitHub ในเครื่อง. โครงสร้างชั้นแรกต้องมี public, google-apps-script, netlify, scripts, tests, netlify.toml, package.json, build.cjs
2. เก็บ GitHub เดิมสำรองก่อน แล้วลบไฟล์ source เดิมจาก branch ที่จะใช้จริง รวม Integrity.gs และไฟล์ release รุ่นเก่า
3. Upload เนื้อหาทั้งชุดเข้าราก Repository (ไม่ซ้อนโฟลเดอร์ PNN-58-2/PNN-58-2)
4. อย่า upload .env, credential จริง, spreadsheet backup หรือ node_modules; มี .gitignore/.env.example ให้
5. ถ้าติดตั้งชุด ZIP ตามที่ส่งมอบ ไม่ต้องแก้ build ID เอง. Netlify build.cjs จะตรวจและประทับ build ID จาก code เดิมให้ตรงชุด. หากแก้ runtime ในเครื่องให้รัน `node build.cjs` แล้วคัดลอกไฟล์ GAS ที่ประทับใหม่ทั้ง 4 แล้ว Deploy และ commit GitHub ชุดเดียวกัน

## 7. ตั้งค่า Netlify
1. Add new project/site → Import existing project → GitHub → เลือก PNN-58-2
2. Branch: main หรือ branch ที่อัปโหลด source ใหม่; Base directory ว่าง; Build command `npm run build`; Publish directory `public`; Functions directory `netlify/functions` (มีใน netlify.toml แล้ว)
3. Project configuration → Environment variables → เพิ่มเฉพาะ runtime server/Functions:

| ชื่อ | ค่า |
|---|---|
| GAS_URL | URL Google Apps Script deployment /exec |
| API_KEY | ค่าเดียวกับ Script Properties, ไม่ใช่ hash/proof |

4. ห้ามใส่ค่า secret ในไฟล์ frontend หรือ GitHub. กด Deploy project. ใช้ https://...netlify.app หรือ custom domain HTTPS
5. ถ้ามี site เดิมผูก repository แล้ว ให้ deploy ใหม่โดย clear build cache ถ้าพบว่าค้าง version เดิม. แก้ env แล้ว redeploy

## 8. Smoke test หลัง Deploy (ใช้ข้อมูลทดสอบก่อน)
1. เปิด `https://<site>/api/health` ผล success=true, data.backend=4.0.0, data.proxy=4.0.0, data.database=true; database เป็น marker ไม่ใช่ตรวจทั้ง Sheet
2. เปิด `/admin.html` login จากบัญชีที่คุณกำหนด. เมนูสถานะระบบ → ตรวจฐานข้อมูล (Super Admin) ต้อง errors=[]
3. เพิ่มฝ่าย/สมาชิกทดสอบรหัส 10 หลัก, สร้างกิจกรรมวันที่วันนี้ ช่วงเวลาปัจจุบัน, เลือกกิจกรรมหลักหรือเปิด, กำหนด PIN หากต้องการ; หากเลือกฝ่าย/รายสมาชิกต้องมีสิทธิ์ก่อนเปิด snapshot
4. เปิดหน้า index.html หรือสแกน QR ของกิจกรรม. ตรวจสอบรหัส → ยืนยัน → ดู receipt. ลองกดซ้ำ ตรวจ Attendance มีเพียง 1 แถว
5. เปิด live.html ดูสรุป/เปอร์เซ็นต์, เปลี่ยนสถานะใน admin แล้วรอ polling (20 วินาทีค่าเริ่มต้น), ตรวจ list และรายงาน CSV/พิมพ์. ดู AuditLogs
6. ทดสอบ Viewer / Admin / REGISTRATION_STAFF / Super Admin; viewer ต้องเขียนไม่ได้, sign out และ revoke sessions
7. ทดลอง QR บนมือถือจริงหลายเครื่องกับ Wi-Fi ที่ใช้จัดกิจกรรม และจำลองโหลดตามจำนวนผู้เข้าร่วมจริง. ทดสอบ long URL (QR V5-L ≤106 bytes); ใช้โดเมนสั้น
8. เปิด Apps Script Executions ดู Execution Time, exceptions, quota, lock busy; ดู Functions logs ของ Netlify (ไม่บันทึก secrets). พิจารณาค่า polling 30–60 วินาทีหากมีผู้ดูจำนวนมาก. ทำ backup ก่อนเปิดงานจริง
9. แก้/ระงับบัญชีและรายการทดสอบผ่านระบบ (ไม่ลบฐานจริงโดยอัตโนมัติ). เมื่อทดสอบสำเร็จจึงเปิดกิจกรรมจริง

## 9. แก้ปัญหาที่พบบ่อย
| อาการ | วิธีตรวจ |
|---|---|
| VERSION / Deploy code เก่า | เปรียบเทียบ build และ gas ใน netlify/release.json, GAS_BUILD ใน Code.gs, /api/health; ใช้ ZIP release เดียวกัน และ Deploy New version |
| SCHEMA / schemaDbMatches | SPREADSHEET_ID ชี้ฐานที่ถูกต้อง รัน setupSystem และ verifyInstallation; SCHEMA_DB ต้องตรง; ห้ามสร้าง marker เอง |
| Missing Function / ReferenceError | มีเพียง 3 .gs + manifest จาก ZIP เดียวกัน; ลบ Integrity.gs เก่า; routeCount 40 |
| can_correct หาย | migration append header แล้วตรวจฐาน; ค่าเดิมไม่มีสิทธิ์โดยปริยาย |
| AUTH | ตรวจบัญชี active และ password; ถ้าเปลี่ยน pepper จากฐานเดิมจะ login/PIN ไม่ได้; ตรวจ session expiry และ cookie HTTPS |
| UPSTREAM / Invalid JSON | URL /exec ไม่ใช่ /dev, Web App anyone, permission และ version; GAS ContentService ต้อง redirect ไป script.googleusercontent.com |
| BUSY / TIMEOUT | อย่ากดหลายครั้ง; ตรวจ receipt หรือรายการก่อนส่งใหม่; proxy 24 วินาที, lock wait 5 วินาที, ลดผู้ดู Live/ปรับ polling, ตรวจ GAS executions |
| public list ไม่มีชื่อ | ค่าเริ่มต้น count เป็น privacy-by-default; เปิด names เมื่อได้รับอนุญาต (ยังแสดงชื่อย่อ) |
| กิจกรรมไม่เปิดหลังสร้าง | ต้องเลือกเป็นกิจกรรมหลัก / เปิด; เปิด manual เฉพาะวันที่กิจกรรมและก่อน end_time |
| QR เก่าไม่ตรง | ใช้ QR ล่าสุดของกิจกรรมหลัก ไม่ใช้ QR จากกิจกรรมอื่น |
| migration พบ duplicate/error | หยุด อย่าลบแถวเองสุ่ม ๆ; ตรวจสำเนาก่อน migration, แก้ conflict โดยอ้างหลักฐานจริง |

## 10. Rollback
ปิดรับเช็กชื่อก่อน. หาก migration ไม่สำเร็จให้ใช้ backup ใน Drive (ตรวจวัน/ข้อมูลก่อน), กำหนด spreadsheet ID ที่ถูกต้อง, ใช้ release เก่าครบชุดและ Script Properties ที่ตรงกัน. ถ้ามีการเช็กชื่อจริงหลังอัปเกรดแล้ว อย่าสลับกลับไป backup ทันทีเพราะข้อมูลใหม่หลัง backup จะหายจากฐานที่ใช้งาน; ส่งออก/กระทบยอดก่อน. เก็บ backups แบบ private ตามนโยบายของชมรม.
