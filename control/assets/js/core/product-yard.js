import {commissionKey} from './mvms-sheet-rows.js';
const vinPattern=/^[A-HJ-NPR-Z0-9]{17}$/;
const clean=value=>String(value??'').trim();
export function teslaReleaseVin(row){
 const key=clean(row.vin).toUpperCase();
 if(!/테슬라|tesla|삼성\s*sds|samsung\s*sds/i.test([row.brand,row.customer].join(' ')))return '';
 return /^(?:LRW|5YJ|7SA|XP7|7G2)[A-HJ-NPR-Z0-9]{14}-[1-9][0-9]?$/.test(key)?key.slice(0,17):'';
}
export function yardMatch(index,row){
 const key=clean(row.vin).toUpperCase();
 const linked=index.get('ORDER:'+row.id);
 if(linked&&linked.vin===teslaReleaseVin(row))return linked;
 if(linked&&linked.vin.slice(-7)===key&&/테슬라|tesla/i.test([row.brand,row.customer].join(' ')))return linked;
 const commission=commissionKey(key);
 return index.get(key)||(commission&&/벤츠|MBK|MERCEDES|BENZ/i.test([row.brand,row.customer].join(' '))?index.get('MBK:'+commission):null);
}
export function yardIndex(rows){
 const map=new Map();
 for(const row of rows){
  map.set(row.vin,row);
  if(row.field_order_key)map.set('ORDER:'+row.field_order_key,row);
  const number=commissionKey(row.commission);
  if(!number)continue;
  const key='MBK:'+number;
  map.set(key,map.has(key)&&map.get(key)?.vin!==row.vin?null:row);
 }
 return map;
}
export function parseYardWorkbook(book,XLSX){
 if(book.SheetNames.includes('차량위치'))return parseCommonYard(book,XLSX);
 const days=[],issues=[];
 for(const name of book.SheetNames.filter(n=>/^\d{4}$/.test(n))){
  const sheet=book.Sheets[name],val=(col,n)=>clean(sheet[col+n]?.v);
  const serial=sheet.I2?.v,d=typeof serial==='number'&&XLSX.SSF.parse_date_code(serial,{date1904:!!book.Workbook?.WBProps?.date1904});
  const pad=n=>String(n).padStart(2,'0');
  if(!d||pad(d.m)+pad(d.d)!==name||val('B',5).toUpperCase()!=='VIN'||val('D',5).toLowerCase()!=='commission'||!val('G',5).includes('차량위치')){issues.push(name+' 날짜 또는 열 제목 확인');continue;}
  const day=d.y+'-'+pad(d.m)+'-'+pad(d.d),byVin=new Map(),aliases=new Map(),conflicted=new Set();
  let blank=0,duplicates=0,review=0;
  for(const address of Object.keys(sheet).filter(k=>/^B[1-9]\d*$/.test(k))){
   const n=Number(address.slice(1));if(n<=5)continue;
   const vin=val('B',n).toUpperCase(),position=val('G',n);let commission=val('D',n);
   if(!vin)continue;
   if(!vinPattern.test(vin)){if(position)issues.push(name+' '+n+'행 VIN 확인');continue;}
   if(!position){blank++;continue;}
   if(sheet['G'+n]?.t==='e'||position.length>120||!(/^[가-힣A-Z0-9() ]+-\d+-\d+$/i.test(position)||/^사무실\s*앞$/.test(position))){review++;issues.push(name+' '+n+'행 · 위치 확인 필요');continue;}
   if(commission&&!commissionKey(commission))issues.push(name+' '+n+'행 · 전체 VIN으로만 연결');
   commission=commissionKey(commission);
   const prev=byVin.get(vin);
   if(prev&&(prev.position!==position||prev.commission!==commission)){conflicted.add(vin);issues.push(name+' '+n+'행 VIN 중복·내용 다름');}
   if(commission&&aliases.has(commission)&&aliases.get(commission)!==vin){conflicted.add(vin);conflicted.add(aliases.get(commission));issues.push(name+' '+n+'행 출고번호 중복');}
   if(prev)duplicates++;
   byVin.set(vin,{vin,position,commission});if(commission)aliases.set(commission,vin);
  }
  days.push({day,rows:[...byVin.values()].filter(r=>!conflicted.has(r.vin)),blank,duplicates,review});
 }
 if(!days.length)throw Error('공통 양식의 차량위치 시트 또는 MBK 출고 리스트의 날짜 시트를 확인하세요.');
 return {days,issues};
}

