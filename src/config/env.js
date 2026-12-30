const path = require('node:path');
const dotenv = require('dotenv');

dotenv.config();

function toInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function toBool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return String(value).toLowerCase() === 'true' || String(value) === '1';
}

const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: toInt(process.env.PORT, 3000),
  corsOrigin: process.env.CORS_ORIGIN || '*',

  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: toInt(process.env.DB_PORT, 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'clinic_management',
    connectionLimit: toInt(process.env.DB_CONNECTION_LIMIT, 10),
  },

  jwt: {
    secret: process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'dev-only-insecure-secret-change-in-production'),
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  },

  bcryptRounds: toInt(process.env.BCRYPT_ROUNDS, 10),

  upload: {
    dir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || './uploads'),
    maxFileSizeBytes: toInt(process.env.MAX_FILE_SIZE_BYTES, 5 * 1024 * 1024),
  },

  email: {
    enabled: toBool(process.env.EMAIL_ENABLED, false),
    from: process.env.EMAIL_FROM || 'no-reply@clinic-api.local',
    host: process.env.SMTP_HOST || '',
    port: toInt(process.env.SMTP_PORT, 587),
    secure: toBool(process.env.SMTP_SECURE, false),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    connectionTimeoutMs: toInt(process.env.SMTP_CONNECTION_TIMEOUT_MS, 5000),
  },
};

function validateRuntimeConfig(cfg = config) {
  if (cfg.nodeEnv === 'production' && (!cfg.jwt.secret || cfg.jwt.secret.length < 32)) {
    throw new Error('JWT_SECRET must be set to a strong secret (at least 32 characters) in production.');
  }
}

module.exports = { config, validateRuntimeConfig };
