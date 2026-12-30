const express = require('express');
const { asyncHandler } = require('../../utils/asyncHandler');
const { validate } = require('../../middleware/validate');
const { requireRole } = require('../../middleware/auth');
const {
  appointmentIdParamSchema,
  noteParamsSchema,
  createNoteSchema,
  updateNoteSchema,
} = require('./notes.schema');

function createNotesRouter({ notesController, authenticate }) {
  const router = express.Router({ mergeParams: true });

  router.use(authenticate);

  router.post(
    '/',
    requireRole('DOCTOR'),
    validate(appointmentIdParamSchema, 'params'),
    validate(createNoteSchema),
    asyncHandler(notesController.addNote)
  );

  router.get(
    '/',
    validate(appointmentIdParamSchema, 'params'),
    asyncHandler(notesController.listNotes)
  );

  router.patch(
    '/:noteId',
    requireRole('DOCTOR'),
    validate(noteParamsSchema, 'params'),
    validate(updateNoteSchema),
    asyncHandler(notesController.updateNote)
  );

  router.put(
    '/:noteId',
    requireRole('DOCTOR'),
    validate(noteParamsSchema, 'params'),
    validate(updateNoteSchema),
    asyncHandler(notesController.updateNote)
  );

  router.delete(
    '/:noteId',
    requireRole('DOCTOR'),
    validate(noteParamsSchema, 'params'),
    asyncHandler(notesController.deleteNote)
  );

  return router;
}

module.exports = { createNotesRouter };
