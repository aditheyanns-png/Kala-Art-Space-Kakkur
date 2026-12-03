const BUILTIN_CATEGORIES = [
  'Music',
  'Drawing',
  'Flute',
  'Tabla',
  'Mridangam',
  'Harmonium',
];

const PAYMENT_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Card'];

function getCategories() {
  return window.KalaStore.listCategories();
}

function getCategoryIcons() {
  return window.KalaStore.getCategoryIcons();
}

function getCategoryIcon(cat) {
  return getCategoryIcons()[cat] || '🎭';
}

function getCategoryStyleKey(cat) {
  if (BUILTIN_CATEGORIES.includes(cat)) return cat;
  let hash = 0;
  for (let i = 0; i < String(cat || '').length; i += 1) {
    hash = (hash * 31 + cat.charCodeAt(i)) >>> 0;
  }
  return `custom-${hash % 6}`;
}

const state = {
  view: 'students', // 'students' | 'board' | 'fees'
  layout: 'cards', // 'cards' | 'table'
  category: 'All',
  search: '',
  statusFilter: 'All',
  feeFilter: 'All',
  month: getCurrentMonthKey(),
  students: [],
  summary: null,
  activeFeeStudentId: null,
  sentWhatsappIds: new Set(),
  waTemplate: '',
};

function getCurrentMonthKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function getTodayDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function shiftMonth(monthKey, delta) {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y, m - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(monthKey) {
  if (!monthKey) return '';
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y, m - 1, 1);
  return dt.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

function formatMoney(val) {
  const num = Number(val || 0);
  return `₹${num.toLocaleString('en-IN')}`;
}

function getInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.toggle('error', isError);
  el.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    el.classList.add('hidden');
  }, 3200);
}

function showLoginView() {
  document.getElementById('loginView').classList.remove('hidden');
  document.getElementById('appShell').classList.add('hidden');
  document.getElementById('loginError').classList.add('hidden');
  document.getElementById('loginPassword').value = '';
  setTimeout(() => {
    document.getElementById('loginUsername')?.focus();
  }, 50);
}

function showAppView(admin) {
  document.getElementById('loginView').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
  if (admin) {
    document.getElementById('adminDisplayName').textContent =
      admin.display_name || 'Institute Admin';
    document.getElementById('adminUsernameBadge').textContent = `@${admin.username}`;
  }
}

function downloadTextFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function api(url, options = {}) {
  const store = window.KalaStore;
  const method = (options.method || 'GET').toUpperCase();
  const parsedUrl = new URL(url, 'http://localhost');
  const pathname = parsedUrl.pathname;
  const body = options.body ? JSON.parse(options.body) : {};

  if (method === 'GET' && pathname === '/api/auth/me') {
    const admin = await store.getSessionAdmin();
    if (!admin) return { authenticated: false };
    return { authenticated: true, admin };
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    const admin = await store.loginAdmin(body.username, body.password);
    return { authenticated: true, admin };
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    store.logoutAdmin();
    return { ok: true };
  }

  const sessionAdmin = await store.getSessionAdmin();
  if (!sessionAdmin) {
    showLoginView();
    throw new Error('Please sign in to continue.');
  }

  if (method === 'POST' && pathname === '/api/auth/change-password') {
    return store.changeAdminPassword(body.current_password, body.new_password);
  }

  if (method === 'GET' && pathname === '/api/summary') {
    return store.getSummary(parsedUrl.searchParams.get('month') || '');
  }

  if (method === 'GET' && pathname === '/api/students') {
    return {
      students: store.listStudents({
        category: parsedUrl.searchParams.get('category') || '',
        search: parsedUrl.searchParams.get('search') || '',
        status: parsedUrl.searchParams.get('status') || '',
        month: parsedUrl.searchParams.get('month') || '',
      }),
    };
  }

  if (method === 'POST' && pathname === '/api/students') {
    return { student: store.createStudent(body) };
  }

  const studentMatch = /^\/api\/students\/(\d+)$/.exec(pathname);
  if (studentMatch) {
    const id = Number(studentMatch[1]);
    if (method === 'GET') {
      const student = store.getStudentById(
        id,
        parsedUrl.searchParams.get('month') || ''
      );
      if (!student) throw new Error('Student not found.');
      return { student };
    }
    if (method === 'PUT') {
      return { student: store.updateStudent(id, body) };
    }
    if (method === 'DELETE') {
      return store.deleteStudent(id);
    }
  }

  const monthlyPostMatch = /^\/api\/students\/(\d+)\/monthly-fees$/.exec(pathname);
  if (monthlyPostMatch && method === 'POST') {
    return {
      student: store.upsertMonthlyFee(Number(monthlyPostMatch[1]), body),
    };
  }

  const monthlyDeleteMatch =
    /^\/api\/students\/(\d+)\/monthly-fees\/(\d{4}-\d{2})$/.exec(pathname);
  if (monthlyDeleteMatch && method === 'DELETE') {
    return {
      student: store.deleteMonthlyFee(
        Number(monthlyDeleteMatch[1]),
        monthlyDeleteMatch[2]
      ),
    };
  }

  throw new Error(`Unsupported operation: ${method} ${pathname}`);
}

function renderSidebarCategories() {
  const container = document.getElementById('categoryNavList');
  const categories = getCategories();
  const icons = getCategoryIcons();
  container.innerHTML = categories
    .map(
      (cat) => `
      <button class="nav-item" data-view="students" data-category="${escapeHtml(cat)}">
        <span class="nav-icon">${icons[cat] || '🎭'}</span>
        <span class="nav-title">${escapeHtml(cat)}</span>
        <span class="nav-badge" id="count-${escapeHtml(cat)}">0</span>
      </button>
    `
    )
    .join('');

  container.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.view = btn.dataset.view;
      state.category = btn.dataset.category || 'All';
      document.getElementById('sidebar').classList.remove('open');
      document.getElementById('sidebarBackdrop').classList.add('hidden');
      await loadData();
    });
  });
}

function renderQuickCategoryStrip() {
  const strip = document.getElementById('quickCategoryStrip');
  const sum = state.summary;
  const totalCount = sum ? sum.total_students : 0;
  const catMap = new Map((sum?.by_category || []).map((c) => [c.category, c.total_students]));
  const categories = getCategories();
  const icons = getCategoryIcons();

  const pills = [
    { cat: 'All', label: 'All Students', icon: '✨', count: totalCount },
    ...categories.map((c) => ({
      cat: c,
      label: c,
      icon: icons[c] || '🎭',
      count: catMap.get(c) || 0,
    })),
  ];

  strip.innerHTML = pills
    .map((p) => {
      const isActive = state.view === 'students' && state.category === p.cat;
      return `
        <button type="button" class="strip-pill ${isActive ? 'active' : ''}" data-strip-cat="${escapeHtml(
        p.cat
      )}">
          <span>${p.icon}</span>
          <span>${escapeHtml(p.label)}</span>
          <span class="strip-count">${p.count}</span>
        </button>
      `;
    })
    .join('');

  strip.querySelectorAll('[data-strip-cat]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.view = 'students';
      state.category = btn.dataset.stripCat;
      await loadData();
    });
  });
}

function updateSidebarActive() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    const v = btn.dataset.view;
    const c = btn.dataset.category;
    const isActive =
      state.view === v && (v !== 'students' || state.category === c);
    btn.classList.toggle('active', isActive);
  });
}

function renderCategoryPicker(selectedCategories = []) {
  const picker = document.getElementById('fCategoryPicker');
  const categories = getCategories();
  const icons = getCategoryIcons();
  picker.innerHTML = categories
    .map((cat) => {
      const checked = selectedCategories.includes(cat);
      return `
      <label class="cat-option ${checked ? 'selected' : ''}">
        <input type="checkbox" name="categories" value="${escapeHtml(cat)}" ${
        checked ? 'checked' : ''
      } />
        <span>${icons[cat] || '🎭'} ${escapeHtml(cat)}</span>
      </label>
    `;
    })
    .join('');

  picker.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.addEventListener('change', () => {
      cb.closest('.cat-option').classList.toggle('selected', cb.checked);
    });
  });
}

