import React, { useEffect, useRef, useState } from 'react';
import ColorSwatch from './ColorSwatch.jsx';
import { api, card, input, label, btn, btnGhost, btnAction, btnActionDanger, th, td, table } from './ui.js';

const EMPTY = {
  name: '', vendor: '', material: '', weight: '', price: '', density: '1.24', diameter: '1.75',
  colorMode: 'single', color_hex: '#ff9800', multi: ['#ff0000', '#0000ff'], multi_color_direction: 'coaxial', external_id: '', comment: ''
};

const toForm = f => ({
  name: f.name || '', vendor: f.vendor || '', material: f.material || '',
  weight: f.weight ?? '', price: f.price ?? '', density: String(f.density ?? 1.24), diameter: String(f.diameter ?? 1.75),
  colorMode: f.multi_color_hexes ? 'multi' : f.color_hex ? 'single' : 'none',
  color_hex: f.color_hex ? `#${f.color_hex}` : '#ff9800',
  multi: f.multi_color_hexes ? f.multi_color_hexes.split(',').map(c => `#${c.trim()}`) : ['#ff0000', '#0000ff'],
  multi_color_direction: f.multi_color_direction || 'coaxial',
  external_id: f.external_id || '',
  comment: f.comment || ''
});

const toBody = f => ({
  name: f.name, vendor: f.vendor, material: f.material,
  weight: f.weight, price: f.price, density: f.density, diameter: f.diameter,
  color_hex: f.colorMode === 'single' ? f.color_hex : null,
  multi_color_hexes: f.colorMode === 'multi' ? f.multi : null,
  multi_color_direction: f.colorMode === 'multi' ? f.multi_color_direction : null,
  external_id: f.external_id,
  comment: f.comment
});

