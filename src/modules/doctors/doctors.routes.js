const express = require('express');
const { asyncHandler } = require('../../utils/asyncHandler');
const { validate } = require('../../middleware/validate');
const { doctorIdParamSchema, searchDoctorsQuerySchema } = require('./doctors.schema');

function createDoctorsRouter({ doctorsController }) {
  const router = express.Router();

  router.get('/', validate(searchDoctorsQuerySchema, 'query'), asyncHandler(doctorsController.searchDoctors));
  router.get('/:id', validate(doctorIdParamSchema, 'params'), asyncHandler(doctorsController.getDoctorById));

  return router;
}

module.exports = { createDoctorsRouter };
