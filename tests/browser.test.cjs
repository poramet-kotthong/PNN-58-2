/** Runs the real browser pages against the in-memory test backend.
 * Run separately: npm run test:browser (requires Playwright and Chromium).
 */
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  http = require('node:https'),
  fs = require('node:fs'),
  path = require('node:path');
const { chromium } = require('playwright'),
  { createEmulator } = require('./emulator.cjs');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};
test('real public and admin pages: check-in confirmation, duplicate, filters, 11 menus, QR, mobile', async () => {
  const e = createEmulator();
  e.run('setup()');
  e.run('bootstrapAdmin()');
  const saved = e.sheets.get('Admins').data[1].slice();
  const token = e.call('login', { username: 'admin', password: 'test-only-password-123' }).data.token;
  const ok = (a, d) => {
    const r = e.call(a, d, token);
    assert.equal(r.success, true, JSON.stringify(r));
    return r.data;
  };
  ok('saveDepartment', { department_name: 'วิชาการ' });
  ok('saveStudent', {
    student_id: '0123456789',
    full_name: 'นักศึกษา ทดสอบ',
    department: 'วิชาการ',
    year: '1',
    faculty: 'วิทยาศาสตร์',
    status: 'active',
  });
  const event = ok('saveEvent', {
    event_name: 'กิจกรรมทดสอบระบบ',
    event_date: '2027-01-01',
    start_time: '08:00',
    late_time: '09:00',
    end_time: '10:00',
    pinAction: 'set',
    pin: '1234',
    description: 'ระบบทดสอบอัตโนมัติเท่านั้น',
  }).id;
  ok('openEvent', { eventId: event });
  ok('saveSettings', { public_list: 'names' });
  e.sheets.get('Admins').data[1] = saved;
  const { handler } = require('../netlify/functions/api');
  process.env.GAS_URL = 'https://script.google.com/macros/s/TEST/exec';
  process.env.API_KEY = e.props.get('API_KEY');
  const originalFetch = global.fetch;
  global.fetch = async (_, o) => ({
    ok: true,
    json: async () => JSON.parse(e.context.doPost({ postData: { contents: o.body } }).text),
  });
  const root = path.resolve(__dirname, '../public');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'pnn-test-'));
  require('node:child_process').execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-keyout',
      'key.pem',
      '-out',
      'cert.pem',
      '-days',
      '1',
      '-nodes',
      '-subj',
      '/CN=localhost',
    ],
    { cwd: dir, stdio: 'ignore' },
  );
  const tls = {
    key: fs.readFileSync(path.join(dir, 'key.pem')),
    cert: fs.readFileSync(path.join(dir, 'cert.pem')),
  };
  fs.rmSync(dir, { recursive: true });
  const server = http.createServer(tls, async (req, res) => {
    if (req.url === '/.netlify/functions/api') {
      let chunks = [];
      for await (const c of req) chunks.push(c);
      try {
        const response = await handler({
          httpMethod: 'POST',
          headers: req.headers,
          body: Buffer.concat(chunks).toString(),
        });
        if (response.statusCode !== 200) console.log(response.body);
        res.writeHead(response.statusCode, response.headers);
        res.end(response.body);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
      return;
    }
    const file = path.resolve(
      root,
      '.' + (req.url.split('?')[0] === '/' ? '/index.html' : req.url.split('?')[0]),
    );
    if (!file.startsWith(root + '/') || !fs.existsSync(file)) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'https://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    });
    const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 1366, height: 900 } }),
      errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.setDefaultTimeout(8000);
    await page.goto(base + '/index.html');
    await page.locator('#find:enabled').waitFor();
    await page.locator('#student-id').fill('0123456789');
    await page.locator('#find').click();
    await page.locator('#confirm:visible').waitFor();
    assert.match(await page.locator('#student-details').innerText(), /น\. ท\./);
    await page.locator('#pin').fill('1234');
    await page.locator('#save-check').click();
    await page.locator('#receipt:visible').waitFor();
    assert.match(await page.locator('#receipt').innerText(), /บันทึกการเช็กชื่อสำเร็จ/);
    await page.locator('#home-check').click();
    await page.locator('#student-id').fill('0123456789');
    await page.locator('#find').click();
    await page.locator('#pin').fill('1234');
    await page.locator('#save-check').click();
    await page.locator('#receipt:visible').waitFor();
    assert.match(await page.locator('#receipt').innerText(), /คุณเช็กชื่อไว้แล้ว/);
    assert.equal(e.getRows('Attendance').length, 1);
    await page.goto(base + '/list.html');
    await page.locator('#results table').waitFor();
    assert.match(await page.locator('#results').innerText(), /น\. ท\./);
    assert.doesNotMatch(await page.locator('#results').innerText(), /012345678/);
    await page.goto(base + '/admin.html');
    await page.locator('#username').fill('admin');
    await page.locator('#password').fill('test-only-password-123');
    await page.locator('#login-btn').click();
    await page.locator('#dash-data .team').waitFor();
    assert.equal(await page.locator('[data-section]').count(), 11);
    // Logged-in staff can see the full current roster; anonymous view above remains masked.
    await page.getByRole('link', { name: 'รายชื่อสดทีมทะเบียน' }).click();
    await page.locator('.roster-group').waitFor();
    assert.match(await page.locator('#results').innerText(), /นักศึกษา ทดสอบ/);
    assert.match(await page.locator('#results').innerText(), /012345678-9/);
    assert.match(await page.locator('#results').innerText(), /1\/1/);
    assert.ok(
      (await page.context().cookies()).some((c) => c.name === '__Host-pnn4' && c.httpOnly && c.secure),
    );
    await page.locator('#q').fill('0123456789');
    await page.locator('#sort').selectOption('student_id');
    const downloaded = page.waitForEvent('download');
    await page.locator('#export').click();
    const csv = fs.readFileSync(await (await downloaded).path(), 'utf8');
    assert.ok(csv.includes('012345678-9'));
    await page.locator('#collapse-all').click();
    ok('updateAttendanceStatus', {
      eventId: event,
      studentId: '0123456789',
      status: 'มาสาย',
      reason: 'ตรวจสอบการอัปเดต',
    });
    await page.waitForFunction(() => rosterData?.summary?.counts['มาสาย'] === 1, null, { timeout: 35000 });
    assert.equal(await page.locator('#q').inputValue(), '0123456789');
    assert.equal(await page.locator('#sort').inputValue(), 'student_id');
    await page.context().setOffline(true);
    await page.locator('#refresh-list').click();
    await page.locator('#live-update.warning').waitFor();
    await page.context().setOffline(false);
    await page.locator("#refresh-list").click();
    await page.locator('#live-update.success').waitFor();
    assert.equal(await page.locator('details.roster-group[open]').count(), 0);
    await page.locator('#expand-all').click();
    assert.equal(await page.locator('details.roster-group[open]').count(), 1);
    await page.goto(base + '/admin.html');
    await page.locator('#dash-data .team').waitFor();

    if (process.env.PNN_SCREENSHOT_DIR) {
      fs.mkdirSync(process.env.PNN_SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({ path: path.join(process.env.PNN_SCREENSHOT_DIR, 'admin.png'), fullPage: true });
    }
    for (const [id, selector] of [
      ['events', '#ev-res table'],
      ['students', '#stu-res table'],
      ['attendance', '#report-res table'],
      ['departments', '#dept-res table'],
      ['reports', '#report-res table'],
      ['announcements', '#ann-res table'],
      ['settings', '#settings-form'],
      ['admins', '#admins-res table'],
      ['audit', '#audit-res table'],
      ['health', '#health table'],
    ]) {
      await page.locator('[data-section="' + id + '"]').click();
      await page.locator(selector).waitFor();
      assert.equal(await page.locator('#workspace .notice.error').count(), 0, id);
    }
    await page.locator('[data-section="students"]').click();
    await page.locator('#import-students').click();
    await page
      .locator('#csv-file')
      .setInputFiles({
        name: 'students.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(
          'student_id,full_name,department\n0000000011,ชื่อ ทดลอง,วิชาการ\n0123456789,ซ้ำ,วิชาการ',
        ),
      });
    await page.locator('#preview-csv').click();
    await page.locator('#commit-csv:enabled').waitFor();
    page.once('dialog', (d) => d.accept());
    await page.locator('#commit-csv').click();
    await page.waitForFunction(() => document.querySelector('#csv-result')?.innerText.includes('นำเข้าแล้ว'));
    assert.equal(e.getRows('Students').length, 2);
    await page.locator('#modal-close').click();
    assert.ok(await page.evaluate(() => csvCell(' =2+3').startsWith(String.fromCharCode(34, 39))));
    await page.locator('[data-section="events"]').click();
    await page.locator('[data-action=qr]').first().click();
    await page.locator('#qr-canvas').waitFor();
    assert.equal(await page.locator('#qr-canvas').evaluate((c) => c.width), 360);
    await page.locator('#modal-close').click();
    await page.locator('[data-section="events"]').click();
    await page.locator('#new-event').click();
    await page.locator('[name=event_name]').fill('ทดสอบสร้างจากเว็บ');
    await page.locator('[name=event_date]').fill('2027-01-02');
    await page.locator('#save-edit').click();
    await page.locator('#modal').waitFor({ state: 'hidden' });
    await page.getByText('ทดสอบสร้างจากเว็บ', { exact: true }).waitFor();
    e.setTime('2027-01-01T01:00:06Z');
    await page.goto(base + '/live.html');
    await page.waitForFunction(() => document.getElementById('live-total').textContent === '1');
    assert.equal(await page.locator('#live-progress').evaluate(e=>e.value),100);
    assert.match(await page.locator('#live-percent').innerText(),/100%/);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base + '/index.html');
    await page.locator('#find:enabled').waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    if (process.env.PNN_SCREENSHOT_DIR)
      await page.screenshot({
        path: path.join(process.env.PNN_SCREENSHOT_DIR, 'mobile.png'),
        fullPage: true,
      });
    for (const width of [360, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 940 });
      for (const [name, selector] of [
        ['index', '#find:enabled'],
        ['list', '.roster-group'],
        ['admin', '.team'],
        ['live', '#qr:visible'],
      ]) {
        await page.goto(base + '/' + name + '.html');
        await page.locator(selector).first().waitFor();
        await page.evaluate(() => document.fonts.ready);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        console.log(name, width, overflow);
        assert.ok(overflow <= 1, name + ' ' + width + ' overflow ' + overflow);
        if (process.env.PNN_SCREENSHOT_DIR && [360, 1440].includes(width))
          await page.screenshot({
            path: path.join(process.env.PNN_SCREENSHOT_DIR, name + width + '.png'),
            fullPage: true,
          });
      }
    }
    await page.goto(base + '/index.html');
    await page.locator('#find:enabled').waitFor();
    await page.locator('[data-theme-toggle]').click();
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    ok('closeEvent', { eventId: event });
    await page.reload();
    await page.locator('.badge.CLOSED').waitFor();
    assert.equal(await page.locator('#find').isDisabled(), true);
    await page.goto(base + '/admin.html');
    await page.locator('.team').first().waitFor();
    await page.locator('#logout').click();
    await page.locator('#login-form').waitFor();
    assert.ok(!(await page.context().cookies()).some((c) => c.name === '__Host-pnn4'));
    assert.deepEqual(errors, []);
  } finally {
    global.fetch = originalFetch;
    if (browser) await browser.close();
    await new Promise((r) => server.close(r));
  }
});
