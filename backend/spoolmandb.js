// SpoolmanDB catalog: download, cache (memory + disk), normalise, search.
// Uses Node's built-in fetch (Node 18+), no extra packages.
const fs = require('fs');
const path = require('path');

const DEFAULT_URL = 'https://donkie.github.io/SpoolmanDB/filaments.json';
let catalogUrl = DEFAULT_URL;
const CACHE_FILE = path.join(__dirname, 'spoolmandb-cache.json');
const TTL_MS = 24 * 60 * 60 * 1000;

let mem = null;       // { fetched_at, entries }
let inflight = null;  // de-duplicates concurrent downloads

const num = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
const hex = v => {
  if (typeof v !== 'string') return null;
  const s = v.replace(/^#/, '').trim().toUpperCase();
  return /^[0-9A-F]{6,8}$/.test(s) ? s : null;
};

// One compiled SpoolmanDB entry -> the fields SpoolZMan stores on a filament.
function normalize(e) {
  if (!e || typeof e.name !== 'string' || !e.name.trim()) return null;
  let hexes = Array.isArray(e.color_hexes) ? e.color_hexes.map(hex).filter(Boolean) : [];
  const single = hex(e.color_hex);
  if (!hexes.length && single) hexes = [single];
  const multi = hexes.length > 1;
  return {
    external_id: e.id != null ? String(e.id) : null,
    vendor: e.manufacturer ? String(e.manufacturer).trim() : null,
    name: e.name.trim(),
    material: e.material ? String(e.material).trim() : null,
    density: num(e.density),
    diameter: num(e.diameter),
    weight: num(e.weight),
    color_hex: !multi && hexes[0] ? hexes[0] : null,
    multi_color_hexes: multi ? hexes.join(',') : null,
    multi_color_direction: multi ? (['coaxial', 'longitudinal'].includes(e.multi_color_direction) ? e.multi_color_direction : 'coaxial') : null
  };
}

// The cache is only valid for the URL it was downloaded from
function readDisk() {
  try {
    const c = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    if (c && Array.isArray(c.entries) && c.fetched_at && c.url === catalogUrl) return c;
  } catch (_) { /* no cache yet */ }
  return null;
}

async function download() {
  const url = catalogUrl;
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  const raw = await res.json();
  if (!Array.isArray(raw)) throw new Error('unexpected catalog format (expected a JSON array)');
  const entries = raw.map(normalize).filter(Boolean);
  if (!entries.length) throw new Error('catalog contained no usable entries');
  const catalog = { url, fetched_at: new Date().toISOString(), entries };
  try { fs.writeFileSync(CACHE_FILE, JSON.stringify(catalog)); } catch (e) { console.warn('SpoolmanDB cache not written:', e.message); }
  return catalog;
}

// Returns { fetched_at, entries, stale, error? }. Falls back to an old cache when the download fails.
async function getCatalog({ refresh = false } = {}) {
  if (!mem) mem = readDisk();
  const fresh = mem && Date.now() - Date.parse(mem.fetched_at) < TTL_MS;
  if (mem && fresh && !refresh) return { ...mem, stale: false };
  try {
    inflight = inflight || download().finally(() => { inflight = null; });
    mem = await inflight;
    return { ...mem, stale: false };
  } catch (e) {
    if (mem) return { ...mem, stale: true, error: e.message };
    throw e;
  }
}

// All words must appear in "vendor name material"
function search(entries, q, limit = 50) {
  const tokens = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  const hits = entries.filter(e => {
    const hay = `${e.vendor || ''} ${e.name} ${e.material || ''}`.toLowerCase();
    return tokens.every(t => hay.includes(t));
  });
  hits.sort((a, b) => (a.vendor || '').localeCompare(b.vendor || '') || a.name.localeCompare(b.name) || (a.diameter || 0) - (b.diameter || 0));
  return { total: hits.length, results: hits.slice(0, limit) };
}

function getUrl() { return catalogUrl; }
// Switching source drops the in-memory catalog; the disk cache is ignored unless it matches the URL.
function setUrl(url) {
  const next = url || DEFAULT_URL;
  if (next !== catalogUrl) { catalogUrl = next; mem = null; inflight = null; }
}

module.exports = { getCatalog, search, normalize, getUrl, setUrl, DEFAULT_URL };
