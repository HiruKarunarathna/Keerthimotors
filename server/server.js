import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import db from './db.js';
import {
  createSessionToken, hashPassword, hashSessionToken, normalizeEmail,
  passwordPolicyError, verifyPassword
} from './auth.js';

const app = express();
const portArgument = process.argv.find(argument => argument.startsWith('--port='));
const requestedPort = Number(portArgument?.split('=')[1] || process.env.PORT || 3001);
const PORT = Number.isInteger(requestedPort) && requestedPort > 0 ? requestedPort : 3001;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
app.use((req, _res, next) => { if (req.body == null) req.body = {}; next(); });
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  if (req.path.startsWith('/api/auth')) res.setHeader('Cache-Control', 'no-store');
  next();
});

const all = (sql, params = []) => db.prepare(sql).all(...params);
const one = (sql, params = []) => db.prepare(sql).get(...params);
const amount = value => Number(value || 0);
const parseJson = (value, fallback = {}) => {
  try { return value ? JSON.parse(value) : fallback; } catch { return fallback; }
};

const AUTH_COOKIE = 'km_session';
const ROLES = ['ADMINISTRATOR', 'SERVICE_ADVISOR', 'TECHNICIAN'];
const DUMMY_PASSWORD = hashPassword('TimingOnly@2026');
const loginAttempts = new Map();
const publicUser = user => ({
  id: Number(user.id), full_name: user.full_name, email: user.email, role: user.role,
  active: Boolean(user.active), must_change_password: Boolean(user.must_change_password),
  last_login_at: user.last_login_at || null, created_at: user.created_at
});
const clientIp = req => String(req.ip || req.socket?.remoteAddress || '').slice(0, 80);
const parseCookies = req => Object.fromEntries(String(req.headers.cookie || '').split(';').map(item => {
  const separator = item.indexOf('=');
  if (separator < 0) return ['', ''];
  const key = item.slice(0, separator).trim();
  try { return [key, decodeURIComponent(item.slice(separator + 1).trim())]; } catch { return [key, '']; }
}).filter(([key]) => key));
const audit = (req, action, user = null, details = '', email = '') => db.prepare(
  'INSERT INTO auth_audit (user_id, email, action, details, ip_address) VALUES (?, ?, ?, ?, ?)'
).run(user?.id || null, normalizeEmail(user?.email || email), action, String(details || '').slice(0, 500), clientIp(req));
const cookieOptions = (req, maxAge) => [
  `${AUTH_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`,
  (req.secure || req.get('x-forwarded-proto') === 'https') ? 'Secure' : ''
].filter(Boolean);
const setAuthCookie = (req, res, token, seconds) => {
  const parts = cookieOptions(req, seconds);
  parts[0] = `${AUTH_COOKIE}=${encodeURIComponent(token)}`;
  res.setHeader('Set-Cookie', parts.join('; '));
};
const clearAuthCookie = (req, res) => res.setHeader('Set-Cookie', cookieOptions(req, 0).join('; '));
const findSession = req => {
  const token = parseCookies(req)[AUTH_COOKIE];
  if (!token) return null;
  const tokenHash = hashSessionToken(token);
  const row = one(`SELECT s.token_hash, s.expires_at, u.* FROM auth_sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND u.active = 1 AND datetime(s.expires_at) > datetime('now')`, [tokenHash]);
  return row ? { tokenHash, user: publicUser(row) } : null;
};
const authenticate = (req, res, next) => {
  const session = findSession(req);
  if (!session) {
    clearAuthCookie(req, res);
    return res.status(401).json({ error: 'Please sign in to continue', code: 'AUTH_REQUIRED' });
  }
  req.user = session.user;
  req.authTokenHash = session.tokenHash;
  next();
};
const requirePasswordChanged = (req, res, next) => req.user?.must_change_password
  ? res.status(403).json({ error: 'Change your temporary password to continue', code: 'PASSWORD_CHANGE_REQUIRED' })
  : next();
const requireRoles = (...roles) => (req, res, next) => roles.includes(req.user?.role)
  ? next()
  : res.status(403).json({ error: 'You do not have permission for this action', code: 'ACCESS_DENIED' });
const validateAccountInput = body => {
  if (!String(body.full_name || '').trim()) return 'Full name is required';
  const email = normalizeEmail(body.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a valid email address';
  if (!ROLES.includes(body.role)) return 'Select a valid staff role';
  return '';
};

app.use('/api', (req, res, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('sec-fetch-site') === 'cross-site') {
    return res.status(403).json({ error: 'Cross-site request blocked', code: 'CSRF_BLOCKED' });
  }
  next();
});

