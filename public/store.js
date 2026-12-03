(function (globalScope) {
  const DB_KEY = 'kala_art_space_db_v1';
  const SESSION_KEY = 'kala_art_space_session_v1';

  const DEFAULT_CATEGORIES = [
    'Music',
    'Drawing',
    'Flute',
    'Tabla',
    'Mridangam',
    'Harmonium',
  ];

  const DEFAULT_CATEGORY_ICONS = {
    Music: '🎵',
    Drawing: '🎨',
    Flute: '🪈',
    Tabla: '🥁',
    Mridangam: '🪘',
    Harmonium: '🎹',
  };

  function guessCategoryIcon(name) {
    const n = String(name || '').toLowerCase();
    if (n.includes('dance') || n.includes('bharatanatyam') || n.includes('kathak') || n.includes('mohiniyattam')) return '💃';
    if (n.includes('violin')) return '🎻';
    if (n.includes('guitar')) return '🎸';
    if (n.includes('veena') || n.includes('sitar')) return '🪕';
    if (n.includes('vocal') || n.includes('sing') || n.includes('carnatic')) return '🎤';
    if (n.includes('keyboard') || n.includes('piano')) return '🎹';
    if (n.includes('paint') || n.includes('craft') || n.includes('sketch') || n.includes('art')) return '🖌️';
    if (n.includes('drum') || n.includes('chenda') || n.includes('maddalam')) return '🥁';
    return '🎭';
  }

  const PAYMENT_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Card'];
  const MONTHLY_FEE_PER_CATEGORY = 500;
  const FEE_PLANS = ['standard', 'no_admission', 'full_free'];

  function normalizeFeePlan(plan) {
    return FEE_PLANS.includes(plan) ? plan : 'standard';
  }

  function getCurrentMonthKey() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }

  function getTodayDate() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function computeAdmissionStatus(amount, paid) {
    const total = Number(amount) || 0;
    const paidNum = Number(paid) || 0;
    if (total <= 0) return 'Paid';
    if (paidNum >= total) return 'Paid';
    if (paidNum > 0) return 'Partial';
    return 'Pending';
  }

  function validateCategories(categories, allowedCategories) {
    if (!Array.isArray(categories) || categories.length === 0) {
      throw new Error('Please select at least one art category.');
    }
    const allowed = allowedCategories || listCategories();
    const unique = [...new Set(categories.map((c) => String(c).trim()))];
    for (const cat of unique) {
      if (!allowed.includes(cat)) {
        throw new Error(`Invalid category: ${cat}`);
      }
    }
    return unique.sort((a, b) => allowed.indexOf(a) - allowed.indexOf(b));
  }

  function validateMonthKey(monthKey) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(monthKey || ''))) {
      throw new Error('Invalid month format. Expected YYYY-MM.');
    }
    return String(monthKey);
  }

  // Salted hash using Web Crypto when available, with deterministic FNV-1a fallback for file:// or non-HTTPS origins
  async function hashWithSalt(password, salt) {
    const input = `${salt}:${password}`;
    if (globalScope.crypto && globalScope.crypto.subtle && globalScope.TextEncoder) {
      const bytes = new TextEncoder().encode(input);
      const digest = await globalScope.crypto.subtle.digest('SHA-256', bytes);
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return `sha256:${salt}:${hex}`;
    }
    let h1 = 0x811c9dc5;
    let h2 = 0x811c9dc5;
    for (let i = 0; i < input.length; i += 1) {
      const c = input.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= c + i;
      h2 = Math.imul(h2, 0x01000193);
    }
    return `fnv:${salt}:${(h1 >>> 0).toString(16)}-${(h2 >>> 0).toString(16)}`;
  }

  function randomSalt() {
    if (globalScope.crypto && globalScope.crypto.getRandomValues) {
      const arr = new Uint8Array(12);
      globalScope.crypto.getRandomValues(arr);
      return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
    }
    return String(Math.random()).slice(2) + String(Date.now());
  }

  async function hashPassword(password) {
    return hashWithSalt(String(password), randomSalt());
  }

  async function verifyPassword(password, stored) {
    const parts = String(stored || '').split(':');
    if (parts.length !== 3) return false;
    const [, salt] = parts;
    const computed = await hashWithSalt(String(password), salt);
    return computed === stored;
  }

  function createEmptyDb() {
    return {
      version: 1,
      nextStudentId: 1,
      nextMonthlyFeeId: 1,
      categories: [...DEFAULT_CATEGORIES],
      categoryIcons: { ...DEFAULT_CATEGORY_ICONS },
      students: [],
      monthlyFees: [],
      admin: null,
    };
  }

  function readDb() {
    if (globalScope.__KALA_REMOTE_CACHE) {
      return globalScope.__KALA_REMOTE_CACHE;
    }
    try {
      const raw = globalScope.localStorage.getItem(DB_KEY);
      if (!raw) return createEmptyDb();
      const parsed = JSON.parse(raw);
      const categories =
        Array.isArray(parsed.categories) && parsed.categories.length > 0
          ? parsed.categories
          : [...DEFAULT_CATEGORIES];
      const categoryIcons = {
        ...DEFAULT_CATEGORY_ICONS,
        ...(parsed.categoryIcons || {}),
      };
      return {
        version: 1,
        nextStudentId: Number(parsed.nextStudentId) || 1,
        nextMonthlyFeeId: Number(parsed.nextMonthlyFeeId) || 1,
        categories,
        categoryIcons,
        students: Array.isArray(parsed.students) ? parsed.students : [],
        monthlyFees: Array.isArray(parsed.monthlyFees) ? parsed.monthlyFees : [],
        admin: parsed.admin || null,
      };
    } catch {
      return createEmptyDb();
    }
  }

  function listCategories() {
    return readDb().categories;
  }

  function getCategoryIcons() {
    const db = readDb();
    const icons = { ...DEFAULT_CATEGORY_ICONS, ...(db.categoryIcons || {}) };
    for (const cat of db.categories) {
      if (!icons[cat]) icons[cat] = guessCategoryIcon(cat);
    }
    return icons;
  }

  function addCategory(rawName, rawIcon = '') {
    const name = String(rawName || '').trim().replace(/\s+/g, ' ');
    if (!name) {
      throw new Error('Category name is required.');
    }
    if (name.length > 32) {
      throw new Error('Category name must be 32 characters or fewer.');
    }
    const db = readDb();
    const exists = db.categories.find((c) => c.toLowerCase() === name.toLowerCase());
    if (exists) {
      throw new Error(`Category "${exists}" already exists.`);
    }
    const icon = String(rawIcon || '').trim() || guessCategoryIcon(name);
    db.categories.push(name);
    db.categoryIcons[name] = icon;
    writeDb(db);
    return { name, icon, categories: db.categories };
  }

  function deleteCategory(name) {
    const db = readDb();
    if (!db.categories.includes(name)) {
      throw new Error('Category not found.');
    }
    if (db.categories.length <= 1) {
      throw new Error('At least one art category must remain.');
    }
    const enrolledCount = db.students.filter((s) =>
      (s.categories || []).includes(name)
    ).length;
    if (enrolledCount > 0) {
      throw new Error(
        `Cannot remove "${name}" because ${enrolledCount} student(s) are assigned to it.`
      );
    }
    db.categories = db.categories.filter((c) => c !== name);
    delete db.categoryIcons[name];
    writeDb(db);
    return { deleted: name, categories: db.categories };
  }

  function writeDb(db) {
    if (globalScope.__KALA_REMOTE_CACHE) {
      globalScope.__KALA_REMOTE_CACHE = db;
      return;
    }
    globalScope.localStorage.setItem(DB_KEY, JSON.stringify(db));
  }

  async function ensureAdminSeeded() {
    const db = readDb();
    if (!db.admin) {
      const now = new Date().toISOString();
      db.admin = {
        id: 1,
        username: 'admin',
        display_name: 'Institute Admin',
        password_hash: await hashPassword('kala@123'),
        created_at: now,
        updated_at: now,
      };
      writeDb(db);
    }
    return db;
  }

  function nextStudentCode(students) {
    let maxNum = 0;
    for (const s of students) {
      const match = /^KAK-(\d+)$/i.exec(s.student_code || '');
      if (match) {
        const num = Number.parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
    return `KAK-${String(maxNum + 1).padStart(3, '0')}`;
  }

  function nextReceiptNo(monthlyFees, feeMonth) {
    const cleanMonth = String(feeMonth || getCurrentMonthKey()).replace('-', '');
    const count = monthlyFees.filter((f) => f.fee_month === feeMonth).length;
    return `KAK-${cleanMonth}-${String(count + 1).padStart(3, '0')}`;
  }

  function hydrateStudent(student, monthlyFees, targetMonth, allowedCategories) {
    const allFees = monthlyFees
      .filter((f) => f.student_id === student.id)
      .sort((a, b) => b.fee_month.localeCompare(a.fee_month));
    const currentMonthFee = allFees.find((f) => f.fee_month === targetMonth) || null;
    const totalMonthlyPaid = allFees
      .filter((f) => f.status === 'Paid')
      .reduce((sum, f) => sum + Number(f.amount || 0), 0);

    const catOrder = allowedCategories || listCategories();
    const feePlan = normalizeFeePlan(student.fee_plan);
    const admStatus =
      feePlan === 'no_admission' || feePlan === 'full_free'
        ? 'Waived'
        : student.admission_fee_status;
    const monStatus =
      feePlan === 'full_free'
        ? 'Exempt'
        : currentMonthFee
          ? currentMonthFee.status
          : 'Pending';

    return {
      ...student,
      fee_plan: feePlan,
      admission_fee_status: admStatus,
      categories: [...(student.categories || [])].sort(
        (a, b) => catOrder.indexOf(a) - catOrder.indexOf(b)
      ),
      monthly_fees: allFees,
      selected_month: targetMonth,
      selected_month_fee: currentMonthFee,
      selected_month_status: monStatus,
      total_monthly_paid: totalMonthlyPaid,
    };
  }

  async function loginAdmin(username, password) {
    const db = await ensureAdminSeeded();
    const cleanUser = String(username || '').trim().toLowerCase();
    if (!cleanUser || !password) {
      throw new Error('Username and password are required.');
    }
    if (
      db.admin.username.toLowerCase() !== cleanUser ||
      !(await verifyPassword(password, db.admin.password_hash))
    ) {
      throw new Error('Invalid username or password.');
    }
    const adminProfile = {
      id: db.admin.id,
      username: db.admin.username,
      display_name: db.admin.display_name,
    };
    const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;
    globalScope.localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ admin: adminProfile, expiresAt })
    );
    return adminProfile;
  }

  async function getSessionAdmin() {
    await ensureAdminSeeded();
    try {
      const raw = globalScope.localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const session = JSON.parse(raw);
      if (!session || !session.admin || Number(session.expiresAt) <= Date.now()) {
        globalScope.localStorage.removeItem(SESSION_KEY);
        return null;
      }
      return session.admin;
    } catch {
      return null;
    }
  }

  function logoutAdmin() {
    globalScope.localStorage.removeItem(SESSION_KEY);
  }

  async function changeAdminPassword(currentPassword, newPassword) {
    if (!newPassword || String(newPassword).length < 6) {
      throw new Error('New password must be at least 6 characters.');
    }
    const db = await ensureAdminSeeded();
    if (!(await verifyPassword(currentPassword, db.admin.password_hash))) {
      throw new Error('Current password is incorrect.');
    }
    db.admin.password_hash = await hashPassword(newPassword);
    db.admin.updated_at = new Date().toISOString();
    writeDb(db);
    return { ok: true };
  }

  function listStudents({
    category = '',
    search = '',
    status = '',
    month = '',
    feePlan = '',
  } = {}) {
    const targetMonth = month ? validateMonthKey(month) : getCurrentMonthKey();
    const db = readDb();

    const filtered = db.students.filter((s) => {
      if (category && category !== 'All') {
        if (!db.categories.includes(category)) {
          throw new Error(`Invalid category filter: ${category}`);
        }
        if (!(s.categories || []).includes(category)) return false;
      }
      if (feePlan && feePlan !== 'All') {
        if (normalizeFeePlan(s.fee_plan) !== feePlan) return false;
      }
      if (status && status !== 'All' && s.status !== status) {
        return false;
      }
      if (search && search.trim()) {
        const term = search.trim().toLowerCase();
        const hay = [
          s.full_name,
          s.student_code,
          s.phone,
          s.guardian_name,
          s.address,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });

    return filtered
      .slice()
      .sort((a, b) => b.id - a.id)
      .map((s) => hydrateStudent(s, db.monthlyFees, targetMonth, db.categories));
  }

  function getStudentById(id, month = '') {
    const targetMonth = month ? validateMonthKey(month) : getCurrentMonthKey();
    const db = readDb();
    const row = db.students.find((s) => s.id === Number(id));
    if (!row) return null;
    return hydrateStudent(row, db.monthlyFees, targetMonth, db.categories);
  }

  function createStudent(payload) {
    const fullName = String(payload.full_name || '').trim();
    if (!fullName) {
      throw new Error('Student name is required.');
    }

    const categories = validateCategories(payload.categories);
    const db = readDb();
    const studentCode =
      String(payload.student_code || '').trim() || nextStudentCode(db.students);

    if (
      db.students.some(
        (s) => s.student_code.toLowerCase() === studentCode.toLowerCase()
      )
    ) {
      throw new Error(`Student ID ${studentCode} already exists.`);
    }

    const feePlan = normalizeFeePlan(payload.fee_plan);
    const joiningDate = String(payload.joining_date || '').trim() || getTodayDate();
    const admissionAmount =
      feePlan === 'standard' ? Math.max(0, Number(payload.admission_fee_amount) || 0) : 0;
    const admissionPaid =
      feePlan === 'standard' ? Math.max(0, Number(payload.admission_fee_paid) || 0) : 0;
    const admissionStatus =
      feePlan === 'no_admission' || feePlan === 'full_free'
        ? 'Waived'
        : payload.admission_fee_status &&
            ['Paid', 'Partial', 'Pending'].includes(payload.admission_fee_status)
          ? payload.admission_fee_status
          : computeAdmissionStatus(admissionAmount, admissionPaid);
    const admissionPaidDate =
      admissionPaid > 0
        ? String(payload.admission_paid_date || '').trim() || getTodayDate()
        : '';
    const defaultMonthly =
      feePlan === 'full_free' ? 0 : categories.length * MONTHLY_FEE_PER_CATEGORY;
    const monthlyRate =
      feePlan === 'full_free'
        ? 0
        : payload.monthly_fee_rate !== undefined && payload.monthly_fee_rate !== ''
          ? Math.max(0, Number(payload.monthly_fee_rate) || 0)
          : defaultMonthly;
    const ageVal =
      payload.age === '' || payload.age === null || payload.age === undefined
        ? null
        : Number.parseInt(payload.age, 10);

    const now = new Date().toISOString();
    const studentId = db.nextStudentId++;

    const newStudent = {
      id: studentId,
      student_code: studentCode,
      full_name: fullName,
      phone: String(payload.phone || '').trim(),
      guardian_name: String(payload.guardian_name || '').trim(),
      age: Number.isNaN(ageVal) ? null : ageVal,
      address: String(payload.address || '').trim(),
      batch_timing: String(payload.batch_timing || '').trim(),
      joining_date: joiningDate,
      fee_plan: feePlan,
      admission_fee_amount: admissionAmount,
      admission_fee_paid: admissionPaid,
      admission_fee_status: admissionStatus,
      admission_paid_date: admissionPaidDate,
      admission_payment_mode: String(payload.admission_payment_mode || 'Cash').trim(),
      monthly_fee_rate: monthlyRate,
      status: payload.status === 'Inactive' ? 'Inactive' : 'Active',
      notes: String(payload.notes || '').trim(),
      categories,
      created_at: now,
      updated_at: now,
    };

    db.students.push(newStudent);

    if (
      feePlan !== 'full_free' &&
      payload.initial_monthly_fee &&
      payload.initial_monthly_fee.fee_month
    ) {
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
      db.monthlyFees.push({
        id: db.nextMonthlyFeeId++,
        student_id: studentId,
        fee_month: feeMonth,
        amount: feeAmt,
        status: feeStatus,
        paid_date: paidDate,
        payment_mode: String(payload.initial_monthly_fee.payment_mode || 'Cash').trim(),
        receipt_no:
          feeStatus === 'Paid' ? nextReceiptNo(db.monthlyFees, feeMonth) : '',
        notes: String(payload.initial_monthly_fee.notes || '').trim(),
        created_at: now,
        updated_at: now,
      });
    }

    writeDb(db);
    return getStudentById(studentId);
  }

  function updateStudent(id, payload) {
    const db = readDb();
    const idx = db.students.findIndex((s) => s.id === Number(id));
    if (idx === -1) {
      throw new Error('Student not found.');
    }
    const existing = db.students[idx];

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
        : existing.categories;

    const studentCode =
      payload.student_code !== undefined
        ? String(payload.student_code).trim() || existing.student_code
        : existing.student_code;

    if (
      db.students.some(
        (s) =>
          s.id !== existing.id &&
          s.student_code.toLowerCase() === studentCode.toLowerCase()
      )
    ) {
      throw new Error(`Student ID ${studentCode} already exists.`);
    }

    const feePlan =
      payload.fee_plan !== undefined
        ? normalizeFeePlan(payload.fee_plan)
        : normalizeFeePlan(existing.fee_plan);

    const admissionAmount =
      feePlan === 'standard'
        ? payload.admission_fee_amount !== undefined
          ? Math.max(0, Number(payload.admission_fee_amount) || 0)
          : existing.admission_fee_amount
        : 0;
    const admissionPaid =
      feePlan === 'standard'
        ? payload.admission_fee_paid !== undefined
          ? Math.max(0, Number(payload.admission_fee_paid) || 0)
          : existing.admission_fee_paid
        : 0;
    const admissionStatus =
      feePlan === 'no_admission' || feePlan === 'full_free'
        ? 'Waived'
        : payload.admission_fee_status &&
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

    db.students[idx] = {
      ...existing,
      student_code: studentCode,
      full_name: fullName,
      phone: payload.phone !== undefined ? String(payload.phone).trim() : existing.phone,
      guardian_name:
        payload.guardian_name !== undefined
          ? String(payload.guardian_name).trim()
          : existing.guardian_name,
      age: Number.isNaN(ageVal) ? null : ageVal,
      address:
        payload.address !== undefined ? String(payload.address).trim() : existing.address,
      batch_timing:
        payload.batch_timing !== undefined
          ? String(payload.batch_timing).trim()
          : existing.batch_timing,
      joining_date:
        payload.joining_date !== undefined
          ? String(payload.joining_date).trim() || existing.joining_date
          : existing.joining_date,
      fee_plan: feePlan,
      admission_fee_amount: admissionAmount,
      admission_fee_paid: admissionPaid,
      admission_fee_status: admissionStatus,
      admission_paid_date: admissionPaidDate,
      admission_payment_mode:
        payload.admission_payment_mode !== undefined
          ? String(payload.admission_payment_mode).trim()
          : existing.admission_payment_mode,
      monthly_fee_rate:
        feePlan === 'full_free'
          ? 0
          : payload.monthly_fee_rate !== undefined
            ? Math.max(0, Number(payload.monthly_fee_rate) || 0)
            : existing.monthly_fee_rate,
      status:
        payload.status !== undefined
          ? payload.status === 'Inactive'
            ? 'Inactive'
            : 'Active'
          : existing.status,
      notes: payload.notes !== undefined ? String(payload.notes).trim() : existing.notes,
      categories,
      updated_at: new Date().toISOString(),
    };

    writeDb(db);
    return getStudentById(id);
  }

  function deleteStudent(id) {
    const db = readDb();
    const before = db.students.length;
    db.students = db.students.filter((s) => s.id !== Number(id));
    if (db.students.length === before) {
      throw new Error('Student not found.');
    }
    db.monthlyFees = db.monthlyFees.filter((f) => f.student_id !== Number(id));
    writeDb(db);
    return { deleted: true, id: Number(id) };
  }

  function upsertMonthlyFee(studentId, payload) {
    const db = readDb();
    const student = db.students.find((s) => s.id === Number(studentId));
    if (!student) {
      throw new Error('Student not found.');
    }

    const feeMonth = validateMonthKey(payload.fee_month);
    const status = payload.status === 'Pending' ? 'Pending' : 'Paid';
    const amount = Math.max(0, Number(payload.amount ?? student.monthly_fee_rate) || 0);
    const paidDate =
      status === 'Paid'
        ? String(payload.paid_date || '').trim() || getTodayDate()
        : '';
    const paymentMode = String(payload.payment_mode || 'Cash').trim() || 'Cash';
    const notes = String(payload.notes || '').trim();
    const now = new Date().toISOString();

    const idx = db.monthlyFees.findIndex(
      (f) => f.student_id === Number(studentId) && f.fee_month === feeMonth
    );
    const existingFee = idx !== -1 ? db.monthlyFees[idx] : null;
    const receiptNo =
      String(payload.receipt_no || '').trim() ||
      existingFee?.receipt_no ||
      (status === 'Paid' ? nextReceiptNo(db.monthlyFees, feeMonth) : '');

    if (existingFee) {
      db.monthlyFees[idx] = {
        ...existingFee,
        amount,
        status,
        paid_date: paidDate,
        payment_mode: paymentMode,
        receipt_no: receiptNo,
        notes,
        updated_at: now,
      };
    } else {
      db.monthlyFees.push({
        id: db.nextMonthlyFeeId++,
        student_id: Number(studentId),
        fee_month: feeMonth,
        amount,
        status,
        paid_date: paidDate,
        payment_mode: paymentMode,
        receipt_no: receiptNo,
        notes,
        created_at: now,
        updated_at: now,
      });
    }

    writeDb(db);
    return getStudentById(studentId, feeMonth);
  }

  function deleteMonthlyFee(studentId, feeMonth) {
    const validMonth = validateMonthKey(feeMonth);
    const db = readDb();
    const before = db.monthlyFees.length;
    db.monthlyFees = db.monthlyFees.filter(
      (f) => !(f.student_id === Number(studentId) && f.fee_month === validMonth)
    );
    if (db.monthlyFees.length === before) {
      throw new Error('Monthly fee record not found.');
    }
    writeDb(db);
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

    const categories = listCategories();
    const byCategory = categories.map((cat) => {
      const catStudents = students.filter((s) => s.categories.includes(cat));
      const catActive = catStudents.filter((s) => s.status === 'Active');
      const catAdmCollected = catStudents.reduce(
        (sum, s) => sum + Number(s.admission_fee_paid || 0),
        0
      );
      const catAdmPending = catStudents.reduce(
        (sum, s) =>
          sum +
          Math.max(0, Number(s.admission_fee_amount || 0) - Number(s.admission_fee_paid || 0)),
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

  function escapeCsv(value) {
    const str = String(value ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function buildStudentsCsv(students, monthKey) {
    const headers = [
      'Student ID',
      'Full Name',
      'Categories',
      'Phone',
      'Guardian Name',
      'Age',
      'Address',
      'Batch/Timing',
      'Joining Date',
      'Status',
      'Admission Fee Amount',
      'Admission Fee Paid',
      'Admission Status',
      'Monthly Fee Rate',
      `Monthly Fee (${monthKey}) Status`,
      `Monthly Fee (${monthKey}) Amount`,
      'Total Monthly Paid',
    ];

    const rows = students.map((s) => [
      s.student_code,
      s.full_name,
      s.categories.join(' | '),
      s.phone,
      s.guardian_name,
      s.age ?? '',
      s.address,
      s.batch_timing,
      s.joining_date,
      s.status,
      s.admission_fee_amount,
      s.admission_fee_paid,
      s.admission_fee_status,
      s.monthly_fee_rate,
      s.selected_month_status,
      s.selected_month_fee ? s.selected_month_fee.amount : s.monthly_fee_rate,
      s.total_monthly_paid,
    ]);

    return [headers, ...rows]
      .map((row) => row.map(escapeCsv).join(','))
      .join('\r\n');
  }

  function exportBackupJson() {
    const db = readDb();
    return JSON.stringify(
      {
        app: 'Kala Art Space Kakkur',
        exported_at: new Date().toISOString(),
        categories: db.categories,
        categoryIcons: db.categoryIcons,
        students: db.students,
        monthlyFees: db.monthlyFees,
      },
      null,
      2
    );
  }

  function importBackupJson(jsonText) {
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      throw new Error('Invalid backup JSON file.');
    }
    if (!parsed || !Array.isArray(parsed.students) || !Array.isArray(parsed.monthlyFees)) {
      throw new Error('Backup file is missing students or monthlyFees data.');
    }
    const db = readDb();
    let maxStudentId = 0;
    for (const s of parsed.students) {
      if (Number(s.id) > maxStudentId) maxStudentId = Number(s.id);
    }
    let maxFeeId = 0;
    for (const f of parsed.monthlyFees) {
      if (Number(f.id) > maxFeeId) maxFeeId = Number(f.id);
    }

    const catSet = new Set(
      Array.isArray(parsed.categories) && parsed.categories.length > 0
        ? parsed.categories
        : DEFAULT_CATEGORIES
    );
    for (const s of parsed.students) {
      for (const c of s.categories || []) {
        catSet.add(c);
      }
    }

    db.categories = [...catSet];
    db.categoryIcons = {
      ...DEFAULT_CATEGORY_ICONS,
      ...(parsed.categoryIcons || {}),
    };
    db.students = parsed.students;
    db.monthlyFees = parsed.monthlyFees;
    db.nextStudentId = maxStudentId + 1;
    db.nextMonthlyFeeId = maxFeeId + 1;
    writeDb(db);
    return {
      students_count: db.students.length,
      monthly_fees_count: db.monthlyFees.length,
    };
  }

  const DEFAULT_WHATSAPP_TEMPLATE =
    'Namaste {name} ({code}),\n' +
    'This is a gentle reminder from *Kala Art Space Kakkur* regarding your pending fee(s) for {categories}:\n' +
    '{pending_details}\n' +
    '*Total Pending: ₹{total_pending}*\n' +
    'Kindly complete the payment at your earliest convenience. Thank you!';

  function formatMonthReadable(monthKey) {
    if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return String(monthKey || '');
    const [y, m] = monthKey.split('-').map(Number);
    const dt = new Date(y, m - 1, 1);
    return dt.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  }

  function normalizeWhatsAppPhone(rawPhone, defaultCountryCode = '91') {
    let digits = String(rawPhone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('00')) {
      digits = digits.slice(2);
    }
    if (digits.length === 11 && digits.startsWith('0')) {
      digits = digits.slice(1);
    }
    if (digits.length === 10) {
      digits = `${defaultCountryCode}${digits}`;
    }
    if (digits.length < 10 || digits.length > 15) return '';
    return digits;
  }

  function getStudentPendingInfo(student, monthKey, scope = 'all') {
    const admPending = Math.max(
      0,
      Number(student.admission_fee_amount || 0) - Number(student.admission_fee_paid || 0)
    );
    const isActive = student.status !== 'Inactive';
    const monRec =
      student.selected_month === monthKey
        ? student.selected_month_fee
        : (student.monthly_fees || []).find((f) => f.fee_month === monthKey) || null;
    const monStatus = monRec ? monRec.status : 'Pending';
    const monPending =
      isActive && monStatus !== 'Paid'
        ? Math.max(0, Number(monRec ? monRec.amount : student.monthly_fee_rate) || 0)
        : 0;

    const includeAdm = scope === 'all' || scope === 'admission';
    const includeMon = scope === 'all' || scope === 'monthly';
    const effectiveAdm = includeAdm ? admPending : 0;
    const effectiveMon = includeMon ? monPending : 0;
    const totalPending = effectiveAdm + effectiveMon;

    return {
      admissionPending: effectiveAdm,
      monthlyPending: effectiveMon,
      totalPending,
      hasPending: totalPending > 0,
    };
  }

  function buildWhatsAppReminderText(
    student,
    monthKey,
    template = DEFAULT_WHATSAPP_TEMPLATE,
    scope = 'all'
  ) {
    const info = getStudentPendingInfo(student, monthKey, scope);
    const monthLabel = formatMonthReadable(monthKey);
    const lines = [];
    if (info.admissionPending > 0) {
      lines.push(`• Admission Fee Balance: ₹${info.admissionPending.toLocaleString('en-IN')}`);
    }
    if (info.monthlyPending > 0) {
      lines.push(`• Monthly Fee (${monthLabel}): ₹${info.monthlyPending.toLocaleString('en-IN')}`);
    }
    const pendingDetails =
      lines.length > 0 ? lines.join('\n') : `• Fee Pending: ₹${info.totalPending}`;

    return String(template || DEFAULT_WHATSAPP_TEMPLATE)
      .replace(/\{name\}/g, student.full_name || 'Student')
      .replace(/\{code\}/g, student.student_code || '')
      .replace(/\{categories\}/g, (student.categories || []).join(', '))
      .replace(/\{month\}/g, monthLabel)
      .replace(/\{pending_details\}/g, pendingDetails)
      .replace(/\{total_pending\}/g, info.totalPending.toLocaleString('en-IN'));
  }

  function buildWhatsAppUrl(rawPhone, messageText, defaultCountryCode = '91') {
    const phone = normalizeWhatsAppPhone(rawPhone, defaultCountryCode);
    if (!phone) return '';
    return `https://wa.me/${phone}?text=${encodeURIComponent(String(messageText || ''))}`;
  }

  globalScope.KalaStore = {
    DEFAULT_CATEGORIES,
    PAYMENT_MODES,
    DEFAULT_WHATSAPP_TEMPLATE,
    getCurrentMonthKey,
    getTodayDate,
    loginAdmin,
    getSessionAdmin,
    logoutAdmin,
    changeAdminPassword,
    listCategories,
    getCategoryIcons,
    addCategory,
    deleteCategory,
    listStudents,
    getStudentById,
    createStudent,
    updateStudent,
    deleteStudent,
    upsertMonthlyFee,
    deleteMonthlyFee,
    getSummary,
    buildStudentsCsv,
    exportBackupJson,
    importBackupJson,
    loadRemoteCache(categories, categoryIcons, students, monthlyFees) {
      const parsed = {
        categories: Array.isArray(categories) ? categories : [...DEFAULT_CATEGORIES],
        categoryIcons: categoryIcons || {},
        students: Array.isArray(students) ? students : [],
        monthlyFees: Array.isArray(monthlyFees) ? monthlyFees : [],
      };
      const maxStudentId = parsed.students.reduce((m, row) => Math.max(m, Number(row.id) || 0), 0);
      const maxFeeId = parsed.monthlyFees.reduce((m, row) => Math.max(m, Number(row.id) || 0), 0);
      globalScope.__KALA_REMOTE_CACHE = {
        version: 1,
        nextStudentId: maxStudentId + 1,
        nextMonthlyFeeId: maxFeeId + 1,
        categories: parsed.categories,
        categoryIcons: { ...DEFAULT_CATEGORY_ICONS, ...parsed.categoryIcons },
        students: parsed.students,
        monthlyFees: parsed.monthlyFees,
        admin: null,
      };
      return true;
    },
    normalizeWhatsAppPhone,
    getStudentPendingInfo,
    buildWhatsAppReminderText,
    buildWhatsAppUrl,
  };
})(typeof window !== 'undefined' ? window : globalThis);
