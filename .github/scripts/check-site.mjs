import {createHash} from 'node:crypto';
import {readdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {isPublic, publishableSecurityNotice} from './site-files.mjs';

const root = process.argv[2];
if (!root) throw Error('Pass the assembled directory.');
const files = new Set();
async function inspect(dir = '') {
  for (const entry of await readdir(path.join(root, dir), {withFileTypes:true})) {
    const file = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) await inspect(file);
    else {
      if (!entry.isFile() || (file !== '.nojekyll' && !isPublic(file))) throw Error('Unexpected public file: '+file);
      files.add(file);
    }
  }
}
await inspect();
// Existing staff tabs may open these modules for the first time after deployment.
for(const module of ['ui/pages/shared-fleet','ui/pages/board','ui/sheet-import-modal','ui/sheet-refresh-day','ui/board-sheet-watch']){
  requireFile('control/assets/js/'+module+'.js','Staff session compatibility');
}
const accountPages=['config.json','pilot.css','staff-named-account-ui.js','staff-test-account-ui.js','reset.html','reset.js','accept.html','accept.js'];
for(const file of files)if(file.startsWith('control/supabase-pilot/')&&!accountPages.includes(path.basename(file)))throw Error('Unexpected account asset '+file);
for(const file of accountPages)requireFile('control/supabase-pilot/'+file,'Account assets');
if (files.has('.well-known/security.txt') && !publishableSecurityNotice(await readFile(path.join(root,'.well-known/security.txt'),'utf8')))
  throw Error('Invalid or expired security contact notice.');
const text = file => readFile(path.join(root,file),'utf8');
function requireFile(file, source) {
  if (!files.has(file)) throw Error(source+' requires missing file '+file);
}
function checkRef(ref, source) {
  if (!ref || ref.startsWith('#')) return;
  const base = new URL(source,'https://site.invalid/');
  const url = new URL(ref,base);
  if (url.origin !== base.origin) return;
  const name = decodeURIComponent(url.pathname).slice(1);
  requireFile(!name || name.endsWith('/') ? name+'index.html' : name,source);
}
for (const file of ['CNAME','.nojekyll','robots.txt','index.html','control/index.html','control/customer/index.html','control/truck-customer/index.html','control/driver/index.html','control/driver-app/index.html','control/review/index.html','control/shared-access.json','control/sw.js','control/templates/district-contract-v1.xlsx','control/driver-app/config.json','control/driver/config.json','control/supabase-pilot/config.json','control/driver-app/manifest.json','control/manifest.webmanifest']) requireFile(file,'Pages');
requireFile('control/templates/incident-v1.pptx','Incident report');
requireFile('control/templates/incident-tesla-v1.docx','Tesla report');
if(createHash('sha256').update(await readFile(path.join(root,'control/templates/incident-tesla-v1.docx'))).digest('hex')!=='535ad764cd32bda8733d8f13fef0d3e590dbe9fad3ce138043273d6972ba5277')throw Error('Verify the empty Tesla form before publishing.');
// Only the sanitized blank may be public. Never publish a populated company report.
if(createHash('sha256').update(await readFile(path.join(root,'control/templates/incident-v1.pptx'))).digest('hex')!=='eb8f53597fffc27f304a0f61707bdab446f2413636111269ffc51b3772272c1e')throw Error('Unexpected incident template. Verify redaction before release.');
for (const name of ['index.html','partner.js','partner.css']) requireFile('control/partner/'+name,'Partner portal');
for (const name of ['accept','reset'])
  requireFile('control/supabase-pilot/'+name+'.html','Account pages');
for (const name of ['AGENTS.md','control/gov24-helper.zip','control/supabase-pilot/staff.html','control/supabase-pilot/staff.js','control/apps-script/Code.gs','control/apps-script/MainBoardReadOnly.gs','control/supabase-pilot/index.html','control/supabase-pilot/hancom-registration.js'])
  if (files.has(name)) throw Error('Internal file published: '+name);
