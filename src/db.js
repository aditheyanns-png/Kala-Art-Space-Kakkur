import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const CATEGORIES = [
  'Music',
  'Drawing',
  'Flute',
  'Tabla',
  'Mridangam',
  'Harmonium',
];

export const PAYMENT_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Card'];

/**
 * Derive admission fee status from configured amount and paid amount.
 */
export function computeAdmissionStatus(amount, paid) {
  const total = Number(amount) || 0;
  const paidNum = Number(paid) || 0;
  if (total <= 0) return paidNum > 0 ? 'Paid' : 'Paid';
  if (paidNum >= total) return 'Paid';
  if (paidNum > 0) return 'Partial';
  return 'Pending';
}

/**
 * Format YYYY-MM for current local date if omitted.
 */
export function getCurrentMonthKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getTodayDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function validateCategories(categories) {
  if (!Array.isArray(categories) || categories.length === 0) {
    throw new Error('Please select at least one category.');
  }
  const unique = [...new Set(categories.map((c) => String(c).trim()))];
  for (const cat of unique) {
    if (!CATEGORIES.includes(cat)) {
      throw new Error(`Invalid category: ${cat}`);
    }
  }
  return unique;
}

function validateMonthKey(monthKey) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(monthKey || ''))) {
    throw new Error('Invalid month format. Expected YYYY-MM.');
  }
  return String(monthKey);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

/**
 * Initialize SQLite database and return repository methods.
 */