function getFilteredStudents() {
  return state.students.filter((s) => {
    if (state.statusFilter !== 'All' && s.status !== state.statusFilter) {
      return false;
    }
    if (state.feeFilter === 'MonthlyPaid' && s.selected_month_status !== 'Paid') {
      return false;
    }
    if (state.feeFilter === 'MonthlyPending' && s.selected_month_status !== 'Pending') {
      return false;
    }
    if (
      state.feeFilter === 'AdmissionPending' &&
      s.admission_fee_status === 'Paid'
    ) {
      return false;
    }
    if (state.search.trim()) {
      const q = state.search.trim().toLowerCase();
      const hay = [
        s.full_name,
        s.student_code,
        s.phone,
        s.guardian_name,
        s.address,
        s.categories.join(' '),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

async function loadData() {
  const categories = getCategories();
  if (state.category !== 'All' && !categories.includes(state.category)) {
    state.category = 'All';
  }
  renderSidebarCategories();

  const params = new URLSearchParams({ month: state.month });
  if (state.view === 'students' && state.category !== 'All') {
    params.set('category', state.category);
  }
  const [studentsRes, summaryRes] = await Promise.all([
    api(`/api/students?${params.toString()}`),
    api(`/api/summary?month=${encodeURIComponent(state.month)}`),
  ]);

  state.students = studentsRes.students || [];
  state.summary = summaryRes;

  updateCountsAndKpis();
  renderQuickCategoryStrip();
  renderMain();
}

function updateCountsAndKpis() {
  const sum = state.summary;
  if (!sum) return;

  const allBadge = document.getElementById('count-All');
  if (allBadge) allBadge.textContent = sum.total_students;

  for (const catStat of sum.by_category || []) {
    const el = document.getElementById(`count-${catStat.category}`);
    if (el) el.textContent = catStat.total_students;
  }

  const monthText = formatMonthLabel(state.month);
  document.getElementById('kpiMonthCollectedLabel').textContent = `Monthly Fee Collected (${monthText})`;
  document.getElementById('kpiMonthPendingLabel').textContent = `Monthly Fee Pending (${monthText})`;

  let admCol = sum.admission_collected;
  let admPend = sum.admission_pending;
  let monCol = sum.monthly_collected;
  let monPend = sum.monthly_pending;

  if (state.view === 'students' && state.category !== 'All') {
    const catRow = sum.by_category.find((c) => c.category === state.category);
    const catStudents = state.students;
    const activeCount = catStudents.filter((s) => s.status === 'Active').length;
    const paidCount = catStudents.filter(
      (s) => s.status === 'Active' && s.selected_month_status === 'Paid'
    ).length;
    const pendCount = Math.max(0, activeCount - paidCount);

    admCol = catRow ? catRow.admission_collected : 0;
    admPend = catRow ? catRow.admission_pending : 0;
    monCol = catRow ? catRow.monthly_collected : 0;
    monPend = catRow ? catRow.monthly_pending : 0;

    document.getElementById('kpiStudents').textContent = catRow ? catRow.total_students : 0;
    document.getElementById('kpiStudentsMeta').textContent = `${activeCount} active in ${state.category}`;
    document.getElementById('kpiAdmCollected').textContent = formatMoney(admCol);
    document.getElementById('kpiAdmPending').textContent = `Pending: ${formatMoney(admPend)}`;
    document.getElementById('kpiMonthCollected').textContent = formatMoney(monCol);
    document.getElementById('kpiMonthPaidCount').textContent = `${paidCount} students paid`;
    document.getElementById('kpiMonthPending').textContent = formatMoney(monPend);
    document.getElementById('kpiMonthPendingCount').textContent = `${pendCount} students pending`;
  } else {
    document.getElementById('kpiStudents').textContent = sum.total_students;
    document.getElementById('kpiStudentsMeta').textContent = `${sum.active_students} active students`;
    document.getElementById('kpiAdmCollected').textContent = formatMoney(admCol);
    document.getElementById('kpiAdmPending').textContent = `Pending: ${formatMoney(admPend)}`;
    document.getElementById('kpiMonthCollected').textContent = formatMoney(monCol);
    document.getElementById('kpiMonthPaidCount').textContent = `${sum.monthly_paid_count} students paid`;
    document.getElementById('kpiMonthPending').textContent = formatMoney(monPend);
    document.getElementById('kpiMonthPendingCount').textContent = `${sum.monthly_pending_count} students pending`;
  }

  const admTotal = admCol + admPend;
  const admPct = admTotal > 0 ? Math.min(100, Math.round((admCol / admTotal) * 100)) : 0;
  document.getElementById('kpiAdmBar').style.width = `${admPct}%`;

  const monTotal = monCol + monPend;
  const monPct = monTotal > 0 ? Math.min(100, Math.round((monCol / monTotal) * 100)) : 0;
  document.getElementById('kpiMonthBar').style.width = `${monPct}%`;

  const allStudentsForWa = window.KalaStore.listStudents({ month: state.month });
  const pendingCount = allStudentsForWa.filter(
    (s) => window.KalaStore.getStudentPendingInfo(s, state.month, 'all').hasPending
  ).length;
  const waBadge = document.getElementById('waPendingBadge');
  if (waBadge) waBadge.textContent = pendingCount;
}

function updateHeaderTitles() {
  const titleEl = document.getElementById('pageTitle');
  const subEl = document.getElementById('pageSubtitle');
  const layoutSwitch = document.getElementById('layoutSwitch');

  layoutSwitch.classList.toggle('hidden', state.view === 'board');

  if (state.view === 'board') {
    titleEl.textContent = 'Separated Categories';
    subEl.textContent = `Students grouped across ${getCategories().join(', ')}`;
  } else if (state.view === 'fees') {
    titleEl.textContent = `Fees & Monthly Ledger — ${formatMonthLabel(state.month)}`;
    subEl.textContent =
      'Admission fees and monthly fee collection summary across all art categories';
  } else if (state.category !== 'All') {
    titleEl.textContent = `${getCategoryIcon(state.category)} ${state.category} Students`;
    subEl.textContent = `Showing students enrolled in ${state.category} at Kala Art Space Kakkur`;
  } else {
    titleEl.textContent = 'All Students';
    subEl.textContent = 'Manage admissions, art categories, and monthly fees effortlessly';
  }
}

function renderMain() {
  updateSidebarActive();
  updateHeaderTitles();

  const area = document.getElementById('contentArea');
  const filtered = getFilteredStudents();

  if (state.view === 'board') {
    area.innerHTML = renderCategoryBoard(filtered);
    bindContentEvents();
    return;
  }

  if (state.view === 'fees') {
    area.innerHTML = renderFeesView(filtered);
    bindContentEvents();
    return;
  }

  area.innerHTML =
    state.layout === 'table'
      ? renderStudentsTable(filtered)
      : renderStudentsCards(filtered);
  bindContentEvents();
}

function renderCategoryBadges(categories) {
  const icons = getCategoryIcons();
  return `<div class="cat-list">${categories
    .map(
      (cat) =>
        `<span class="cat-badge cat-${escapeHtml(getCategoryStyleKey(cat))}">${
          icons[cat] || '🎭'
        } ${escapeHtml(cat)}</span>`
    )
    .join('')}</div>`;
}

function renderEmptyState() {
  const scopeText =
    state.category !== 'All'
      ? `in ${escapeHtml(state.category)}`
      : 'matching your current filter';
  return `
    <div class="empty-state">
      <div style="font-size:44px">${
        state.category !== 'All' ? getCategoryIcon(state.category) : '🎨'
      }</div>
      <h3>No students found ${scopeText}</h3>
      <p>Add a new student to Kala Art Space Kakkur and assign their art category &amp; fees.</p>
      <button class="btn btn-brand" data-action="add-scoped">+ Add ${
        state.category !== 'All' ? escapeHtml(state.category) : 'New'
      } Student</button>
    </div>
  `;
}

function renderStudentsCards(students) {
  if (students.length === 0) return renderEmptyState();
  const monthLabel = formatMonthLabel(state.month);

  return `
    <div class="student-cards-grid">
      ${students
        .map((s) => {
          const primaryCat = s.categories[0] || 'Music';
          const mFee = s.selected_month_fee;
          const mAmount = mFee ? mFee.amount : s.monthly_fee_rate;
          const mStatus = s.selected_month_status;
          const infoLine = [s.phone, s.batch_timing, s.address].filter(Boolean).join(' • ');
          const pendingInfo = window.KalaStore.getStudentPendingInfo(s, state.month, 'all');

          return `
            <article class="student-card">
              <div class="student-card-top">
                <div class="student-identity">
                  <div class="avatar-circle avatar-${escapeHtml(
                    getCategoryStyleKey(primaryCat)
                  )}">${escapeHtml(
            getInitials(s.full_name)
          )}</div>
                  <div>
                    <div class="student-name">${escapeHtml(s.full_name)}</div>
                    <div class="student-meta-line">
                      <span class="code-pill">${escapeHtml(s.student_code)}</span>
                      <span>Joined ${escapeHtml(s.joining_date)}</span>
                    </div>
                  </div>
                </div>
                <span class="status-badge status-${escapeHtml(s.status)}">${escapeHtml(
            s.status
          )}</span>
              </div>

              ${renderCategoryBadges(s.categories)}

              <div class="student-sub">
                ${escapeHtml(infoLine || 'No contact/batch info added')}
              </div>

              <div class="fee-split-box">
                <div class="fee-mini-card">
                  <div class="fee-mini-label">Admission Fee</div>
                  <div class="fee-mini-val">${formatMoney(s.admission_fee_paid)} / ${formatMoney(
            s.admission_fee_amount
          )}</div>
                  <span class="status-badge status-${escapeHtml(
                    s.admission_fee_status
                  )}">${escapeHtml(s.admission_fee_status)}</span>
                </div>

                <div class="fee-mini-card">
                  <div class="fee-mini-label">${escapeHtml(monthLabel)} Fee</div>
                  <div class="fee-mini-val">${formatMoney(mAmount)}</div>
                  <span class="status-badge status-${escapeHtml(mStatus)}">${escapeHtml(
            mStatus
          )}</span>
                </div>
              </div>

              <div class="student-card-footer">
                ${
                  mStatus !== 'Paid'
                    ? `<button class="btn btn-sm btn-success" data-action="quick-pay" data-id="${s.id}">✓ Mark Paid</button>`
                    : `<button class="btn btn-sm btn-secondary" data-action="receipt" data-id="${s.id}">🧾 Receipt</button>`
                }
                ${
                  pendingInfo.hasPending
                    ? `<button class="btn btn-sm btn-whatsapp-soft" data-action="whatsapp" data-id="${s.id}" title="Send WhatsApp Fee Reminder">💬 Remind</button>`
                    : ''
                }
                <button class="btn btn-sm btn-secondary" data-action="fees" data-id="${
                  s.id
                }">💳 Fees</button>
                <button class="btn btn-sm btn-secondary" data-action="edit" data-id="${
                  s.id
                }">✎ Edit</button>
                <button class="btn btn-sm btn-danger-ghost" data-action="delete" data-id="${
                  s.id
                }">Delete</button>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderStudentsTable(students) {
  if (students.length === 0) return renderEmptyState();
  const monthLabel = formatMonthLabel(state.month);

  return `
    <div class="card">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Student</th>
              <th>Category</th>
              <th>Contact / Batch</th>
              <th>Admission Fee</th>
              <th>Monthly (${escapeHtml(monthLabel)})</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${students
              .map((s) => {
                const mFee = s.selected_month_fee;
                const mAmount = mFee ? mFee.amount : s.monthly_fee_rate;
                const mStatus = s.selected_month_status;
                const pendingInfo = window.KalaStore.getStudentPendingInfo(s, state.month, 'all');
                return `
                  <tr>
                    <td>
                      <div class="student-name">
                        <span class="code-pill">${escapeHtml(s.student_code)}</span>
                        ${escapeHtml(s.full_name)}
                      </div>
                      <div class="student-sub">
                        Joined: ${escapeHtml(s.joining_date)} •
                        <span class="status-badge status-${escapeHtml(s.status)}">${escapeHtml(
                  s.status
                )}</span>
                      </div>
                    </td>
                    <td>${renderCategoryBadges(s.categories)}</td>
                    <td>
                      <div>${escapeHtml(s.phone || '—')}</div>
                      <div class="student-sub">${escapeHtml(
                        [s.guardian_name, s.batch_timing, s.address]
                          .filter(Boolean)
                          .join(' • ') || 'No extra info'
                      )}</div>
                    </td>
                    <td>
                      <div class="fee-cell">
                        <span class="fee-amount">${formatMoney(
                          s.admission_fee_paid
                        )} / ${formatMoney(s.admission_fee_amount)}</span>
                        <span class="status-badge status-${escapeHtml(
                          s.admission_fee_status
                        )}">${escapeHtml(s.admission_fee_status)}</span>
                      </div>
                    </td>
                    <td>
                      <div class="fee-cell">
                        <span class="fee-amount">${formatMoney(mAmount)}</span>
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                          <span class="status-badge status-${escapeHtml(mStatus)}">${escapeHtml(
                  mStatus
                )}</span>
                          ${
                            mStatus !== 'Paid'
                              ? `<button class="btn btn-sm btn-success" data-action="quick-pay" data-id="${s.id}">Mark Paid</button>`
                              : `<button class="btn btn-sm btn-secondary" data-action="receipt" data-id="${s.id}">Receipt</button>`
                          }
                        </div>
                      </div>
                    </td>
                    <td>
                      <div class="row-actions">
                        ${
                          pendingInfo.hasPending
                            ? `<button class="btn btn-sm btn-whatsapp-soft" data-action="whatsapp" data-id="${s.id}" title="Send WhatsApp Fee Reminder">💬 Remind</button>`
                            : ''
                        }
                        <button class="btn btn-sm btn-secondary" data-action="fees" data-id="${
                          s.id
                        }">Manage Fees</button>
                        <button class="btn btn-sm btn-secondary" data-action="edit" data-id="${
                          s.id
                        }">Edit</button>
                        <button class="btn btn-sm btn-danger-ghost" data-action="delete" data-id="${
                          s.id
                        }">Delete</button>
                      </div>
                    </td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderCategoryBoard(students) {
  const categories = getCategories();
  const icons = getCategoryIcons();
  return `
    <div class="board-grid">
      ${categories
        .map((cat) => {
          const list = students.filter((s) => s.categories.includes(cat));
          const admCol = list.reduce((acc, s) => acc + Number(s.admission_fee_paid || 0), 0);
          const monCol = list.reduce(
            (acc, s) =>
              s.selected_month_fee && s.selected_month_fee.status === 'Paid'
                ? acc + Number(s.selected_month_fee.amount || 0)
                : acc,
            0
          );
          const styleKey = getCategoryStyleKey(cat);
          return `
          <section class="board-card" data-cat="${escapeHtml(cat)}">
            <div class="board-card-header">
              <div class="board-card-title">
                <span>${icons[cat] || '🎭'}</span>
                <span>${escapeHtml(cat)}</span>
                <span class="cat-badge cat-${escapeHtml(styleKey)}">${list.length}</span>
              </div>
              <button class="btn btn-sm btn-brand" data-action="add-category" data-category="${escapeHtml(
                cat
              )}">+ Add</button>
            </div>
            <div class="board-card-stats">
              <div class="board-stat">
                <span>Students</span>
                <strong>${list.length}</strong>
              </div>
              <div class="board-stat">
                <span>Admission Paid</span>
                <strong>${formatMoney(admCol)}</strong>
              </div>
              <div class="board-stat">
                <span>${escapeHtml(formatMonthLabel(state.month))}</span>
                <strong>${formatMoney(monCol)}</strong>
              </div>
            </div>
            <div class="board-student-list">
              ${
                list.length === 0
                  ? `<div class="board-empty">No students in ${escapeHtml(cat)} yet.</div>`
                  : list
                      .map((s) => {
                        const mStatus = s.selected_month_status;
                        return `
                          <div class="board-student-item">
                            <div>
                              <div class="student-name">${escapeHtml(s.full_name)}</div>
                              <div class="student-sub">${escapeHtml(s.student_code)} • ${escapeHtml(
                          s.phone || 'No phone'
                        )}</div>
                              <div style="margin-top:5px;display:flex;gap:5px;flex-wrap:wrap">
                                <span class="status-badge status-${escapeHtml(
                                  s.admission_fee_status
                                )}">Adm: ${escapeHtml(s.admission_fee_status)}</span>
                                <span class="status-badge status-${escapeHtml(
                                  mStatus
                                )}">Fee: ${escapeHtml(mStatus)}</span>
                              </div>
                            </div>
                            <div style="display:flex;flex-direction:column;gap:5px;align-items:flex-end">
                              ${
                                mStatus !== 'Paid'
                                  ? `<button class="btn btn-sm btn-success" data-action="quick-pay" data-id="${s.id}">Pay ₹${
                                      s.selected_month_fee
                                        ? s.selected_month_fee.amount
                                        : s.monthly_fee_rate
                                    }</button>`
                                  : ''
                              }
                              <button class="btn btn-sm btn-secondary" data-action="fees" data-id="${
                                s.id
                              }">Fees</button>
                            </div>
                          </div>
                        `;
                      })
                      .join('')
              }
            </div>
          </section>
        `;
      }).join('')}
    </div>
  `;
}

