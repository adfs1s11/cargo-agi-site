import {gradeLabel} from './system-use.js';
import {downloadBlob} from './utils.js';
import {unzipSync,zipSync,strFromU8,strToU8} from '../../../vendor/fflate.js';
import {getPhoto} from './photos.js';

const a='http://schemas.openxmlformats.org/drawingml/2006/main';
const p='http://schemas.openxmlformats.org/presentationml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const first=(x,name)=>x.getElementsByTagName(name)[0];
const shapes=doc=>Array.from(first(doc,'p:spTree').children).filter(x=>['sp','pic'].includes(x.localName));
const id=x=>Number(first(x,'p:cNvPr').getAttribute('id'));
const shape=(doc,key)=>shapes(doc).find(x=>id(x)===key);
const clean=x=>String(x??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'').trim();
const join=(values,sep=' / ')=>values.map(clean).filter(Boolean).join(sep);
const titleDate=d=>/^\d{4}-\d\d-\d\d$/.test(d)?d.replaceAll('-','.'):'일자 확인 중';
const px=v=>Math.round(v*9525);
function add(parent,name,attrs={}){
  const ns=name.startsWith('a:')?a:name.startsWith('p:')?p:parent.namespaceURI;
  const el=parent.ownerDocument.createElementNS(ns,name);
  for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));
  parent.append(el);return el;
}
function setBox(node,x,y,w,h){
  const tx=first(node,'a:xfrm');
  for(const [name,attrs] of [['a:off',{x,y}],['a:ext',{cx:w,cy:h}]]){
    for(const [key,val] of Object.entries(attrs))first(tx,name).setAttribute(key,px(val));
  }
}
function textBox(node,lines,pt,{align='l',bold=false,padding=8}={}){
  const body=first(node,'p:txBody');
  body.replaceChildren();
  const spec=add(body,'a:bodyPr',{anchor:'ctr',wrap:'none',lIns:px(padding),rIns:px(padding),tIns:0,bIns:0});
  add(spec,'a:noAutofit');add(body,'a:lstStyle');
  for(const line of lines){
    const par=add(body,'a:p'),pr=add(par,'a:pPr',{algn:align,marL:0,indent:0});
    add(add(pr,'a:lnSpc'),'a:spcPts',{val:Math.round(pt*125)});
    for(const key of ['a:spcBef','a:spcAft'])add(add(pr,key),'a:spcPts',{val:0});
    add(pr,'a:buNone');
    const run=add(par,'a:r'),rPr=add(run,'a:rPr',{lang:'ko-KR',sz:Math.round(pt*100),b:bold?1:0});
    add(add(rPr,'a:solidFill'),'a:srgbClr',{val:'111111'});
    add(rPr,'a:latin',{typeface:'Arial'});add(rPr,'a:ea',{typeface:'맑은 고딕'});
    add(run,'a:t').textContent=line;
  }
}
function wrap(ctx,text,width,pt){
  ctx.font=pt+'pt "Malgun Gothic", Arial, sans-serif';
  const lines=[];
  for(const block of text.split(/\r?\n/)){
    let line='';
    for(const token of block.trim().split(/(\s+)/)){
      if(!token)continue;
      if(ctx.measureText(line+token).width<=width){line+=token;continue;}
      if(line.trim())lines.push(line.trim());
      line='';
      for(const c of token.trim()){
        if(line&&ctx.measureText(line+c).width>width){lines.push(line);line='';}
        line+=c;
      }
    }
    if(line.trim())lines.push(line.trim());
  }
  return lines;
}
function fit(node,value,label,ctx,extra){
  const ext=first(first(node,'a:xfrm'),'a:ext');
  const w=Number(ext.getAttribute('cx'))/9525-26,h=Number(ext.getAttribute('cy'))/9525-5;
  const text=clean(value)||'확인 중';
  for(const pt of [12,11,10,9]){
    const lines=wrap(ctx,text,w*.94,pt);
    if(lines.length*pt*1.25*4/3<=h){textBox(node,lines,pt);return;}
  }
  // Keep full long entries in a continuation section rather than clipping text.
  const brief=wrap(ctx,text,w*.94,10).slice(0,Math.max(0,Math.floor(h/17)-1));
  textBox(node,[...brief,'상세 내용은 별지 참조'],10);
  const lines=wrap(ctx,text,832,12);
  for(let i=0;i<lines.length;i+=25)extra.push({label,lines:lines.slice(i,i+25)});
}
function fields(row){
  const r=row.report||{},d=titleDate(row.date);
  const when=join([d,r.time||'시각 확인 중'],' ');
  const person=join([row.driverName,row.vehicleNo],' · ');
  const driver=join([person,r.otherVehicle&&'상대 차량 '+r.otherVehicle]);
  const damaged=join([r.damaged,r.productLabel&&('상품차량 '+r.productLabel),row.vin&&!r.damaged?.includes(row.vin)&&('관련 차대번호 '+row.vin)||''],'\n');
  const notes=join([row.accidentGrade?gradeLabel(row):'',row.type==='원인 불명 데미지'?'원인 불명 데미지 · 귀책 미확정':row.type==='클레임'?'단순 클레임':'',r.notes,row.customer&&'거래처 '+row.customer,row.destination&&'도착지 '+row.destination,
    Number(row.cost)>0?'등록 비용 '+Number(row.cost).toLocaleString('ko-KR')+'원':''],'\n');
  return [
    [[8,'사고 일시 / 장소',when+' / '+(r.place||'장소 확인 중')],[11,'운전자 / 관련 차량',driver],
      [15,'피해 차량',damaged],[13,'사고 경위',row.description],[37,'사고 원인',r.cause]],
    [[21,'인명피해',r.injury],[26,'물적피해',r.property],[29,'후속 조치',row.request],
      [33,'피해 보상',r.compensation],[32,'기타',notes||'미기재']]
  ];
}
export async function jpeg(photo){
  if(!/^data:image\/(?:jpeg|jpg|png|webp);base64,/i.test(photo?.dataUrl||''))throw Error('사진을 읽을 수 없습니다.');
  const img=new Image();img.src=photo.dataUrl;await img.decode();
  const c=document.createElement('canvas'),scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));
  c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
  const blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.9));
  const result={w:c.width,h:c.height,bytes:new Uint8Array(await blob.arrayBuffer())};
  c.width=c.height=0;return result;
}
function placePhoto(slide,image,index,box,zip){
  const {doc,rels}=slide;
  const [x,y,w,h]=box,scale=Math.min(w/image.w,h/image.h);
  const filename='photo'+index+'.jpeg',rid='rPhoto'+index;
  zip['ppt/media/'+filename]=image.bytes;
  add(rels.documentElement,'Relationship',{Id:rid,Type:rel+'/image',Target:'../media/'+filename});
  const pic=add(first(doc,'p:spTree'),'p:pic'),nv=add(pic,'p:nvPicPr');
  add(nv,'p:cNvPr',{id:20000+index,name:'현장 사진 '+index});add(add(nv,'p:cNvPicPr'),'a:picLocks',{noChangeAspect:1});add(nv,'p:nvPr');
  const fill=add(pic,'p:blipFill');
  add(fill,'a:blip').setAttributeNS(rel,'r:embed',rid);add(add(fill,'a:stretch'),'a:fillRect');
  const sp=add(pic,'p:spPr'),tx=add(sp,'a:xfrm');
  add(tx,'a:off');add(tx,'a:ext');add(add(sp,'a:prstGeom',{prst:'rect'}),'a:avLst');
  setBox(pic,x+(w-image.w*scale)/2,y+(h-image.h*scale)/2,image.w*scale,image.h*scale);
}

