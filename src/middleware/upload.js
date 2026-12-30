const crypto = require('node:crypto');
const fs = require('node:fs');
const multer = require('multer');
const { AppError } = require('../utils/AppError');
const { isAllowedUpload, getSafeExtension } = require('../utils/fileValidation');

function createReportUploadMiddleware({ uploadDir, maxFileSizeBytes, storageProvider = 'local' }) {
  let storage;
  if (storageProvider === 'vercel-blob') {
    storage = multer.memoryStorage();
  } else {
    fs.mkdirSync(uploadDir, { recursive: true });

    storage = multer.diskStorage({
      destination: (_req, _file, cb) => {
        cb(null, uploadDir);
      },
      filename: (_req, file, cb) => {
        const ext = getSafeExtension(file.mimetype, file.originalname);
        const uniqueName = `${crypto.randomUUID()}${ext}`;
        cb(null, uniqueName);
      },
    });
  }

  function fileFilter(_req, file, cb) {
    if (!isAllowedUpload(file.mimetype, file.originalname)) {
      return cb(
        new AppError(
          'Invalid file type. Only PDF, JPG/JPEG, and PNG files are allowed.',
          400,
          'INVALID_FILE_TYPE'
        )
      );
    }
    return cb(null, true);
  }

  const uploader = multer({
    storage,
    fileFilter,
    limits: {
      fileSize: maxFileSizeBytes,
      files: 1,
    },
  });

  return uploader.single('file');
}

module.exports = { createReportUploadMiddleware };
