# Schema 3 · Google Sheets

อ้างอิงหัวคอลัมน์จริงจาก Code.gs ใช้ชื่อคอลัมน์ในการอ่าน คอลัมน์เพิ่มเติมของเจ้าของข้อมูลคงไว้และไม่ถูกส่งผ่าน API ทั่วไป

| ชีต | หัวคอลัมน์ |
|---|---|
| Students | student_id, full_name, nickname, year, faculty, department, status, profile_image, updated_at |
| Attendance | attendance_id, event_id, student_id, date, check_in_time, status, created_at, updated_at, updated_by, reason |
| Events | event_id, event_name, event_date, start_time, late_time, end_time, event_status, created_at, description, mode, archived, eligible_departments, pin_hash, poster, snapshot_at, snapshot_source, updated_at |
| Departments | department_id, department_name, status, updated_at |
| Settings | setting_key, setting_value |
| AuditLogs | log_id, admin_id, action, target_id, old_value, new_value, timestamp, reason |
| Admins | admin_id, username, display_name, role, status, salt, password_hash, created_at, updated_at, can_correct |
| Sessions | session_id, admin_id, token_hash, expires_at, revoked, created_at |
| EventMembers | event_id, student_id, full_name, nickname, year, faculty, department, snapshot_at |
| Announcements | announcement_id, title, body, image, start_at, end_at, status, updated_at |
| Images | image_id, drive_id, mime, visibility, created_at, owner_id |

## ข้อกำหนด

- Students ใช้ student_id แบบข้อความ 000000000-0 ตรวจความซ้ำหลังตัดขีดและช่องว่าง ส่วน status ใช้ active หรือ inactive ชื่อฝ่ายใน Students ต้องตรงกับ Departments
- Departments ใช้ department_id แบบ UUID สำหรับรายการใหม่ ตรวจชื่อซ้ำโดย normalize และตัดช่องว่าง ชื่อห่างกันหนึ่งตัวอักษรต้องยืนยันเพิ่ม กลไกนี้ไม่ตรวจคำพ้องหรือการสะกดผิดทุกแบบ
- Events ใช้ event_id เป็นคีย์ ชื่อซ้ำได้ event_date เป็น yyyy-MM-dd และ start_time ≤ late_time ≤ end_time ภายในวันเดียวกัน start_time ต้องน้อยกว่า end_time แบบเวลา HH:mm โหมด auto, manual_open, manual_closed และ archived แยกสถานะออกจากการจัดเก็บ
- EventMembers และ Attendance ไม่ซ้ำตามคู่ event_id และ student_id การอ้างอิงใบรับใช้ attendance_id ค่าจริงใน Attendance ใช้ มา, มาสาย, ลา, ขาด, ยังไม่เช็กชื่อ หรือสถานะเพิ่มเติมที่กำหนด การคำนวณขาดหลังปิดไม่เขียนแถวขาดทับข้อมูลเก่า
- Admins เพิ่ม can_correct ให้ REGISTRATION_STAFF ช่องว่างหมายถึงไม่มีสิทธิ์แก้ username ไม่ซ้ำ Session เก็บ token_hash และ expires_at เป็นมิลลิวินาที Session เดิมถูกเพิกถอนเมื่อย้ายรุ่น
- Settings ใช้ setting_key ไม่ซ้ำ active_event_id เป็นกิจกรรมหลัก, public_list ใช้ off/count/names, live_groups เปิดยอดรายฝ่าย, checkin_enabled เปิดรับ, pin_enabled เปิดตรวจ PIN, extra_states คั่นด้วย | และ footer เป็นข้อความท้ายเว็บ
- Announcements ตรวจช่วง start_at ถึงก่อน end_at เวลาท้องถิ่น Images เก็บการอ้างอิง Drive ในฐาน ใช้ img ตามด้วยเครื่องหมายทวิภาคและ image_id ในช่องรูป AuditLogs บันทึกผู้แก้ เวลา และเหตุผล จำกัดการเข้าถึงทั้งชีต
- Script Properties ใช้ SCHEMA_VERSION, SCHEMA_DB, BACKUP_ID, BACKUP_SOURCE และค่าติดตั้งใน DEPLOYMENT_GUIDE.md ห้ามนำสำเนาฐานหรือไฟล์ส่งออกไปเก็บใน public
