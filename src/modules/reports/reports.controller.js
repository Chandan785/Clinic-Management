const fs = require('node:fs');
const { AppError } = require('../../utils/AppError');
const {
  verifyFileSignature,
  safeUnlink,
  sanitizeDownloadFilename,
  resolveInsideDir,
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

function createReportsController({ db, uploadDir }) {
  async function uploadReport(req, res) {
    if (!req.file) {
      throw new AppError(
        'A medical report file (PDF, JPG/JPEG, or PNG, max 5 MB) is required in field "file".',
        400,
        'FILE_REQUIRED'
      );
    }

    const filePath = req.file.path;

    try {
      const parsed = uploadReportTitleSchema.safeParse({ title: req.body?.title });
      if (!parsed.success) {
        await safeUnlink(filePath);
        const details = parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
        throw new AppError('Validation failed.', 400, 'VALIDATION_ERROR', details);
      }

      const validMagic = await verifyFileSignature(filePath, req.file.mimetype);
      if (!validMagic) {
        await safeUnlink(filePath);
        throw new AppError(
          'File content does not match the allowed PDF, JPG/JPEG, or PNG format.',
          400,
          'INVALID_FILE_CONTENT'
        );
      }

      const { title } = parsed.data;
      const patientId = req.user.id;
      const originalName = sanitizeDownloadFilename(req.file.originalname);

      const [result] = await db.execute(
        `INSERT INTO medical_reports (patient_id, title, original_name, stored_name, mime_type, file_size)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [patientId, title, originalName, req.file.filename, req.file.mimetype, req.file.size]
      );

      const reportId = Number(result.insertId);
      const [rows] = await db.execute('SELECT * FROM medical_reports WHERE id = ?', [reportId]);

      return res.status(201).json({
        data: mapReportRow(rows[0]),
      });
    } catch (err) {
      await safeUnlink(filePath);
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

    const safePath = resolveInsideDir(uploadDir, report.stored_name);
    if (!safePath || !fs.existsSync(safePath)) {
      throw new AppError('Stored report file could not be found.', 404, 'REPORT_FILE_MISSING');
    }

    const downloadName = sanitizeDownloadFilename(report.original_name);
    res.setHeader('Content-Type', report.mime_type);
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const stream = fs.createReadStream(safePath);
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

    const safePath = resolveInsideDir(uploadDir, report.stored_name);
    await safeUnlink(safePath);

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
