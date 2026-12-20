import {readNT} from './reader.js';
const day=v=>typeof v==='number'&&v>36525&&v<73050?new Date(Math.floor(v-25569)*864e5).toISOString().slice(0,10):'';
export function collect(){
 const months=new Map(),files=[],excluded={},numbers=new Map(),seen=new Set();
 const skip=k=>{excluded[k]=(excluded[k]||0)+1};
 function add(bytes,X){
  const total=[0,0,0,0],seq=files.length,info={rows:0,amount:0,kept:0};let footer=false;
  readNT(bytes,X,(r,i)=>{
   if(footer)throw Error('합계 이후 행을 확인하세요.');
   if(r[0]==='계'){
    footer=true;info.check=total.map((v,j)=>v-Number(r[j+8]));return;
   }
   for(let j=0;j<4;j++){if(r[j+8]!==''&&!Number.isSafeInteger(r[j+8]))throw Error(i+'행 금액 형식 확인');total[j]+=Number(r[j+8])}
   info.rows++;info.amount+=Number(r[9]);
   if(r[15]!=='Y'||r[39]!=='청구')return skip('마감 미확정');
   const date=day(r[16]),month=date.slice(0,7),delivery=day(r[1]);
   if(!date)return skip('매출일 없음');
   if(r[14]!=='Y')return skip('정산 미확정');
   const [qty,amount,tax,gross]=r.slice(8,12);
   if(![qty,amount,tax,gross].every(Number.isSafeInteger)||qty<=0||amount<0||tax<0||amount+tax!==gross)return skip('금액·수량 확인');
   const code=String(r[28]),name=String(r[2]),no=String(r[40]).replace(/[ -]/g,'');
   if(!name||!code||!delivery)return skip('거래처·하차일 확인');
   const sig=JSON.stringify([code,delivery,r[5],r[6],r[7],r[4],qty,amount,date]);
   if(seq&&seen.has(sig))throw Error('파일 간 중복 가능성이 있습니다. 기간이 겹치는 파일을 다시 확인하세요.');
   if(!seq)seen.add(sig);
   const number=/^\d{10}$/.test(no)?no:'';
   const key=JSON.stringify([code,name,number,String(r[6]),String(r[7]),String(r[4]),qty,amount,tax]);
   if(!months.has(month))months.set(month,new Map());
   const m=months.get(month);let a=m.get(key);
   if(!a){a=[...JSON.parse(key),0,delivery,delivery,seq+1,i];m.set(key,a)}
   a[9]++;if(delivery<a[10])a[10]=delivery;if(delivery>a[11])a[11]=delivery;
   info.kept++;
   if(!numbers.has(code))numbers.set(code,new Set());if(number)numbers.get(code).add(number);
  });
  if(!footer)throw Error('합계 행이 없습니다.');
  files.push(info);
 }
 return {add,files,excluded,numbers,months};
}
