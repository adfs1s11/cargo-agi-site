// Verify every same-origin path the app is known to load exists in the artifact.
import {readFileSync, existsSync, readdirSync, statSync} from 'node:fs';
import {join, dirname, resolve, relative} from 'node:path';
const root = resolve(process.argv[2] || '_site');
const missing = [];
// Intentionally unpublished; the caller already degrades gracefully (try/catch fallback text).
const EXPECTED_ABSENT = new Set(['control/apps-script/Code.gs']);
const need = (fromFile, ref) => {
  const clean = ref.split(/[?#]/)[0];
  if (!clean || /^(https?:|data:|blob:|mailto:|#)/.test(ref)) return;
  const target = clean.startsWith('/') ? join(root, clean) : join(dirname(fromFile), clean);
  const ok = existsSync(target) && (statSync(target).isFile() || clean.endsWith('/'));
  if (!ok && !EXPECTED_ABSENT.has(relative(root, target))) missing.push(`${relative(root, fromFile)} -> ${ref}`);
};
const control = join(root, 'control');
// 1) service-worker precache list (one missing file aborts SW install)
const sw = readFileSync(join(control, 'sw.js'), 'utf8');
for (const [, p] of sw.matchAll(/^\s*"(\.\/[^"]*)",?$/gm)) need(join(control, 'sw.js'), p);
// 2) importmap targets
const idx = readFileSync(join(control, 'index.html'), 'utf8');
const map = JSON.parse(idx.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
for (const v of Object.values(map.imports)) need(join(control, 'index.html'), v);
// 3) static imports, fetch(), new URL(..., import.meta.url), src/href in all shipped html/js/css
const walk = d => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? (n === 'vendor' ? [] : walk(p)) : [p]; });
for (const f of walk(control).filter(f => /\.(m?js|html|css|json|webmanifest)$/.test(f))) {
  const s = readFileSync(f, 'utf8');
  // Module-relative: static/dynamic imports, new URL(x, import.meta.url), CSS @import, manifest icons.
  const moduleRel = [/\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]/g, /\bimport\(\s*['"](\.{1,2}\/[^'"]+)['"]/g,
    /new URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url/g, /@import url\(['"]?([^'")]+)['"]?\)/g,
    /"src"\s*:\s*"([^"]+)"/g, /importScripts\(['"]([^'"]+)['"]\)/g];
  for (const re of moduleRel) for (const [, r] of s.matchAll(re)) need(f, r);
  // Page-relative: src/href in markup, plain fetch('x'), new URL('x', location.href / './vendor/' etc.).
  // Staff-app modules run on control/index.html; other apps' scripts sit next to their own page.
  const page = f.startsWith(join(control, 'assets')) ? join(control, 'index.html') : f;
  const pageRel = [/\b(?:src|href)=["']([^"'$`{}]+)["']/g, /fetch\(\s*['"]([^'"]+)['"]/g,
    /new URL\(\s*['"]([^'"]+)['"]\s*,\s*location\.href/g];
  for (const re of pageRel) for (const [, r] of s.matchAll(re)) need(page, r);
}
// 4) OCR runtime files loaded via computed base URLs (not visible to the patterns above)
for (const p of ['control/driver/vendor/worker.min.js', 'control/driver/vendor/tesseract-core-simd-lstm.wasm.js',
  'control/driver/vendor/kor.traineddata.gz', 'control/driver/vendor/eng.traineddata.gz',
  'control/ocr/vendor/assets/worker-entry-C9UNuyOJ.js', 'control/ocr/vendor/PP-OCRv5_mobile_det.tar',
  'control/ocr/vendor/korean_PP-OCRv5_mobile_rec.tar', 'control/ocr/vendor/ort-wasm-simd-threaded.jsep.wasm',
  'control/ocr/vendor/ort-wasm-simd-threaded.jsep.mjs']) need(join(root, 'x'), p);
// 5) manifest icons resolve against the manifest
const man = JSON.parse(readFileSync(join(control, 'manifest.webmanifest'), 'utf8'));
for (const i of man.icons) need(join(control, 'manifest.webmanifest'), i.src);
if (missing.length) { console.error('MISSING in artifact:\n' + [...new Set(missing)].join('\n')); process.exit(1); }
console.log('all references resolve');