for (const name of [
  'driver/vendor/worker.min.js','driver/vendor/tesseract-core-simd-lstm.wasm.js',
  'driver/vendor/kor.traineddata.gz','driver/vendor/eng.traineddata.gz',
  'ocr/vendor/assets/worker-entry-C9UNuyOJ.js','ocr/vendor/PP-OCRv5_mobile_det.tar',
  'ocr/vendor/korean_PP-OCRv5_mobile_rec.tar','ocr/vendor/ort-wasm-simd-threaded.jsep.wasm',
  'ocr/vendor/ort-wasm-simd-threaded.jsep.mjs','ocr/vendor/pdfjs/pdf.worker.min.mjs',
]) requireFile('control/'+name,'Document recognition');
if ((await text('CNAME')).trim() !== 'cargo-agi.com') throw Error('Unexpected custom domain.');
for (const file of files) {
  if (file.endsWith('.js') && !file.includes('/vendor/')) {
    const js = await text(file);
    for (const ref of js.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)['"](\.{1,2}\/[^'"]+)['"]/g)) checkRef(ref[1],file);
    for (const [,ref] of js.matchAll(/new URL\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*,\s*import\.meta\.url/g)) {
      if (ref.endsWith('/')) {
        const prefix = path.posix.join(path.posix.dirname(file),ref);
        if (![...files].some(name=>name.startsWith(prefix))) throw Error(file+' requires directory '+ref);
      } else checkRef(ref,file);
    }
  }
  if (!file.endsWith('.html')) continue;
  const html = (await text(file)).replace(/<!--[\s\S]*?-->/g,'');
  if (!/<meta\s+name=["']referrer["']\s+content=["']no-referrer["']/i.test(html)
      || !/<meta\s+name=["']robots["']\s+content=["'][^"']*\bnoindex\b/i.test(html))
    throw Error('Missing privacy metadata in '+file);
  for (const tag of html.matchAll(/<(?:script|img|link|a)\b[^>]*>/gi)) {
    for (const attr of tag[0].matchAll(/\s(?:href|src)=["']([^"']+)["']/gi)) checkRef(attr[1],file);
  }
  for (const map of html.matchAll(/<script\b[^>]*type=["']importmap["'][^>]*>([\s\S]*?)<\/script>/gi))
    for (const ref of Object.values(JSON.parse(map[1]).imports)) checkRef(ref,file);
}
const access = JSON.parse(await text('control/shared-access.json'));
if (access.provider !== 'supabase' || access.enabled !== true || access.cloud !== true || 'endpoint' in access)
  throw Error('Staff configuration must use the production provider exclusively.');
for (const name of ['index.html','404.html','control/index.html','control/customer/index.html','control/driver-app/index.html']) {
  const html = await text(name);
  if (!/<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]+content=["'][^">]*default-src\s/i.test(html))
    throw Error('Missing default content policy in '+name);
}
// Hash only static style blocks shipped in the staff UI. Keep the policy and
// displayed layouts in sync across LF and CRLF checkouts.
const staffPage = await text('control/index.html');
const normalizedPage = staffPage.replace(/\r\n?/g, '\n');
const importMap = normalizedPage.match(/<script type="importmap">([\s\S]*?)<\/script>/);
const contentPolicy = normalizedPage.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
if (!importMap || !contentPolicy || contentPolicy.index > normalizedPage.search(/<script\b/i))
  throw Error('The staff content policy must precede every script, including the import map.');
const expectedHash = "'sha256-"+createHash('sha256').update(importMap[1]).digest('base64')+"'";
const scriptSources = contentPolicy[1].split(';').map(s=>s.trim().split(/\s+/)).find(d=>d[0]==='script-src') || [];
if (!scriptSources.includes(expectedHash) || scriptSources.includes("'unsafe-inline'"))
  throw Error('Update the approved staff import map hash before publishing.');
// A content-versioned module must never reuse a URL after its source changes.
for (const ref of Object.values(JSON.parse(importMap[1]).imports)) {
  const url = new URL(ref, 'https://site.invalid/control/index.html');
  const version = url.searchParams.get('v');
  if (!/^[0-9a-f]{12}$/.test(version || '')) continue;
  const source = (await text(url.pathname.slice(1))).replace(/\r\n/g, '\n');
  if (createHash('sha256').update(source).digest('hex').slice(0,12) !== version)
    throw Error('Refresh the module version in the import map and offline cache: '+ref);
}
// Reject high-confidence private credential formats in deployable text.
for (const file of files) {
  if (!/\.(?:m?js|gs|html|json|css|webmanifest|txt|xml)$/i.test(file)) continue;
  const contents = await text(file);
  if (/-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----|\bsb_secret_[A-Za-z0-9_-]{12,}/.test(contents))
    throw Error('Private credential in public artifact: '+file);
  for (const token of contents.matchAll(/\beyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]+/g)) {
    let payload;
    try { payload=JSON.parse(Buffer.from(token[1],'base64url').toString()); } catch { continue; }
    if (payload.role==='service_role') throw Error('Privileged server credential in public artifact: '+file);
  }
}
const inlineStylePolicy = staffPage.match(/style-src-elem ([^;"]+)/)?.[1] || '';
if(!staffPage.includes("style-src-attr 'none'")||/https:\/\/script\.(?:google\.com|googleusercontent\.com)/.test(staffPage.match(/connect-src [^;"]*/)?.[0]||''))throw Error('Check staff portal style attributes and outbound connections.');
const approvedStyles = new Set(inlineStylePolicy.split(/\s+/));
const requiredStyles = new Set(["'self'"]);
for (const file of files) {
  if (!file.startsWith('control/assets/js/') || !file.endsWith('.js')) continue;
  const js = (await text(file)).replace(/\r\n?/g, '\n');
  if (/\bstyle\s*=\s*["']\s*[\w$-]+\s*[:{]/i.test(js))throw Error('Move the inline layout to portal CSS: '+file);
  for (const [,css] of js.matchAll(/<style>([\s\S]*?)<\/style>/gi)) {
    if (css.includes('${') || css.includes('\\')) throw Error('Move dynamic styles to a stylesheet: '+file);
    requiredStyles.add("'sha256-"+createHash('sha256').update(css).digest('base64')+"'");
  }
}
if (approvedStyles.size !== requiredStyles.size || [...requiredStyles].some(value=>!approvedStyles.has(value))
    || !staffPage.includes("style-src 'self';") || /<style\b/i.test(staffPage))
  throw Error('Staff portal style policy and shipped styles differ. Use an external stylesheet or update the reviewed hashes.');
const worker = 'control/sw.js';
const cacheList = (await text(worker)).match(/const ASSETS = (\[[\s\S]*?\]);/);
if (!cacheList) throw Error('Could not validate service worker files.');
const resources = JSON.parse(cacheList[1]);
const tag=(await text(worker)).match(/const CACHE = CACHE_PREFIX \+ '(r-[\da-f]{16})'/)?.[1];
if(!tag)throw Error('Missing deployment version');
for(const prefix of ['','partner/','customer/','driver-app/','truck-driver/','driver/','truck-customer/']){
  const html=await text('control/'+prefix+'index.html');
  for(const [,ref] of html.matchAll(/(?:href|src)=["']([^"']+\.(?:js|css)(?:\?[^"']*)?)["']/g)){
    if(!ref.includes('://')&&!ref.endsWith('?v='+tag))throw Error('Application version mismatch '+ref);
  }
}
for(const ref of resources)if(/\.(js|css)(\?|$)/.test(ref)&&!ref.endsWith('?v='+tag))throw Error('Cache version mismatch '+ref);
if(new Set(resources.map(url=>url.split('?')[0])).size!==resources.length)throw Error('Duplicate service worker paths.');
for(const value of Object.values(JSON.parse(staffPage.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports))if(!resources.includes(value))throw Error('Service worker and import map versions differ: '+value);
for(const ref of resources) checkRef(ref,worker);
for (const file of ['control/manifest.webmanifest','control/driver-app/manifest.json']) {
  const manifest = JSON.parse(await text(file));
  for (const {src} of manifest.icons) checkRef(src,file);
  checkRef(manifest.start_url,file);
}
if(process.env.STAFF_BUNDLE!=='0'&&(process.env.GITHUB_ACTIONS==='true'||process.env.TEST_INCIDENT_PPTX==='1')){
  await import('./test-incident.mjs');
}
console.log('Verified '+files.size+' files, portal references and offline cache.');
