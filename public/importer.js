(function (global) {
  'use strict';
  const aliases = {
    student_code: ['student id','student code','code','admission no','admission number'],
    full_name: ['name','student name','full name','student full name'],
    categories: ['category','categories','course','courses','art form','class'],
    phone: ['phone','mobile','contact','contact number','mobile number'],
    guardian_name: ['guardian','guardian name','parent name','father name'],
    age: ['age'],
    address: ['address','place'],
    batch_timing: ['batch','batch timing','timing','time'],
    joining_date: ['joining date','admission date','date of joining'],
    admission_fee_amount: ['admission fee','admission fee amount','admission amount'],
    admission_fee_paid: ['admission paid','admission fee paid','paid admission'],
    admission_fee_status: ['admission status','admission fee status'],
    monthly_fee_rate: ['monthly fee','monthly fee rate','fee amount','monthly amount'],
    monthly_status: ['monthly status','fee status','payment status'],
    status: ['status','student status'],
    notes: ['notes','remarks']
  };
  function norm(s) { return String(s || '').trim().toLowerCase().replace(/[_\-]+/g,' ').replace(/\s+/g,' '); }
  function guessColumnMapping(headers) {
    const normalized = headers.map(norm), out = {};
    for (const [field, names] of Object.entries(aliases)) {
      const idx = normalized.findIndex(h => names.includes(h));
      out[field] = idx < 0 ? -1 : idx;
    }
    return out;
  }
  function splitCategoriesCell(value, fallback) {
    const parts = String(value || '').split(/[|,;\/]+/).map(x => x.trim()).filter(Boolean);
    return [...new Set(parts.length ? parts : [fallback].filter(Boolean))];
  }
  function parseNumberValue(value, fallback = 0) {
    const cleaned = String(value ?? '').replace(/[₹,\s]/g,'').replace(/[^\d.-]/g,'');
    if (!cleaned) return fallback;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : fallback;
  }
  function normalizeDateValue(value, fallback) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0,10);
    if (typeof value === 'number' && global.XLSX?.SSF) {
      const d = global.XLSX.SSF.parse_date_code(value);
      if (d) return `${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`;
    }
    const s = String(value || '').trim();
    if (!s) return fallback;
    let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s);
    if (m) return `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
    m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
    if (m) return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? fallback : d.toISOString().slice(0,10);
  }
  async function parseSpreadsheetFile(filename, buffer) {
    if (!global.XLSX) throw new Error('Excel reader did not load. Refresh and try again.');
    const wb = global.XLSX.read(buffer, { type: 'array', cellDates: true });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = global.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    if (!rows.length) throw new Error('The selected spreadsheet is empty.');
    return { headers: rows[0].map(x => String(x ?? '')), rows: rows.slice(1).filter(r => r.some(v => String(v ?? '').trim())) };
  }
  function buildSampleCsv() {
    return 'Student ID,Full Name,Categories,Phone,Guardian Name,Age,Address,Batch Timing,Joining Date,Admission Fee Amount,Admission Fee Paid,Monthly Fee Rate,Monthly Status,Status,Notes\nKAK-065,Sample Student,Music,9876543210,Parent,10,Kakkur,4 PM,2026-12-03,500,500,500,Paid,Active,Example row';
  }
  global.KalaImporter = { guessColumnMapping, splitCategoriesCell, parseNumberValue, normalizeDateValue, parseSpreadsheetFile, buildSampleCsv };
})(window);
