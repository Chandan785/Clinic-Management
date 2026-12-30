const { z } = require('zod');

const reportIdParamSchema = z.object({
  id: z.coerce.number().int().positive('Report ID must be a positive integer.'),
});

const uploadReportTitleSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'Report title must be at least 2 characters.')
    .max(200, 'Report title must be at most 200 characters.'),
});

module.exports = { reportIdParamSchema, uploadReportTitleSchema };
