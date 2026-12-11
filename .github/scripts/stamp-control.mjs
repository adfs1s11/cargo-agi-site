import {readFile,writeFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

const root=join(process.argv[2],'control');
async function collect(dir){
  const paths=[];
  for(const entry of await readdir(dir,{withFileTypes:true})){
    const path=join(dir,entry.name);
    if(entry.isDirectory())paths.push(...await collect(path));
    else if(/\.(js|css|html)$/.test(entry.name))paths.push(path);
  }
  return paths;
}
const paths=[join(root,'index.html'),join(root,'sw.js'),...await collect(join(root,'assets')),...await collect(join(root,'partner'))].sort();
const digest=createHash('sha256');
for(const path of paths){
  digest.update(path.slice(root.length).replaceAll('\\','/')).update('\0');
  digest.update((await readFile(path,'utf8')).replaceAll('\r\n','\n')).update('\0');
}
const tag='r-'+digest.digest('hex').slice(0,16);
const versions=/(\.(?:js|css|woff2?|webmanifest|json|html)\?v=)[A-Za-z0-9._-]+/g;
const hash=text=>createHash('sha256').update(text).digest('base64');
for(const path of paths){
  const original=(await readFile(path,'utf8')).replaceAll('\r\n','\n');
  let result=original.replace(versions,'$1'+tag);
  if(path===join(root,'index.html')){
    const map=/<script type="importmap">([\s\S]*?)<\/script>/;
    const before=original.match(map)[1],after=result.match(map)[1];
    if(!original.includes("'sha256-"+hash(before)+"'"))throw Error('Source import map hash mismatch');
    result=result.replace("'sha256-"+hash(before)+"'","'sha256-"+hash(after)+"'");
  }
  if(path===join(root,'sw.js'))result=result.replace(/(const CACHE = CACHE_PREFIX \+ ')[^']+/, '$1'+tag);
  if(result!==original)await writeFile(path,result);
}
console.log('Staff release tag '+tag);

