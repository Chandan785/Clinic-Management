# Clinic Management API

A RESTful backend API for managing clinic workflows built with **Node.js 20+**, **Express.js**, **MySQL (`mysql2`)**, and **Multer**.

Patients can maintain their health profile, search doctors by specialization, request appointments, upload/manage medical reports, and read doctor notes. Doctors can manage their appointment requests, view patient health profiles and medical reports **only** when they have an `ACCEPTED` or `COMPLETED` appointment with that patient, and write consultation notes required before marking an appointment `COMPLETED`.

---

## Tech Stack

- **Runtime**: Node.js 20+
- **Framework**: Express.js 4
- **Database**: MySQL 8.0+ / MariaDB 10.6+ (`mysql2/promise` with parameterized queries & transactions)
- **File Uploads**: Multer (single file, max 5 MB, PDF / JPG / JPEG / PNG + magic-byte validation)
- **Authentication**: JWT (`jsonwebtoken`) + `bcryptjs` password hashing
- **Validation**: `zod`
- **Email Notifications**: `nodemailer` (SMTP; failures never roll back database changes)
- **Testing**: Built-in `node:test` + `supertest`

---

## Project Structure

```text
clinic-management-api/
├── migrations/
│   └── 001_initial_schema.sql      # MySQL relational schema
├── docs/
│   ├── API.md                      # Detailed endpoint docs with curl examples
│   └── openapi.yaml                # OpenAPI 3.0 specification
├── src/
│   ├── config/
│   │   ├── env.js                  # Environment config loader & validator
│   │   └── database.js             # MySQL pool & transaction helper
│   ├── db/
│   │   ├── migrate.js              # Ordered migration runner (tracks schema_migrations)
│   │   └── seed.js                 # Optional sample doctors & patients
│   ├── middleware/
│   │   ├── auth.js                 # JWT auth & role authorization
│   │   ├── errorHandler.js         # Centralized error & Multer error handler
│   │   ├── upload.js               # Multer storage, MIME/ext filter & size limits
│   │   └── validate.js             # Zod request validation middleware
│   ├── modules/
│   │   ├── auth/                   # Register, login, current user
│   │   ├── doctors/                # Public doctor directory & specialization search
│   │   ├── patients/               # Patient health profile & doctor access control
│   │   ├── appointments/           # Request, list, accept/reject/complete state machine
│   │   ├── reports/                # Upload, list, download, delete medical reports
│   │   └── notes/                  # Doctor notes & completion precondition
│   ├── services/
│   │   └── emailService.js         # Non-fatal SMTP email notifier
│   ├── utils/                      # AppError, asyncHandler, fileValidation, pagination
│   ├── app.js                      # Express app factory (supports DI for testing)
│   └── server.js                   # Server entrypoint with graceful shutdown
├── public/
│   ├── index.html                  # Simple web frontend shell
│   ├── styles.css                  # Responsive UI styles
│   └── app.js                      # Vanilla JS frontend client
├── tests/
│   ├── helpers/inMemoryDb.js       # In-memory mysql2-compatible test double
│   └── api.test.js                 # End-to-end HTTP integration tests
├── uploads/                        # Local report storage (gitignored)
├── .env.example
└── package.json
```

---

## Prerequisites

- **Node.js** `>= 20.0.0`
- **MySQL** `>= 8.0` (or MariaDB `>= 10.6`)

---

## Setup Instructions

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**
   ```bash
   cp .env.example .env
   ```
   Edit `.env` with your MySQL credentials, a strong `JWT_SECRET` (at least 32 characters in production), and optional SMTP settings for email notifications.

   > **Note on Email**: Set `EMAIL_ENABLED=false` during local development to skip real SMTP connections. When `EMAIL_ENABLED=true`, email failures are caught and logged so they **never** undo or fail a successful appointment request or status update.

3. **Run database migrations**
   This creates the database (if it doesn't exist), creates `schema_migrations`, and applies all pending SQL files in `migrations/`.
   ```bash
   npm run migrate
   ```

4. **(Optional) Seed sample data**
   Creates sample doctors (Cardiology, Dermatology, Neurology) and patients. All seeded accounts use password `Password123!`.
   ```bash
   npm run seed
   ```

5. **Start the server**
   ```bash
   # Development (auto-reload with node --watch)
   npm run dev

   # Production
   npm start
   ```

   Verify it is running:
   ```bash
   curl http://localhost:3000/health
   ```

   Open the built-in web frontend in your browser at:
   ```text
   http://localhost:3000
   ```
   The frontend supports signing in / registering as a Patient or Doctor, searching doctors by specialization, booking and managing appointments, viewing authorized patient health profiles & reports, uploading/downloading/deleting medical reports, and managing doctor notes.

---

## Running Tests

Run the automated test suite (uses Node's built-in test runner with an in-memory DB double and temporary upload directory—no running MySQL server required):

```bash
npm test
```

The test suite verifies:
- Registration (role-specific specialization rule), duplicate emails, login, JWT auth
- Doctor specialization search
- Patient health profile CRUD and strict doctor access enforcement (`403` before `ACCEPTED`, `200` on `ACCEPTED`/`COMPLETED`)
- Appointment lifecycle (`REQUESTED → ACCEPTED | REJECTED`, `ACCEPTED → COMPLETED`) and invalid transition protection (`409`)
- Email notifications on request, accept, and reject — including verifying that SMTP failures do **not** roll back DB state
- Medical report uploads (PDF/JPG/PNG only, max 5 MB, single file, title required, magic-byte content check, orphan cleanup on failure), authorized downloads, and full DB + disk deletion
- Doctor notes permissions (patients cannot edit/delete) and completion precondition (notes required before `COMPLETED`; last note cannot be deleted on a `COMPLETED` appointment)

---

## Security & Design Highlights

- **Parameterized SQL everywhere** to prevent SQL injection, plus escaped `LIKE` wildcards in specialization search.
- **Transactional updates & row locking (`FOR UPDATE`)** on appointment status transitions to prevent race conditions.
- **Strict authorization**:
  - Patients can only view/edit their own profile, list their own appointments, and upload/download/delete their own reports.
  - Doctors can only view a patient's profile and reports if they have at least one `ACCEPTED` or `COMPLETED` appointment with that patient.
  - Patients cannot change appointment statuses or add/edit/delete doctor notes.
- **Safe file handling**:
  - Random UUID filenames on disk (never trusts client filenames).
  - Validates MIME type, file extension, **and** binary magic bytes (`%PDF-`, JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`).
  - Deletes uploaded files immediately if validation or DB insertion fails.
  - Path traversal guard + `Content-Disposition: attachment` + `X-Content-Type-Options: nosniff` on download.
- **Non-fatal emails**: Notifications are sent **after** database transactions commit and wrapped in `try/catch`.

---

## API Documentation

- Human-readable reference with request/response examples: [`docs/API.md`](./docs/API.md)
- OpenAPI 3.0 specification: [`docs/openapi.yaml`](./docs/openapi.yaml)
