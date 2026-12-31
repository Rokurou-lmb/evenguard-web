import { MAX_PICTURE_MB, PICTURE_TYPES } from "../shared/types.js";

const MAX_SIDE = 2048;

/** The size to draw a picture at, so that neither side is longer than the limit. */
export function fit(width: number, height: number, max = MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Makes a large picture smaller. A photo is always drawn again, which leaves out the place where it was taken.
 * A GIF stays as it is, because drawing it would stop the animation.
 */
export async function shrink(file: File): Promise<Blob> {
  if (!PICTURE_TYPES.includes(file.type)) throw new Error(`"${file.name}" is not a JPEG, PNG, WebP or GIF picture.`);
  const picture = file.type === "image/gif" ? file : await redraw(file);
  if (picture.size > MAX_PICTURE_MB * 1024 * 1024) throw new Error(`"${file.name}" is larger than ${MAX_PICTURE_MB} MB.`);
  return picture;
}

async function redraw(file: File): Promise<Blob> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error(`"${file.name}" can't be read as a picture.`);
  });
  const size = fit(image.width, image.height);
  if (file.type === "image/png" && size.width === image.width) return file;
  const canvas = document.createElement("canvas");
  Object.assign(canvas, size);
  canvas.getContext("2d")!.drawImage(image, 0, 0, size.width, size.height);
  image.close();
  // A browser that can't write WebP answers with a PNG.
  const drawn = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, file.type, 0.88));
  if (!drawn) throw new Error(`"${file.name}" could not be made smaller.`);
  return drawn;
}
