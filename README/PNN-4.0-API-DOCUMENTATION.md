# PNN Attendance System 4.0 — API Contract

## Endpoint
`POST /api` (Netlify redirect) หรือ `POST /.netlify/functions/api`; JSON + Header `X-PNN-Client: 4`; same-origin. Public health: `GET /api/health`. Frontend ใช้ `api(action,data)` จาก app.js ซึ่งนำ version/build จาก js/release.js และไม่เก็บ secret.
```json
{"action":"pnn4","command":"getActiveEvent","version":"4.0.0","build":"<จาก netlify/release.json>","data":{}}
```
Proxy ใช้ HttpOnly cookie `__Host-pnn4`; ส่ง `{action:"v4", command, version, gas, data, token, key, ip}` ไป GAS ด้วย TLS; client ห้ามส่ง key/token/proof เอง. Proxy สร้าง scrypt proof และไม่คืน token จริงแก่ JS. GAS ตรวจ key และ version/GAS_BUILD ก่อน route ทุกครั้ง.
```json
{"success":true,"data":{},"error":null,"message":"สำเร็จ","errorCode":null,"timestamp":"2026-12-24T00:00:00.000Z","proxyVersion":"4.0.0"}
```
เมื่อผิดพลาด: success false, data null, error {code,message}, errorCode + message. GAS response มี version และ gas; Proxy เปรียบเทียบก่อนส่ง. ห้ามใช้ stack trace ใน client.

### สิทธิ์
P = Public; V = authenticated VIEWER/ADMIN/SUPER_ADMIN; E = ADMIN/SUPER_ADMIN; C = E หรือ REGISTRATION_STAFF ที่ can_correct=true; S = SUPER_ADMIN. REGISTRATION_STAFF ใช้ V ได้เฉพาะ sessionInfo/logout/changePassword/getLiveRoster/getEvents. ทุก action ยกเว้น P ต้อง auth จาก Sessions/Admins จริง

### Request/Response
page เริ่ม 1, limit 1–200 (default 25). q คือข้อความค้นหา. `revision` เป็น opaque digest จาก response ก่อนหน้า; ถ้าตรงอาจได้ `{notModified:true,revision,serverTime/asOf}` แทน dataset. TTL cache ระบุในตาราง; ทุก write ทำ invalidation ตามชีต.

