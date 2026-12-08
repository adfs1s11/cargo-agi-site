import {driverIdentity,validDriverName} from './driver-master.js';
let links=new Map();
export const directoryKey=name=>driverIdentity(String(name||'').normalize('NFKC').replace(/[\s·_-]+/g,'')).name.toLowerCase();
export const primaryDriverId=id=>links.get(id)||id;
export function installDirectoryLinks(rows){links=new Map(rows.map(r=>[r.source_id,r.target_id]));}
export function directoryDrivers(rows){
 const names=new Map();
 for(const d of rows)if(links.has(d.id)){
   const target=primaryDriverId(d.id);
   names.set(target,[...(names.get(target)||[]),d.name,...(d.aliases||[])]);
 }
 return rows.filter(d=>validDriverName(d.name)&&!links.has(d.id)).map(d=>names.has(d.id)?{...d,aliases:[...new Set([...(d.aliases||[]),...names.get(d.id)])]}:d);
}
export function matchingPlateCandidate(first,second){
 const clean=s=>String(s||'').normalize('NFKC').replace(/[\s.·-]/g,'').toUpperCase();
 const [a,b]=[clean(first),clean(second)];
 if(!a||!b||a===b)return false;
 const parts=/^([가-힣]{2}\d{2,3})[가-힣](\d{4})$/;
 return [a,b].some((x,i)=>{const m=x.match(parts);return m&&m[1]+m[2]===[b,a][i];});
}
