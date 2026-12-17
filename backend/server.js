const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');
const { SCHEMA_SQL } = require('./schema');
const spoolmandb = require('./spoolmandb');

const app = express();
app.use(express.json());
app.use(cors());

// ---------- DB ----------
const dbPath = path.join(__dirname, 'usage.db');
const db = new sqlite3.Database(dbPath);

const run = (sql, p = []) => new Promise((res, rej) => db.run(sql, p, function (e) { e ? rej(e) : res(this); }));
const all = (sql, p = []) => new Promise((res, rej) => db.all(sql, p, (e, r) => (e ? rej(e) : res(r))));
const get = (sql, p = []) => new Promise((res, rej) => db.get(sql, p, (e, r) => (e ? rej(e) : res(r))));
const exec = sql => new Promise((res, rej) => db.exec(sql, e => (e ? rej(e) : res())));

// Serialises transactions on the single connection
let txChain = Promise.resolve();
function withTx(fn) {
  const p = txChain.then(async () => {
    await exec('BEGIN IMMEDIATE');
    try {
      const result = await fn();
      await exec('COMMIT');
      return result;
    } catch (e) {
      await exec('ROLLBACK').catch(() => {});
      throw e;
    }
  });
  txChain = p.catch(() => {});
  return p;
}

// ---------- helpers ----------
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const h = fn => (req, res) => fn(req, res).catch(err => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  console.error(`${req.method} ${req.path}:`, err);
  if (err.code === 'SQLITE_CONSTRAINT' || /constraint failed/i.test(err.message)) return res.status(409).json({ error: 'Constraint violation: ' + err.message });
  res.status(500).json({ error: err.message });
});

const round3 = n => Math.round(n * 1000) / 1000;
const isBlank = v => v === null || v === '' || v === undefined;

