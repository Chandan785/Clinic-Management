const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { Readable } = require('node:stream');
const { getSafeExtension, resolveInsideDir, safeUnlink } = require('../utils/fileValidation');

function createReportStorage({ uploadDir, provider = 'local', blobClient }) {
  if (provider === 'local') {
    return {
      async store(file) {
        return file.filename;
      },
      async open(storedName) {
        const filePath = resolveInsideDir(uploadDir, storedName);
        if (!filePath) return null;

        try {
          await fsp.access(filePath);
          return fs.createReadStream(filePath);
        } catch (err) {
          if (err.code === 'ENOENT') return null;
          throw err;
        }
      },
      async remove(storedName) {
        const filePath = resolveInsideDir(uploadDir, storedName);
        await safeUnlink(filePath);
      },
    };
  }

  if (provider === 'vercel-blob') {
    const blob = blobClient || require('@vercel/blob');
    const { BlobNotFoundError, del, get, put } = blob;

    return {
      async store(file) {
        const pathname = `reports/${crypto.randomUUID()}${getSafeExtension(file.mimetype, file.originalname)}`;
        await put(pathname, file.buffer, {
          access: 'private',
          addRandomSuffix: false,
          contentType: file.mimetype,
        });
        return pathname;
      },
      async open(storedName) {
        if (!/^reports\/[0-9a-f-]+\.(pdf|jpg|jpeg|png)$/i.test(storedName)) return null;
        try {
          const result = await get(storedName, { access: 'private' });
          return result?.statusCode === 200 ? Readable.fromWeb(result.stream) : null;
        } catch (err) {
          if (BlobNotFoundError && err instanceof BlobNotFoundError) return null;
          throw err;
        }
      },
      async remove(storedName) {
        if (!/^reports\/[0-9a-f-]+\.(pdf|jpg|jpeg|png)$/i.test(storedName)) {
          throw new Error('Invalid Vercel Blob pathname for a medical report.');
        }
        await del(storedName, { access: 'private' });
      },
    };
  }

  throw new Error(`Unsupported report storage provider: ${provider}`);
}

module.exports = { createReportStorage };
