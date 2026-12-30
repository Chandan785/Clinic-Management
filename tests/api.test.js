const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');

const { createApp } = require('../src/app');
const { createEmailService } = require('../src/services/emailService');
const { createInMemoryDb } = require('./helpers/inMemoryDb');

const TEST_UPLOAD_DIR = path.resolve(__dirname, '.tmp-uploads');
const FUTURE_DATE_1 = '2030-06-15T10:00:00.000Z';
const FUTURE_DATE_2 = '2030-06-16T14:30:00.000Z';
const FUTURE_DATE_3 = '2030-06-17T09:00:00.000Z';

// Minimal valid file byte sequences
const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const VALID_JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

function createTestContext({ failEmails = false } = {}) {
  const sentEmails = [];
  const transporter = {
    async sendMail(mail) {
      if (failEmails) {
        throw new Error('SMTP connection refused');
      }
      sentEmails.push(mail);
      return { messageId: `mock-${sentEmails.length}` };
    },
  };

  const config = {
    nodeEnv: 'test',
    port: 0,
    corsOrigin: '*',
    jwt: {
      secret: 'test-secret-key-at-least-32-characters-long',
      expiresIn: '1h',
    },
    bcryptRounds: 4,
    upload: {
      dir: TEST_UPLOAD_DIR,
      maxFileSizeBytes: 5 * 1024 * 1024,
    },
    email: {
      enabled: true,
      from: 'clinic@test.local',
    },
  };

  const db = createInMemoryDb();
  const emailService = createEmailService(config.email, transporter);
  const app = createApp({ config, db, emailService, uploadDir: TEST_UPLOAD_DIR });

  return { app, db, sentEmails };
}