function renderFeesView(students) {
  const byCat = state.summary?.by_category || [];
  const icons = getCategoryIcons();
  return `
    <div class="card" style="margin-bottom:18px">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Category</th>
              <th>Students (Active)</th>
              <th>Admission Collected</th>
              <th>Admission Pending</th>
              <th>Monthly Collected (${escapeHtml(formatMonthLabel(state.month))})</th>
              <th>Monthly Pending</th>
            </tr>
          </thead>
          <tbody>
            ${byCat
              .map(
                (row) => `
              <tr>
                <td><span class="cat-badge cat-${escapeHtml(
                  getCategoryStyleKey(row.category)
                )}">${icons[row.category] || '🎭'} ${escapeHtml(row.category)}</span></td>
                <td>${row.total_students} (${row.active_students} active)</td>
                <td class="accent-teal"><strong>${formatMoney(row.admission_collected)}</strong></td>
                <td>${formatMoney(row.admission_pending)}</td>
                <td class="accent-green"><strong>${formatMoney(row.monthly_collected)}</strong></td>
                <td class="accent-amber"><strong>${formatMoney(row.monthly_pending)}</strong></td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>

    ${
      state.layout === 'table'
        ? renderStudentsTable(students)
        : renderStudentsCards(students)
    }
  `;
}

function bindContentEvents() {
  document.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const action = btn.dataset.action;
      const id = Number(btn.dataset.id);
      if (action === 'add-scoped') {
        openStudentModal(null, state.category !== 'All' ? [state.category] : []);
      } else if (action === 'add-category') {
        openStudentModal(null, [btn.dataset.category]);
      } else if (action === 'edit') {
        const student = state.students.find((s) => s.id === id);
        if (student) openStudentModal(student);
      } else if (action === 'delete') {
        await handleDeleteStudent(id);
      } else if (action === 'quick-pay') {
        await handleQuickPay(id);
      } else if (action === 'fees') {
        await openFeeModal(id);
      } else if (action === 'receipt') {
        const student = state.students.find((s) => s.id === id);
        if (student) openReceiptModal(student, state.month);
      } else if (action === 'whatsapp') {
        const student = state.students.find((s) => s.id === id);
        if (student) sendStudentWhatsApp(student);
      }
    });
  });
}

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

function openStudentModal(student = null, presetCategories = []) {
  const errEl = document.getElementById('studentFormError');
  errEl.classList.add('hidden');
  errEl.textContent = '';

  const isEdit = Boolean(student);
  document.getElementById('studentModalTitle').textContent = isEdit
    ? `Edit Student — ${student.full_name}`
    : 'Add New Student';
  document.getElementById('btnSaveStudent').textContent = isEdit
    ? 'Update Student'
    : 'Save Student';

  document.getElementById('editStudentId').value = isEdit ? student.id : '';
  document.getElementById('fFullName').value = isEdit ? student.full_name : '';
  document.getElementById('fStudentCode').value = isEdit ? student.student_code : '';
  document.getElementById('fPhone').value = isEdit ? student.phone : '';
  document.getElementById('fGuardian').value = isEdit ? student.guardian_name : '';
  document.getElementById('fAge').value = isEdit && student.age != null ? student.age : '';
  document.getElementById('fAddress').value = isEdit ? student.address : '';
  document.getElementById('fBatch').value = isEdit ? student.batch_timing : '';
  document.getElementById('fJoiningDate').value = isEdit
    ? student.joining_date
    : getTodayDate();
  document.getElementById('fStatus').value = isEdit ? student.status : 'Active';

  document.getElementById('fAdmAmount').value = isEdit
    ? student.admission_fee_amount
    : 500;
  document.getElementById('fAdmPaid').value = isEdit ? student.admission_fee_paid : 500;
  document.getElementById('fAdmMode').value = isEdit
    ? student.admission_payment_mode || 'Cash'
    : 'Cash';
  document.getElementById('fAdmDate').value = isEdit
    ? student.admission_paid_date || ''
    : getTodayDate();
  document.getElementById('fMonthlyRate').value = isEdit ? student.monthly_fee_rate : 600;
  document.getElementById('fNotes').value = isEdit ? student.notes : '';

  const cats = isEdit
    ? student.categories
    : presetCategories.length > 0
      ? presetCategories
      : state.category !== 'All'
        ? [state.category]
        : ['Music'];
  renderCategoryPicker(cats);

  const initWrap = document.getElementById('initialMonthlyWrap');
  initWrap.classList.toggle('hidden', isEdit);
  if (!isEdit) {
    document.getElementById('fRecordInitialMonth').checked = true;
    document.getElementById('initialMonthlyFields').classList.remove('hidden');
    document.getElementById('fInitMonth').value = state.month;
    document.getElementById('initialMonthText').textContent = formatMonthLabel(state.month);
    document.getElementById('fInitAmount').value = 600;
    document.getElementById('fInitStatus').value = 'Paid';
    document.getElementById('fInitMode').value = 'Cash';
  }

  openModal('studentModal');
}

async function handleStudentFormSubmit(e) {
  e.preventDefault();
  const errEl = document.getElementById('studentFormError');
  errEl.classList.add('hidden');

  const editId = document.getElementById('editStudentId').value;
  const selectedCats = Array.from(
    document.querySelectorAll('#fCategoryPicker input[name="categories"]:checked')
  ).map((el) => el.value);

  if (selectedCats.length === 0) {
    errEl.textContent = 'Please select at least one art category.';
    errEl.classList.remove('hidden');
    return;
  }

  const payload = {
    full_name: document.getElementById('fFullName').value.trim(),
    student_code: document.getElementById('fStudentCode').value.trim(),
    phone: document.getElementById('fPhone').value.trim(),
    guardian_name: document.getElementById('fGuardian').value.trim(),
    age: document.getElementById('fAge').value,
    address: document.getElementById('fAddress').value.trim(),
    batch_timing: document.getElementById('fBatch').value.trim(),
    joining_date: document.getElementById('fJoiningDate').value || getTodayDate(),
    status: document.getElementById('fStatus').value,
    categories: selectedCats,
    admission_fee_amount: Number(document.getElementById('fAdmAmount').value || 0),
    admission_fee_paid: Number(document.getElementById('fAdmPaid').value || 0),
    admission_payment_mode: document.getElementById('fAdmMode').value,
    admission_paid_date: document.getElementById('fAdmDate').value,
    monthly_fee_rate: Number(document.getElementById('fMonthlyRate').value || 0),
    notes: document.getElementById('fNotes').value.trim(),
  };

  if (!editId && document.getElementById('fRecordInitialMonth').checked) {
    payload.initial_monthly_fee = {
      fee_month: document.getElementById('fInitMonth').value || state.month,
      amount: Number(document.getElementById('fInitAmount').value || 0),
      status: document.getElementById('fInitStatus').value,
      payment_mode: document.getElementById('fInitMode').value,
      paid_date: getTodayDate(),
    };
  }

  try {
    if (editId) {
      await api(`/api/students/${editId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      showToast('Student details updated.');
    } else {
      await api('/api/students', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showToast('New student added to Kala Art Space Kakkur.');
    }
    closeModal('studentModal');
    await loadData();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
}

