const { AppError } = require('../../utils/AppError');

function mapNoteRow(row) {
  return {
    id: Number(row.id),
    appointmentId: Number(row.appointment_id),
    doctorId: Number(row.doctor_id),
    doctorName: row.doctor_name,
    content: row.content,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function createNotesController({ db }) {
  async function addNote(req, res) {
    const { appointmentId } = req.params;
    const { content } = req.body;

    const [appointments] = await db.execute(
      'SELECT id, doctor_id, status FROM appointments WHERE id = ?',
      [appointmentId]
    );

    if (appointments.length === 0) {
      throw new AppError('Appointment not found.', 404, 'APPOINTMENT_NOT_FOUND');
    }

    const appointment = appointments[0];
    if (Number(appointment.doctor_id) !== req.user.id) {
      throw new AppError(
        'Only the assigned doctor can add notes to this appointment.',
        403,
        'FORBIDDEN'
      );
    }

    if (!['ACCEPTED', 'COMPLETED'].includes(appointment.status)) {
      throw new AppError(
        `Notes can only be added to ACCEPTED or COMPLETED appointments (current status: ${appointment.status}).`,
        409,
        'INVALID_APPOINTMENT_STATUS'
      );
    }

    const [result] = await db.execute(
      'INSERT INTO doctor_notes (appointment_id, doctor_id, content) VALUES (?, ?, ?)',
      [appointmentId, req.user.id, content]
    );

    const noteId = Number(result.insertId);
    const [rows] = await db.execute(
      `SELECT dn.*, u.name AS doctor_name
       FROM doctor_notes dn
       INNER JOIN users u ON u.id = dn.doctor_id
       WHERE dn.id = ?`,
      [noteId]
    );

    return res.status(201).json({
      data: mapNoteRow(rows[0]),
    });
  }

  async function listNotes(req, res) {
    const { appointmentId } = req.params;

    const [appointments] = await db.execute(
      'SELECT id, patient_id, doctor_id FROM appointments WHERE id = ?',
      [appointmentId]
    );

    if (appointments.length === 0) {
      throw new AppError('Appointment not found.', 404, 'APPOINTMENT_NOT_FOUND');
    }

    const appointment = appointments[0];
    const isPatientOwner = req.user.role === 'PATIENT' && Number(appointment.patient_id) === req.user.id;
    const isAssignedDoctor = req.user.role === 'DOCTOR' && Number(appointment.doctor_id) === req.user.id;

    if (!isPatientOwner && !isAssignedDoctor) {
      throw new AppError(
        'You are not authorized to view notes for this appointment.',
        403,
        'FORBIDDEN'
      );
    }

    const [rows] = await db.execute(
      `SELECT dn.*, u.name AS doctor_name
       FROM doctor_notes dn
       INNER JOIN users u ON u.id = dn.doctor_id
       WHERE dn.appointment_id = ?
       ORDER BY dn.created_at ASC, dn.id ASC`,
      [appointmentId]
    );

    return res.status(200).json({ data: rows.map(mapNoteRow) });
  }

  async function updateNote(req, res) {
    const { appointmentId, noteId } = req.params;
    const { content } = req.body;

    const [rows] = await db.execute(
      'SELECT * FROM doctor_notes WHERE id = ? AND appointment_id = ?',
      [noteId, appointmentId]
    );

    if (rows.length === 0) {
      throw new AppError('Doctor note not found.', 404, 'NOTE_NOT_FOUND');
    }

    if (Number(rows[0].doctor_id) !== req.user.id) {
      throw new AppError('Only the authoring doctor can edit this note.', 403, 'FORBIDDEN');
    }

    await db.execute('UPDATE doctor_notes SET content = ? WHERE id = ?', [content, noteId]);

    const [updatedRows] = await db.execute(
      `SELECT dn.*, u.name AS doctor_name
       FROM doctor_notes dn
       INNER JOIN users u ON u.id = dn.doctor_id
       WHERE dn.id = ?`,
      [noteId]
    );

    return res.status(200).json({ data: mapNoteRow(updatedRows[0]) });
  }

  async function deleteNote(req, res) {
    const { appointmentId, noteId } = req.params;

    const [rows] = await db.execute(
      `SELECT dn.*, a.status AS appointment_status
       FROM doctor_notes dn
       INNER JOIN appointments a ON a.id = dn.appointment_id
       WHERE dn.id = ? AND dn.appointment_id = ?`,
      [noteId, appointmentId]
    );

    if (rows.length === 0) {
      throw new AppError('Doctor note not found.', 404, 'NOTE_NOT_FOUND');
    }

    const note = rows[0];
    if (Number(note.doctor_id) !== req.user.id) {
      throw new AppError('Only the authoring doctor can delete this note.', 403, 'FORBIDDEN');
    }

    if (note.appointment_status === 'COMPLETED') {
      const [countRows] = await db.execute(
        'SELECT COUNT(*) AS count FROM doctor_notes WHERE appointment_id = ? AND doctor_id = ?',
        [appointmentId, req.user.id]
      );
      if (Number(countRows[0].count) <= 1) {
        throw new AppError(
          'Cannot delete the only doctor note on a COMPLETED appointment.',
          409,
          'LAST_NOTE_ON_COMPLETED_APPOINTMENT'
        );
      }
    }

    await db.execute('DELETE FROM doctor_notes WHERE id = ?', [noteId]);

    return res.status(200).json({
      message: 'Doctor note deleted successfully.',
      deletedId: Number(noteId),
    });
  }

  return { addNote, listNotes, updateNote, deleteNote };
}

module.exports = { createNotesController };
