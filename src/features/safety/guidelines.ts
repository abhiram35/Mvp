import { Alert } from '../../lib/dialog';

export const COMMUNITY_GUIDELINES = [
  '• Respect every player. No harassment, bullying, threats or slurs.',
  '• No hate speech about race, religion, caste, gender, sexuality, region or disability.',
  '• No cheating, hacks, account selling or scams.',
  '• No spam, sexual content or sharing anyone’s personal info.',
  '• Keep it about the game. Losing is fine — raging at teammates isn’t.',
  '',
  'Report anything that breaks these rules. Block anyone you don’t want to hear from. Accounts that break the rules can be suspended or removed.',
].join('\n');

export function showCommunityGuidelines() {
  Alert.alert('Community guidelines', COMMUNITY_GUIDELINES);
}
