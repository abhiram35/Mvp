// "Your team needs 5 players" errors become a dialog that offers "Post an opening".
import { router } from 'expo-router';
import { Alert } from '../../lib/dialog';
import { errorMessage } from '../../lib/supabase';
import { SCRIM_RULES } from './logic';
import { isOwnShortRosterError } from './recruit';

export function alertScrimError(title: string, err: unknown, myTeamId: string | null | undefined): void {
  const message = errorMessage(err);
  if (myTeamId && isOwnShortRosterError(message)) {
    Alert.alert(
      `Your team needs ${SCRIM_RULES.minRoster} players`,
      'Scrims are 5v5. Post an opening and players can apply to fill your roster.',
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Post an opening', onPress: () => router.push({ pathname: '/teams/recruit', params: { team: myTeamId } }) },
      ],
    );
    return;
  }
  Alert.alert(title, message);
}
