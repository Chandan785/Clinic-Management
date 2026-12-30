const path = require('node:path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const { config: defaultConfig } = require('./config/env');
const { pool: defaultPool } = require('./config/database');
const { createEmailService } = require('./services/emailService');
const { createReportStorage } = require('./services/reportStorage');
const { createAuthMiddleware } = require('./middleware/auth');
const { createReportUploadMiddleware } = require('./middleware/upload');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const { createAuthController } = require('./modules/auth/auth.controller');
const { createAuthRouter } = require('./modules/auth/auth.routes');
const { createDoctorsController } = require('./modules/doctors/doctors.controller');
const { createDoctorsRouter } = require('./modules/doctors/doctors.routes');
const { createPatientsController } = require('./modules/patients/patients.controller');
const { createPatientsRouter } = require('./modules/patients/patients.routes');
const { createAppointmentsController } = require('./modules/appointments/appointments.controller');
const { createAppointmentsRouter } = require('./modules/appointments/appointments.routes');
const { createReportsController } = require('./modules/reports/reports.controller');
const { createReportsRouter } = require('./modules/reports/reports.routes');
const { createNotesController } = require('./modules/notes/notes.controller');
const { createNotesRouter } = require('./modules/notes/notes.routes');

function createApp(overrides = {}) {
  const cfg = overrides.config || defaultConfig;
  const db = overrides.db || defaultPool;
  const uploadDir = overrides.uploadDir || cfg.upload.dir;
  const storageProvider = cfg.upload.storage || 'local';
  const fileStorage = overrides.fileStorage || createReportStorage({
    uploadDir,
    provider: storageProvider,
  });
  const emailService = overrides.emailService || createEmailService(cfg.email);

  const app = express();

  app.use(helmet());
  app.use(cors({ origin: cfg.corsOrigin }));
  if (cfg.nodeEnv !== 'test') {
    app.use(morgan('dev'));
  }
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'clinic-management-api',
      timestamp: new Date().toISOString(),
    });
  });

  const { authenticate } = createAuthMiddleware(cfg.jwt.secret);
  const uploadSingleReport = createReportUploadMiddleware({
    uploadDir,
    maxFileSizeBytes: cfg.upload.maxFileSizeBytes,
    storageProvider,
  });

  const authController = createAuthController({
    db,
    jwtSecret: cfg.jwt.secret,
    jwtExpiresIn: cfg.jwt.expiresIn,
    bcryptRounds: cfg.bcryptRounds,
  });
  const doctorsController = createDoctorsController({ db });
  const patientsController = createPatientsController({ db });
  const appointmentsController = createAppointmentsController({ db, emailService });
  const reportsController = createReportsController({ db, fileStorage });
  const notesController = createNotesController({ db });

  app.use('/api/auth', createAuthRouter({ authController, authenticate }));
  app.use('/api/doctors', createDoctorsRouter({ doctorsController }));
  app.use('/api/patients', createPatientsRouter({ patientsController, reportsController, authenticate }));
  app.use('/api/appointments', createAppointmentsRouter({ appointmentsController, authenticate }));
  app.use(
    '/api/appointments/:appointmentId/notes',
    createNotesRouter({ notesController, authenticate })
  );
  app.use(
    '/api/reports',
    createReportsRouter({ reportsController, authenticate, uploadSingleReport })
  );

  // Simple web frontend (same-origin static assets)
  app.use(express.static(path.resolve(__dirname, '../public')));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