const getInspection = id => {
  const inspection = one('SELECT * FROM vehicle_inspections WHERE id = ?', [id]);
  if (!inspection) return null;
  return {
    ...inspection,
    customer_approval: Boolean(inspection.customer_approval),
    accessories: parseJson(inspection.accessories_json),
    job_card: one(`SELECT id, job_no, date, status, progress, payment_status,
      customer, phone, address, vehicle_reg, vehicle, vehicle_make, vehicle_model,
      vehicle_year, vin, engine_no, mileage, fuel_level, service, main_complaint,
      additional_issues, technician, bay, customer_approval
      FROM job_cards WHERE id = ?`, [inspection.job_card_id]),
    checks: all('SELECT * FROM vehicle_inspection_checks WHERE inspection_id = ? ORDER BY category, sort_order, id', [id]),
    tyres: all('SELECT * FROM vehicle_inspection_tyres WHERE inspection_id = ? ORDER BY sort_order, id', [id])
  };
};
const inspectionIssueConditions = new Set(['NEEDS ATTENTION', 'DAMAGED', 'CRITICAL', 'WARNING', 'REPLACE', 'MINOR', 'MAJOR']);
const inspectionIssueCount = (checks = [], tyres = []) => [...checks, ...tyres].filter(item => inspectionIssueConditions.has(String(item.condition || '').toUpperCase())).length;
const addRecommendationsToJob = (jobCardId, recommendations) => {
  const addRepair = db.prepare('INSERT INTO job_card_repair_items (job_card_id, description, quantity, labour_cost, parts_cost, total) VALUES (?, ?, 1, 0, 0, 0)');
  String(recommendations || '').split(/\r?\n/).map(item => item.replace(/^[-•]\s*/, '').trim()).filter(Boolean).forEach(description => {
    if (!one('SELECT id FROM job_card_repair_items WHERE job_card_id = ? AND lower(description) = lower(?) LIMIT 1', [jobCardId, description])) addRepair.run(jobCardId, description);
  });
};
const applyInspectionWorkflow = inspection => {
  if (!inspection || inspection.status !== 'COMPLETED') return;
  if (inspection.inspection_type === 'FINAL') {
    db.prepare("UPDATE job_cards SET status=CASE WHEN status='DELIVERED' THEN status ELSE 'READY' END, progress=100, other_observations=?, updated_at=CURRENT_TIMESTAMP WHERE id=?")
      .run(inspection.additional_remarks || 'Final inspection completed.', inspection.job_card_id);
  } else if (inspection.customer_approval) {
    addRecommendationsToJob(inspection.job_card_id, inspection.recommended_repairs);
    db.prepare("UPDATE job_cards SET status=CASE WHEN status IN ('COMPLETED','READY','DELIVERED') THEN status ELSE 'IN PROGRESS' END, progress=CASE WHEN progress < 40 THEN 40 ELSE progress END, customer_approval=1, other_observations=?, updated_at=CURRENT_TIMESTAMP WHERE id=?")
      .run(inspection.additional_remarks || inspection.recommended_repairs || 'Initial inspection completed and approved.', inspection.job_card_id);
  } else {
    db.prepare("UPDATE job_cards SET status=CASE WHEN status='PENDING' THEN 'INSPECTION' ELSE status END, progress=CASE WHEN progress < 25 THEN 25 ELSE progress END, other_observations=?, updated_at=CURRENT_TIMESTAMP WHERE id=?")
      .run(inspection.additional_remarks || inspection.recommended_repairs || 'Initial inspection completed; customer approval pending.', inspection.job_card_id);
  }
};
const getJobCard = id => {
  const job = one('SELECT * FROM job_cards WHERE id = ?', [id]);
  if (!job) return null;
  return {
    ...job,
    inspection: parseJson(job.inspection_json),
    inspections: all('SELECT id, inspection_no, inspection_type, inspection_date, mechanic_name, status, overall_condition, issue_count, customer_approval FROM vehicle_inspections WHERE job_card_id = ? ORDER BY id DESC', [id]),
    repair_items: all('SELECT * FROM job_card_repair_items WHERE job_card_id = ? ORDER BY id', [id]),
    parts: all('SELECT * FROM job_card_parts WHERE job_card_id = ? ORDER BY id', [id]),
    labour: all('SELECT * FROM job_card_labour WHERE job_card_id = ? ORDER BY id', [id])
  };
};

