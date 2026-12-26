// Community post images: pick, shrink, upload to the public "community" bucket (migration 0026).
// Files live at community/<my id>/<uuid>.jpg; the server only accepts paths in the author's folder.
import * as Crypto from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { supabase } from '../../lib/supabase';

export const COMMUNITY_BUCKET = 'community';
export const MAX_POST_IMAGES = 4;
/** Longest side after resizing: sharp on a phone, a few hundred KB as JPEG. */
const MAX_SIDE = 1600;

export interface LocalImage {
  uri: string;
  width: number;
  height: number;
}

export function postImageUrl(path: string): string {
  return supabase.storage.from(COMMUNITY_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** The resize that keeps the longest side at most `max`, or null when the image is small enough. */
export function resizeFor(width: number, height: number, max = MAX_SIDE): { width: number } | { height: number } | null {
  if (!(width > 0) || !(height > 0) || Math.max(width, height) <= max) return null;
  return width >= height ? { width: max } : { height: max };
}

/** Photos from the library, at most `room`. Null when photo access was refused. */
export async function pickPostImages(room: number): Promise<LocalImage[] | null> {
  if (room <= 0) return [];
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return null;
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: room,
    quality: 1,
  });
  if (result.canceled) return [];
  return result.assets.slice(0, room).map((a) => ({ uri: a.uri, width: a.width, height: a.height }));
}

async function shrink(img: LocalImage): Promise<string> {
  const context = ImageManipulator.manipulate(img.uri);
  const size = resizeFor(img.width, img.height);
  if (size) context.resize(size);
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.75 });
  return saved.uri;
}

/**
 * Shrinks and uploads the images in order and returns their storage paths. If one fails, the ones
 * already uploaded are removed and the error is thrown.
 */
export async function uploadPostImages(userId: string, images: readonly LocalImage[]): Promise<string[]> {
  const paths: string[] = [];
  try {
    for (const img of images) {
      const uri = await shrink(img);
      const body = await (await fetch(uri)).arrayBuffer();
      const path = `${userId}/${Crypto.randomUUID().toLowerCase()}.jpg`;
      const { error } = await supabase.storage.from(COMMUNITY_BUCKET).upload(path, body, { contentType: 'image/jpeg', upsert: false });
      if (error) throw error;
      paths.push(path);
    }
    return paths;
  } catch (e) {
    void removePostImages(paths);
    throw e;
  }
}

/** Best effort: storage only lets me delete files in my own folder. */
export async function removePostImages(paths: readonly string[]): Promise<void> {
  if (paths.length === 0) return;
  try {
    await supabase.storage.from(COMMUNITY_BUCKET).remove([...paths]);
  } catch {
    // The server also queues a deleted post's images for removal.
  }
}
