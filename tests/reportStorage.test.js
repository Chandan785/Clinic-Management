const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { createReportStorage } = require('../src/services/reportStorage');

describe('Vercel Blob report storage', () => {
  it('stores, reads, and deletes private reports by a safe pathname', async () => {
    const report = Buffer.from('%PDF-1.4 test report');
    const calls = [];
    const blobClient = {
      BlobNotFoundError: class BlobNotFoundError extends Error {},
      async put(pathname, body, options) {
        calls.push({ method: 'put', pathname, body, options });
      },
      async get(pathname, options) {
        calls.push({ method: 'get', pathname, options });
        return { statusCode: 200, stream: Readable.toWeb(Readable.from([report])) };
      },
      async del(pathname, options) {
        calls.push({ method: 'del', pathname, options });
      },
    };
    const storage = createReportStorage({ provider: 'vercel-blob', blobClient });

    const pathname = await storage.store({
      buffer: report,
      mimetype: 'application/pdf',
      originalname: 'blood-panel.pdf',
    });
    const stream = await storage.open(pathname);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    await storage.remove(pathname);

    assert.match(pathname, /^reports\/[0-9a-f-]+\.pdf$/i);
    assert.deepEqual(Buffer.concat(chunks), report);
    assert.deepEqual(calls.map(({ method }) => method), ['put', 'get', 'del']);
    assert.ok(calls.every(({ options }) => options.access === 'private'));
    assert.equal(calls[0].body, report);
    assert.equal(await storage.open('../other-report.pdf'), null);
    await assert.rejects(storage.remove('../other-report.pdf'), /Invalid Vercel Blob pathname/);
  });
});
