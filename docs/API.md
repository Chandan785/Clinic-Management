# Clinic Management API Documentation

Base URL: `http://localhost:3000`

All endpoints return JSON (except `GET /api/reports/:id/download`, which streams the file binary).

## Authentication

Protected endpoints require a JWT Bearer token:

```http
Authorization: Bearer <token>
```

## Standard Error Format

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Validation failed.",
    "details": [
      { "path": "specialization", "message": "Specialization is required when registering as a DOCTOR." }
    ]
  }
}
```

Common HTTP status codes:
- `400` — Validation error, missing file/title, invalid file type/content
- `401` — Missing, invalid, or expired token / wrong credentials
- `403` — Role or ownership access denied
- `404` — Resource not found
- `409` — Conflict (duplicate email, invalid appointment status transition, completing without doctor notes)
- `413` — Uploaded file exceeds 5 MB

---

## 1. Health Check

### `GET /health`
Returns service status.

**Response `200`**
```json
{
  "status": "ok",
  "service": "clinic-management-api",
  "timestamp": "2026-12-30T14:30:00.000Z"
}
```

---

## 2. Authentication

### `POST /api/auth/register`
Register a `PATIENT` or `DOCTOR`. `specialization` is **required** for `DOCTOR`.

**Request Body (Doctor)**
```json
{
  "name": "Dr. Priya Sharma",
  "email": "priya.sharma@clinic.local",
  "password": "Password123!",
  "role": "DOCTOR",
  "specialization": "Cardiology"
}
```

**Request Body (Patient)**
```json
{
  "name": "Aarav Patel",
  "email": "aarav.patel@clinic.local",
  "password": "Password123!",
  "role": "PATIENT"
}
```

**Response `201`**
```json
{
  "user": {
    "id": 1,
    "name": "Dr. Priya Sharma",
    "email": "priya.sharma@clinic.local",
    "role": "DOCTOR",
    "specialization": "Cardiology"
  },
  "token": "<jwt>"
}
```

---

### `POST /api/auth/login`
Verify email & password and issue a JWT.

**Request Body**
```json
{
  "email": "aarav.patel@clinic.local",
  "password": "Password123!"
}
```

**Response `200`**
```json
{
  "user": {
    "id": 2,
    "name": "Aarav Patel",
    "email": "aarav.patel@clinic.local",
    "role": "PATIENT"
  },
  "token": "<jwt>"
}
```

---

### `GET /api/auth/me`
*(Auth required)* Returns the currently authenticated user.

---

## 3. Doctors Directory

### `GET /api/doctors`
Search doctors by specialization (case-insensitive partial match).

**Query Parameters**
- `specialization` *(optional)*: e.g. `cardio`
- `page` *(optional, default `1`)*
- `limit` *(optional, default `20`, max `100`)*

**Example**
```bash
curl "http://localhost:3000/api/doctors?specialization=cardio&page=1&limit=20"
```

**Response `200`**
```json
{
  "data": [
    {
      "id": 1,
      "name": "Dr. Priya Sharma",
      "specialization": "Cardiology"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

### `GET /api/doctors/:id`
Returns public profile (`id`, `name`, `specialization`) for a single doctor.

---

## 4. Patient Health Profiles

### `GET /api/patients/me/profile`
*(Auth: `PATIENT`)* View own health profile.

### `PUT /api/patients/me/profile`
*(Auth: `PATIENT`)* Replace own health profile (`dateOfBirth`, `bloodGroup`, `allergies`; omitted fields become `null`).

### `PATCH /api/patients/me/profile`
*(Auth: `PATIENT`)* Partially update one or more fields (`dateOfBirth`, `bloodGroup`, `allergies`).

**Valid values**
- `dateOfBirth`: `YYYY-MM-DD` (valid calendar date, not in the future) or `null`
- `bloodGroup`: `A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-`, or `null`
- `allergies`: string up to 2000 chars or `null`

**Request Body**
```json
{
  "dateOfBirth": "1994-05-14",
  "bloodGroup": "O+",
  "allergies": "Penicillin"
}
```

**Response `200`**
```json
{
  "data": {
    "id": 2,
    "name": "Aarav Patel",
    "email": "aarav.patel@clinic.local",
    "dateOfBirth": "1994-05-14",
    "bloodGroup": "O+",
    "allergies": "Penicillin",
    "updatedAt": "2026-12-30T14:35:00.000Z"
  }
}
```

### `GET /api/patients/:patientId/profile`
*(Auth required)*
- A `PATIENT` can view **only** their own profile (`403` otherwise).
- A `DOCTOR` can view a patient's profile **only** if they have at least one `ACCEPTED` or `COMPLETED` appointment with that patient (`403` otherwise).

---

## 5. Appointments

Valid statuses: `REQUESTED`, `ACCEPTED`, `REJECTED`, `COMPLETED`.

Allowed transitions (assigned **DOCTOR** only; patients always receive `403`):
- `REQUESTED` → `ACCEPTED` (triggers email to patient)
- `REQUESTED` → `REJECTED` (triggers email to patient)
- `ACCEPTED` → `COMPLETED` (requires at least one doctor note on the appointment)

### `POST /api/appointments`
*(Auth: `PATIENT`)* Request an appointment with a doctor. Sends an email notification to the doctor after saving.

**Request Body**
```json
{
  "doctorId": 1,
  "appointmentDate": "2027-02-15T10:30:00.000Z",
  "reason": "Annual cardiology checkup"
}
```

**Response `201`**
```json
{
  "data": {
    "id": 10,
    "patientId": 2,
    "patientName": "Aarav Patel",
    "doctorId": 1,
    "doctorName": "Dr. Priya Sharma",
    "doctorSpecialization": "Cardiology",
    "appointmentDate": "2027-02-15 10:30:00",
    "reason": "Annual cardiology checkup",
    "status": "REQUESTED",
    "createdAt": "2026-12-30T14:40:00.000Z",
    "updatedAt": "2026-12-30T14:40:00.000Z"
  },
  "notification": {
    "sent": false,
    "skipped": true,
    "reason": "EMAIL_DISABLED"
  }
}
```

> Email failures return `{ "sent": false, "error": "..." }` and **never** fail the request or undo the appointment creation/status update.

### `GET /api/appointments`
*(Auth: `PATIENT` or `DOCTOR`)* List appointments belonging to the authenticated user.

**Query Parameters**
- `status` *(optional)*: `REQUESTED` | `ACCEPTED` | `REJECTED` | `COMPLETED`
- `page` *(optional, default `1`)*
- `limit` *(optional, default `20`, max `100`)*

### `GET /api/appointments/:id`
*(Auth: owning `PATIENT` or assigned `DOCTOR`)* View a single appointment (includes `noteCount`).

### `PATCH /api/appointments/:id/status`
*(Auth: assigned `DOCTOR` only)* Transition appointment status.

**Request Body**
```json
{
  "status": "ACCEPTED"
}
```

---

## 6. Medical Reports

Constraints:
- One file per upload, form field name: `file`
- Required form text field: `title` (2–200 chars)
- Allowed formats: **PDF** (`application/pdf`, `.pdf`), **JPG/JPEG** (`image/jpeg`, `.jpg`/`.jpeg`), **PNG** (`image/png`, `.png`)
- Binary magic-byte header verified after upload
- Maximum file size: **5 MB** (`5242880` bytes)

### `POST /api/reports`
*(Auth: `PATIENT`)* Upload a medical report (`multipart/form-data`).

```bash
curl -X POST http://localhost:3000/api/reports \
  -H "Authorization: Bearer <patient_token>" \
  -F "title=Annual Blood Panel" \
  -F "file=@./blood-panel.pdf;type=application/pdf"
```

**Response `201`**
```json
{
  "data": {
    "id": 5,
    "patientId": 2,
    "title": "Annual Blood Panel",
    "originalName": "blood-panel.pdf",
    "mimeType": "application/pdf",
    "fileSize": 182400,
    "createdAt": "2026-12-30T14:42:00.000Z"
  }
}
```

### `GET /api/reports`
*(Auth: `PATIENT`)* List the authenticated patient's reports.

### `GET /api/patients/:patientId/reports`
*(Auth required)* List a patient's reports.
- Patients can only list their own reports.
- Doctors can only list reports for patients with whom they have an `ACCEPTED` or `COMPLETED` appointment.

### `GET /api/reports/:id/download`
*(Auth: owning `PATIENT` or authorized `DOCTOR`)* Downloads the stored file as an attachment (`X-Content-Type-Options: nosniff`).

### `DELETE /api/reports/:id`
*(Auth: owning `PATIENT` only)* Deletes the report record from MySQL and removes the stored file from disk.

---

## 7. Doctor Notes

Patients can **read** notes for their own appointments, but **cannot** add, edit, or delete them (`403 Forbidden`). An appointment can only be marked `COMPLETED` once the assigned doctor has added at least one note.

### `POST /api/appointments/:appointmentId/notes`
*(Auth: assigned `DOCTOR` only; appointment must be `ACCEPTED` or `COMPLETED`)*

**Request Body**
```json
{
  "content": "Blood pressure 120/80. Continue current medication and follow up in 6 months."
}
```

**Response `201`**
```json
{
  "data": {
    "id": 1,
    "appointmentId": 10,
    "doctorId": 1,
    "doctorName": "Dr. Priya Sharma",
    "content": "Blood pressure 120/80. Continue current medication and follow up in 6 months.",
    "createdAt": "2026-12-30T14:45:00.000Z",
    "updatedAt": "2026-12-30T14:45:00.000Z"
  }
}
```

### `GET /api/appointments/:appointmentId/notes`
*(Auth: owning `PATIENT` or assigned `DOCTOR`)* List all notes for an appointment.

### `PATCH /api/appointments/:appointmentId/notes/:noteId` (alias: `PUT`)
*(Auth: authoring `DOCTOR` only; `PATIENT` receives `403`)* Update note content.

### `DELETE /api/appointments/:appointmentId/notes/:noteId`
*(Auth: authoring `DOCTOR` only; `PATIENT` receives `403`)* Delete a note. Returns `409` if attempting to delete the only note on a `COMPLETED` appointment.