async function handleDeleteStudent(id) {
  const student = state.students.find((s) => s.id === id);
  if (!student) return;
  const ok = window.confirm(
    `Remove ${student.full_name} (${student.student_code}) and all their fee records?`
  );
  if (!ok) return;

  try {
    await api(`/api/students/${id}`, { method: 'DELETE' });
    showToast('Student removed.');
    await loadData();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleQuickPay(id) {
  const student = state.students.find((s) => s.id === id);
  if (!student) return;
  const amount = student.selected_month_fee
    ? student.selected_month_fee.amount
    : student.monthly_fee_rate;

  try {
    await api(`/api/students/${id}/monthly-fees`, {
      method: 'POST',
      body: JSON.stringify({
        fee_month: state.month,
        amount,
        status: 'Paid',
        paid_date: getTodayDate(),
        payment_mode: 'Cash',
      }),
    });
    showToast(`Marked ${formatMonthLabel(state.month)} fee paid for ${student.full_name}.`);
    await loadData();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function openFeeModal(studentId) {
  state.activeFeeStudentId = studentId;
  const { student } = await api(
    `/api/students/${studentId}?month=${encodeURIComponent(state.month)}`
  );

  document.getElementById('feeModalTitle').textContent = `Fees — ${student.full_name}`;
  document.getElementById('feeModalSub').textContent = `${
    student.student_code
  } • Categories: ${student.categories.join(', ')}`;

  const existingSelected = student.monthly_fees.find((f) => f.fee_month === state.month);

  document.getElementById('feeModalBody').innerHTML = `
    <div class="fee-panel">
      <h4>Admission Fee Details</h4>
      <form id="admFeeForm" class="form-grid">
        <label class="field">
          <span>Total Admission Fee (₹)</span>
          <input type="number" id="fmAdmAmount" min="0" value="${student.admission_fee_amount}" />
        </label>
        <label class="field">
          <span>Paid Amount (₹)</span>
          <input type="number" id="fmAdmPaid" min="0" value="${student.admission_fee_paid}" />
        </label>
        <label class="field">
          <span>Mode</span>
          <select id="fmAdmMode">
            ${PAYMENT_MODES.map(
              (m) =>
                `<option value="${m}" ${
                  student.admission_payment_mode === m ? 'selected' : ''
                }>${m}</option>`
            ).join('')}
          </select>
        </label>
        <label class="field">
          <span>Paid Date</span>
          <input type="date" id="fmAdmDate" value="${escapeHtml(
            student.admission_paid_date || getTodayDate()
          )}" />
        </label>
        <div class="span-4" style="grid-column: 1 / -1; display:flex; justify-content:space-between; align-items:center; margin-top:4px">
          <span>Current Status: <strong class="status-badge status-${escapeHtml(
            student.admission_fee_status
          )}">${escapeHtml(student.admission_fee_status)}</strong></span>
          <button type="submit" class="btn btn-sm btn-brand">Save Admission Fee</button>
        </div>
      </form>
    </div>

    <div class="fee-panel">
      <h4>Record / Update Monthly Fee</h4>
      <form id="monthlyFeeForm" class="form-grid">
        <label class="field">
          <span>Month *</span>
          <input type="month" id="fmMonth" value="${escapeHtml(state.month)}" required />
        </label>
        <label class="field">
          <span>Amount (₹) *</span>
          <input type="number" id="fmAmount" min="0" value="${
            existingSelected ? existingSelected.amount : student.monthly_fee_rate
          }" required />
        </label>
        <label class="field">
          <span>Status</span>
          <select id="fmStatus">
            <option value="Paid" ${
              !existingSelected || existingSelected.status === 'Paid' ? 'selected' : ''
            }>Paid</option>
            <option value="Pending" ${
              existingSelected && existingSelected.status === 'Pending' ? 'selected' : ''
            }>Pending</option>
          </select>
        </label>
        <label class="field">
          <span>Mode</span>
          <select id="fmMode">
            ${PAYMENT_MODES.map(
              (m) =>
                `<option value="${m}" ${
                  existingSelected?.payment_mode === m ? 'selected' : ''
                }>${m}</option>`
            ).join('')}
          </select>
        </label>
        <label class="field">
          <span>Paid Date</span>
          <input type="date" id="fmPaidDate" value="${escapeHtml(
            existingSelected?.paid_date || getTodayDate()
          )}" />
        </label>
        <label class="field span-2">
          <span>Notes</span>
          <input type="text" id="fmNotes" value="${escapeHtml(
            existingSelected?.notes || ''
          )}" placeholder="Optional note" />
        </label>
        <div class="field" style="justify-content:flex-end">
          <button type="submit" class="btn btn-brand" style="margin-top:auto">Save Monthly Fee</button>
        </div>
      </form>
    </div>

    <div class="fee-panel" style="margin-bottom:0">
      <h4>Monthly Payment History (${student.monthly_fees.length} records • Total Paid: ${formatMoney(
        student.total_monthly_paid
      )})</h4>
      ${
        student.monthly_fees.length === 0
          ? '<p style="color:var(--ink-muted);margin:6px 0 0;font-size:13px">No monthly fees recorded yet.</p>'
          : `
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Month</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Paid Date / Mode</th>
                <th>Receipt #</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${student.monthly_fees
                .map(
                  (f) => `
                <tr>
                  <td><strong>${escapeHtml(formatMonthLabel(f.fee_month))}</strong></td>
                  <td>${formatMoney(f.amount)}</td>
                  <td><span class="status-badge status-${escapeHtml(f.status)}">${escapeHtml(
                    f.status
                  )}</span></td>
                  <td>${escapeHtml(f.paid_date || '—')} • ${escapeHtml(f.payment_mode)}</td>
                  <td>${escapeHtml(f.receipt_no || '—')}</td>
                  <td>
                    <div class="row-actions">
                      <button type="button" class="btn btn-sm btn-secondary" data-fee-receipt="${escapeHtml(
                        f.fee_month
                      )}">Receipt</button>
                      <button type="button" class="btn btn-sm btn-danger-ghost" data-fee-delete="${escapeHtml(
                        f.fee_month
                      )}">Delete</button>
                    </div>
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
      }
    </div>
  `;

  document.getElementById('admFeeForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      await api(`/api/students/${studentId}`, {
        method: 'PUT',
        body: JSON.stringify({
          admission_fee_amount: Number(document.getElementById('fmAdmAmount').value || 0),
          admission_fee_paid: Number(document.getElementById('fmAdmPaid').value || 0),
          admission_payment_mode: document.getElementById('fmAdmMode').value,
          admission_paid_date: document.getElementById('fmAdmDate').value,
        }),
      });
      showToast('Admission fee updated.');
      await loadData();
      await openFeeModal(studentId);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('monthlyFeeForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      await api(`/api/students/${studentId}/monthly-fees`, {
        method: 'POST',
        body: JSON.stringify({
          fee_month: document.getElementById('fmMonth').value,
          amount: Number(document.getElementById('fmAmount').value || 0),
          status: document.getElementById('fmStatus').value,
          payment_mode: document.getElementById('fmMode').value,
          paid_date: document.getElementById('fmPaidDate').value,
          notes: document.getElementById('fmNotes').value.trim(),
        }),
      });
      showToast('Monthly fee saved.');
      await loadData();
      await openFeeModal(studentId);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.querySelectorAll('[data-fee-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const m = btn.dataset.feeDelete;
      try {
        await api(`/api/students/${studentId}/monthly-fees/${m}`, { method: 'DELETE' });
        showToast(`Deleted ${formatMonthLabel(m)} record.`);
        await loadData();
        await openFeeModal(studentId);
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  document.querySelectorAll('[data-fee-receipt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.feeReceipt;
      openReceiptModal(student, m);
    });
  });

  openModal('feeModal');
}

function openReceiptModal(student, monthKey) {
  const mFee =
    student.monthly_fees?.find((f) => f.fee_month === monthKey) ||
    student.selected_month_fee;

  const receiptNo = mFee?.receipt_no || `KAK-${student.student_code}`;
  const admRow = `
    <tr>
      <td>Admission Fee (${escapeHtml(student.admission_fee_status)})</td>
      <td>${escapeHtml(student.admission_payment_mode || 'Cash')}</td>
      <td>${escapeHtml(student.admission_paid_date || student.joining_date)}</td>
      <td style="text-align:right">${formatMoney(student.admission_fee_paid)}</td>
    </tr>
  `;
  const monthRow = mFee
    ? `
    <tr>
      <td>Monthly Tuition Fee — ${escapeHtml(formatMonthLabel(mFee.fee_month))} (${escapeHtml(
        mFee.status
      )})</td>
      <td>${escapeHtml(mFee.payment_mode)}</td>
      <td>${escapeHtml(mFee.paid_date || '—')}</td>
      <td style="text-align:right">${formatMoney(mFee.amount)}</td>
    </tr>
  `
    : '';

  document.getElementById('receiptBody').innerHTML = `
    <div class="receipt-box">
      <div class="receipt-banner"></div>
      <div class="receipt-inner">
        <div class="receipt-head">
          <img src="./logo.jpg" alt="Kala Art Space Kakkur Logo" class="receipt-logo" />
          <h2>Kala Art Space Kakkur</h2>
          <p>An Art Space For you! • Music • Drawing • Flute • Tabla • Mridangam • Harmonium</p>
        </div>
        <div class="receipt-meta">
          <div><strong>Student:</strong> ${escapeHtml(student.full_name)}</div>
          <div><strong>Student ID:</strong> ${escapeHtml(student.student_code)}</div>
          <div><strong>Category:</strong> ${escapeHtml(student.categories.join(', '))}</div>
          <div><strong>Receipt #:</strong> ${escapeHtml(receiptNo)}</div>
          <div><strong>Phone:</strong> ${escapeHtml(student.phone || '—')}</div>
          <div><strong>Generated:</strong> ${escapeHtml(getTodayDate())}</div>
        </div>
        <table class="receipt-table">
          <thead>
            <tr>
              <th>Fee Description</th>
              <th>Mode</th>
              <th>Date</th>
              <th style="text-align:right">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${admRow}
            ${monthRow}
          </tbody>
        </table>
        <div class="receipt-footer">
          <span>Thank you for being part of Kala Art Space Kakkur.</span>
          <span>Authorized Signature</span>
        </div>
      </div>
    </div>
  `;

  openModal('receiptModal');
}

function getWhatsappCountryCode() {
  const raw = document.getElementById('waCountryCode')?.value || '91';
  return raw.replace(/\D/g, '') || '91';
}

function sendStudentWhatsApp(student) {
  const template = state.waTemplate || window.KalaStore.DEFAULT_WHATSAPP_TEMPLATE;
  const text = window.KalaStore.buildWhatsAppReminderText(
    student,
    state.month,
    template,
    'all'
  );
  const url = window.KalaStore.buildWhatsAppUrl(
    student.phone,
    text,
    getWhatsappCountryCode()
  );
  if (!url) {
    showToast(`No valid phone number for ${student.full_name}. Please add a phone number first.`, true);
    openStudentModal(student);
    return;
  }
  state.sentWhatsappIds.add(student.id);
  window.open(url, '_blank', 'noopener,noreferrer');
}

function renderWhatsappQueue() {
  const scope = document.getElementById('waScopeFilter').value;
  const category = document.getElementById('waCategoryFilter').value;
  const countryCode = getWhatsappCountryCode();
  const template =
    document.getElementById('waTemplateInput').value ||
    window.KalaStore.DEFAULT_WHATSAPP_TEMPLATE;
  state.waTemplate = template;

  const students = window.KalaStore.listStudents({
    category: category === 'All' ? '' : category,
    month: state.month,
  });

  const pendingList = students
    .map((s) => ({
      student: s,
      pending: window.KalaStore.getStudentPendingInfo(s, state.month, scope),
    }))
    .filter((item) => item.pending.hasPending);

  const listEl = document.getElementById('waQueueList');
  const noteEl = document.getElementById('waFooterNote');

  if (pendingList.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state" style="padding:32px 16px">
        <div style="font-size:32px">🎉</div>
        <h3>No pending fees!</h3>
        <p style="margin-bottom:0">All students in this selection have cleared their fees for ${escapeHtml(
          formatMonthLabel(state.month)
        )}.</p>
      </div>
    `;
    noteEl.textContent = '0 pending students in selection';
    return;
  }

  const withPhone = pendingList.filter((item) =>
    Boolean(window.KalaStore.normalizeWhatsAppPhone(item.student.phone, countryCode))
  ).length;
  noteEl.textContent = `${pendingList.length} pending student(s) • ${withPhone} ready with phone number`;

  listEl.innerHTML = pendingList
    .map(({ student: s, pending }) => {
      const msg = window.KalaStore.buildWhatsAppReminderText(s, state.month, template, scope);
      const waUrl = window.KalaStore.buildWhatsAppUrl(s.phone, msg, countryCode);
      const isSent = state.sentWhatsappIds.has(s.id);
      const parts = [];
      if (pending.admissionPending > 0) {
        parts.push(`Admission Balance: ${formatMoney(pending.admissionPending)}`);
      }
      if (pending.monthlyPending > 0) {
        parts.push(`${formatMonthLabel(state.month)}: ${formatMoney(pending.monthlyPending)}`);
      }

      return `
        <div class="wa-item ${isSent ? 'wa-sent' : ''}">
          <div class="wa-item-info">
            <div class="wa-item-title">
              <span class="code-pill">${escapeHtml(s.student_code)}</span>
              <span>${escapeHtml(s.full_name)}</span>
              ${isSent ? '<span class="wa-sent-badge">✓ Opened in WhatsApp</span>' : ''}
            </div>
            <div class="wa-item-sub">
              ${escapeHtml(s.categories.join(', '))} • Phone: <strong>${escapeHtml(
        s.phone || 'Missing'
      )}</strong> • ${escapeHtml(parts.join(' | '))} • Total: <strong>${formatMoney(
        pending.totalPending
      )}</strong>
            </div>
            <div class="wa-item-preview">${escapeHtml(msg)}</div>
          </div>
          <div class="wa-item-actions">
            ${
              waUrl
                ? `<a href="${escapeHtml(
                    waUrl
                  )}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-whatsapp" data-wa-send="${
                    s.id
                  }">Send on WhatsApp →</a>`
                : `<button type="button" class="btn btn-sm btn-secondary" data-wa-edit="${s.id}">Add Phone</button>`
            }
            <button type="button" class="btn btn-sm btn-secondary" data-wa-copy="${
              s.id
            }">Copy Msg</button>
          </div>
        </div>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-wa-send]').forEach((link) => {
    link.addEventListener('click', () => {
      const id = Number(link.dataset.waSend);
      state.sentWhatsappIds.add(id);
      setTimeout(() => renderWhatsappQueue(), 120);
    });
  });

  listEl.querySelectorAll('[data-wa-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.waEdit);
      const st = window.KalaStore.getStudentById(id, state.month);
      if (st) {
        closeModal('whatsappModal');
        openStudentModal(st);
      }
    });
  });

  listEl.querySelectorAll('[data-wa-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.waCopy);
      const st = window.KalaStore.getStudentById(id, state.month);
      if (!st) return;
      const msg = window.KalaStore.buildWhatsAppReminderText(st, state.month, template, scope);
      try {
        await navigator.clipboard.writeText(msg);
        showToast(`Copied message for ${st.full_name}.`);
      } catch {
        showToast('Unable to copy automatically — please copy from preview.', true);
      }
    });
  });
}