describe('Clinic Management API', () => {
  before(() => {
    fs.rmSync(TEST_UPLOAD_DIR, { recursive: true, force: true });
    fs.mkdirSync(TEST_UPLOAD_DIR, { recursive: true });
  });

  after(() => {
    fs.rmSync(TEST_UPLOAD_DIR, { recursive: true, force: true });
  });

  it('responds with ok on GET /health', async () => {
    const { app } = createTestContext();
    const res = await request(app).get('/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
  });

  it('handles registration, validation, duplicate emails, and login', async () => {
    const { app } = createTestContext();

    // Doctor without specialization fails
    const badDoctor = await request(app).post('/api/auth/register').send({
      name: 'Dr. Missing Spec',
      email: 'nospec@test.local',
      password: 'Password123!',
      role: 'DOCTOR',
    });
    assert.equal(badDoctor.status, 400);

    // Doctor with specialization succeeds
    const doctorRes = await request(app).post('/api/auth/register').send({
      name: 'Dr. Priya Sharma',
      email: 'priya@test.local',
      password: 'Password123!',
      role: 'DOCTOR',
      specialization: 'Cardiology',
    });
    assert.equal(doctorRes.status, 201);
    assert.equal(doctorRes.body.user.role, 'DOCTOR');
    assert.equal(doctorRes.body.user.specialization, 'Cardiology');
    assert.equal(doctorRes.body.user.password_hash, undefined);
    assert.ok(doctorRes.body.token);

    // Duplicate email returns 409
    const dupRes = await request(app).post('/api/auth/register').send({
      name: 'Duplicate',
      email: 'PRIYA@test.local',
      password: 'Password123!',
      role: 'PATIENT',
    });
    assert.equal(dupRes.status, 409);

    // Register patient succeeds without specialization
    const patientRes = await request(app).post('/api/auth/register').send({
      name: 'Aarav Patel',
      email: 'aarav@test.local',
      password: 'Password123!',
      role: 'PATIENT',
    });
    assert.equal(patientRes.status, 201);
    assert.equal(patientRes.body.user.role, 'PATIENT');

    // Wrong password returns 401
    const badLogin = await request(app).post('/api/auth/login').send({
      email: 'aarav@test.local',
      password: 'WrongPassword',
    });
    assert.equal(badLogin.status, 401);

    // Valid login succeeds
    const goodLogin = await request(app).post('/api/auth/login').send({
      email: 'aarav@test.local',
      password: 'Password123!',
    });
    assert.equal(goodLogin.status, 200);
    assert.ok(goodLogin.body.token);

    // /api/auth/me requires auth
    const unauthMe = await request(app).get('/api/auth/me');
    assert.equal(unauthMe.status, 401);

    const authMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${goodLogin.body.token}`);
    assert.equal(authMe.status, 200);
    assert.equal(authMe.body.user.email, 'aarav@test.local');
  });

  it('searches doctors by specialization case-insensitively', async () => {
    const { app } = createTestContext();
    await request(app).post('/api/auth/register').send({
      name: 'Dr. Priya Sharma',
      email: 'cardio@test.local',
      password: 'Password123!',
      role: 'DOCTOR',
      specialization: 'Cardiology',
    });
    await request(app).post('/api/auth/register').send({
      name: 'Dr. Arjun Mehta',
      email: 'derm@test.local',
      password: 'Password123!',
      role: 'DOCTOR',
      specialization: 'Dermatology',
    });

    const res = await request(app).get('/api/doctors?specialization=cardio');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.length, 1);
    assert.equal(res.body.data[0].specialization, 'Cardiology');
    assert.equal(res.body.data[0].email, undefined);
  });

  it('enforces full appointment lifecycle, patient access control, email notifications, and doctor notes rule', async () => {
    const { app, sentEmails } = createTestContext();

    const doc1 = await request(app).post('/api/auth/register').send({
      name: 'Dr. One',
      email: 'doc1@test.local',
      password: 'Password123!',
      role: 'DOCTOR',
      specialization: 'Cardiology',
    });
    const doc2 = await request(app).post('/api/auth/register').send({
      name: 'Dr. Two',
      email: 'doc2@test.local',
      password: 'Password123!',
      role: 'DOCTOR',
      specialization: 'Neurology',
    });
    const pat1 = await request(app).post('/api/auth/register').send({
      name: 'Patient One',
      email: 'pat1@test.local',
      password: 'Password123!',
      role: 'PATIENT',
    });
    const pat2 = await request(app).post('/api/auth/register').send({
      name: 'Patient Two',
      email: 'pat2@test.local',
      password: 'Password123!',
      role: 'PATIENT',
    });

    const doc1Token = doc1.body.token;
    const doc2Token = doc2.body.token;
    const pat1Token = pat1.body.token;
    const pat2Token = pat2.body.token;

    // Patient updates health profile
    const updateProfile = await request(app)
      .put('/api/patients/me/profile')
      .set('Authorization', `Bearer ${pat1Token}`)
      .send({
        dateOfBirth: '1994-05-14',
        bloodGroup: 'O+',
        allergies: 'Penicillin',
      });
    assert.equal(updateProfile.status, 200);
    assert.equal(updateProfile.body.data.bloodGroup, 'O+');

    // Patch single field keeps others
    const patchProfile = await request(app)
      .patch('/api/patients/me/profile')
      .set('Authorization', `Bearer ${pat1Token}`)
      .send({ allergies: 'Penicillin, Peanuts' });
    assert.equal(patchProfile.status, 200);
    assert.equal(patchProfile.body.data.bloodGroup, 'O+');
    assert.equal(patchProfile.body.data.allergies, 'Penicillin, Peanuts');

    // Reject invalid blood group & future DOB
    const badProfile = await request(app)
      .patch('/api/patients/me/profile')
      .set('Authorization', `Bearer ${pat1Token}`)
      .send({ bloodGroup: 'Z+' });
    assert.equal(badProfile.status, 400);

    const futureDob = await request(app)
      .patch('/api/patients/me/profile')
      .set('Authorization', `Bearer ${pat1Token}`)
      .send({ dateOfBirth: '2099-01-01' });
    assert.equal(futureDob.status, 400);

    // Other patient cannot view pat1 profile
    const otherPatView = await request(app)
      .get(`/api/patients/${pat1.body.user.id}/profile`)
      .set('Authorization', `Bearer ${pat2Token}`);
    assert.equal(otherPatView.status, 403);

    // Doctor cannot view pat1 profile before any appointment
    const docBeforeAppt = await request(app)
      .get(`/api/patients/${pat1.body.user.id}/profile`)
      .set('Authorization', `Bearer ${doc1Token}`);
    assert.equal(docBeforeAppt.status, 403);

    // Patient requests appointment with doc1
    const appt1 = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${pat1Token}`)
      .send({
        doctorId: doc1.body.user.id,
        appointmentDate: FUTURE_DATE_1,
        reason: 'Routine heart checkup',
      });
    assert.equal(appt1.status, 201);
    assert.equal(appt1.body.data.status, 'REQUESTED');
    assert.equal(appt1.body.notification.sent, true);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].to, 'doc1@test.local');

    const appt1Id = appt1.body.data.id;

    // Doctor STILL cannot view pat1 profile while only REQUESTED
    const docDuringRequested = await request(app)
      .get(`/api/patients/${pat1.body.user.id}/profile`)
      .set('Authorization', `Bearer ${doc1Token}`);
    assert.equal(docDuringRequested.status, 403);

    // Patient cannot change status
    const patStatusChange = await request(app)
      .patch(`/api/appointments/${appt1Id}/status`)
      .set('Authorization', `Bearer ${pat1Token}`)
      .send({ status: 'ACCEPTED' });
    assert.equal(patStatusChange.status, 403);

    // Unassigned doctor cannot change status
    const otherDocStatus = await request(app)
      .patch(`/api/appointments/${appt1Id}/status`)
      .set('Authorization', `Bearer ${doc2Token}`)
      .send({ status: 'ACCEPTED' });
    assert.equal(otherDocStatus.status, 403);

    // Cannot jump straight from REQUESTED to COMPLETED
    const skipAccept = await request(app)
      .patch(`/api/appointments/${appt1Id}/status`)
      .set('Authorization', `Bearer ${doc1Token}`)
      .send({ status: 'COMPLETED' });
    assert.equal(skipAccept.status, 409);

    // Cannot add notes before appointment is ACCEPTED
    const earlyNote = await request(app)
      .post(`/api/appointments/${appt1Id}/notes`)
      .set('Authorization', `Bearer ${doc1Token}`)
      .send({ content: 'Too early' });
    assert.equal(earlyNote.status, 409);

    // Assigned doctor accepts appointment
    const acceptRes = await request(app)
      .patch(`/api/appointments/${appt1Id}/status`)
      .set('Authorization', `Bearer ${doc1Token}`)
      .send({ status: 'ACCEPTED' });
    assert.equal(acceptRes.status, 200);
    assert.equal(acceptRes.body.data.status, 'ACCEPTED');
    assert.equal(acceptRes.body.notification.sent, true);
    assert.equal(sentEmails.length, 2);
    assert.equal(sentEmails[1].to, 'pat1@test.local');
    assert.match(sentEmails[1].subject, /accepted/i);

    // Now doc1 CAN view pat1's profile, but doc2 still CANNOT
    const doc1View = await request(app)
      .get(`/api/patients/${pat1.body.user.id}/profile`)
      .set('Authorization', `Bearer ${doc1Token}`);
    assert.equal(doc1View.status, 200);
    assert.equal(doc1View.body.data.bloodGroup, 'O+');

    const doc2View = await request(app)
      .get(`/api/patients/${pat1.body.user.id}/profile`)
      .set('Authorization', `Bearer ${doc2Token}`);
    assert.equal(doc2View.status, 403);

    // Cannot mark COMPLETED before doctor adds notes
    const completeWithoutNote = await request(app)
      .patch(`/api/appointments/${appt1Id}/status`)
      .set('Authorization', `Bearer ${doc1Token}`)
      .send({ status: 'COMPLETED' });
    assert.equal(completeWithoutNote.status, 409);
    assert.equal(completeWithoutNote.body.error.code, 'NOTES_REQUIRED_BEFORE_COMPLETION');

    // Doctor adds a note
    const addNoteRes = await request(app)
      .post(`/api/appointments/${appt1Id}/notes`)
      .set('Authorization', `Bearer ${doc1Token}`)
      .send({ content: 'Blood pressure normal (120/80). Follow up in 6 months.' });
    assert.equal(addNoteRes.status, 201);
    const noteId = addNoteRes.body.data.id;

    // Patient and assigned doctor can read notes; doc2 cannot
    const patReadNotes = await request(app)
      .get(`/api/appointments/${appt1Id}/notes`)
      .set('Authorization', `Bearer ${pat1Token}`);
    assert.equal(patReadNotes.status, 200);
    assert.equal(patReadNotes.body.data.length, 1);

    const doc1ReadNotes = await request(app)
      .get(`/api/appointments/${appt1Id}/notes`)
      .set('Authorization', `Bearer ${doc1Token}`);
    assert.equal(doc1ReadNotes.status, 200);

    const doc2ReadNotes = await request(app)
      .get(`/api/appointments/${appt1Id}/notes`)
      .set('Authorization', `Bearer ${doc2Token}`);
    assert.equal(doc2ReadNotes.status, 403);

    // Patient cannot edit or delete doctor notes
    const patPatchNote = await request(app)
      .patch(`/api/appointments/${appt1Id}/notes/${noteId}`)
      .set('Authorization', `Bearer ${pat1Token}`)
      .send({ content: 'Tampered' });
    assert.equal(patPatchNote.status, 403);

    const patPutNote = await request(app)
      .put(`/api/appointments/${appt1Id}/notes/${noteId}`)
      .set('Authorization', `Bearer ${pat1Token}`)
      .send({ content: 'Tampered' });
    assert.equal(patPutNote.status, 403);

    const patDeleteNote = await request(app)
      .delete(`/api/appointments/${appt1Id}/notes/${noteId}`)
      .set('Authorization', `Bearer ${pat1Token}`);
    assert.equal(patDeleteNote.status, 403);

    // Now mark COMPLETED succeeds
    const completeRes = await request(app)
      .patch(`/api/appointments/${appt1Id}/status`)
      .set('Authorization', `Bearer ${doc1Token}`)
      .send({ status: 'COMPLETED' });
    assert.equal(completeRes.status, 200);
    assert.equal(completeRes.body.data.status, 'COMPLETED');

    // Doctor cannot delete the only note on a COMPLETED appointment
    const deleteLastNote = await request(app)
      .delete(`/api/appointments/${appt1Id}/notes/${noteId}`)
      .set('Authorization', `Bearer ${doc1Token}`);
    assert.equal(deleteLastNote.status, 409);

    // Doctor can still view patient profile after COMPLETED
    const doc1ViewCompleted = await request(app)
      .get(`/api/patients/${pat1.body.user.id}/profile`)
      .set('Authorization', `Bearer ${doc1Token}`);
    assert.equal(doc1ViewCompleted.status, 200);

    // Second appointment rejected flow + rejected doctor still denied profile access
    const appt2 = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${pat1Token}`)
      .send({
        doctorId: doc2.body.user.id,
        appointmentDate: FUTURE_DATE_2,
        reason: 'Migraine consult',
      });
    assert.equal(appt2.status, 201);

    const rejectRes = await request(app)
      .patch(`/api/appointments/${appt2.body.data.id}/status`)
      .set('Authorization', `Bearer ${doc2Token}`)
      .send({ status: 'REJECTED' });
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.body.data.status, 'REJECTED');
    assert.match(sentEmails[sentEmails.length - 1].subject, /rejected/i);

    const doc2AfterReject = await request(app)
      .get(`/api/patients/${pat1.body.user.id}/profile`)
      .set('Authorization', `Bearer ${doc2Token}`);
    assert.equal(doc2AfterReject.status, 403);

    // List appointments filters by authenticated user and optional status
    const doc1List = await request(app)
      .get('/api/appointments?status=COMPLETED')
      .set('Authorization', `Bearer ${doc1Token}`);
    assert.equal(doc1List.status, 200);
    assert.equal(doc1List.body.data.length, 1);
  });

  it('does not undo appointment creation or status updates when email sending fails', async () => {
    const { app } = createTestContext({ failEmails: true });

    const doc = await request(app).post('/api/auth/register').send({
      name: 'Dr. Email Fail',
      email: 'docfail@test.local',
      password: 'Password123!',
      role: 'DOCTOR',
      specialization: 'General Medicine',
    });
    const pat = await request(app).post('/api/auth/register').send({
      name: 'Patient Email Fail',
      email: 'patfail@test.local',
      password: 'Password123!',
      role: 'PATIENT',
    });

    const createRes = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${pat.body.token}`)
      .send({
        doctorId: doc.body.user.id,
        appointmentDate: FUTURE_DATE_3,
        reason: 'Fever',
      });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.data.status, 'REQUESTED');
    assert.equal(createRes.body.notification.sent, false);

    const acceptRes = await request(app)
      .patch(`/api/appointments/${createRes.body.data.id}/status`)
      .set('Authorization', `Bearer ${doc.body.token}`)
      .send({ status: 'ACCEPTED' });
    assert.equal(acceptRes.status, 200);
    assert.equal(acceptRes.body.data.status, 'ACCEPTED');
    assert.equal(acceptRes.body.notification.sent, false);

    // Confirm persisted in DB
    const check = await request(app)
      .get(`/api/appointments/${createRes.body.data.id}`)
      .set('Authorization', `Bearer ${doc.body.token}`);
    assert.equal(check.status, 200);
    assert.equal(check.body.data.status, 'ACCEPTED');

    // Rejection also persists even when email sending fails
    const secondCreate = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${pat.body.token}`)
      .send({
        doctorId: doc.body.user.id,
        appointmentDate: FUTURE_DATE_2,
        reason: 'Follow-up check',
      });
    assert.equal(secondCreate.status, 201);
    assert.equal(secondCreate.body.notification.sent, false);

    const rejectRes = await request(app)
      .patch(`/api/appointments/${secondCreate.body.data.id}/status`)
      .set('Authorization', `Bearer ${doc.body.token}`)
      .send({ status: 'REJECTED' });
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.body.data.status, 'REJECTED');
    assert.equal(rejectRes.body.notification.sent, false);

    const rejectCheck = await request(app)
      .get(`/api/appointments/${secondCreate.body.data.id}`)
      .set('Authorization', `Bearer ${doc.body.token}`);
    assert.equal(rejectCheck.status, 200);
    assert.equal(rejectCheck.body.data.status, 'REJECTED');
  });

  it('uploads, validates, lists, downloads, and deletes medical reports safely', async () => {
    const { app } = createTestContext();

    const doc = await request(app).post('/api/auth/register').send({
      name: 'Dr. Reports',
      email: 'docrep@test.local',
      password: 'Password123!',
      role: 'DOCTOR',
      specialization: 'Radiology',
    });
    const pat1 = await request(app).post('/api/auth/register').send({
      name: 'Pat Reports One',
      email: 'patrep1@test.local',
      password: 'Password123!',
      role: 'PATIENT',
    });
    const pat2 = await request(app).post('/api/auth/register').send({
      name: 'Pat Reports Two',
      email: 'patrep2@test.local',
      password: 'Password123!',
      role: 'PATIENT',
    });

    // Missing title rejected and no file left behind
    const missingTitle = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${pat1.body.token}`)
      .attach('file', VALID_PDF, { filename: 'blood-test.pdf', contentType: 'application/pdf' });
    assert.equal(missingTitle.status, 400);
    assert.equal(fs.readdirSync(TEST_UPLOAD_DIR).length, 0);

    // Unsupported extension rejected
    const badType = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${pat1.body.token}`)
      .field('title', 'Plain text notes')
      .attach('file', Buffer.from('hello world'), { filename: 'note.txt', contentType: 'text/plain' });
    assert.equal(badType.status, 400);

    // Spoofed PDF rejected by magic-byte check and cleaned up
    const spoofedPdf = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${pat1.body.token}`)
      .field('title', 'Fake PDF')
      .attach('file', Buffer.from('NOT_A_REAL_PDF'), {
        filename: 'fake.pdf',
        contentType: 'application/pdf',
      });
    assert.equal(spoofedPdf.status, 400);
    assert.equal(spoofedPdf.body.error.code, 'INVALID_FILE_CONTENT');
    assert.equal(fs.readdirSync(TEST_UPLOAD_DIR).length, 0);

    // Over 5 MB file rejected
    const hugeBuf = Buffer.concat([VALID_PDF, Buffer.alloc(5 * 1024 * 1024 + 10)]);
    const tooLarge = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${pat1.body.token}`)
      .field('title', 'Huge PDF')
      .attach('file', hugeBuf, { filename: 'huge.pdf', contentType: 'application/pdf' });
    assert.equal(tooLarge.status, 413);

    // Valid PDF, PNG, and JPG uploads succeed
    const pdfUpload = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${pat1.body.token}`)
      .field('title', 'Annual Blood Panel')
      .attach('file', VALID_PDF, { filename: 'blood-panel.pdf', contentType: 'application/pdf' });
    assert.equal(pdfUpload.status, 201);
    const pdfId = pdfUpload.body.data.id;

    const pngUpload = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${pat1.body.token}`)
      .field('title', 'X-Ray Snapshot')
      .attach('file', VALID_PNG, { filename: 'xray.png', contentType: 'image/png' });
    assert.equal(pngUpload.status, 201);

    const jpgUpload = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${pat1.body.token}`)
      .field('title', 'Skin Photo')
      .attach('file', VALID_JPG, { filename: 'skin.jpg', contentType: 'image/jpeg' });
    assert.equal(jpgUpload.status, 201);

    assert.equal(fs.readdirSync(TEST_UPLOAD_DIR).length, 3);

    // Own listing returns 3 reports
    const listOwn = await request(app)
      .get('/api/reports')
      .set('Authorization', `Bearer ${pat1.body.token}`);
    assert.equal(listOwn.status, 200);
    assert.equal(listOwn.body.data.length, 3);

    // Unrelated doctor and other patient cannot list or download
    const docDenied = await request(app)
      .get(`/api/reports/${pdfId}/download`)
      .set('Authorization', `Bearer ${doc.body.token}`);
    assert.equal(docDenied.status, 403);

    const docListDenied = await request(app)
      .get(`/api/patients/${pat1.body.user.id}/reports`)
      .set('Authorization', `Bearer ${doc.body.token}`);
    assert.equal(docListDenied.status, 403);

    const pat2Denied = await request(app)
      .get(`/api/reports/${pdfId}/download`)
      .set('Authorization', `Bearer ${pat2.body.token}`);
    assert.equal(pat2Denied.status, 403);

    // After accepted appointment, doctor CAN list & download
    const appt = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${pat1.body.token}`)
      .send({
        doctorId: doc.body.user.id,
        appointmentDate: FUTURE_DATE_1,
        reason: 'Review blood panel',
      });
    await request(app)
      .patch(`/api/appointments/${appt.body.data.id}/status`)
      .set('Authorization', `Bearer ${doc.body.token}`)
      .send({ status: 'ACCEPTED' });

    const docListAllowed = await request(app)
      .get(`/api/patients/${pat1.body.user.id}/reports`)
      .set('Authorization', `Bearer ${doc.body.token}`);
    assert.equal(docListAllowed.status, 200);
    assert.equal(docListAllowed.body.data.length, 3);

    const docDownload = await request(app)
      .get(`/api/reports/${pdfId}/download`)
      .set('Authorization', `Bearer ${doc.body.token}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    assert.equal(docDownload.status, 200);
    assert.equal(docDownload.headers['x-content-type-options'], 'nosniff');
    assert.match(docDownload.headers['content-disposition'], /attachment;/);
    assert.deepEqual(docDownload.body, VALID_PDF);

    // Doctor and other patient cannot delete
    const docDelete = await request(app)
      .delete(`/api/reports/${pdfId}`)
      .set('Authorization', `Bearer ${doc.body.token}`);
    assert.equal(docDelete.status, 403);

    const pat2Delete = await request(app)
      .delete(`/api/reports/${pdfId}`)
      .set('Authorization', `Bearer ${pat2.body.token}`);
    assert.equal(pat2Delete.status, 403);

    // Owner deletes report and disk file is removed
    const delRes = await request(app)
      .delete(`/api/reports/${pdfId}`)
      .set('Authorization', `Bearer ${pat1.body.token}`);
    assert.equal(delRes.status, 200);
    assert.equal(fs.readdirSync(TEST_UPLOAD_DIR).length, 2);

    const afterDelDownload = await request(app)
      .get(`/api/reports/${pdfId}/download`)
      .set('Authorization', `Bearer ${pat1.body.token}`);
    assert.equal(afterDelDownload.status, 404);
  });
});
