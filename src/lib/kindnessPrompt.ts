import { Alert } from 'react-native';
import { isHarsh } from './kindness';

/**
 * Resolves true to go ahead. When the text looks harsh, first asks
 * "This might come across as rude. Edit or post anyway?"; Edit (or dismissing) resolves false.
 */
export function confirmKindness(...texts: (string | null | undefined)[]): Promise<boolean> {
  if (!texts.some((t) => isHarsh(t))) return Promise.resolve(true);
  return new Promise((resolve) => {
    Alert.alert(
      'This might come across as rude',
      'Vinq works best when everyone feels welcome. Want to edit it first?',
      [
        { text: 'Edit', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Post anyway', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
