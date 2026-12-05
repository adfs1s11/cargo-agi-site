const vinPattern=/^[A-HJ-NPR-Z0-9]{17}$/;
const clean=value=>String(value??'').trim();
export function yardMatch(index,row){
 const key=clean(row.vin).toUpperCase();
 return index.get(key)||(/^\d{9,10}$/.test(key)&&/벤츠|MBK|MERCEDES|BENZ/i.test([row.brand,row.customer].join(' '))?index.get('MBK:'+key):null);
}
export function yardIndex(rows){
 const map=new Map();
 for(const row of rows){map.set(row.vin,row);if(row.commission)map.set('MBK:'+row.commission,row);}
 return map;
}
export function parseYardWorkbook(book,XLSX){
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
   if(commission&&!/^\d{9,10}$/.test(commission)){issues.push(name+' '+n+'행 · 전체 VIN으로만 연결');commission='';}
   const prev=byVin.get(vin);
   if(prev&&(prev.position!==position||prev.commission!==commission)){conflicted.add(vin);issues.push(name+' '+n+'행 VIN 중복·내용 다름');}
   if(commission&&aliases.has(commission)&&aliases.get(commission)!==vin){conflicted.add(vin);conflicted.add(aliases.get(commission));issues.push(name+' '+n+'행 출고번호 중복');}
   if(prev)duplicates++;
   byVin.set(vin,{vin,position,commission});if(commission)aliases.set(commission,vin);
  }
  days.push({day,rows:[...byVin.values()].filter(r=>!conflicted.has(r.vin)),blank,duplicates,review});
 }
 if(!days.length)throw Error('날짜 시트와 VIN·Commission·구분-차량위치 열을 확인하세요.');
 return {days,issues};
}