function coerce(type, v, key) {
  const bad = msg => { throw new HttpError(400, `${key}: ${msg}`); };
  switch (type) {
    case 'text': { const s = String(v ?? '').trim(); if (!s) bad('required'); return s; }
    case 'text?': return isBlank(v) ? null : String(v).trim() || null;
    case 'num': { const n = Number(v); if (isBlank(v) || !Number.isFinite(n) || n < 0) bad('must be a number >= 0'); return n; }
    case 'num?': { if (isBlank(v)) return null; const n = Number(v); if (!Number.isFinite(n) || n < 0) bad('must be a number >= 0'); return n; }
    case 'int': { const n = parseInt(v, 10); if (!Number.isInteger(n)) bad('must be an integer'); return n; }
    case 'bool': return v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0;
    case 'hex?': { if (isBlank(v)) return null; const s = String(v).replace(/^#/, '').trim().toUpperCase(); if (!/^[0-9A-F]{6,8}$/.test(s)) bad('must be a hex color'); return s; }
    case 'hexlist?': {
      if (isBlank(v) || (Array.isArray(v) && v.length === 0)) return null;
      const list = (Array.isArray(v) ? v : String(v).split(',')).map(x => String(x).replace(/^#/, '').trim().toUpperCase()).filter(Boolean);
      if (!list.every(x => /^[0-9A-F]{6,8}$/.test(x))) bad('must be a list of hex colors');
      return list.length ? list.join(',') : null;
    }
    case 'dir?': { if (isBlank(v)) return null; if (!['coaxial', 'longitudinal'].includes(v)) bad('must be coaxial or longitudinal'); return v; }
  }
  throw new Error('unknown type ' + type);
}

// spec: { column: { type, req } }
function collect(body, spec, partial) {
  const out = {};
  for (const [k, { type, req }] of Object.entries(spec)) {
    if (body[k] === undefined) {
      if (!partial && req) throw new HttpError(400, `${k}: required`);
      continue;
    }
    out[k] = coerce(type, body[k], k);
  }
  return out;
}
async function insertRow(table, out) {
  const keys = Object.keys(out);
  const r = await run(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map(k => out[k]));
  return r.lastID;
}
async function updateRow(table, id, out) {
  const keys = Object.keys(out);
  if (!keys.length) throw new HttpError(400, 'Nothing to update');
  const r = await run(`UPDATE ${table} SET ${keys.map(k => k + ' = ?').join(', ')} WHERE id = ?`, [...keys.map(k => out[k]), id]);
  if (r.changes === 0) throw new HttpError(404, 'Not found');
}
const idParam = req => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) throw new HttpError(400, 'Invalid id');
  return id;
};

const FILAMENT_SPEC = {
  name: { type: 'text', req: true },
  vendor: { type: 'text?' },
  material: { type: 'text?' },
  density: { type: 'num' },
  diameter: { type: 'num' },
  weight: { type: 'num?' },
  price: { type: 'num?' },
  color_hex: { type: 'hex?' },
  multi_color_hexes: { type: 'hexlist?' },
  multi_color_direction: { type: 'dir?' },
  external_id: { type: 'text?' },
  comment: { type: 'text?' }
};
const SPOOL_SPEC = {
  filament_id: { type: 'int', req: true },
  price: { type: 'num?' },            // null = use filament price
  initial_weight: { type: 'num?' },   // null = use filament weight
  used_weight: { type: 'num' },
  archived: { type: 'bool' },
  comment: { type: 'text?' }
};

// ---------- spool shaping ----------
const SPOOL_SELECT = `
  SELECT s.id, s.filament_id, s.price AS own_price, s.initial_weight AS own_initial_weight, s.used_weight,
         s.archived, s.comment, s.created_at, s.first_used, s.last_used,
         f.name AS f_name, f.vendor AS f_vendor, f.material AS f_material, f.density, f.diameter,
         f.weight AS f_weight, f.price AS f_price, f.color_hex, f.multi_color_hexes, f.multi_color_direction,
         f.comment AS f_comment
  FROM spools s JOIN filaments f ON f.id = s.filament_id`;

// price and initial_weight are the effective values (spool override, else filament default).
// own_price / own_initial_weight are the raw overrides, for edit forms.
function mapSpool(r) {
  const initial = r.own_initial_weight ?? r.f_weight ?? null;
  const price = r.own_price ?? r.f_price ?? null;
  return {
    id: r.id,
    filament_id: r.filament_id,
    price,
    initial_weight: initial,
    own_price: r.own_price,
    own_initial_weight: r.own_initial_weight,
    used_weight: r.used_weight,
    remaining_weight: initial == null ? null : Math.max(0, round3(initial - r.used_weight)),
    archived: !!r.archived,
    comment: r.comment,
    registered: r.created_at,
    first_used: r.first_used,
    last_used: r.last_used,
    display_name: [r.f_vendor, r.f_name].filter(Boolean).join(' - '),
    filament: {
      id: r.filament_id,
      name: r.f_name,
      vendor: { name: r.f_vendor },
      material: r.f_material,
      density: r.density,
      diameter: r.diameter,
      weight: r.f_weight,
      price: r.f_price,
      color_hex: r.color_hex,
      multi_color_hexes: r.multi_color_hexes,
      multi_color_direction: r.multi_color_direction,
      comment: r.f_comment
    }
  };
}
async function getSpool(id) {
  const row = await get(SPOOL_SELECT + ' WHERE s.id = ?', [id]);
  if (!row) throw new HttpError(404, 'Spool not found');
  return mapSpool(row);
}

// ---------- config ----------
let flowCompensationValue = 1.5;
let printJobsPerPage = 25;
const PER_PAGE_MIN = 5, PER_PAGE_MAX = 200;
async function loadSettings() {
  const flow = await get('SELECT value FROM settings WHERE key = ?', ['flowCompensationValue']);
  const n = flow ? parseFloat(flow.value) : NaN;
  if (Number.isFinite(n)) flowCompensationValue = n;
  const per = await get('SELECT value FROM settings WHERE key = ?', ['printJobsPerPage']);
  const pn = per ? parseInt(per.value, 10) : NaN;
  if (Number.isInteger(pn) && (pn === 0 || (pn >= PER_PAGE_MIN && pn <= PER_PAGE_MAX))) printJobsPerPage = pn; // 0 = all
  const url = await get('SELECT value FROM settings WHERE key = ?', ['spoolmandbUrl']);
  if (url && url.value) spoolmandb.setUrl(url.value);
  console.log('Flow compensation:', flowCompensationValue, '| SpoolmanDB URL:', spoolmandb.getUrl());
}
const upsertSetting = (key, value) =>
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value]);
const configJson = () => ({
  flowCompensationValue,
  printJobsPerPage,
  spoolmandbUrl: spoolmandb.getUrl(),
  spoolmandbDefaultUrl: spoolmandb.DEFAULT_URL
});

