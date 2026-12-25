# Vinq launch pack (Google Play first, iPhone later)

Everything needed to get Vinq through Google Play review and India's data-protection rules, based on what the code does
today (migrations `0001`–`0020`, Edge Functions, `src/`, `relay/`). Placeholders look like `[CONTACT EMAIL]`; search for
`[` in these files and in `site/` and fill every one before publishing.

| File | What it is |
| --- | --- |
| [privacy-policy.md](privacy-policy.md) → `site/privacy.html` | Privacy policy with the full data inventory |
| [terms.md](terms.md) → `site/terms.html` | Terms of service and Community Rules |
| [delete-account.md](delete-account.md) → `site/delete-account.html` | Public account-deletion page Play requires |
| `site/index.html` | Small landing page linking the three (use it as the Play "website") |
| [play-store-listing.md](play-store-listing.md) | Name, descriptions, category, screenshot shot-list, feature graphic brief |
| [play-data-safety.md](play-data-safety.md) | Data safety form, question by question, and the other App content declarations |
| [content-rating.md](content-rating.md) | IARC questionnaire answers |

The `.md` files are the source; the `site/*.html` pages carry the same text. If you edit one, edit the other.

## Decisions for the owner (make these first)

### 1. Minimum age: DECIDED (December 2026)

**Decision:** minimum age **13**; players aged **13–17 need parental consent**. This is option B below.

**What the database does** (`supabase/migrations/0021_age_consent.sql`, details in [../SECURITY.md](../SECURITY.md)): birth
month and year only; under-13 refused; 13–17 locked out of every social write until a parent approves with a code from their
own Vinq account (at least 7 days old, confirmed email); parents can withdraw approval or delete the child's account; teens
and adults are separate communities (content, profiles, teams, tournaments and new contact); no usage events for under-18s.
The app still needs the matching screens.

**Open legal risk (get this reviewed before relying on it).** Under the DPDP Act a "child" is anyone **under 18**, and
processing a child's data needs **verifiable consent of a parent** first (section 9(1)); tracking, behavioural monitoring and
targeted advertising aimed at children are banned (section 9(3)). Rule 10 expects the parent to be confirmed as an
identifiable adult using details already held reliably or an identity/age token (for example through DigiLocker). **The
implemented method relies on a self-declared birth month and a code, so it probably does not meet that standard**: a teen
could open a second account, claim to be an adult and approve themselves. Most of these obligations apply from **about 13–14
May 2027** (18-month transition). Before then, either add a Rule 10 method to `approve_child_with_code` (a verification
provider, with its cost) or move to 18+.

| Option | Status |
| --- | --- |
| A. 18+ only at launch | Not chosen. Still the fallback if consent cannot be verified in time |
| **B. 13+ with parental consent** | **Chosen.** Built with a parent-account code; identity verification of the parent is not built |
| C. Keep the old sign-up checkbox | Rejected |

Play Console target audience: **13–15, 16–17 and 18+**. Never pick any age under 13 (that brings in the Families policy).
The Terms (`terms.md`, `site/terms.html`), the sign-up checkbox and the Data safety answers (birth month and year are now
collected) must be updated to match.

### 2. Other decisions
1. **Legal identity and contact:** the name to publish (Play shows the developer name and, for personal accounts, may show
   your address), a dedicated contact email (`[CONTACT EMAIL]`), and the **Grievance Officer** (you, by name). Indian IT
   Rules require intermediaries to publish a Grievance Officer, acknowledge complaints within 24 hours and resolve them within
   15 days.
2. **Retention periods** for usage events, crash reports, feedback and moderation records (the policy suggests 12 months),
   then add the clean-up job (Gaps, item 4).
3. **Where to host `site/`** and the final URL (it goes into the Play Console and `EXPO_PUBLIC_LEGAL_BASE_URL`). Changing it
   later means updating Play and shipping an update.
4. **City for court jurisdiction** in the Terms (`[CITY]`).
5. **Sentry:** switch it on or not; if on, its region (US or EU) and retention.
6. **DM deletion behaviour:** today deleting an account deletes the whole DM conversation for the other person too. Keep it
   (it is disclosed) or change it to keep the other side's messages.

## Gaps: things in the app that do not yet meet a store or legal requirement

1. **Age step: server side done (0021), app screens needed.** Every player (new and existing, including social sign-ups)
   must give birth month and year and accept the Terms (`complete_age_and_terms`); until then the database refuses every
   social write. (Play UGC policy requires users to accept the terms before they can create UGC.) Parent verification is
   not identity-checked (see decision 1).
2. **Terms were a placeholder alert** ("Placeholder Terms of Service…") and **there was no privacy-policy link in the app.**
   *Fixed in this branch* (see "App changes"); the links only work once `site/` is hosted.
3. **Deleted clips and clip comments are never erased**: `delete_clip` / `delete_clip_comment` and moderator removals only
   set `removed_at`; the rows stay until the account is deleted. Disclosed in the policy, but Play's "delete some data"
   answer and user expectations are better served by erasing them (hard delete, or a job that purges rows with
   `removed_at` older than 30 days).
