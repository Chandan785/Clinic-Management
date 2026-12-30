const express = require('express');
const { asyncHandler } = require('../../utils/asyncHandler');
const { validate } = require('../../middleware/validate');
const { requireRole } = require('../../middleware/auth');
const { reportIdParamSchema } = require('./reports.schema');

function createReportsRouter({ reportsController, authenticate, uploadSingleReport }) {
  const router = express.Router();

  router.use(authenticate);

  router.post(
    '/',
    requireRole('PATIENT'),
    uploadSingleReport,
    asyncHandler(reportsController.uploadReport)
  );

  router.get('/', requireRole('PATIENT'), asyncHandler(reportsController.listOwnReports));

  router.get(
    '/:id/download',
    validate(reportIdParamSchema, 'params'),
    asyncHandler(reportsController.downloadReport)
  );

  router.delete(
    '/:id',
    requireRole('PATIENT'),
    validate(reportIdParamSchema, 'params'),
    asyncHandler(reportsController.deleteReport)
  );

  return router;
}

module.exports = { createReportsRouter };
