// Only browser resources and specific files offered by the portal belong in Pages.
const files = new Set([
  'CNAME', 'index.html', 'styles.css', 'script.js',
  'control/index.html', 'control/manifest.webmanifest', 'control/sw.js',
  'control/shared-access.json', 'control/gov24-helper.zip',
  'control/templates/district-contract-v1.xlsx',
  'control/apps-script/Code.gs', 'control/apps-script/MainBoardReadOnly.gs',
  'control/driver/config.json', 'control/driver-app/config.json',
  'control/driver-app/manifest.json', 'control/supabase-pilot/config.json',
  'control/ocr/vendor/PP-OCRv5_mobile_det.tar',
  'control/ocr/vendor/korean_PP-OCRv5_mobile_rec.tar',
]);

export function isPublic(file) {
  if (file.split('/').some(part => !part || part.startsWith('.'))) return false;
  return files.has(file)
    || /^assets\/[\w.-]+\.(?:png|jpg)$/.test(file)
    || /^control\/assets\/(?:js\/[\w/-]+\.js|css\/[\w-]+\.css|icon-(?:192|512)\.png|logo(?:-mark)?\.png|NotoSansKR\.ttf|OFL\.txt)$/.test(file)
    || /^control\/(?:customer|driver|driver-app|review|truck-customer|supabase-pilot)\/[\w-]+\.(?:html|css|js)$/.test(file)
    || /^control\/ocr\/[\w-]+\.js$/.test(file)
    || /^control\/(?:ocr\/vendor|driver\/vendor|vendor)\/(?:[\w-]+\/)*[\w.-]+\.(?:js|mjs|wasm|traineddata\.gz)$/.test(file)
    || /^control\/(?:ocr\/vendor|driver\/vendor|vendor)\/(?:[\w-]+\/)*(?:[\w.-]*LICENSE[\w.-]*|NOTICE\.txt)$/.test(file);
}