4. **No retention limits**: `app_events`, `app_errors`, `feedback`, `reports`, `content_flags` grow forever (only
   `gg_rate_events` is purged, after 2 days). DPDP requires erasing data once its purpose is served (Rules also ask for at
   least 1 year of processing logs). *Fix:* a scheduled SQL clean-up (pg_cron or the existing GitHub Actions schedule) that
   deletes rows older than the periods you pick, then update the `[RETENTION PERIOD]` placeholders.
5. **No in-app notice/consent screen for usage analytics.** Events are keyed to the account ID and cannot be switched off.
   This is acceptable for Play if declared (it is, in the Data safety file), but DPDP wants a clear notice before
   collection. For under-18s it is switched off in the database (0021).
6. **Placeholders users will see**: contact email, Grievance Officer, effective date, retention periods, Sentry region,
   email provider, developer name on the deletion page.
7. **Email deletion requests need a manual procedure** (below) — Play requires the web page to offer a way that does not
   send users back to the app.
8. **Check before submitting:** the merged Android manifest has no `AD_ID` permission (Firebase can add it); Supabase's auth
   audit log does not keep deleted users' emails/IPs longer than your log-retention promise; Supabase **Leaked password
   protection** is switched on (open item in `docs/SECURITY.md`).
9. **For iPhone later (Apple guideline 1.2 and 5.1.1(v))**: Apple requires a filter for objectionable content, a report
   mechanism with *timely responses*, blocking, and published contact information — Vinq has the first three; publish the
   contact email in the app and on the listing, and have a written plan to handle reports quickly. In-app account deletion
   exists. If Sign in with Apple is enabled, also check Apple's current requirement to revoke Apple tokens when an account is
   deleted (`delete_my_account` does not do this today).

### Handling an emailed deletion request (owner)
1. Confirm the request came from the account's email (or the email of the Discord/Google/Apple account).
2. Supabase → SQL Editor, find the account: `select id, email from auth.users where email = 'player@example.com';`
3. Delete it the same way the app does (DM conversations, then the user; everything else cascades):
   ```sql
   do $$
   declare target uuid := '<user id from step 2>';
   begin
     delete from public.conversations c
     where c.is_group = false
       and exists (select 1 from public.conversation_members cm where cm.conversation_id = c.id and cm.profile_id = target);
     delete from auth.users where id = target;
   end $$;
   ```
4. Storage → `avatars` → delete the folder named after the user id.
5. Reply to the player that it is done. Keep a short note (date, no personal data) of requests handled.

## App changes in this branch
- `src/lib/legalLinks.ts`: `PRIVACY_URL`, `TERMS_URL`, `DELETE_ACCOUNT_URL` from `EXPO_PUBLIC_LEGAL_BASE_URL` (default
  `https://abhiram35.github.io/Mvp`, the GitHub Pages address of this repo), opened with `safeOpenUrl`. Test:
  `src/lib/__tests__/legalLinks.test.ts`.
- Sign-up: "Terms" opens the hosted terms; added a "Privacy Policy" link to the acceptance checkbox.
- Sign-in: a "By continuing you agree to the Terms… Privacy Policy" line under the Discord/Google/Apple buttons.
- **Me → Settings**: new rows **Terms of service** and **Privacy policy**.
- Removed the placeholder terms alert (`TERMS_SUMMARY` / `showTerms`) from `src/features/safety/guidelines.ts`.
- `.env.example`: documents `EXPO_PUBLIC_LEGAL_BASE_URL`. Add it to the EAS `preview` and `production` environments.

## Launch checklist (in order)

**Rough time: 3–4 weeks minimum**, mostly the 14-day closed test and Google's review.

### A. Accounts (day 1–3)
- [ ] Google Play Console **personal** developer account (one-time registration fee; identity verification can take a few
      days). Use the name you want shown on the store.
- [ ] Dedicated email for `[CONTACT EMAIL]` (also used as Grievance Officer contact).
- [ ] Expo, Supabase, Firebase (push) as in `docs/GO_LIVE.md`. Supabase project region: Tokyo (`ap-northeast-1`) — matches
      the policy; if you ever move it, update section 5–6 of the policy.
- [ ] Optional: a cheap custom domain for the legal pages and the relay (most stable URLs).

### B. Host the legal pages (1 hour)
Fill every `[PLACEHOLDER]` in `site/*.html` first. Then either:
- **Cloudflare Pages** (no code): dashboard → Workers & Pages → Create → Pages → **Upload assets** → upload the `site`
  folder → you get `https://<project>.pages.dev`. Or
