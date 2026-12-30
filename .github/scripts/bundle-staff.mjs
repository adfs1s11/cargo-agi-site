import {readFileSync as read,writeFileSync as write,mkdirSync} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {build,transform,version} from 'esbuild';

const js='control/assets/js/',dir=path.resolve(js);
const slash=s=>s.replaceAll('\\','/');
const relative=file=>slash(path.relative(process.cwd(),file));
const hash=s=>createHash('sha256').update(s).digest('base64');
const source=f=>read(f,'utf8').replaceAll('\r\n','\n');
export async function bundleStaff(root,files){
 if(version!=='0.25.12')throw Error('Run npm ci in .github/scripts');
 const allowed=new Set(files),staff=files.filter(f=>f.startsWith(js)&&f.endsWith('.js'));
 const keep=new Set();
 // Other portals and standalone workers depend on the original module paths.
 function preserve(f){
   if(keep.has(f)||!f.startsWith(js))return;
   if(!allowed.has(f))throw Error('Missing shared dependency '+f);
   keep.add(f);
   for(const [,rel] of source(f).matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)['"](\.{1,2}\/[^'"]+)['"]/g))
     preserve(path.posix.join(path.posix.dirname(f),rel.split('?')[0]));
 }
 for(const f of staff)if(f.endsWith('-worker.js'))preserve(f);
 for(const f of files.filter(f=>!f.startsWith(js)&&f!=='control/sw.js'&&f!=='control/index.html'&&/\.(js|html)$/.test(f)&&!f.includes('/vendor/'))){
   for(const [,ref] of source(f).matchAll(/assets\/js\/([\w./-]+\.js)/g))preserve(js+ref);
 }
 // Package the same redacted blank checked by check-site, including for pre-bundle tabs.
 const define={__MNM_INCIDENT_TEMPLATE__:JSON.stringify(read('control/templates/incident-v1.pptx').toString('base64'))};
 const {outputFiles}=await build({
   define,
   entryPoints:[path.join(dir,'app.js')],bundle:true,write:false,format:'esm',outdir:path.join(root,js),
   splitting:true,chunkNames:'part-[hash]',minify:true,sourcemap:false,legalComments:'inline',target:'es2020',charset:'utf8',
   plugins:[{name:'portal-paths',setup(b){
     b.onResolve({filter:/.*/},args=>{
       if(args.kind==='entry-point')return {path:args.path};
       if(!args.path.startsWith('.'))throw Error('Unexpected module '+args.path);
       const rel=args.path.split('?')[0],abs=path.resolve(args.resolveDir,rel);
       if(!allowed.has(relative(abs)))throw Error('Module outside public allowlist '+args.path);
       if(!relative(abs).startsWith(js))return {path:slash(path.relative(dir,abs))+args.path.slice(rel.length),external:true};
       return {path:abs};
     });
     b.onLoad({filter:/\.js$/},args=>{
       if(!allowed.has(relative(args.path)))throw Error('Unexpected input '+args.path);
       const body=source(args.path).replace(/new URL\(\s*(['"])([^'"]+)\1,\s*import\.meta\.url\s*\)/g,(_,q,rel)=>{
         const target=path.resolve(path.dirname(args.path),rel);
         if(rel.endsWith('-worker.js'))preserve(relative(target));
         let p=slash(path.relative(dir,target));
         if(!p.startsWith('.'))p='./'+p;
         return 'new URL('+JSON.stringify(p+(rel.endsWith('/')?'/':''))+',import.meta.url)';
       });
       if(body.replace(/new URL\("[^"]+",import.meta.url\)/g,'').includes('import.meta.url'))throw Error('Review asset location in '+args.path);
       return {contents:body,loader:'js',resolveDir:path.dirname(args.path)};
     });
   }}]
 });
 const publish=(f,v)=>{const dest=path.join(root,f);mkdirSync(path.dirname(dest),{recursive:true});write(dest,v)};
 for(const f of keep)publish(f,read(f));
 const output=[...keep];
 // Tabs opened before bundling still lazy-load page modules by their old URL.
 // Keep the same ESM boundaries and singleton imports for these tabs only.
 // Do not put these compatibility files in the new import map or precache.
 const compat=staff.filter(f=>!keep.has(f)&&f!==js+'app.js');
 for(let i=0;i<compat.length;i+=12){
   await Promise.all(compat.slice(i,i+12).map(async f=>{
     const {code}=await transform(source(f),{
       define,
       format:'esm',target:'es2020',charset:'utf8',minify:true,
       legalComments:'inline',sourcemap:false,sourcefile:f
     });
     publish(f,code);
   }));
 }
 for(const f of outputFiles){
   const name=path.basename(f.path);
   if(!/^(app|part-[A-Z0-9]+)\.js$/.test(name)||keep.has(js+name))throw Error('Unexpected build output '+name);
   publish(js+name,f.contents);output.push(js+name);
 }
 const listRe=/const ASSETS = (\[[\s\S]*?\]);/;
 const sw=source('control/sw.js');
 const list=JSON.parse(sw.match(listRe)[1]).filter(x=>!x.startsWith('./assets/js/'));
 list.push(...output.sort().map(f=>'./'+f.slice(8)+'?v=bundle'));
 publish('control/sw.js',sw.replace(listRe,()=>'const ASSETS = '+JSON.stringify(list)+';'));
 const index=source('control/index.html'),old=index.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1];
 if(!index.includes("'sha256-"+hash(old)+"'"))throw Error('Unapproved source import map');
 const info=JSON.parse(old);
 for(const k of Object.keys(info.imports))if(k.startsWith('./assets/js/'))delete info.imports[k];
 // stamp-control generates the final import map, CSP hash and cache from this list.
 const current=JSON.stringify(info);
 publish('control/index.html',index.replace(old,()=>current).replace(hash(old),hash(current)));
 console.log('Active staff JS files:',output.length,'including',keep.size,'shared modules and workers;',compat.length,'on-demand compatibility files');
}
