/**
 * A small client for S3-compatible object storage (Cloudflare R2, Backblaze B2, MinIO, AWS S3), for the off-site
 * copy of the encrypted backups. Requests are signed with AWS Signature Version 4 and sent with Node's fetch:
 * no SDK and nothing provider-specific. Path-style addresses (endpoint/bucket/key) are used, which all of them accept.
 *
 * Only what the backups need: put, get, head, list and delete. Errors name the operation, the object and the
 * storage's error code, never the keys.
 */
import { createHash, createHmac } from 'node:crypto';

const EMPTY_SHA256 = createHash('sha256').update('').digest('hex');
const sha256Hex = (data) => createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();

/** RFC 3986 encoding as S3 expects: everything but A-Z a-z 0-9 - _ . ~ is escaped. */
export function uriEncode(text, keepSlash = false) {
  return [...Buffer.from(String(text), 'utf8')]
    .map((byte) => {
      const char = String.fromCharCode(byte);
      if (/[A-Za-z0-9\-_.~]/.test(char) || (keepSlash && char === '/')) return char;
      return `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
    })
    .join('');
}

/**
 * Signs one request (AWS Signature Version 4). Returns the headers to send, including Authorization.
 * `headers` must hold `host`; names are matched in lower case. `payloadHash` is the hex SHA-256 of the body.
 */
export function signRequest({
  method,
  path,
  query = {},
  headers,
  payloadHash,
  region,
  service = 's3',
  accessKeyId,
  secretAccessKey,
  date,
}) {
  const amzDate = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const all = { ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)])) };
  all['x-amz-date'] = amzDate;
  all['x-amz-content-sha256'] = payloadHash;
  const names = Object.keys(all).sort();
  const canonicalHeaders = names.map((name) => `${name}:${all[name].trim().replace(/\s+/g, ' ')}\n`).join('');
  const signedHeaders = names.join(';');
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((k) => `${uriEncode(k)}=${uriEncode(query[k])}`)
    .join('&');
  const canonicalRequest = [method, uriEncode(path, true), canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join(
    '\n',
  );
  const scope = `${day}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, day), region), service), 'aws4_request');
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  return {
    ...all,
    authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

const xmlText = (text) =>
  text.replace(
    /&(lt|gt|amp|quot|apos|#\d+);/g,
    (_, e) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[e] ?? String.fromCharCode(Number(e.slice(1))),
  );
const tag = (xml, name) => {
  const match = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return match ? xmlText(match[1]) : null;
};

/** The settings the backups read from the environment, checked. Never returns or prints the secret. */
export function s3SettingsFrom(env) {
  const missing = ['BACKUP_S3_ENDPOINT', 'BACKUP_S3_BUCKET', 'BACKUP_S3_ACCESS_KEY_ID', 'BACKUP_S3_SECRET_ACCESS_KEY'].filter(
    (name) => !env[name],
  );
  if (missing.length) throw new Error(`BACKUP_STORAGE=s3 needs ${missing.join(', ')} in the environment.`);
  const endpoint = new URL(env.BACKUP_S3_ENDPOINT);
  if (endpoint.protocol !== 'https:' && !['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname))
    throw new Error('BACKUP_S3_ENDPOINT must use https (plain http only for a storage on this computer).');
  const prefix = (env.BACKUP_S3_PREFIX ?? 'bell/').replace(/^\/+/, '');
  return {
    endpoint: endpoint.origin,
    bucket: env.BACKUP_S3_BUCKET,
    region: env.BACKUP_S3_REGION || 'auto',
    prefix: prefix && !prefix.endsWith('/') ? `${prefix}/` : prefix,
    accessKeyId: env.BACKUP_S3_ACCESS_KEY_ID,
    secretAccessKey: env.BACKUP_S3_SECRET_ACCESS_KEY,
  };
}

/**
 * The client. `fetchImpl` and `now` are for tests. Transient failures (network, 5xx, 429) are tried three times.
 */
export function createS3Client({
  endpoint,
  bucket,
  region = 'auto',
  accessKeyId,
  secretAccessKey,
  fetchImpl = fetch,
  now = () => new Date(),
  attempts = 3,
}) {
  const base = new URL(endpoint);

  async function request(method, key, { query = {}, body = null, payloadHash, headers = {}, okStatuses = [] } = {}) {
    const path = `/${bucket}${key === null ? '' : `/${key}`}`;
    const search = Object.keys(query)
      .sort()
      .map((k) => `${uriEncode(k)}=${uriEncode(query[k])}`)
      .join('&');
    const url = `${base.origin}${uriEncode(path, true)}${search ? `?${search}` : ''}`;
    let lastError;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const signed = signRequest({
        method,
        path,
        query,
        headers: { host: base.host, ...headers, ...(body ? { 'content-length': body.length } : {}) },
        payloadHash: payloadHash ?? (body ? sha256Hex(body) : EMPTY_SHA256),
        region,
        accessKeyId,
        secretAccessKey,
        date: now(),
      });
      // fetch sets Host and Content-Length itself and refuses them as headers; they were signed all the same.
      const sent = Object.fromEntries(Object.entries(signed).filter(([name]) => name !== 'host' && name !== 'content-length'));
      let response;
      try {
        response = await fetchImpl(url, { method, headers: sent, body: body ?? undefined });
      } catch (error) {
        lastError = new Error(`S3 ${method} ${key ?? bucket}: ${error.cause?.code ?? error.message}`);
        if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 200 * 2 ** attempt));
        continue;
      }
      if (response.ok || okStatuses.includes(response.status)) return response;
      const text = await response.text().catch(() => '');
      lastError = new Error(`S3 ${method} ${key ?? bucket}: ${response.status} ${tag(text, 'Code') ?? response.statusText}`);
      lastError.status = response.status;
      lastError.code = tag(text, 'Code');
      if (!(response.status >= 500 || response.status === 429) || attempt === attempts) throw lastError;
      await new Promise((resolve) => setTimeout(resolve, 200 * 2 ** attempt));
    }
    throw lastError;
  }

  return {
    /** Uploads a buffer. The storage refuses the upload when the body does not match `sha256`. */
    async put(key, body, { sha256 = sha256Hex(body), contentType = 'application/octet-stream' } = {}) {
      const response = await request('PUT', key, { body, payloadHash: sha256, headers: { 'content-type': contentType } });
      return { etag: response.headers.get('etag') };
    },
    async get(key) {
      const response = await request('GET', key);
      return Buffer.from(await response.arrayBuffer());
    },
    /** Size and tag of an object, or null when there is none. */
    async head(key) {
      const response = await request('HEAD', key, { okStatuses: [404] });
      if (response.status === 404) return null;
      return { size: Number(response.headers.get('content-length')), etag: response.headers.get('etag') };
    },
    /** Every object under a prefix (all pages). */
    async list(prefix) {
      const items = [];
      let token = null;
      do {
        const query = { 'list-type': '2', prefix, ...(token ? { 'continuation-token': token } : {}) };
        const xml = await (await request('GET', null, { query })).text();
        for (const [, block] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g))
          items.push({ key: tag(block, 'Key'), size: Number(tag(block, 'Size')), lastModified: tag(block, 'LastModified') });
        token = tag(xml, 'IsTruncated') === 'true' ? tag(xml, 'NextContinuationToken') : null;
      } while (token);
      return items;
    },
    async delete(key) {
      await request('DELETE', key, { okStatuses: [404] });
    },
  };
}
