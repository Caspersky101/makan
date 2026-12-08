import sharp, { type Metadata, type Sharp } from 'sharp';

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
  const phash = await dHash(base.clone());
  return { full: full.data, width: full.info.width, height: full.info.height, thumb, phash };
  } catch {
    throw new ImageError('cannot_decode');
  }
}

export const thumbKey = (key: string) => key.replace(/\.webp$/, '_t.webp');

/**
 * 64-bit difference hash as 16 hex characters. Survives re-compression and resizing, so the
 * same photo uploaded to two listings lands within a few bits (compare with Hamming distance).
 */
export async function dHash(img: Sharp): Promise<string | null> {
  const px = await img.greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
  let bits = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) bits = (bits << 1n) | (px[y * 9 + x]! > px[y * 9 + x + 1]! ? 1n : 0n);
  }
  // Flat pictures (a blank wall, a solid colour) hash to almost all zeros or ones and would match
  // each other; they carry no identity, so they get no hash.
  const ones = bits.toString(2).replace(/0/g, '').length;
  if (ones < 6 || ones > 58) return null;
  return bits.toString(16).padStart(16, '0');
}

/** Photos whose hashes differ by at most this many bits are treated as the same picture. */
export const PHASH_MAX_DISTANCE = 6;
