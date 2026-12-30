const fs = require('node:fs/promises');
const path = require('node:path');

const ALLOWED_FILE_TYPES = {
  'application/pdf': {
    extensions: ['.pdf'],
    defaultExt: '.pdf',
    matchesMagic(buffer) {
      // %PDF-
      return (
        buffer.length >= 5 &&
        buffer[0] === 0x25 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x44 &&
        buffer[3] === 0x46 &&
        buffer[4] === 0x2d
      );
    },
  },
  'image/jpeg': {
    extensions: ['.jpg', '.jpeg'],
    defaultExt: '.jpg',
    matchesMagic(buffer) {
      // FF D8 FF
      return (
        buffer.length >= 3 &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff
      );
    },
  },
  'image/png': {
    extensions: ['.png'],
    defaultExt: '.png',
    matchesMagic(buffer) {
      // 89 50 4E 47 0D 0A 1A 0A
      return (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    },
  },
};

function isAllowedUpload(mimeType, originalName) {
  const spec = ALLOWED_FILE_TYPES[mimeType];
  if (!spec) return false;
  const ext = path.extname(originalName || '').toLowerCase();
  return spec.extensions.includes(ext);
}

function getSafeExtension(mimeType, originalName) {
  const spec = ALLOWED_FILE_TYPES[mimeType];
  if (!spec) return '';
  const ext = path.extname(originalName || '').toLowerCase();
  return spec.extensions.includes(ext) ? ext : spec.defaultExt;
}

async function verifyFileSignature(filePath, mimeType) {
  const spec = ALLOWED_FILE_TYPES[mimeType];
  if (!spec) return false;

  const handle = await fs.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(8);
    const { bytesRead } = await handle.read(buffer, 0, 8, 0);
    return spec.matchesMagic(buffer.subarray(0, bytesRead));
  } finally {
    await handle.close();
  }
}

function verifyBufferSignature(buffer, mimeType) {
  const spec = ALLOWED_FILE_TYPES[mimeType];
  return Boolean(spec && Buffer.isBuffer(buffer) && spec.matchesMagic(buffer.subarray(0, 8)));
}

async function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    await fs.unlink(filePath);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error(`Failed to delete file ${filePath}:`, err.message);
    }
  }
}

function sanitizeDownloadFilename(originalName) {
  const base = path.basename(String(originalName || 'report'));
  const cleaned = base.replace(/[^\w.\- ]+/g, '_').trim();
  return cleaned || 'report';
}

function resolveInsideDir(baseDir, fileName) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, fileName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

module.exports = {
  ALLOWED_FILE_TYPES,
  isAllowedUpload,
  getSafeExtension,
  verifyFileSignature,
  verifyBufferSignature,
  safeUnlink,
  sanitizeDownloadFilename,
  resolveInsideDir,
};
