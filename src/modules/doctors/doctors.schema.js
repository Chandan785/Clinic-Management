const { z } = require('zod');

const doctorIdParamSchema = z.object({
  id: z.coerce.number().int().positive('Doctor ID must be a positive integer.'),
});

const searchDoctorsQuerySchema = z.object({
  specialization: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

module.exports = { doctorIdParamSchema, searchDoctorsQuerySchema };
