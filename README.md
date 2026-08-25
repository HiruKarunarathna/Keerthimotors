# Keerthi Motors — Auto Care OS

A bilingual (English / Sinhala) garage management application for **KEERTHI MOTORS**, with a clear white operational workspace and a strongly branded navy-blue sidebar.

## Stack

- **Frontend:** React + Vite + React Router + Lucide icons
- **Backend:** Node.js + Express
- **Database:** SQLite via `sql.js` (portable WebAssembly build; no native compilation required)
- **Architecture:** MERN-style React/Express/Node application, with SQLite replacing MongoDB as requested
- **Windows compatibility:** No Visual Studio, C++ workload, Python, or `node-gyp` setup is required

## Included modules

Dashboard, Job Cards, Repair & Services, Service Appointments, Vehicle Service History, Inspections, Estimations, Invoicing, Point of Sale, Sales History, Stock, Spoil/Damage, Purchases/GRN, Suppliers, Banking & Cash, Customers, Customer Credit/Debt, Accounting, Reports, Staff Accounts, Settings, and subscription management.

Core actions—including creating job cards, appointments, service records, customer/vehicle profiles, inventory parts and GRNs, plus collecting debt payments—are connected to the SQLite API.

## Comprehensive Job Card workflow

The Job Card is the workshop's main operational record and follows this connected flow:

**Customer → Vehicle → Complaint → Inspection → Repair/Service → Parts → Labour → Invoice → Payment**

It stores ten bilingual sections, repeatable repair/parts/labour lines, automatic totals, workflow and payment states, approvals/signatures, and handover details. Every complete card has a printable A4 work sheet, CSV list export, and a direct transition to invoicing. Customer and vehicle profiles created by Job Cards are normalized in SQLite and appear in the persistent Customer Management directory.

Vehicle entry uses connected **Make → Model** selectors shared by Job Cards, customer profiles, and quotations. The catalogue includes 20 makes and 157 supplied models across Toyota, Honda, Nissan, Suzuki, Mitsubishi, Mazda, Hyundai, Kia, Ford, Volkswagen, BMW, Mercedes-Benz, Audi, Land Rover, Subaru, Peugeot, Renault, MG, Tesla, and Volvo. Choosing a different make clears the prior model to prevent invalid combinations; inspections inherit the validated make/model from their Job Card.

## Vehicle Inspection workflow

The persistent inspection register is connected directly to Job Cards and implements the complete quality-control flow:

**Job Card → Vehicle Inspection → Inspection Results → Recommended Repairs → Customer Approval → Repair/Service → Final Inspection → Invoice**

Each initial or final inspection contains nine bilingual sections: vehicle information; exterior; engine and mechanical; brakes and suspension; five-position tyre measurements; electrical; interior; existing damage and accessories; and the final summary, recommendations, signatures, and approval. Conditions and remarks are stored as normalized SQLite rows, tyre tread depth and pressure are retained separately, findings are counted automatically, and approved repair recommendations are synchronized into the linked Job Card. A completed final inspection advances the workshop record to ready-for-invoice status. The register supports search, status filtering, CSV export, editing, workflow updates, responsive mobile use, and a deliberately paginated four-page A4 inspection report. The PDF includes all 53 checklist rows, all five tyre positions, recorded results (including `NOT CHECKED`), linked customer/vehicle/Job Card details, accessories, recommendations, remarks, signatures, approval, continuation headers, and the official footer.

## Secure staff sign-in

All workshop pages and business APIs require an email/password staff session. Passwords are salted and hashed with Node's built-in `scrypt`; the browser receives only an opaque random token in an HTTP-only, SameSite cookie, while SQLite stores only its SHA-256 hash. Sessions expire after 12 hours and are revoked on logout, account deactivation, or an administrator password reset. Repeated failed logins are rate-limited and security events are retained in the audit register.

Three permission levels are included:

| Role | Access |
| --- | --- |
| **Administrator** | All workshop, customer, inventory, billing, finance, settings, security-audit, and Staff Accounts functions |
| **Service Advisor** | Workshop, customer, estimation, billing, inventory, purchasing, and reporting functions; no account administration |
| **Technician** | Operational dashboard, Job Cards, Repair & Services, Inspections, parts stock, and supplier information; no customer, billing, finance, or account administration |

The database is initially seeded with these protected accounts:

| Role | Email | Temporary password |
| --- | --- | --- |
| Administrator | `admin@keerthimotors.lk` | `Keerthi@2026` |
| Service Advisor | `advisor@keerthimotors.lk` | `Advisor@2026` |
| Technician | `technician@keerthimotors.lk` | `Tech@2026!` |

Each user is forced to create a new private password at first sign-in. Do not continue using or distribute the documented temporary passwords in a live installation. An Administrator can create and edit staff, change roles, reset passwords, activate/deactivate access, and review recent authentication activity from **Staff Accounts / කාර්ය මණ්ඩල ගිණුම්**.

## Run locally

```bash
npm ci
npm start
```

`npm start` automatically creates a fresh production build before launching the server, which prevents missing or stale page assets. Open `http://localhost:3001`.

For development with hot reload:

```bash
npm run dev
```

Open the exact **Local** URL printed by Vite: `http://localhost:5175`. Development deliberately runs its API on port **3010**, while `npm start` continues to use port **3001**. This prevents an older server left on port 3001 from silently receiving development login requests.

If login reports that the API cannot be reached or found, close other Keerthi Motors terminals, press `Ctrl+C` in the current terminal, run `npm run dev` again, and use the newly printed Local URL. Do not open `index.html` directly or use a separate Live Server extension.

The SQLite database is created and seeded automatically at `server/keerthi-motors.sqlite`.

## Windows installation recovery

If an older copy previously failed while installing `better-sqlite3`, open PowerShell in the updated project folder and remove the incomplete dependency directory before reinstalling:

```powershell
Remove-Item -Recurse -Force node_modules -ErrorAction SilentlyContinue
npm cache verify
npm ci
npm start
```

The updated project no longer depends on `better-sqlite3`, so Node.js 24 on Windows does not need to compile a native C++ addon.
