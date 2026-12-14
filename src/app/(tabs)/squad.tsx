// Old tab route, kept so deep links, notifications and e2e flows still work. The tab itself is
// hidden (see _layout.tsx); the screen now lives in the Play hub.
import { Redirect } from 'expo-router';
import { LEGACY_TAB_REDIRECTS } from '../../features/lobby/playRoutes';

export default function LegacySquadTab() {
  return <Redirect href={LEGACY_TAB_REDIRECTS.squad} />;
}
