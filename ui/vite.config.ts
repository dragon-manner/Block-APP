import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';

// Older Android System WebViews (a phone that hasn't updated it from the Play Store, Huawei
// without Play services) drop every declaration that uses color-mix() (Chrome 111+), and with
// it a chip's tint or a card's edge. This adds a plain fallback declaration in front of each
// one; engines that know color-mix() take the later line, the rest keep the fallback.
//
//   color-mix(in srgb, var(--x) N%, transparent) → rgba(var(--x-rgb), N/100) when styles.css
//     defines --x-rgb, else transparent (a lost tint, never a solid block of colour);
//   color-mix(in srgb, A N%, B)                  → whichever of A and B carries more weight.
const RGB_VARS = new Set(['lime', 'ember', 'good', 'bad', 'warn', 'gold', 'hue']);

function fallbackFor(value: string): string | null {
  let changed = false;
  const out = value.replace(/color-mix\(in srgb,\s*((?:var\([^()]*(?:\([^()]*\))?[^()]*\)|#[0-9a-fA-F]{3,8}|[a-z]+))\s+([\d.]+)%\s*,\s*((?:var\([^()]*(?:\([^()]*\))?[^()]*\)|#[0-9a-fA-F]{3,8}|[a-z]+))\s*\)/g, (_m, a: string, pct: string, b: string) => {
    changed = true;
    const n = Number(pct);
    if (b === 'transparent') {
      const v = /^var\(--([a-z0-9-]+)/.exec(a);
      if (v && RGB_VARS.has(v[1])) return `rgba(var(--${v[1]}-rgb), ${(n / 100).toFixed(2)})`;
      return 'transparent';
    }
    return n >= 50 ? a : b;
  });
  return changed && !out.includes('color-mix(') ? out : null;
}

function colorMixFallback(): Plugin {
  return {
    name: 'canopy-color-mix-fallback',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('.css')) return null;
      const next = code.replace(/(^|[;{\s])([a-z-]+)\s*:\s*([^;{}]*color-mix\([^;{}]*);/g, (m, pre: string, prop: string, value: string) => {
        const fb = fallbackFor(value);
        return fb ? `${pre}${prop}: ${fb}; ${prop}: ${value};` : m;
      });
      return next === code ? null : { code: next, map: null };
    },
  };
}

// base './' so the same build loads from the Go server at /, from Tauri's custom protocol, and
// from the Android WebView's asset loader path without rewriting URLs.
//
// Targets reach back to Chrome 70 (Android 8's WebView when it was never updated): esbuild
// lowers ?. ?? and ??= for it, and lowers newer CSS shorthands (inset) in the stylesheet.
export default defineConfig({
  base: './',
  plugins: [colorMixFallback(), preact()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: ['es2019', 'chrome70', 'firefox78', 'safari13'],
    cssTarget: ['chrome70', 'firefox78', 'safari13'],
    assetsInlineLimit: 0,
  },
  server: { port: 5173 },
});
