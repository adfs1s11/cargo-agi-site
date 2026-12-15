#!/usr/bin/env bash
set -euo pipefail
site=${1:?pass an empty output directory}
mkdir -p -- "$site"
if [[ -n "$(ls -A -- "$site")" ]]; then
  echo 'Output directory must be empty.' >&2
  exit 1
fi
if [[ "${STAFF_BUNDLE:-1}" = 1 && ( -n "${CI:-}" || ! -d .github/scripts/node_modules/esbuild ) ]]; then
  npm ci --prefix .github/scripts --ignore-scripts --no-audit --no-fund
fi
node --input-type=module - "$site" <<'NODE'
import {execFileSync} from 'node:child_process';
import {lstat, mkdir, copyFile, writeFile, readFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {isPublic, publishableSecurityNotice} from './.github/scripts/site-files.mjs';
const root = process.argv[2];
const files = execFileSync('git', ['ls-files', '-z'], {encoding:'utf8'}).split('\0').filter(isPublic);
const bundle=(process.env.STAFF_BUNDLE??'1')==='1';
for (const file of files) {
  if (!(await lstat(file)).isFile()) throw Error('Expected a regular file: '+file);
  if(bundle && file.startsWith('control/assets/js/'))continue;
  const target = join(root, file);
  await mkdir(dirname(target), {recursive:true});
  if (file === '.well-known/security.txt') {
    const expiry = new Date(Date.now() + 330 * 86400000).toISOString();
    const notice = (await readFile(file, 'utf8')).replace(/^Expires: .*$/m, 'Expires: ' + expiry);
    if (!publishableSecurityNotice(notice)) throw Error('Check the security contact and expiry.');
    await writeFile(target, notice);
  } else {
    await copyFile(file, target);
  }
}
if(bundle)await (await import('./.github/scripts/bundle-staff.mjs')).bundleStaff(root,files);
await writeFile(join(root, '.nojekyll'), '');
console.log('Prepared '+files.length+' public files.');
NODE
node .github/scripts/stamp-control.mjs "$site"
