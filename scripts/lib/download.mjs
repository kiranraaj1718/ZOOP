import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export async function hashFile(file, algorithm, encoding = 'hex') {
  const hash = createHash(algorithm);
  await pipeline(createReadStream(file), hash);
  return hash.digest(encoding);
}

export async function exists(file) {
  return stat(file).then(
    () => true,
    () => false,
  );
}

/**
 * Downloads a file and checks it. A file that fails the check is deleted, so it can never be used.
 * An earlier download is reused only if it still matches.
 */
export async function downloadVerified({ url, file, algorithm, checksum, encoding = 'hex' }) {
  const matches = async (candidate) => {
    const actual = await hashFile(candidate, algorithm, encoding);
    return encoding === 'hex' ? actual.toLowerCase() === checksum.toLowerCase() : actual === checksum;
  };
  if ((await exists(file)) && (await matches(file))) return { reused: true };

  await mkdir(path.dirname(file), { recursive: true });
  const partial = `${file}.partial`;
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(partial));

  if (!(await matches(partial))) {
    await rm(partial, { force: true });
    throw new Error(`Checksum mismatch, file deleted: ${url}`);
  }
  await rename(partial, file);
  return { reused: false };
}
