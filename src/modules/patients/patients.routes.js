const express = require('express');
const { asyncHandler } = require('../../utils/asyncHandler');
const { validate } = require('../../middleware/validate');
const { requireRole } = require('../../middleware/auth');
const {
  replacePatientProfileSchema,
  patchPatientProfileSchema,
  patientIdParamSchema,
} = require('./patients.schema');

function createPatientsRouter({ patientsController, reportsController, authenticate }) {
  const router = express.Router();

  router.use(authenticate);

  router.get('/me/profile', requireRole('PATIENT'), asyncHandler(patientsController.getOwnProfile));
  router.put(
    '/me/profile',
    requireRole('PATIENT'),
    validate(replacePatientProfileSchema),
    asyncHandler(patientsController.replaceOwnProfile)
  );
  router.patch(
    '/me/profile',
    requireRole('PATIENT'),
    validate(patchPatientProfileSchema),
    asyncHandler(patientsController.patchOwnProfile)
  );

  router.get(
    '/:patientId/profile',
    validate(patientIdParamSchema, 'params'),
    asyncHandler(patientsController.getPatientProfileById)
  );

  router.get(
    '/:patientId/reports',
    validate(patientIdParamSchema, 'params'),
    asyncHandler(reportsController.listReportsByPatient)
  );

  return router;
}

module.exports = { createPatientsRouter };
