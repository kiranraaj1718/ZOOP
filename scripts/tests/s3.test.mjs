import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { createS3Client, s3SettingsFrom, signRequest, uriEncode } from '../lib/s3.mjs';
import { startFakeS3 } from './fake-s3.mjs';

// The worked examples of AWS's "Signature Version 4: authenticating requests" documentation for S3, with the
// documentation's example key. They prove the signing independently of the fake server below.
const AWS_EXAMPLE = {
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  region: 'us-east-1',
  date: new Date('2013-05-24T00:00:00Z'),
};
const EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

test('signing matches the AWS example for GET Object', () => {
  const headers = signRequest({
    ...AWS_EXAMPLE,
    method: 'GET',
    path: '/test.txt',
    headers: { host: 'examplebucket.s3.amazonaws.com', range: 'bytes=0-9' },
    payloadHash: EMPTY,
  });
  assert.match(headers.authorization, /SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,/);
  assert.match(headers.authorization, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
});

test('signing matches the AWS example for a listing with a query', () => {
  const headers = signRequest({
    ...AWS_EXAMPLE,
    method: 'GET',
    path: '/',
    query: { 'max-keys': '2', prefix: 'J' },
    headers: { host: 'examplebucket.s3.amazonaws.com' },
    payloadHash: EMPTY,
  });
  assert.match(headers.authorization, /Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7$/);
});

test('names are escaped as S3 expects, slashes kept in paths', () => {
  assert.equal(uriEncode('a b/c~d', true), 'a%20b/c~d');
  assert.equal(uriEncode('a/b'), 'a%2Fb');
});

test('settings: missing values are named, plain http only for this computer, no secret in the message', () => {
  assert.throws(
    () => s3SettingsFrom({ BACKUP_S3_ENDPOINT: 'https://x.example' }),
    /BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY_ID, BACKUP_S3_SECRET_ACCESS_KEY/,
  );
  const env = {
    BACKUP_S3_ENDPOINT: 'http://storage.example',
    BACKUP_S3_BUCKET: 'b',
    BACKUP_S3_ACCESS_KEY_ID: 'id',
    BACKUP_S3_SECRET_ACCESS_KEY: 'very-secret',
  };
  assert.throws(
    () => s3SettingsFrom(env),
    (error) => /must use https/.test(error.message) && !error.message.includes('very-secret'),
  );
  const local = s3SettingsFrom({ ...env, BACKUP_S3_ENDPOINT: 'http://127.0.0.1:9000', BACKUP_S3_PREFIX: 'school' });
  assert.equal(local.prefix, 'school/');
  assert.equal(local.region, 'auto');
});

test('put, head, get, list over several pages, delete; a damaged upload is refused', async () => {
  const keys = { accessKeyId: 'test-id', secretAccessKey: randomBytes(16).toString('hex') };
  const fake = await startFakeS3({ bucket: 'bell-backups', ...keys });
  try {
    const s3 = createS3Client({ endpoint: fake.endpoint, bucket: 'bell-backups', ...keys });
    const data = randomBytes(50_000);
    await s3.put('bell/daily/x/a b.enc', data);
    assert.deepEqual((await s3.head('bell/daily/x/a b.enc')).size, data.length);
    assert.equal(await s3.head('bell/daily/x/none'), null);
    assert.ok((await s3.get('bell/daily/x/a b.enc')).equals(data));
    for (const name of ['b', 'c', 'd', 'e']) await s3.put(`bell/daily/x/${name}`, Buffer.from(name));
    assert.equal((await s3.list('bell/daily/')).length, 5);
    await assert.rejects(s3.put('bell/daily/x/f', data, { sha256: 'a'.repeat(64) }), /400 XAmzContentSHA256Mismatch/);
    await s3.delete('bell/daily/x/b');
    assert.equal((await s3.list('bell/')).length, 4);
    const wrong = createS3Client({
      endpoint: fake.endpoint,
      bucket: 'bell-backups',
      accessKeyId: 'test-id',
      secretAccessKey: 'wrong',
    });
    await assert.rejects(
      wrong.get('bell/daily/x/c'),
      (error) => /403 SignatureDoesNotMatch/.test(error.message) && !error.message.includes('wrong'),
    );
  } finally {
    await fake.close();
  }
});

test('a passing storage error is tried again; a lasting one is reported', async () => {
  const keys = { accessKeyId: 'test-id', secretAccessKey: 'k' };
  const fake = await startFakeS3({ bucket: 'b', ...keys });
  try {
    const s3 = createS3Client({ endpoint: fake.endpoint, bucket: 'b', ...keys });
    fake.fail(({ method }) => method === 'PUT', { status: 503, code: 'SlowDown', times: 1 });
    await s3.put('k1', Buffer.from('x'));
    assert.ok(fake.objects.has('k1'));
    fake.fail(({ method }) => method === 'PUT', { status: 500 });
    await assert.rejects(s3.put('k2', Buffer.from('y')), /500 InternalError/);
    assert.equal(fake.objects.has('k2'), false);
  } finally {
    await fake.close();
  }
});