function populateWhatsappCategoryOptions() {
  const select = document.getElementById('waCategoryFilter');
  const prev = select.value || 'All';
  const categories = getCategories();
  select.innerHTML = [
    '<option value="All">All Categories</option>',
    ...categories.map(
      (c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`
    ),
  ].join('');
  select.value = categories.includes(prev) ? prev : 'All';
}

function openWhatsappModal() {
  populateWhatsappCategoryOptions();
  document.getElementById('waModalSub').textContent = `Pending fees for ${formatMonthLabel(
    state.month
  )} and admission fee balances — Kala Art Space Kakkur`;
  const templateEl = document.getElementById('waTemplateInput');
  if (!templateEl.value.trim()) {
    templateEl.value = state.waTemplate || window.KalaStore.DEFAULT_WHATSAPP_TEMPLATE;
  }
  if (state.category !== 'All') {
    document.getElementById('waCategoryFilter').value = state.category;
  }
  renderWhatsappQueue();
  openModal('whatsappModal');
}

function renderCategoryManageList() {
  const listEl = document.getElementById('categoryManageList');
  const categories = getCategories();
  const icons = getCategoryIcons();
  const allStudents = window.KalaStore.listStudents({ month: state.month });

  listEl.innerHTML = categories
    .map((cat) => {
      const count = allStudents.filter((s) => s.categories.includes(cat)).length;
      const styleKey = getCategoryStyleKey(cat);
      return `
        <div class="cat-manage-item">
          <div style="display:flex;align-items:center;gap:10px">
            <span class="cat-badge cat-${escapeHtml(styleKey)}">${
        icons[cat] || '🎭'
      } ${escapeHtml(cat)}</span>
            <span class="student-sub" style="margin-top:0">${count} student(s)</span>
          </div>
          ${
            categories.length > 1
              ? `<button type="button" class="btn btn-sm btn-danger-ghost" data-cat-delete="${escapeHtml(
                  cat
                )}" ${count > 0 ? 'disabled title="Move or remove students first"' : ''}>Remove</button>`
              : ''
          }
        </div>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-cat-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const name = btn.dataset.catDelete;
      const errEl = document.getElementById('categoryFormError');
      errEl.classList.add('hidden');
      try {
        window.KalaStore.deleteCategory(name);
        renderCategoryManageList();
        await loadData();
        showToast(`Removed category "${name}".`);
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }
    });
  });
}

