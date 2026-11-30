import {unzipSync,strFromU8} from '../../../vendor/fflate.js';

const compact=v=>String(v??'').replace(/\s/g,'');
const all=(root,name)=>Array.from(root.getElementsByTagNameNS('*',name));
const rid=(node,key)=>node?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships',key);
const date=v=>{
 const match=/^(\d{4})[.\-/년]\s*(\d{1,2})[.\-/월]\s*(\d{1,2})[.일]?$/.exec(String(v).trim());
 if(!match)return '';
 const value=[match[1],...match.slice(2).map(n=>n.padStart(2,'0'))].join('-');
 return Number.isFinite(Date.parse(value))&&new Date(value).toISOString().startsWith(value)?value:'';
};
function extract(bytes,accept,limit){
 let total=0;
 return unzipSync(bytes,{filter:entry=>{
  if(!accept(entry.name))return false;
  total+=entry.originalSize;
  if(total>limit||entry.originalSize>24*1024*1024)throw Error('엑셀 내부 파일 용량을 확인하세요.');
  return true;
 }});
}
export async function readDirectoryBook(file){
 if(file.size>110*1024*1024)throw Error('110MB 이하 차량별 현황 엑셀을 선택하세요.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 const xml=extract(bytes,n=>/^xl\/(?:sharedStrings\.xml|workbook\.xml|_rels\/workbook\.xml\.rels|(?:worksheets|drawings)\/(?:_rels\/)?(?:sheet|drawing)\d+\.xml(?:\.rels)?)$/.test(n),80*1024*1024);
 function doc(path){
  if(!xml[path])return null;
  const d=new DOMParser().parseFromString(strFromU8(xml[path]),'application/xml');
  if(all(d,'parsererror').length)throw Error('엑셀 시트 형식을 읽지 못했습니다.');return d;
 }
 function targets(path){
  const parts=path.split('/'),name=parts.pop(),rels=doc([...parts,'_rels',name+'.rels'].join('/'));
  return new Map((rels?all(rels,'Relationship'):[]).filter(n=>!n.getAttribute('TargetMode')).map(n=>[n.getAttribute('Id'),new URL(n.getAttribute('Target'),'https://xlsx.invalid/'+path).pathname.slice(1)]));
 }
 const strings=doc('xl/sharedStrings.xml'),ss=strings?all(strings,'si').map(n=>all(n,'t').map(t=>t.textContent).join('')):[];
 const book=doc('xl/workbook.xml');if(!book)throw Error('차량별 현황 xlsx 파일을 선택하세요.');
 const sheets=targets('xl/workbook.xml'),rows=[];
 for(const tab of all(book,'sheet')){
  if(!/^(?:풀트레일러|추레라|세미트레일러|[0-9.]+톤)/.test(tab.getAttribute('name').trim()))continue;
  const path=sheets.get(rid(tab,'id')),sheet=path&&doc(path);if(!sheet)continue;
  const cells=new Map(all(sheet,'c').map(c=>{
   const raw=all(c,'v')[0]?.textContent??'';
   return [c.getAttribute('r'),String(c.getAttribute('t')==='s'?ss[Number(raw)]??'':c.getAttribute('t')==='inlineStr'?all(c,'t').map(t=>t.textContent).join(''):raw).trim()];
  }));
  if(!/카캐리어/.test(cells.get('L2')||'')||!date(cells.get('BC2')))continue;
  const drawing=targets(path).get(rid(all(sheet,'drawing')[0],'id')),drawingDoc=drawing&&doc(drawing),images=new Map();
  if(drawingDoc){
   const rels=targets(drawing);
   for(const anchor of drawingDoc.documentElement.children){
    const from=all(anchor,'from')[0],pic=all(anchor,'pic')[0];if(!from||!pic)continue;
    const key=[all(from,'col')[0]?.textContent,all(from,'row')[0]?.textContent].join('/');
    const image=rels.get(rid(all(pic,'blip')[0],'embed'));
    if(/^xl\/media\/[^/]+\.(?:jpg|jpeg|png)$/i.test(image||''))images.set(key,[...new Set([...(images.get(key)||[]),image])]);
   }
  }
  for(const [cell,v] of cells){
   const m=/^(Z|BL)(\d+)$/.exec(cell);if(!m||compact(v)!=='성명')continue;
   const right=m[1]==='BL',start=Number(m[2]),value=offset=>cells.get((right?'BQ':'AE')+(start+offset))||'';
   if(compact(cells.get(m[1]+(start+6)))!=='차량번호')throw Error(tab.getAttribute('name')+' 시트의 차량번호 칸을 확인하세요.');
   const photo=(col)=>images.get((col+(right?38:0))+'/'+(start-1))||[];
   const year=/(\d{4})년\s*(\d{1,2})월/.exec(value(7));
   rows.push({sheet:tab.getAttribute('name'),asOf:date(cells.get('BC2')),name:compact(value(0)),category:value(1),joined:date(value(2)),changed:date(value(3)),phone:value(5),plate:compact(value(6)),manufacturedAt:year&&+year[2]>=1&&+year[2]<=12?year[1]+'-'+year[2].padStart(2,'0'):'',model:value(8),driverPics:photo(17),vehiclePics:photo(8)});
  }
 }
 if(!rows.length)throw Error('기준일과 기사·차량 카드가 있는 카캐리어 현황 시트를 찾지 못했습니다.');
 const paths=new Set(rows.flatMap(r=>[...r.driverPics,...r.vehiclePics]));
 const media=extract(bytes,n=>paths.has(n),128*1024*1024);
 const owners=new Map();
 for(const row of rows)for(const [field,id] of [['vehiclePics',row.plate],['driverPics',row.name]]){
  for(const path of row[field]){
   if(!media[path])continue;
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',media[path])),n=>n.toString(16).padStart(2,'0')).join('');
   const ownersForPhoto=owners.get(hash)||new Set();ownersForPhoto.add(field+':'+id);owners.set(hash,ownersForPhoto);
   if(row[field].length===1)row[field+'Ref']={hash,path};
  }
 }
 for(const row of rows)for(const field of ['driverPics','vehiclePics']){
  const photo=row[field+'Ref'];if(photo&&owners.get(photo.hash).size>1)delete row[field+'Ref'];
 }
 return {rows,media};
}
