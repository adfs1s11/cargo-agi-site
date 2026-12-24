import {loadWorkbookLibrary} from './utils.js';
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
 if(bytes[0]===208&&bytes[1]===207)return readXls(bytes);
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
  if(!vehicleTab(tab.getAttribute('name')))continue;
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
  addCards(tab.getAttribute('name'),cells,images,rows);
 }
 if(!rows.length)throw Error('기준일과 기사·차량 카드가 있는 카캐리어 현황 시트를 찾지 못했습니다.');
 const paths=new Set(rows.flatMap(r=>[...r.driverPics,...r.vehiclePics]));
 const media=extract(bytes,n=>paths.has(n),128*1024*1024);
 return finish(rows,media);
}
function addCards(name,cells,images,rows){
  for(const [cell,v] of cells){
   const m=/^(Z|BL)(\d+)$/.exec(cell);if(!m||compact(v)!=='성명')continue;
   const right=m[1]==='BL',start=Number(m[2]),value=offset=>cells.get((right?'BQ':'AE')+(start+offset))||'';
   if(compact(cells.get(m[1]+(start+6)))!=='차량번호')throw Error(name+' 시트의 차량번호 칸을 확인하세요.');
   const photo=(col)=>images.get((col+(right?38:0))+'/'+(start-1))||[];
   const year=/(\d{4})년\s*(\d{1,2})월/.exec(value(7));
   rows.push({sheet:name,asOf:date(cells.get('BC2')),name:compact(value(0)),category:value(1),joined:date(value(2)),changed:date(value(3)),phone:value(5),plate:compact(value(6)),manufacturedAt:year&&+year[2]>=1&&+year[2]<=12?year[1]+'-'+year[2].padStart(2,'0'):'',model:value(8),driverPics:photo(17),vehiclePics:photo(8)});
  }
}
async function finish(rows,media){
 if(!rows.length)throw Error('기준일과 차량 카드가 있는 시트를 찾지 못했습니다.');
 if(new Set(rows.map(r=>r.asOf)).size!==1)throw Error('조직도 시트별 기준일이 다릅니다. 같은 기준일로 확인하세요.');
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

function* art(data){
 const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
 for(let i=0;i+8<=data.length;){
  const len=view.getUint32(i+4,true),end=i+8+len;
  if(end>data.length)return;
  yield {id:view.getUint16(i+2,true),opt:view.getUint16(i,true),bytes:data.subarray(i+8,end)};
  i=end;
 }
}
const nested=(data,id)=>Array.from(art(data)).find(x=>x.id===id)?.bytes||new Uint8Array();
function drawingStreams(bytes){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),tabs=[];
 let active=false,parts;
 for(let i=0;i+4<=bytes.length;){
  const id=view.getUint16(i,true),len=view.getUint16(i+2,true);i+=4;
  if(i+len>bytes.length)throw Error('손상된 XLS 레코드입니다.');
  if(id===0x809){parts=[];tabs.push(parts);}
  active=id===0xeb||id===0xec||(id===0x3c&&active);
  if(active&&parts)parts.push(bytes.subarray(i,i+len));
  i+=len;
 }
 return tabs.map(group=>{
  const out=new Uint8Array(group.reduce((n,x)=>n+x.length,0));
  let at=0;for(const x of group){out.set(x,at);at+=x.length;}return out;
 });
}
function pictures(data,refs,media){
 const images=new Map();
 for(const shape of art(nested(nested(data,0xf002),0xf003))){
  if(shape.id!==0xf004)continue;
  const anchor=nested(shape.bytes,0xf010),opt=Array.from(art(shape.bytes)).find(p=>p.id===0xf00b);
  if(anchor.length!==18||!opt)continue;
  const a=new DataView(anchor.buffer,anchor.byteOffset,18),props=new DataView(opt.bytes.buffer,opt.bytes.byteOffset,opt.bytes.length);
  const x=a.getUint16(2,true),y=a.getUint16(6,true);
  if(![8,17,46,55].includes(x)||a.getUint16(10,true)>x+10||a.getUint16(14,true)>y+10)continue;
  for(let i=0;i<(opt.opt>>4)*6&&i+6<=props.byteLength;i+=6){
   if((props.getUint16(i,true)&0x3fff)!==260)continue;
   const index=props.getUint32(i+2,true),ref=refs[index-1]?.bytes;
   if(!ref||ref.length<62)continue;
   const blip=Array.from(art(ref.subarray(36+ref[33])))[0];
   if(!blip||![0xf01d,0xf01e].includes(blip.id))continue;
   const image=blip.bytes.subarray((blip.opt>>4)&1?33:17);
   if(image.length>24*1024*1024||!(image[0]===255&&image[1]===216||image[0]===137&&image[1]===80))continue;
   const path='photo/'+index,key=x+'/'+y;
   media[path]=image;images.set(key,[...new Set([...(images.get(key)||[]),path])]);
  }
 }
 return images;
}
async function readXls(bytes){
 const X=await loadWorkbookLibrary();
 const book=X.read(bytes,{type:'array',bookFiles:true,cellHTML:false,cellFormula:false,cellText:false});
 const part=book.cfb?.FileIndex.find(f=>f.name==='Workbook'||f.name==='Book');
 if(!part)throw Error('Excel 97–2003 차량별 현황 파일인지 확인하세요.');
 const streams=drawingStreams(new Uint8Array(part.content));
 if(streams.length!==book.SheetNames.length+1)throw Error('사진과 시트 순서가 달라 변환이 필요합니다. XLSX로 저장 후 시도하세요.');
 const refs=Array.from(art(nested(nested(streams[0],0xf000),0xf001))),media={},rows=[];
 for(const [i,name] of book.SheetNames.entries()){
  if(!vehicleTab(name))continue;
  const sheet=book.Sheets[name],cells=new Map();
  for(const key of Object.keys(sheet))if(/^[A-Z]+\d+$/.test(key)){
   const v=sheet[key].v;
   cells.set(key,String(v??'').trim());
  }
  if(!/카캐리어/.test(cells.get('L2')||'')||!date(cells.get('BC2')))continue;
  addCards(name,cells,pictures(streams[i+1],refs,media),rows);
 }
 return finish(rows,media);
}
const vehicleTab=name=>/^(?:풀트레일러|추레라|세미트레일러|[0-9.]+톤)/.test(name.trim());
