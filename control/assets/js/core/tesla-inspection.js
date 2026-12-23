const clean=v=>String(v??'').trim();
const dayKey=(y,m,d)=>{
 const t=new Date(Date.UTC(y,m-1,d));
 if(y<2020||y>2100||t.getUTCMonth()!==m-1||t.getUTCDate()!==d)throw Error('검수일과 출고일을 확인하세요.');
 return t.toISOString().slice(0,10);
};
export function inspectionSheets(book,reference){
 const year=Number(reference.slice(0,4));
 return book.SheetNames.flatMap(name=>{
  const sh=book.Sheets[name];
  if(clean(sh.E3?.v)!=='차대번호'||!['Yard','Line','Cell'].every((k,i)=>clean(sh['BCD'[i]+4]?.v)===k))return [];
  const dates=['검수일','출고일'].map((label,i)=>{
   const s=clean(sh['G'+(i+1)]?.v);
   return s.startsWith(label)&&s.match(/(?:(\d{4})년\s*)?(\d{1,2})월\s*(\d{1,2})일/);
  });
  if(!dates.every(Boolean))return [];
  const [a,b]=dates;
  const y=a[1]?+a[1]:year+Math.round((+reference.slice(5,7)-Number(a[2]))/12);
  const inspect=dayKey(y,+a[2],+a[3]),day=dayKey(+b[1]||y+Number(+b[2]<+a[2]),+b[2],+b[3]);
  if(day<inspect||Date.parse(day)-Date.parse(inspect)>14*86400000)return [];
  return [{name,inspect,day}];
 });
}
export function inspectionRows(sheet,daily=false){
 const ids=new Set(),rows=[],errors=[];
 const numbers=[...new Set(Object.keys(sheet).filter(k=>/^[B-G]\d+$/.test(k)).map(k=>+k.slice(1)).filter(n=>n>=5))].sort((a,b)=>a-b);
 for(const line of numbers){
  const cells=[...'BCDEFG'].map(c=>sheet[c+line]);
  const [yard,zone,cell,id,short,actual]=cells.map(c=>clean(c?.v));
  if(!id&&!short&&!actual&&!yard&&!Number(zone)&&!Number(cell))continue;
  const vin=id.toUpperCase();
  const planned=[yard,zone==='0'?'':zone,cell==='0'?'':cell].filter(Boolean).join(' / ');
  if(!/^(LRW|7G2|5YJ|7SA|XP7)[A-HJ-NPR-Z0-9]{14}$/.test(vin)||short&&short.toUpperCase()!==vin.slice(-7)||cells.some(c=>c?.t==='e')||cells[3]?.f||planned.length>80||actual.length>120){
   errors.push(line+'행 차대번호 또는 위치 확인');continue;
  }
  if(ids.has(vin)){errors.push(line+'행 차대번호 중복');continue;}
  ids.add(vin);rows.push({vin,planned,hint:actual,...(daily?{place:[yard,zone==='0'?'':zone,cell==='0'?'':cell]}:{})});
 }
 if(errors.length)throw Error(errors.slice(0,daily?20:3).join(' · ')+' (총 '+errors.length+'건). 원본 확인 후 다시 선택하세요.');
 if(!rows.length||rows.length>2000)throw Error('시트당 검수 차량 1~2,000대를 확인하세요.');
 return rows;
}
