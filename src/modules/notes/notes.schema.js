const { z } = require('zod');

const appointmentIdParamSchema = z.object({
  appointmentId: z.coerce.number().int().positive('appointmentId must be a positive integer.'),
});

const noteParamsSchema = z.object({
  appointmentId: z.coerce.number().int().positive('appointmentId must be a positive integer.'),
  noteId: z.coerce.number().int().positive('noteId must be a positive integer.'),
});

const createNoteSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'Note content is required.')
    .max(5000, 'Note content must be at most 5000 characters.'),
});

const updateNoteSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'Note content is required.')
    .max(5000, 'Note content must be at most 5000 characters.'),
});

module.exports = {
  appointmentIdParamSchema,
  noteParamsSchema,
  createNoteSchema,
  updateNoteSchema,
};
