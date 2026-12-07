import React from 'react';

// Round swatch for a filament: single color, multicolor gradient, or empty.
export default function ColorSwatch({ filament, size = 16 }) {
  const base = {
    display: 'inline-block',
    width: size,
    height: size,
    borderRadius: '50%',
    border: '1px solid #666',
    verticalAlign: 'middle'
  };
  if (filament?.color_hex) {
    return <span style={{ ...base, backgroundColor: `#${filament.color_hex}` }} />;
  }
  if (filament?.multi_color_hexes) {
    const dir = filament.multi_color_direction === 'longitudinal' ? '0deg' : '90deg';
    const stops = filament.multi_color_hexes.split(',').map(c => `#${c.trim()}`).join(', ');
    return <span style={{ ...base, background: `linear-gradient(${dir}, ${stops})` }} />;
  }
  return null;
}
