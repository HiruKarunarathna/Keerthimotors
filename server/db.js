import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import initSqlJs from 'sql.js';
import { hashPassword, normalizeEmail } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const databasePath = path.join(__dirname, 'keerthi-motors.sqlite');

// sql.js is SQLite compiled to WebAssembly. Unlike native SQLite addons it
// installs consistently on Windows, macOS and Linux without Visual Studio,
// node-gyp, Python or platform-specific binaries.
const SQL = await initSqlJs({
  locateFile: file => path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', file)
});
const initialData = fs.existsSync(databasePath) ? fs.readFileSync(databasePath) : undefined;
const sqlite = initialData?.length ? new SQL.Database(initialData) : new SQL.Database();

class PortableSQLite {
  constructor(database, filename) {
    this.database = database;
    this.filename = filename;
    this.inTransaction = false;
  }

  persist() {
    const data = this.database.export();
    fs.writeFileSync(this.filename, Buffer.from(data));
    // sql.js resets connection-level PRAGMA flags while exporting. Restore
    // referential enforcement after every durable write so cascades remain on.
    this.database.exec('PRAGMA foreign_keys = ON;');
  }

  exec(sql) {
    this.database.exec(sql);
    const command = sql.trim().toUpperCase();
    if (command.startsWith('BEGIN')) this.inTransaction = true;
    if (command.startsWith('COMMIT') || command.startsWith('ROLLBACK')) {
      this.inTransaction = false;
      this.persist();
    } else if (!this.inTransaction && /^(CREATE|DROP|ALTER|INSERT|UPDATE|DELETE|REPLACE|PRAGMA)/.test(command)) {
      this.persist();
    }
  }

  prepare(sql) {
    const owner = this;
    const readRows = params => {
      const statement = owner.database.prepare(sql);
      try {
        statement.bind(params);
        const rows = [];
        while (statement.step()) rows.push(statement.getAsObject());
        return rows;
      } finally {
        statement.free();
      }
    };
    return {
      all: (...params) => readRows(params),
      get: (...params) => readRows(params)[0],
      run: (...params) => {
        const statement = owner.database.prepare(sql);
        try {
          statement.run(params);
        } finally {
          statement.free();
        }
        const changes = owner.database.getRowsModified();
        let lastInsertRowid = 0;
        if (/^\s*(INSERT|REPLACE)/i.test(sql)) {
          const result = owner.database.exec('SELECT last_insert_rowid() AS id');
          lastInsertRowid = Number(result[0]?.values[0]?.[0] || 0);
        }
        if (!owner.inTransaction && /^\s*(INSERT|UPDATE|DELETE|REPLACE)/i.test(sql)) owner.persist();
        return { changes, lastInsertRowid };
      }
    };
  }
}

