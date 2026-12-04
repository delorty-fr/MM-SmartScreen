/* 
 * MIT Licensed.
 */
const NodeHelper = require('node_helper')
const request = require('request')
const fs = require("fs");
const path = require("path");

// Set from the module config (sent via the 8x8_CONFIG socket notification), same idea as
// MMM-windy's `key: "${WINDY_API_KEY}"` — the value comes from an env var referenced in config.js.
let BACKEND_API_KEY = null;
let BACKEND_URL     = null;

// Icon catalog dir, resolved relative to this module (robust to the MagicMirror CWD and OS).
const ICONS_PATH   = path.join(__dirname, 'icons', 'categories')
// Persisted name index so we don't rescan the whole catalog on every boot.
const INDEX_FILE   = path.join(ICONS_PATH, 'name_index.json')

const fsp = fs.promises;

// Read & parse a single icon JSON by category + filename. Resolves null on any error so a bad
// file never breaks a whole page/search response.
function readIcon(category, file) {
  return fsp.readFile(path.join(ICONS_PATH, category, file), 'utf8')
    .then(data => JSON.parse(data))
    .catch(() => null);
}

// Run async tasks with a bounded concurrency (avoids EMFILE when scanning ~47k files).
async function mapLimit(items, limit, fn) {
  const results = [];
  for (let i = 0; i < items.length; i += limit) {
    const chunk = items.slice(i, i + limit);
    results.push(...await Promise.all(chunk.map(fn)));
  }
  return results;
}

// --- global name index ------------------------------------------------------------------------
// Array of { name, nameLower, category, file } — one entry per icon, used for partial-name search.
let NAME_INDEX = null;
let indexBuilding = null;   // single in-flight build promise

async function buildNameIndex() {
  // Fast path: a persisted index already exists.
  try {
    const cached = JSON.parse(await fsp.readFile(INDEX_FILE, 'utf8'));
    if (Array.isArray(cached)) return cached;
  } catch (e) { /* not built yet — scan below */ }

  const entries = await fsp.readdir(ICONS_PATH, { withFileTypes: true });
  const categories = entries.filter(e => e.isDirectory()).map(e => e.name);

  const index = [];
  for (const category of categories) {
    const files = (await fsp.readdir(path.join(ICONS_PATH, category)))
      .filter(f => f.endsWith('.json'));
    await mapLimit(files, 50, async (file) => {
      const icon = await readIcon(category, file);
      if (icon && typeof icon.name === 'string') {
        index.push({ name: icon.name, nameLower: icon.name.toLowerCase(), category, file });
      }
    });
  }

  // Persist so subsequent boots load instantly.
  try { await fsp.writeFile(INDEX_FILE, JSON.stringify(index)); }
  catch (e) { console.error('8x8: could not persist name index', e); }

  return index;
}

function ensureIndex() {
  if (NAME_INDEX) return Promise.resolve(NAME_INDEX);
  if (!indexBuilding) {
    indexBuilding = buildNameIndex()
      .then(idx => { NAME_INDEX = idx; return idx; })
      .catch(err => { console.error('8x8: name index build failed', err); indexBuilding = null; return []; });
  }
  return indexBuilding;
}

