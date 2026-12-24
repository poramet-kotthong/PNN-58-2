function proof(a, d) {
  const hash = (p) =>
    crypto
      .createHash('sha256')
      .update(p || '')
      .digest('hex');
  return ['login', 'saveAdmin', 'changePassword'].includes(a)
    ? { ...d, proof: hash(d.newPassword || d.password), oldProof: hash(d.oldPassword) }
    : d;
}
/* In-memory Apps Script service doubles for automated tests ONLY.
 * No production page or backend reads these fixtures.
 */
const vm = require('node:vm'),
  fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
function createEmulator() {
  let epoch = Date.parse('2027-01-01T01:00:00Z'),
    locked = false;
  const metrics={openById:0,getSheetByName:0,getRange:0,read:0,write:0,format:0,flush:0,metadata:0,sheetCreate:0,cacheHit:0,cacheMiss:0};
  const zero=()=>{for(const k of Object.keys(metrics))metrics[k]=0;};
  const props = new Map([
      ['API_KEY', 'test-secret'],
      ['BOOTSTRAP_USERNAME', 'admin'],
      ['BOOTSTRAP_PASSWORD', 'test-only-password-123'],
    ]),
    cache = new Map(),
    files = new Map();
  const fmt = (d, zone, pattern) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      })
        .formatToParts(d)
        .map((x) => [x.type, x.value]),
    );
    return pattern.replace(
      /yyyy|MM|dd|HH|mm|ss/g,
      (x) => ({ yyyy: p.year, MM: p.month, dd: p.day, HH: p.hour, mm: p.minute, ss: p.second })[x],
    );
  };
  class TestDate extends Date {
    constructor(...a) {
      super(...(a.length ? a : [epoch]));
    }
    static now() {
      return epoch;
    }
  }
  class Sheet {
    constructor(name) {
      this.name = name;
      this.data = [];
      this.maxRows = 1000;
      this.maxCols = 26;
    }
    getLastRow() {
      metrics.metadata++;
      let n = this.data.length;
      while (n && !this.data[n - 1]?.some((x) => x !== '' && x != null)) n--;
      return n;
    }
    getLastColumn() {
      metrics.metadata++;
      return this.data.reduce((m, r) => Math.max(m, r.length), 0);
    }
    getMaxRows() {
      metrics.metadata++;
      return this.maxRows;
    }
    getMaxColumns() {
      metrics.metadata++;
      return this.maxCols;
    }
    insertRowsAfter(_, n) {
      metrics.metadata++;
      this.maxRows += n;
    }
    insertColumnsAfter(_, n) {
      metrics.metadata++;
      this.maxCols += n;
    }
    setFrozenRows() {metrics.metadata++;}
    getDataRange() {
      return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn()));
    }
    getRange(y, x, h = 1, w = 1) {
      metrics.getRange++;
      const self = this;
      return {
        setNumberFormat() {
          metrics.format++;
          return this;
        },
        getDisplayValues() {
          metrics.read++;
          return Array.from({ length: h }, (_, i) =>
            Array.from({ length: w }, (_, j) => String(self.data[y + i - 1]?.[x + j - 1] ?? '')),
          );
        },
        setValues(data) {
          metrics.write++;
          for (let i = 0; i < h; i++) {
            self.data[y + i - 1] ??= [];
            for (let j = 0; j < w; j++) {
              let v = String(data[i][j] ?? '');
              self.data[y + i - 1][x + j - 1] = v.startsWith("'") ? v.slice(1) : v;
            }
          }
          return this;
        },
        setValue(v) {
          return this.setValues([[v]]);
        },
      };
    }
  }
  const sheets = new Map(),
    db = {
      getId: () => 'test-db',
      getSheetByName: (n) => {metrics.getSheetByName++;return sheets.get(n)||null;},
      getSheets:()=>{metrics.metadata++;return [...sheets.values()];},
      insertSheet: (n) => {
        metrics.sheetCreate++;
        const s = new Sheet(n);
        sheets.set(n, s);
        return s;
      },
      setSpreadsheetTimeZone() {},
    };
  const util = {
    getUuid: () => crypto.randomUUID(),
    formatDate: fmt,
    DigestAlgorithm: { SHA_256: 'SHA256' },
    Charset: { UTF_8: 'UTF8' },
    computeDigest: (_, s) => Array.from(crypto.createHash('sha256').update(s).digest()),
    computeHmacSha256Signature: (v, k) => Array.from(crypto.createHmac('sha256', k).update(v).digest()),
    base64EncodeWebSafe: (b) => Buffer.from(b).toString('base64url'),
    base64Encode: (b) => Buffer.from(b).toString('base64'),
    base64Decode: (s) => Array.from(Buffer.from(s, 'base64')),
    newBlob: (bytes, mime, name) => ({ getBytes: () => bytes, mime, name }),
  };
  const folder = {
    getId: () => 'test-folder',
    createFile: (blob) => {
      const id = crypto.randomUUID();
      files.set(id, { getId: () => id, getBlob: () => blob });
      return files.get(id);
    },
  };
  const context = vm.createContext({
    console,
    Date: TestDate,
    Utilities: util,
    SpreadsheetApp: { getActiveSpreadsheet: () => db, openById: () => {metrics.openById++;return db;}, flush() {metrics.flush++;} },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => props.get(k) || null,
        getProperties:()=>Object.fromEntries(props),
        setProperties:o=>Object.entries(o).forEach(([k,v])=>props.set(k,String(v))),
        setProperty: (k, v) => props.set(k, String(v)),
        deleteProperty: (k) => props.delete(k),
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => {
          if (locked) return false;
          locked = true;
          return true;
        },
        releaseLock: () => {
          locked = false;
        },
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => {
          let v = cache.get(k);
          if(v&&v.exp>epoch){metrics.cacheHit++;return v.value;}metrics.cacheMiss++;return null;
        },
        put: (k, v, ttl) => cache.set(k, { value: v, exp: epoch + ttl * 1000 }),
      }),
    },
    DriveApp: {
      getFolderById: () => folder,
      createFolder: () => folder,
      getFileById: (id) => files.get(id) || { makeCopy: () => ({ getId: () => 'backup-test' }) },
    },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text) => ({
        text,
        setMimeType() {
          return this;
        },
      }),
    },
  });
  for (const f of ['Code.gs', 'Attendance.gs', 'Admin.gs'])
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../google-apps-script', f), 'utf8'), context, {
      filename: f,
    });
  const call = (action, data = {}, token = '', key = 'test-secret', ip = '10.0.0.1') =>
    JSON.parse(
      context.doPost({
        postData: {
          contents: JSON.stringify({
            ...require('../netlify/release.json'),
            action: 'v4',
            command: action,
            data: proof(action, data),
            token,
            key,
            ip,
          }),
        },
      }).text,
    );
  return {
    context,metrics,zero,
    db,
    sheets,
    props,
    cache,
    call,
    setTime: (s) => {
      epoch = Date.parse(s);
    },
    run: (s) => vm.runInContext(s, context),
    seed: (name, headers, records) => {
      const sheet = db.insertSheet(name);
      sheet.data = [headers, ...records];
    },
    getRows: (n) => JSON.parse(JSON.stringify(context.rows(n))),
  };
}
module.exports = { createEmulator };