function openCategoryModal() {
  document.getElementById('categoryFormError').classList.add('hidden');
  document.getElementById('categoryForm').reset();
  renderCategoryManageList();
  openModal('categoryModal');
  setTimeout(() => document.getElementById('newCatName')?.focus(), 50);
}

const IMPORT_FIELDS = [
  { key: 'full_name', label: 'Full Name *' },
  { key: 'categories', label: 'Art Category' },
  { key: 'phone', label: 'Phone / WhatsApp' },
  { key: 'student_code', label: 'Student ID' },
  { key: 'guardian_name', label: 'Parent / Guardian' },
  { key: 'age', label: 'Age' },
  { key: 'address', label: 'Place / Address' },
  { key: 'batch_timing', label: 'Batch / Timing' },
  { key: 'joining_date', label: 'Joining Date' },
  { key: 'admission_fee_amount', label: 'Admission Fee (₹)' },
  { key: 'admission_fee_paid', label: 'Admission Paid (₹)' },
  { key: 'admission_fee_status', label: 'Admission Status' },
  { key: 'monthly_fee_rate', label: 'Monthly Fee (₹)' },
  { key: 'monthly_status', label: 'Monthly Status (Current)' },
  { key: 'notes', label: 'Notes' },
];

const importState = {
  sheets: [],
  activeSheetIndex: 0,
  headers: [],
  dataRows: [],
  mapping: {},
};

function openImportModal() {
  document.getElementById('importError').classList.add('hidden');
  document.getElementById('importConfigArea').classList.add('hidden');
  document.getElementById('btnRunImport').classList.add('hidden');
  document.getElementById('importFileName').textContent =
    'Drop your Excel (.xlsx / .xls) or CSV file here';
  document.getElementById('importFooterNote').textContent = 'Supports .xlsx, .xls, and .csv';
  document.getElementById('importFileInput').value = '';

  const defCatSelect = document.getElementById('importDefaultCat');
  const categories = getCategories();
  defCatSelect.innerHTML = categories
    .map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
    .join('');
  if (state.category !== 'All' && categories.includes(state.category)) {
    defCatSelect.value = state.category;
  }

  openModal('importModal');
}

function selectImportSheet(index) {
  importState.activeSheetIndex = index;
  const sheet = importState.sheets[index];
  const rows = sheet?.rows || [];
  if (rows.length < 2) {
    throw new Error('Selected worksheet needs a header row and at least 1 student row.');
  }

  // Pick first row with >= 2 non-empty cells as header row (handles optional title banner row)
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(5, rows.length - 1); i += 1) {
    const filledCount = rows[i].filter((c) => String(c || '').trim() !== '').length;
    if (filledCount >= 2) {
      headerRowIdx = i;
      break;
    }
  }

  const headers = rows[headerRowIdx].map((h, idx) => String(h || '').trim() || `Column ${idx + 1}`);
  importState.headers = headers;
  importState.dataRows = rows.slice(headerRowIdx + 1);
  importState.mapping = window.KalaImporter.guessColumnMapping(headers);

  renderImportMappingGrid();
  renderImportPreview();
}

function renderImportMappingGrid() {
  const grid = document.getElementById('importMappingGrid');
  const headerOpts = importState.headers
    .map((h, idx) => `<option value="${idx}">${escapeHtml(h)}</option>`)
    .join('');

  grid.innerHTML = IMPORT_FIELDS.map(
    (f) => `
      <label class="field">
        <span>${escapeHtml(f.label)}</span>
        <select data-import-field="${escapeHtml(f.key)}">
          <option value="-1">— Skip / Not in sheet —</option>
          ${headerOpts}
        </select>
      </label>
    `
  ).join('');

  grid.querySelectorAll('[data-import-field]').forEach((sel) => {
    const key = sel.dataset.importField;
    sel.value = String(importState.mapping[key] ?? -1);
    sel.addEventListener('change', () => {
      importState.mapping[key] = Number(sel.value);
      renderImportPreview();
    });
  });
}