app.get('/api/config', (req, res) => res.json(configJson()));
app.post('/api/config', h(async (req, res) => {
  const { flowCompensationValue: flow, spoolmandbUrl: url, printJobsPerPage: perPage } = req.body;
  let newUrl;
  if (url !== undefined) {
    const s = String(url ?? '').trim();
    if (s) {
      let parsed;
      try { parsed = new URL(s); } catch (_) { throw new HttpError(400, 'spoolmandbUrl: not a valid URL'); }
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new HttpError(400, 'spoolmandbUrl: must start with http:// or https://');
    }
    newUrl = s; // empty string resets to the default
  }
  const newFlow = flow !== undefined ? coerce('num', flow, 'flowCompensationValue') : undefined;
  let newPer;
  if (perPage !== undefined) {
    newPer = coerce('int', perPage, 'printJobsPerPage');
    if (newPer !== 0 && (newPer < PER_PAGE_MIN || newPer > PER_PAGE_MAX)) throw new HttpError(400, `printJobsPerPage: must be 0 (all) or between ${PER_PAGE_MIN} and ${PER_PAGE_MAX}`);
  }

  if (newFlow !== undefined) { await upsertSetting('flowCompensationValue', String(newFlow)); flowCompensationValue = newFlow; }
  if (newPer !== undefined) { await upsertSetting('printJobsPerPage', String(newPer)); printJobsPerPage = newPer; }
  if (newUrl !== undefined) {
    if (newUrl) await upsertSetting('spoolmandbUrl', newUrl);
    else await run('DELETE FROM settings WHERE key = ?', ['spoolmandbUrl']);
    spoolmandb.setUrl(newUrl);
  }
  res.json({ success: true, ...configJson() });
}));

// ---------- filaments ----------
app.get('/api/filaments', h(async (req, res) => {
  res.json(await all('SELECT * FROM filaments ORDER BY vendor COLLATE NOCASE, name COLLATE NOCASE'));
}));
app.get('/api/filaments/:id', h(async (req, res) => {
  const row = await get('SELECT * FROM filaments WHERE id = ?', [idParam(req)]);
  if (!row) throw new HttpError(404, 'Filament not found');
  res.json(row);
}));
app.post('/api/filaments', h(async (req, res) => {
  const id = await insertRow('filaments', collect(req.body, FILAMENT_SPEC, false));
  res.status(201).json(await get('SELECT * FROM filaments WHERE id = ?', [id]));
}));
app.put('/api/filaments/:id', h(async (req, res) => {
  const id = idParam(req);
  await updateRow('filaments', id, collect(req.body, FILAMENT_SPEC, true));
  res.json(await get('SELECT * FROM filaments WHERE id = ?', [id]));
}));
app.delete('/api/filaments/:id', h(async (req, res) => {
  const id = idParam(req);
  const n = (await get('SELECT COUNT(*) AS n FROM spools WHERE filament_id = ?', [id])).n;
  if (n > 0) throw new HttpError(409, `Filament has ${n} spool(s). Remove or reassign them first.`);
  const r = await run('DELETE FROM filaments WHERE id = ?', [id]);
  if (r.changes === 0) throw new HttpError(404, 'Filament not found');
  res.json({ success: true });
}));

// ---------- SpoolmanDB import ----------
// Returns catalog matches already mapped to filament fields. The frontend loads one into the
// filament form, so the user can add a price before saving (POST /api/filaments).
app.get('/api/spoolmandb', h(async (req, res) => {
  const q = String(req.query.q || '').trim();
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
  let catalog;
  try {
    catalog = await spoolmandb.getCatalog({ refresh: req.query.refresh === 'true' });
  } catch (e) {
    throw new HttpError(502, `Could not download the SpoolmanDB catalog: ${e.message}`);
  }
  const imported = new Set((await all('SELECT external_id FROM filaments WHERE external_id IS NOT NULL')).map(r => r.external_id));
  const { total, results } = q.length >= 2 ? spoolmandb.search(catalog.entries, q, limit) : { total: 0, results: [] };
  res.json({
    total,
    results: results.map(r => ({ ...r, imported: imported.has(r.external_id) })),
    catalog_size: catalog.entries.length,
    fetched_at: catalog.fetched_at,
    stale: catalog.stale,
    ...(catalog.error && { error: catalog.error })
  });
}));

