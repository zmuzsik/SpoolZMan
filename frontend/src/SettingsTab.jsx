import React, { useEffect, useState } from 'react';
import { api, card, input, label, btn, btnGhost } from './ui.js';

export default function SettingsTab() {
  const [flow, setFlow] = useState('1.5');
  const [dbUrl, setDbUrl] = useState('');
  const [defaultUrl, setDefaultUrl] = useState('');
  const [message, setMessage] = useState('');

  const apply = c => {
    setFlow(String(c.flowCompensationValue));
    setDbUrl(c.spoolmandbUrl);
    setDefaultUrl(c.spoolmandbDefaultUrl);
  };

  useEffect(() => {
    api('/api/config').then(apply).catch(e => setMessage('Error loading settings: ' + e.message));
  }, []);

  const save = async e => {
    e.preventDefault();
    try {
      // an empty URL resets to the default
      const c = await api('/api/config', {
        method: 'POST',
        body: { flowCompensationValue: parseFloat(flow) || 0, spoolmandbUrl: dbUrl.trim() }
      });
      apply(c);
      setMessage('Settings saved');
    } catch (err) {
      setMessage('Error saving settings: ' + err.message);
    }
  };

  return (
    <div style={{ maxWidth: '640px' }}>
      <h2>Settings</h2>
      <form onSubmit={save} style={card}>
        <label style={label}>
          <span>Default flow compensation (grams)</span>
          <input type="number" min="0" max="20" step="0.1" value={flow} onChange={e => setFlow(e.target.value)} style={input} />
          <small style={{ color: '#999' }}>Pre-filled in a filament's compensation box when its checkbox is ticked on the Usage tab. Editable per filament.</small>
        </label>

        <label style={{ ...label, marginTop: '20px' }}>
          <span>SpoolmanDB catalog URL</span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input type="url" value={dbUrl} onChange={e => setDbUrl(e.target.value)} style={input} />
            <button type="button" style={btnGhost} onClick={() => setDbUrl(defaultUrl)} disabled={dbUrl === defaultUrl}>Default</button>
          </div>
          <small style={{ color: '#999' }}>JSON file used by "Import from SpoolmanDB" on the Filaments tab. Changing it downloads the catalog again on the next search.</small>
        </label>

        <div style={{ marginTop: '16px', display: 'flex', gap: '12px', alignItems: 'center' }}>
          <button type="submit" style={btn}>Save</button>
          {message && <span style={{ color: message.startsWith('Error') ? '#ff9999' : '#90ee90', fontSize: '13px' }}>{message}</span>}
        </div>
      </form>
    </div>
  );
}
