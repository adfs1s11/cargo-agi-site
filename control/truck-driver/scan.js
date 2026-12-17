let reader;
const valid=/^(?:[A-HJ-NPR-Z0-9]{14}|[A-HJ-NPR-Z0-9]{17})$/;
export function matches(rows,values){
 const unique=[...new Set(values.map(v=>String(v).trim().toUpperCase()).filter(v=>valid.test(v)))];
 const candidates=rows.filter(r=>!r.end&&!r.closed&&/^[A-HJ-NPR-Z0-9]{17}$/.test(r.vin)&&unique.some(v=>v===r.vin||(v.length===14&&r.brand==='Mercedes-Benz'&&r.vin.endsWith(v))));
 if(unique.length>1||candidates.length>1)throw Error('여러 번호 또는 배정 차량이 일치합니다. 한 차량의 전체 차대번호만 다시 촬영하세요.');
 if(!unique.length)throw Error('차대번호를 읽지 못했습니다. 아래쪽 긴 바코드의 양 끝까지 보이게 다시 촬영하세요.');
 if(!candidates.length)throw Error('내 배정 중 일치하는 차량이 없습니다. 새로고침 후 담당자에게 확인하세요.');
 if(candidates[0].start)throw Error('이미 출발 보고한 차량입니다.');
 return {row:candidates[0],value:unique[0]};
}
function load(){
 if(window.ZXing)return window.ZXing;
 return reader??=new Promise((ok,fail)=>{
  const s=document.createElement('script');s.src='../vendor/port-barcode/zxing-0.21.3.min.js';
  s.onload=()=>ok(window.ZXing);s.onerror=()=>{reader=null;fail(Error('판독기를 불러오지 못했습니다. 연결을 확인하세요.'));};document.head.append(s);
 });
}
export async function readPhoto(file){
 if(!file||!file.type.startsWith('image/')||file.size>15*1024*1024)throw Error('15MB 이하 사진으로 촬영하세요.');
 const url=URL.createObjectURL(file);
 try{
  const image=new Image();image.src=url;await image.decode();
  const w=image.naturalWidth,h=image.naturalHeight;
  if(!w||!h||w*h>50000000)throw Error('카메라의 기본 해상도로 다시 촬영하세요.');
  const scale=Math.min(1,2300/Math.max(w,h)),c=document.createElement('canvas'),hits=new Set();
  const add=v=>{const s=String(v||'').trim().toUpperCase();if(valid.test(s))hits.add(s);};
  const z=await load(),ctx=c.getContext('2d',{willReadFrequently:true});
  const read=(top,height,angle)=>{
   const rotate=angle!==0;c.width=Math.round((rotate?h:w)*scale);c.height=Math.round((rotate?w:h)*scale*height);
   ctx.translate(c.width/2,c.height/2);ctx.rotate(angle);ctx.scale(scale,scale);
   if(rotate)ctx.drawImage(image,-w/2,-h/2);else ctx.drawImage(image,-w/2,-h*(top+height/2));
   const source=new z.HTMLCanvasElementLuminanceSource(c);
   for(const mode of [source,source.invert()]){
    const d=new z.MultiFormatReader();
    try{
     const bitmap=new z.BinaryBitmap(new z.HybridBinarizer(mode));
     const hints=new Map([[z.DecodeHintType.POSSIBLE_FORMATS,[z.BarcodeFormat.CODE_39,z.BarcodeFormat.CODE_128]],[z.DecodeHintType.TRY_HARDER,true]]);
     add(d.decode(bitmap,hints).getText());
    }catch{}finally{d.reset();}
   }
  };
  read(0,1,0);
  if(globalThis.BarcodeDetector){
   try{const detector=new BarcodeDetector({formats:['code_39','code_128']});for(const r of await detector.detect(c))add(r.rawValue);}catch{}
  }
  for(const top of [0.46,0.14,0.65]){await new Promise(r=>setTimeout(r,0));read(top,0.32,0);}
  if(!hits.size)read(0,1,Math.PI/2);
  return [...hits];
 }finally{URL.revokeObjectURL(url);}
}