function buildImportPreviewRows() {
  const m = importState.mapping;
  const defCat = document.getElementById('importDefaultCat').value || getCategories()[0];
  const defAdm = Math.max(0, Number(document.getElementById('importDefaultAdm').value || 0));
  const defMon = Math.max(0, Number(document.getElementById('importDefaultMonthly').value || 0));
  const autoCats = document.getElementById('importAutoCategories').checked;
  const skipDupes = document.getElementById('importSkipDuplicates').checked;

  const existing = window.KalaStore.listStudents({ month: state.month });
  const existingCodes = new Set(existing.map((s) => s.student_code.toLowerCase()));
  const existingNamePhone = new Set(
    existing.map(
      (s) => `${s.full_name.trim().toLowerCase()}|${String(s.phone || '').replace(/\D/g, '')}`
    )
  );
  const currentCats = getCategories();
  const newCats = new Set();
  const ready = [];
  let skippedEmpty = 0;
  let skippedDupes = 0;

  const cell = (row, fieldKey) => {
    const idx = m[fieldKey];
    if (idx === undefined || idx < 0) return '';
    return String(row[idx] ?? '').trim();
  };

  for (const row of importState.dataRows) {
    const fullName = cell(row, 'full_name');
    if (!fullName) {
      skippedEmpty += 1;
      continue;
    }

    const phone = cell(row, 'phone');
    const code = cell(row, 'student_code');
    const namePhoneKey = `${fullName.toLowerCase()}|${phone.replace(/\D/g, '')}`;

    if (
      skipDupes &&
      ((code && existingCodes.has(code.toLowerCase())) ||
        (phone && existingNamePhone.has(namePhoneKey)))
    ) {
      skippedDupes += 1;
      continue;
    }

    let rawCats = window.KalaImporter.splitCategoriesCell(cell(row, 'categories'), defCat);
    const resolvedCats = [];
    for (const c of rawCats) {
      const existingMatch = currentCats.find((ec) => ec.toLowerCase() === c.toLowerCase());
      if (existingMatch) {
        resolvedCats.push(existingMatch);
      } else if (autoCats) {
        resolvedCats.push(c);
        newCats.add(c);
      }
    }
    if (resolvedCats.length === 0) {
      resolvedCats.push(defCat);
    }

    const admAmount = window.KalaImporter.parseNumberValue(
      cell(row, 'admission_fee_amount'),
      defAdm
    );
    const rawAdmPaid = cell(row, 'admission_fee_paid');
    const rawAdmStatus = cell(row, 'admission_fee_status').toLowerCase();
    let admPaid = defAdm;
    if (rawAdmPaid !== '') {
      admPaid = window.KalaImporter.parseNumberValue(rawAdmPaid, 0);
    } else if (rawAdmStatus.includes('pend') || rawAdmStatus === 'unpaid') {
      admPaid = 0;
    } else if (rawAdmStatus.includes('paid')) {
      admPaid = admAmount;
    }

    const monthlyRate = window.KalaImporter.parseNumberValue(
      cell(row, 'monthly_fee_rate'),
      defMon
    );
    const rawMonStatus = cell(row, 'monthly_status').toLowerCase();
    let initialMonthlyFee = null;
    if (rawMonStatus) {
      initialMonthlyFee = {
        fee_month: state.month,
        amount: monthlyRate,
        status: rawMonStatus.includes('paid') && !rawMonStatus.includes('unpaid') ? 'Paid' : 'Pending',
        payment_mode: 'Cash',
      };
    }

    const rawStatus = cell(row, 'status').toLowerCase();

    ready.push({
      student_code: code,
      full_name: fullName,
      categories: resolvedCats,
      phone,
      guardian_name: cell(row, 'guardian_name'),
      age: cell(row, 'age'),
      address: cell(row, 'address'),
      batch_timing: cell(row, 'batch_timing'),
      joining_date: window.KalaImporter.normalizeDateValue(
        cell(row, 'joining_date'),
        getTodayDate()
      ),
      admission_fee_amount: admAmount,
      admission_fee_paid: admPaid,
      monthly_fee_rate: monthlyRate,
      status: rawStatus === 'inactive' ? 'Inactive' : 'Active',
      notes: cell(row, 'notes'),
      initial_monthly_fee: initialMonthlyFee,
    });
  }

  return {
    ready,
    newCategories: [...newCats],
    skippedEmpty,
    skippedDupes,
  };
}

function renderImportPreview() {
  const errEl = document.getElementById('importError');
  errEl.classList.add('hidden');
  const btnImport = document.getElementById('btnRunImport');
  const tableEl = document.getElementById('importPreviewTable');
  const summaryEl = document.getElementById('importPreviewSummary');
  const noteEl = document.getElementById('importFooterNote');

  if ((importState.mapping.full_name ?? -1) < 0) {
    summaryEl.textContent = '(Select the Full Name column above)';
    tableEl.innerHTML = '';
    btnImport.classList.add('hidden');
    return;
  }

  const { ready, newCategories, skippedEmpty, skippedDupes } = buildImportPreviewRows();

  const notes = [`${ready.length} ready`];
  if (newCategories.length > 0) notes.push(`${newCategories.length} new categories (${newCategories.join(', ')})`);
  if (skippedDupes > 0) notes.push(`${skippedDupes} duplicate(s) skipped`);
  if (skippedEmpty > 0) notes.push(`${skippedEmpty} blank row(s)`);
  summaryEl.textContent = `(${notes.join(' • ')})`;
  noteEl.textContent = `${ready.length} student(s) will be imported`;

  const previewSlice = ready.slice(0, 8);
  tableEl.innerHTML = `
    <thead>
      <tr>
        <th>Name</th>
        <th>Category</th>
        <th>Phone</th>
        <th>Admission Fee</th>
        <th>Monthly Fee</th>
        <th>Joined</th>
      </tr>
    </thead>
    <tbody>
      ${
        previewSlice.length === 0
          ? '<tr><td colspan="6" style="text-align:center;color:var(--ink-muted)">No valid rows to import with current settings.</td></tr>'
          : previewSlice
              .map(
                (r) => `
          <tr>
            <td><strong>${escapeHtml(r.full_name)}</strong> ${
                  r.student_code ? `<span class="code-pill">${escapeHtml(r.student_code)}</span>` : ''
                }</td>
            <td>${escapeHtml(r.categories.join(', '))}</td>
            <td>${escapeHtml(r.phone || '—')}</td>
            <td>${formatMoney(r.admission_fee_paid)} / ${formatMoney(r.admission_fee_amount)}</td>
            <td>${formatMoney(r.monthly_fee_rate)}</td>
            <td>${escapeHtml(r.joining_date)}</td>
          </tr>
        `
              )
              .join('')
      }
    </tbody>
  `;

  btnImport.textContent = `Import ${ready.length} Student${ready.length === 1 ? '' : 's'}`;
  btnImport.classList.toggle('hidden', ready.length === 0);
}