- **GitHub Pages**: repo Settings → Pages → Source: **GitHub Actions**, and add a workflow that uploads `site/`
  (`actions/upload-pages-artifact` with `path: site`, then `actions/deploy-pages`). URL:
  `https://abhiram35.github.io/Mvp/` (the app's default).

Then:
- [ ] Open `/privacy.html`, `/terms.html`, `/delete-account.html` on a phone, signed out, on Jio/Airtel mobile data.
- [ ] Set `EXPO_PUBLIC_LEGAL_BASE_URL` in `.env` and the EAS environments; build or `eas update`.

### C. Make the release build
- [x] Decide the age option (13+ with parental consent).
- [ ] Ship the app's age step and parent screens **before** (or together with) running `0021` on the live project: older
      builds cannot post or chat once it is applied, and players see only their own content until they (and the authors) have
      done the age step.
- [ ] Supabase Auth: turn **Confirm email** on (parent approval relies on it).
- [ ] Server jobs with the service role: delete the files listed in `pending_storage_deletions`, and run
      `purge_incomplete_signups()` daily (only after the app with the age step is the one people use).
- [ ] `npx tsc --noEmit && npm run lint && npm test -- --ci` green.
- [ ] `npx eas-cli@latest build -p android --profile production` (AAB). Code signing for updates on (GO_LIVE.md).
- [ ] Test account for Google's reviewers, onboarding finished.

### D. Play Console setup
- [ ] Create app: name "Vinq", app, free, declarations.
- [ ] Store listing from [play-store-listing.md](play-store-listing.md): icon, feature graphic, 4–8 screenshots.
- [ ] App content: privacy policy URL, ads = no, app access (test account), content rating
      ([content-rating.md](content-rating.md)), target audience (age decision), Data safety
      ([play-data-safety.md](play-data-safety.md)) with the delete-account URL.

### E. Closed test: 12 testers × 14 days (required for new personal accounts)
Personal developer accounts created after 13 November 2023 must run a **closed test with at least 12 testers who stay
opted in for at least 14 consecutive days** before they can apply for production. Testers who opt out early do not count.
- [ ] Upload the AAB to a **Closed testing** track; add testers by email list or Google Group (aim for 15–20 so dropouts don't
      reset you to <12). Use your Discord community.
- [ ] Ask testers to actually use the app across the 14 days (sign up, lobbies, chat, clips, reports) and send feedback via
      **Send feedback**; Google looks at engagement.
- [ ] Ship fixes during the test (new builds to the same track are fine). Keep notes of feedback and changes: the
      production application asks about recruitment, engagement, feedback and what you changed.

### F. Apply for production and launch
- [ ] Dashboard → **Apply for production**; answer the three sections (closed test, app, production readiness). Google
      usually decides within about 7 days.
- [ ] Production release: start with a staged rollout (e.g. 20%) in India + other countries, watch crash reports and the
      report queue daily.
- [ ] After launch: answer reports quickly (aim for 24 h acknowledgement), review the policy whenever a feature changes.

## Sources (checked December 2026)
- Google Play: [Testing requirements for new personal developer accounts](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en)
- Google Play: [Understanding app account deletion requirements](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en)
- Google Play: [User Data policy](https://support.google.com/googleplay/android-developer/answer/10144311?hl=en)
- Google Play: [Provide information for the Data safety section](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en)
- Google Play: [User Generated Content policy](https://support.google.com/googleplay/android-developer/answer/9876937?hl=en)
- Google Play: [Content ratings](https://support.google.com/googleplay/android-developer/answer/9898843?hl=en)
- Apple: [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) (1.2 User-Generated Content, 5.1.1(v) account deletion)
- PIB: [DPDP Rules 2025 notified (14 Nov 2025)](https://pib.gov.in/PressReleasePage.aspx?PRID=2190655)
- Baker Botts: [India notifies final rules for the DPDP Act](https://ourtake.bakerbotts.com/post/102lund/india-notifies-final-rules-for-digital-data-protection-act) (phased commencement, 72-hour Board breach report, 90-day rights responses, 1-year log retention)
- India Briefing: [DPDP compliance timeline 2026–27](https://www.india-briefing.com/news/india-dpdp-compliance-timeline-enforcement-2026-27-44740.html/) (hard enforcement 13–14 May 2027)
- Mondaq / S.S. Rana: [MeitY proposal to shorten DPDP timelines](https://www.mondaq.com/india/data-protection/1773554/meity-plans-to-cut-short-dpdp-compliance-timeline-and-notify-cross-border-restrictions-for-sdfs) (proposal only)
- S.S. Rana: [DPDP (Removal of Difficulties) Order, 2026](https://ssrana.in/articles/dpdp-removal-of-difficulties-order-2026-what-has-been-changed-for-childrens-data-and-sdf-audits/)
- DPDP Act section 9 text: [dpdpa.com](https://dpdpa.com/dpdpa2023/chapter-2/section9.html); child = under 18 and Rule 10 methods: [Taxmann](https://www.taxmann.com/post/blog/childrens-data-verifiable-parental-consent-dpdp)
- PIB: [IT (Intermediary Guidelines) Rules 2021 — grievance officer, 24 h / 15 days](https://pib.gov.in/PressReleasePage.aspx?PRID=1700749)

These documents are a careful starting point written from the code and the sources above, not legal advice. Have a lawyer
review them, in particular the parental-consent method for 13–17.
