# 8x8 LED web controller (Cloudflare Pages)

Control the 8x8 LED panel from the web, reusing the **exact same** `MMM-8x8` UI as the
MagicMirror. The mirror module (`../modules/MMM-8x8/MMM-8x8.js`) is used **verbatim** — this
folder only adds a thin runtime shim, a catalog packer, and an authenticated Lambda proxy.

## How it works

`MMM-8x8.js` talks to its backend only through `sendSocketNotification` /
`socketNotificationReceived`. On the mirror those go over socket.io to `node_helper.js`. Here:

- **`shim.js`** provides the `Module`/`Log` globals and routes `sendSocketNotification` to
  `fetch()`: catalog reads hit static JSON, LED commands hit the `/api/led` Pages Function.
- **`functions/api/led.js`** proxies the LED commands to the AWS Lambda, injecting the secret
  `X-Api-Key` server-side (the key never reaches the browser).
- **`build.mjs`** packs the ~47k-file icon catalog into per-category JSON and copies the shared
  module JS/CSS/fonts into `dist/`.

## Develop locally

```sh
node web/build.mjs                       # -> web/dist/
cp web/.dev.vars.example web/.dev.vars   # then fill in LAMBDA_URL + LAMBDA_API_KEY
npx wrangler pages dev web/dist          # serves dist/ + the Function, reads .dev.vars
```

The real Lambda values currently live in `../config/config.env`
(`ESP_8x8_LAMBDA_URL` / `ESP_8x8_LAMBDA_API_KEY`).

## Deploy

```sh
node web/build.mjs
npx wrangler pages deploy web/dist
npx wrangler pages secret put LAMBDA_URL        # one-time
npx wrangler pages secret put LAMBDA_API_KEY    # one-time
```

Then, in the Cloudflare dashboard, put the Pages project behind **Zero Trust → Access** with a
policy allowing `delorty@gmail.com` (Google login). No app code is involved in auth.

> Security note: the Lambda API key is currently committed in plaintext in `../config/config.js`
> and `../config/config.env`. Since this widens exposure to the public internet, rotate the key
> and keep it only as a Pages secret here + an env reference on the mirror.
