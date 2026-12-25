# Vinq website (site/)

The `site/` folder is a static website: the landing page (`index.html`), the Privacy Policy,
the Terms and the account-deletion page that Google Play asks for. It has no build step,
no trackers and no third-party requests (fonts are self-hosted in `site/fonts/`).

## Put it online with Cloudflare Pages (free)

1. Sign in at dash.cloudflare.com (the same account you use for the relay).
2. Workers & Pages → Create → Pages → Connect to Git → choose `abhiram35/Mvp`.
3. Settings:
   - Production branch: `main`
   - Framework preset: None
   - Build command: leave empty
   - Build output directory: `site`
4. Save and Deploy. The site goes live at `https://<project-name>.pages.dev` and updates on
   every merge to `main`. `site/_headers` adds the security headers.
5. Optional: Custom domains → add a domain such as `vinq.gg` later.

## Google Play Console

- Privacy policy URL: `https://<your-site>/privacy`
- Account deletion URL (Data safety form): `https://<your-site>/delete-account`

Fill the placeholders in the legal pages first (search for `[` in `site/*.html`, such as
`[CONTACT EMAIL]` and `[EFFECTIVE DATE]`).
