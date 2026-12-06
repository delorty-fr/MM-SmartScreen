# MMM-8x8

MagicMirror module: the on-mirror picker/control UI for the WiFi 8x8 RGB LED matrix. A thin host over
the shared **8x8_ui** core — the same vanilla-JS UI used by the standalone web app — adapted to
MagicMirror sockets in `node_helper.js`.

## Shared UI (`vendor/8x8-ui`)

The UI's single source of truth is **`8x8_esp32/8x8_ui`** (in the `8x8_esp32` monorepo). This module
ships a committed plain-file copy under `vendor/8x8-ui` so the mirror gets it with a plain `git pull`.

To refresh that copy after the UI changes upstream, run — from this module — the pull script:

```bash
./update-8x8-ui.sh                 # expects 8x8_esp32 checked out next to MM-SmartScreen
./update-8x8-ui.sh /path/to/8x8_esp32/8x8_ui   # or point it at the source explicitly
```

Then commit the updated `vendor/8x8-ui` here so the mirror picks it up on its next pull.