function transportDate(cell,book,XLSX){
 if(typeof cell?.v==='number'){
  const d=XLSX.SSF.parse_date_code(cell.v,{date1904:!!book.Workbook?.WBProps?.date1904});
  if(!d)return '';
  return checkedDate(d.y,d.m,d.d);
 }
 const parts=/^(\d{4})[-./]\s*(\d{1,2})[-./]\s*(\d{1,2})\.?$/.exec(clean(cell?.v));
 return parts?checkedDate(+parts[1],+parts[2],+parts[3]):'';
}
function checkedDate(year,month,day){
 if(year<2000||year>2100)return '';
 const d=new Date(Date.UTC(year,month-1,day));
 return d.getUTCMonth()===month-1&&d.getUTCDate()===day?d.toISOString().slice(0,10):'';
}
function parseCommonYard(book,XLSX){
 const sheet=book.Sheets['차량위치'],issues=[],groups=new Map();
 const headers=['운송일','차대번호','차량위치'];
 if(!headers.every((label,i)=>clean(sheet['ABC'[i]+'1']?.v)===label))throw Error('차량위치 시트의 첫 세 열을 운송일, 차대번호, 차량위치 순서로 입력하세요.');
 const numbers=new Set();
 for(const address of Object.keys(sheet)){
  if(/^[ABC]\d+$/.test(address)&&sheet[address].v!=null)numbers.add(Number(address.slice(1)));
 }
 for(const n of [...numbers].sort((a,b)=>a-b)){
  if(n===1)continue;
  const cells=['A','B','C'].map(col=>sheet[col+n]);
  if(!cells.some(c=>clean(c?.v)||c?.f))continue;
  if(cells.some(c=>c?.f||c?.t==='e')){issues.push(n+'행 · 수식 대신 값을 입력하세요.');continue;}
  const day=transportDate(cells[0],book,XLSX),vin=clean(cells[1]?.v).toUpperCase(),position=clean(cells[2]?.v);
  if(!day||cells[1]?.t==='n'||!vinPattern.test(vin)){issues.push(n+'행 · 운송일과 차대번호 17자리 텍스트를 확인하세요.');continue;}
  if(!groups.has(day))groups.set(day,{day,entries:new Map(),conflicts:new Set(),blank:0,duplicates:0,review:0});
  const group=groups.get(day);
  if(!position){group.blank++;continue;}
  if(position.length>120||/[\u0000-\u001f\u007f]/.test(position)){group.review++;issues.push(n+'행 · 위치는 한 줄로 120자까지 입력하세요.');continue;}
  const old=group.entries.get(vin);
  if(old){
   group.duplicates++;
   if(old.position!==position&&!group.conflicts.has(vin)){
    group.conflicts.add(vin);group.review++;
    issues.push(day+' · '+old.line+'행과 '+n+'행의 위치가 다릅니다. '+vin+' 반영 보류');
   }
  }else group.entries.set(vin,{vin,position,line:n});
 }
 const days=Array.from(groups.values(),g=>({day:g.day,blank:g.blank,duplicates:g.duplicates,review:g.review,
  rows:[...g.entries.values()].filter(r=>!g.conflicts.has(r.vin)).map(({vin,position})=>({vin,position}))}));
 if(!days.length&&!issues.length)throw Error('차량위치 시트의 2행부터 위치를 입력하세요.');
 return {days,issues};
}
