/*
 * Build the static web deployment for the 8x8 LED controller into web/dist/.
 *
 * It reuses the mirror module verbatim (MMM-8x8.js / MMM-8x8.css / fonts) and packs the
 * ~47k-file icon catalog into a few per-category JSON files, keeping the Pages deploy well
 * under Cloudflare's ~20,000-file limit. Only the selected category's pack is fetched at
 * runtime, so payloads stay small.
 *
 * Run from anywhere:  node web/build.mjs
 * Output (deployed by `wrangler pages deploy web/dist`):
 *   dist/index.html, shim.js, MMM-8x8.js, MMM-8x8.css, material-symbols.css, spinkit.css
 *   dist/fonts/*.woff2
 *   dist/catalog/categories.json          -> ["animals", ...]            (string[], module shape)
 *   dist/catalog/counts.json              -> { "animals": 123, ... }
 *   dist/catalog/name_index.json          -> [{name,nameLower,category,file}, ...]
 *   dist/catalog/cat/<slug>.json          -> [ {icon, _file}, ... ] in sorted-filename order
 */
import { promises as fs } from 'node:fs';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '..');
const MOD = path.join(REPO, 'modules', 'MMM-8x8');
const ICONS = path.join(MOD, 'icons', 'categories');
const INDEX_FILE = path.join(ICONS, 'name_index.json');
const DIST = path.join(__dirname, 'dist');
const CATALOG = path.join(DIST, 'catalog');
const CAT_DIR = path.join(CATALOG, 'cat');

// Category name -> pack filename. MUST match slug() in web/shim.js.
function slug(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

async function readIcon(category, file) {
  try {
    return JSON.parse(await fs.readFile(path.join(ICONS, category, file), 'utf8'));
  } catch {
    return null;
  }
}

// Replicates node_helper.js buildNameIndex() when name_index.json is absent.
async function buildNameIndex(categories) {
  const index = [];
  for (const category of categories) {
    const files = (await fs.readdir(path.join(ICONS, category))).filter(f => f.endsWith('.json'));
    for (const file of files) {
      const icon = await readIcon(category, file);
      if (icon && typeof icon.name === 'string') {
        index.push({ name: icon.name, nameLower: icon.name.toLowerCase(), category, file });
      }
    }
  }
  return index;
}

async function main() {
  // Fresh dist tree.
  await fs.rm(DIST, { recursive: true, force: true });
  await fs.mkdir(CAT_DIR, { recursive: true });
  await fs.mkdir(path.join(DIST, 'fonts'), { recursive: true });

  // Categories = subdirectories only (matches node_helper's isDirectory() filter), sorted.
  const entries = await fs.readdir(ICONS, { withFileTypes: true });
  const categories = entries.filter(e => e.isDirectory()).map(e => e.name).sort();
  console.log('categories:', categories.length);

  const counts = {};
  let totalIcons = 0;
  for (const category of categories) {
    const files = (await fs.readdir(path.join(ICONS, category)))
      .filter(f => f.endsWith('.json'))
      .sort();   // same lexicographic order the mirror pages through
    const icons = [];
    for (const file of files) {
      const icon = await readIcon(category, file);
      if (icon) { icon._file = file; icons.push(icon); }   // _file lets search resolve by filename
    }
    counts[category] = icons.length;
    totalIcons += icons.length;
    await fs.writeFile(path.join(CAT_DIR, `${slug(category)}.json`), JSON.stringify(icons));
    console.log(`  ${category}: ${icons.length}`);
  }
  console.log('total icons packed:', totalIcons);

  await fs.writeFile(path.join(CATALOG, 'categories.json'), JSON.stringify(categories));
  await fs.writeFile(path.join(CATALOG, 'counts.json'), JSON.stringify(counts));

  // name_index: reuse the module's persisted one, else build it.
  if (existsSync(INDEX_FILE)) {
    await fs.copyFile(INDEX_FILE, path.join(CATALOG, 'name_index.json'));
    console.log('name_index: copied existing');
  } else {
    const idx = await buildNameIndex(categories);
    await fs.writeFile(path.join(CATALOG, 'name_index.json'), JSON.stringify(idx));
    console.log('name_index: built', idx.length);
  }

  // Shared UI + assets, verbatim from the mirror module.
  const copies = [
    [path.join(MOD, 'MMM-8x8.js'), path.join(DIST, 'MMM-8x8.js')],
    [path.join(MOD, 'MMM-8x8.css'), path.join(DIST, 'MMM-8x8.css')],
    [path.join(MOD, 'material-symbols.css'), path.join(DIST, 'material-symbols.css')],
    [path.join(MOD, 'spinkit.css'), path.join(DIST, 'spinkit.css')],
    [path.join(MOD, 'fonts', 'material-symbols-outlined.woff2'), path.join(DIST, 'fonts', 'material-symbols-outlined.woff2')],
    [path.join(MOD, 'fonts', 'material-symbols-rounded.woff2'), path.join(DIST, 'fonts', 'material-symbols-rounded.woff2')],
    [path.join(__dirname, 'index.html'), path.join(DIST, 'index.html')],
    [path.join(__dirname, 'shim.js'), path.join(DIST, 'shim.js')]
  ];
  for (const [src, dst] of copies) await fs.copyFile(src, dst);
  console.log('copied', copies.length, 'assets');

  console.log('\nbuild complete ->', DIST);
}

main().catch(err => { console.error(err); process.exit(1); });
