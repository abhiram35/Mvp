// Shrinks a picked photo before upload. Phone photos are often 3000–4000 px and several MB; the
// app never shows them that big, and full-size pictures make every list that shows them slower.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

/** The resize that keeps the longest side at most `max`, or null when the image is small enough. */
export function resizeFor(width: number, height: number, max: number): { width: number } | { height: number } | null {
  if (!(width > 0) || !(height > 0) || Math.max(width, height) <= max) return null;
  return width >= height ? { width: max } : { height: max };
}

/**
 * A JPEG copy of the image with its longest side at most `maxSide`, as a local file URI.
 * Large photos are downsampled while decoding, so the full-size image is never held in memory.
 */
export async function shrinkToJpeg(uri: string, maxSide: number, compress = 0.8): Promise<string> {
  const loaded = await ImageManipulator.manipulate(uri, { maxWidth: maxSide, maxHeight: maxSide }).renderAsync();
  const size = resizeFor(loaded.width, loaded.height, maxSide);
  const image = size ? await ImageManipulator.manipulate(loaded).resize(size).renderAsync() : loaded;
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress });
  return saved.uri;
}
