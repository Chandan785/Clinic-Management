const { AppError } = require('../../utils/AppError');

async function doctorHasPatientAccess(db, doctorId, patientId) {
  const [rows] = await db.execute(
    `SELECT id
     FROM appointments
     WHERE doctor_id = ? AND patient_id = ? AND status IN ('ACCEPTED', 'COMPLETED')
     LIMIT 1`,
    [doctorId, patientId]
  );
  return rows.length > 0;
}

function mapProfileRow(row) {
  return {
    id: Number(row.id),
    name: row.name,
    email: row.email,
    dateOfBirth: row.date_of_birth || null,
    bloodGroup: row.blood_group || null,
    allergies: row.allergies || null,
    updatedAt: row.updated_at || null,
  };
}

function createPatientsController({ db }) {
  async function getOwnProfile(req, res) {
    const [rows] = await db.execute(
      `SELECT u.id, u.name, u.email, pp.date_of_birth, pp.blood_group, pp.allergies, pp.updated_at
       FROM users u
       LEFT JOIN patient_profiles pp ON pp.user_id = u.id
       WHERE u.id = ? AND u.role = 'PATIENT'`,
      [req.user.id]
    );

    if (rows.length === 0) {
      throw new AppError('Patient profile not found.', 404, 'PATIENT_NOT_FOUND');
    }

    return res.status(200).json({ data: mapProfileRow(rows[0]) });
  }

  async function replaceOwnProfile(req, res) {
    const { dateOfBirth, bloodGroup, allergies } = req.body;

    await db.execute(
      `INSERT INTO patient_profiles (user_id, date_of_birth, blood_group, allergies)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         date_of_birth = VALUES(date_of_birth),
         blood_group = VALUES(blood_group),
         allergies = VALUES(allergies)`,
      [req.user.id, dateOfBirth, bloodGroup, allergies]
    );

    return getOwnProfile(req, res);
  }

  async function patchOwnProfile(req, res) {
    const [existingRows] = await db.execute(
      'SELECT date_of_birth, blood_group, allergies FROM patient_profiles WHERE user_id = ?',
      [req.user.id]
    );

    const current = existingRows[0] || {
      date_of_birth: null,
      blood_group: null,
      allergies: null,
    };

    const nextDateOfBirth =
      req.body.dateOfBirth !== undefined ? req.body.dateOfBirth : current.date_of_birth;
    const nextBloodGroup =
      req.body.bloodGroup !== undefined ? req.body.bloodGroup : current.blood_group;
    const nextAllergies =
      req.body.allergies !== undefined ? req.body.allergies : current.allergies;

    await db.execute(
      `INSERT INTO patient_profiles (user_id, date_of_birth, blood_group, allergies)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         date_of_birth = VALUES(date_of_birth),
         blood_group = VALUES(blood_group),
         allergies = VALUES(allergies)`,
      [req.user.id, nextDateOfBirth, nextBloodGroup, nextAllergies]
    );

    return getOwnProfile(req, res);
  }

  async function getPatientProfileById(req, res) {
    const patientId = req.params.patientId;

    if (req.user.role === 'PATIENT') {
      if (req.user.id !== patientId) {
        throw new AppError('You can only view your own patient profile.', 403, 'FORBIDDEN');
      }
    } else if (req.user.role === 'DOCTOR') {
      const allowed = await doctorHasPatientAccess(db, req.user.id, patientId);
      if (!allowed) {
        throw new AppError(
          'Access denied. You can only view a patient profile after an accepted or completed appointment.',
          403,
          'FORBIDDEN'
        );
      }
    }

    const [rows] = await db.execute(
      `SELECT u.id, u.name, u.email, pp.date_of_birth, pp.blood_group, pp.allergies, pp.updated_at
       FROM users u
       LEFT JOIN patient_profiles pp ON pp.user_id = u.id
       WHERE u.id = ? AND u.role = 'PATIENT'`,
      [patientId]
    );

    if (rows.length === 0) {
      throw new AppError('Patient not found.', 404, 'PATIENT_NOT_FOUND');
    }

    return res.status(200).json({ data: mapProfileRow(rows[0]) });
  }

  return {
    getOwnProfile,
    replaceOwnProfile,
    patchOwnProfile,
    getPatientProfileById,
  };
}

module.exports = { createPatientsController, doctorHasPatientAccess };
