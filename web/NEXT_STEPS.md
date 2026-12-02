# 8x8 web controller — next steps

Status: implemented on branch `feature/web-led-controller`. The mirror module
(`../modules/MMM-8x8/MMM-8x8.js`) is reused verbatim; everything new lives under `web/`.

Already verified offline (no Cloudflare needed):
- `node web/build.mjs` packs all 47,044 icons; per-category counts match pack lengths.
- Catalog paging + search resolution are correct against the real files.
- The shim boots the unmodified module and renders the full UI end-to-end.

The steps below need network access + the physical LED panel, so they were left to run manually.

## 1. Local secrets

```sh
cp web/.dev.vars.example web/.dev.vars
# then edit web/.dev.vars and fill in:
#   LAMBDA_URL     <- ESP_8x8_LAMBDA_URL     from config/config.env
#   LAMBDA_API_KEY <- ESP_8x8_LAMBDA_API_KEY from config/config.env
```

`web/.dev.vars` is gitignored.

## 2. Run locally and drive the real panel

```sh
node web/build.mjs                 # (re)build web/dist/
npx wrangler pages dev web/dist    # serves dist/ + functions/, reads .dev.vars
```

Open the printed local URL and confirm against the real panel:
- categories render, the first auto-selects, its grid fills;
- search filters across categories and pages;
- selecting an icon + the "set" button pushes it to the panel;
- the power button toggles the panel off/on and reflects the off state after reload.

## 3. Confirm the mirror still works (should be unchanged)

```sh
npm run server    # or: npm run start
```

MMM-8x8 should behave exactly as before — its files were not modified.

## 4. Deploy to Cloudflare Pages

```sh
node web/build.mjs
npx wrangler pages deploy web/dist

# one-time secrets on the Pages project:
npx wrangler pages secret put LAMBDA_URL
npx wrangler pages secret put LAMBDA_API_KEY
```

## 5. Gate access (Cloudflare Access / Google SSO)

In the Cloudflare dashboard: Zero Trust -> Access -> Applications -> add the Pages project,
with a policy allowing email `delorty@gmail.com` (Google login). No app code involved.

## 6. Security follow-up (recommended)

Rotate the Lambda API key — it is currently committed in plaintext in `config/config.js`
and `config/config.env`. Since this widens exposure to the public internet:
- keep the key only as a Pages secret (step 4) for the web side;
- on the mirror, move it to the `${ESP_8x8_LAMBDA_API_KEY}` env reference the comments anticipate
  (instead of the literal inlined in `config/config.js`).

## Not yet done

- Changes are NOT committed. To commit them to this branch:
  `git add web && git commit` (branch: `feature/web-led-controller`).