async function incidentTemplate(){
  if(typeof __MNM_INCIDENT_TEMPLATE__==='string'){
    return Uint8Array.from(atob(__MNM_INCIDENT_TEMPLATE__),c=>c.charCodeAt(0));
  }
  const res=await fetch(new URL('../../../templates/incident-v1.pptx',import.meta.url),{cache:'no-cache',credentials:'same-origin'});
  if(!res.ok)throw Error('회사 양식을 불러오지 못했습니다. 잠시 후 다시 시도하세요.');
  return new Uint8Array(await res.arrayBuffer());
}
export async function buildIncidentReport(row,readPhoto=getPhoto,progress=()=>{},{draft=false}={}){
  const zip=unzipSync(await incidentTemplate());
  const read=name=>{
    const doc=new DOMParser().parseFromString(strFromU8(zip[name]),'application/xml');
    if(first(doc,'parsererror'))throw Error('사고보고서 양식을 확인하세요.');
    return doc;
  };
  const write=(name,doc)=>{zip[name]=strToU8(new XMLSerializer().serializeToString(doc));};
  const presentation='ppt/presentation.xml',relationships='ppt/_rels/presentation.xml.rels',types='[Content_Types].xml';
  const main=read(presentation),refs=read(relationships),content=read(types);
  const page=n=>'ppt/slides/slide'+n+'.xml',links=n=>'ppt/slides/_rels/slide'+n+'.xml.rels';
  const slides=[1,2].map(n=>({doc:read(page(n)),rels:read(links(n))}));
  const extra=[],ctx=document.createElement('canvas').getContext('2d');
  fields(row).forEach((group,i)=>{
    for(const [key,label,text] of group)fit(shape(slides[i].doc,key),text,label,ctx,extra);
  });
  function appendix(label,lines){
    const doc=read(page(1)),rels=read(links(1)),number=slides.length+1,rid='rExtra'+number;
    for(const node of shapes(doc))if(![19458,19469,17,22,50,...(lines?[13]:[])].includes(id(node)))node.remove();
    const heading=shape(doc,50);setBox(heading,26,77,890,39);textBox(heading,[label],15,{bold:true});
    if(lines){
      const box=shape(doc,13);setBox(box,32,123,903,558);textBox(box,lines,12,{padding:18});
      first(box,'a:bodyPr').setAttribute('anchor','t');first(box,'a:bodyPr').setAttribute('tIns',px(15));
    }
    add(first(main,'p:sldIdLst'),'p:sldId',{id:610+number}).setAttributeNS(rel,'r:id',rid);
    add(refs.documentElement,'Relationship',{Id:rid,Type:rel+'/slide',Target:'slides/slide'+number+'.xml'});
    add(content.documentElement,'Override',{PartName:'/'+page(number),ContentType:'application/vnd.openxmlformats-officedocument.presentationml.slide+xml'});
    const slide={doc,rels};slides.push(slide);return slide;
  }
  for(const entry of extra)appendix('별지 · '+entry.label,entry.lines);
  const ids=row.photos||[];
  let target=slides[0];
  if(!ids.length){
    const note=shape(target.doc,22).cloneNode(true);
    first(note,'p:cNvPr').setAttribute('id','20000');first(target.doc,'p:spTree').append(note);
    setBox(note,32,476,903,190);textBox(note,['현장 사진 미첨부'],12,{align:'ctr'});
  }
  for(let i=0;i<ids.length;i++){
    progress('현장 사진 '+(i+1)+' / '+ids.length);
    const front=i<3,slot=front?i:(i-3)%4;
    if(!front&&!slot)target=appendix('별지 · 현장 사진 '+(i+1)+'~'+Math.min(i+4,ids.length));
    const cols=front?Math.min(3,ids.length):Math.min(2,ids.length-i+slot);
    const width=(903-(cols-1)*8)/cols;
    const box=[32+(slot%cols)*(width+8),front?466:122+Math.floor(slot/cols)*282,width,front?226:274];
    let image;
    try{image=await jpeg(await readPhoto(ids[i]));}
    catch{throw Error((i+1)+'번째 사진을 읽지 못했습니다. 연결과 사진 조회 권한을 확인한 뒤 다시 시도하세요.');}
    placePhoto(target,image,i+1,box,zip);
  }
  progress('PPTX 파일 생성');
  slides.forEach(({doc,rels},i)=>{
    const heading=draft?'임시본 · 서버 저장 미확인 · 사고보고서':'Ⅰ. 사고보고서';
    textBox(shape(doc,19469),[heading+' ('+titleDate(row.date)+' M&M통운)'],18,{bold:true});
    const footer=shape(doc,22);setBox(footer,838,696,102,21);
    textBox(footer,[(i+1)+'/'+slides.length],10,{align:'r',padding:3});
    write(page(i+1),doc);write(links(i+1),rels);
  });
  write(presentation,main);write(relationships,refs);write(types,content);
  return new Blob([zipSync(zip,{level:0})],{type:'application/vnd.openxmlformats-officedocument.presentationml.presentation'});
}
export function incidentReportFilename(row){
  const name=[row.date,'사고보고서',row.vehicleNo||row.driverName,'M&M'].join('_').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_');
  return name+'.pptx';
}
// Older tabs may still request this named export from the compatibility module.
export async function downloadIncidentReport(row,progress){
  downloadBlob(await buildIncidentReport(row,getPhoto,progress),incidentReportFilename(row));
}
