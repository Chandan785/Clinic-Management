const jwt = require('jsonwebtoken');
const { AppError } = require('../utils/AppError');

function createAuthMiddleware(jwtSecret) {
  function authenticate(req, _res, next) {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');

    if (scheme !== 'Bearer' || !token) {
      return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    }

    try {
      const payload = jwt.verify(token, jwtSecret);
      req.user = {
        id: Number(payload.sub),
        role: payload.role,
        email: payload.email,
        name: payload.name,
      };
      return next();
    } catch (_err) {
      return next(new AppError('Invalid or expired authentication token.', 401, 'INVALID_TOKEN'));
    }
  }

  return { authenticate };
}

function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          `Access denied. Required role: ${allowedRoles.join(' or ')}.`,
          403,
          'FORBIDDEN'
        )
      );
    }
    return next();
  };
}

module.exports = { createAuthMiddleware, requireRole };
