import React, { useState } from 'react';
import './App.css';
import UsageTab from './UsageTab.jsx';
import SpoolsTab from './SpoolsTab.jsx';
import FilamentsTab from './FilamentsTab.jsx';
import SettingsTab from './SettingsTab.jsx';

const TABS = [
  ['usage', 'Usage', UsageTab],
  ['spools', 'Spools', SpoolsTab],
  ['filaments', 'Filaments', FilamentsTab],
  ['settings', 'Settings', SettingsTab]
];

function App() {
  const [tab, setTab] = useState(() => (TABS.some(t => t[0] === location.hash.slice(1)) ? location.hash.slice(1) : 'usage'));
  const select = id => { setTab(id); history.replaceState(null, '', `#${id}`); };
  const Active = TABS.find(t => t[0] === tab)[2];

  return (
    <div style={{ width: '100%', minHeight: '100vh' }}>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px 24px', padding: '12px 20px', backgroundColor: '#1a1a1a', borderBottom: '1px solid #444' }}>
        <h1 style={{ fontSize: '20px', margin: 0, color: '#ff9800' }}>SpoolZMan</h1>
        <div style={{ display: 'flex', gap: '4px', overflowX: 'auto', maxWidth: '100%' }}>
          {TABS.map(([id, text]) => (
            <button
              key={id}
              onClick={() => select(id)}
              style={{
                backgroundColor: tab === id ? '#ff9800' : 'transparent',
                color: tab === id ? '#000' : '#fff',
                border: 'none', padding: '8px 16px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', whiteSpace: 'nowrap', flex: '0 0 auto'
              }}
            >
              {text}
            </button>
          ))}
        </div>
      </div>
      <div className="app-content">
        <Active />
      </div>
    </div>
  );
}

export default App;
