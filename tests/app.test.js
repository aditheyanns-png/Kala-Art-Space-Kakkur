import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';
import { createStore, CATEGORIES } from '../src/db.js';
import { createAppHandler } from '../src/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadBrowserStore() {
  const map = new Map();
  const mockLocalStorage = {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
  const sandbox = {
    localStorage: mockLocalStorage,
    crypto: globalThis.crypto,
    TextEncoder: globalThis.TextEncoder,
    Date,
    Math,
    JSON,
    Array,
    Uint8Array,
    Number,
    String,
    Error,
  };
  sandbox.globalThis = sandbox;
  const code = fs.readFileSync(
    path.resolve(__dirname, '..', 'public', 'store.js'),
    'utf-8'
  );
  vm.runInNewContext(code, sandbox);
  return sandbox.KalaStore;
}

function loadBrowserImporter() {
  const sandbox = {
    TextDecoder: globalThis.TextDecoder,
    Date,
    Math,
    JSON,
    Array,
    Uint8Array,
    DataView,
    Map,
    Set,
    Number,
    String,
    Error,
    __nodeInflateRaw: (bytes) => new Uint8Array(zlib.inflateRawSync(bytes)),
  };
  sandbox.globalThis = sandbox;
  const code = fs.readFileSync(
    path.resolve(__dirname, '..', 'public', 'importer.js'),
    'utf-8'
  );
  vm.runInNewContext(code, sandbox);
  return sandbox.KalaImporter;
}

function buildZipBuffer(fileMap) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const [name, content] of Object.entries(fileMap)) {
    const nameBuf = Buffer.from(name, 'utf-8');
    const rawBuf = Buffer.from(content, 'utf-8');
    const compressed = zlib.deflateRawSync(rawBuf);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);

    localParts.push(local, compressed);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(compressed.length, 20);
    cd.writeUInt32LE(rawBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);

    cdParts.push(cd);
    offset += local.length + compressed.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(fileMap).length, 8);
  eocd.writeUInt16LE(Object.keys(fileMap).length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function invokeHandler(handler, { method = 'GET', url = '/', body = null, cookie = '' } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    req.method = method;
    req.url = url;
    req.headers = {};
    if (body) req.headers['content-type'] = 'application/json';
    if (cookie) req.headers.cookie = cookie;

    let statusCode = 200;
    let headers = {};

    const res = {
      writeHead(code, hdrs = {}) {
        statusCode = code;
        headers = hdrs;
      },
      end(chunk) {
        if (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        const text = Buffer.concat(chunks).toString('utf-8');
        let json = null;
        if ((headers['Content-Type'] || '').includes('application/json')) {
          json = JSON.parse(text);
        }
        resolve({ status: statusCode, headers, text, json });
      },
    };

    Promise.resolve(handler(req, res)).catch(reject);
  });
}

test('CATEGORIES contains exact six institute disciplines', () => {
  assert.deepEqual(CATEGORIES, [
    'Music',
    'Drawing',
    'Flute',
    'Tabla',
    'Mridangam',
    'Harmonium',
  ]);
});

