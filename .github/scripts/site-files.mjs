// Only browser resources and specific files offered by the portal belong in Pages.
const files = new Set([
  'CNAME', 'index.html', '404.html', 'robots.txt',
  'recovery/index.html','recovery/status.js','recovery/recovery.css',
  'control/index.html', 'control/manifest.webmanifest', 'control/sw.js',
  'control/shared-access.json',
  'control/assets/driver-app-qr.png', 'control/assets/driver-app-guide.png',
  'control/partner/index.html', 'control/partner/partner.css', 'control/partner/partner.js',
  'control/templates/district-contract-v1.xlsx',
  'control/templates/zeekr-showroom-contacts.xlsx',
  'control/templates/product-yard.xlsx',
  'control/templates/division-input.xlsx',
  'control/templates/profit.xlsx', 'control/templates/profit.pptx',
  'control/templates/incident-v1.pptx',
  'control/templates/incident-tesla-v1.docx',
  'control/driver/config.json', 'control/driver-app/config.json',
  'control/driver-app/manifest.json', 'control/supabase-pilot/config.json',
  'control/ocr/vendor/PP-OCRv5_mobile_det.tar',
  'control/ocr/vendor/korean_PP-OCRv5_mobile_rec.tar',
]);
// Invitation, recovery and staff account forms only.
for (const name of [
  'pilot.css', 'staff-named-account-ui.js',
  'staff-test-account-ui.js', 'reset.html', 'reset.js', 'accept.html', 'accept.js',
]) files.add('control/supabase-pilot/' + name);

export function publishableSecurityNotice(body) {
  if (/TEMPLATE ONLY|example\.invalid/i.test(body)) return false;
  const contact = /^Contact: (?:mailto:[^\s@]+@[^\s@]+\.[^\s@]+|https:\/\/[^\s]+)$/m.test(body);
  const expiry = Date.parse(body.match(/^Expires: (.+)$/m)?.[1] || '');
  return contact && expiry > Date.now() &&
    /^Canonical: https:\/\/cargo-agi\.com\/\.well-known\/security\.txt$/m.test(body);
}
export function isPublic(file) {
  if (file === '.well-known/security.txt') return true;
  if (file.split('/').some(part => !part || part.startsWith('.'))) return false;
  return files.has(file)
    || /^control\/assets\/(?:js\/[\w/-]+\.js|css\/[\w-]+\.css|icon-(?:192|512)\.png|logo(?:-mark)?\.png|NotoSansKR-ui\.woff2|NotoSansKR\.ttf|OFL\.txt)$/.test(file)
    || /^control\/(?:customer|driver|driver-app|truck-driver|review|truck-customer)\/[\w-]+\.(?:html|css|js)$/.test(file)
    || /^control\/ocr\/[\w-]+\.js$/.test(file)
    || /^control\/(?:ocr\/vendor|driver\/vendor|vendor)\/(?:[\w-]+\/)*[\w.-]+\.(?:js|mjs|wasm|traineddata\.gz)$/.test(file)
    || /^control\/(?:ocr\/vendor|driver\/vendor|vendor)\/(?:[\w-]+\/)*(?:[\w.-]*LICENSE[\w.-]*|NOTICE\.txt)$/.test(file);
}