export function createStore(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_code TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      guardian_name TEXT NOT NULL DEFAULT '',
      age INTEGER,
      address TEXT NOT NULL DEFAULT '',
      batch_timing TEXT NOT NULL DEFAULT '',
      joining_date TEXT NOT NULL,
      admission_fee_amount REAL NOT NULL DEFAULT 0,
      admission_fee_paid REAL NOT NULL DEFAULT 0,
      admission_fee_status TEXT NOT NULL DEFAULT 'Pending',
      admission_paid_date TEXT NOT NULL DEFAULT '',
      admission_payment_mode TEXT NOT NULL DEFAULT 'Cash',
      monthly_fee_rate REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Active',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_categories (
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      PRIMARY KEY (student_id, category)
    );

    CREATE TABLE IF NOT EXISTS monthly_fees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      fee_month TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Paid',
      paid_date TEXT NOT NULL DEFAULT '',
      payment_mode TEXT NOT NULL DEFAULT 'Cash',
      receipt_no TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(student_id, fee_month)
    );

    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL DEFAULT 'Admin',
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_sessions (
      token TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_student_categories_cat ON student_categories(category);
    CREATE INDEX IF NOT EXISTS idx_monthly_fees_month ON monthly_fees(fee_month);
    CREATE INDEX IF NOT EXISTS idx_monthly_fees_student ON monthly_fees(student_id);
  `);

  // Seed default administrator account on first launch
  const adminCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM admins').get();
  if ((adminCountRow?.cnt || 0) === 0) {
    const defaultUser = String(process.env.ADMIN_USER || 'admin').trim();
    const defaultPass = String(process.env.ADMIN_PASS || 'kala@123');
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO admins (username, display_name, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(defaultUser, 'Institute Admin', hashPassword(defaultPass), now, now);
  }

  function nextStudentCode() {
    const rows = db.prepare('SELECT student_code FROM students').all();
    let maxNum = 0;
    for (const row of rows) {
      const match = /^KAK-(\d+)$/i.exec(row.student_code || '');
      if (match) {
        const num = Number.parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
    return `KAK-${String(maxNum + 1).padStart(3, '0')}`;
  }

  function nextReceiptNo(feeMonth) {
    const cleanMonth = String(feeMonth || getCurrentMonthKey()).replace('-', '');
    const row = db
      .prepare('SELECT COUNT(*) AS cnt FROM monthly_fees WHERE fee_month = ?')
      .get(feeMonth || getCurrentMonthKey());
    const seq = (row?.cnt || 0) + 1;
    return `KAK-${cleanMonth}-${String(seq).padStart(3, '0')}`;
  }

  function hydrateStudents(rows, monthKey) {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const placeholders = ids.map(() => '?').join(',');

    const catRows = db
      .prepare(
        `SELECT student_id, category FROM student_categories WHERE student_id IN (${placeholders})`
      )
      .all(...ids);

    const catMap = new Map();
    for (const row of catRows) {
      if (!catMap.has(row.student_id)) catMap.set(row.student_id, []);
      catMap.get(row.student_id).push(row.category);
    }

    const feeRows = db
      .prepare(
        `SELECT * FROM monthly_fees WHERE student_id IN (${placeholders}) ORDER BY fee_month DESC`
      )
      .all(...ids);

    const feeMap = new Map();
    for (const fee of feeRows) {
      if (!feeMap.has(fee.student_id)) feeMap.set(fee.student_id, []);
      feeMap.get(fee.student_id).push(fee);
    }

    const targetMonth = monthKey || getCurrentMonthKey();

    return rows.map((student) => {
      const categories = (catMap.get(student.id) || []).sort(
        (a, b) => CATEGORIES.indexOf(a) - CATEGORIES.indexOf(b)
      );
      const allFees = feeMap.get(student.id) || [];
      const currentMonthFee = allFees.find((f) => f.fee_month === targetMonth) || null;
      const totalMonthlyPaid = allFees
        .filter((f) => f.status === 'Paid')
        .reduce((sum, f) => sum + Number(f.amount || 0), 0);

      return {
        ...student,
        categories,
        monthly_fees: allFees,
        selected_month: targetMonth,
        selected_month_fee: currentMonthFee,
        selected_month_status: currentMonthFee ? currentMonthFee.status : 'Pending',
        total_monthly_paid: totalMonthlyPaid,
      };
    });
  }

  function listStudents({ category = '', search = '', status = '', month = '' } = {}) {
    const targetMonth = month ? validateMonthKey(month) : getCurrentMonthKey();
    const conditions = [];
    const params = [];

    if (category && category !== 'All') {
      if (!CATEGORIES.includes(category)) {
        throw new Error(`Invalid category filter: ${category}`);
      }
      conditions.push(
        'EXISTS (SELECT 1 FROM student_categories sc WHERE sc.student_id = s.id AND sc.category = ?)'
      );
      params.push(category);
    }

    if (status && status !== 'All') {
      conditions.push('s.status = ?');
      params.push(status);
    }

    if (search && search.trim()) {
      const term = `%${search.trim().toLowerCase()}%`;
      conditions.push(
        '(LOWER(s.full_name) LIKE ? OR LOWER(s.student_code) LIKE ? OR LOWER(s.phone) LIKE ? OR LOWER(s.guardian_name) LIKE ? OR LOWER(s.address) LIKE ?)'
      );
      params.push(term, term, term, term, term);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(`SELECT s.* FROM students s ${whereClause} ORDER BY s.id DESC`)
      .all(...params);

    return hydrateStudents(rows, targetMonth);
  }

  function getStudentById(id, month = '') {
    const targetMonth = month ? validateMonthKey(month) : getCurrentMonthKey();
    const row = db.prepare('SELECT * FROM students WHERE id = ?').get(Number(id));
    if (!row) return null;
    return hydrateStudents([row], targetMonth)[0];
  }

  function createStudent(payload) {
    const fullName = String(payload.full_name || '').trim();
    if (!fullName) {
      throw new Error('Student name is required.');
    }

    const categories = validateCategories(payload.categories);
    const studentCode = String(payload.student_code || '').trim() || nextStudentCode();
    const joiningDate = String(payload.joining_date || '').trim() || getTodayDate();
    const admissionAmount = Math.max(0, Number(payload.admission_fee_amount) || 0);
    const admissionPaid = Math.max(0, Number(payload.admission_fee_paid) || 0);
    const admissionStatus =
      payload.admission_fee_status && ['Paid', 'Partial', 'Pending'].includes(payload.admission_fee_status)
        ? payload.admission_fee_status
        : computeAdmissionStatus(admissionAmount, admissionPaid);
    const admissionPaidDate =
      admissionPaid > 0
        ? String(payload.admission_paid_date || '').trim() || getTodayDate()
        : '';
    const monthlyRate = Math.max(0, Number(payload.monthly_fee_rate) || 0);
    const ageVal =
      payload.age === '' || payload.age === null || payload.age === undefined
        ? null
        : Number.parseInt(payload.age, 10);

    const now = new Date().toISOString();

    const tx = () => {
      db.exec('BEGIN');
      try {
        const result = db
          .prepare(
            `INSERT INTO students (
              student_code, full_name, phone, guardian_name, age, address,
              batch_timing, joining_date, admission_fee_amount, admission_fee_paid,
              admission_fee_status, admission_paid_date, admission_payment_mode,
              monthly_fee_rate, status, notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            studentCode,
            fullName,
            String(payload.phone || '').trim(),
            String(payload.guardian_name || '').trim(),
            Number.isNaN(ageVal) ? null : ageVal,
            String(payload.address || '').trim(),
            String(payload.batch_timing || '').trim(),
            joiningDate,
            admissionAmount,
            admissionPaid,
            admissionStatus,
            admissionPaidDate,
            String(payload.admission_payment_mode || 'Cash').trim(),
            monthlyRate,
            payload.status === 'Inactive' ? 'Inactive' : 'Active',
            String(payload.notes || '').trim(),
            now,
            now
          );

        const studentId = Number(result.lastInsertRowid);
        const insertCat = db.prepare(
          'INSERT INTO student_categories (student_id, category) VALUES (?, ?)'
        );
        for (const cat of categories) {
          insertCat.run(studentId, cat);
        }

        // Optionally record initial monthly fee if provided during admission
        if (payload.initial_monthly_fee && payload.initial_monthly_fee.fee_month) {
          const feeMonth = validateMonthKey(payload.initial_monthly_fee.fee_month);
          const feeAmt = Math.max(
            0,
            Number(payload.initial_monthly_fee.amount ?? monthlyRate) || 0
          );
          const feeStatus =
            payload.initial_monthly_fee.status === 'Pending' ? 'Pending' : 'Paid';
          const paidDate =
            feeStatus === 'Paid'
              ? String(payload.initial_monthly_fee.paid_date || '').trim() || getTodayDate()
              : '';
          db.prepare(
            `INSERT INTO monthly_fees (
              student_id, fee_month, amount, status, paid_date, payment_mode, receipt_no, notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            studentId,
            feeMonth,
            feeAmt,
            feeStatus,
            paidDate,
            String(payload.initial_monthly_fee.payment_mode || 'Cash').trim(),
            feeStatus === 'Paid' ? nextReceiptNo(feeMonth) : '',
            String(payload.initial_monthly_fee.notes || '').trim(),
            now,
            now
          );
        }

        db.exec('COMMIT');
        return studentId;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    };

    const studentId = tx();
    return getStudentById(studentId);
  }

  function updateStudent(id, payload) {
    const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(Number(id));
    if (!existing) {
      throw new Error('Student not found.');
    }

    const fullName =
      payload.full_name !== undefined
        ? String(payload.full_name).trim()
        : existing.full_name;
    if (!fullName) {
      throw new Error('Student name is required.');
    }

    const categories =
      payload.categories !== undefined
        ? validateCategories(payload.categories)
        : null;

    const admissionAmount =
      payload.admission_fee_amount !== undefined
        ? Math.max(0, Number(payload.admission_fee_amount) || 0)
        : existing.admission_fee_amount;
    const admissionPaid =
      payload.admission_fee_paid !== undefined
        ? Math.max(0, Number(payload.admission_fee_paid) || 0)
        : existing.admission_fee_paid;
    const admissionStatus =
      payload.admission_fee_status &&
      ['Paid', 'Partial', 'Pending'].includes(payload.admission_fee_status)
        ? payload.admission_fee_status
        : computeAdmissionStatus(admissionAmount, admissionPaid);

    const admissionPaidDate =
      payload.admission_paid_date !== undefined
        ? String(payload.admission_paid_date || '').trim()
        : admissionPaid > 0 && !existing.admission_paid_date
          ? getTodayDate()
          : existing.admission_paid_date;

    const ageVal =
      payload.age === undefined
        ? existing.age
        : payload.age === '' || payload.age === null
          ? null
          : Number.parseInt(payload.age, 10);

    const now = new Date().toISOString();

    db.exec('BEGIN');
    try {
      db.prepare(
        `UPDATE students SET
          student_code = ?,
          full_name = ?,
          phone = ?,
          guardian_name = ?,
          age = ?,
          address = ?,
          batch_timing = ?,
          joining_date = ?,
          admission_fee_amount = ?,
          admission_fee_paid = ?,
          admission_fee_status = ?,
          admission_paid_date = ?,
          admission_payment_mode = ?,
          monthly_fee_rate = ?,
          status = ?,
          notes = ?,
          updated_at = ?
        WHERE id = ?`
      ).run(
        payload.student_code !== undefined
          ? String(payload.student_code).trim() || existing.student_code
          : existing.student_code,
        fullName,
        payload.phone !== undefined ? String(payload.phone).trim() : existing.phone,
        payload.guardian_name !== undefined
          ? String(payload.guardian_name).trim()
          : existing.guardian_name,
        Number.isNaN(ageVal) ? null : ageVal,
        payload.address !== undefined ? String(payload.address).trim() : existing.address,
        payload.batch_timing !== undefined
          ? String(payload.batch_timing).trim()
          : existing.batch_timing,
        payload.joining_date !== undefined
          ? String(payload.joining_date).trim() || existing.joining_date
          : existing.joining_date,
        admissionAmount,
        admissionPaid,
        admissionStatus,
        admissionPaidDate,
        payload.admission_payment_mode !== undefined
          ? String(payload.admission_payment_mode).trim()
          : existing.admission_payment_mode,
        payload.monthly_fee_rate !== undefined
          ? Math.max(0, Number(payload.monthly_fee_rate) || 0)
          : existing.monthly_fee_rate,
        payload.status !== undefined
          ? payload.status === 'Inactive'
            ? 'Inactive'
            : 'Active'
          : existing.status,
        payload.notes !== undefined ? String(payload.notes).trim() : existing.notes,
        now,
        Number(id)
      );

      if (categories) {
        db.prepare('DELETE FROM student_categories WHERE student_id = ?').run(Number(id));
        const insertCat = db.prepare(
          'INSERT INTO student_categories (student_id, category) VALUES (?, ?)'
        );
        for (const cat of categories) {
          insertCat.run(Number(id), cat);
        }
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    return getStudentById(id);
  }

  function deleteStudent(id) {
    const existing = db.prepare('SELECT id FROM students WHERE id = ?').get(Number(id));
    if (!existing) {
      throw new Error('Student not found.');
    }
    db.prepare('DELETE FROM students WHERE id = ?').run(Number(id));
    return { deleted: true, id: Number(id) };
  }

  function upsertMonthlyFee(studentId, payload) {
    const student = db
      .prepare('SELECT id, monthly_fee_rate FROM students WHERE id = ?')
      .get(Number(studentId));
    if (!student) {
      throw new Error('Student not found.');
    }

    const feeMonth = validateMonthKey(payload.fee_month);
    const status = payload.status === 'Pending' ? 'Pending' : 'Paid';
    const amount = Math.max(
      0,
      Number(payload.amount ?? student.monthly_fee_rate) || 0
    );
    const paidDate =
      status === 'Paid'
        ? String(payload.paid_date || '').trim() || getTodayDate()
        : '';
    const paymentMode = String(payload.payment_mode || 'Cash').trim() || 'Cash';
    const notes = String(payload.notes || '').trim();
    const now = new Date().toISOString();

    const existingFee = db
      .prepare('SELECT * FROM monthly_fees WHERE student_id = ? AND fee_month = ?')
      .get(Number(studentId), feeMonth);

    const receiptNo =
      String(payload.receipt_no || '').trim() ||
      existingFee?.receipt_no ||
      (status === 'Paid' ? nextReceiptNo(feeMonth) : '');

    if (existingFee) {
      db.prepare(
        `UPDATE monthly_fees SET
          amount = ?,
          status = ?,
          paid_date = ?,
          payment_mode = ?,
          receipt_no = ?,
          notes = ?,
          updated_at = ?
        WHERE id = ?`
      ).run(amount, status, paidDate, paymentMode, receiptNo, notes, now, existingFee.id);
    } else {
      db.prepare(
        `INSERT INTO monthly_fees (
          student_id, fee_month, amount, status, paid_date, payment_mode, receipt_no, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        Number(studentId),
        feeMonth,
        amount,
        status,
        paidDate,
        paymentMode,
        receiptNo,
        notes,
        now,
        now
      );
    }

    return getStudentById(studentId, feeMonth);
  }

  function deleteMonthlyFee(studentId, feeMonth) {
    const validMonth = validateMonthKey(feeMonth);
    const result = db
      .prepare('DELETE FROM monthly_fees WHERE student_id = ? AND fee_month = ?')
      .run(Number(studentId), validMonth);
    if (result.changes === 0) {
      throw new Error('Monthly fee record not found.');
    }
    return getStudentById(studentId, validMonth);
  }

  function getSummary(month = '') {
    const targetMonth = month ? validateMonthKey(month) : getCurrentMonthKey();
    const students = listStudents({ month: targetMonth });

    const activeStudents = students.filter((s) => s.status === 'Active');
    const admissionExpected = students.reduce(
      (sum, s) => sum + Number(s.admission_fee_amount || 0),
      0
    );
    const admissionCollected = students.reduce(
      (sum, s) => sum + Number(s.admission_fee_paid || 0),
      0
    );
    const admissionPending = Math.max(0, admissionExpected - admissionCollected);

    let monthlyCollected = 0;
    let monthlyPending = 0;
    let monthlyPaidCount = 0;
    let monthlyPendingCount = 0;

    for (const s of activeStudents) {
      const rec = s.selected_month_fee;
      if (rec && rec.status === 'Paid') {
        monthlyCollected += Number(rec.amount || 0);
        monthlyPaidCount += 1;
      } else {
        const expectedAmt = rec ? Number(rec.amount || 0) : Number(s.monthly_fee_rate || 0);
        monthlyPending += expectedAmt;
        monthlyPendingCount += 1;
      }
    }

    const byCategory = CATEGORIES.map((cat) => {
      const catStudents = students.filter((s) => s.categories.includes(cat));
      const catActive = catStudents.filter((s) => s.status === 'Active');
      const catAdmCollected = catStudents.reduce(
        (sum, s) => sum + Number(s.admission_fee_paid || 0),
        0
      );
      const catAdmPending = catStudents.reduce(
        (sum, s) =>
          sum + Math.max(0, Number(s.admission_fee_amount || 0) - Number(s.admission_fee_paid || 0)),
        0
      );
      let catMonthCollected = 0;
      let catMonthPending = 0;
      for (const s of catActive) {
        const rec = s.selected_month_fee;
        if (rec && rec.status === 'Paid') {
          catMonthCollected += Number(rec.amount || 0);
        } else {
          catMonthPending += rec ? Number(rec.amount || 0) : Number(s.monthly_fee_rate || 0);
        }
      }

      return {
        category: cat,
        total_students: catStudents.length,
        active_students: catActive.length,
        admission_collected: catAdmCollected,
        admission_pending: catAdmPending,
        monthly_collected: catMonthCollected,
        monthly_pending: catMonthPending,
      };
    });

    return {
      month: targetMonth,
      total_students: students.length,
      active_students: activeStudents.length,
      admission_expected: admissionExpected,
      admission_collected: admissionCollected,
      admission_pending: admissionPending,
      monthly_collected: monthlyCollected,
      monthly_pending: monthlyPending,
      monthly_paid_count: monthlyPaidCount,
      monthly_pending_count: monthlyPendingCount,
      by_category: byCategory,
    };
  }

  function loginAdmin(username, password) {
    const cleanUser = String(username || '').trim();
    if (!cleanUser || !password) {
      throw new Error('Username and password are required.');
    }
    const admin = db
      .prepare('SELECT * FROM admins WHERE LOWER(username) = LOWER(?)')
      .get(cleanUser);
    if (!admin || !verifyPassword(password, admin.password_hash)) {
      throw new Error('Invalid username or password.');
    }

    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare(
      'INSERT INTO admin_sessions (token, admin_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
    ).run(token, admin.id, expires, now.toISOString());

    return {
      token,
      admin: {
        id: admin.id,
        username: admin.username,
        display_name: admin.display_name,
      },
    };
  }

  function getSessionAdmin(token) {
    if (!token) return null;
    const row = db
      .prepare(
        `SELECT a.id, a.username, a.display_name, s.expires_at
         FROM admin_sessions s
         JOIN admins a ON a.id = s.admin_id
         WHERE s.token = ?`
      )
      .get(String(token));

    if (!row) return null;
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      db.prepare('DELETE FROM admin_sessions WHERE token = ?').run(String(token));
      return null;
    }
    return {
      id: row.id,
      username: row.username,
      display_name: row.display_name,
    };
  }

  function logoutAdmin(token) {
    if (!token) return;
    db.prepare('DELETE FROM admin_sessions WHERE token = ?').run(String(token));
  }

  function changeAdminPassword(adminId, currentPassword, newPassword) {
    if (!newPassword || String(newPassword).length < 6) {
      throw new Error('New password must be at least 6 characters.');
    }
    const admin = db.prepare('SELECT * FROM admins WHERE id = ?').get(Number(adminId));
    if (!admin) {
      throw new Error('Admin account not found.');
    }
    if (!verifyPassword(currentPassword, admin.password_hash)) {
      throw new Error('Current password is incorrect.');
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE admins SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      hashPassword(newPassword),
      now,
      admin.id
    );
    return { ok: true };
  }

  function close() {
    db.close();
  }

  return {
    CATEGORIES,
    PAYMENT_MODES,
    loginAdmin,
    getSessionAdmin,
    logoutAdmin,
    changeAdminPassword,
    listStudents,
    getStudentById,
    createStudent,
    updateStudent,
    deleteStudent,
    upsertMonthlyFee,
    deleteMonthlyFee,
    getSummary,
    close,
  };
}
