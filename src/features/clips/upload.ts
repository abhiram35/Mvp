// Uploading a clip from the phone (migration 0033): pick a video (≤ 60 s), shrink it on the
// phone to at most 1080p (1080×1920 for vertical, like Reels / Shorts) at about 4.5 Mbit/s with
// location metadata removed, grab a poster frame, upload both to the public "clip-videos"
// bucket under my folder, then post it with post_upload_clip.
// A full minute is about 34 MB, under the Free plan's 50 MB per file. Smaller videos are never
// scaled up.
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { getVideoMetaData, Video } from 'react-native-compressor';
import { shrinkToJpeg } from '../../lib/images';
import { supabase } from '../../lib/supabase';

export const CLIP_BUCKET = 'clip-videos';
export const MAX_CLIP_SECONDS = 60;
const MAX_BYTES = 50 * 1024 * 1024;
/** Longest side in pixels: 1920 = 1080p (1080×1920 vertical, 1920×1080 landscape). */
export const MAX_SIDE = 1920;
/** Target video bitrate: about 34 MB a minute at 1080p, inside the 50 MB file limit. */
export const BITRATE = 4_500_000;

export interface PickedClipVideo {
  uri: string;
  durationS: number;
}

export type PickResult = { ok: true; video: PickedClipVideo } | { ok: false; reason: 'cancelled' | 'denied' | 'too_long' };

export type UploadStage = 'compressing' | 'uploading' | 'posting';

/** Public URL of a file in the clip-videos bucket. */
export function clipFileUrl(path: string): string {
  return supabase.storage.from(CLIP_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** One video from the library, at most 60 seconds long. */
export async function pickClipVideo(): Promise<PickResult> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return { ok: false, reason: 'denied' };
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['videos'],
    allowsMultipleSelection: false,
    videoMaxDuration: MAX_CLIP_SECONDS,
    quality: 1,
  });
  if (result.canceled || !result.assets[0]) return { ok: false, reason: 'cancelled' };
  const asset = result.assets[0];
  const durationS = (asset.duration ?? 0) / 1000;
  if (durationS > MAX_CLIP_SECONDS + 1) return { ok: false, reason: 'too_long' };
  return { ok: true, video: { uri: asset.uri, durationS } };
}

async function upload(path: string, uri: string, contentType: string): Promise<void> {
  const body = await (await fetch(uri)).arrayBuffer();
  if (body.byteLength > MAX_BYTES) throw new Error('That video is too big even after shrinking. Try a shorter clip.');
  const { error } = await supabase.storage.from(CLIP_BUCKET).upload(path, body, { contentType, upsert: false });
  if (error) throw error;
}

/**
 * Shrinks, uploads and posts the clip; returns the new clip's id. On any failure the files that
 * were already uploaded are removed and the error is thrown.
 */
export async function uploadClip(
  myId: string,
  video: PickedClipVideo,
  meta: { gameId: string; title: string; caption: string | null; tournamentId: string | null; sensitive: boolean },
  onStage: (stage: UploadStage, progress?: number) => void,
): Promise<string> {
  onStage('compressing', 0);
  const compressed = await Video.compress(
    video.uri,
    { compressionMethod: 'manual', maxSize: MAX_SIDE, bitrate: BITRATE, preserveMetadata: false, progressDivider: 5 },
    (p) => onStage('compressing', p),
  );
  const info = (await getVideoMetaData(compressed).catch(() => null)) as { width?: number; height?: number; duration?: number } | null;
  const durationS = Math.max(1, Math.min(MAX_CLIP_SECONDS, Number(info?.duration) || video.durationS || 1));

  let thumbUri: string | null = null;
  try {
    const frame = await VideoThumbnails.getThumbnailAsync(compressed, { time: Math.min(1000, durationS * 500), quality: 0.8 });
    thumbUri = await shrinkToJpeg(frame.uri, 1080, 0.8);
  } catch {
    thumbUri = null; // the feed falls back to game art
  }

  const id = Crypto.randomUUID().toLowerCase();
  const videoPath = `${myId}/${id}.mp4`;
  const thumbPath = thumbUri ? `${myId}/${Crypto.randomUUID().toLowerCase()}.jpg` : null;
  const uploaded: string[] = [];
  try {
    onStage('uploading');
    await upload(videoPath, compressed, 'video/mp4');
    uploaded.push(videoPath);
    if (thumbUri && thumbPath) {
      await upload(thumbPath, thumbUri, 'image/jpeg');
      uploaded.push(thumbPath);
    }
    onStage('posting');
    const { data, error } = await supabase.rpc('post_upload_clip', {
      p_video_path: videoPath,
      p_thumb_path: thumbPath && uploaded.includes(thumbPath) ? thumbPath : null,
      p_duration_s: Math.round(durationS * 10) / 10,
      p_width: typeof info?.width === 'number' ? Math.round(info.width) : null,
      p_height: typeof info?.height === 'number' ? Math.round(info.height) : null,
      p_game_id: meta.gameId,
      p_title: meta.title.trim(),
      p_caption: meta.caption?.trim() ? meta.caption.trim() : null,
      p_tournament_id: meta.tournamentId,
      p_is_sensitive: meta.sensitive,
    });
    if (error) throw error;
    const clipId = typeof data === 'string' ? data : Array.isArray(data) ? String(data[0] ?? '') : '';
    if (!clipId) throw new Error('The clip was not saved. Please try again.');
    return clipId;
  } catch (e) {
    if (uploaded.length) void supabase.storage.from(CLIP_BUCKET).remove(uploaded).catch(() => undefined);
    throw e;
  }
}
