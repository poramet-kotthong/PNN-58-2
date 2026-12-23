# ติดตั้ง PNN Attendance System 3.0 บน Staging

รุ่นส่งมอบ 3.0.0 · Build 12d23a252d30 · GAS 30fc73ca4b9b · Schema 3

เริ่มด้วย Spreadsheet ว่าง บัญชีจำลอง และ Netlify แยกจากเว็บไซต์เดิม ห้ามใช้ค่าลับจริงกับ Preview ที่เปิดให้ผู้ร่วมพัฒนาหรือ Pull Request ที่ไม่เชื่อถือ หากมีฐานเดิมให้อ่าน MIGRATION_GUIDE.md ก่อนทำขั้นตอนที่เกี่ยวข้อง

## 1. เตรียมไฟล์

1. แตก ZIP เข้าโฟลเดอร์ PNN-58 ตรวจว่า netlify.toml อยู่ระดับเดียวกับ public, netlify, google-apps-script และ tests
2. ชุดนี้สร้างไฟล์รุ่นแล้ว หากเปลี่ยนโค้ดให้รัน npm run build ในโฟลเดอร์ที่มี package.json ก่อนคัดลอกไฟล์ไป Apps Script ทุกครั้ง เก็บผลการสร้างรวมใน commit เดียวกัน
3. สร้าง API_KEY ด้วยตัวจัดการรหัสผ่านหรือรันคำสั่งด้านล่างในเครื่องส่วนตัว เก็บค่านี้เฉพาะใน Script Properties และ Environment ของ Netlify ห้ามส่งมาทางแชต

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

## 2. Google Sheets และ Apps Script

1. สร้างชีตทดสอบ ตั้งเขตเวลาเป็นกรุงเทพฯ จดค่าระหว่าง /d/ และ /edit ใน URL ชีตไว้ส่วนตัว จำกัดการแชร์เฉพาะผู้ดูแลฐาน
2. เปิด Extensions → Apps Script ในโปรเจกต์ทดสอบ แทนที่ Code.gs เพิ่ม Attendance.gs, Admin.gs และ Integrity.gs โดยเลือกประเภท Script คัดลอกจาก google-apps-script ทั้งสี่ไฟล์ ห้ามมี doPost หรือฟังก์ชันเดิมซ้ำ
3. เข้า Project Settings เปิดการแสดง appsscript.json กลับ Editor แล้วแทนที่ Manifest จาก ZIP บันทึกทั้งหมด ตรวจว่า runtime เป็น V8 และ timezone เป็น Asia/Bangkok
4. ที่ Project Settings → Script Properties สร้างค่าตามตาราง

| ชื่อ | ค่าที่ต้องใส่ |
|---|---|
| SPREADSHEET_ID | ID ของชีตทดสอบ |
| API_KEY | ค่าสุ่มของ Staging |
| BOOTSTRAP_USERNAME | ชื่อบัญชีแรก 3–50 ตัว ภาษาอังกฤษ ตัวเลข จุด ขีดกลาง หรือขีดล่าง เฉพาะฐานว่าง |
| BOOTSTRAP_PASSWORD | รหัสสุ่มไม่ซ้ำ 16–200 ตัว เฉพาะฐานว่าง |
| AUTH_PEPPER | ฐานใหม่ให้ setup สร้างเอง ฐานเก่าต้องใช้ค่าเดิมทุกตัวก่อน migrate |
| IMAGE_FOLDER_ID | เลือกได้ ใช้โฟลเดอร์ Drive ส่วนตัวของ Staging ถ้าเว้นไว้จะสร้างเมื่ออัปโหลดครั้งแรก |

5. ฐานใหม่เลือก setup แล้ว Run อนุญาตสิทธิ์ Sheets และ Drive ตาม Manifest รัน validateDatabase ดู Execution log ต้องมี errors ว่างและครบ 11 ชีต ตรวจ BACKUP_ID ใน Script Properties เก็บไฟล์สำรองเป็นส่วนตัว
6. สำหรับฐานที่ยังไม่มีสมาชิกและฝ่าย เลือก installDepartments เพื่อเพิ่ม 11 ฝ่ายเริ่มต้นครั้งเดียว หรือเพิ่มผ่านเมนูจัดการฝ่ายภายหลัง จากนั้นรัน bootstrapAdmin เฉพาะเมื่อยังไม่มีบัญชี ตรวจว่าค่ารหัสผ่านชั่วคราวถูกลบ เก็บ AUTH_PEPPER ให้ปลอดภัยรวมถึงสำเนาแยกจากชีต
7. เลือก Deploy → New deployment → Web app กำหนด Execute as เจ้าของที่เข้าถึงชีตและภาพได้ กำหนดการเข้าถึง Anyone เฉพาะเมื่อองค์กรอนุญาตให้ Netlify เรียกจากเซิร์ฟเวอร์โดยไม่มี Google Login หากนโยบายบล็อกให้หยุดขั้นนี้และปรึกษาผู้ดูแล Workspace ห้ามแชร์ Spreadsheet สาธารณะ
8. กด Deploy คัดลอก URL ที่ลงท้าย /exec ไปเป็น GAS_URL หากอัปเดตรอบถัดไปใช้ Deploy → Manage deployments → Edit → New version → Deploy เก็บ URL เดิมได้เมื่อแก้ deployment เดิม การกดบันทึกไฟล์อย่างเดียวยังไม่อัปเดต Web App ที่เผยแพร่