const db = new PortableSQLite(sqlite, databasePath);
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS job_cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_no TEXT UNIQUE NOT NULL,
    vehicle_reg TEXT NOT NULL,
    vehicle TEXT NOT NULL,
    customer TEXT NOT NULL,
    phone TEXT,
    service TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    technician TEXT,
    bay TEXT,
    estimate REAL DEFAULT 0,
    progress INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS inventory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    part_no TEXT UNIQUE NOT NULL,
    oem TEXT,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    compatible TEXT,
    stock INTEGER DEFAULT 0,
    min_stock INTEGER DEFAULT 5,
    cost REAL DEFAULT 0,
    price REAL DEFAULT 0,
    location TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS grns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    grn_no TEXT UNIQUE NOT NULL,
    date TEXT NOT NULL,
    supplier TEXT NOT NULL,
    invoice_no TEXT,
    item_count INTEGER DEFAULT 0,
    total REAL DEFAULT 0,
    status TEXT DEFAULT 'RECEIVED'
  );
  CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    customer TEXT NOT NULL,
    phone TEXT,
    vehicle TEXT,
    vehicle_reg TEXT,
    service TEXT,
    technician TEXT,
    bay TEXT,
    status TEXT DEFAULT 'CONFIRMED'
  );
  CREATE TABLE IF NOT EXISTS service_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    vehicle_reg TEXT NOT NULL,
    customer TEXT NOT NULL,
    phone TEXT,
    mileage TEXT,
    service TEXT NOT NULL,
    technician TEXT,
    amount REAL DEFAULT 0,
    notes TEXT
  );
  CREATE TABLE IF NOT EXISTS debtors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer TEXT NOT NULL,
    phone TEXT,
    vehicle_reg TEXT,
    invoice_ref TEXT UNIQUE,
    debt_date TEXT,
    original_amount REAL DEFAULT 0,
    outstanding REAL DEFAULT 0,
    last_payment TEXT
  );
  CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    contact TEXT,
    phone TEXT,
    category TEXT,
    balance REAL DEFAULT 0,
    status TEXT DEFAULT 'ACTIVE'
  );
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    role TEXT NOT NULL CHECK (role IN ('ADMINISTRATOR', 'SERVICE_ADVISOR', 'TECHNICIAN')),
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    must_change_password INTEGER NOT NULL DEFAULT 1,
    last_login_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    last_seen_at TEXT DEFAULT CURRENT_TIMESTAMP,
    user_agent TEXT,
    ip_address TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS auth_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    email TEXT,
    action TEXT NOT NULL,
    details TEXT,
    ip_address TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry ON auth_sessions(expires_at);
  CREATE INDEX IF NOT EXISTS idx_auth_audit_created ON auth_audit(created_at);
  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT,
    address TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS vehicles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER,
    registration_no TEXT UNIQUE NOT NULL,
    make TEXT,
    model TEXT,
    year TEXT,
    vin TEXT,
    engine_no TEXT,
    mileage TEXT,
    fuel_level TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (customer_id) REFERENCES customers(id)
  );
  CREATE TABLE IF NOT EXISTS job_card_repair_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_card_id INTEGER NOT NULL,
    description TEXT NOT NULL,
    quantity REAL DEFAULT 1,
    labour_cost REAL DEFAULT 0,
    parts_cost REAL DEFAULT 0,
    total REAL DEFAULT 0,
    FOREIGN KEY (job_card_id) REFERENCES job_cards(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS job_card_parts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_card_id INTEGER NOT NULL,
    part_name TEXT NOT NULL,
    part_no TEXT,
    quantity REAL DEFAULT 1,
    unit_price REAL DEFAULT 0,
    total REAL DEFAULT 0,
    FOREIGN KEY (job_card_id) REFERENCES job_cards(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS job_card_labour (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_card_id INTEGER NOT NULL,
    mechanic_name TEXT,
    work_description TEXT NOT NULL,
    hours REAL DEFAULT 0,
    labour_rate REAL DEFAULT 0,
    total REAL DEFAULT 0,
    FOREIGN KEY (job_card_id) REFERENCES job_cards(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS vehicle_inspections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inspection_no TEXT UNIQUE NOT NULL,
    job_card_id INTEGER NOT NULL,
    customer_id INTEGER,
    vehicle_id INTEGER,
    inspection_type TEXT NOT NULL DEFAULT 'INITIAL',
    inspection_date TEXT NOT NULL,
    vehicle_reg TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    vehicle_make TEXT,
    vehicle_model TEXT,
    mileage TEXT,
    mechanic_name TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING',
    overall_condition TEXT DEFAULT 'AVERAGE',
    recommended_repairs TEXT,
    additional_remarks TEXT,
    accessories_json TEXT DEFAULT '{}',
    customer_approval INTEGER DEFAULT 0,
    mechanic_signature TEXT,
    customer_signature TEXT,
    issue_count INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (job_card_id) REFERENCES job_cards(id) ON DELETE CASCADE,
    FOREIGN KEY (customer_id) REFERENCES customers(id),
    FOREIGN KEY (vehicle_id) REFERENCES vehicles(id)
  );
  CREATE TABLE IF NOT EXISTS vehicle_inspection_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inspection_id INTEGER NOT NULL,
    category TEXT NOT NULL,
    item_name TEXT NOT NULL,
    condition TEXT NOT NULL DEFAULT 'NOT CHECKED',
    remarks TEXT,
    sort_order INTEGER DEFAULT 0,
    FOREIGN KEY (inspection_id) REFERENCES vehicle_inspections(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS vehicle_inspection_tyres (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inspection_id INTEGER NOT NULL,
    position TEXT NOT NULL,
    condition TEXT NOT NULL DEFAULT 'NOT CHECKED',
    tread_depth TEXT,
    pressure TEXT,
    remarks TEXT,
    sort_order INTEGER DEFAULT 0,
    FOREIGN KEY (inspection_id) REFERENCES vehicle_inspections(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_vehicle_inspections_job ON vehicle_inspections(job_card_id);
  CREATE INDEX IF NOT EXISTS idx_vehicle_inspection_checks_parent ON vehicle_inspection_checks(inspection_id);
  CREATE INDEX IF NOT EXISTS idx_vehicle_inspection_tyres_parent ON vehicle_inspection_tyres(inspection_id);
`);

// Keep existing installations forward-compatible without replacing their data.
// New job-card fields are added in place the first time this version starts.
const jobCardColumns = new Set(db.prepare('PRAGMA table_info(job_cards)').all().map(column => column.name));
const requiredJobCardColumns = {
  date: 'TEXT', customer_id: 'INTEGER', vehicle_id: 'INTEGER', address: 'TEXT',
  vehicle_make: 'TEXT', vehicle_model: 'TEXT', vehicle_year: 'TEXT', vin: 'TEXT',
  engine_no: 'TEXT', mileage: 'TEXT', fuel_level: 'TEXT', main_complaint: 'TEXT',
  additional_issues: 'TEXT', inspection_json: "TEXT DEFAULT '{}'", other_observations: 'TEXT',
  other_charges: 'REAL DEFAULT 0', discount: 'REAL DEFAULT 0', tax: 'REAL DEFAULT 0',
  parts_total: 'REAL DEFAULT 0', labour_total: 'REAL DEFAULT 0', grand_total: 'REAL DEFAULT 0',
  payment_method: 'TEXT', payment_status: "TEXT DEFAULT 'UNPAID'", customer_approval: 'INTEGER DEFAULT 0',
  mechanic_signature: 'TEXT', service_advisor: 'TEXT', customer_signature: 'TEXT',
  handover_date: 'TEXT', updated_at: 'TEXT'
};
for (const [column, definition] of Object.entries(requiredJobCardColumns)) {
  if (!jobCardColumns.has(column)) db.exec(`ALTER TABLE job_cards ADD COLUMN ${column} ${definition}`);
}

// Initial staff accounts are intentionally forced through a password change on
// first sign-in. Administrators can then create, edit, reset or deactivate the
// remaining workshop accounts from the Staff Accounts module.
if (!db.prepare('SELECT COUNT(*) count FROM users').get().count) {
  const starterAccounts = [
    ['Keerthi Perera', 'admin@keerthimotors.lk', 'ADMINISTRATOR', 'Keerthi@2026'],
    ['Nadeesha Silva', 'advisor@keerthimotors.lk', 'SERVICE_ADVISOR', 'Advisor@2026'],
    ['Kasun Perera', 'technician@keerthimotors.lk', 'TECHNICIAN', 'Tech@2026!']
  ];
  db.exec('BEGIN TRANSACTION;');
  try {
    const addUser = db.prepare('INSERT INTO users (full_name, email, role, password_hash, password_salt, active, must_change_password) VALUES (?, ?, ?, ?, ?, 1, 1)');
    const addAudit = db.prepare("INSERT INTO auth_audit (user_id, email, action, details) VALUES (?, ?, 'ACCOUNT_SEEDED', 'Initial protected workshop account created')");
    starterAccounts.forEach(([fullName, email, role, password]) => {
      const credentials = hashPassword(password);
      const id = addUser.run(fullName, normalizeEmail(email), role, credentials.hash, credentials.salt).lastInsertRowid;
      addAudit.run(id, normalizeEmail(email));
    });
    db.exec('COMMIT;');
  } catch (error) {
    db.exec('ROLLBACK;');
    throw error;
  }
}
db.prepare("DELETE FROM auth_sessions WHERE datetime(expires_at) <= datetime('now')").run();

// Repair orphaned nested rows left by older portable-database builds where
// sql.js export reset connection-level foreign-key enforcement after writes.
db.exec('BEGIN TRANSACTION;');
try {
  db.prepare('DELETE FROM vehicle_inspections WHERE job_card_id NOT IN (SELECT id FROM job_cards) OR (customer_id IS NOT NULL AND customer_id NOT IN (SELECT id FROM customers)) OR (vehicle_id IS NOT NULL AND vehicle_id NOT IN (SELECT id FROM vehicles))').run();
  db.prepare('DELETE FROM vehicle_inspection_checks WHERE inspection_id NOT IN (SELECT id FROM vehicle_inspections)').run();
  db.prepare('DELETE FROM vehicle_inspection_tyres WHERE inspection_id NOT IN (SELECT id FROM vehicle_inspections)').run();
  db.prepare('DELETE FROM job_card_repair_items WHERE job_card_id NOT IN (SELECT id FROM job_cards)').run();
  db.prepare('DELETE FROM job_card_parts WHERE job_card_id NOT IN (SELECT id FROM job_cards)').run();
  db.prepare('DELETE FROM job_card_labour WHERE job_card_id NOT IN (SELECT id FROM job_cards)').run();
  db.exec('COMMIT;');
} catch (error) {
  db.exec('ROLLBACK;');
  throw error;
}

db.exec("UPDATE job_cards SET date = COALESCE(date, substr(created_at, 1, 10)), main_complaint = COALESCE(main_complaint, service), grand_total = CASE WHEN grand_total IS NULL OR grand_total = 0 THEN estimate ELSE grand_total END, updated_at = COALESCE(updated_at, created_at)");

function seed(table, sql, rows) {
  const { count } = db.prepare(`SELECT COUNT(*) as count FROM ${table}`).get();
  if (count) return;
  const statement = db.prepare(sql);
  db.exec('BEGIN TRANSACTION;');
  try {
    rows.forEach(row => statement.run(...row));
    db.exec('COMMIT;');
  } catch (error) {
    db.exec('ROLLBACK;');
    throw error;
  }
}

seed('job_cards', `INSERT INTO job_cards
  (job_no, vehicle_reg, vehicle, customer, phone, service, status, technician, bay, estimate, progress)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
  ['JC-2608-041', 'CAB-4281', 'Toyota Axio 2016', 'Nimal Perera', '077 234 8891', 'Full service & brake inspection', 'IN PROGRESS', 'Kasun P.', 'BAY 02', 48500, 68],
  ['JC-2608-040', 'WP CAG-9120', 'Honda Vezel 2018', 'Dinithi Silva', '071 882 1204', 'Hybrid system diagnostics', 'INSPECTION', 'Shan D.', 'BAY 04', 32000, 35],
  ['JC-2608-038', 'CP KX-7732', 'Suzuki Wagon R 2019', 'Ruwan Fernando', '076 440 9980', 'AC repair & coolant flush', 'READY', 'Akila R.', 'BAY 01', 27400, 100],
  ['JC-2608-037', 'NC BI-1048', 'Nissan X-Trail 2015', 'Fathima Rizwan', '075 671 2020', 'Suspension noise diagnosis', 'PENDING', 'Unassigned', 'QUEUE', 18500, 10],
  ['JC-2608-035', 'WP CAQ-3325', 'BMW 320i 2014', 'Harsha Jayasinghe', '077 113 4410', 'Engine tune-up', 'IN PROGRESS', 'Kasun P.', 'BAY 03', 86500, 52],
  ['JC-2608-031', 'SP BAE-8901', 'Kia Sportage 2020', 'Sajini Gamage', '070 229 7834', 'Periodic maintenance', 'DELIVERED', 'Akila R.', 'BAY 01', 41000, 100]
]);

seed('inventory', `INSERT INTO inventory
  (part_no, oem, name, category, compatible, stock, min_stock, cost, price, location)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
  ['KM-OIL-001', '90915-YZZE1', 'Toyota Genuine Oil Filter', 'Filters', 'Toyota Axio, Premio, Allion', 3, 8, 2850, 3900, 'A1-04'],
  ['KM-BRK-014', '04465-0W141', 'Front Brake Pad Set', 'Brake System', 'Toyota Prius ZVW30 / CT200h', 12, 5, 14200, 18500, 'B2-11'],
  ['KM-ENG-022', '22401-ED815', 'NGK Iridium Spark Plug', 'Engine Parts', 'Nissan / Suzuki 1.2L–1.5L', 24, 10, 3200, 4600, 'C1-08'],
  ['KM-AC-008', 'DCP17074', 'AC Compressor Assembly', 'A/C & Cooling', 'Honda Vezel RU3 / Fit GP5', 2, 3, 68500, 82000, 'D3-02'],
  ['KM-FLT-011', '17801-21050', 'Engine Air Filter', 'Filters', 'Toyota Axio NZE141 / Fielder', 4, 8, 3650, 4900, 'A1-06'],
  ['KM-SUS-031', '48510-80576', 'Front Shock Absorber RH', 'Suspension', 'Toyota Aqua NHP10', 7, 3, 24800, 31500, 'E2-03'],
  ['KM-ELE-019', 'S46B24R', 'Hybrid Auxiliary Battery', 'Electrical', 'Toyota Prius / Aqua / Axio', 5, 2, 39200, 47800, 'F1-01'],
  ['KM-BEL-007', '7PK1935', 'Serpentine Drive Belt', 'Engine Parts', 'Honda CR-V / Accord', 2, 5, 7650, 10200, 'C2-05']
]);

seed('grns', `INSERT INTO grns (grn_no, date, supplier, invoice_no, item_count, total, status)
  VALUES (?, ?, ?, ?, ?, ?, ?)`, [
  ['GRN-2608-018', '2026-08-10', 'Lanka Auto Parts (Pvt) Ltd', 'LAP-88421', 14, 284500, 'RECEIVED'],
  ['GRN-2608-017', '2026-08-08', 'Denso Lanka Distributors', 'DL-12904', 8, 176400, 'RECEIVED'],
  ['GRN-2608-016', '2026-08-05', 'Toyota Genuine Parts Hub', 'TGP-67811', 22, 498250, 'RECEIVED'],
  ['GRN-2607-015', '2026-07-29', 'Colombo Motor Traders', 'CMT-44028', 11, 128900, 'VERIFIED'],
  ['GRN-2607-014', '2026-07-22', 'Sakura Filters Ceylon', 'SFC-09281', 36, 219600, 'VERIFIED']
]);

seed('appointments', `INSERT INTO appointments
  (date, time, customer, phone, vehicle, vehicle_reg, service, technician, bay, status)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
  ['2026-08-11', '09:00', 'Nadeesha Weerasinghe', '077 443 9810', 'Toyota Prius 2017', 'WP CBF-2190', 'Hybrid battery health check', 'Shan D.', 'BAY 04', 'ARRIVED'],
  ['2026-08-11', '10:30', 'Chamika Rodrigo', '071 900 2377', 'Honda Grace 2016', 'WP CAY-8492', 'Periodic full service', 'Kasun P.', 'BAY 02', 'CONFIRMED'],
  ['2026-08-11', '13:30', 'Ishara Gunathilake', '076 118 3320', 'Suzuki Swift 2019', 'WP CAD-1047', 'Brake inspection', 'Akila R.', 'BAY 01', 'CONFIRMED'],
  ['2026-08-12', '08:30', 'Mohamed Irfan', '075 830 5510', 'Nissan Leaf 2018', 'WP EV-7214', 'EV diagnostic scan', 'Shan D.', 'BAY 04', 'PENDING'],
  ['2026-08-12', '11:00', 'Tharushi Senanayake', '070 542 1908', 'Toyota Aqua 2015', 'CP CAK-9128', 'AC system service', 'Kasun P.', 'BAY 03', 'CONFIRMED']
]);

seed('service_records', `INSERT INTO service_records
  (date, vehicle_reg, customer, phone, mileage, service, technician, amount, notes)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
  ['2026-07-18', 'CAB-4281', 'Nimal Perera', '077 234 8891', '84,210 km', 'Engine tune-up & oil service', 'Kasun P.', 36500, 'Next service at 89,000 km'],
  ['2026-02-11', 'CAB-4281', 'Nimal Perera', '077 234 8891', '78,940 km', 'Brake pad replacement', 'Akila R.', 28900, 'Front brake pads changed'],
  ['2025-09-24', 'CAB-4281', 'Nimal Perera', '077 234 8891', '71,320 km', 'Periodic full service', 'Kasun P.', 31200, 'All fluids inspected'],
  ['2026-06-07', 'WP CAG-9120', 'Dinithi Silva', '071 882 1204', '62,800 km', 'Hybrid battery fan cleaning', 'Shan D.', 18500, 'Battery modules healthy'],
  ['2026-03-14', 'CP KX-7732', 'Ruwan Fernando', '076 440 9980', '41,200 km', 'A/C gas recharge', 'Akila R.', 12500, 'Leak test passed']
]);

seed('debtors', `INSERT INTO debtors
  (customer, phone, vehicle_reg, invoice_ref, debt_date, original_amount, outstanding, last_payment)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [
  ['Sunil Auto Traders', '077 600 8821', 'WP CBA-7781', 'INV-2607-184', '2026-07-28', 148500, 98500, '2026-08-04'],
  ['Ravindu Construction', '071 882 2201', 'WP KX-4402', 'INV-2607-179', '2026-07-24', 237800, 187800, '2026-07-31'],
  ['M. F. Niyas', '075 229 0038', 'EP CAB-2114', 'INV-2608-011', '2026-08-06', 68400, 68400, null],
  ['Greencab Services', '076 443 1200', 'WP TAXI-108', 'INV-2607-166', '2026-07-16', 315000, 125000, '2026-08-01']
]);

seed('suppliers', `INSERT INTO suppliers (name, contact, phone, category, balance, status)
  VALUES (?, ?, ?, ?, ?, ?)`, [
  ['Lanka Auto Parts (Pvt) Ltd', 'S. Amarasinghe', '011 245 8820', 'Multi-brand parts', 284500, 'ACTIVE'],
  ['Denso Lanka Distributors', 'Malith Fonseka', '077 128 4401', 'Electrical & A/C', 0, 'ACTIVE'],
  ['Toyota Genuine Parts Hub', 'Rashmi Perera', '011 288 1940', 'Toyota genuine parts', 498250, 'ACTIVE'],
  ['Sakura Filters Ceylon', 'I. Haniffa', '076 900 2271', 'Filters & lubricants', 0, 'ACTIVE']
]);

// Link legacy seeded job cards to normalized customer and vehicle records.
const unlinkedJobs = db.prepare('SELECT * FROM job_cards WHERE customer_id IS NULL OR vehicle_id IS NULL').all();
if (unlinkedJobs.length) {
  db.exec('BEGIN TRANSACTION;');
  try {
    unlinkedJobs.forEach(job => {
      let customer = job.phone ? db.prepare('SELECT * FROM customers WHERE phone = ? LIMIT 1').get(job.phone) : null;
      if (!customer) {
        const customerId = db.prepare('INSERT INTO customers (name, phone, address) VALUES (?, ?, ?)').run(job.customer, job.phone || '', job.address || '').lastInsertRowid;
        customer = { id: customerId };
      }
      let vehicle = db.prepare('SELECT * FROM vehicles WHERE registration_no = ?').get(job.vehicle_reg);
      if (!vehicle) {
        const tokens = String(job.vehicle || '').split(' ');
        const possibleYear = tokens.at(-1);
        const parsedYear = /^\d{4}$/.test(possibleYear) ? possibleYear : '';
        const parsedMake = tokens[0] || '';
        const parsedModel = tokens.slice(1, parsedYear ? -1 : undefined).join(' ');
        const vehicleId = db.prepare('INSERT INTO vehicles (customer_id, registration_no, make, model, year, vin, engine_no, mileage, fuel_level) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(customer.id, job.vehicle_reg, parsedMake, parsedModel, parsedYear, '', '', '', '').lastInsertRowid;
        vehicle = { id: vehicleId, make: parsedMake, model: parsedModel, year: parsedYear };
      }
      db.prepare('UPDATE job_cards SET customer_id=?, vehicle_id=?, address=COALESCE(address, ?), vehicle_make=COALESCE(vehicle_make, ?), vehicle_model=COALESCE(vehicle_model, ?), vehicle_year=COALESCE(vehicle_year, ?) WHERE id=?')
        .run(customer.id, vehicle.id, '', vehicle.make || String(job.vehicle).split(' ')[0] || '', vehicle.model || '', vehicle.year || '', job.id);
    });
    db.exec('COMMIT;');
  } catch (error) {
    db.exec('ROLLBACK;');
    throw error;
  }
}

// Keep denormalized printable vehicle fields complete for records migrated by earlier releases.
db.exec(`
  UPDATE job_cards
  SET vehicle_make = CASE WHEN TRIM(COALESCE(vehicle_make, '')) = '' THEN COALESCE((SELECT make FROM vehicles WHERE vehicles.id = job_cards.vehicle_id), '') ELSE vehicle_make END,
      vehicle_model = CASE WHEN TRIM(COALESCE(vehicle_model, '')) = '' THEN COALESCE((SELECT model FROM vehicles WHERE vehicles.id = job_cards.vehicle_id), '') ELSE vehicle_model END,
      vehicle_year = CASE WHEN TRIM(COALESCE(vehicle_year, '')) = '' THEN COALESCE((SELECT year FROM vehicles WHERE vehicles.id = job_cards.vehicle_id), '') ELSE vehicle_year END,
      vin = CASE WHEN TRIM(COALESCE(vin, '')) = '' THEN COALESCE((SELECT vin FROM vehicles WHERE vehicles.id = job_cards.vehicle_id), '') ELSE vin END,
      engine_no = CASE WHEN TRIM(COALESCE(engine_no, '')) = '' THEN COALESCE((SELECT engine_no FROM vehicles WHERE vehicles.id = job_cards.vehicle_id), '') ELSE engine_no END,
      mileage = CASE WHEN TRIM(COALESCE(mileage, '')) = '' THEN COALESCE((SELECT mileage FROM vehicles WHERE vehicles.id = job_cards.vehicle_id), '') ELSE mileage END,
      fuel_level = CASE WHEN TRIM(COALESCE(fuel_level, '')) = '' THEN COALESCE((SELECT fuel_level FROM vehicles WHERE vehicles.id = job_cards.vehicle_id), '') ELSE fuel_level END
  WHERE vehicle_id IS NOT NULL;
`);

if (!db.prepare('SELECT COUNT(*) count FROM job_card_repair_items').get().count) {
  const jobs = db.prepare('SELECT id, service FROM job_cards').all();
  db.exec('BEGIN TRANSACTION;');
  try {
    const addRepair = db.prepare('INSERT INTO job_card_repair_items (job_card_id, description, quantity, labour_cost, parts_cost, total) VALUES (?, ?, 1, 0, 0, 0)');
    jobs.forEach(job => addRepair.run(job.id, job.service));
    const featured = db.prepare("SELECT id FROM job_cards WHERE job_no='JC-2608-041'").get();
    if (featured) {
      db.prepare('INSERT INTO job_card_parts (job_card_id, part_name, part_no, quantity, unit_price, total) VALUES (?, ?, ?, ?, ?, ?)').run(featured.id, 'Engine Oil 5W-30', 'KM-OIL-530', 1, 13500, 13500);
      db.prepare('INSERT INTO job_card_parts (job_card_id, part_name, part_no, quantity, unit_price, total) VALUES (?, ?, ?, ?, ?, ?)').run(featured.id, 'Toyota Genuine Oil Filter', 'KM-OIL-001', 1, 3900, 3900);
      db.prepare('INSERT INTO job_card_labour (job_card_id, mechanic_name, work_description, hours, labour_rate, total) VALUES (?, ?, ?, ?, ?, ?)').run(featured.id, 'Kasun P.', 'Full service and brake inspection', 3, 4500, 13500);
      db.prepare('UPDATE job_cards SET parts_total=17400, labour_total=13500, other_charges=17600, grand_total=48500 WHERE id=?').run(featured.id);
    }
    db.exec('COMMIT;');
  } catch (error) {
    db.exec('ROLLBACK;');
    throw error;
  }
}

// Seed connected technical inspection records for existing installations.
if (!db.prepare('SELECT COUNT(*) count FROM vehicle_inspections').get().count) {
  const categories = {
    EXTERIOR: ['Front Bumper', 'Rear Bumper', 'Bonnet', 'Doors', 'Windows', 'Mirrors', 'Headlights', 'Tail Lights', 'Wipers', 'Body Paint'],
    ENGINE: ['Engine Oil', 'Coolant', 'Brake Fluid', 'Transmission Oil', 'Battery', 'Engine Belts', 'Radiator', 'Engine', 'Transmission'],
    BRAKE_SUSPENSION: ['Front Brake', 'Rear Brake', 'Brake Pads', 'Brake Discs/Drums', 'Hand Brake', 'Shock Absorbers', 'Suspension', 'Steering', 'Wheel Alignment'],
    ELECTRICAL: ['Battery', 'Alternator', 'Starter Motor', 'Horn', 'Headlights', 'Brake Lights', 'Indicators', 'Interior Lights', 'Power Windows', 'AC System', 'Dashboard Warning Lights'],
    INTERIOR: ['Seats', 'Dashboard', 'Steering Wheel', 'Seat Belts', 'Air Conditioning', 'Audio System', 'Floor/Carpet', 'Interior Lights'],
    DAMAGE: ['Front', 'Rear', 'Left Side', 'Right Side', 'Roof', 'Interior']
  };
  const tyres = ['Front Left', 'Front Right', 'Rear Left', 'Rear Right', 'Spare Tyre'];
  const sourceJobs = db.prepare(`SELECT id, job_no, customer_id, vehicle_id, date, vehicle_reg, customer,
    vehicle_make, vehicle_model, mileage, technician, status FROM job_cards ORDER BY id LIMIT 4`).all();
  const inspectionSeeds = [
    { no: 'INS-2608-031', type: 'INITIAL', status: 'COMPLETED', overall: 'AVERAGE', mechanic: 'Kasun P.', recommendations: 'Replace front brake pads\nPerform wheel alignment', issues: { 'Brake Pads': 'NEEDS ATTENTION', 'Wheel Alignment': 'NEEDS ATTENTION', 'Front Bumper': 'DAMAGED', 'Battery': 'NEEDS ATTENTION' } },
    { no: 'INS-2608-030', type: 'INITIAL', status: 'IN PROGRESS', overall: 'AVERAGE', mechanic: 'Shan D.', recommendations: 'Complete hybrid battery diagnostic scan', issues: { 'Battery': 'NEEDS ATTENTION', 'Dashboard Warning Lights': 'NEEDS ATTENTION' } },
    { no: 'INS-2608-029', type: 'FINAL', status: 'COMPLETED', overall: 'GOOD', mechanic: 'Akila R.', recommendations: '', issues: {} },
    { no: 'INS-2608-028', type: 'INITIAL', status: 'PENDING', overall: 'AVERAGE', mechanic: 'Unassigned', recommendations: '', issues: {} }
  ];
  db.exec('BEGIN TRANSACTION;');
  try {
    const addInspection = db.prepare(`INSERT INTO vehicle_inspections
      (inspection_no, job_card_id, customer_id, vehicle_id, inspection_type, inspection_date, vehicle_reg, customer_name, vehicle_make, vehicle_model, mileage, mechanic_name, status, overall_condition, recommended_repairs, additional_remarks, accessories_json, customer_approval, mechanic_signature, customer_signature, issue_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const addCheck = db.prepare('INSERT INTO vehicle_inspection_checks (inspection_id, category, item_name, condition, remarks, sort_order) VALUES (?, ?, ?, ?, ?, ?)');
    const addTyre = db.prepare('INSERT INTO vehicle_inspection_tyres (inspection_id, position, condition, tread_depth, pressure, remarks, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)');
    sourceJobs.forEach((job, index) => {
      const seedData = inspectionSeeds[index];
      if (!seedData) return;
      const checked = seedData.status !== 'PENDING';
      const issueCount = Object.values(categories).flat().filter(item => seedData.issues[item]).length + (checked && index === 0 ? 1 : 0);
      const inspectionId = addInspection.run(seedData.no, job.id, job.customer_id, job.vehicle_id, seedData.type, job.date || '2026-08-11', job.vehicle_reg, job.customer, job.vehicle_make || '', job.vehicle_model || '', job.mileage || '', seedData.mechanic || job.technician, seedData.status, seedData.overall, seedData.recommendations, checked ? 'Digital multi-point vehicle inspection completed.' : '', JSON.stringify({ spare_wheel: true, jack: true, wheel_spanner: true, tool_kit: false, floor_mats: true, other: '' }), seedData.type === 'FINAL' ? 1 : 0, seedData.mechanic, seedData.type === 'FINAL' ? job.customer : '', issueCount).lastInsertRowid;
      Object.entries(categories).forEach(([category, items]) => items.forEach((item, sortOrder) => {
        const fallback = category === 'DAMAGE' ? 'NONE' : 'GOOD';
        addCheck.run(inspectionId, category, item, checked ? (seedData.issues[item] || fallback) : 'NOT CHECKED', seedData.issues[item] ? 'Review during service' : '', sortOrder);
      }));
      tyres.forEach((position, sortOrder) => addTyre.run(inspectionId, position, checked ? (position === 'Front Left' && index === 0 ? 'WARNING' : 'GOOD') : 'NOT CHECKED', checked ? (position === 'Spare Tyre' ? '5.0' : '4.5') : '', checked ? '32' : '', '', sortOrder));
    });
    db.exec('COMMIT;');
  } catch (error) {
    db.exec('ROLLBACK;');
    throw error;
  }
}

export default db;