export default function FilamentsTab() {
  const [filaments, setFilaments] = useState([]);
  const [form, setForm] = useState(null); // null = hidden, else form state
  const [editId, setEditId] = useState(null);
  const [message, setMessage] = useState('');

  // SpoolmanDB import panel
  const [importOpen, setImportOpen] = useState(false);
  const [importQ, setImportQ] = useState('');
  const [importRes, setImportRes] = useState(null);
  const [importBusy, setImportBusy] = useState(false);
  const refreshNext = useRef(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const load = () => api('/api/filaments').then(setFilaments).catch(e => setMessage('Error: ' + e.message));
  useEffect(() => { load(); }, []);

  // Debounced catalog search; stale responses are ignored
  useEffect(() => {
    if (!importOpen) return undefined;
    const q = importQ.trim();
    if (q.length < 2 && !refreshNext.current) { setImportRes(null); return undefined; }
    let cancelled = false;
    const timer = setTimeout(() => {
      const refresh = refreshNext.current;
      refreshNext.current = false;
      setImportBusy(true);
      api(`/api/spoolmandb?q=${encodeURIComponent(q)}${refresh ? '&refresh=true' : ''}`)
        .then(r => { if (!cancelled) setImportRes(r); })
        .catch(e => { if (!cancelled) { setImportRes(null); setMessage('Error: ' + e.message); } })
        .finally(() => { if (!cancelled) setImportBusy(false); });
    }, refreshNext.current ? 0 : 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [importQ, importOpen, refreshTick]);

  const useImported = r => {
    setEditId(null);
    setForm(toForm(r));
    setImportOpen(false);
    setMessage('Details loaded from SpoolmanDB. Add a price if you like, then click Add.');
    window.scrollTo(0, 0);
  };

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const setMulti = (i, v) => setForm(f => ({ ...f, multi: f.multi.map((c, j) => (j === i ? v : c)) }));

  const save = async e => {
    e.preventDefault();
    try {
      await api(editId ? `/api/filaments/${editId}` : '/api/filaments', { method: editId ? 'PUT' : 'POST', body: toBody(form) });
      setForm(null); setEditId(null); setMessage(editId ? 'Filament updated' : 'Filament added');
      load();
    } catch (err) { setMessage('Error: ' + err.message); }
  };

  const remove = async f => {
    if (!window.confirm(`Delete filament "${f.name}"?`)) return;
    try { await api(`/api/filaments/${f.id}`, { method: 'DELETE' }); setMessage('Filament deleted'); load(); }
    catch (err) { setMessage('Error: ' + err.message); }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <h2>Filaments</h2>
        {!form && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button style={btnGhost} onClick={() => setImportOpen(o => !o)}>{importOpen ? 'Close import' : 'Import from SpoolmanDB'}</button>
            <button style={btn} onClick={() => { setEditId(null); setForm({ ...EMPTY }); }}>Add filament</button>
          </div>
        )}
      </div>
      {message && <div style={{ marginBottom: '12px', color: message.startsWith('Error') ? '#ff9999' : '#90ee90', fontSize: '13px' }}>{message}</div>}

      {importOpen && !form && (
        <div style={card}>
          <h3 style={{ marginTop: 0 }}>Import from SpoolmanDB</h3>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              autoFocus
              style={{ ...input, flex: '1 1 200px', width: 'auto' }}
              placeholder="Search vendor, name or material, e.g. bambu matte"
              value={importQ}
              onChange={e => setImportQ(e.target.value)}
            />
            <button
              type="button"
              style={btnGhost}
              disabled={importBusy}
              onClick={() => { refreshNext.current = true; setRefreshTick(n => n + 1); }}
            >
              Refresh catalog
            </button>
          </div>
          {importBusy && <div style={{ color: '#999', marginTop: '8px', fontSize: '13px' }}>Searching...</div>}
          {importRes && (
            <>
              <div style={{ color: '#999', margin: '8px 0', fontSize: '13px' }}>
                {importRes.total} match{importRes.total === 1 ? '' : 'es'}
                {importRes.total > importRes.results.length ? ` (showing ${importRes.results.length}, refine the search)` : ''}
                {' · '}catalog {importRes.catalog_size} filaments, downloaded {new Date(importRes.fetched_at).toLocaleString()}
                {importRes.stale && <span style={{ color: '#ff9999' }}> · download failed, showing cached copy ({importRes.error})</span>}
              </div>
              <div className="table-scroll" style={{ maxHeight: 'calc(100vh - 420px)', minHeight: '200px', overflowY: 'auto' }}>
                <table style={table}>
                  <thead>
                    <tr style={{ backgroundColor: '#2d2d2d' }}>
                      <th style={th}>Color</th><th className="hide-sm" style={th}>Vendor</th><th style={th}>Name</th><th style={th}>Material</th>
                      <th className="hide-sm" style={{ ...th, textAlign: 'right' }}>Ø (mm)</th><th style={{ ...th, textAlign: 'right' }}>Weight (g)</th><th style={th}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {importRes.results.map((r, i) => (
                      <tr key={`${r.external_id}-${i}`} style={{ borderTop: '1px solid #444' }}>
                        <td style={td}><ColorSwatch filament={r} /></td>
                        <td className="hide-sm" style={td}>{r.vendor || ''}</td>
                        <td style={td}>{r.name}</td>
                        <td style={td}>{r.material || ''}</td>
                        <td className="hide-sm" style={{ ...td, textAlign: 'right' }}>{r.diameter ?? ''}</td>
                        <td style={{ ...td, textAlign: 'right' }}>{r.weight ?? ''}</td>
                        <td className="actions" style={{ ...td, textAlign: 'right' }}>
                          {r.imported && <span style={{ color: '#999', marginRight: '8px', fontSize: '12px' }}>already added</span>}
                          <button style={btnAction} onClick={() => useImported(r)}>{r.imported ? 'Add again' : 'Use'}</button>
                        </td>
                      </tr>
                    ))}
                    {importRes.results.length === 0 && <tr><td style={{ ...td, textAlign: 'center', color: '#999' }} colSpan={7}>No matches</td></tr>}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {!importRes && !importBusy && <div style={{ color: '#999', marginTop: '8px', fontSize: '13px' }}>Type at least 2 characters. Picking a result opens the filament form pre-filled, so you can add a price before saving.</div>}
        </div>
      )}

      {form && (
        <form onSubmit={save} style={card}>
          <h3 style={{ marginTop: 0 }}>{editId ? 'Edit filament' : 'New filament'}</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
            <label style={label}>Name<input required style={input} value={form.name} onChange={e => set('name', e.target.value)} /></label>
            <label style={label}>Vendor<input style={input} value={form.vendor} onChange={e => set('vendor', e.target.value)} /></label>
            <label style={label}>Material<input style={input} placeholder="PLA, PETG..." value={form.material} onChange={e => set('material', e.target.value)} /></label>
            <label style={label}>Spool weight (g)<input type="number" min="0" step="any" style={input} value={form.weight} onChange={e => set('weight', e.target.value)} /></label>
            <label style={label}>Default price<input type="number" min="0" step="any" style={input} value={form.price} onChange={e => set('price', e.target.value)} /></label>
            <label style={label}>Density (g/cm³)<input type="number" min="0" step="any" style={input} value={form.density} onChange={e => set('density', e.target.value)} /></label>
            <label style={label}>Diameter (mm)<input type="number" min="0" step="any" style={input} value={form.diameter} onChange={e => set('diameter', e.target.value)} /></label>
            <label style={{ ...label, gridColumn: '1 / -1' }}>Comment<input style={input} placeholder="Shown on spools of this filament that have no comment of their own" value={form.comment} onChange={e => set('comment', e.target.value)} /></label>
          </div>

          <div style={{ marginTop: '16px' }}>
            <div style={{ display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '8px' }}>
              <span style={{ color: '#b0b0b0', fontSize: '14px' }}>Color</span>
              {[['single', 'Single'], ['multi', 'Multicolor'], ['none', 'None']].map(([v, text]) => (
                <label key={v} style={{ ...label, flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                  <input type="radio" name="colorMode" checked={form.colorMode === v} onChange={() => set('colorMode', v)} style={{ width: 'auto', margin: 0 }} />{text}
                </label>
              ))}
            </div>
            {form.colorMode === 'single' && (
              <input type="color" value={form.color_hex} onChange={e => set('color_hex', e.target.value)} style={{ width: '60px', height: '36px', padding: 0, border: '1px solid #444' }} />
            )}
            {form.colorMode === 'multi' && (
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                {form.multi.map((c, i) => (
                  <span key={i} style={{ display: 'inline-flex', gap: '2px' }}>
                    <input type="color" value={c} onChange={e => setMulti(i, e.target.value)} style={{ width: '48px', height: '36px', padding: 0, border: '1px solid #444' }} />
                    {form.multi.length > 2 && <button type="button" style={btnGhost} onClick={() => set('multi', form.multi.filter((_, j) => j !== i))}>×</button>}
                  </span>
                ))}
                <button type="button" style={btnGhost} onClick={() => set('multi', [...form.multi, '#ffffff'])}>+ color</button>
                <select value={form.multi_color_direction} onChange={e => set('multi_color_direction', e.target.value)} style={{ ...input, width: 'auto', maxWidth: '100%' }}>
                  <option value="coaxial">Coaxial (stripes along the strand)</option>
                  <option value="longitudinal">Longitudinal (color changes along the length)</option>
                </select>
                <ColorSwatch size={28} filament={{ multi_color_hexes: form.multi.map(c => c.replace('#', '')).join(','), multi_color_direction: form.multi_color_direction }} />
              </div>
            )}
          </div>

          <div style={{ marginTop: '16px', display: 'flex', gap: '12px' }}>
            <button type="submit" style={btn}>{editId ? 'Save' : 'Add'}</button>
            <button type="button" style={btnGhost} onClick={() => { setForm(null); setEditId(null); }}>Cancel</button>
          </div>
        </form>
      )}

      <div className="table-scroll">
      <table style={table}>
        <thead>
          <tr style={{ backgroundColor: '#2d2d2d' }}>
            <th style={th}>Color</th><th style={th}>Name</th><th className="hide-sm" style={th}>Vendor</th><th style={th}>Material</th>
            <th style={{ ...th, textAlign: 'right' }}>Weight (g)</th><th style={{ ...th, textAlign: 'right' }}>Price</th><th className="hide-sm" style={th}>Comment</th><th style={th}></th>
          </tr>
        </thead>
        <tbody>
          {filaments.map(f => (
            <tr key={f.id} style={{ borderTop: '1px solid #444' }}>
              <td style={td}><ColorSwatch filament={f} /></td>
              <td style={td}>{f.name}</td>
              <td className="hide-sm" style={td}>{f.vendor || ''}</td>
              <td style={td}>{f.material || ''}</td>
              <td style={{ ...td, textAlign: 'right' }}>{f.weight ?? ''}</td>
              <td style={{ ...td, textAlign: 'right' }}>{f.price != null ? f.price.toFixed(2) : ''}</td>
              <td className="hide-sm" style={{ ...td, maxWidth: '260px' }}>{f.comment || ''}</td>
              <td className="actions" style={{ ...td, textAlign: 'right' }}>
                <button style={btnAction} onClick={() => { setEditId(f.id); setForm(toForm(f)); window.scrollTo(0, 0); }}>Edit</button>{' '}
                <button style={btnActionDanger} onClick={() => remove(f)}>Delete</button>
              </td>
            </tr>
          ))}
          {filaments.length === 0 && <tr><td style={{ ...td, textAlign: 'center', color: '#999' }} colSpan={8}>No filaments yet</td></tr>}
        </tbody>
      </table>
      </div>
    </div>
  );
}
