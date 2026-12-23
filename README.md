# PNN Attendance System 3.0

ชมรมประสานงานนักศึกษาเพื่อน้องผู้ด้อยโอกาสทางการศึกษา มหาวิทยาลัยขอนแก่น

ชุดติดตั้งสำหรับ Staging ใช้ Google Sheets, Apps Script และ Netlify ตรวจสอบผลจริงใน [รายงานทดสอบ](TEST_REPORT.md) ก่อนตัดสินใจเปิดใช้ เลขรุ่นอยู่ใน package.json ส่วน Build ID ดูใน netlify/release.json

## เริ่มต้น

1. อ่าน [ผลวิเคราะห์และสถาปัตยกรรม](ARCHITECTURE.md) และ [คู่มือย้ายข้อมูล](MIGRATION_GUIDE.md) ก่อนเปิดชุดข้อมูลใด ๆ เริ่มที่ชีตว่างและบัญชีทดสอบเสมอ
2. ทำตาม [คู่มือติดตั้ง](DEPLOYMENT_GUIDE.md) ให้ครบทั้ง Apps Script, GitHub และ Netlify ใส่ค่าแยกสำหรับ Staging ห้ามอัปโหลดไฟล์ .env
3. เปิด admin.html ตรวจสถานะระบบ เพิ่มฝ่ายและสมาชิก แล้วสร้างกิจกรรมตาม [คู่มือใช้งาน](USER_GUIDE.md)
4. ตรวจผลเทียบกับ [โครงสร้างข้อมูล](DATABASE_SCHEMA.md) และ [API](API_DOCUMENTATION.md) หากพบปัญหาให้ดู [วิธีแก้](TROUBLESHOOTING.md)

## ไฟล์และปลายทาง

อัปโหลดเนื้อหาภายใน PNN-58 ทั้งชุดไว้ที่รากของ Branch ทดสอบ ห้ามนำทั้ง Repository ไปเป็น Publish directory

| ไฟล์ | ปลายทางและหน้าที่ |
|---|---|
| public/index.html, public/checkin.js | Netlify หน้าเช็กชื่อและใบรับ |
| public/list.html, public/list.js | Netlify หน้าสาธารณะและศูนย์ทะเบียนเมื่อเข้าสู่ระบบ |
| public/admin.html, public/admin.js, public/overview.js | Netlify หน้าผู้ดูแลและ Dashboard |
| public/live.html, public/live.js | Netlify จอโปรเจกเตอร์ |
| public/app.js, public/release.js | ส่วนกลางและรุ่นจาก Build |
| public/qr.js, public/icons.js, public/style.css | QR ในเครื่อง ไอคอน และรูปแบบหน้า |
| public/assets/NotoSansThai-Regular.ttf, NotoSansThai-Bold.ttf, FONT-LICENSE.txt, ICON-LICENSE.txt | คงไว้ด้วยกันใน public/assets รวมสิทธิ์ฟอนต์และไอคอน |
| google-apps-script/Code.gs | คัดลอกลง Apps Script ชื่อ Code ควบคุม API การยืนยันตัวตนและ Schema |
| google-apps-script/Attendance.gs | Apps Script ชื่อ Attendance คุมเวลา สิทธิ์ และการลงชื่อ |
| google-apps-script/Admin.gs | Apps Script ชื่อ Admin งานทะเบียนและรายงาน |
| google-apps-script/Integrity.gs | Apps Script ชื่อ Integrity ตรวจข้อมูล สถานะระบบและจอ Live |
| google-apps-script/appsscript.json | Manifest ของ Apps Script |
| netlify/functions/api.js | Netlify Function รับคำขอ |
| netlify/credentials.js, netlify/release.json | โมดูลฝั่งเซิร์ฟเวอร์ เก็บนอก public |
| package.json, build.cjs, netlify.toml | ราก Repository กำหนดรุ่น คำสั่งสร้าง และเส้นทาง |
| .gitignore, .gitattributes, .env.example | ราก Repository ป้องกันไฟล์ลับ กำหนด LF และตัวอย่างชื่อค่า |
| tests/emulator.cjs, backend.test.cjs, system.test.cjs, browser.test.cjs | เก็บใน tests เท่านั้น ข้อมูลจำลองทั้งหมดอยู่ที่นี่ |
| ไฟล์ .md ทุกไฟล์ | เอกสารที่ราก Repository รวม [ประวัติรุ่น](CHANGELOG.md) |

## ทดสอบในเครื่อง

ใช้ Node 22 หรือใหม่กว่าและ OpenSSL สำหรับใบรับรองชั่วคราวของ Browser test

```sh
npm install
npm run build
npm test
npx playwright install chromium
npm run test:browser
```

กำหนด CHROMIUM_PATH หากมี Chromium อยู่แล้ว ชุดทดสอบจำลอง Google Services ในหน่วยความจำและรัน HTTPS ที่ loopback เท่านั้น เปิด index.html ด้วย file:// จะเรียก API ไม่ได้
