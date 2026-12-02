import {readPaddleItems} from './registration.js';

const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
const compact = s => s.normalize('NFKC').replace(/\s+/g, '');

export function registryFields(items) {
  const words = items.filter(i => i.score >= .85 && i.poly?.length >= 4).map(i => {
    const xs = i.poly.map(p => p[0]), ys = i.poly.map(p => p[1]);
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
    return {value:i.text.trim(), key:compact(i.text), left, right, x:(left+right)/2, y:(top+bottom)/2, h:bottom-top};
  });
  if (!words.some(w => /자동차등록원부\(갑\)/.test(w.key))) throw Error('원부(갑) 첫 페이지의 제목을 확인할 수 없습니다. 정부24에서 발급한 갑부 PDF를 선택하세요.');
  const label = name => {
    const matches = words.filter(w => w.key === name);
    return matches.length === 1 ? matches[0] : null;
  };
  const fields = {};
  // Read values inside the column under the heading; the next heading marks the row boundary.
  function cell(key, name, nextRow, nextColumn, pattern) {
    const a = label(name), b = label(nextRow), c = nextColumn && label(nextColumn);
    if (!a || !b || (nextColumn && !c) || b.y <= a.y) return;
    const hits = words.filter(w => w.y > a.y + a.h*.55 && w.y < b.y-b.h*.48 &&
      w.x > a.left-a.h*.3 && (!c || w.x < c.left-c.h*.2) && pattern.test(w.value));
    if (hits.length === 1) fields[key] = hits[0].value;
  }
  cell('plateNo','자동차등록번호','차명','제원관리번호',/^(?:[가-힣]{2}\s*)?\d{2,3}\s*[가-힣]\s*\d{4}$/);
  cell('vin','차대번호','연식(모델연도)','원동기형식',/^[A-HJ-NPR-Z0-9]{17}$/);
  cell('model','차명','차대번호','차종',/^[가-힣A-Za-z0-9][가-힣A-Za-z0-9 .()-]{0,59}$/);
  cell('registeredType','차종','용도',null,/^(?=.*(?:특수|승합|승용|화물))[가-힣 ]+$/);
  cell('year','연식(모델연도)','최초등록일','색상',/^(?:19|20)\d{2}$/);
  cell('firstRegisteredAt','최초등록일','최종소유자','세부유형(사업용자동차만해당합니다.)',/^\d{4}-\d{2}-\d{2}$/);
  const ownerLabel=label('최종소유자'), addressLabel=words.find(w=>w.key.startsWith('사용본거지'));
  if(ownerLabel && addressLabel){
    const owner=words.filter(w=>w.y>ownerLabel.y+ownerLabel.h*.55 && w.y<addressLabel.y-addressLabel.h*.45 && /(?:주식회사|\(주\)|㈜)/.test(w.value));
    if(owner.length===1) fields.ownerName=owner[0].value;
  }
  const made = label('제작연월일');
  if (made) {
    const values = words.filter(w => w.left>made.right && Math.abs(w.y-made.y)<made.h*.65 && validDate(w.key));
    if (values.length===1) fields.manufacturedAt=values[0].key.slice(0,7);
  }
  const inspection=label('검사유효기간'), next=label('순위번호'), right=label('등록사항확인일');
  if (inspection && next && right) {
    const lines=words.filter(w=>w.x>=inspection.left && w.x<right.left && w.y>inspection.y && w.y<next.y-next.h);
    const matches=[...lines.map(w=>w.value).join(' ').matchAll(/(\d{4}-\d{2}-\d{2})\s*[~∼〜～]\s*(\d{4}-\d{2}-\d{2})/g)];
    if(matches.length===1 && validDate(matches[0][1]) && validDate(matches[0][2]) && matches[0][1]<=matches[0][2]){
      fields.inspectionStart=matches[0][1]; fields.inspectionExpiry=matches[0][2];
    }
  }
  const header=label('등록일자'), end=label('접수번호');
  const newEntries=words.filter(w=>/^신규등록(?:\([^)]*\))?$/.test(w.key) && header && w.y>header.y && w.x<header.left);
  if (header && end && newEntries.length===1) {
    const entry=newEntries[0];
    const dates=words.filter(w=>Math.abs(w.x-header.x)<(end.x-header.x)*.45 &&
      Math.abs(w.y-entry.y)<entry.h*1.9 && validDate(w.key));
    if(dates.length===1) fields.newRegisteredAt=dates[0].key;
  }
  if(fields.firstRegisteredAt && !validDate(fields.firstRegisteredAt)) delete fields.firstRegisteredAt;
  if (!fields.vin && !fields.plateNo) throw Error('차량번호와 차대번호를 판독하지 못했습니다. PDF 원본과 대조해 직접 입력하세요.');
  return fields;
}

export async function readVehicleRegistry(file,progress,signal) {
  if(!file.size || signal?.aborted) throw Error('읽을 수 있는 PDF를 선택하세요.');
  progress('원부 첫 페이지를 이 기기에서 여는 중…');
  const pdfjs=await import('./vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdfjs/pdf.worker.min.mjs',import.meta.url).href;
  const chunk=256*1024;
  const first=new Uint8Array(await file.slice(0,chunk).arrayBuffer());
  const range=new pdfjs.PDFDataRangeTransport(file.size,first);
  let task,aborted=false;
  range.requestDataRange=async(begin,end)=>{
    try{const bytes=new Uint8Array(await file.slice(begin,end).arrayBuffer());if(!aborted)range.onDataRange(begin,bytes);}
    catch{if(!aborted)await task.destroy();}
  };
  range.abort=()=>{aborted=true;};
  task=pdfjs.getDocument({range,length:file.size,rangeChunkSize:chunk,disableStream:true,disableAutoFetch:true,isEvalSupported:false,enableXfa:false,useSystemFonts:true});
  const cancel=()=>{aborted=true;void task.destroy();};
  signal?.addEventListener('abort',cancel,{once:true});
  if(signal?.aborted)cancel();
  try {
    const pdf=await task.promise, page=await pdf.getPage(1);
    const unit=page.getViewport({scale:1}), viewport=page.getViewport({scale:Math.min(1785/unit.width,2526/unit.height)});
    const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    await page.render({canvas,viewport}).promise;
    const crop=document.createElement('canvas');crop.width=canvas.width;crop.height=Math.ceil(canvas.height*.60);
    crop.getContext('2d').drawImage(canvas,0,-Math.floor(canvas.height*.10));
    const image=await new Promise(resolve=>crop.toBlob(resolve,'image/png'));
    if(!image || signal?.aborted) throw Error('등록원부 읽기를 중단했습니다.');
    const fields=registryFields(await readPaddleItems(image,progress,signal));
    return {fields,pages:pdf.numPages};
  } finally {signal?.removeEventListener('abort',cancel);await task.destroy();}
}