test('Browser KalaStore handles auth, categories, admission/monthly fees, CSV, and JSON backup', async () => {
  const store = loadBrowserStore();

  // Unauthenticated initially
  assert.equal(await store.getSessionAdmin(), null);
  await assert.rejects(() => store.loginAdmin('admin', 'wrong'), /Invalid username/);

  // Login with default admin credentials
  const admin = await store.loginAdmin('admin', 'kala@123');
  assert.equal(admin.username, 'admin');
  assert.ok(await store.getSessionAdmin());

  // Change password and verify
  await store.changeAdminPassword('kala@123', 'studio@999');
  store.logoutAdmin();
  assert.equal(await store.getSessionAdmin(), null);
  await assert.rejects(() => store.loginAdmin('admin', 'kala@123'), /Invalid username/);
  await store.loginAdmin('admin', 'studio@999');

  // Create students across separated categories
  const s1 = store.createStudent({
    full_name: 'Meera Menon',
    phone: '9876543210',
    categories: ['Harmonium', 'Music'],
    admission_fee_amount: 500,
    admission_fee_paid: 500,
    monthly_fee_rate: 700,
    initial_monthly_fee: { fee_month: '2026-12', amount: 700, status: 'Paid' },
  });
  assert.equal(s1.student_code, 'KAK-001');
  assert.equal(s1.admission_fee_status, 'Paid');

  const s2 = store.createStudent({
    full_name: 'Dev Krishna',
    categories: ['Mridangam'],
    admission_fee_amount: 600,
    admission_fee_paid: 300,
    monthly_fee_rate: 800,
  });
  assert.equal(s2.student_code, 'KAK-002');
  assert.equal(s2.admission_fee_status, 'Partial');

  assert.equal(store.listStudents({ category: 'Harmonium' }).length, 1);
  assert.equal(store.listStudents({ category: 'Mridangam' }).length, 1);
  assert.equal(store.listStudents({ category: 'Drawing' }).length, 0);

  // Pay monthly fee and check summary
  store.upsertMonthlyFee(s2.id, { fee_month: '2026-12', amount: 800, status: 'Paid' });
  const sum = store.getSummary('2026-12');
  assert.equal(sum.total_students, 2);
  assert.equal(sum.admission_collected, 800);
  assert.equal(sum.admission_pending, 300);
  assert.equal(sum.monthly_collected, 1500);
  assert.equal(sum.monthly_pending, 0);

  // CSV export
  const csv = store.buildStudentsCsv(store.listStudents({ month: '2026-12' }), '2026-12');
  assert.match(csv, /Meera Menon/);
  assert.match(csv, /Dev Krishna/);

  // JSON backup & restore
  const backup = store.exportBackupJson();
  store.deleteStudent(s1.id);
  assert.equal(store.listStudents().length, 1);
  const restored = store.importBackupJson(backup);
  assert.equal(restored.students_count, 2);
  assert.equal(store.listStudents().length, 2);

  // WhatsApp phone normalization, pending calculation, and reminder link generation
  assert.equal(store.normalizeWhatsAppPhone('9876543210'), '919876543210');
  assert.equal(store.normalizeWhatsAppPhone('09876543210'), '919876543210');
  assert.equal(store.normalizeWhatsAppPhone('+91 98765-43210'), '919876543210');
  assert.equal(store.normalizeWhatsAppPhone('123'), '');

  const s3 = store.createStudent({
    full_name: 'Riya Thomas',
    phone: '9876501234',
    categories: ['Flute'],
    admission_fee_amount: 500,
    admission_fee_paid: 200,
    monthly_fee_rate: 700,
  });
  const s3Loaded = store.getStudentById(s3.id, '2026-12');
  const pending = store.getStudentPendingInfo(s3Loaded, '2026-12', 'all');
  assert.equal(pending.admissionPending, 300);
  assert.equal(pending.monthlyPending, 700);
  assert.equal(pending.totalPending, 1000);
  assert.equal(pending.hasPending, true);

  const msg = store.buildWhatsAppReminderText(s3Loaded, '2026-12');
  assert.match(msg, /Riya Thomas/);
  assert.match(msg, /Kala Art Space Kakkur/);
  assert.match(msg, /Admission Fee Balance: ₹300/);
  assert.match(msg, /Total Pending: ₹1,000/);

  const waUrl = store.buildWhatsAppUrl(s3Loaded.phone, msg);
  assert.match(waUrl, /^https:\/\/wa\.me\/919876501234\?text=/);

  // Dynamic art categories: add Dance & Violin, enroll student, filter, backup, and remove unused
  const addedDance = store.addCategory('Dance');
  assert.equal(addedDance.icon, '💃');
  const addedViolin = store.addCategory('Violin');
  assert.equal(addedViolin.icon, '🎻');
  assert.throws(() => store.addCategory('dance'), /already exists/);

  const dancer = store.createStudent({
    full_name: 'Nandana V',
    categories: ['Dance'],
    admission_fee_amount: 500,
    admission_fee_paid: 500,
    monthly_fee_rate: 750,
  });
  assert.equal(store.listStudents({ category: 'Dance' }).length, 1);
  assert.equal(store.listStudents({ category: 'Dance' })[0].full_name, 'Nandana V');

  const sumWithCustom = store.getSummary('2026-12');
  assert.ok(sumWithCustom.by_category.some((c) => c.category === 'Dance' && c.total_students === 1));
  assert.ok(sumWithCustom.by_category.some((c) => c.category === 'Violin' && c.total_students === 0));

  assert.throws(() => store.deleteCategory('Dance'), /assigned to it/);
  store.deleteCategory('Violin');
  assert.ok(!store.listCategories().includes('Violin'));

  // JSON backup & restore preserves custom categories
  const backupWithDance = store.exportBackupJson();
  store.deleteStudent(dancer.id);
  store.deleteCategory('Dance');
  store.importBackupJson(backupWithDance);
  assert.ok(store.listCategories().includes('Dance'));
});

