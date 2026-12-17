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
const apps=['assets','partner','driver-app','truck-driver','driver','customer','truck-customer','review','supabase-pilot'];
const paths=[join(root,'index.html'),join(root,'sw.js'),...(await Promise.all(apps.map(app=>collect(join(root,app))))).flat()].sort();
const digest=createHash('sha256');
for(const path of paths){
  digest.update(path.slice(root.length).replaceAll('\\','/')).update('\0');
  digest.update((await readFile(path,'utf8')).replaceAll('\r\n','\n')).update('\0');
}
const tag='r-'+digest.digest('hex').slice(0,16);
const versions=/(\.(?:js|css|woff2?|webmanifest|json|html)\?v=)[A-Za-z0-9._-]+/g;
const hash=text=>createHash('sha256').update(text).digest('base64');
const sw=join(root,'sw.js');
const cacheMatch=/const ASSETS = (\[[\s\S]*?\]);/;
const staticList=JSON.parse((await readFile(sw,'utf8')).match(cacheMatch)[1]).map(ref=>{
  if(/\.(js|css)(\?v=[\w.-]+)?$/.test(ref))return ref.split('?')[0]+'?v='+tag;
  return ref.replace(versions,'$1'+tag);
});
for(const path of paths){
  const original=(await readFile(path,'utf8')).replaceAll('\r\n','\n');
  let result=original.replace(versions,'$1'+tag);
  if(!path.includes(join(root,'assets')) && path!==sw){
    // Stamp same-site entry points and module references. Leave external/vendor URLs alone.
    const ref=path.endsWith('.html')? /((?:src|href)=["'](?:\.{0,2}\/)?[\w./-]+\.(?:js|css))(?=["'])/g :
      /((?:from\s*|import\s*\(?\s*)["']\.{1,2}\/[\w./-]+\.js)(?=["'])/g;
    result=result.replace(ref,'$1?v='+tag);
  }
  if(path===join(root,'index.html')){
    const map=/<script type="importmap">([\s\S]*?)<\/script>/;
    const before=original.match(map)[1],pending=result.match(map)[1];
    const bindings=JSON.parse(pending);
    for(const ref of staticList){
      if(ref.includes('.js?v='))bindings.imports[ref.split('?')[0]]??=ref;
    }
    const after=JSON.stringify(bindings);
    result=result.replace(pending,()=>after);
    if(!original.includes("'sha256-"+hash(before)+"'"))throw Error('Source import map hash mismatch');
    result=result.replace("'sha256-"+hash(before)+"'","'sha256-"+hash(after)+"'");
  }
  if(path===sw)result=result.replace(cacheMatch,()=> 'const ASSETS = '+JSON.stringify(staticList)+';')
    .replace(/(const CACHE = CACHE_PREFIX \+ ')[^']+/, '$1'+tag);
  if(result!==original)await writeFile(path,result);
}
console.log('Unified release tag '+tag);