## 3. GitHub

1. ตรวจว่าการ push ไป Branch ทดสอบไม่ได้เชื่อมกับฐานจริง เลือก main แล้วสร้าง Branch ใหม่ เช่น feature/pnn-3-staging แยกจาก main
2. ใช้ Add file → Upload files บน Branch ใหม่นี้ อัปโหลดเนื้อหาภายใน PNN-58 รักษาโครงสร้างโฟลเดอร์รวมถึงไฟล์จุด ถ้าเบราว์เซอร์ซ่อนไฟล์จุดให้ใช้ Git บนเครื่องแทน ตรวจว่าไม่มีไฟล์ .env จริง
3. ตรวจ diff ลบหรือย้ายไฟล์เก่าที่เลิกใช้จาก Branch ทดสอบเท่านั้น โดยเฉพาะ README-UPDATE.txt รุ่น 2 และไฟล์ public เก่าที่ไม่อยู่ในชุดนี้ เก็บประวัติไว้ใน Git ตรวจว่าไม่มี PNN-58 ซ้อนสองชั้นก่อน Commit
4. หากใช้ Git ให้ clone ต้นฉบับ สร้าง Branch แล้ววางไฟล์จาก ZIP ทับเฉพาะโค้ดใน working tree บน Branch ใหม่ จากนั้นตรวจการเปลี่ยนแปลงก่อนแต่ละคำสั่ง

```sh
git clone https://github.com/poramet-kotthong/PNN-58.git
cd PNN-58
git switch -c feature/pnn-3-staging
```

หลังวางไฟล์แล้วจึงรัน

```sh
npm run build
npm test
git status --short
git add .gitattributes .gitignore .env.example public netlify google-apps-script tests netlify.toml build.cjs package.json *.md
git diff --cached --stat
git commit -m "Stage PNN Attendance 3.0"
git push -u origin feature/pnn-3-staging
```

## 4. Netlify

1. ใช้โปรเจกต์ Staging แยก เลือก Import an existing project → GitHub → PNN-58 เลือก Branch ทดสอบที่เพิ่งสร้าง ระวังอย่าสลับ Branch ของเว็บไซต์ใช้งานจริง
2. Base directory เป็นราก Repository, Build command เป็น npm run build, Publish directory เป็น public และ Functions directory เป็น netlify/functions ตรวจค่า netlify.toml และ Node 22 หลีกเลี่ยงการลากเฉพาะ public ไป Deploy เพราะจะไม่มี Function
3. ตั้ง GAS_URL และ API_KEY ใน Environment variables สำหรับบริบท Staging ที่ Functions อ่านได้ ตรวจค่า API_KEY ให้ตรงกัน ไม่มีอัญประกาศหรือช่องว่างเกิน ไม่ใส่ค่าไว้ใน netlify.toml
4. สร้าง Deploy ของ Branch ทดสอบ ตรวจ Commit SHA และ Build log จากนั้นเปิด URL HTTPS ของ Staging ต่อท้าย /api/health ตรวจ success, data.database, data.gas และ data.proxy รวมทั้ง data.build และ data.gasBuild เทียบกับ netlify/release.json
5. เปิด /admin.html เข้าระบบ ตรวจเมนูสถานะระบบ เทียบ View Source ของทั้งสี่หน้ากับ PNN-HTML-3.0.0 และ Build ID เดียวกัน หากไม่ตรงหยุดบันทึกและดู TROUBLESHOOTING.md
6. ทดสอบตาม TEST_REPORT.md ด้วยบัญชีและข้อมูลจำลอง เมื่อมีข้อผิดพลาดห้ามสลับระบบจริง การย้ายฐานจริงและเปิด Production ต้องได้รับอนุญาตแยก

## เอกสารผู้ให้บริการ

- [Apps Script Web Apps](https://developers.google.com/apps-script/guides/web)
- [การจัดการ Deployment](https://developers.google.com/apps-script/concepts/deployments)
- [Environment ของ Netlify Functions](https://docs.netlify.com/build/functions/environment-variables/)
- [เพิ่มไฟล์ใน GitHub](https://docs.github.com/en/repositories/working-with-files/managing-files-in-a-repository/adding-a-file-to-a-repository)
