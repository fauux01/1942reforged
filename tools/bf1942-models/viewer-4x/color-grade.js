// Local mod: an optional display-space film grade in the existing composite.
// Original recipes inspired by film printing; these are not stock/LUT replicas.
export const COLOR_DEFAULTS = Object.freeze({
  preset: 'original', strength: 1, exposure: 0, contrast: 1, saturation: 1,
  vibrance: 0, warmth: 0, tint: 0, fade: 0,
  shadowColor: '#295c78', shadows: 0, highlightColor: '#ffd197', highlights: 0,
  vignette: 1, fpAmount: 0.3, fpRadius: 0.42, fpSoftness: 0.63,
});

// Shared bounds for controls and untrusted persisted rows.
export const COLOR_SLIDERS = [
  ['strength', 'Look strength', 0, 1, 0.01],
  ['exposure', 'Exposure (stops)', -2, 2, 0.05],
  ['contrast', 'Contrast', 0.5, 1.8, 0.01],
  ['saturation', 'Saturation', 0, 1.8, 0.01],
  ['vibrance', 'Vibrance', -1, 1, 0.01],
  ['warmth', 'Warmth', -1, 1, 0.01],
  ['tint', 'Tint (green / magenta)', -1, 1, 0.01],
  ['fade', 'Faded blacks', 0, 0.25, 0.005],
  ['shadows', 'Shadow tint', 0, 0.4, 0.01],
  ['highlights', 'Highlight tint', 0, 0.4, 0.01],
];
export const VIGNETTE_SLIDERS = [
  ['vignette', 'Overall vignette multiplier', 0, 3, 0.05],
  ['fpAmount', 'First-person darkness', 0, 1, 0.01],
  ['fpRadius', 'First-person clear radius', 0, 0.95, 0.01],
  ['fpSoftness', 'First-person feather', 0.05, 1, 0.01],
];

export const COLOR_PRESETS = {
  original: { label: 'Original map', description: 'The map\'s existing color, with no extra correction.', values: {} },
  pacific: { label: 'Pacific print', description: 'Rich cyan seas, golden highlights and deep print contrast.',
    values: { contrast: 1.19, saturation: 1.1, vibrance: 0.2, warmth: 0.12, tint: 0.03, shadows: 0.1, highlights: 0.12 } },
  eterna: { label: 'Soft cinema', description: 'A restrained daylight negative: gentle contrast, cool shadows and warm highlights.',
    values: { contrast: 1.06, saturation: 0.88, warmth: 0.03, fade: 0.025, shadows: 0.09, highlights: 0.07 } },
  chrome: { label: 'Vintage chrome', description: 'Warm slide-film color, bold reds and dense shadows.',
    values: { contrast: 1.17, saturation: 1.14, warmth: 0.16, tint: 0.06, shadowColor: '#37486b', shadows: 0.06, highlights: 0.09 } },
  negative: { label: 'Soft negative 400', description: 'Warm, restrained color and open shadows, inspired by professional color-negative film.',
    values: { contrast: 0.96, saturation: 0.88, warmth: 0.1, tint: 0.035, fade: 0.028, shadows: 0.035, highlights: 0.055 } },
  pastel: { label: 'Pastel daylight', description: 'Airy pastel color with cool green shadows and delicate warmth in the light.',
    values: { exposure: 0.12, contrast: 0.94, saturation: 0.82, warmth: -0.025, fade: 0.025, shadowColor: '#46786c', shadows: 0.07, highlights: 0.06 } },
  gold: { label: 'Golden consumer 200', description: 'A warm everyday-photo print with sunny yellows and lively color.',
    values: { contrast: 1.08, saturation: 1.12, warmth: 0.23, tint: 0.025, fade: 0.012, shadowColor: '#615e47', shadows: 0.045, highlights: 0.1 } },
  bleach: { label: 'Bleach bypass', description: 'Hard contrast and drained color for a gritty war-film look.',
    values: { contrast: 1.3, saturation: 0.48, warmth: -0.08, shadows: 0.06 } },
  faded: { label: 'Faded 1940s', description: 'Lifted blacks, muted greens and an aged amber print.',
    values: { contrast: 1.08, saturation: 0.7, warmth: 0.22, fade: 0.065, shadowColor: '#625944', shadows: 0.12, highlights: 0.12 } },
  newsreel: { label: 'Silver newsreel', description: 'High-contrast monochrome with a slight silver tone.',
    values: { contrast: 1.24, saturation: 0, fade: 0.015, shadowColor: '#64717c', shadows: 0.025 } },
};

