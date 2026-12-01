import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';

/**
 * Where uploaded files live. Local disk for now; an S3-compatible implementation only needs these three methods
 * (and `publicUrl` pointing at the bucket/CDN).
 */
export interface Storage {
  put(name: string, data: Buffer): Promise<void>;
  get(name: string): Promise<Buffer>;
  remove(names: string[]): Promise<void>;
  publicUrl(name: string): string;
}

const SAFE_NAME = /^[a-z0-9][a-z0-9._-]{0,120}$/;

function resolveName(name: string) {
  if (!SAFE_NAME.test(name)) throw new Error(`Unsafe storage name: ${name}`);
  return path.join(config.uploads.dir, name);
}

export const localDisk: Storage = {
  async put(name, data) {
    await mkdir(config.uploads.dir, { recursive: true });
    await writeFile(resolveName(name), data);
  },
  get: (name) => readFile(resolveName(name)),
  async remove(names) {
    await Promise.all(names.map((n) => rm(resolveName(n), { force: true })));
  },
  publicUrl: (name) => `${config.uploads.publicPath}/${name}`,
};

export const storage: Storage = localDisk;
