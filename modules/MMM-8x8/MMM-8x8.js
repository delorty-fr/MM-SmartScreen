/* Magic Mirror
 * Module: MMM-8x8
 *
 * Thin host over the shared 8x8_ui core (vendor/8x8-ui, pulled from 8x8_esp32/8x8_ui via
 * update-8x8-ui.sh) — the same vanilla-JS UI used by the standalone web app. All rendering + flow
 * lives in ESP8x8.createApp();
 * this file only (a) loads the shared scripts/styles, (b) mounts the app, and (c) adapts the app's
 * Promise-based `api` to MagicMirror's socket round-trips with node_helper.js (unchanged).
 *
 * MIT Licensed.
 */
Module.register('MMM-8x8', {
  defaults: {
    iconsPerPage: 20,
    backendUrl: null,
    backendApiKey: null
  },

  getScripts: function () {
    // renderer.js first — app.js reads ESP8x8.renderer at load time.
    return [
      this.file('vendor/8x8-ui/src/renderer.js'),
      this.file('vendor/8x8-ui/src/app.js')
    ];
  },

  getStyles: function () {
    return [
      this.file('vendor/8x8-ui/styles/material-symbols.css'),
      this.file('vendor/8x8-ui/styles/8x8.css'),
      this.file('vendor/8x8-ui/styles/spinkit.css')
    ];
  },

  start: function () {
    Log.info('Starting module: ' + this.name);
    // respNotification -> FIFO queue of { resolve, reject } for in-flight requests. Responses are
    // correlated by type (the protocol has no request ids); one user, so FIFO per type is enough.
    this._pending = {};
    // Hand the backend url/key to node_helper before any request (it needs them for the backend calls).
    this.sendSocketNotification('8x8_CONFIG', {
      backendUrl: this.config.backendUrl,
      backendApiKey: this.config.backendApiKey
    });
    this._api = this.buildApi();
  },

  // One request leg: queue a resolver under the expected response notification, then fire the request.
  _request: function (reqNotification, payload, respNotification) {
    return new Promise((resolve, reject) => {
      (this._pending[respNotification] = this._pending[respNotification] || []).push({ resolve, reject });
      this.sendSocketNotification(reqNotification, payload);
    });
  },

  // The injected adapter: maps the 8x8-ui `api` contract onto node_helper's socket notifications.
  buildApi: function () {
    const req = this._request.bind(this);
    return {
      getCategories: () => req('8x8_GET_CATEGORIES', undefined, '8x8_GET_CATEGORIES_RESP'),
      getCategoryDetails: (category) => req('8x8_GET_CAT_DETAILS', category, '8x8_GET_CAT_DETAILS_RESP'),
      getCategoryIcons: (category, startIndex, endIndex) =>
        req('8x8_GET_CAT_ICONS', { category, startIndex, endIndex }, '8x8_GET_ICONS_RESP'),
      search: (query, category, startIndex, endIndex) =>
        req('8x8_SEARCH', { query, category, startIndex, endIndex }, '8x8_SEARCH_RESP'),
      getCurrentIcon: () => req('8x8_GET_ICON', undefined, '8x8_GET_ICON_RESP'),
      setIcon: (name) => req('8x8_UPDATE_ICON', { iconRef: name }, '8x8_UPDATE_ICON_RESP'),
      powerOn: () => req('8x8_POWER_ON', undefined, '8x8_POWER_ON_RESP'),
      powerOff: () => req('8x8_POWER_OFF', undefined, '8x8_POWER_RESP'),
      setBrightness: (level) => req('8x8_SET_BRIGHTNESS', { brightness: level }, '8x8_BRIGHTNESS_RESP')
    };
  },

  socketNotificationReceived: function (notification, payload) {
    if (notification === 'ERROR') {
      // node_helper couldn't service a request — reject everything in flight so the UI clears its
      // busy state (the app re-renders for a retry). The error text (if any) is surfaced.
      const err = new Error(typeof payload === 'string' ? payload : '8x8 request failed');
      Object.keys(this._pending).forEach((key) => {
        const queue = this._pending[key];
        this._pending[key] = [];
        queue.forEach((p) => p.reject(err));
      });
      return;
    }
    const queue = this._pending[notification];
    if (queue && queue.length) {
      queue.shift().resolve(payload);
    }
  },

  getDom: function () {
    const root = document.createElement('div');
    root.className = 'MM8x8-host';
    // getDom() can be called again on updateDom(); tear the previous instance down (its timer +
    // document click listener) before mounting a fresh one into the new node.
    if (this._app && this._app.destroy) this._app.destroy();
    this._app = window.ESP8x8.createApp(root, this._api, {
      iconsPerPage: this.config.iconsPerPage,
      log: (...args) => Log.info.apply(Log, ['[MMM-8x8]'].concat(args))
    });
    return root;
  }
});
