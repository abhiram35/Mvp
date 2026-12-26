# Vinq website (site/)

The `site/` folder is a static website: the landing page (`index.html`), the Privacy Policy,
the Terms and the account-deletion page that Google Play asks for. It has no build step,
no trackers and no third-party requests (fonts are self-hosted in `site/fonts/`).

## Live now: GitHub Pages

The site is live at https://abhiram35.github.io/Mvp/ . The `Website` workflow
(`.github/workflows/website.yml`) copies `site/` to the `gh-pages` branch whenever `site/`
changes on `main`, and GitHub Pages serves that branch. GitHub Pages ignores `site/_headers`;
the page's own Content-Security-Policy meta tag still applies.

Google Play URLs for now:

- Privacy policy: https://abhiram35.github.io/Mvp/privacy.html
- Account deletion: https://abhiram35.github.io/Mvp/delete-account.html

## Later: Cloudflare Pages (free, adds the security headers)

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
`v1nqverse@gmail.com` and `[EFFECTIVE DATE]`).
