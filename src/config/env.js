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
    ssl: toBool(process.env.DB_SSL, false),
  },

  jwt: {
    secret: process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'dev-only-insecure-secret-change-in-production'),
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  },

  bcryptRounds: toInt(process.env.BCRYPT_ROUNDS, 10),

  upload: {
    dir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || './uploads'),
    maxFileSizeBytes: toInt(process.env.MAX_FILE_SIZE_BYTES, 5 * 1024 * 1024),
    storage: process.env.REPORT_STORAGE || 'local',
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

  if (!['local', 'vercel-blob'].includes(cfg.upload.storage)) {
    throw new Error('REPORT_STORAGE must be either "local" or "vercel-blob".');
  }

  if (cfg.nodeEnv === 'production') {
    const missingDbSettings = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME']
      .filter((name) => !process.env[name]);
    if (missingDbSettings.length > 0) {
      throw new Error(`Missing production database settings: ${missingDbSettings.join(', ')}.`);
    }

    if (
      cfg.upload.storage === 'vercel-blob' &&
      !process.env.BLOB_STORE_ID &&
      !process.env.BLOB_READ_WRITE_TOKEN
    ) {
      throw new Error('Connect a Vercel Blob store or set BLOB_READ_WRITE_TOKEN for report storage.');
    }
  }
}

module.exports = { config, validateRuntimeConfig };
