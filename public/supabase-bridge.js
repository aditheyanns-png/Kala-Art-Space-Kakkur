/* Supabase bridge for Kala Art Space Kakkur.
   Browser-safe publishable key only. Database access is protected by RLS. */
(function (global) {
  'use strict';
  const SUPABASE_URL = 'https://xxjuqtdnovzdiotpqkre.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_MAfRWv0ZAEagoWNe1h-o6Q_RbvXdx7V';
  const ADMIN_UID = '56658920-0678-48ad-a65c-63d474735c43';
  let client;
  let loaded = false;

  function getClient() {
    if (!global.supabase || !global.supabase.createClient) {
      throw new Error('Supabase library did not load. Check your internet connection and refresh.');
    }
    if (!client) client = global.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    return client;
  }
  async function session() {
    const { data, error } = await getClient().auth.getSession();
    if (error) throw error;
    return data.session;
  }
  async function requireAdmin() {
    const s = await session();
    if (!s || s.user.id !== ADMIN_UID) throw new Error('Please sign in with the authorized administrator account.');
    return s;
  }
  async function refresh() {
    await requireAdmin();
    const db = getClient();
    const [cats, students, fees] = await Promise.all([
      db.from('categories').select('id,name,icon').order('id'),
      db.from('students').select('*').order('id'),
      db.from('monthly_fees').select('*').order('id')
    ]);
    for (const result of [cats, students, fees]) if (result.error) throw result.error;
    const icons = {};
    for (const c of cats.data || []) icons[c.name] = c.icon || '🎭';
    global.KalaStore.loadRemoteCache(
      (cats.data || []).map(c => c.name),
      icons,
      students.data || [],
      fees.data || []
    );
    loaded = true;
    return true;
  }
  function appAdmin(user) {
    return { id: user.id, username: user.email, display_name: user.user_metadata?.display_name || 'Institute Admin' };
  }
  async function request(url, options = {}) {
    const db = getClient();
    const method = (options.method || 'GET').toUpperCase();
    const u = new URL(url, location.origin);
    const path = u.pathname;
    const body = options.body ? JSON.parse(options.body) : {};
    if (method === 'GET' && path === '/api/auth/me') {
      const s = await session();
      if (!s) return { authenticated: false };
      if (s.user.id !== ADMIN_UID) { await db.auth.signOut(); return { authenticated: false }; }
      if (!loaded) await refresh();
      return { authenticated: true, admin: appAdmin(s.user) };
    }
    if (method === 'POST' && path === '/api/auth/login') {
      const email = String(body.username || '').trim();
      const { data, error } = await db.auth.signInWithPassword({ email, password: body.password });
      if (error) throw new Error(error.message);
      if (data.user.id !== ADMIN_UID) {
        await db.auth.signOut();
        throw new Error('This account is not authorized as the institute administrator.');
      }
      await refresh();
      return { authenticated: true, admin: appAdmin(data.user) };
    }
    if (method === 'POST' && path === '/api/auth/logout') {
      const { error } = await db.auth.signOut();
      if (error) throw error;
      loaded = false;
      global.__KALA_REMOTE_CACHE = null;
      return { ok: true };
    }
    await requireAdmin();
    if (!loaded) await refresh();

    if (method === 'POST' && path === '/api/auth/change-password') {
      const { data: userData, error: userError } = await db.auth.getUser();
      if (userError) throw userError;
      const { error: verifyError } = await db.auth.signInWithPassword({
        email: userData.user.email, password: body.current_password
      });
      if (verifyError) throw new Error('Current password is incorrect.');
      const { error } = await db.auth.updateUser({ password: body.new_password });
      if (error) throw error;
      return { ok: true };
    }
    if (method === 'GET' && path === '/api/summary') {
      const month = u.searchParams.get('month') || '';
      return global.KalaStore.getSummary(month);
    }
    if (method === 'GET' && path === '/api/students') {
      return { students: global.KalaStore.listStudents({
        category: u.searchParams.get('category') || '',
        search: u.searchParams.get('search') || '',
        status: u.searchParams.get('status') || '',
        month: u.searchParams.get('month') || ''
      }) };
    }
    if (method === 'POST' && path === '/api/students') {
      const local = global.KalaStore.createStudent(body);
      // KalaStore returns a hydrated student object. These fields are derived
      // from monthly_fees and are not columns in the students table.
      const {
        id,
        monthly_fees,
        selected_month,
        selected_month_fee,
        selected_month_status,
        total_monthly_paid,
        ...row
      } = local;
      // PostgreSQL INTEGER columns must receive null, not an empty string.
      if (row.age === '') row.age = null;
      if (row.age !== null && row.age !== undefined) row.age = Number(row.age);
      const { data, error } = await db.from('students').insert(row).select().single();
      if (error) throw error;
      if (body.initial_monthly_fee && body.initial_monthly_fee.fee_month) {
        const f = body.initial_monthly_fee;
        const { error: feeError } = await db.from('monthly_fees').upsert({
          student_id: data.id, fee_month: f.fee_month, amount: Number(f.amount || data.monthly_fee_rate || 0),
          status: f.status === 'Pending' ? 'Pending' : 'Paid',
          paid_date: f.status === 'Pending' ? null : (f.paid_date || new Date().toISOString().slice(0,10)),
          payment_mode: f.payment_mode || 'Cash', receipt_no: '', notes: ''
        }, { onConflict: 'student_id,fee_month' });
        if (feeError) throw feeError;
      }
      await refresh();
      return { student: global.KalaStore.getStudentById(data.id) };
    }
    const match = /^\/api\/students\/(\d+)$/.exec(path);
    if (match) {
      const id = Number(match[1]);
      if (method === 'GET') {
        const st = global.KalaStore.getStudentById(id, u.searchParams.get('month') || '');
        if (!st) throw new Error('Student not found.');
        return { student: st };
      }
      if (method === 'PUT') {
        const old = global.KalaStore.getStudentById(id);
        if (!old) throw new Error('Student not found.');
        const merged = { ...old, ...body, updated_at: new Date().toISOString() };
        // The age input is optional; convert its blank form value to SQL NULL.
        if (merged.age === '') merged.age = null;
        if (merged.age !== null && merged.age !== undefined) merged.age = Number(merged.age);
        delete merged.monthly_fees; delete merged.selected_month_fee; delete merged.selected_month;
        delete merged.selected_month_status; delete merged.total_monthly_paid;
        const { data, error } = await db.from('students').update(merged).eq('id', id).select().single();
        if (error) throw error;
        await refresh();
        return { student: global.KalaStore.getStudentById(data.id) };
      }
      if (method === 'DELETE') {
        const { error } = await db.from('students').delete().eq('id', id);
        if (error) throw error;
        await refresh();
        return { deleted: true, id };
      }
    }
    const feePost = /^\/api\/students\/(\d+)\/monthly-fees$/.exec(path);
    if (feePost && method === 'POST') {
      const studentId = Number(feePost[1]);
      const old = global.KalaStore.getStudentById(studentId);
      if (!old) throw new Error('Student not found.');
      const feeMonth = body.fee_month;
      const existing = (old.monthly_fees || []).find(f => f.fee_month === feeMonth);
      const paidCount = global.KalaStore.listStudents().reduce(
        (n, s) => n + (s.monthly_fees || []).filter(f => f.fee_month === feeMonth && f.status === 'Paid').length, 0
      );
      const generatedReceipt = `KAK-${String(feeMonth).replace('-', '')}-${String(paidCount + 1).padStart(3, '0')}`;
      const payload = {
        student_id: studentId, fee_month: feeMonth,
        amount: Math.max(0, Number(body.amount ?? old.monthly_fee_rate) || 0),
        status: body.status === 'Pending' ? 'Pending' : 'Paid',
        paid_date: body.status === 'Pending' ? null : (body.paid_date || new Date().toISOString().slice(0,10)),
        payment_mode: body.payment_mode || 'Cash',
        receipt_no: body.receipt_no || existing?.receipt_no || (body.status === 'Pending' ? '' : generatedReceipt),
        notes: body.notes || '',
        updated_at: new Date().toISOString()
      };
      const { error } = await db.from('monthly_fees').upsert(payload, { onConflict: 'student_id,fee_month' });
      if (error) throw error;
      await refresh();
      return { student: global.KalaStore.getStudentById(studentId, feeMonth) };
    }
    const feeDelete = /^\/api\/students\/(\d+)\/monthly-fees\/(\d{4}-\d{2})$/.exec(path);
    if (feeDelete && method === 'DELETE') {
      const { error } = await db.from('monthly_fees').delete()
        .eq('student_id', Number(feeDelete[1])).eq('fee_month', feeDelete[2]);
      if (error) throw error;
      await refresh();
      return { student: global.KalaStore.getStudentById(Number(feeDelete[1]), feeDelete[2]) };
    }
    throw new Error(`Unsupported operation: ${method} ${path}`);
  }

  async function importBackup(parsed) {
    await requireAdmin();
    if (!parsed || !Array.isArray(parsed.students) || !Array.isArray(parsed.monthlyFees)) {
      throw new Error('Backup file is missing students or monthlyFees data.');
    }
    const db = getClient();
    const cats = (parsed.categories || []).map(name => ({
      name, icon: (parsed.categoryIcons || {})[name] || '🎭'
    }));
    if (cats.length) {
      const { error } = await db.from('categories').upsert(cats, { onConflict: 'name' });
      if (error) throw error;
    }
    if (parsed.students.length) {
      const { error } = await db.from('students').upsert(parsed.students, { onConflict: 'id' });
      if (error) throw error;
    }
    if (parsed.monthlyFees.length) {
      const { error } = await db.from('monthly_fees').upsert(parsed.monthlyFees, { onConflict: 'id' });
      if (error) throw error;
    }
    await refresh();
    return { students_count: parsed.students.length, monthly_fees_count: parsed.monthlyFees.length };
  }
  async function addCategory(name, icon) {
    await requireAdmin();
    const { error } = await getClient().from('categories').insert({ name, icon: icon || '🎭' });
    if (error) throw error;
    await refresh();
    return { name, icon: icon || '🎭', categories: global.KalaStore.listCategories() };
  }
  async function deleteCategory(name) {
    await requireAdmin();
    const assigned = global.KalaStore.listStudents().filter(s => (s.categories || []).includes(name)).length;
    if (assigned) throw new Error(`Cannot remove "${name}" because ${assigned} student(s) are assigned to it.`);
    const { error } = await getClient().from('categories').delete().eq('name', name);
    if (error) throw error;
    await refresh();
    return { deleted: name, categories: global.KalaStore.listCategories() };
  }
  global.KalaSupabase = { request, refresh, addCategory, deleteCategory, importBackup, getClient };
})(window);
