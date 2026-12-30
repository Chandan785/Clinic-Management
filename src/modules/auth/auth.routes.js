const express = require('express');
const { asyncHandler } = require('../../utils/asyncHandler');
const { validate } = require('../../middleware/validate');
const { registerSchema, loginSchema } = require('./auth.schema');

function createAuthRouter({ authController, authenticate }) {
  const router = express.Router();

  router.post('/register', validate(registerSchema), asyncHandler(authController.register));
  router.post('/login', validate(loginSchema), asyncHandler(authController.login));
  router.get('/me', authenticate, asyncHandler(authController.me));

  return router;
}

module.exports = { createAuthRouter };
