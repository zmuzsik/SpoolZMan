import React, { useEffect, useState } from 'react';
import ColorSwatch from './ColorSwatch.jsx';
import { api, card, input, label, btn, btnGhost, btnAction, btnActionDanger, th, td, table } from './ui.js';

const EMPTY = { filament_id: '', price: '', initial_weight: '', used_weight: '0', comment: '' };

export default function SpoolsTab() {
  const [spools, setSpools] = useState([]);
  const [filaments, setFilaments] = useState([]);
  const [showArchived, setShowArchived] = useState(false);
  const [form, setForm] = useState(null);
  const [editId, setEditId] = useState(null);
  const [message, setMessage] = useState('');

  const load = () => {
    api(`/api/spools?allow_archived=${showArchived}`).then(setSpools).catch(e => setMessage('Error: ' + e.message));
    api('/api/filaments').then(setFilaments).catch(e => setMessage('Error: ' + e.message));
  };
  useEffect(() => { load(); }, [showArchived]);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const chosen = form && filaments.find(f => String(f.id) === String(form.filament_id));

  const startEdit = s => {
    setEditId(s.id);
    setForm({ filament_id: String(s.filament_id), price: s.own_price ?? '', initial_weight: s.own_initial_weight ?? '', used_weight: String(s.used_weight), comment: s.comment || '' });
    window.scrollTo(0, 0);
  };

  const save = async e => {
    e.preventDefault();
    try {
      const body = { filament_id: form.filament_id, price: form.price, initial_weight: form.initial_weight, used_weight: form.used_weight, comment: form.comment };
      await api(editId ? `/api/spools/${editId}` : '/api/spools', { method: editId ? 'PUT' : 'POST', body });
      setForm(null); setEditId(null); setMessage(editId ? 'Spool updated' : 'Spool added');
      load();
    } catch (err) { setMessage('Error: ' + err.message); }
  };

  const setArchived = async (s, archived) => {
    try { await api(`/api/spools/${s.id}`, { method: 'PUT', body: { archived } }); load(); }
    catch (err) { setMessage('Error: ' + err.message); }
  };

  const correct = async s => {
    const v = window.prompt(`Weighed remaining filament for spool #${s.id} (g):`, s.remaining_weight ?? '');
    if (v === null || v.trim() === '') return;
    try { await api(`/api/spools/${s.id}/remaining`, { method: 'POST', body: { remaining_weight: v } }); setMessage('Remaining weight corrected'); load(); }
    catch (err) { setMessage('Error: ' + err.message); }
  };

  const remove = async s => {
    if (!window.confirm(`Delete spool #${s.id}?`)) return;
    try { await api(`/api/spools/${s.id}`, { method: 'DELETE' }); setMessage('Spool deleted'); load(); }
    catch (err) { setMessage('Error: ' + err.message); }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <h2>Spools</h2>
        <div style={{ display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap' }}>
          <label style={{ ...label, flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
            <input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} style={{ width: 'auto', margin: 0 }} />
            Show archived
          </label>
          {!form && <button style={btn} onClick={() => { setEditId(null); setForm({ ...EMPTY }); }}>Add spool</button>}
        </div>
      </div>
      {message && <div style={{ marginBottom: '12px', color: message.startsWith('Error') ? '#ff9999' : '#90ee90', fontSize: '13px' }}>{message}</div>}

      {form && (
        <form onSubmit={save} style={card}>
          <h3 style={{ marginTop: 0 }}>{editId ? `Edit spool #${editId}` : 'New spool'}</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
            <label style={label}>Filament
              <select required style={input} value={form.filament_id} onChange={e => set('filament_id', e.target.value)}>
                <option value="">Select...</option>
                {filaments.map(f => <option key={f.id} value={f.id}>{[f.vendor, f.name, f.material].filter(Boolean).join(' - ')}</option>)}
              </select>
            </label>
            <label style={label}>Price
              <input type="number" min="0" step="any" style={input} value={form.price} placeholder={chosen?.price != null ? `default ${chosen.price}` : 'default'} onChange={e => set('price', e.target.value)} />
            </label>
            <label style={label}>Initial weight (g)
              <input type="number" min="0" step="any" style={input} value={form.initial_weight} placeholder={chosen?.weight != null ? `default ${chosen.weight}` : 'default'} onChange={e => set('initial_weight', e.target.value)} />
            </label>
            <label style={label}>Used weight (g)
              <input type="number" min="0" step="any" style={input} value={form.used_weight} onChange={e => set('used_weight', e.target.value)} />
            </label>
            <label style={{ ...label, gridColumn: '1 / -1' }}>Comment
              <input style={input} value={form.comment} onChange={e => set('comment', e.target.value)} />
            </label>
          </div>
          <small style={{ color: '#999', display: 'block', marginTop: '8px' }}>Leave price and initial weight empty to use the filament's defaults.</small>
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
            <th className="hide-sm" style={th}>#</th><th style={th}>Color</th><th style={th}>Filament</th><th style={th}>Material</th><th className="hide-sm" style={th}>Vendor</th>
            <th style={{ ...th, textAlign: 'right' }}>Price</th><th style={{ ...th, textAlign: 'right' }}>Used (g)</th>
            <th style={{ ...th, textAlign: 'right' }}>Remaining (g)</th><th className="hide-sm" style={th}>Comment</th><th style={th}></th>
          </tr>
        </thead>
        <tbody>
          {spools.map(s => (
            <tr key={s.id} style={{ borderTop: '1px solid #444', opacity: s.archived ? 0.55 : 1 }}>
              <td className="hide-sm" style={td}>{s.id}</td>
              <td style={td}><ColorSwatch filament={s.filament} /></td>
              <td style={td}>{s.filament.name}{s.archived && <span style={{ color: '#999' }}> (archived)</span>}</td>
              <td style={td}>{s.filament.material || ''}</td>
              <td className="hide-sm" style={td}>{s.filament.vendor.name || ''}</td>
              <td style={{ ...td, textAlign: 'right' }}>{s.price != null ? s.price.toFixed(2) : ''}{s.own_price != null && <span title="Spool-specific price" style={{ color: '#ff9800' }}> *</span>}</td>
              <td style={{ ...td, textAlign: 'right' }}>{s.used_weight.toFixed(1)}</td>
              <td style={{ ...td, textAlign: 'right' }}>{s.remaining_weight != null ? s.remaining_weight.toFixed(1) : 'N/A'}</td>
              <td className="hide-sm" style={{ ...td, maxWidth: '260px', ...(!s.comment && { color: '#999', fontStyle: 'italic' }) }}>{s.comment || s.filament.comment || ''}</td>
              <td className="actions" style={{ ...td, textAlign: 'right' }}>
                <button style={btnAction} onClick={() => startEdit(s)}>Edit</button>{' '}
                <button style={btnAction} onClick={() => correct(s)}>Weigh</button>{' '}
                <button style={btnAction} onClick={() => setArchived(s, !s.archived)}>{s.archived ? 'Unarchive' : 'Archive'}</button>{' '}
                <button style={btnActionDanger} onClick={() => remove(s)}>Delete</button>
              </td>
            </tr>
          ))}
          {spools.length === 0 && <tr><td style={{ ...td, textAlign: 'center', color: '#999' }} colSpan={10}>No spools</td></tr>}
        </tbody>
      </table>
      </div>
      <small style={{ color: '#999', display: 'block', marginTop: '8px' }}>* spool-specific price. Delete only works for spools without usage records, archive the rest. Grey italic comment = inherited from the filament.</small>
    </div>
  );
}