export function cleanColorSettings(raw, defaults = COLOR_DEFAULTS) {
  const out = { ...defaults };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, , min, max] of [...COLOR_SLIDERS, ...VIGNETTE_SLIDERS]) {
    if (typeof raw[key] === 'number' && Number.isFinite(raw[key])) out[key] = Math.max(min, Math.min(max, raw[key]));
  }
  for (const key of ['shadowColor', 'highlightColor']) {
    if (typeof raw[key] === 'string' && /^#[\da-f]{6}$/i.test(raw[key])) out[key] = raw[key];
  }
  if (raw.preset === 'custom' || Object.hasOwn(COLOR_PRESETS, raw.preset)) out.preset = raw.preset;
  return out;
}

/** One row per mod/map, loaded even with the tuner closed. No shared mutable
 * defaults, no carry-over to the next map, no writes just from opening it. */
export function createColorGrade({ storage, defaults = COLOR_DEFAULTS } = {}) {
  const base = cleanColorSettings(defaults);
  let key = null;
  const state = { settings: { ...base }, level: '', bypass: false, onChange: null };
  state.setLevel = (level, mod = 'bf1942') => {
    state.level = String(level);
    key = `bfColor.v1:${encodeURIComponent(String(mod).toLowerCase())}:${encodeURIComponent(state.level.toLowerCase())}`;
    let raw;
    try { raw = JSON.parse(storage?.getItem(key) ?? 'null'); } catch { /* unavailable or malformed */ }
    state.settings = cleanColorSettings(raw, base);
    state.bypass = false;
    state.onChange?.();
  };
  const save = () => {
    if (!key) return false;
    try {
      if (!storage) return false;
      storage.setItem(key, JSON.stringify(state.settings));
      return true;
    } catch { return false; }
  };
  state.update = patch => {
    state.settings = cleanColorSettings({ ...state.settings, ...patch }, base);
    const saved = save();
    state.onChange?.();
    return saved;
  };
  state.preset = name => {
    if (!Object.hasOwn(COLOR_PRESETS, name)) return false;
    // Changing a look must not change the user's lens settings.
    const lens = Object.fromEntries(VIGNETTE_SLIDERS.map(([k]) => [k, state.settings[k]]));
    return state.update({ ...base, ...COLOR_PRESETS[name].values, ...lens, preset: name });
  };
  state.reset = () => {
    state.settings = { ...base };
    state.bypass = false;
    let saved = false;
    try { if (storage && key) { storage.removeItem(key); saved = true; } } catch { /* session only */ }
    state.onChange?.();
    return saved;
  };
  return state;
}

// Operates after the map's existing grade, before lens/gameplay overlays.
// An identity row or strength zero preserves the old output. No extra pass,
// texture fetch, LUT allocation or shader recompilation on slider changes.
export const COLOR_GLSL = `
  uniform float colorStrength;
  uniform vec4 colorTone; // exposure stops, contrast, saturation, vibrance
  uniform vec3 colorBalance; // warmth, tint, faded blacks
  uniform vec4 colorShadows;
  uniform vec4 colorHighlights;
  vec3 filmGrade( vec3 source ) {
    if ( colorStrength <= 0.0 ) return source;
    vec3 c = max( source, vec3( 0.0 ) );
    if ( colorTone.x != 0.0 ) {
      // Exposure in linear light, with the same sRGB transfer as the composite.
      c = mix( c / 12.92, pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), step( 0.04045, c ) );
      c *= exp2( colorTone.x );
      c = mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) );
    }
    c *= vec3( 1.0 + colorBalance.x * 0.18 + colorBalance.y * 0.06,
               1.0 - colorBalance.y * 0.12, 1.0 - colorBalance.x * 0.18 + colorBalance.y * 0.06 );
    c = ( c - 0.5 ) * colorTone.y + 0.5;
    float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    float chroma = max( c.r, max( c.g, c.b ) ) - min( c.r, min( c.g, c.b ) );
    float sat = colorTone.z * ( 1.0 + colorTone.w * ( 1.0 - clamp( chroma, 0.0, 1.0 ) ) );
    c = mix( vec3( l ), c, sat );
    // Multiply split tones, preserving black and the source's detail.
    c *= vec3( 1.0 ) + ( colorShadows.rgb * 2.0 - 1.0 ) * colorShadows.a * ( 1.0 - smoothstep( 0.15, 0.65, l ) );
    c *= vec3( 1.0 ) + ( colorHighlights.rgb * 2.0 - 1.0 ) * colorHighlights.a * smoothstep( 0.35, 0.9, l );
    c = mix( c, vec3( 1.0 ), colorBalance.z );
    return mix( source, c, colorStrength );
  }
`;
