const { AppError } = require('../../utils/AppError');
const {
  verifyFileSignature,
  verifyBufferSignature,
  sanitizeDownloadFilename,
} = require('../../utils/fileValidation');
const { doctorHasPatientAccess } = require('../patients/patients.controller');
const { uploadReportTitleSchema } = require('./reports.schema');

function mapReportRow(row) {
  return {
    id: Number(row.id),
    patientId: Number(row.patient_id),
    title: row.title,
    originalName: row.original_name,
    mimeType: row.mime_type,
    fileSize: Number(row.file_size),
    createdAt: row.created_at,
  };
}

function createReportsController({ db, fileStorage }) {
  async function uploadReport(req, res) {
    if (!req.file) {
      throw new AppError(
        'A medical report file (PDF, JPG/JPEG, or PNG, max 5 MB) is required in field "file".',
        400,
        'FILE_REQUIRED'
      );
    }

    let persisted = false;
    try {
      const parsed = uploadReportTitleSchema.safeParse({ title: req.body?.title });
      if (!parsed.success) {
        const details = parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
        throw new AppError('Validation failed.', 400, 'VALIDATION_ERROR', details);
      }

      const validMagic = req.file.buffer
        ? verifyBufferSignature(req.file.buffer, req.file.mimetype)
        : await verifyFileSignature(req.file.path, req.file.mimetype);
      if (!validMagic) {
        throw new AppError(
          'File content does not match the allowed PDF, JPG/JPEG, or PNG format.',
          400,
          'INVALID_FILE_CONTENT'
        );
      }

      const { title } = parsed.data;
      const patientId = req.user.id;
      const originalName = sanitizeDownloadFilename(req.file.originalname);
      const storedName = await fileStorage.store(req.file);

      let result;
      try {
        [result] = await db.execute(
          `INSERT INTO medical_reports (patient_id, title, original_name, stored_name, mime_type, file_size)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [patientId, title, originalName, storedName, req.file.mimetype, req.file.size]
        );
      } catch (err) {
        await fileStorage.remove(storedName);
        throw err;
      }
      persisted = true;

      const reportId = Number(result.insertId);
      const [rows] = await db.execute('SELECT * FROM medical_reports WHERE id = ?', [reportId]);

      return res.status(201).json({
        data: mapReportRow(rows[0]),
      });
    } catch (err) {
      if (!persisted && req.file.path) {
        await fileStorage.remove(req.file.filename);
      }
      throw err;
    }
  }

  async function listOwnReports(req, res) {
    const [rows] = await db.execute(
      `SELECT * FROM medical_reports
       WHERE patient_id = ?
       ORDER BY created_at DESC, id DESC`,
      [req.user.id]
    );

    return res.status(200).json({ data: rows.map(mapReportRow) });
  }

  async function listReportsByPatient(req, res) {
    const patientId = req.params.patientId;

    if (req.user.role === 'PATIENT') {
      if (req.user.id !== patientId) {
        throw new AppError('You can only view your own medical reports.', 403, 'FORBIDDEN');
      }
    } else if (req.user.role === 'DOCTOR') {
      const allowed = await doctorHasPatientAccess(db, req.user.id, patientId);
      if (!allowed) {
        throw new AppError(
          'Access denied. You can only view a patient\'s reports after an accepted or completed appointment.',
          403,
          'FORBIDDEN'
        );
      }
    }

    const [rows] = await db.execute(
      `SELECT * FROM medical_reports
       WHERE patient_id = ?
       ORDER BY created_at DESC, id DESC`,
      [patientId]
    );

    return res.status(200).json({ data: rows.map(mapReportRow) });
  }

  async function downloadReport(req, res) {
    const reportId = req.params.id;
    const [rows] = await db.execute('SELECT * FROM medical_reports WHERE id = ?', [reportId]);

    if (rows.length === 0) {
      throw new AppError('Medical report not found.', 404, 'REPORT_NOT_FOUND');
    }

    const report = rows[0];
    const ownerId = Number(report.patient_id);

    if (req.user.role === 'PATIENT') {
      if (req.user.id !== ownerId) {
        throw new AppError('You can only download your own medical reports.', 403, 'FORBIDDEN');
      }
    } else if (req.user.role === 'DOCTOR') {
      const allowed = await doctorHasPatientAccess(db, req.user.id, ownerId);
      if (!allowed) {
        throw new AppError(
          'Access denied. You can only download a patient\'s report after an accepted or completed appointment.',
          403,
          'FORBIDDEN'
        );
      }
    }

    const stream = await fileStorage.open(report.stored_name);
    if (!stream) {
      throw new AppError('Stored report file could not be found.', 404, 'REPORT_FILE_MISSING');
    }

    const downloadName = sanitizeDownloadFilename(report.original_name);
    res.setHeader('Content-Type', report.mime_type);
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');

    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({
          error: {
            code: 'FILE_READ_ERROR',
            message: 'Failed to read stored report file.',
          },
        });
      } else {
        res.end();
      }
    });
    stream.pipe(res);
  }

  async function deleteReport(req, res) {
    const reportId = req.params.id;
    const [rows] = await db.execute('SELECT * FROM medical_reports WHERE id = ?', [reportId]);

    if (rows.length === 0) {
      throw new AppError('Medical report not found.', 404, 'REPORT_NOT_FOUND');
    }

    const report = rows[0];
    if (Number(report.patient_id) !== req.user.id) {
      throw new AppError('You can only delete your own medical reports.', 403, 'FORBIDDEN');
    }

    await db.execute('DELETE FROM medical_reports WHERE id = ? AND patient_id = ?', [
      reportId,
      req.user.id,
    ]);

    await fileStorage.remove(report.stored_name);

    return res.status(200).json({
      message: 'Medical report deleted successfully.',
      deletedId: Number(report.id),
    });
  }

  return {
    uploadReport,
    listOwnReports,
    listReportsByPatient,
    downloadReport,
    deleteReport,
  };
}

module.exports = { createReportsController };
