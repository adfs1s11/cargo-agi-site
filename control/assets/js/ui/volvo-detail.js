export const detailHeaders=['Vessel Name','ETA','Market','Segment','차대번호','VIN Number','샤시모델','Model','축','Engine Power','BL No','Weight','비고1','비고2','임시번호판 \n일련번호\n(Dump 임시~)\n(자동차)'];
export const defaults={customer:'볼보트럭코리아',origin:'평택항',port:'평택항',destination:'평택 PDI'};
const text=v=>String(v??'').trim();
const norm=v=>text(v).replace(/[\s./_-]+/g,'').toUpperCase();
const vinKey=v=>text(v).replace(/\s/g,'').toUpperCase();
export const vesselKey=r=>JSON.stringify([norm(r.vessel),norm(r.voyage),r.eta]);
export function groups(rows){
 const m=new Map();
 for(const r of rows){
  const key=vesselKey(r);
  if(!m.has(key))m.set(key,{key,vessel:r.vessel,voyage:r.voyage,eta:r.eta,rows:[]});
  m.get(key).rows.push(r);
 }
 return [...m.values()].sort((a,b)=>a.eta.localeCompare(b.eta)||a.key.localeCompare(b.key));
}
function date(X,wb,value){
 let y,m,d;
 if(typeof value==='number')({y,m,d}=X.SSF.parse_date_code(value,{date1904:!!wb.Workbook?.WBProps?.date1904})||{});
 else [,y,m,d]=text(value).match(/^(20\d{2})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})[.일]?$/)||[];
 const s=[y,String(m).padStart(2,'0'),String(d).padStart(2,'0')].join('-');
 if(!(y>=2000&&y<2100)||new Date(Date.UTC(+y,m-1,+d)).toISOString().slice(0,10)!==s)throw Error('ETA 입항일을 확인하세요.');
 return s;
}
export function readDetail(X,wb,existing=[]){
 const sheet=wb.Sheets[wb.SheetNames.find(s=>norm(s)==='DETAIL')];
 if(!sheet)throw Error('볼보 이동리스트의 Detail 시트가 필요합니다.');
 const data=X.utils.sheet_to_json(sheet,{header:1,defval:'',raw:true,blankrows:true});
 const header=(data.shift()||[]).map(norm);
 const names=detailHeaders.map(norm);
 const index=names.map(n=>header.findIndex(h=>n.startsWith('임시번호판')?h.startsWith('임시번호판'):h===n));
 const required=[0,1,4,5,7,10];
 for(const i of required)if(index[i]<0||header.lastIndexOf(names[i])!==index[i])throw Error('Detail 머리글 누락 또는 중복 · '+detailHeaders[i]);
 const voyage=header.findIndex(h=>['항차','VOYAGE','VOYAGENO','VOY'].includes(h));
 const seen=new Set(),byVin=new Map(existing.filter(r=>r.brand==='Volvo').map(r=>[vinKey(r.vin),r]));
 const rows=[],errors=[],skipped=[];
 data.forEach((line,i)=>{
  if(!line.some(v=>text(v)))return;
  try{
   const cells=index.map(j=>text(line[j]));
   for(const k of required)if(!cells[k])throw Error(detailHeaders[k]+' 누락');
   const vin=vinKey(cells[5]);
   if(!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin))throw Error('VIN Number 17자 확인');
   if(seen.has(vin))throw Error('파일 안에 같은 VIN이 있습니다 · '+vin);
   seen.add(vin);
   const note=[2,3,6,8,9,11,12,13,14].filter(k=>cells[k]).map(k=>(k===14?'임시번호판':detailHeaders[k])+' '+cells[k]).join(' · ');
   // Volvo uses the immutable chassis number in the common truck identity slot.
   const r={...defaults,brand:'Volvo',vin,bl:cells[10],contract:cells[4],model:cells[7],vessel:cells[0],voyage:text(line[voyage]),eta:date(X,wb,line[index[1]]),note};
   if(Object.values(r).some(v=>v.length>500))throw Error('500자를 넘는 항목이 있습니다.');
   const old=byVin.get(vin);
   if(old){
    if(old.bl!==r.bl||old.contract!==r.contract)throw Error(vin+' 등록 차량과 B/L 또는 차대번호가 다릅니다. 상세·수정에서 확인하세요.');
    skipped.push(vin);return;
   }
   rows.push(r);
  }catch(e){errors.push((i+2)+'행 '+e.message);}
 });
 if(errors.length)throw Error('저장 전 확인 '+errors.length+'건 · '+errors.slice(0,4).join(' / '));
 if(!rows.length&&!skipped.length)throw Error('Detail 시트에 등록할 차량이 없습니다.');
 return {rows,skipped};
}
