# PNN Attendance System 4.0 — Schema 4

ใช้ชื่อชีตเดิม `Students` (Members) และ `Events` (Activities) เพื่อ migration โดยไม่สร้างข้อมูลซ้ำ. ทุก header ใช้ snake_case ตามรายการนี้ ลำดับยืดหยุ่น แต่ชื่อคอลัมน์ต้องไม่ซ้ำ. ระบบไม่ใช้เลขแถวเป็น Primary Key; เลขแถวเป็นตำแหน่งภายใน request หลังค้นจาก ID เท่านั้น

| Sheet | Header (schema 4) | Key |
|---|---|---|
| Students | student_id, full_name, nickname, year, faculty, department, status, profile_image, updated_at | student_id (normalized) |
| Departments | department_id, department_name, status, updated_at | department_id; ชื่อ normalize ไม่ซ้ำ |
| Events | event_id, event_name, event_date, start_time, late_time, end_time, event_status, created_at, description, mode, archived, eligible_departments, pin_hash, poster, snapshot_at, snapshot_source, updated_at, eligible_students | event_id |
| Attendance | attendance_id, event_id, student_id, date, check_in_time, status, created_at, updated_at, updated_by, reason | attendance_id; (event_id, student_id) unique |
| Admins | admin_id, username, display_name, role, status, salt, password_hash, created_at, updated_at, can_correct, failed_attempts, locked_until | admin_id; username unique |
| Sessions | session_id, admin_id, token_hash, expires_at, revoked, created_at | session_id, token_hash |
| Settings | setting_key, setting_value | setting_key |
| AuditLogs | log_id, admin_id, action, target_id, old_value, new_value, timestamp, reason | log_id |
| EventMembers | event_id, student_id, full_name, nickname, year, faculty, department, snapshot_at | (event_id, student_id) |
| Announcements | announcement_id, title, body, image, start_at, end_at, status, updated_at | announcement_id |
| Images | image_id, drive_id, mime, visibility, created_at, owner_id | image_id |

