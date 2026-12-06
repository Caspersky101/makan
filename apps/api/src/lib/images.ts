import sharp, { type Metadata } from 'sharp';

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const ACCEPTED = new Set(['jpeg', 'png', 'webp', 'avif', 'heif']);

export class ImageError extends Error {}

/**
 * Normalise an uploaded photo: honour EXIF orientation, then re-encode to WebP.
 * Re-encoding drops all metadata, including the GPS position embedded by phone cameras,
 * which would otherwise leak the owner's exact whereabouts (and the unit inside the building).
 */
export async function processPhoto(input: Buffer) {
  let meta: Metadata;
  try {
    meta = await sharp(input).metadata();
  } catch {
    throw new ImageError('not_an_image');
  }
  if (!meta.format || !ACCEPTED.has(meta.format)) throw new ImageError('unsupported_format');
  if ((meta.width ?? 0) < 400 || (meta.height ?? 0) < 300) throw new ImageError('too_small');

  try {
  const base = sharp(input, { failOn: 'error', limitInputPixels: 80_000_000 }).rotate();
  const [full, thumb] = await Promise.all([
    base.clone().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true }),
    base.clone().resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true }).webp({ quality: 72 }).toBuffer(),
  ]);
  return { full: full.data, width: full.info.width, height: full.info.height, thumb };
  } catch {
    throw new ImageError('cannot_decode');
  }
}

export const thumbKey = (key: string) => key.replace(/\.webp$/, '_t.webp');
