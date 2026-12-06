import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';

/** Where uploaded media lives. Local disk in development; S3-compatible storage in production. */
export interface Storage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  remove(keys: string[]): Promise<void>;
  /** Directory to serve from, for drivers that are served by the API itself. */
  localRoot?: string;
}

export function localDiskStorage(root: string): Storage {
  const base = resolve(root);
  const pathOf = (key: string) => {
    const p = resolve(join(base, key));
    if (!p.startsWith(base + sep)) throw new Error('invalid storage key');
    return p;
  };
  return {
    localRoot: base,
    async put(key, body) {
      const p = pathOf(key);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(p, body);
    },
    async remove(keys) {
      await Promise.all(keys.map((k) => rm(pathOf(k), { force: true })));
    },
  };
}