// Authentication and account lifecycle
app.post('/api/auth/login', (req, res) => {
  const email = normalizeEmail(req.body.email);
  const now = Date.now();
  const attemptWindow = 15 * 60 * 1000;
  const ipKey = `ip:${clientIp(req)}`;
  const emailKey = `account:${email}`;
  const activeAttempt = key => {
    const value = loginAttempts.get(key);
    if (!value || now - value.windowStartedAt >= attemptWindow) return { failures: 0, blockedUntil: 0, windowStartedAt: now };
    return value;
  };
  const ipAttempt = activeAttempt(ipKey);
  const emailAttempt = activeAttempt(emailKey);
  const blockedUntil = Math.max(ipAttempt.blockedUntil, emailAttempt.blockedUntil);
  if (blockedUntil > now) {
    res.setHeader('Retry-After', String(Math.ceil((blockedUntil - now) / 1000)));
    return res.status(429).json({ error: 'Too many sign-in attempts. Try again in 15 minutes.', code: 'LOGIN_RATE_LIMIT' });
  }
  const user = one('SELECT * FROM users WHERE email = ? COLLATE NOCASE', [email]);
  const credentialsValid = verifyPassword(
    req.body.password,
    user?.password_salt || DUMMY_PASSWORD.salt,
    user?.password_hash || DUMMY_PASSWORD.hash
  );
  if (!credentialsValid || !user?.active) {
    [[ipKey, ipAttempt, 20], [emailKey, emailAttempt, 5]].forEach(([key, attempt, limit]) => {
      const failures = attempt.failures + 1;
      loginAttempts.set(key, { failures, windowStartedAt: attempt.windowStartedAt, blockedUntil: failures >= limit ? now + attemptWindow : 0 });
    });
    if (loginAttempts.size > 10000) {
      for (const [key, value] of loginAttempts) if (now - value.windowStartedAt >= attemptWindow) loginAttempts.delete(key);
    }
    audit(req, 'LOGIN_FAILED', user, user && !user.active ? 'Account inactive' : 'Invalid credentials', email);
    return res.status(401).json({ error: 'Email or password is incorrect', code: 'INVALID_CREDENTIALS' });
  }

  loginAttempts.delete(emailKey);
  db.prepare("DELETE FROM auth_sessions WHERE datetime(expires_at) <= datetime('now')").run();
  const token = createSessionToken();
  const tokenHash = hashSessionToken(token);
  const sessionSeconds = 12 * 60 * 60;
  const expiresAt = new Date(now + sessionSeconds * 1000).toISOString();
  db.prepare('INSERT INTO auth_sessions (token_hash, user_id, expires_at, user_agent, ip_address) VALUES (?, ?, ?, ?, ?)')
    .run(tokenHash, user.id, expiresAt, String(req.get('user-agent') || '').slice(0, 300), clientIp(req));
  db.prepare('UPDATE users SET last_login_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(user.id);
  audit(req, 'LOGIN_SUCCESS', user);
  setAuthCookie(req, res, token, sessionSeconds);
  res.json({ user: publicUser({ ...user, last_login_at: new Date().toISOString() }) });
});

app.get('/api/auth/session', (req, res) => {
  const session = findSession(req);
  if (!session) {
    clearAuthCookie(req, res);
    return res.json({ user: null });
  }
  res.json({ user: session.user });
});

app.post('/api/auth/logout', (req, res) => {
  const session = findSession(req);
  if (session) {
    db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(session.tokenHash);
    audit(req, 'LOGOUT', session.user);
  }
  clearAuthCookie(req, res);
  res.json({ success: true });
});

app.post('/api/auth/change-password', authenticate, (req, res) => {
  const user = one('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!verifyPassword(req.body.current_password, user.password_salt, user.password_hash)) {
    audit(req, 'PASSWORD_CHANGE_FAILED', user, 'Current password did not match');
    return res.status(400).json({ error: 'Current password is incorrect', code: 'CURRENT_PASSWORD_INVALID' });
  }
  const policyError = passwordPolicyError(req.body.new_password);
  if (policyError) return res.status(400).json({ error: policyError, code: 'WEAK_PASSWORD' });
  if (verifyPassword(req.body.new_password, user.password_salt, user.password_hash)) {
    return res.status(400).json({ error: 'New password must be different from the current password', code: 'PASSWORD_REUSED' });
  }
  const credentials = hashPassword(req.body.new_password);
  db.prepare('UPDATE users SET password_hash = ?, password_salt = ?, must_change_password = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(credentials.hash, credentials.salt, user.id);
  db.prepare('DELETE FROM auth_sessions WHERE user_id = ? AND token_hash <> ?').run(user.id, req.authTokenHash);
  audit(req, 'PASSWORD_CHANGED', user);
  res.json({ user: { ...req.user, must_change_password: false } });
});

app.get('/api/auth/users', authenticate, requirePasswordChanged, requireRoles('ADMINISTRATOR'), (_req, res) => {
  const users = all(`SELECT id, full_name, email, role, active, must_change_password, last_login_at, created_at, updated_at
    FROM users ORDER BY active DESC, full_name`);
  res.json(users.map(publicUser));
});

app.post('/api/auth/users', authenticate, requirePasswordChanged, requireRoles('ADMINISTRATOR'), (req, res) => {
  const validationError = validateAccountInput(req.body);
  if (validationError) return res.status(400).json({ error: validationError });
  const policyError = passwordPolicyError(req.body.temporary_password);
  if (policyError) return res.status(400).json({ error: policyError, code: 'WEAK_PASSWORD' });
  const email = normalizeEmail(req.body.email);
  if (one('SELECT id FROM users WHERE email = ? COLLATE NOCASE', [email])) {
    return res.status(409).json({ error: 'An account already uses this email address', code: 'EMAIL_EXISTS' });
  }
  const credentials = hashPassword(req.body.temporary_password);
  const info = db.prepare(`INSERT INTO users
    (full_name, email, role, password_hash, password_salt, active, must_change_password)
    VALUES (?, ?, ?, ?, ?, 1, 1)`).run(String(req.body.full_name).trim(), email, req.body.role, credentials.hash, credentials.salt);
  const user = one('SELECT * FROM users WHERE id = ?', [info.lastInsertRowid]);
  audit(req, 'ACCOUNT_CREATED', req.user, `${user.email} (${user.role})`);
  res.status(201).json(publicUser(user));
});

app.patch('/api/auth/users/:id', authenticate, requirePasswordChanged, requireRoles('ADMINISTRATOR'), (req, res) => {
  const id = Number(req.params.id);
  const existing = one('SELECT * FROM users WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Staff account not found' });
  const candidate = {
    full_name: req.body.full_name ?? existing.full_name,
    email: req.body.email ?? existing.email,
    role: req.body.role ?? existing.role
  };
  const validationError = validateAccountInput(candidate);
  if (validationError) return res.status(400).json({ error: validationError });
  const email = normalizeEmail(candidate.email);
  if (one('SELECT id FROM users WHERE email = ? COLLATE NOCASE AND id <> ?', [email, id])) {
    return res.status(409).json({ error: 'An account already uses this email address', code: 'EMAIL_EXISTS' });
  }
  const active = req.body.active === undefined ? Number(existing.active) : Number(Boolean(req.body.active));
  if (id === req.user.id && (!active || candidate.role !== 'ADMINISTRATOR')) {
    return res.status(400).json({ error: 'You cannot deactivate or remove your own Administrator access' });
  }
  if (existing.role === 'ADMINISTRATOR' && existing.active && (!active || candidate.role !== 'ADMINISTRATOR')) {
    const otherAdmins = one("SELECT COUNT(*) count FROM users WHERE role = 'ADMINISTRATOR' AND active = 1 AND id <> ?", [id]).count;
    if (!otherAdmins) return res.status(400).json({ error: 'At least one active Administrator is required' });
  }
  db.prepare('UPDATE users SET full_name = ?, email = ?, role = ?, active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(String(candidate.full_name).trim(), email, candidate.role, active, id);
  if (!active) db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(id);
  const updated = one('SELECT * FROM users WHERE id = ?', [id]);
  audit(req, 'ACCOUNT_UPDATED', req.user, `${updated.email}; role=${updated.role}; active=${updated.active}`);
  res.json(publicUser(updated));
});

app.post('/api/auth/users/:id/reset-password', authenticate, requirePasswordChanged, requireRoles('ADMINISTRATOR'), (req, res) => {
  const id = Number(req.params.id);
  const target = one('SELECT * FROM users WHERE id = ?', [id]);
  if (!target) return res.status(404).json({ error: 'Staff account not found' });
  const policyError = passwordPolicyError(req.body.temporary_password);
  if (policyError) return res.status(400).json({ error: policyError, code: 'WEAK_PASSWORD' });
  const credentials = hashPassword(req.body.temporary_password);
  db.prepare(`UPDATE users SET password_hash = ?, password_salt = ?, must_change_password = 1,
    updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(credentials.hash, credentials.salt, id);
  db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(id);
  audit(req, 'PASSWORD_RESET', req.user, target.email);
  res.json({ success: true });
});

app.get('/api/auth/audit', authenticate, requirePasswordChanged, requireRoles('ADMINISTRATOR'), (_req, res) => {
  res.json(all('SELECT id, user_id, email, action, details, ip_address, created_at FROM auth_audit ORDER BY id DESC LIMIT 100'));
});

app.get('/api/health', (_req, res) => res.json({ ok: true, database: 'SQLite', time: new Date().toISOString() }));

// Every workshop data endpoint below this point requires a valid session and a
// completed initial password change. Technicians receive operational access;
// finance, billing, customers and administration remain Advisor/Admin only.
app.use('/api', (req, res, next) => authenticate(req, res, () => {
  if (req.user.must_change_password) {
    return res.status(403).json({ error: 'Change your temporary password to continue', code: 'PASSWORD_CHANGE_REQUIRED' });
  }
  if (req.user.role !== 'TECHNICIAN') return next();
  const technicianPaths = ['/dashboard', '/job-cards', '/inspections', '/inventory', '/suppliers', '/appointments', '/service-records'];
  if (technicianPaths.some(path => req.path === path || req.path.startsWith(`${path}/`))) return next();
  res.status(403).json({ error: 'This module is limited to Administrators and Service Advisors', code: 'ACCESS_DENIED' });
}));

app.get('/api/dashboard', (req, res) => {
  const jobs = all("SELECT * FROM job_cards WHERE status != 'DELIVERED' ORDER BY id DESC");
  const statusRows = all('SELECT status, COUNT(*) as count FROM job_cards GROUP BY status');
  const statuses = Object.fromEntries(statusRows.map(r => [r.status, r.count]));
  const lowStock = all('SELECT * FROM inventory WHERE stock <= min_stock ORDER BY (stock * 1.0 / min_stock), stock LIMIT 5');
  const workValue = one("SELECT COALESCE(SUM(estimate),0) total FROM job_cards WHERE status = 'IN PROGRESS'").total;
  res.json({
    kpis: {
      active: jobs.length,
      inspection: (statuses.PENDING || 0) + (statuses.INSPECTION || 0),
      ready: statuses.READY || 0,
      workValue: req.user.role === 'TECHNICIAN' ? null : workValue
    },
    statuses: {
      PENDING: statuses.PENDING || 0,
      INSPECTION: statuses.INSPECTION || 0,
      'IN PROGRESS': statuses['IN PROGRESS'] || 0,
      READY: statuses.READY || 0,
      DELIVERED: statuses.DELIVERED || 0
    },
    jobs,
    lowStock,
    technicians: [
      { name: 'Kasun Perera', role: 'Senior Mechanic', active: 3, capacity: 4, color: '#3b82f6' },
      { name: 'Shan Dilruk', role: 'Diagnostics Specialist', active: 2, capacity: 3, color: '#22d3ee' },
      { name: 'Akila Rathnayake', role: 'Service Technician', active: 2, capacity: 4, color: '#8b5cf6' },
      { name: 'Duminda K.', role: 'Auto Electrician', active: 1, capacity: 3, color: '#f59e0b' }
    ]
  });
});

app.get('/api/job-cards', (_req, res) => res.json(all('SELECT * FROM job_cards ORDER BY id DESC')));
app.get('/api/job-cards/:id', (req, res) => {
  const job = getJobCard(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job card not found' });
  res.json(job);
});
app.post('/api/job-cards', (req, res) => {
  const b = req.body;
  if (!String(b.customer || '').trim() || !String(b.vehicle_reg || '').trim()) {
    return res.status(400).json({ error: 'Customer name and vehicle registration are required' });
  }

  const date = b.date || new Date().toISOString().slice(0, 10);
  const existingNumbers = all('SELECT job_no FROM job_cards').map(row => Number(String(row.job_no).split('-').pop()) || 0);
  const next = Math.max(41, ...existingNumbers) + 1;
  const jobNo = b.job_no || `JC-${date.slice(2, 4)}${date.slice(5, 7)}-${String(next).padStart(3, '0')}`;
  const parts = Array.isArray(b.parts) ? b.parts.filter(item => String(item.part_name || '').trim()) : [];
  const labour = Array.isArray(b.labour) ? b.labour.filter(item => String(item.work_description || '').trim()) : [];
  const repairItems = Array.isArray(b.repair_items) ? b.repair_items.filter(item => String(item.description || '').trim()) : [];
  const partsTotal = parts.reduce((sum, item) => sum + amount(item.quantity) * amount(item.unit_price), 0);
  const labourTotal = labour.reduce((sum, item) => sum + amount(item.hours) * amount(item.labour_rate), 0);
  const otherCharges = amount(b.other_charges);
  const discount = amount(b.discount);
  const tax = amount(b.tax);
  const grandTotal = Math.max(0, partsTotal + labourTotal + otherCharges - discount + tax);
  const vehicle = b.vehicle || [b.vehicle_make, b.vehicle_model, b.vehicle_year].filter(Boolean).join(' ') || 'Vehicle details pending';
  const complaint = b.main_complaint || b.service || 'General inspection';
  const status = b.status || 'PENDING';
  const statusProgress = { PENDING: 5, INSPECTION: 20, 'IN PROGRESS': 50, 'WAITING FOR PARTS': 55, COMPLETED: 100, READY: 100, DELIVERED: 100 };

  db.exec('BEGIN TRANSACTION;');
  try {
    let customer = b.phone ? one('SELECT * FROM customers WHERE phone = ? ORDER BY id LIMIT 1', [b.phone]) : null;
    if (!customer) customer = one('SELECT * FROM customers WHERE name = ? ORDER BY id LIMIT 1', [b.customer]);
    let customerId;
    if (customer) {
      customerId = customer.id;
      db.prepare('UPDATE customers SET name=?, phone=?, address=? WHERE id=?').run(b.customer, b.phone || '', b.address || '', customerId);
    } else {
      customerId = db.prepare('INSERT INTO customers (name, phone, address) VALUES (?, ?, ?)').run(b.customer, b.phone || '', b.address || '').lastInsertRowid;
    }

    let savedVehicle = one('SELECT * FROM vehicles WHERE registration_no = ?', [b.vehicle_reg]);
    let vehicleId;
    if (savedVehicle) {
      vehicleId = savedVehicle.id;
      db.prepare('UPDATE vehicles SET customer_id=?, make=?, model=?, year=?, vin=?, engine_no=?, mileage=?, fuel_level=? WHERE id=?')
        .run(customerId, b.vehicle_make || '', b.vehicle_model || '', b.vehicle_year || '', b.vin || '', b.engine_no || '', b.mileage || '', b.fuel_level || '', vehicleId);
    } else {
      vehicleId = db.prepare('INSERT INTO vehicles (customer_id, registration_no, make, model, year, vin, engine_no, mileage, fuel_level) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(customerId, b.vehicle_reg, b.vehicle_make || '', b.vehicle_model || '', b.vehicle_year || '', b.vin || '', b.engine_no || '', b.mileage || '', b.fuel_level || '').lastInsertRowid;
    }

    const fields = [
      'job_no','date','customer_id','vehicle_id','vehicle_reg','vehicle','customer','phone','address',
      'vehicle_make','vehicle_model','vehicle_year','vin','engine_no','mileage','fuel_level','service',
      'main_complaint','additional_issues','inspection_json','other_observations','status','technician','bay',
      'estimate','progress','parts_total','labour_total','other_charges','discount','tax','grand_total',
      'payment_method','payment_status','customer_approval','mechanic_signature','service_advisor',
      'customer_signature','handover_date','updated_at'
    ];
    const values = [
      jobNo,date,customerId,vehicleId,b.vehicle_reg,vehicle,b.customer,b.phone || '',b.address || '',
      b.vehicle_make || '',b.vehicle_model || '',b.vehicle_year || '',b.vin || '',b.engine_no || '',b.mileage || '',b.fuel_level || '',complaint,
      complaint,b.additional_issues || '',JSON.stringify(b.inspection || {}),b.other_observations || '',status,b.technician || 'Unassigned',b.bay || 'QUEUE',
      grandTotal,amount(b.progress || statusProgress[status] || 5),partsTotal,labourTotal,otherCharges,discount,tax,grandTotal,
      b.payment_method || '',b.payment_status || 'UNPAID',b.customer_approval ? 1 : 0,b.mechanic_signature || '',b.service_advisor || '',
      b.customer_signature || '',b.handover_date || '',new Date().toISOString()
    ];
    const info = db.prepare(`INSERT INTO job_cards (${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})`).run(...values);
    const jobCardId = info.lastInsertRowid;

    const repairStatement = db.prepare('INSERT INTO job_card_repair_items (job_card_id, description, quantity, labour_cost, parts_cost, total) VALUES (?, ?, ?, ?, ?, ?)');
    repairItems.forEach(item => {
      const quantity = amount(item.quantity) || 1;
      const total = quantity * (amount(item.labour_cost) + amount(item.parts_cost));
      repairStatement.run(jobCardId, item.description, quantity, amount(item.labour_cost), amount(item.parts_cost), total);
    });
    const partStatement = db.prepare('INSERT INTO job_card_parts (job_card_id, part_name, part_no, quantity, unit_price, total) VALUES (?, ?, ?, ?, ?, ?)');
    parts.forEach(item => {
      const quantity = amount(item.quantity) || 1;
      partStatement.run(jobCardId, item.part_name, item.part_no || '', quantity, amount(item.unit_price), quantity * amount(item.unit_price));
    });
    const labourStatement = db.prepare('INSERT INTO job_card_labour (job_card_id, mechanic_name, work_description, hours, labour_rate, total) VALUES (?, ?, ?, ?, ?, ?)');
    labour.forEach(item => {
      const hours = amount(item.hours);
      labourStatement.run(jobCardId, item.mechanic_name || b.technician || 'Unassigned', item.work_description, hours, amount(item.labour_rate), hours * amount(item.labour_rate));
    });

    db.exec('COMMIT;');
    res.status(201).json(getJobCard(jobCardId));
  } catch (error) {
    db.exec('ROLLBACK;');
    res.status(400).json({ error: error.message });
  }
});
app.patch('/api/job-cards/:id', (req, res) => {
  const current = one('SELECT * FROM job_cards WHERE id = ?', [req.params.id]);
  if (!current) return res.status(404).json({ error: 'Job card not found' });
  const b = { ...current, ...req.body };
  const statusProgress = { PENDING: 5, INSPECTION: 20, 'IN PROGRESS': 50, 'WAITING FOR PARTS': 55, COMPLETED: 100, READY: 100, DELIVERED: 100 };
  const progress = req.body.progress ?? statusProgress[b.status] ?? current.progress;
  db.prepare('UPDATE job_cards SET status=?, technician=?, bay=?, progress=?, payment_method=?, payment_status=?, customer_approval=?, handover_date=?, updated_at=CURRENT_TIMESTAMP WHERE id=?')
    .run(b.status, b.technician, b.bay, Number(progress), b.payment_method || '', b.payment_status || 'UNPAID', b.customer_approval ? 1 : 0, b.handover_date || '', req.params.id);
  res.json(getJobCard(req.params.id));
});
app.delete('/api/job-cards/:id', (req, res) => {
  const current = one('SELECT id, job_no, customer_id, vehicle_id FROM job_cards WHERE id = ?', [req.params.id]);
  if (!current) return res.status(404).json({ error: 'Job card not found' });
  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare('DELETE FROM job_cards WHERE id = ?').run(req.params.id);
    if (current.vehicle_id && !one('SELECT id FROM job_cards WHERE vehicle_id = ? LIMIT 1', [current.vehicle_id])) {
      db.prepare('DELETE FROM vehicles WHERE id = ?').run(current.vehicle_id);
    }
    if (current.customer_id && !one('SELECT id FROM job_cards WHERE customer_id = ? LIMIT 1', [current.customer_id]) && !one('SELECT id FROM vehicles WHERE customer_id = ? LIMIT 1', [current.customer_id])) {
      db.prepare('DELETE FROM customers WHERE id = ?').run(current.customer_id);
    }
    db.exec('COMMIT;');
    res.json({ ok: true, job_no: current.job_no });
  } catch (error) {
    db.exec('ROLLBACK;');
    res.status(400).json({ error: error.message });
  }
});

app.get('/api/inspections', (_req, res) => res.json(all(`
  SELECT vi.*, j.job_no
  FROM vehicle_inspections vi
  JOIN job_cards j ON j.id = vi.job_card_id
  ORDER BY vi.inspection_date DESC, vi.id DESC
`)));
app.get('/api/inspections/:id', (req, res) => {
  const inspection = getInspection(req.params.id);
  if (!inspection) return res.status(404).json({ error: 'Vehicle inspection not found', code: 'INSPECTION_NOT_FOUND' });
  res.json(inspection);
});
app.post('/api/inspections', (req, res) => {
  const b = req.body;
  const job = one('SELECT * FROM job_cards WHERE id = ?', [b.job_card_id]);
  if (!job) return res.status(400).json({ error: 'Select a valid Job Card before starting the inspection' });
  if (!String(b.mechanic_name || '').trim()) return res.status(400).json({ error: 'Mechanic name is required' });
  const inspectionDate = b.inspection_date || new Date().toISOString().slice(0, 10);
  const suffixes = all('SELECT inspection_no FROM vehicle_inspections').map(row => Number(String(row.inspection_no).split('-').pop()) || 0);
  const inspectionNo = `INS-${inspectionDate.slice(2, 4)}${inspectionDate.slice(5, 7)}-${String(Math.max(31, ...suffixes) + 1).padStart(3, '0')}`;
  const checks = Array.isArray(b.checks) ? b.checks.filter(item => String(item.item_name || '').trim()) : [];
  const tyres = Array.isArray(b.tyres) ? b.tyres.filter(item => String(item.position || '').trim()) : [];
  const issueCount = inspectionIssueCount(checks, tyres);
  const status = ['PENDING', 'IN PROGRESS', 'COMPLETED'].includes(b.status) ? b.status : 'IN PROGRESS';
  const inspectionType = b.inspection_type === 'FINAL' ? 'FINAL' : 'INITIAL';
  db.exec('BEGIN TRANSACTION;');
  try {
    const info = db.prepare(`INSERT INTO vehicle_inspections
      (inspection_no, job_card_id, customer_id, vehicle_id, inspection_type, inspection_date, vehicle_reg, customer_name, vehicle_make, vehicle_model, mileage, mechanic_name, status, overall_condition, recommended_repairs, additional_remarks, accessories_json, customer_approval, mechanic_signature, customer_signature, issue_count, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`)
      .run(inspectionNo, job.id, job.customer_id, job.vehicle_id, inspectionType, inspectionDate, job.vehicle_reg, job.customer, job.vehicle_make || '', job.vehicle_model || '', b.mileage || job.mileage || '', b.mechanic_name.trim(), status, b.overall_condition || 'AVERAGE', b.recommended_repairs || '', b.additional_remarks || '', JSON.stringify(b.accessories || {}), b.customer_approval ? 1 : 0, b.mechanic_signature || '', b.customer_signature || '', issueCount);
    const inspectionId = info.lastInsertRowid;
    const addCheck = db.prepare('INSERT INTO vehicle_inspection_checks (inspection_id, category, item_name, condition, remarks, sort_order) VALUES (?, ?, ?, ?, ?, ?)');
    checks.forEach((item, index) => addCheck.run(inspectionId, item.category, item.item_name, item.condition || 'NOT CHECKED', item.remarks || '', Number(item.sort_order ?? index)));
    const addTyre = db.prepare('INSERT INTO vehicle_inspection_tyres (inspection_id, position, condition, tread_depth, pressure, remarks, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)');
    tyres.forEach((item, index) => addTyre.run(inspectionId, item.position, item.condition || 'NOT CHECKED', item.tread_depth || '', item.pressure || '', item.remarks || '', Number(item.sort_order ?? index)));
    if (b.mileage && job.vehicle_id) db.prepare('UPDATE vehicles SET mileage = ? WHERE id = ?').run(b.mileage, job.vehicle_id);
    const saved = getInspection(inspectionId);
    applyInspectionWorkflow(saved);
    db.exec('COMMIT;');
    res.status(201).json(getInspection(inspectionId));
  } catch (error) {
    db.exec('ROLLBACK;');
    res.status(400).json({ error: error.message });
  }
});
app.patch('/api/inspections/:id', (req, res) => {
  const current = getInspection(req.params.id);
  if (!current) return res.status(404).json({ error: 'Vehicle inspection not found' });
  const b = { ...current, ...req.body };
  const checks = Array.isArray(req.body.checks) ? req.body.checks.filter(item => String(item.item_name || '').trim()) : current.checks;
  const tyres = Array.isArray(req.body.tyres) ? req.body.tyres.filter(item => String(item.position || '').trim()) : current.tyres;
  const issueCount = inspectionIssueCount(checks, tyres);
  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare(`UPDATE vehicle_inspections SET inspection_type=?, inspection_date=?, mileage=?, mechanic_name=?, status=?, overall_condition=?, recommended_repairs=?, additional_remarks=?, accessories_json=?, customer_approval=?, mechanic_signature=?, customer_signature=?, issue_count=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`)
      .run(b.inspection_type === 'FINAL' ? 'FINAL' : 'INITIAL', b.inspection_date, b.mileage || '', b.mechanic_name || '', b.status, b.overall_condition || 'AVERAGE', b.recommended_repairs || '', b.additional_remarks || '', JSON.stringify(b.accessories || {}), b.customer_approval ? 1 : 0, b.mechanic_signature || '', b.customer_signature || '', issueCount, req.params.id);
    if (Array.isArray(req.body.checks)) {
      db.prepare('DELETE FROM vehicle_inspection_checks WHERE inspection_id = ?').run(req.params.id);
      const addCheck = db.prepare('INSERT INTO vehicle_inspection_checks (inspection_id, category, item_name, condition, remarks, sort_order) VALUES (?, ?, ?, ?, ?, ?)');
      checks.forEach((item, index) => addCheck.run(req.params.id, item.category, item.item_name, item.condition || 'NOT CHECKED', item.remarks || '', Number(item.sort_order ?? index)));
    }
    if (Array.isArray(req.body.tyres)) {
      db.prepare('DELETE FROM vehicle_inspection_tyres WHERE inspection_id = ?').run(req.params.id);
      const addTyre = db.prepare('INSERT INTO vehicle_inspection_tyres (inspection_id, position, condition, tread_depth, pressure, remarks, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)');
      tyres.forEach((item, index) => addTyre.run(req.params.id, item.position, item.condition || 'NOT CHECKED', item.tread_depth || '', item.pressure || '', item.remarks || '', Number(item.sort_order ?? index)));
    }
    const saved = getInspection(req.params.id);
    applyInspectionWorkflow(saved);
    db.exec('COMMIT;');
    res.json(getInspection(req.params.id));
  } catch (error) {
    db.exec('ROLLBACK;');
    res.status(400).json({ error: error.message });
  }
});
app.delete('/api/inspections/:id', (req, res) => {
  const current = one('SELECT inspection_no FROM vehicle_inspections WHERE id = ?', [req.params.id]);
  if (!current) return res.status(404).json({ error: 'Vehicle inspection not found' });
  db.prepare('DELETE FROM vehicle_inspections WHERE id = ?').run(req.params.id);
  res.json({ ok: true, inspection_no: current.inspection_no });
});

app.get('/api/inventory', (_req, res) => res.json(all('SELECT * FROM inventory ORDER BY id DESC')));
app.post('/api/inventory', (req, res) => {
  const b = req.body;
  try {
    const info = db.prepare(`INSERT INTO inventory
      (part_no, oem, name, category, compatible, stock, min_stock, cost, price, location)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(b.part_no, b.oem || '', b.name, b.category, b.compatible || '', Number(b.stock || 0), Number(b.min_stock || 5), Number(b.cost || 0), Number(b.price || 0), b.location || 'UNASSIGNED');
    res.status(201).json(one('SELECT * FROM inventory WHERE id = ?', [info.lastInsertRowid]));
  } catch (error) { res.status(400).json({ error: error.message }); }
});
app.patch('/api/inventory/:id', (req, res) => {
  const current = one('SELECT * FROM inventory WHERE id = ?', [req.params.id]);
  if (!current) return res.status(404).json({ error: 'Part not found' });
  const b = { ...current, ...req.body };
  db.prepare(`UPDATE inventory SET name=?, category=?, compatible=?, stock=?, min_stock=?, cost=?, price=?, location=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`)
    .run(b.name, b.category, b.compatible, Number(b.stock), Number(b.min_stock), Number(b.cost), Number(b.price), b.location, req.params.id);
  res.json(one('SELECT * FROM inventory WHERE id = ?', [req.params.id]));
});

app.get('/api/grns', (_req, res) => res.json(all('SELECT * FROM grns ORDER BY date DESC, id DESC')));
app.post('/api/grns', (req, res) => {
  const b = req.body;
  const next = one('SELECT COUNT(*) count FROM grns').count + 19;
  const grnNo = `GRN-2608-${String(next).padStart(3, '0')}`;
  const info = db.prepare(`INSERT INTO grns (grn_no, date, supplier, invoice_no, item_count, total, status)
    VALUES (?, ?, ?, ?, ?, ?, 'RECEIVED')`)
    .run(grnNo, b.date || '2026-08-11', b.supplier, b.invoice_no || '', Number(b.item_count || 0), Number(b.total || 0));
  res.status(201).json(one('SELECT * FROM grns WHERE id = ?', [info.lastInsertRowid]));
});

app.get('/api/appointments', (_req, res) => res.json(all('SELECT * FROM appointments ORDER BY date, time')));
app.post('/api/appointments', (req, res) => {
  const b = req.body;
  const info = db.prepare(`INSERT INTO appointments
    (date,time,customer,phone,vehicle,vehicle_reg,service,technician,bay,status)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(b.date, b.time, b.customer, b.phone || '', b.vehicle || '', b.vehicle_reg || '', b.service, b.technician || 'Unassigned', b.bay || 'TBA', b.status || 'CONFIRMED');
  res.status(201).json(one('SELECT * FROM appointments WHERE id=?', [info.lastInsertRowid]));
});
app.patch('/api/appointments/:id', (req, res) => {
  const current = one('SELECT * FROM appointments WHERE id=?', [req.params.id]);
  if (!current) return res.status(404).json({ error: 'Appointment not found' });
  const b = {...current, ...req.body};
  db.prepare('UPDATE appointments SET status=?, technician=?, bay=? WHERE id=?').run(b.status,b.technician,b.bay,req.params.id);
  res.json(one('SELECT * FROM appointments WHERE id=?',[req.params.id]));
});

app.get('/api/service-records', (req, res) => {
  const q = (req.query.q || '').trim();
  if (!q) return res.json(all('SELECT * FROM service_records ORDER BY date DESC'));
  const term = `%${q}%`;
  res.json(all('SELECT * FROM service_records WHERE vehicle_reg LIKE ? OR customer LIKE ? OR phone LIKE ? ORDER BY date DESC', [term,term,term]));
});
app.post('/api/service-records', (req, res) => {
  const b = req.body;
  const info = db.prepare(`INSERT INTO service_records
    (date,vehicle_reg,customer,phone,mileage,service,technician,amount,notes) VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(b.date || '2026-08-11',b.vehicle_reg,b.customer,b.phone || '',b.mileage || '',b.service,b.technician || 'Unassigned',Number(b.amount || 0),b.notes || '');
  res.status(201).json(one('SELECT * FROM service_records WHERE id=?',[info.lastInsertRowid]));
});

app.get('/api/debtors', (_req, res) => res.json(all('SELECT * FROM debtors WHERE outstanding > 0 ORDER BY debt_date')));
app.post('/api/debtors/:id/payment', (req, res) => {
  const debtorId = Number(req.params.id);
  const requestedAmount = Number(req.body.amount);
  if (!Number.isInteger(debtorId) || debtorId <= 0) {
    return res.status(400).json({ error: 'Invalid debtor account', code: 'INVALID_DEBTOR_ID' });
  }
  if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
    return res.status(400).json({ error: 'Enter a payment amount greater than zero', code: 'INVALID_PAYMENT_AMOUNT' });
  }

  // Store currency to two decimal places and update conditionally. The WHERE
  // clause prevents rapid duplicate submissions or simultaneous staff actions
  // from reducing a balance below zero.
  const payment = Math.round(requestedAmount * 100) / 100;
  const result = db.prepare(`
    UPDATE debtors
    SET outstanding = ROUND(outstanding - ?, 2), last_payment = date('now', 'localtime')
    WHERE id = ? AND outstanding > 0 AND outstanding >= ?
  `).run(payment, debtorId, payment);

  if (!result.changes) {
    const current = one('SELECT * FROM debtors WHERE id = ?', [debtorId]);
    if (!current) return res.status(404).json({ error: 'Debtor account not found', code: 'DEBTOR_NOT_FOUND' });
    if (Number(current.outstanding) <= 0) {
      return res.status(409).json({ error: 'This account has already been fully settled', code: 'DEBT_ALREADY_SETTLED', outstanding: 0 });
    }
    return res.status(400).json({
      error: `Payment cannot exceed the outstanding balance of Rs. ${Number(current.outstanding).toLocaleString('en-LK')}`,
      code: 'PAYMENT_EXCEEDS_BALANCE',
      outstanding: Number(current.outstanding)
    });
  }

  res.json(one('SELECT * FROM debtors WHERE id = ?', [debtorId]));
});

app.get('/api/suppliers', (_req, res) => res.json(all('SELECT * FROM suppliers ORDER BY name')));

app.get('/api/customers', (_req, res) => res.json(all(`
  SELECT c.id, c.name, c.phone, c.address, '' AS email,
    COALESCE((
      SELECT TRIM(v.registration_no || CASE WHEN TRIM(v.make || ' ' || v.model) != '' THEN ' • ' || TRIM(v.make || ' ' || v.model) ELSE '' END)
      FROM vehicles v WHERE v.customer_id = c.id ORDER BY v.id DESC LIMIT 1
    ), 'No vehicle linked') AS vehicle,
    (SELECT COUNT(*) FROM job_cards j WHERE j.customer_id = c.id) AS visits,
    COALESCE((SELECT SUM(j.grand_total) FROM job_cards j WHERE j.customer_id = c.id), 0) AS spent,
    (SELECT MAX(j.date) FROM job_cards j WHERE j.customer_id = c.id) AS last
  FROM customers c
  ORDER BY COALESCE((SELECT MAX(j.date) FROM job_cards j WHERE j.customer_id = c.id), '0000-00-00') DESC, c.name
`)));

app.post('/api/customers', (req, res) => {
  const b = req.body;
  if (!String(b.name || '').trim() || !String(b.phone || '').trim()) {
    return res.status(400).json({ error: 'Customer name and phone are required' });
  }
  db.exec('BEGIN TRANSACTION;');
  try {
    let customer = one('SELECT * FROM customers WHERE phone = ? LIMIT 1', [b.phone]);
    let customerId;
    if (customer) {
      customerId = customer.id;
      db.prepare('UPDATE customers SET name=?, address=? WHERE id=?').run(b.name.trim(), b.address || customer.address || '', customerId);
    } else {
      customerId = db.prepare('INSERT INTO customers (name, phone, address) VALUES (?, ?, ?)')
        .run(b.name.trim(), b.phone.trim(), b.address || '').lastInsertRowid;
    }
    if (String(b.registration_no || '').trim()) {
      const tokens = String(b.vehicle || '').trim().split(/\s+/).filter(Boolean);
      const inferredMake = tokens.shift() || '';
      const make = String(b.vehicle_make || '').trim() || inferredMake;
      const model = String(b.vehicle_model || '').trim() || tokens.join(' ');
      const existingVehicle = one('SELECT id FROM vehicles WHERE registration_no = ?', [b.registration_no.trim()]);
      if (existingVehicle) {
        db.prepare('UPDATE vehicles SET customer_id=?, make=?, model=? WHERE id=?').run(customerId, make, model, existingVehicle.id);
      } else {
        db.prepare('INSERT INTO vehicles (customer_id, registration_no, make, model, year, vin, engine_no, mileage, fuel_level) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(customerId, b.registration_no.trim(), make, model, '', '', '', '', '');
      }
    }
    db.exec('COMMIT;');
    res.status(201).json({ ok: true, id: customerId });
  } catch (error) {
    db.exec('ROLLBACK;');
    res.status(400).json({ error: error.message });
  }
});

app.get('/api/summary', (_req, res) => res.json({
  inventoryValue: one('SELECT COALESCE(SUM(stock*cost),0) value FROM inventory').value,
  salesMonth: 2847600,
  expensesMonth: 1689400,
  cashBalance: 842350,
  bankBalance: 2948600,
  receivables: one('SELECT COALESCE(SUM(outstanding),0) value FROM debtors').value
}));

// Never return an HTML 404 to the frontend API client. A JSON response makes
// stale-server and incorrect-URL problems clear instead of showing a vague
// "Something went wrong" message on the login screen.
app.use('/api', (req, res) => res.status(404).json({
  error: `API endpoint not found: ${req.method} /api${req.path}`,
  code: 'API_NOT_FOUND'
}));

const distPath = path.join(__dirname, '..', 'dist');
app.use(express.static(distPath));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(distPath, 'index.html'));
});

app.use((err, _req, res, _next) => {
  // Body-parser failures are client errors, not server failures. Returning a
  // stable JSON contract also prevents malformed API checks from producing a
  // misleading HTTP 500 and an unnecessary server-console stack trace.
  if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && 'body' in err)) {
    return res.status(400).json({ error: 'Request body contains invalid JSON', code: 'INVALID_JSON' });
  }
  if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.message || 'Invalid request', code: 'INVALID_REQUEST' });
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error', code: 'INTERNAL_SERVER_ERROR' });
});
if (process.env.NODE_ENV !== 'production' || !process.env.NETLIFY) {
  app.listen(PORT, '0.0.0.0', () => console.log(`Keerthi Motors server running on http://0.0.0.0:${PORT}`));
}

export { app };
