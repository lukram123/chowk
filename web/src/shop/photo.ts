// Shrinks a photo on the phone before it is uploaded, so a 5 MB camera picture becomes a
// JPEG of a few hundred KB that loads quickly on the shop's page.

/** Longest side of the uploaded photo, in pixels. */
export const PHOTO_MAX_SIDE = 1280;
const QUALITY = 0.82;

export class PhotoUnreadable extends Error {
  constructor() {
    super('This file could not be read as a photo.');
    this.name = 'PhotoUnreadable';
  }
}

/** Width and height that fit inside `max` on the longest side, keeping the shape. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function decode(file: Blob): Promise<CanvasImageSource & { width: number; height: number }> {
  if ('createImageBitmap' in window) {
    try {
      // Browsers apply the camera's rotation (EXIF orientation) here by default.
      return await createImageBitmap(file);
    } catch {
      // Fall back to an <img>, which some browsers decode more formats with.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return Object.assign(img, { width: img.naturalWidth, height: img.naturalHeight });
  } catch {
    throw new PhotoUnreadable();
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Returns the photo as a JPEG in base64 (no data: prefix), at most PHOTO_MAX_SIDE pixels on its longest side. */
export async function shrinkPhoto(file: Blob): Promise<string> {
  if (!file.type.startsWith('image/')) throw new PhotoUnreadable();
  const image = await decode(file);
  const size = fitWithin(image.width, image.height, PHOTO_MAX_SIDE);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) throw new PhotoUnreadable();
  // White behind transparent PNGs, which JPEG cannot keep.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size.width, size.height);
  context.drawImage(image, 0, 0, size.width, size.height);
  if ('close' in image && typeof image.close === 'function') image.close();
  const dataUrl = canvas.toDataURL('image/jpeg', QUALITY);
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  if (!dataUrl.startsWith('data:image/jpeg') || base64.length === 0) throw new PhotoUnreadable();
  return base64;
}
