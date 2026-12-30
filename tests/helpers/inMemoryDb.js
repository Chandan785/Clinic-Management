/**
 * Minimal in-memory mysql2/promise-compatible pool used ONLY by automated tests
 * so full HTTP + middleware + Multer + auth + state-machine flows run without
 * requiring an external MySQL daemon.
 */
function cloneState(state) {
  return structuredClone(state);
}

function nowIso() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function normalizeSql(sql) {
  return sql.replace(/\s+/g, ' ').trim();
}

function likeToRegex(pattern) {
  const escaped = pattern
    .replace(/\\([%_\\])/g, '\0$1')
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/%/g, '.*')
    .replace(/_/g, '.')
    // eslint-disable-next-line no-control-regex
    .replace(/\0(.)/g, (_, ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${escaped}$`, 'i');
}

function createInMemoryDb() {
  let state = {
    seq: {
      users: 1,
      appointments: 1,
      medical_reports: 1,
      doctor_notes: 1,
    },
    users: [],
    patient_profiles: [],
    doctor_profiles: [],
    appointments: [],
    medical_reports: [],
    doctor_notes: [],
  };

  function runQuery(rawSql, params = []) {
    const sql = normalizeSql(rawSql);

    // AUTH / USERS
    if (sql === 'SELECT id FROM users WHERE email = ?') {
      const rows = state.users.filter((u) => u.email === params[0]).map((u) => ({ id: u.id }));
      return [rows, []];
    }

    if (sql === 'SELECT id, name, email FROM users WHERE id = ?') {
      const rows = state.users
        .filter((u) => u.id === Number(params[0]))
        .map((u) => ({ id: u.id, name: u.name, email: u.email }));
      return [rows, []];
    }

    if (sql.startsWith('INSERT INTO users (name, email, password_hash, role)')) {
      const [name, email, password_hash, role] = params;
      if (state.users.some((u) => u.email === email)) {
        const err = new Error('Duplicate entry');
        err.code = 'ER_DUP_ENTRY';
        throw err;
      }
      const id = state.seq.users++;
      const ts = nowIso();
      state.users.push({ id, name, email, password_hash, role, created_at: ts, updated_at: ts });
      return [{ insertId: id, affectedRows: 1 }, []];
    }

    if (sql.startsWith('INSERT INTO doctor_profiles (user_id, specialization)')) {
      const [user_id, specialization] = params;
      const ts = nowIso();
      state.doctor_profiles.push({
        user_id: Number(user_id),
        specialization,
        created_at: ts,
        updated_at: ts,
      });
      return [{ insertId: 0, affectedRows: 1 }, []];
    }

    if (sql === 'INSERT INTO patient_profiles (user_id) VALUES (?)') {
      const user_id = Number(params[0]);
      const ts = nowIso();
      state.patient_profiles.push({
        user_id,
        date_of_birth: null,
        blood_group: null,
        allergies: null,
        created_at: ts,
        updated_at: ts,
      });
      return [{ insertId: 0, affectedRows: 1 }, []];
    }

    if (sql.includes('SELECT u.id, u.name, u.email, u.password_hash, u.role, dp.specialization FROM users u')) {
      const rows = state.users
        .filter((u) => u.email === params[0])
        .map((u) => {
          const dp = state.doctor_profiles.find((p) => p.user_id === u.id);
          return {
            id: u.id,
            name: u.name,
            email: u.email,
            password_hash: u.password_hash,
            role: u.role,
            specialization: dp ? dp.specialization : null,
          };
        });
      return [rows, []];
    }

    if (sql.includes('SELECT u.id, u.name, u.email, u.role, u.created_at, dp.specialization FROM users u')) {
      const rows = state.users
        .filter((u) => u.id === Number(params[0]))
        .map((u) => {
          const dp = state.doctor_profiles.find((p) => p.user_id === u.id);
          return {
            id: u.id,
            name: u.name,
            email: u.email,
            role: u.role,
            created_at: u.created_at,
            specialization: dp ? dp.specialization : null,
          };
        });
      return [rows, []];
    }

    // DOCTORS
    if (sql.includes("WHERE u.id = ? AND u.role = 'DOCTOR'")) {
      const doctorId = Number(params[0]);
      const u = state.users.find((x) => x.id === doctorId && x.role === 'DOCTOR');
      const dp = u && state.doctor_profiles.find((p) => p.user_id === u.id);
      if (!u || !dp) return [[], []];
      return [
        [
          {
            id: u.id,
            name: u.name,
            email: u.email,
            specialization: dp.specialization,
          },
        ],
        [],
      ];
    }

    if (sql.includes('FROM users u INNER JOIN doctor_profiles dp ON dp.user_id = u.id WHERE')) {
      let doctors = state.users
        .filter((u) => u.role === 'DOCTOR')
        .map((u) => {
          const dp = state.doctor_profiles.find((p) => p.user_id === u.id);
          return dp ? { id: u.id, name: u.name, specialization: dp.specialization } : null;
        })
        .filter(Boolean);

      if (sql.includes('LIKE LOWER(?)')) {
        const regex = likeToRegex(params[0]);
        doctors = doctors.filter((d) => regex.test(d.specialization));
      }

      if (sql.startsWith('SELECT COUNT(*) AS total')) {
        return [[{ total: doctors.length }], []];
      }

      doctors.sort((a, b) => a.name.localeCompare(b.name));
      const limitMatch = sql.match(/LIMIT (\d+) OFFSET (\d+)/);
      if (limitMatch) {
        const limit = Number(limitMatch[1]);
        const offset = Number(limitMatch[2]);
        doctors = doctors.slice(offset, offset + limit);
      }
      return [doctors, []];
    }

    // PATIENTS
    if (sql.includes('SELECT u.id, u.name, u.email, pp.date_of_birth, pp.blood_group, pp.allergies, pp.updated_at FROM users u')) {
      const userId = Number(params[0]);
      const u = state.users.find((x) => x.id === userId && x.role === 'PATIENT');
      if (!u) return [[], []];
      const pp = state.patient_profiles.find((p) => p.user_id === u.id);
      return [
        [
          {
            id: u.id,
            name: u.name,
            email: u.email,
            date_of_birth: pp ? pp.date_of_birth : null,
            blood_group: pp ? pp.blood_group : null,
            allergies: pp ? pp.allergies : null,
            updated_at: pp ? pp.updated_at : null,
          },
        ],
        [],
      ];
    }

    if (sql === 'SELECT date_of_birth, blood_group, allergies FROM patient_profiles WHERE user_id = ?') {
      const pp = state.patient_profiles.find((p) => p.user_id === Number(params[0]));
      return [pp ? [{ date_of_birth: pp.date_of_birth, blood_group: pp.blood_group, allergies: pp.allergies }] : [], []];
    }

    if (sql.startsWith('INSERT INTO patient_profiles (user_id, date_of_birth, blood_group, allergies)')) {
      const [user_id, date_of_birth, blood_group, allergies] = params;
      const uid = Number(user_id);
      const ts = nowIso();
      const existing = state.patient_profiles.find((p) => p.user_id === uid);
      if (existing) {
        existing.date_of_birth = date_of_birth;
        existing.blood_group = blood_group;
        existing.allergies = allergies;
        existing.updated_at = ts;
      } else {
        state.patient_profiles.push({
          user_id: uid,
          date_of_birth,
          blood_group,
          allergies,
          created_at: ts,
          updated_at: ts,
        });
      }
      return [{ insertId: 0, affectedRows: 1 }, []];
    }

    // ACCESS CHECK
    if (sql.includes("FROM appointments WHERE doctor_id = ? AND patient_id = ? AND status IN ('ACCEPTED', 'COMPLETED')")) {
      const [doctorId, patientId] = params.map(Number);
      const found = state.appointments.find(
        (a) =>
          a.doctor_id === doctorId &&
          a.patient_id === patientId &&
          (a.status === 'ACCEPTED' || a.status === 'COMPLETED')
      );
      return [found ? [{ id: found.id }] : [], []];
    }

    // APPOINTMENTS
    if (sql.startsWith('INSERT INTO appointments (patient_id, doctor_id, appointment_date, reason, status)')) {
      const [patient_id, doctor_id, appointment_date, reason] = params;
      const id = state.seq.appointments++;
      const ts = nowIso();
      state.appointments.push({
        id,
        patient_id: Number(patient_id),
        doctor_id: Number(doctor_id),
        appointment_date,
        reason,
        status: 'REQUESTED',
        created_at: ts,
        updated_at: ts,
      });
      return [{ insertId: id, affectedRows: 1 }, []];
    }

    if (sql === 'SELECT id, doctor_id, status FROM appointments WHERE id = ?') {
      const a = state.appointments.find((x) => x.id === Number(params[0]));
      return [a ? [{ id: a.id, doctor_id: a.doctor_id, status: a.status }] : [], []];
    }

    if (sql === 'SELECT id, patient_id, doctor_id FROM appointments WHERE id = ?') {
      const a = state.appointments.find((x) => x.id === Number(params[0]));
      return [a ? [{ id: a.id, patient_id: a.patient_id, doctor_id: a.doctor_id }] : [], []];
    }

    if (sql.startsWith('SELECT COUNT(*) AS total FROM appointments a WHERE')) {
      let list = [...state.appointments];
      let idx = 0;
      if (sql.includes('a.patient_id = ?')) {
        const pid = Number(params[idx++]);
        list = list.filter((a) => a.patient_id === pid);
      } else if (sql.includes('a.doctor_id = ?')) {
        const did = Number(params[idx++]);
        list = list.filter((a) => a.doctor_id === did);
      }
      if (sql.includes('a.status = ?')) {
        const status = params[idx++];
        list = list.filter((a) => a.status === status);
      }
      return [[{ total: list.length }], []];
    }

    if (sql.includes('FROM appointments a INNER JOIN users p ON p.id = a.patient_id')) {
      const enrich = (a) => {
        const p = state.users.find((u) => u.id === a.patient_id);
        const d = state.users.find((u) => u.id === a.doctor_id);
        const dp = state.doctor_profiles.find((x) => x.user_id === a.doctor_id);
        const note_count = state.doctor_notes.filter((n) => n.appointment_id === a.id).length;
        return {
          ...a,
          patient_name: p?.name || '',
          patient_email: p?.email || '',
          doctor_name: d?.name || '',
          doctor_specialization: dp?.specialization || null,
          note_count,
        };
      };

      if (sql.includes('WHERE a.id = ?')) {
        const a = state.appointments.find((x) => x.id === Number(params[0]));
        return [a ? [enrich(a)] : [], []];
      }

      let list = [...state.appointments];
      let idx = 0;
      if (sql.includes('a.patient_id = ?')) {
        const pid = Number(params[idx++]);
        list = list.filter((a) => a.patient_id === pid);
      } else if (sql.includes('a.doctor_id = ?')) {
        const did = Number(params[idx++]);
        list = list.filter((a) => a.doctor_id === did);
      }
      if (sql.includes('a.status = ?')) {
        const status = params[idx++];
        list = list.filter((a) => a.status === status);
      }
      list.sort((a, b) => b.appointment_date.localeCompare(a.appointment_date) || b.id - a.id);
      const limitMatch = sql.match(/LIMIT (\d+) OFFSET (\d+)/);
      if (limitMatch) {
        const limit = Number(limitMatch[1]);
        const offset = Number(limitMatch[2]);
        list = list.slice(offset, offset + limit);
      }
      return [list.map(enrich), []];
    }

    if (sql === 'UPDATE appointments SET status = ? WHERE id = ? AND status = ?') {
      const [nextStatus, id, currentStatus] = params;
      const a = state.appointments.find(
        (x) => x.id === Number(id) && x.status === currentStatus
      );
      if (!a) return [{ affectedRows: 0 }, []];
      a.status = nextStatus;
      a.updated_at = nowIso();
      return [{ affectedRows: 1 }, []];
    }

    // MEDICAL REPORTS
    if (sql.startsWith('INSERT INTO medical_reports (patient_id, title, original_name, stored_name, mime_type, file_size)')) {
      const [patient_id, title, original_name, stored_name, mime_type, file_size] = params;
      const id = state.seq.medical_reports++;
      state.medical_reports.push({
        id,
        patient_id: Number(patient_id),
        title,
        original_name,
        stored_name,
        mime_type,
        file_size: Number(file_size),
        created_at: nowIso(),
      });
      return [{ insertId: id, affectedRows: 1 }, []];
    }

    if (sql === 'SELECT * FROM medical_reports WHERE id = ?') {
      const r = state.medical_reports.find((x) => x.id === Number(params[0]));
      return [r ? [{ ...r }] : [], []];
    }

    if (sql.startsWith('SELECT * FROM medical_reports WHERE patient_id = ?')) {
      const rows = state.medical_reports
        .filter((r) => r.patient_id === Number(params[0]))
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
        .map((r) => ({ ...r }));
      return [rows, []];
    }

    if (sql === 'DELETE FROM medical_reports WHERE id = ? AND patient_id = ?') {
      const [id, patientId] = params.map(Number);
      const before = state.medical_reports.length;
      state.medical_reports = state.medical_reports.filter(
        (r) => !(r.id === id && r.patient_id === patientId)
      );
      return [{ affectedRows: before - state.medical_reports.length }, []];
    }

    // DOCTOR NOTES
    if (sql === 'SELECT COUNT(*) AS count FROM doctor_notes WHERE appointment_id = ? AND doctor_id = ?') {
      const [appointmentId, doctorId] = params.map(Number);
      const count = state.doctor_notes.filter(
        (n) => n.appointment_id === appointmentId && n.doctor_id === doctorId
      ).length;
      return [[{ count }], []];
    }

    if (sql === 'INSERT INTO doctor_notes (appointment_id, doctor_id, content) VALUES (?, ?, ?)') {
      const [appointment_id, doctor_id, content] = params;
      const id = state.seq.doctor_notes++;
      const ts = nowIso();
      state.doctor_notes.push({
        id,
        appointment_id: Number(appointment_id),
        doctor_id: Number(doctor_id),
        content,
        created_at: ts,
        updated_at: ts,
      });
      return [{ insertId: id, affectedRows: 1 }, []];
    }

    if (sql.includes('FROM doctor_notes dn INNER JOIN users u ON u.id = dn.doctor_id')) {
      const enrich = (n) => {
        const d = state.users.find((u) => u.id === n.doctor_id);
        return { ...n, doctor_name: d?.name || '' };
      };
      if (sql.includes('WHERE dn.id = ?')) {
        const n = state.doctor_notes.find((x) => x.id === Number(params[0]));
        return [n ? [enrich(n)] : [], []];
      }
      if (sql.includes('WHERE dn.appointment_id = ?')) {
        const rows = state.doctor_notes
          .filter((n) => n.appointment_id === Number(params[0]))
          .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id)
          .map(enrich);
        return [rows, []];
      }
    }

    if (sql === 'SELECT * FROM doctor_notes WHERE id = ? AND appointment_id = ?') {
      const [noteId, appointmentId] = params.map(Number);
      const n = state.doctor_notes.find(
        (x) => x.id === noteId && x.appointment_id === appointmentId
      );
      return [n ? [{ ...n }] : [], []];
    }

    if (sql.includes('FROM doctor_notes dn INNER JOIN appointments a ON a.id = dn.appointment_id')) {
      const [noteId, appointmentId] = params.map(Number);
      const n = state.doctor_notes.find(
        (x) => x.id === noteId && x.appointment_id === appointmentId
      );
      if (!n) return [[], []];
      const a = state.appointments.find((x) => x.id === n.appointment_id);
      return [[{ ...n, appointment_status: a?.status }], []];
    }

    if (sql === 'UPDATE doctor_notes SET content = ? WHERE id = ?') {
      const [content, noteId] = params;
      const n = state.doctor_notes.find((x) => x.id === Number(noteId));
      if (!n) return [{ affectedRows: 0 }, []];
      n.content = content;
      n.updated_at = nowIso();
      return [{ affectedRows: 1 }, []];
    }

    if (sql === 'DELETE FROM doctor_notes WHERE id = ?') {
      const noteId = Number(params[0]);
      const before = state.doctor_notes.length;
      state.doctor_notes = state.doctor_notes.filter((x) => x.id !== noteId);
      return [{ affectedRows: before - state.doctor_notes.length }, []];
    }

    throw new Error(`Unsupported test SQL query: ${sql}`);
  }

  return {
    async execute(sql, params) {
      return runQuery(sql, params);
    },
    async query(sql, params) {
      return runQuery(sql, params);
    },
    async getConnection() {
      let snapshot = null;
      return {
        async beginTransaction() {
          snapshot = cloneState(state);
        },
        async commit() {
          snapshot = null;
        },
        async rollback() {
          if (snapshot) {
            state = snapshot;
            snapshot = null;
          }
        },
        async execute(sql, params) {
          return runQuery(sql, params);
        },
        async query(sql, params) {
          return runQuery(sql, params);
        },
        release() {},
      };
    },
    async end() {},
  };
}

module.exports = { createInMemoryDb };
