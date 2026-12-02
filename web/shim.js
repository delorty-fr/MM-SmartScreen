/*
 * MagicMirror runtime shim for the web deployment of MMM-8x8.
 *
 * modules/MMM-8x8/MMM-8x8.js talks to its backend ONLY through two methods —
 * sendSocketNotification() (out) and socketNotificationReceived() (in). On the mirror
 * those go over socket.io to node_helper.js. Here we reimplement just those (plus the
 * handful of globals the module references: Module.register, Log, this.config/name/data,
 * updateDom) so the SAME module file runs unchanged in a plain browser:
 *
 *   - catalog reads  -> fetch() of pre-packed static JSON (built by web/build.mjs)
 *   - LED commands   -> fetch() to the /api/led Pages Function, which injects the
 *                       secret X-Api-Key and proxies to the AWS Lambda.
 *
 * This mirrors modules/MMM-8x8/node_helper.js exactly, response-for-response.
 */
(function () {
  'use strict';

  const CATALOG = 'catalog';   // static packed catalog base path (built into dist/)
  const API = 'api/led';       // Pages Function: authenticated proxy to the Lambda

  // Category name -> pack filename. MUST match slug() in web/build.mjs.
  function slug(name) {
    return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  }

  let registered = null;

  // --- globals the module expects ---------------------------------------------------
  window.Module = {
    register(name, def) { registered = { name, def }; }
  };
  window.Log = {
    info: console.log.bind(console),
    log: console.log.bind(console),
    warn: console.warn.bind(console),
    error: console.error.bind(console)
  };

  // --- catalog caches ---------------------------------------------------------------
  let nameIndexPromise = null;
  function nameIndex() {
    if (!nameIndexPromise) {
      nameIndexPromise = fetch(`${CATALOG}/name_index.json`).then(r => r.json());
    }
    return nameIndexPromise;
  }

  const packCache = {};   // raw category name -> Promise<icon[]>
  function categoryPack(category) {
    if (!packCache[category]) {
      packCache[category] = fetch(`${CATALOG}/cat/${slug(category)}.json`).then(r => r.json());
    }
    return packCache[category];
  }

  // --- the seam: route outbound notifications, feed responses back in ---------------
  async function handle(inst, n, payload) {
    const recv = (rn, rp) => inst.socketNotificationReceived(rn, rp);

    switch (n) {
      case '8x8_CONFIG':
        return;   // the Lambda key lives server-side in the Pages Function; no-op here

      case '8x8_GET_CATEGORIES': {
        const cats = await (await fetch(`${CATALOG}/categories.json`)).json();
        return recv('8x8_GET_CATEGORIES_RESP', cats);
      }

      case '8x8_GET_CAT_DETAILS': {
        const counts = await (await fetch(`${CATALOG}/counts.json`)).json();
        return recv('8x8_GET_CAT_DETAILS_RESP', { iconsCount: counts[payload] || 0 });
      }

      case '8x8_GET_CAT_ICONS': {
        const pack = await categoryPack(payload.category);
        const slice = pack.slice(payload.startIndex, payload.endIndex + 1);
        return recv('8x8_GET_ICONS_RESP', slice);
      }

      case '8x8_SEARCH': {
        const q = (payload.query || '').trim().toLowerCase();
        const idx = await nameIndex();
        const matches = q
          ? idx.filter(e => e.nameLower.includes(q) && (!payload.category || e.category === payload.category))
          : [];
        const page = matches.slice(payload.startIndex, payload.endIndex + 1);

        // Resolve each page entry to its icon data from the relevant category pack, by
        // filename (packed icons carry a `_file` tag) so duplicate names can't mismatch.
        const neededCats = [...new Set(page.map(m => m.category))];
        const packs = {};
        await Promise.all(neededCats.map(async c => { packs[c] = await categoryPack(c); }));
        const icons = page
          .map(m => (packs[m.category] || []).find(ic => ic && ic._file === m.file) || null)
          .filter(Boolean);
        return recv('8x8_SEARCH_RESP', { iconsCount: matches.length, icons });
      }

      case '8x8_UPDATE_ICON': {
        const r = await fetch(API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        return recv(r.ok ? '8x8_UPDATE_ICON_RESP' : 'ERROR');
      }

      case '8x8_POWER_OFF': {
        const r = await fetch(API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ power: 'off' })
        });
        return recv(r.ok ? '8x8_POWER_RESP' : 'ERROR');
      }

      case '8x8_POWER_ON': {
        const r = await fetch(API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ power: 'on' })
        });
        return recv(r.ok ? '8x8_POWER_ON_RESP' : 'ERROR');
      }

      case '8x8_GET_ICON': {
        const r = await fetch(`${API}?current=1`);
        if (!r.ok) return recv('ERROR');
        return recv('8x8_GET_ICON_RESP', await r.json());
      }

      default:
        console.warn('8x8 web: unhandled notification', n);
    }
  }

  // --- boot the single registered module --------------------------------------------
  function startModule() {
    if (!registered) { console.error('MMM-8x8 did not register'); return; }
    const mount = document.getElementById('mm8x8-root');

    // Build the module instance: carry the def's methods + state, and provide the
    // harness fields the module reads. `this` is the instance in all its methods.
    const inst = Object.assign({}, registered.def);
    inst.name = registered.name;
    inst.config = Object.assign({}, registered.def.defaults || {});   // no lambda key client-side
    inst.data = { position: 'fullscreen_below', classes: '' };

    inst.updateDom = function () {
      const dom = inst.getDom();
      mount.innerHTML = '';
      mount.appendChild(dom);
    };

    inst.sendSocketNotification = function (n, payload) {
      handle(inst, n, payload).catch(err => {
        console.error('8x8 web transport error', n, err);
        try { inst.socketNotificationReceived('ERROR'); } catch (e) { /* ignore */ }
      });
    };

    inst.updateDom();                                   // initial paint (first-load spinner)
    if (typeof inst.start === 'function') inst.start(); // fires 8x8_CONFIG + initial fetches
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startModule);
  } else {
    startModule();
  }
})();
