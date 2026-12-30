const { withTransaction } = require('../../config/database');
const { AppError } = require('../../utils/AppError');
const { parsePagination, formatDateTimeForMysql } = require('../../utils/pagination');

const ALLOWED_TRANSITIONS = {
  REQUESTED: ['ACCEPTED', 'REJECTED'],
  ACCEPTED: ['COMPLETED'],
  REJECTED: [],
  COMPLETED: [],
};

function mapAppointmentRow(row) {
  return {
    id: Number(row.id),
    patientId: Number(row.patient_id),
    patientName: row.patient_name,
    doctorId: Number(row.doctor_id),
    doctorName: row.doctor_name,
    doctorSpecialization: row.doctor_specialization || null,
    appointmentDate: row.appointment_date,
    reason: row.reason,
    status: row.status,
    noteCount: row.note_count !== undefined ? Number(row.note_count) : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function createAppointmentsController({ db, emailService }) {
  async function createAppointment(req, res) {
    const { doctorId, appointmentDate, reason } = req.body;
    const patientId = req.user.id;

    const [doctorRows] = await db.execute(
      `SELECT u.id, u.name, u.email, dp.specialization
       FROM users u
       INNER JOIN doctor_profiles dp ON dp.user_id = u.id
       WHERE u.id = ? AND u.role = 'DOCTOR'`,
      [doctorId]
    );

    if (doctorRows.length === 0) {
      throw new AppError('Doctor not found.', 404, 'DOCTOR_NOT_FOUND');
    }

    const doctor = doctorRows[0];
    const [patientRows] = await db.execute('SELECT id, name, email FROM users WHERE id = ?', [patientId]);
    const patient = patientRows[0];

    const mysqlDateTime = formatDateTimeForMysql(new Date(appointmentDate));

    const [insertResult] = await db.execute(
      `INSERT INTO appointments (patient_id, doctor_id, appointment_date, reason, status)
       VALUES (?, ?, ?, ?, 'REQUESTED')`,
      [patientId, doctorId, mysqlDateTime, reason]
    );

    const appointmentId = Number(insertResult.insertId);

    const [createdRows] = await db.execute(
      `SELECT a.*, p.name AS patient_name, d.name AS doctor_name, dp.specialization AS doctor_specialization
       FROM appointments a
       INNER JOIN users p ON p.id = a.patient_id
       INNER JOIN users d ON d.id = a.doctor_id
       LEFT JOIN doctor_profiles dp ON dp.user_id = d.id
       WHERE a.id = ?`,
      [appointmentId]
    );

    // Send email AFTER commit; failure must never fail the request or undo creation
    const notification = await emailService.sendAppointmentRequestedEmail({
      doctorEmail: doctor.email,
      doctorName: doctor.name,
      patientName: patient.name,
      appointmentId,
      appointmentDate: mysqlDateTime,
      reason,
    });

    return res.status(201).json({
      data: mapAppointmentRow(createdRows[0]),
      notification,
    });
  }

  async function listAppointments(req, res) {
    const { status } = req.query;
    const { page, limit, offset } = parsePagination(req.query);

    const conditions = [];
    const params = [];

    if (req.user.role === 'PATIENT') {
      conditions.push('a.patient_id = ?');
      params.push(req.user.id);
    } else {
      conditions.push('a.doctor_id = ?');
      params.push(req.user.id);
    }

    if (status) {
      conditions.push('a.status = ?');
      params.push(status);
    }

    const whereClause = conditions.join(' AND ');

    const [countRows] = await db.execute(
      `SELECT COUNT(*) AS total FROM appointments a WHERE ${whereClause}`,
      params
    );
    const total = Number(countRows[0].total);

    const [rows] = await db.execute(
      `SELECT a.*,
              p.name AS patient_name,
              d.name AS doctor_name,
              dp.specialization AS doctor_specialization,
              (SELECT COUNT(*) FROM doctor_notes dn WHERE dn.appointment_id = a.id) AS note_count
       FROM appointments a
       INNER JOIN users p ON p.id = a.patient_id
       INNER JOIN users d ON d.id = a.doctor_id
       LEFT JOIN doctor_profiles dp ON dp.user_id = d.id
       WHERE ${whereClause}
       ORDER BY a.appointment_date DESC, a.id DESC
       LIMIT ${limit} OFFSET ${offset}`,
      params
    );

    return res.status(200).json({
      data: rows.map(mapAppointmentRow),
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    });
  }

  async function getAppointmentById(req, res) {
    const appointmentId = req.params.id;
    const [rows] = await db.execute(
      `SELECT a.*,
              p.name AS patient_name,
              d.name AS doctor_name,
              dp.specialization AS doctor_specialization,
              (SELECT COUNT(*) FROM doctor_notes dn WHERE dn.appointment_id = a.id) AS note_count
       FROM appointments a
       INNER JOIN users p ON p.id = a.patient_id
       INNER JOIN users d ON d.id = a.doctor_id
       LEFT JOIN doctor_profiles dp ON dp.user_id = d.id
       WHERE a.id = ?`,
      [appointmentId]
    );

    if (rows.length === 0) {
      throw new AppError('Appointment not found.', 404, 'APPOINTMENT_NOT_FOUND');
    }

    const appointment = rows[0];
    if (
      Number(appointment.patient_id) !== req.user.id &&
      Number(appointment.doctor_id) !== req.user.id
    ) {
      throw new AppError('Access denied to this appointment.', 403, 'FORBIDDEN');
    }

    return res.status(200).json({ data: mapAppointmentRow(appointment) });
  }

  async function updateAppointmentStatus(req, res) {
    const appointmentId = req.params.id;
    const nextStatus = req.body.status;

    const updatedContext = await withTransaction(db, async (conn) => {
      const [rows] = await conn.execute(
        `SELECT a.*,
                p.name AS patient_name,
                p.email AS patient_email,
                d.name AS doctor_name,
                dp.specialization AS doctor_specialization
         FROM appointments a
         INNER JOIN users p ON p.id = a.patient_id
         INNER JOIN users d ON d.id = a.doctor_id
         LEFT JOIN doctor_profiles dp ON dp.user_id = d.id
         WHERE a.id = ?
         FOR UPDATE`,
        [appointmentId]
      );

      if (rows.length === 0) {
        throw new AppError('Appointment not found.', 404, 'APPOINTMENT_NOT_FOUND');
      }

      const appointment = rows[0];

      if (Number(appointment.doctor_id) !== req.user.id) {
        throw new AppError(
          'Only the assigned doctor can update this appointment status.',
          403,
          'FORBIDDEN'
        );
      }

      const allowedNext = ALLOWED_TRANSITIONS[appointment.status] || [];
      if (!allowedNext.includes(nextStatus)) {
        throw new AppError(
          `Cannot transition appointment from ${appointment.status} to ${nextStatus}.`,
          409,
          'INVALID_STATUS_TRANSITION'
        );
      }

      if (nextStatus === 'COMPLETED') {
        const [noteRows] = await conn.execute(
          'SELECT COUNT(*) AS count FROM doctor_notes WHERE appointment_id = ? AND doctor_id = ?',
          [appointmentId, req.user.id]
        );
        if (Number(noteRows[0].count) === 0) {
          throw new AppError(
            'An appointment can only be marked COMPLETED after the doctor has added notes.',
            409,
            'NOTES_REQUIRED_BEFORE_COMPLETION'
          );
        }
      }

      await conn.execute(
        'UPDATE appointments SET status = ? WHERE id = ? AND status = ?',
        [nextStatus, appointmentId, appointment.status]
      );

      const [updatedRows] = await conn.execute(
        `SELECT a.*,
                p.name AS patient_name,
                d.name AS doctor_name,
                dp.specialization AS doctor_specialization,
                (SELECT COUNT(*) FROM doctor_notes dn WHERE dn.appointment_id = a.id) AS note_count
         FROM appointments a
         INNER JOIN users p ON p.id = a.patient_id
         INNER JOIN users d ON d.id = a.doctor_id
         LEFT JOIN doctor_profiles dp ON dp.user_id = d.id
         WHERE a.id = ?`,
        [appointmentId]
      );

      return {
        updated: updatedRows[0],
        patientEmail: appointment.patient_email,
        patientName: appointment.patient_name,
        doctorName: appointment.doctor_name,
        specialization: appointment.doctor_specialization,
        appointmentDate: appointment.appointment_date,
      };
    });

    // Dispatch notification ONLY after transaction commit. Failures are caught and never undo the update.
    let notification = { sent: false, skipped: true, reason: 'NOT_APPLICABLE' };
    if (nextStatus === 'ACCEPTED') {
      notification = await emailService.sendAppointmentAcceptedEmail({
        patientEmail: updatedContext.patientEmail,
        patientName: updatedContext.patientName,
        doctorName: updatedContext.doctorName,
        specialization: updatedContext.specialization,
        appointmentId,
        appointmentDate: updatedContext.appointmentDate,
      });
    } else if (nextStatus === 'REJECTED') {
      notification = await emailService.sendAppointmentRejectedEmail({
        patientEmail: updatedContext.patientEmail,
        patientName: updatedContext.patientName,
        doctorName: updatedContext.doctorName,
        appointmentId,
        appointmentDate: updatedContext.appointmentDate,
      });
    }

    return res.status(200).json({
      data: mapAppointmentRow(updatedContext.updated),
      notification,
    });
  }

  return {
    createAppointment,
    listAppointments,
    getAppointmentById,
    updateAppointmentStatus,
  };
}

module.exports = { createAppointmentsController, ALLOWED_TRANSITIONS };
