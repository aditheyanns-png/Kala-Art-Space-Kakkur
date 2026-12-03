import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCurrentMonthKey } from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const SESSION_COOKIE = 'kala_session';

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function sendError(res, statusCode, message) {
  sendJson(res, statusCode, { error: message });
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 1024 * 1024) {
      throw new Error('Request payload too large.');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('Invalid JSON payload.');
  }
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

function serveStatic(reqPath, res) {
  const cleanPath = reqPath === '/' ? '/index.html' : reqPath;
  const resolved = path.resolve(PUBLIC_DIR, `.${cleanPath}`);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  let target = resolved;
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(PUBLIC_DIR, 'index.html');
  }

  if (!fs.existsSync(target)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const ext = path.extname(target).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const content = fs.readFileSync(target);
  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': content.length,
  });
  res.end(content);
}

/**
 * Create Node HTTP request handler backed by a store instance.
 */
export function createAppHandler(store) {
  return async function handleRequest(req, res) {
    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      const pathname = reqUrl.pathname;
      const method = req.method || 'GET';

      if (!pathname.startsWith('/api/')) {
        if (method !== 'GET' && method !== 'HEAD') {
          sendError(res, 405, 'Method not allowed');
          return;
        }
        serveStatic(pathname, res);
        return;
      }

      if (method === 'GET' && pathname === '/api/health') {
        sendJson(res, 200, { ok: true, institute: 'Kala Art Space Kakkur' });
        return;
      }

      const cookies = parseCookies(req.headers?.cookie);
      const sessionToken = cookies[SESSION_COOKIE] || '';
      const currentAdmin = sessionToken ? store.getSessionAdmin(sessionToken) : null;

      if (method === 'GET' && pathname === '/api/auth/me') {
        if (!currentAdmin) {
          sendJson(res, 401, { authenticated: false });
          return;
        }
        sendJson(res, 200, { authenticated: true, admin: currentAdmin });
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        try {
          const { token, admin } = store.loginAdmin(body.username, body.password);
          sendJson(
            res,
            200,
            { authenticated: true, admin },
            {
              'Set-Cookie': `${SESSION_COOKIE}=${encodeURIComponent(
                token
              )}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${7 * 24 * 60 * 60}`,
            }
          );
        } catch (authErr) {
          sendError(res, 401, authErr.message);
        }
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/logout') {
        if (sessionToken) {
          store.logoutAdmin(sessionToken);
        }
        sendJson(
          res,
          200,
          { ok: true },
          {
            'Set-Cookie': `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`,
          }
        );
        return;
      }

      if (!currentAdmin) {
        sendError(res, 401, 'Admin login required.');
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/change-password') {
        const body = await readJsonBody(req);
        const result = store.changeAdminPassword(
          currentAdmin.id,
          body.current_password,
          body.new_password
        );
        sendJson(res, 200, result);
        return;
      }

      if (method === 'GET' && pathname === '/api/meta') {
        sendJson(res, 200, {
          institute: 'Kala Art Space Kakkur',
          categories: store.CATEGORIES,
          payment_modes: store.PAYMENT_MODES,
          current_month: getCurrentMonthKey(),
        });
        return;
      }

      if (method === 'GET' && pathname === '/api/summary') {
        const month = reqUrl.searchParams.get('month') || '';
        const summary = store.getSummary(month);
        sendJson(res, 200, summary);
        return;
      }

      if (method === 'GET' && pathname === '/api/students/export.csv') {
        const category = reqUrl.searchParams.get('category') || '';
        const search = reqUrl.searchParams.get('search') || '';
        const status = reqUrl.searchParams.get('status') || '';
        const month = reqUrl.searchParams.get('month') || getCurrentMonthKey();
        const students = store.listStudents({ category, search, status, month });
        const csv = buildStudentsCsv(students, month);
        const catSuffix = category && category !== 'All' ? `-${category.toLowerCase()}` : '';
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="kala-art-space-students${catSuffix}-${month}.csv"`,
        });
        res.end(csv);
        return;
      }

      if (method === 'GET' && pathname === '/api/students') {
        const category = reqUrl.searchParams.get('category') || '';
        const search = reqUrl.searchParams.get('search') || '';
        const status = reqUrl.searchParams.get('status') || '';
        const month = reqUrl.searchParams.get('month') || '';
        const students = store.listStudents({ category, search, status, month });
        sendJson(res, 200, { students });
        return;
      }

      if (method === 'POST' && pathname === '/api/students') {
        const body = await readJsonBody(req);
        const student = store.createStudent(body);
        sendJson(res, 201, { student });
        return;
      }

      const studentMatch = /^\/api\/students\/(\d+)$/.exec(pathname);
      if (studentMatch) {
        const id = Number(studentMatch[1]);
        if (method === 'GET') {
          const month = reqUrl.searchParams.get('month') || '';
          const student = store.getStudentById(id, month);
          if (!student) {
            sendError(res, 404, 'Student not found.');
            return;
          }
          sendJson(res, 200, { student });
          return;
        }
        if (method === 'PUT') {
          const body = await readJsonBody(req);
          const student = store.updateStudent(id, body);
          sendJson(res, 200, { student });
          return;
        }
        if (method === 'DELETE') {
          const result = store.deleteStudent(id);
          sendJson(res, 200, result);
          return;
        }
      }

      const monthlyPostMatch = /^\/api\/students\/(\d+)\/monthly-fees$/.exec(pathname);
      if (monthlyPostMatch && method === 'POST') {
        const id = Number(monthlyPostMatch[1]);
        const body = await readJsonBody(req);
        const student = store.upsertMonthlyFee(id, body);
        sendJson(res, 200, { student });
        return;
      }

      const monthlyDeleteMatch =
        /^\/api\/students\/(\d+)\/monthly-fees\/(\d{4}-\d{2})$/.exec(pathname);
      if (monthlyDeleteMatch && method === 'DELETE') {
        const id = Number(monthlyDeleteMatch[1]);
        const month = monthlyDeleteMatch[2];
        const student = store.deleteMonthlyFee(id, month);
        sendJson(res, 200, { student });
        return;
      }

      sendError(res, 404, 'API endpoint not found.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected server error.';
      const status =
        msg.includes('not found')
          ? 404
          : msg.includes('UNIQUE constraint')
            ? 409
            : 400;
      sendError(res, status, msg);
    }
  };
}