test('KalaImporter parses .xlsx and .csv files, maps columns, and normalizes dates', async () => {
  const importer = loadBrowserImporter();

  // 1. Test CSV parsing & sample CSV
  const sampleCsv = importer.buildSampleCsv();
  const csvSheets = await importer.parseSpreadsheetFile(
    'sample.csv',
    Buffer.from(sampleCsv, 'utf-8').buffer
  );
  assert.equal(csvSheets.length, 1);
  assert.equal(csvSheets[0].rows.length, 3);
  assert.equal(csvSheets[0].rows[2][2], 'Tabla, Flute');

  const mapping = importer.guessColumnMapping(csvSheets[0].rows[0]);
  assert.equal(mapping.full_name, 1);
  assert.equal(mapping.categories, 2);
  assert.equal(mapping.phone, 3);
  assert.equal(mapping.admission_fee_amount, 9);
  assert.equal(mapping.monthly_fee_rate, 11);

  // 2. Test Excel serial dates and DD/MM/YYYY
  assert.equal(importer.normalizeDateValue('46357', '2026-01-01'), '2026-12-01');
  assert.equal(importer.normalizeDateValue('01/12/2026', '2026-01-01'), '2026-12-01');

  // 3. Test real compressed .xlsx ZIP archive parsing
  const xlsxBuf = buildZipBuffer({
    'xl/workbook.xml':
      '<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Students" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<?xml version="1.0"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml':
      '<?xml version="1.0"?><sst><si><t>Student Name</t></si><si><t>Course</t></si><si><t>Mobile</t></si><si><t>Adm Fee</t></si><si><t>Monthly Fee</t></si><si><t>Aarav S</t></si><si><t>Violin</t></si></sst>',
    'xl/worksheets/sheet1.xml':
      '<?xml version="1.0"?><worksheet><sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>5</v></c><c r="B2" t="s"><v>6</v></c><c r="C2" t="inlineStr"><is><t>9876543219</t></is></c><c r="D2"><v>500</v></c><c r="E2"><v>750</v></c></row>' +
      '</sheetData></worksheet>',
  });

  const xlsxSheets = await importer.parseSpreadsheetFile(
    'institute.xlsx',
    xlsxBuf.buffer.slice(xlsxBuf.byteOffset, xlsxBuf.byteOffset + xlsxBuf.byteLength)
  );
  assert.equal(xlsxSheets.length, 1);
  assert.equal(xlsxSheets[0].name, 'Students');
  assert.equal(xlsxSheets[0].rows.length, 2);
  assert.deepStrictEqual(
    Array.from(xlsxSheets[0].rows[1]),
    ['Aarav S', 'Violin', '9876543219', '500', '750']
  );

  const xlMap = importer.guessColumnMapping(xlsxSheets[0].rows[0]);
  assert.equal(xlMap.full_name, 0);
  assert.equal(xlMap.categories, 1);
  assert.equal(xlMap.phone, 2);
  assert.equal(xlMap.admission_fee_amount, 3);
  assert.equal(xlMap.monthly_fee_rate, 4);
});

test('Admin authentication, protected API routes, password change, and logout', async (t) => {
  const store = createStore(':memory:');
  const handler = createAppHandler(store);
  t.after(() => store.close());

  const unauthStudents = await invokeHandler(handler, { url: '/api/students' });
  assert.equal(unauthStudents.status, 401);

  const loginRes = await invokeHandler(handler, {
    method: 'POST',
    url: '/api/auth/login',
    body: { username: 'admin', password: 'kala@123' },
  });
  assert.equal(loginRes.status, 200);
  const cookie = loginRes.headers['Set-Cookie'].split(';')[0];

  const homeRes = await invokeHandler(handler, { method: 'GET', url: '/' });
  assert.equal(homeRes.status, 200);
  assert.match(homeRes.text, /Kala Art Space Kakkur/);
  assert.match(homeRes.text, /\.\/store\.js/);

  const storeJsRes = await invokeHandler(handler, { method: 'GET', url: '/store.js' });
  assert.equal(storeJsRes.status, 200);

  const logoRes = await invokeHandler(handler, { method: 'GET', url: '/logo.jpg' });
  assert.equal(logoRes.status, 200);
  assert.equal(logoRes.headers['Content-Type'], 'image/jpeg');

  const s1Res = await invokeHandler(handler, {
    method: 'POST',
    url: '/api/students',
    cookie,
    body: {
      full_name: 'Ananya Nair',
      categories: ['Flute'],
      admission_fee_amount: 500,
      admission_fee_paid: 500,
      monthly_fee_rate: 700,
    },
  });
  assert.equal(s1Res.status, 201);
});
