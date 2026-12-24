/**
 * An in-memory S3-compatible server for the backup tests. Like real storage it refuses a body whose SHA-256 does
 * not match `x-amz-content-sha256`, and it checks each request's signature (recomputed from what arrived, so a
 * header signed but not sent, or sent but not signed, fails). `fail(predicate)` makes matching requests fail.
 */
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { signRequest } from '../lib/s3.mjs';

export async function startFakeS3({ bucket, accessKeyId, secretAccessKey, region = 'auto' }) {
  const objects = new Map();
  const log = [];
  let failures = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, 'http://fake');
    const [, name, ...rest] = decodeURIComponent(url.pathname).split('/');
    const key = rest.join('/');
    const reply = (status, text = '', headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/xml', ...headers });
      res.end(req.method === 'HEAD' ? undefined : text);
    };
    const error = (status, code) => reply(status, `<?xml version="1.0"?><Error><Code>${code}</Code></Error>`);
    log.push({ method: req.method, key, query: url.search });

    // The signature, recomputed from what arrived.
    const auth = req.headers.authorization ?? '';
    const signed = auth.match(/SignedHeaders=([^,]+)/)?.[1]?.split(';') ?? [];
    const amzDate = req.headers['x-amz-date'] ?? '';
    const date = new Date(
      `${amzDate.slice(0, 4)}-${amzDate.slice(4, 6)}-${amzDate.slice(6, 8)}T${amzDate.slice(9, 11)}:${amzDate.slice(11, 13)}:${amzDate.slice(13, 15)}Z`,
    );
    const headers = Object.fromEntries(signed.filter((h) => !h.startsWith('x-amz-')).map((h) => [h, req.headers[h] ?? '']));
    const query = Object.fromEntries(url.searchParams.entries());
    const expected = signRequest({
      method: req.method,
      path: decodeURIComponent(url.pathname),
      query,
      headers,
      payloadHash: req.headers['x-amz-content-sha256'],
      region,
      accessKeyId,
      secretAccessKey,
      date,
    }).authorization;
    if (auth !== expected) return error(403, 'SignatureDoesNotMatch');
    if (name !== bucket) return error(404, 'NoSuchBucket');

    const failure = failures.find((f) => f.when({ method: req.method, key, query }));
    if (failure) {
      failure.times -= 1;
      if (failure.times <= 0) failures = failures.filter((f) => f !== failure);
      return error(failure.status, failure.code);
    }

    if (req.method === 'PUT') {
      if (createHash('sha256').update(body).digest('hex') !== req.headers['x-amz-content-sha256'])
        return error(400, 'XAmzContentSHA256Mismatch');
      objects.set(key, { body, modified: new Date() });
      return reply(200, '', { etag: `"${createHash('md5').update(body).digest('hex')}"` });
    }
    if (req.method === 'GET' && key === '' && query['list-type'] === '2') {
      const keys = [...objects.keys()].filter((k) => k.startsWith(query.prefix ?? '')).sort();
      const start = query['continuation-token'] ? Number(query['continuation-token']) : 0;
      const page = keys.slice(start, start + 2);
      const more = start + 2 < keys.length;
      const contents = page
        .map(
          (k) =>
            `<Contents><Key>${k.replace(/&/g, '&amp;')}</Key><Size>${objects.get(k).body.length}</Size><LastModified>${objects.get(k).modified.toISOString()}</LastModified></Contents>`,
        )
        .join('');
      return reply(
        200,
        `<ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${start + 2}</NextContinuationToken>` : ''}${contents}</ListBucketResult>`,
      );
    }
    const object = objects.get(key);
    if (req.method === 'GET')
      return object ? reply(200, object.body, { 'content-type': 'application/octet-stream' }) : error(404, 'NoSuchKey');
    if (req.method === 'HEAD') {
      if (!object) return reply(404);
      res.writeHead(200, { 'content-length': object.body.length, etag: '"x"' });
      return res.end();
    }
    if (req.method === 'DELETE') {
      objects.delete(key);
      return reply(204);
    }
    return error(405, 'MethodNotAllowed');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    endpoint: `http://127.0.0.1:${server.address().port}`,
    objects,
    log,
    fail: (when, { status = 500, code = 'InternalError', times = Infinity } = {}) => failures.push({ when, status, code, times }),
    clearFailures: () => (failures = []),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