// ---------- spools ----------
app.get('/api/spools', h(async (req, res) => {
  const includeArchived = req.query.allow_archived === 'true';
  const rows = await all(SPOOL_SELECT + (includeArchived ? '' : ' WHERE s.archived = 0') + ' ORDER BY s.id');
  res.json(rows.map(mapSpool));
}));
app.get('/api/spools/:id', h(async (req, res) => res.json(await getSpool(idParam(req)))));
app.post('/api/spools', h(async (req, res) => {
  const id = await insertRow('spools', collect(req.body, SPOOL_SPEC, false));
  res.status(201).json(await getSpool(id));
}));
// Partial update. Archive/unarchive is { archived: true|false }.
app.put('/api/spools/:id', h(async (req, res) => {
  const id = idParam(req);
  await updateRow('spools', id, collect(req.body, SPOOL_SPEC, true));
  res.json(await getSpool(id));
}));
// Weight correction after weighing a spool. Changes used_weight only, no usage row is written.
app.post('/api/spools/:id/remaining', h(async (req, res) => {
  const id = idParam(req);
  const remaining = coerce('num', req.body.remaining_weight, 'remaining_weight');
  const spool = await getSpool(id);
  if (spool.initial_weight == null) throw new HttpError(400, 'Spool has no initial weight (set it on the spool or the filament first)');
  if (remaining > spool.initial_weight) throw new HttpError(400, `remaining_weight cannot exceed initial weight (${spool.initial_weight} g)`);
  await run('UPDATE spools SET used_weight = ? WHERE id = ?', [round3(spool.initial_weight - remaining), id]);
  res.json(await getSpool(id));
}));
app.delete('/api/spools/:id', h(async (req, res) => {
  const id = idParam(req);
  const n = (await get('SELECT COUNT(*) AS n FROM usage WHERE spool_id = ?', [id])).n;
  if (n > 0) throw new HttpError(409, `Spool has ${n} usage record(s). Archive it instead.`);
  const r = await run('DELETE FROM spools WHERE id = ?', [id]);
  if (r.changes === 0) throw new HttpError(404, 'Spool not found');
  res.json({ success: true });
}));

// ---------- usage ----------
app.post('/api/usage', h(async (req, res) => {
  const spoolId = parseInt(req.body.spool_id, 10);
  const weight = Number(req.body.weight);
  const note = req.body.note ? String(req.body.note) : null;
  if (!Number.isInteger(spoolId)) throw new HttpError(400, 'spool_id: must be an integer');
  if (!Number.isFinite(weight) || weight <= 0) throw new HttpError(400, 'weight: must be a number > 0');

  const result = await withTx(async () => {
    const row = await get(SPOOL_SELECT + ' WHERE s.id = ?', [spoolId]);
    if (!row) throw new HttpError(404, 'Spool not found');
    const spool = mapSpool(row);
    const usedAt = new Date().toISOString();
    const newUsed = round3(row.used_weight + weight);
    await run('UPDATE spools SET used_weight = ?, last_used = ?, first_used = COALESCE(first_used, ?) WHERE id = ?',
      [newUsed, usedAt, usedAt, spoolId]);
    await run('INSERT INTO usage (spool_id, used_at, weight, note) VALUES (?, ?, ?, ?)', [spoolId, usedAt, weight, note]);
    return { wasEmptied: spool.initial_weight != null && spool.initial_weight - newUsed < 0 };
  });
  res.json({ success: true, wasEmptied: result.wasEmptied });
}));

app.get('/api/usage/:spoolId', h(async (req, res) => {
  const rows = await all('SELECT used_at AS date, weight, note FROM usage WHERE spool_id = ? ORDER BY used_at DESC', [parseInt(req.params.spoolId, 10)]);
  res.json(rows.map(r => ({ date: r.date, weight: r.weight, ...(r.note && { note: r.note }) })));
}));

// One usage row shaped for the UI (cost is derived from the spool's effective price and initial weight)
function usageEntry(r, spools) {
  const s = spools.get(r.spool_id);
  const cost = s && s.price && s.initial_weight ? ((r.weight / s.initial_weight) * s.price).toFixed(2) : null;
  return {
    id: r.id,
    date: r.date,
    weight: r.weight,
    note: r.note,
    cost,
    spool: {
      id: r.spool_id,
      name: s?.filament.name || 'Unknown',
      vendor: s?.filament.vendor.name || 'Unknown',
      material: s?.filament.material || 'Unknown',
      color_hex: s?.filament.color_hex ?? null,
      multi_color_hexes: s?.filament.multi_color_hexes ?? null,
      multi_color_direction: s?.filament.multi_color_direction ?? null,
      price: s?.price,
      initial_weight: s?.initial_weight
    }
  };
}
const loadSpoolMap = async () => new Map((await all(SPOOL_SELECT)).map(r => [r.id, mapSpool(r)]));

