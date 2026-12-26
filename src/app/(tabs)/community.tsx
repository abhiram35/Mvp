// Old tab route: Community is now the home tab ("/"). Kept so deep links, notifications and e2e
// flows that open /community still land in the right place.
import { Redirect } from 'expo-router';
import { LEGACY_TAB_REDIRECTS } from '../../features/lobby/playRoutes';

export default function LegacyCommunityTab() {
  return <Redirect href={LEGACY_TAB_REDIRECTS.community} />;
}
