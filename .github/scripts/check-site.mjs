import {readdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {isPublic} from './site-files.mjs';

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
for (const file of ['CNAME','.nojekyll','index.html','control/index.html','control/customer/index.html','control/truck-customer/index.html','control/driver/index.html','control/driver-app/index.html','control/review/index.html','control/shared-access.json','control/sw.js','control/gov24-helper.zip','control/templates/district-contract-v1.xlsx','control/apps-script/Code.gs','control/driver-app/config.json','control/driver/config.json','control/supabase-pilot/config.json','control/driver-app/manifest.json','control/manifest.webmanifest']) requireFile(file,'Pages');
if ((await text('CNAME')).trim() !== 'cargo-agi.com') throw Error('Unexpected custom domain.');
for (const file of files) {
  if (!file.endsWith('.html')) continue;
  const html = (await text(file)).replace(/<!--[\s\S]*?-->/g,'');
  for (const tag of html.matchAll(/<(?:script|img|link|a)\b[^>]*>/gi)) {
    for (const attr of tag[0].matchAll(/\s(?:href|src)=["']([^"']+)["']/gi)) checkRef(attr[1],file);
  }
  for (const map of html.matchAll(/<script\b[^>]*type=["']importmap["'][^>]*>([\s\S]*?)<\/script>/gi))
    for (const ref of Object.values(JSON.parse(map[1]).imports)) checkRef(ref,file);
}
const worker = 'control/sw.js';
const cacheList = (await text(worker)).match(/const ASSETS = (\[[\s\S]*?\]);/);
if (!cacheList) throw Error('Could not validate service worker files.');
for (const ref of JSON.parse(cacheList[1])) checkRef(ref,worker);
for (const file of ['control/manifest.webmanifest','control/driver-app/manifest.json']) {
  const manifest = JSON.parse(await text(file));
  for (const {src} of manifest.icons) checkRef(src,file);
  checkRef(manifest.start_url,file);
}
console.log('Verified '+files.size+' files, portal references and offline cache.');
