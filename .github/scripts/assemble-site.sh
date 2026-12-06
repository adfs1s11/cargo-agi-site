#!/usr/bin/env bash
set -euo pipefail
site=${1:?pass an empty output directory}
mkdir -p -- "$site"
if [[ -n "$(ls -A -- "$site")" ]]; then
  echo 'Output directory must be empty.' >&2
  exit 1
fi
node --input-type=module - "$site" <<'NODE'
import {execFileSync} from 'node:child_process';
import {lstat, mkdir, copyFile, writeFile, readFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {isPublic, publishableSecurityNotice} from './.github/scripts/site-files.mjs';
const root = process.argv[2];
const files = execFileSync('git', ['ls-files', '-z'], {encoding:'utf8'}).split('\0').filter(isPublic);
for (const file of files) {
  if (!(await lstat(file)).isFile()) throw Error('Expected a regular file: '+file);
  if (file === '.well-known/security.txt' && !publishableSecurityNotice(await readFile(file, 'utf8'))) continue;
  const target = join(root, file);
  await mkdir(dirname(target), {recursive:true});
  await copyFile(file, target);
}
await writeFile(join(root, '.nojekyll'), '');
console.log('Prepared '+files.length+' public files.');
NODE