// Full, unpaginated list (kept for scripts/exports)
app.get('/api/usage', h(async (req, res) => {
  const rows = await all('SELECT id, spool_id, used_at AS date, weight, note FROM usage ORDER BY used_at DESC');
  const spools = await loadSpoolMap();
  res.json(rows.map(r => usageEntry(r, spools)));
}));

// ---------- print jobs (usage rows grouped by hour + note, paginated) ----------
// A job = usage rows in the same UTC hour with the same note. Boundaries equal local hours for
// whole-hour offsets such as Singapore (UTC+8). Pagination is over jobs, so a job never splits.
const JOB_HOUR = 'substr(used_at, 1, 13)';
const JOB_NOTE = "COALESCE(note, '')";
app.get('/api/print-jobs', h(async (req, res) => {
  // page_size: 0 or 'all' = every job on one page; absent = the saved default
  let size = printJobsPerPage;
  if (req.query.page_size !== undefined) {
    if (req.query.page_size === 'all') {
      size = 0;
    } else {
      const raw = String(req.query.page_size);
      if (!/^(0|[1-9]\d*)$/.test(raw)) throw new HttpError(400, `page_size: must be 0 (all) or between ${PER_PAGE_MIN} and ${PER_PAGE_MAX}`);
      const asked = parseInt(raw, 10);
      if (asked !== 0 && (asked < PER_PAGE_MIN || asked > PER_PAGE_MAX)) {
        throw new HttpError(400, `page_size: must be 0 (all) or between ${PER_PAGE_MIN} and ${PER_PAGE_MAX}`);
      }
      size = asked;
    }
  }
  const unlimited = size === 0;
  const total = (await get(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM usage GROUP BY ${JOB_HOUR}, ${JOB_NOTE})`)).n;
  const pageSize = unlimited ? Math.max(total, 1) : size;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), pages);

  const groups = await all(
    `SELECT ${JOB_HOUR} AS hour, ${JOB_NOTE} AS note, MAX(used_at) AS last_at
     FROM usage GROUP BY hour, note ORDER BY last_at DESC, note LIMIT ? OFFSET ?`,
    [pageSize, (page - 1) * pageSize]);

  const jobs = [];
  if (groups.length) {
    // unlimited: every row belongs to a listed job, so skip the parameter-heavy filter
    const where = unlimited ? '1' : groups.map(() => `(${JOB_HOUR} = ? AND ${JOB_NOTE} = ?)`).join(' OR ');
    const rows = await all(
      `SELECT id, spool_id, used_at AS date, weight, note FROM usage WHERE ${where} ORDER BY used_at DESC`,
      unlimited ? [] : groups.flatMap(g => [g.hour, g.note]));
    const spools = await loadSpoolMap();
    const byKey = new Map(groups.map(g => {
      const key = `${g.hour}|${g.note}`;
      const job = { jobKey: key, date: g.last_at, note: g.note, entries: [], totalWeight: 0, totalCost: 0 };
      jobs.push(job);
      return [key, job];
    }));
    for (const r of rows) {
      const job = byKey.get(`${r.date.slice(0, 13)}|${r.note || ''}`);
      if (!job) continue;
      const e = usageEntry(r, spools);
      job.entries.push(e);
      job.totalWeight += parseFloat(e.weight) || 0;
      job.totalCost += parseFloat(e.cost) || 0;
    }
  }
  res.json({ jobs, total, page, pageSize: size, pages });
}));

// ---------- static frontend ----------
app.use(express.static(path.join(__dirname, 'frontend', 'dist')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'frontend', 'dist', 'index.html'));
});

// ---------- start ----------
const PORT = process.env.PORT || 4000;
(async () => {
  await exec('PRAGMA foreign_keys = ON');
  await exec(SCHEMA_SQL);
  // Migrations (idempotent)
  const filamentCols = await all('PRAGMA table_info(filaments)');
  if (!filamentCols.some(c => c.name === 'comment')) await exec('ALTER TABLE filaments ADD COLUMN comment TEXT');
  await loadSettings();
  console.log('Starting SpoolZMan backend...');
  app.listen(PORT, () => console.log(`Backend running on port ${PORT}`));
})().catch(err => { console.error('Startup failed:', err); process.exit(1); });
