const { z } = require('zod');

const APPOINTMENT_STATUSES = ['REQUESTED', 'ACCEPTED', 'REJECTED', 'COMPLETED'];

const createAppointmentSchema = z.object({
  doctorId: z.coerce.number().int().positive('doctorId must be a positive integer.'),
  appointmentDate: z
    .string()
    .trim()
    .refine((value) => !Number.isNaN(Date.parse(value)), {
      message: 'appointmentDate must be a valid ISO date or datetime string.',
    })
    .refine((value) => new Date(value).getTime() > Date.now(), {
      message: 'appointmentDate must be in the future.',
    }),
  reason: z
    .string()
    .trim()
    .min(3, 'reason must be at least 3 characters.')
    .max(1000, 'reason must be at most 1000 characters.'),
});

const listAppointmentsQuerySchema = z.object({
  status: z.enum(APPOINTMENT_STATUSES).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

const appointmentIdParamSchema = z.object({
  id: z.coerce.number().int().positive('Appointment ID must be a positive integer.'),
});

const updateStatusSchema = z.object({
  status: z.enum(['ACCEPTED', 'REJECTED', 'COMPLETED'], {
    errorMap: () => ({
      message: 'status must be one of: ACCEPTED, REJECTED, COMPLETED.',
    }),
  }),
});

module.exports = {
  APPOINTMENT_STATUSES,
  createAppointmentSchema,
  listAppointmentsQuerySchema,
  appointmentIdParamSchema,
  updateStatusSchema,
};
