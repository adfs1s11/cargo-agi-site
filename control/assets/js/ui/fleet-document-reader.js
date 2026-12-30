import {parseRegistrationText} from '../core/vehicle-registration.js';

export const kinds={registration:'자동차등록증',registryA:'등록원부 갑',registryB:'등록원부 을',insurance:'보험증명서',inspection:'검사결과표'};
const rules=[
 ['registryA','압류 해제',/압류(?:등록)?(?:해제|말소)|압류해지/],
 ['registryA','압류 등록',/압류(?:신규)?(?:등록|설정)|^압류$/],
 ['registryA','소유권 변경',/소유(?:권|자)(?:이전|변경)|이전등록/],
 ['registryA','번호 변경',/(?:자동차)?(?:등록)?번호변경/],
 ['registryB','저당 말소',/저당(?:권)?(?:설정)?(?:말소|해지|해제)/],
 ['registryB','저당 변경',/저당(?:권)?(?:이전|변경)/],
 ['registryB','저당 설정',/저당(?:권)?(?:신규)?설정/]
];
export const eventTypes=kind=>rules.filter(([k])=>k===kind).map(([,label])=>label);
function days(s){
 return [...s.matchAll(/((?:19|20)\d\d)\s*[년./-]\s*(\d{1,2})\s*[월./-]\s*(\d{1,2})(?!\d)/g)]
  .map(([,y,m,d])=>[y,m.padStart(2,'0'),d.padStart(2,'0')].join('-'))
  .filter(d=>Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d));
}
export function extractDocument(text,head={}){
 const raw=text.normalize('NFKC'), lines=raw.split(/\r?\n/).map(l=>l.replace(/\s+/g,'')).filter(Boolean);
 const compact=lines.join(''), anchors=compact.slice(0,1600);
 const a=/등록원부(?:등본|초본|등・초본)?[(\[【]?갑|갑[)\]】]?등록원부/.test(compact);
 const b=/등록원부(?:등본|초본|등・초본)?[(\[【]?을|을[)\]】]?등록원부/.test(compact);
 const kind=a&&b?'':b?'registryB':a?'registryA':/자동차등록증/.test(anchors)?'registration':
  /검사결과|자동차검사표/.test(anchors)?'inspection':/보험가입|보험증|보험기간/.test(anchors)?'insurance':'';
 const fields={...head,...parseRegistrationText(raw).fields};
 const datesAfter=re=>{
  const at=lines.findIndex(l=>re.test(l));
  return at<0?[]:days([lines[at].split(re).at(-1),lines[at+1]||''].join(' '));
 };
 for(const [field,label] of [['model',/^(?:차명|자동차명)[:：]?/],['manufacturer',/^제작사명?[:：]?/],['registeredType',/^차종[:：]?/],['ownerName',/^(?:최종소유자|소유자명|성명\(명칭\))[:：]?/]]){
  const found=lines.filter(l=>label.test(l)).map(l=>l.replace(label,'')).filter(v=>/^[가-힣a-zA-Z0-9()·.-]{2,30}$/.test(v)&&!/\d{6}/.test(v)&&!/(?:주소|등록번호|차대번호|주민|사용본거지|소유자변경)/.test(v));
  if(found.length===1&&!fields[field])fields[field]=found[0];
 }
 const year=compact.match(/(?:모델연도|연식)[:：]?((?:19|20)\d\d)(?!\d)/);
 if(year&&!fields.year)fields.year=year[1];
 const issued=datesAfter(/발급일자?|발행일자?|발급년월일|출력일자?/)[0]||'';
 for(const [prefix,label] of [['insurance',/보험(?:가입)?기간|담보기간/],['inspection',/검사유효기간|검사유효일자/]]){
  const period=datesAfter(label);
  if(period.length>=2&&period[1]>=period[0]){fields[prefix+'Start']=period[0];fields[prefix+'Expiry']=period[1];}
 }
 fields.inspectedAt=datesAfter(/검사일자?|검사연월일/)[0];
 fields.inspectionResult=compact.match(/(?:검사결과|종합판정|판정결과)[:：]?(부적합|적합|재검사|불합격|합격)/)?.[1];
 fields.insurer=lines.map(l=>l.match(/^(?:보험회사|보험사명?|보험자)[:：]?([가-힣a-zA-Z0-9()]{2,30})$/)?.[1]).find(Boolean);
 const events=[];
 for(let i=0;i<lines.length;i++){
  const line=lines[i],match=rules.find(([k,,re])=>k===kind&&re.test(line));
  if(!match)continue;
  const day=days(line)[0]||days(lines[i-1]||'')[0]||'';
  events.push({day,type:match[1],ref:line.match(/(?:접수번호|관리번호)[:：]?([0-9-]{1,11})(?![0-9-])/)?.[1]||''});
 }
 return {kind,fields,issued,events,note:a&&b?'갑·을이 함께 있습니다. 종류별로 분리한 뒤 등록하세요.':'',mixed:a&&b};
}
export async function checkFile(file){
 if(!file.size||file.size>20*1024*1024)throw Error('파일은 건당 20MB까지 가능합니다.');
 const h=new Uint8Array(await file.slice(0,8).arrayBuffer());
 const type=[[37,80,68,70,45],[255,216,255],[137,80,78,71,13,10,26,10]].findIndex(seq=>seq.every((n,i)=>h[i]===n));
 if(type<0||file.type!==['application/pdf','image/jpeg','image/png'][type])throw Error('원본 PDF·JPG·PNG의 파일 형식을 확인하세요.');
}
export async function hash(file){
 return [...new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))].map(n=>n.toString(16).padStart(2,'0')).join('');
}
async function withPdf(file,signal,run){
 const pdfjs=await import('../../../ocr/vendor/pdfjs/pdf.min.mjs');
 pdfjs.GlobalWorkerOptions.workerSrc=new URL('../../../ocr/vendor/pdfjs/pdf.worker.min.mjs',import.meta.url).href;
 const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,enableXfa:false,useSystemFonts:true});
 const stop=()=>void task.destroy();
 signal?.addEventListener('abort',stop,{once:true});
 try{signal?.throwIfAborted();return await run(await task.promise);}
 finally{signal?.removeEventListener('abort',stop);await task.destroy();}
}
async function canvasFor(page){
 const unit=page.getViewport({scale:1});
 const viewport=page.getViewport({scale:Math.min(1900/unit.width,2500/unit.height)});
 const canvas=document.createElement('canvas');
 canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
 await page.render({canvas,viewport}).promise;
 return canvas;
}
export async function readDocument(file,progress,signal){
 const {registrationImage,readPaddleItems}=await import('../../../ocr/registration.js');
 const {registryFields}=await import('../../../ocr/vehicle-registry.js');
 const chunks=[];let head={},note='';
 async function recognize(image){
  signal.throwIfAborted();
  const items=await readPaddleItems(image,progress,signal);
  if(!chunks.length&&items.some(i=>i.score>=.85&&i.poly?.length>=4&&i.text.normalize('NFKC').replace(/\s+/g,'').includes('자동차등록원부(갑)')))head=registryFields(items);
  chunks.push(items.map(i=>i.text).join('\n'));
 }
 if(file.type==='application/pdf')await withPdf(file,signal,async pdf=>{
  if(pdf.numPages>20)note='첫 20쪽만 인식했습니다. 나머지 쪽의 이력도 대조하세요.';
  for(let n=1;n<=Math.min(pdf.numPages,20);n++){
   signal.throwIfAborted();
   progress(n+' / '+pdf.numPages+'쪽 읽는 중');
   const page=await pdf.getPage(n);
   try{
    const {items}=await page.getTextContent();
    const text=items.map(i=>(i.str||'')+(i.hasEOL?'\n':' ')).join('');
    if(/[가-힣]{2}/.test(text.replace(/\s+/g,''))&&text.trim().length>25)chunks.push(text);
    else{
     const canvas=await canvasFor(page);
     const image=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
     canvas.width=0;await recognize(image);
    }
   }finally{page.cleanup();}
  }
 });
 else await recognize(await registrationImage(file));
 const result=extractDocument(chunks.join('\n'),head);
 return {...result,note:result.note||note};
}