async function handleImportFile(file) {
  const errEl = document.getElementById('importError');
  errEl.classList.add('hidden');
  try {
    const buffer = await file.arrayBuffer();
    const sheets = await window.KalaImporter.parseSpreadsheetFile(file.name, buffer);
    importState.sheets = sheets;

    document.getElementById('importFileName').textContent = `Loaded: ${file.name}`;
    const sheetSelect = document.getElementById('importSheetSelect');
    sheetSelect.innerHTML = sheets
      .map((s, i) => `<option value="${i}">${escapeHtml(s.name)} (${s.rows.length} rows)</option>`)
      .join('');
    document
      .getElementById('importSheetSelectWrap')
      .classList.toggle('hidden', sheets.length <= 1);

    document.getElementById('importConfigArea').classList.remove('hidden');
    selectImportSheet(0);
  } catch (err) {
    document.getElementById('importConfigArea').classList.add('hidden');
    document.getElementById('btnRunImport').classList.add('hidden');
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
}

async function runBulkImport() {
  const errEl = document.getElementById('importError');
  errEl.classList.add('hidden');
  try {
    const { ready, newCategories, skippedDupes } = buildImportPreviewRows();
    if (ready.length === 0) {
      throw new Error('No students available to import.');
    }

    for (const newCat of newCategories) {
      try {
        window.KalaStore.addCategory(newCat);
      } catch {
        // Already exists
      }
    }

    let importedCount = 0;
    for (const payload of ready) {
      window.KalaStore.createStudent(payload);
      importedCount += 1;
    }

    closeModal('importModal');
    await loadData();
    const extra = [];
    if (newCategories.length > 0) extra.push(`${newCategories.length} new categories added`);
    if (skippedDupes > 0) extra.push(`${skippedDupes} duplicate(s) skipped`);
    showToast(
      `Imported ${importedCount} student(s)${extra.length ? ` (${extra.join(', ')})` : ''}!`
    );
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
}

function setupGlobalEvents() {
  renderSidebarCategories();

  const monthInput = document.getElementById('monthInput');
  monthInput.value = state.month;
  monthInput.addEventListener('change', async () => {
    if (monthInput.value) {
      state.month = monthInput.value;
      await loadData();
    }
  });

  document.getElementById('btnPrevMonth').addEventListener('click', async () => {
    state.month = shiftMonth(state.month, -1);
    monthInput.value = state.month;
    await loadData();
  });

  document.getElementById('btnNextMonth').addEventListener('click', async () => {
    state.month = shiftMonth(state.month, 1);
    monthInput.value = state.month;
    await loadData();
  });

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.view = btn.dataset.view;
      state.category = btn.dataset.category || 'All';
      closeMobileSidebar();
      await loadData();
    });
  });

  document.querySelectorAll('.layout-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.layout = btn.dataset.layout;
      document
        .querySelectorAll('.layout-btn')
        .forEach((b) => b.classList.toggle('active', b === btn));
      renderMain();
    });
  });

  document.getElementById('searchInput').addEventListener('input', (e) => {
    state.search = e.target.value;
    renderMain();
  });

  document.getElementById('statusFilter').addEventListener('change', (e) => {
    state.statusFilter = e.target.value;
    renderMain();
  });

  document.getElementById('feeFilter').addEventListener('change', (e) => {
    state.feeFilter = e.target.value;
    renderMain();
  });

  document.getElementById('btnAddStudentTop').addEventListener('click', () => {
    openStudentModal();
  });
  document.getElementById('btnAddStudentSidebar').addEventListener('click', () => {
    closeMobileSidebar();
    openStudentModal();
  });

  document.getElementById('btnFillAdmPaid').addEventListener('click', () => {
    document.getElementById('fAdmPaid').value =
      document.getElementById('fAdmAmount').value || 0;
  });

  document.getElementById('fMonthlyRate').addEventListener('input', (e) => {
    const editId = document.getElementById('editStudentId').value;
    if (!editId) {
      document.getElementById('fInitAmount').value = e.target.value;
    }
  });

  document.getElementById('fRecordInitialMonth').addEventListener('change', (e) => {
    document
      .getElementById('initialMonthlyFields')
      .classList.toggle('hidden', !e.target.checked);
  });

  document.getElementById('studentForm').addEventListener('submit', handleStudentFormSubmit);

  document.getElementById('btnOpenCategoryModal').addEventListener('click', () => {
    closeMobileSidebar();
    openCategoryModal();
  });

  document.getElementById('categoryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('categoryFormError');
    errEl.classList.add('hidden');
    const name = document.getElementById('newCatName').value.trim();
    const icon = document.getElementById('newCatIcon').value;

    try {
      const added = window.KalaStore.addCategory(name, icon);
      document.getElementById('categoryForm').reset();
      renderCategoryManageList();
      await loadData();
      showToast(`Added "${added.name}" art category!`);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  document.getElementById('btnInlineAddCat').addEventListener('click', async () => {
    const input = document.getElementById('inlineNewCatName');
    const errEl = document.getElementById('studentFormError');
    errEl.classList.add('hidden');
    const name = input.value.trim();
    if (!name) return;

    const currentlyChecked = Array.from(
      document.querySelectorAll('#fCategoryPicker input[name="categories"]:checked')
    ).map((el) => el.value);

    try {
      const added = window.KalaStore.addCategory(name);
      input.value = '';
      renderCategoryPicker([...currentlyChecked, added.name]);
      await loadData();
      showToast(`Added "${added.name}" and selected it.`);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  document.getElementById('btnOpenWhatsappModal').addEventListener('click', openWhatsappModal);

  // Excel / CSV Import Events
  document.getElementById('btnOpenImportModal').addEventListener('click', openImportModal);
  const importFileInput = document.getElementById('importFileInput');
  document.getElementById('btnChooseImportFile').addEventListener('click', () => {
    importFileInput.value = '';
    importFileInput.click();
  });
  importFileInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) handleImportFile(file);
  });

  const dropzone = document.getElementById('importDropzone');
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('dragover');
  });
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) handleImportFile(file);
  });

  document.getElementById('btnDownloadSampleCsv').addEventListener('click', () => {
    downloadTextFile(
      'kala-art-space-sample-template.csv',
      window.KalaImporter.buildSampleCsv(),
      'text/csv;charset=utf-8'
    );
    showToast('Sample template downloaded.');
  });

  document.getElementById('importSheetSelect').addEventListener('change', (e) => {
    try {
      selectImportSheet(Number(e.target.value));
    } catch (err) {
      const errEl = document.getElementById('importError');
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  [
    'importDefaultCat',
    'importDefaultAdm',
    'importDefaultMonthly',
    'importAutoCategories',
    'importSkipDuplicates',
  ].forEach((id) => {
    document.getElementById(id).addEventListener('change', renderImportPreview);
  });

  document.getElementById('btnRunImport').addEventListener('click', runBulkImport);
  document.getElementById('waScopeFilter').addEventListener('change', renderWhatsappQueue);
  document.getElementById('waCategoryFilter').addEventListener('change', renderWhatsappQueue);
  document.getElementById('waCountryCode').addEventListener('input', renderWhatsappQueue);
  document.getElementById('waTemplateInput').addEventListener('input', renderWhatsappQueue);
  document.getElementById('btnWaResetTemplate').addEventListener('click', () => {
    document.getElementById('waTemplateInput').value = window.KalaStore.DEFAULT_WHATSAPP_TEMPLATE;
    state.waTemplate = window.KalaStore.DEFAULT_WHATSAPP_TEMPLATE;
    renderWhatsappQueue();
  });

  document.getElementById('btnExportCsv').addEventListener('click', () => {
    const category =
      state.view === 'students' && state.category !== 'All' ? state.category : '';
    const students = window.KalaStore.listStudents({
      category,
      status: state.statusFilter !== 'All' ? state.statusFilter : '',
      search: state.search.trim(),
      month: state.month,
    });
    const csv = window.KalaStore.buildStudentsCsv(students, state.month);
    const catSuffix = category ? `-${category.toLowerCase()}` : '';
    downloadTextFile(
      `kala-art-space-students${catSuffix}-${state.month}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
    showToast('CSV exported.');
  });

  document.getElementById('btnBackupJson').addEventListener('click', () => {
    const json = window.KalaStore.exportBackupJson();
    downloadTextFile(
      `kala-art-space-backup-${getTodayDate()}.json`,
      json,
      'application/json;charset=utf-8'
    );
    showToast('Backup JSON downloaded.');
  });

  const restoreInput = document.getElementById('restoreFileInput');
  document.getElementById('btnRestoreJson').addEventListener('click', () => {
    restoreInput.value = '';
    restoreInput.click();
  });

  restoreInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = window.KalaStore.importBackupJson(text);
      await loadData();
      showToast(
        `Restored ${res.students_count} students and ${res.monthly_fees_count} fee records.`
      );
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('btnPrintReceipt').addEventListener('click', () => {
    window.print();
  });

  document.querySelectorAll('.close-modal').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });

  document.querySelectorAll('.modal-overlay').forEach((overlay) => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        overlay.classList.add('hidden');
      }
    });
  });

  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebarBackdrop');
  function closeMobileSidebar() {
    sidebar.classList.remove('open');
    backdrop.classList.add('hidden');
  }
  document.getElementById('btnMenuToggle').addEventListener('click', () => {
    sidebar.classList.toggle('open');
    backdrop.classList.toggle('hidden');
  });
  backdrop.addEventListener('click', closeMobileSidebar);

  // Auth events
  document.getElementById('btnToggleLoginPass').addEventListener('click', () => {
    const passInput = document.getElementById('loginPassword');
    passInput.type = passInput.type === 'password' ? 'text' : 'password';
  });

  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('loginError');
    errEl.classList.add('hidden');
    const submitBtn = document.getElementById('btnLoginSubmit');
    submitBtn.disabled = true;

    try {
      const data = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          username: document.getElementById('loginUsername').value.trim(),
          password: document.getElementById('loginPassword').value,
        }),
      });
      showAppView(data.admin);
      await loadData();
      showToast(`Welcome back, ${data.admin.display_name}!`);
    } catch (err) {
      errEl.textContent = err.message.includes('API endpoint not found')
        ? 'An older server process is still running. Please close the previous server window and run start.bat again.'
        : err.message;
      errEl.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById('btnLogout').addEventListener('click', async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore logout network hiccups and return to login screen
    }
    state.students = [];
    state.summary = null;
    showLoginView();
    showToast('Signed out.');
  });

  document.getElementById('btnChangePassword').addEventListener('click', () => {
    document.getElementById('passwordError').classList.add('hidden');
    document.getElementById('passwordForm').reset();
    openModal('passwordModal');
  });

  document.getElementById('passwordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('passwordError');
    errEl.classList.add('hidden');

    const currentPassword = document.getElementById('pCurrent').value;
    const newPassword = document.getElementById('pNew').value;
    const confirmPassword = document.getElementById('pConfirm').value;

    if (newPassword !== confirmPassword) {
      errEl.textContent = 'New password and confirm password do not match.';
      errEl.classList.remove('hidden');
      return;
    }

    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      closeModal('passwordModal');
      showToast('Admin password updated.');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });
}

async function initApp() {
  setupGlobalEvents();
  try {
    const data = await api('/api/auth/me');
    if (data.authenticated) {
      showAppView(data.admin);
      await loadData();
      return;
    }
  } catch {
    // Unauthenticated: show login page
  }
  showLoginView();
}

initApp();