| Action | สิทธิ์ | Data parameters หลัก | Response data | Cache |
|---|---|---|---|---|
| health | P | {} | backend, gasBuild, schemaVersion, database installation marker, serverTime, proxy, build | marker |
| getActiveEvent | P | revision? | event,state,summary,settings,announcements,serverTime,revision | 45s |
| getDisplay | P | revision? | event,state,summary,groups,recent,settings,legacy,serverTime,revision | 45s |
| getAttendees | P | page,limit,q,department,status,revision? | eventId,event,mode,items,total,late,filteredTotal,page,limit,departments,revision | 45s |
| getStudentById | P | eventId,studentId | ID, masked name,event,ticket signed 3 min | none |
| saveAttendance | P | eventId,studentId,ticket,pin? | receipt: duplicate,name,event,eventId,date,time,status,reference | none / lock |
| getImage | P | ref (img:UUID) | mime,base64,เฉพาะภาพสาธารณะที่ถูกอ้างอิง | browser memory |
| login | P | username,password | user, expiresAt, signed-in marker + secure cookie | none |
| sessionInfo | V | {} | admin_id,username,display_name,role,status,can_correct,updated_at | none |
| logout | V | {} | loggedOut | none / lock |
| changePassword | V | oldPassword,newPassword | changed; revoke sessions & clear cookie | none / lock |
| getDashboard | V | eventId?,includeOptions?,revision? | member/activity counts,summary,event,byDepartment,recent,latest,eventOptions,trend,asOf,legacy,revision | 20s data only |
| getEvents | V | q,page,limit,archived=all? | paginated event items incl has_pin/state, active | none |
| getStudents | E | page,limit,q,department,faculty,year,status,export? | paged members/filter catalogs, or export items ≤5000 | none |
| getDepartments | V | eventId?,q,page,limit | paged departments/member counts/summary/legacy | 45s |
| getReport | V | eventId?,studentId?,from?,to?,department?,status?,q,page,limit,export? | paged rows,summary,progressSummary,byDepartment,trend,progressByEvent/Department,legacy; export items ≤5000 | none |
| getLiveRoster | V | eventId?,revision? | event,state,summary,groups.members,viewer,extra,asOf,legacy,revision | 20s data only |
| getAuditLogs | S | q,page,limit | paginated audit items | none |
| getSettings | S | {} | settings | none |
| getAnnouncements | E | q,page,limit | paginated announcements | none |
| getPrivateImage | E | ref | mime,base64 | browser session memory |
| saveEvent | E | event_id? (edit),event_name,event_date,start_time,late_time,end_time,description?, eligible_departments[], eligible_students (array or comma/pipe string)?, poster?,pinAction=keep/set/remove,pin?,expected_updated_at? | id | lock |
| copyEvent | E | eventId | id new, no PIN/snapshot/check-in copied | lock |
| selectEvent | E | eventId | id,state; auto + close previous | lock |
| openEvent | E | eventId | id,state; manual only same day before end | lock |
| closeEvent | E | eventId | id | lock |
| archiveEvent | E | eventId | id; preserves rows | lock |
| saveStudent | E | student_id,full_name,nickname?,year?,faculty?,department?,status?,profile_image?,overwrite?,expected_updated_at? | student_id | lock |
| importStudents | E | rows[1..100], preview? | result per row,successCount,failed,preview; no overwrite | lock |
| bulkStudents | E | ids[1..100],status active/inactive | count | lock |
| saveDepartment | E | department_id?,department_name,status?,confirmSimilar?,expected_updated_at? | id | lock |
| updateAttendanceStatus | C | eventId,studentId,status,reason,expected_updated_at? | student_id; audit original and changed values | lock |
| saveAnnouncement | E | announcement_id?,title,body,start_at?,end_at?,image?,status? | id | lock |
| uploadImage | E | mime jpeg/png/webp,base64 <=500KB decoded,private? | ref | lock |
| saveSettings | S | subset of allowed setting keys (schema doc) | updated public settings | lock |
| diagnostics | S | {} | counts,errors,warnings,database,routeCount,version,schemaVersion,activeSuperAdmins | none |
| createBackup | S | {} | completed,at; backup private Drive, no ID returned | lock |
| getAdmins | S | q,page,limit | safe paginated items, no hash/salt/counters | none |
| saveAdmin | S | admin_id?,username,display_name,role,status,can_correct,password? (required for create),expected_updated_at? | id | lock |
| revokeAdmin | S | admin_id | revoked | lock |

Public event fields exclude pin_hash; full student ID is returned only to caller who entered the ID or authorized roles. Public list default count. No photographs/IDs/full names in display payload. Report Viewer excludes reason.

### Error codes
AUTH 401 (login invalid, session expired); FORBIDDEN 403 (role/API key/CSRF); NOT_FOUND 404; RATE_LIMIT 429; CONFLICT 409; VERSION 409; BUSY 503; VALIDATION 400; SCHEMA/NOT_CONFIGURED/CONFIG installation issue; DUPLICATE, SIMILAR, SNAPSHOT_LOCKED, LIMIT; CLOSED, EVENT_CHANGED, NOT_ELIGIBLE, REVERIFY, PIN, RECORDED; INTERNAL 500; OFFLINE/UPSTREAM 502; TIMEOUT 504; METHOD 405. Other domain validation errors map 400. GAS ContentService returns error codes in JSON, Proxy sets HTTP status. Frontend read retry (only selected transient errors), never automatically retry writes. Recheck receipt if network disconnects during check-in.
