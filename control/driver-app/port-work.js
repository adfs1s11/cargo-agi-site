import {vinCandidates,normalizeVin,validVin} from './domain.js';

let decoder, nativeDetector;
export function extractVins(text){
 const normalized=normalizeVin(text);
 return validVin(normalized)?[normalized]:vinCandidates(text);
}
async function bundledReader(){
 if(window.ZXing)return window.ZXing;
 decoder??=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src=new URL('../vendor/port-barcode/zxing-0.21.3.min.js',import.meta.url);
  script.onload=()=>resolve(window.ZXing);
  script.onerror=()=>{decoder=null;script.remove();reject(Error('바코드 판독기를 열지 못했습니다. 다시 시도하세요.'));};
  document.head.append(script);
 });
 return decoder;
}
async function detector(){
 if(!globalThis.BarcodeDetector)return null;
 nativeDetector??=BarcodeDetector.getSupportedFormats().then(supported=>{
  const formats=['qr_code','data_matrix','pdf417','aztec','code_128','code_39'].filter(f=>supported.includes(f));
  return formats.length?new BarcodeDetector({formats}):null;
 }).catch(()=>null);
 return nativeDetector;
}
function region(canvas,image,x,y,w,h,limit){
 const scale=Math.min(1,limit/Math.max(w,h));
 canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
 canvas.getContext('2d',{willReadFrequently:true}).drawImage(image,x,y,w,h,0,0,canvas.width,canvas.height);
}
async function decode(canvas,qrOnly,parse=extractVins,strict=false){
 const native=await detector();
 if(native){
  try{
   const hits=[...new Set((await native.detect(canvas)).filter(r=>!strict||r.format==="qr_code").flatMap(r=>parse(r.rawValue)))];
   if(hits.length)return hits;
  }catch{/* Some devices expose a detector that fails on camera frames. */}
 }
 const z=await bundledReader();
 const reader=qrOnly?new z.QRCodeReader():new z.MultiFormatReader();
 const bitmap=new z.BinaryBitmap(new z.HybridBinarizer(new z.HTMLCanvasElementLuminanceSource(canvas)));
 try{return parse(reader.decode(bitmap,new Map([[z.DecodeHintType.TRY_HARDER,true]])).getText());}
 catch{return [];}finally{reader.reset();}
}
export async function scanYardFrame(video,canvas,parse,strict=false){
 const w=video.videoWidth,h=video.videoHeight,side=Math.min(w,h)*0.72;
 if(!side||video.readyState<2)return [];
 region(canvas,video,(w-side)/2,(h-side)/2,side,side,720);
 return decode(canvas,true,parse,strict);
}
export async function scanPortPhoto(file,parse,strict=false){
 if(file.size>25*1024*1024)throw Error('사진 용량이 큽니다. 코드 가까이에서 다시 촬영하세요.');
 const url=URL.createObjectURL(file);
 try{
  const img=new Image();img.src=url;await img.decode();
  const w=img.naturalWidth,h=img.naturalHeight,canvas=document.createElement('canvas');
  region(canvas,img,0,0,w,h,2200);
  const full=await decode(canvas,strict,parse,strict);if(full.length)return full;
  // Overlap the tiles so a small tilted label on a busy windshield survives resizing and binarization.
  const hits=new Set(),tileW=w*0.46,tileH=h*0.46;
  for(const y of [0.5,0,1])for(const x of [0.5,0,1]){
   region(canvas,img,(w-tileW)*x,(h-tileH)*y,tileW,tileH,960);
   for(const vin of await decode(canvas,true,parse,strict))hits.add(vin);
   if(hits.size>1)return [...hits];
   await new Promise(resolve=>setTimeout(resolve,0));
  }
  return [...hits];
 }finally{URL.revokeObjectURL(url);}
}

export function renderPortWork(host,{rpc,today,esc}){
 let rows=[],request=0,verified='',busy=false;
 host.innerHTML='<section><h1>항작업</h1><label>운송일<input data-day type="date"></label><button data-refresh class="secondary">내 항작업 조회</button><label class="camera-action">차대번호 촬영<input class="camera-input" data-photo type="file" accept="image/*" capture="environment"></label><label>차대번호<input data-vin autocomplete="off" maxlength="17" placeholder="VIN 17자리"></label><button data-check>내 운송 명단과 대조</button><p role="status"></p><div data-list></div></section>';
 const q=s=>host.querySelector(s),day=q('[data-day]'),vin=q('[data-vin]'),message=t=>q('[role=status]').textContent=t;day.value=today;
 function draw(){
  q('[data-list]').innerHTML=rows.map(r=>'<article><strong>상품차량 · '+esc(r.model)+' · '+esc(r.vin)+'</strong><p>'+esc(r.day)+' · '+esc(r.origin)+' → '+esc(r.destination)+'</p><p>운송 화물차량 · '+esc(r.equipment_plate||'미지정')+'</p>'+
   (r.stage==='planned'?(verified===r.vin?'<button data-job="'+esc(r.job)+'" data-action="depart">일치 · 상차 확인 및 출발</button>':'상차 대기 · VIN 확인 필요'):r.stage==='moving'?'<span class="tag">운송 중</span><button data-job="'+esc(r.job)+'" data-action="arrive">도착 완료</button>':'<span class="tag">도착 완료</span>')+'</article>').join('')||'배정된 항작업이 없습니다.';
 }
 async function load(){
  const seq=++request;rows=[];verified='';vin.value='';q('[data-list]').textContent='조회 중…';message('');
  try{const result=await rpc('mm_port_driver',{p_day:day.value});if(seq!==request||!host.isConnected)return;rows=result;draw();}
  catch(e){if(seq===request){q('[data-list]').textContent='';message('조회 실패 · '+e.message);}}
 }
 function check(){verified=normalizeVin(vin.value);const hits=rows.filter(r=>r.vin===verified&&r.stage==='planned');
  message(hits.length===1?'차대번호 일치 · 구간 확인 후 출발을 누르세요.':hits.length>1?'같은 차량의 운송이 여러 건입니다. 해당 구간을 선택하세요.':'상차 대기 중인 내 운송과 일치하는 VIN이 없습니다.');draw();}
 day.onchange=load;q('[data-refresh]').onclick=load;q('[data-check]').onclick=check;vin.oninput=()=>{verified='';draw();};
 q('[data-photo]').onchange=async e=>{const file=e.target.files[0],seq=request;e.target.value='';if(!file)return;verified='';vin.value='';draw();
  try{const hits=await scanPortPhoto(file);if(seq!==request||!host.isConnected)return;
   if(hits.length!==1)throw Error('VIN 하나가 선명하게 보이도록 재촬영하거나 17자리를 입력하세요.');vin.value=hits[0];check();
  }catch(err){if(seq===request)message(err.message);}};
 q('[data-list]').onclick=async e=>{const b=e.target.closest('[data-job]');if(!b||busy)return;
  const r=rows.find(x=>x.job===b.dataset.job),action=b.dataset.action;if(!r||(action==='depart'&&verified!==r.vin))return;
  if(!confirm(r.model+' · '+r.vin+'\n'+r.origin+' → '+r.destination+'\n'+(action==='arrive'?'도착 완료':'상차 및 출발')+'를 기록할까요?'))return;
  busy=true;b.disabled=true;try{await rpc('mm_port_driver',{p_day:r.day,p_job:r.job,p_action:action,p_vin:r.vin});await load();message('운송 상태를 저장했습니다.');}
  catch(err){message(err.message);}finally{busy=false;b.disabled=false;}};
 load();
}