module.exports = NodeHelper.create({
  start: function () {
    console.log('8x8 helper started ...')
    // Warm the search index in the background so the first query is snappy.
    ensureIndex().then(idx => console.log('8x8 name index ready:', idx.length, 'icons'));
  },
  socketNotificationReceived: function (notification, body) {

    console.log('socketNotificationReceived', notification, body)

    if (notification === '8x8_CONFIG') {
      BACKEND_URL     = body && body.backendUrl;
      BACKEND_API_KEY = body && body.backendApiKey;
      console.log('8x8 config: backendUrl set =', !!BACKEND_URL, ', apiKey set =', !!BACKEND_API_KEY)
      return;
    }

    // backend calls need the config; bail (and surface an error) if it hasn't arrived/been set.
    if ((notification === '8x8_UPDATE_ICON' || notification === '8x8_GET_ICON' || notification === '8x8_POWER_OFF' || notification === '8x8_POWER_ON' || notification === '8x8_SET_BRIGHTNESS') && !BACKEND_URL) {
      console.log('8x8: BACKEND_URL not configured; ignoring', notification)
      this.sendSocketNotification('ERROR')
      return;
    }

    if (notification === '8x8_UPDATE_ICON') {
      const options = {
        url: BACKEND_URL,
        method: 'POST',
        headers: {
          'X-Api-Key': BACKEND_API_KEY,
          'Accept': 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body)
      };
      request(options, (error, response, body) => {
        if (!error && response.statusCode === 200) {
          this.sendSocketNotification('8x8_UPDATE_ICON_RESP')
        } else {
          this.sendSocketNotification("ERROR");
        }
      })
    } else if (notification === '8x8_SET_BRIGHTNESS') {
      const options = {
        url: BACKEND_URL,
        method: 'POST',
        headers: {
          'X-Api-Key': BACKEND_API_KEY,
          'Accept': 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ brightness: body && body.brightness })
      };
      request(options, (error, response, body) => {
        if (!error && response.statusCode === 200) {
          this.sendSocketNotification('8x8_BRIGHTNESS_RESP')
        } else {
          this.sendSocketNotification("ERROR");
        }
      })
    } else if (notification === '8x8_POWER_OFF') {
      const options = {
        url: BACKEND_URL,
        method: 'POST',
        headers: {
          'X-Api-Key': BACKEND_API_KEY,
          'Accept': 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ power: 'off' })
      };
      request(options, (error, response, body) => {
        if (!error && response.statusCode === 200) {
          this.sendSocketNotification('8x8_POWER_RESP')
        } else {
          this.sendSocketNotification("ERROR");
        }
      })
    } else if (notification === '8x8_POWER_ON') {
      const options = {
        url: BACKEND_URL,
        method: 'POST',
        headers: {
          'X-Api-Key': BACKEND_API_KEY,
          'Accept': 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ power: 'on' })
      };
      request(options, (error, response, body) => {
        if (!error && response.statusCode === 200) {
          this.sendSocketNotification('8x8_POWER_ON_RESP')
        } else {
          this.sendSocketNotification("ERROR");
        }
      })
    } else if (notification === '8x8_GET_ICON') {
      const options = {
        url: BACKEND_URL + '?current=1',   // returns the raw current icon (RGBA + delays)
        method: 'GET',
        headers: {
          'X-Api-Key': BACKEND_API_KEY,
          'Accept': 'application/json',
          'Content-Type': 'application/json',
        },
      };
      request(options, (error, response, body) => {
        if (!error && response.statusCode === 200) {
          this.sendSocketNotification('8x8_GET_ICON_RESP', JSON.parse(body))
        } else {
          this.sendSocketNotification("ERROR");
        }
      })
    } else if (notification === '8x8_GET_CAT_ICONS') {

      let category    = body.category;
      let startIndex  = body.startIndex;
      let endIndex    = body.endIndex;

      const absolutePath = path.resolve(path.join(ICONS_PATH, category));

      fs.readdir(absolutePath, (err, files) => {
        if (err) {
          this.sendSocketNotification("ERROR");
          return;
        }

        const sortedFiles = files.sort();
        if (endIndex > sortedFiles.length) {
          endIndex = sortedFiles.length
        }

        const filesToRead = sortedFiles.slice(startIndex, endIndex + 1);
        let allFileContents = [];

        let filesReadCount = 0;
        filesToRead.forEach((file, index) => {
          const filePath = path.join(absolutePath, file);
          fs.stat(filePath, (err, stats) => {
            if (err) {
              console.log('Can not load icon ', filePath)
              return;
            }

            if (stats.isFile()) {
              fs.readFile(filePath, "utf8", (err, data) => {
                if (err) {
                  console.log('Can not load icon ', filePath)
                  return;
                }

                // Store at the file's own index so the response keeps the sorted
                // order regardless of the order the async reads complete in.
                allFileContents[index] = JSON.parse(data);
                filesReadCount++;

                if (filesReadCount === filesToRead.length) {
                  this.sendSocketNotification("8x8_GET_ICONS_RESP", allFileContents.filter(Boolean));
                }
              });
            }
          });
        });
      });
    } else if (notification === '8x8_GET_CAT_DETAILS') {
      const absolutePath = path.resolve(path.join(ICONS_PATH, body));
      fs.readdir(absolutePath, (err, files) => {
        if (err) {
          this.sendSocketNotification("ERROR");
          return;
        }
        this.sendSocketNotification("8x8_GET_CAT_DETAILS_RESP", { iconsCount: files.length });
      })
    } else if (notification === '8x8_GET_CATEGORIES') {
      const absolutePath = path.resolve(ICONS_PATH);
      fs.readdir(absolutePath, { withFileTypes: true }, (err, files) => {
        if (err) {
            console.error('Error reading directory:', err);
            return;
        }
        const folders = files.filter(file => file.isDirectory()).map(file => file.name);
        this.sendSocketNotification("8x8_GET_CATEGORIES_RESP", folders);
      });
    } else if (notification === '8x8_SEARCH') {
      const query      = body.query;
      const category   = body.category;   // optional — scope the filter to one category
      const startIndex = body.startIndex;
      const endIndex   = body.endIndex;

      ensureIndex().then(index => {
        const q = (query || '').trim().toLowerCase();
        const matches = q
          ? index.filter(e => e.nameLower.includes(q) && (!category || e.category === category))
          : [];
        const page = matches.slice(startIndex, endIndex + 1);
        return mapLimit(page, 50, m => readIcon(m.category, m.file)).then(icons => {
          this.sendSocketNotification("8x8_SEARCH_RESP", {
            iconsCount: matches.length,
            icons: icons.filter(Boolean),
          });
        });
      }).catch(() => this.sendSocketNotification("ERROR"));
    }
  }
})
