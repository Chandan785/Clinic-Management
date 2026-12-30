const express = require('express');
const { asyncHandler } = require('../../utils/asyncHandler');
const { validate } = require('../../middleware/validate');
const { requireRole } = require('../../middleware/auth');
const {
  createAppointmentSchema,
  listAppointmentsQuerySchema,
  appointmentIdParamSchema,
  updateStatusSchema,
} = require('./appointments.schema');

function createAppointmentsRouter({ appointmentsController, authenticate }) {
  const router = express.Router();

  router.use(authenticate);

  router.post(
    '/',
    requireRole('PATIENT'),
    validate(createAppointmentSchema),
    asyncHandler(appointmentsController.createAppointment)
  );

  router.get(
    '/',
    validate(listAppointmentsQuerySchema, 'query'),
    asyncHandler(appointmentsController.listAppointments)
  );

  router.get(
    '/:id',
    validate(appointmentIdParamSchema, 'params'),
    asyncHandler(appointmentsController.getAppointmentById)
  );

  router.patch(
    '/:id/status',
    requireRole('DOCTOR'),
    validate(appointmentIdParamSchema, 'params'),
    validate(updateStatusSchema),
    asyncHandler(appointmentsController.updateAppointmentStatus)
  );

  return router;
}

module.exports = { createAppointmentsRouter };
