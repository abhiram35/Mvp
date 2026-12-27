# End-to-end encrypted DMs (v1) and read receipts

Migration `supabase/migrations/0043_e2ee_receipts.sql`, tests `supabase/tests/e2ee_test.sql`.
App: `src/features/chat/e2ee/` (crypto, keys, chat hook, info sheet, on-phone check, DM send helper),
`src/features/chat/receipts.ts`, `useReadReceipts.ts`.

## What's encrypted
- **1-to-1 chats (DMs).** Group / squad chats aren't yet (next step); they're protected in transit
  (TLS) and on the server, and the lock icon only appears in DMs.
- The note sent with a shared clip travels as its own DM message, so it's encrypted too. The clip
  link itself (`messages.clip_id`) is metadata the server needs to show the card.
- Not encrypted, by design: who talks to whom and when, read times, the chat list preview
  ("🔒 Encrypted message"), push notification text (the same placeholder).

## How it works
- **Keys.** Each phone makes an X25519 key pair with TweetNaCl (audited) on first sign-in
  (`E2EEKeeper`). The secret key is stored with expo-secure-store (Android Keystore / iOS Keychain,
  `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`) and never leaves the phone. The public key goes to
  `e2ee_keys` through `publish_e2ee_key`, which bumps `key_version` when it changes.
- **Messages.** `nacl.box` (X25519 + XSalsa20-Poly1305) with a fresh random 24-byte nonce from
  expo-crypto. The pair's shared key is the same from both sides, so sender and recipient can both
  read the message on their phones. Stored as `messages.enc = {v:1, n, c, sk, rk}` (base64) with
  `is_encrypted = true` and `body = '🔒 Encrypted message'`. The server checks the envelope's shape
  and that the chat is a DM; it can't decrypt.
- **Fallback.** If the other person hasn't opened an app version with encryption (no public key),
  messages go unencrypted and the chat says so ("Not end-to-end encrypted yet: Kira needs to
  update Vinq"). This is how WhatsApp rolled out too.
- **Verification.** The lock icon opens the safety number: 60 digits (12 groups of 5) from
  SHA-512 over each person's user id and public key, the same on both phones. Compare in person or
  on a call, then "Mark as verified" (stored on the phone).
- **Key changes.** The first key seen for someone is trusted (TOFU). If it later changes (they
  reinstalled or changed phones, or something is wrong), the chat shows "Kira's security code
  changed" with Verify / OK, and a previous verification is cleared.
- **New phone / reinstall.** Starts fresh: older messages show "This message was encrypted for
  another phone and can't be read here". One active phone per account in v1.

## Safety without reading chats
- **Before sending (on the phone):** the kindness nudge ("This might come across as rude") as
  before, plus a hard block for severe terms using the same list the server enforces
  (`get_blocked_terms()`).
- **Reports:** reporting an encrypted message attaches that message and the 4 before it, decrypted
  on the reporter's phone (`reports.evidence`, ≤ 4000 characters), and the report screen shows the
  reporter exactly what will be shared. Moderators see it under "From the reporter's phone".
- Blocks, friends-only DMs for under-18s, rate limits and bans work exactly as before (they don't
  need the text).

## Read receipts
`conversation_members.last_read_at` (already set when a chat is opened) is now in realtime. Under
my newest message: DM "Seen" / "Sent"; groups "Seen by Kira, Zed" / "Seen by Kira and 3 others".
Planned with the privacy settings: a switch to turn read receipts off (both ways, like WhatsApp).

## Not yet (v2)
- **Forward secrecy:** a Double Ratchet (Signal-style), so a stolen key can't read past messages.
- **Group chats** (sender keys), **multi-device**, and an optional PIN-protected key backup.
