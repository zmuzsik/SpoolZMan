// Shared inline styles for the management tabs (match the existing dark/orange look)
export const card = { padding: '16px', backgroundColor: '#232323', borderRadius: '8px', border: '1px solid #444', marginBottom: '20px' };
export const input = { backgroundColor: '#1e1e1e', color: '#fff', border: '1px solid #444', borderRadius: '4px', padding: '8px', boxSizing: 'border-box', width: '100%' };
export const label = { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px', color: '#b0b0b0' };
export const btn = { backgroundColor: '#ff9800', border: 'none', color: '#000', padding: '8px 16px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' };
export const btnGhost = { backgroundColor: '#2d2d2d', border: '1px solid #444', color: '#fff', padding: '6px 12px', borderRadius: '4px', cursor: 'pointer' };
export const btnDanger = { ...btnGhost, borderColor: '#a33', color: '#f66' };
export const btnAction = { ...btnGhost, padding: '5px 8px', borderRadius: '4px', fontSize: '12px', lineHeight: '1.2' };
export const btnActionDanger = { ...btnAction, borderColor: '#a33', color: '#f66' };
export const th = { textAlign: 'left', padding: '10px' };
export const td = { padding: '8px' };
export const table = { width: '100%', minWidth: '640px', borderCollapse: 'collapse', backgroundColor: '#1e1e1e' };

// Parse a JSON response, throwing the server's error message on failure.
export async function api(url, options) {
  const res = await fetch(url, options && options.body !== undefined
    ? { ...options, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(options.body) }
    : options);
  let data = null;
  try { data = await res.json(); } catch (_) { /* empty body */ }
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
  return data;
}
