const bcrypt = require('bcryptjs');
const { config } = require('../config/env');
const { pool, withTransaction } = require('../config/database');

async function seed() {
  const passwordHash = await bcrypt.hash('Password123!', config.bcryptRounds);

  await withTransaction(pool, async (conn) => {
    const doctors = [
      { name: 'Dr. Priya Sharma', email: 'priya.sharma@clinic.local', specialization: 'Cardiology' },
      { name: 'Dr. Arjun Mehta', email: 'arjun.mehta@clinic.local', specialization: 'Dermatology' },
      { name: 'Dr. Elena Carter', email: 'elena.carter@clinic.local', specialization: 'Neurology' },
    ];

    const patients = [
      {
        name: 'Aarav Patel',
        email: 'aarav.patel@clinic.local',
        dateOfBirth: '1994-05-14',
        bloodGroup: 'O+',
        allergies: 'Penicillin',
      },
      {
        name: 'Maya Verma',
        email: 'maya.verma@clinic.local',
        dateOfBirth: '1989-11-02',
        bloodGroup: 'A-',
        allergies: 'None reported',
      },
    ];

    for (const doctor of doctors) {
      const [existing] = await conn.execute('SELECT id FROM users WHERE email = ?', [doctor.email]);
      if (existing.length > 0) continue;

      const [result] = await conn.execute(
        'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
        [doctor.name, doctor.email, passwordHash, 'DOCTOR']
      );
      await conn.execute(
        'INSERT INTO doctor_profiles (user_id, specialization) VALUES (?, ?)',
        [result.insertId, doctor.specialization]
      );
    }

    for (const patient of patients) {
      const [existing] = await conn.execute('SELECT id FROM users WHERE email = ?', [patient.email]);
      if (existing.length > 0) continue;

      const [result] = await conn.execute(
        'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
        [patient.name, patient.email, passwordHash, 'PATIENT']
      );
      await conn.execute(
        'INSERT INTO patient_profiles (user_id, date_of_birth, blood_group, allergies) VALUES (?, ?, ?, ?)',
        [result.insertId, patient.dateOfBirth, patient.bloodGroup, patient.allergies]
      );
    }
  });

  console.log('Seed completed. Sample accounts use password: Password123!');
}

if (require.main === module) {
  seed()
    .then(async () => {
      await pool.end();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Seed failed:', err.message);
      await pool.end();
      process.exit(1);
    });
}

module.exports = { seed };