### ชนิดข้อมูลและข้อกำหนด
- ID ใหม่เป็น UUID ยกเว้น student_id เป็นรหัสนักศึกษา 10 หลักรูปแบบ `000000000-0` (อนุญาตนำเข้าแบบไม่มีขีดและ normalize); student_id คงเป็นข้อความเพื่อรักษาเลขศูนย์นำหน้า. ไม่อ้างเลขแถวเป็น ID
- วันท้องถิ่น `yyyy-MM-dd`, เวลา `HH:mm`, check_in_time `HH:mm:ss`; timestamp ท้องถิ่น Asia/Bangkok `yyyy-MM-dd HH:mm:ss.SSS` (ข้อมูลเดิมที่ไม่มีเศษวินาทีคงอยู่). expires_at และ locked_until เป็น epoch milliseconds. API envelope timestamp UTC ISO-8601
- Events: start_time ≤ late_time ≤ end_time และ start_time < end_time ในวันเดียวกัน; mode auto/manual_open/manual_closed; archived true/false; event_status open/closed. Manual open เปิดได้เฉพาะวันกิจกรรมและก่อนเวลาปิด
- eligible_departments คั่นด้วย |; eligible_students คั่นด้วย | สูงสุด 500 คน; รวมสิทธิ์แบบ OR; ถ้าทั้งสองว่างให้สมาชิก active ทุกคน. Snapshot freeze รายชื่อเมื่อเลือก/เปิดกิจกรรม
- EventMembers เก็บชื่อ/ฝ่ายเดิมเพื่อรายงาน ไม่ปรับตามการแก้ไข Students ย้อนหลัง. ถ้า legacy snapshot ไม่ครบ จะมี warning; อาจแสดงเฉพาะข้อมูลที่มีจริง ไม่สร้างรายชื่อย้อนหลังเอง
- Attendance: มา, มาสาย, ขาด, ลา, ยังไม่เช็กชื่อ หรือ extra_states ที่ตั้งไว้. ขาดหลังปิดคำนวณจาก snapshot โดยไม่เขียนหลายแถว. คู่ event_id/student_id unique ภายใต้ lock และตรวจซ้ำจาก Sheet จริง
- Admins: SUPER_ADMIN, ADMIN, REGISTRATION_STAFF, VIEWER; Active/Inactive ใช้ค่าตัวเล็ก active/inactive. can_correct ใช้ true/false (ว่าง = false สำหรับทีมทะเบียน). failed_attempts และ locked_until ใช้ล็อกหลังรหัสผิด 8 ครั้ง 10 นาที. Salt สุ่มต่างบัญชี, password_hash เป็น s3.HMAC ของ scrypt proof + random salt + secret pepper; บัญชีเดิม legacy digest upgrade หลังเข้าสู่ระบบ
- Sessions: เก็บ hash ของ token เท่านั้น, อายุ 6 ชั่วโมง; revoke เมื่อออกจากระบบ, เปลี่ยนสิทธิ์/รหัสผ่าน หรือย้าย schema
- Settings: site_name, organization_name, footer, welcome_text, contact, logo, cover, background, primary_color, secondary_color, dark_mode, public_list (off/count/names), live_groups, checkin_enabled, pin_enabled, extra_states, active_event_id, poll_seconds (15–60 เริ่ม 20). ชื่อ/สี/โลโก้ที่มีอยู่คงเดิม ยกเว้นชื่อระบบ 3.0 ที่ตรงค่ามาตรฐานจะอัปเดตเป็น 4.0
- AuditLog: old/new JSON หรือข้อความ; ปกปิด password, salt, token, pin_hash; ไม่ใช่ transaction log แบบ ACID. จำกัดการเข้าถึงเฉพาะ SUPER_ADMIN
- Images: ไฟล์ใน Google Drive ไม่ตั้งแชร์สาธารณะเอง, reference img:UUID; สาธารณะให้เฉพาะภาพที่ผูกกับงาน/ตั้งค่าและประกาศที่เปิดอยู่

### Migration
`setupSystem()` / `initializeDatabase()` / `migrate()`: สำรอง Spreadsheet ที่มีข้อมูลก่อนย้าย schema; append header ที่ขาดเท่านั้น, ไม่ลบ/เปลี่ยนลำดับ header เดิม และเขียนเฉพาะคอลัมน์ที่ระบบรู้จัก. ตรวจคีย์และความซ้ำก่อนประกาศ ready. Admins.can_correct ที่หายจะถูกเพิ่มเป็นช่องว่าง (ไม่อนุญาตโดยปริยาย). Revocation sessions เดิมใน schema upgrade. ผูก SCHEMA_DB กับ SPREADSHEET_ID.

หากพบ header ซ้ำ, ID ซ้ำ, คีย์เดิมที่จำเป็นหาย หรือ reference กิจกรรมผิด ให้หยุดแล้วแก้ที่สำเนาทดสอบ/ตรวจไฟล์สำรองก่อนรันอีกครั้ง. ไม่มีการลบ/merge records ให้อัตโนมัติ. สำหรับชีตที่ใช้ชื่อหรือโครงสร้างอื่นนอก schema เดิม ต้อง map ข้อมูลก่อน ไม่อนุมานให้เอง.

### Performance และสิทธิ์
Header mapping และ row cache ต่อ execution; อ่านช่วงใช้จริง, เขียนกลุ่มคอลัมน์/แถว contiguous ด้วย setValues, ไม่แตะคอลัมน์เสริม. Cache presentation keyed by schema binding + GAS_BUILD + revision รายชีต; invalidation หลัง flush. สิทธิ์ผู้ดูแลและ attendance ไม่ยืนยันด้วย cache. ห้ามแชร์ Spreadsheet/Drive backup/Script Properties แก่บุคคลทั่วไป.
