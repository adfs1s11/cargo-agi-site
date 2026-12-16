import {unzipSync,zipSync,strFromU8,strToU8} from '../../../vendor/fflate.js';
import {jpeg} from './incident-report.js';
import {downloadBlob} from './utils.js';

const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const drawing='http://schemas.openxmlformats.org/drawingml/2006/';
const DOC='word/document.xml', RELS='word/_rels/document.xml.rels';
const mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const clean=s=>String(s??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'').trim();
const nodes=(root,k)=>Array.from(root.getElementsByTagNameNS(W,k));
const cell=(t,y,x=1)=>nodes(nodes(t,'tr')[y],'tc')[x];
function xml(text){
  const doc=new DOMParser().parseFromString(text,'application/xml');
  if(doc.querySelector('parsererror'))throw Error('보고서 양식을 읽을 수 없습니다. 화면을 새로 열어 주세요.');
  return doc;
}
function write(p,value){
  const r=nodes(p,'r')[0];
  for(const el of [...r.children])if(el.localName!=='rPr')el.remove();
  clean(value).split(/\r?\n/).forEach((line,i)=>{
    if(i)r.appendChild(p.ownerDocument.createElementNS(W,'w:br'));
    const t=p.ownerDocument.createElementNS(W,'w:t');
    t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
    t.textContent=line;r.appendChild(t);
  });
}
function insertPhoto(zip,rels,p,image,n,count){
  const id='rTesla'+n, file='media/scene'+n+'.jpeg';
  const scale=Math.min((count===1?4800000:2480000)/image.w,1770000/image.h);
  const x=Math.round(image.w*scale),y=Math.round(image.h*scale);
  zip['word/'+file]=image.bytes;
  const rel=rels.createElementNS(rels.documentElement.namespaceURI,'Relationship');
  rel.setAttribute('Id',id);rel.setAttribute('Type',R+'/image');rel.setAttribute('Target',file);
  rels.documentElement.appendChild(rel);
  // Only the generated relationship ID, ordinal and measured dimensions enter the drawing.
  const shape=xml(`<w:r xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="${drawing}wordprocessingDrawing" xmlns:a="${drawing}main" xmlns:pic="${drawing}picture">
    <w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">
    <wp:extent cx="${x}" cy="${y}"/><wp:docPr id="${100+n}" name="현장사진 ${n}"/>
    <wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>
    <a:graphic><a:graphicData uri="${drawing}picture"><pic:pic>
    <pic:nvPicPr><pic:cNvPr id="${100+n}" name="scene${n}.jpeg"/><pic:cNvPicPr/></pic:nvPicPr>
    <pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
    <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${x}" cy="${y}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
    </pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`);
  p.appendChild(p.ownerDocument.importNode(shape.documentElement,true));
}
export async function buildTeslaDoc(fields,photos=[],progress=()=>{}){
  const response=await fetch('./templates/incident-tesla-v1.docx',{cache:'no-store',credentials:'same-origin'});
  if(!response.ok)throw Error('테슬라 양식을 불러오지 못했습니다. 다시 시도하세요.');
  const zip=unzipSync(new Uint8Array(await response.arrayBuffer()));
  const doc=xml(strFromU8(zip[DOC])),rels=xml(strFromU8(zip[RELS]));
  const [facts,details,actions]=nodes(doc,'tbl');
  write(nodes(doc,'body')[0].children[1],clean(fields.reportDate).replaceAll('-','. ')+'.');
  const when=[clean(fields.day).replaceAll('-','.'),fields.time].filter(Boolean).join(' ');
  [fields.title,when,fields.place,fields.cause].forEach((v,i)=>write(nodes(cell(facts,i+1),'p')[0],v));
  const vehicle=nodes(cell(facts,5),'p');
  [fields.model,fields.vin,fields.damage].forEach((v,i)=>write(vehicle[i],nodes(vehicle[i],'t')[0].textContent+clean(v)));
  write(nodes(cell(details,1),'p')[0],fields.description);
  const lines=clean(fields.progress).split(/\r?\n/);
  nodes(cell(details,2),'p').forEach((p,i)=>write(p,i===3?lines.slice(3).join('\n'):lines[i]));
  for(let i=0;i<4;i++)for(let k=0;k<5;k++)write(nodes(cell(actions,i+1,k+1),'p')[0],fields['plan'+i+'_'+k]);
  const container=cell(details,3),empty=nodes(container,'p')[0].cloneNode(true);
  let p=nodes(container,'p')[0];
  for(let i=0;i<photos.length;i++){
    progress('현장사진 준비 중 '+(i+1)+' / '+photos.length);
    if(i&&i%2===0)p=container.appendChild(empty.cloneNode(true));
    let image;
    try{image=await jpeg(photos[i]);}catch{throw Error('선택한 사진 중 '+(i+1)+'번째 사진을 열지 못했습니다. 확인 후 다시 시도하세요.');}
    insertPhoto(zip,rels,p,image,i+1,photos.length);
  }
  for(const [key,obj] of [[DOC,doc],[RELS,rels]])zip[key]=strToU8(new XMLSerializer().serializeToString(obj));
  return new Blob([zipSync(zip,{level:6})],{type:mime});
}
export async function downloadTeslaDoc(fields,photos,progress){
  const blob=await buildTeslaDoc(fields,photos,progress);
  const vin=clean(fields.vin).replace(/[^A-Za-z0-9_-]/g,'').slice(0,32)||'차대번호미기재';
  downloadBlob(blob,'Tesla 사고보고서_'+vin+'_'+fields.reportDate.replaceAll('-','').slice(2)+'.docx');
}
