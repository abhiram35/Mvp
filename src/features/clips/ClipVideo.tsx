// Plays an uploaded clip (or a just-picked local video) inside the app with expo-video: fills its
// box, loops, no native controls. `playing` comes from the feed (only the clip on screen plays,
// and only while the Clips tab is focused).
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';

export function ClipVideo({ uri, playing, muted = false, fit = 'cover' }: { uri: string; playing: boolean; muted?: boolean; fit?: 'cover' | 'contain' }) {
  // Set once when the player is created (a new uri makes a new player).
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = muted;
  });

  useEffect(() => {
    if (playing) player.play();
    else player.pause();
  }, [player, playing]);

  return (
    <VideoView
      player={player}
      style={StyleSheet.absoluteFill}
      contentFit={fit}
      nativeControls={false}
      allowsPictureInPicture={false}
      accessible={false}
    />
  );
}
