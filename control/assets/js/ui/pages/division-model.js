import {units} from './profit-form.js';
import {groups,months,sum,sheet} from './profit-model.js';

export const ids=units.map((_,i)=>i);
export const leaves=ids.filter(i=>!groups[i]);
export const heads=['부서','월','매출액','직접운송비','매출원가','판관비 인건비','판관비','전표 매출','전표 직접운송비'];
export const journalHeads=['계정명','분개번호','차변원화','대변원화','승인년월','부서명','계정코드','적요','거래처명'];
const aliases=new Map([['렌터카(울산)','렌터카울산'],['GM평택쎈터','GM평택'],['보세운송(상용)','보세운송(상용트럭)']]);
const empty=x=>x==null||String(x).trim()==='';
function number(x,where){
 if(empty(x))return null;
 if(typeof x!=='number'&&!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(String(x).trim()))throw Error(where+' 숫자 형식을 확인하세요.');
 const n=Number(String(x).replaceAll(',',''));
 if(!Number.isFinite(n)||Math.abs(n)>Number.MAX_SAFE_INTEGER)throw Error(where+' 금액 범위를 확인하세요.');
 return n;
}
export function monthOf(x){
 // Google Sheets stores 2026.10 as the numeric value 2026.1.
 const t=String(x??'').trim().replace(/년\s*/,'-').replace(/월$/,'');
 const r=t.match(/^2026[.\-/]?(\d{1,2})$/);
 if(!r)return null;
 const m=t==='2026.1'?10:Number(r[1]);
 return months.includes(m)?m:null;
}
export function rollup(rows,id,m,n=7){
 if(!groups[id])return rows[[id,m]]||Array(n).fill(null);
 const children=groups[id].map(i=>rollup(rows,i,m,n));
 return Array.from({length:n},(_,j)=>sum(children.map(row=>row[j])));
}
export function period(rows,id,ms){
 const values=ms.map(m=>rollup(rows,id,m));
 return Array.from({length:7},(_,j)=>sum(values.map(r=>r[j])));
}
export function annual(rows,rates,id,ms){
 if(groups[id]){
  const children=groups[id].map(i=>annual(rows,rates,i,ms));
  return [0,1,2,3].map(j=>sum(children.map(x=>x[j])));
 }
 const [rev,,cost,pay,admin]=period(rows,id,ms);
 if(!ms.length||[rev,cost,pay,admin].some(x=>x==null))return [null,null,null,null];
 const [growth,margin,wages,other]=rates[id]||[0,0,0,0];
 const scale=12/ms.length;
 const sales=rev*scale*(1+growth);
 const gp=(rev-cost)*scale*(rev?1+growth:1)+sales*margin;
 const labor=pay*scale*(1+wages);
 return [sales,gp,labor,labor+(admin-pay)*scale*(1+other)];
}
export function fromBook(book){
 const rows={};
 for(const m of months){
  if(!Object.keys(book[2026]?.actual||{}).some(k=>+k.split(',')[1]===m))continue;
  for(const i of leaves){
   const x=sheet(book,2026,'actual',i,[m]);
   rows[[i,m]]=[x[5],x[22],x[16],x[37],x[36],null,null];
  }
 }
 return rows;
}
export function createImport(){
 const cached={},seen=new Map(),actual={},ref={},audit={},extra={},parties=new Map(),rates={},totals={},warnings=[],sources=[];
 let dup=0,other=0,partial=0,files=0,hasPlan=false;
 function journal(grid,name){
  const header=grid[0].map(x=>String(x??'').trim());
  const cols=journalHeads.map(x=>header.indexOf(x));
  if(cols.slice(1,7).includes(-1))throw Error(name+' 전표 필수 열 누락');
  let count=0,skipped=0;
  for(let j=1;j<grid.length;j++){
   const row=grid[j];
   if(!row||!row.some(x=>!empty(x)))continue;
   const [,id,d,c,ym,dep,code,memo,party]=cols.map(i=>row[i]);
   const loc=name+' '+(j+1)+'행';
   if([id,dep,code].some(empty)||empty(d)&&empty(c)&&/^(?:D\d+|F08530)$/.test(String(code).trim()))throw Error(loc+' 분개번호·부서·계정·금액 확인 필요');
   const m=monthOf(ym);
   if(!m)throw Error(loc+' 승인년월은 2026.01~2026.12로 입력하세요.');
   const debit=number(d,loc)??0,credit=number(c,loc)??0;
   const key=String(id).trim(), unit=String(dep).trim(),acct=String(code).trim();
   const signature=JSON.stringify([m,unit,acct,empty(d)?null:debit,empty(c)?null:credit,String(party??'').trim(),String(memo??'').trim()]);
   count++;
   if(seen.has(key)){
    if(seen.get(key)!==signature)throw Error(loc+' 같은 분개번호에 서로 다른 내용이 있습니다. 원장을 확인하세요.');
    dup++;skipped++;continue;
   }
   seen.set(key,signature);
   const stat=audit[m]??=[0,0,0,0,0];
   stat[0]++;stat[1]+=debit;stat[2]+=credit;
   const sale=/^D\d+$/.test(acct);
   if(!sale&&acct!=='F08530')continue;
   stat[sale?3:4]++;
   const amount=sale?credit-debit:debit-credit;
   const i=units.indexOf(aliases.get(unit)||unit);
   const common=unit==='경기지사'&&!sale&&String(memo).includes('수입차');
   if(common){
    const group=extra[m]??=[0,0];group[0]++;group[1]+=amount;
   }else if(leaves.includes(i)){
    const v=ref[[i,m]]??=[null,null];
    const idx=sale?0:1;v[idx]=(v[idx]??0)+amount;
   }else other++;
   if(common||[2,3,4,6].includes(i)){
    const label=common?'경기지사 미배부':unit,customer=String(party||'거래처 미기재');
    const k=JSON.stringify([label,m,customer]);
    if(!parties.has(k))parties.set(k,[label,m,customer,0,0,0]);
    const p=parties.get(k);p[3]++;p[sale?4:5]+=amount;
   }
  }
  if(count>=65535)warnings.push(name+' '+count.toLocaleString('ko-KR')+'행 · 이전 엑셀 한도 또는 잔여 행 확인');
  if(count)sources.push([name,count,skipped]);
 }
 function monthly(grid){
  if(!heads.slice(0,7).every((v,i)=>grid[0]?.[i]===v))throw Error('월별실적26 열 순서를 확인하세요.');
  for(const row of grid.slice(1)){
   if(!row||row.slice(2,9).every(empty))continue;
   const i=units.indexOf(row[0]),m=+row[1],key=[i,m];
   if(i<0||!months.includes(m))throw Error('월별실적26 부서명 또는 월 확인 필요');
   const loc=row[0]+' '+m+'월';
   const vals=Array.from({length:7},(_,k)=>number(row[k+2],loc));
   if(groups[i]){totals[key]=vals;continue;}
   if(actual[key])throw Error(loc+' 손익 자료가 중복되었습니다.');
   if(vals.slice(0,5).some(x=>x==null)&&vals.slice(0,5).some(x=>x!=null))partial++;
   actual[key]=vals;
  }
 }
 function plan(grid){
  for(const row of grid.slice(1)){
   const i=units.indexOf(row[0]);if(!leaves.includes(i))continue;
   const vals=[1,2,3,4].map(j=>number(row[j],row[0])??0);
   if(vals.some((v,j)=>j!==1&&v< -1))throw Error('증감률은 -100% 이상으로 입력하세요.');
   rates[i]=vals;hasPlan=true;
  }
 }
 function add(X,wb,name){
  const read=s=>X.utils.sheet_to_json(wb.Sheets[s],{header:1,raw:true,blankrows:true,defval:null});
  const before=Object.keys(actual).length+sources.length;
  const sheets=Object.keys(wb.Sheets).filter(s=>wb.Sheets[s]);
  if(sheets.includes('월별실적26'))monthly(read('월별실적26'));
  if(sheets.includes('사업계획27'))plan(read('사업계획27'));
  if(units.every(s=>sheets.includes(s))){
   if(!String(wb.Sheets[units[37]].A1?.v).includes('2026'))throw Error('2026년 손익표를 사용하세요.');
   const grid=[heads];
   for(const unit of units){
    const s=wb.Sheets[unit];
    for(const m of months){
     const col=String.fromCharCode(66+m);
     if(s[col+'4']?.v!==m+'월')throw Error(unit+' 월 열을 확인하세요.');
     grid.push([unit,m,...[5,22,16,37,36].map(r=>s[col+r]?.v)]);
    }
   }
   if(grid.filter(r=>r[1]===12).every(r=>r.slice(2).every(x=>empty(x)||x===0))){
    warnings.push('손익표 12월이 모두 0이라 미집계로 제외했습니다.');
    monthly(grid.filter(r=>r[1]!==12));
   }else monthly(grid);
  }
  if(sheets.includes('분개검증26')){
   for(const row of read('분개검증26').slice(1,13)){
    const m=+row[0];if(!months.includes(m))continue;
    cached[m]=[1,2,3,5,4,6,7].map(k=>number(row[k],'분개검증26')??0);
   }
  }
  if(!seen.size&&sheets.includes('수입차대조26')){
   for(const row of read('수입차대조26').slice(1,13)){
    const m=+String(row[0]).replace('월','');if(months.includes(m)&&!empty(row[7]))extra[m]=[number(row[6],'지사 미배부 건수'),number(row[7],'지사 미배부액')];
   }
  }
  let fallback=[];
  for(const s of sheets){
   const ws=wb.Sheets[s];
   if(!ws['!ref'])continue;
   const first=X.utils.sheet_to_json(ws,{header:1,range:'A1:AZ1',blankrows:true})[0]||[];
   if(!first.includes('분개번호')||!first.includes('계정코드'))continue;
   const grid=read(s);
   if(!seen.size&&grid.slice(1).some(r=>r.some(x=>!empty(x))))for(const k of Object.keys(extra))delete extra[k];
   journal(grid,sheets.length===1?name:s);
  }
  if(sheets.includes('수입차거래처26')&&!seen.size)fallback=read('수입차거래처26').slice(1);
  if(fallback.length)parsed.parties=fallback;
  if(before===Object.keys(actual).length+sources.length)throw Error(name+'에서 유효한 전표 또는 월별실적26을 찾지 못했습니다.');
  files++;
 }
 function finish(){
  if(!files)throw Error('파일을 선택하세요.');
  if(partial)warnings.push('일부 손익 항목이 비어 있는 부서·월 '+partial+'개 · 입력분만 표시');
  if(other)warnings.push('부서 미대응 또는 사업부 밖 매출·운송비 '+other+'건은 부서 집계에서 제외');
  let unique=seen.size;
  if(!unique&&Object.keys(cached).length){
   for(const [m,stat] of Object.entries(cached)){
    audit[m]=stat.slice(0,5);unique+=stat[0];dup+=stat[5]+stat[6];
   }
   parsed.cached=true;
  }
  if(unique){
   for(const m of months){
    if(!audit[m])continue;
    if(Math.abs(audit[m][1]-audit[m][2])>0.01)warnings.push(m+'월 차변·대변 차이 확인 필요');
    if(audit[m][4]<Math.max(...Object.values(audit).map(x=>x[4]))/2)warnings.push(m+'월 전사 직접운송비 '+audit[m][4]+'건 · 반영 범위 확인');
   }
  }
  if(seen.size){
   for(const key of Object.keys(ref)){
    const v=actual[key]??=Array(7).fill(null);v[5]=ref[key][0];v[6]=ref[key][1];
   }
   for(const k of Object.keys(actual))if(!ref[k])actual[k].splice(5,2,null,null);
   parsed.parties=[...parties.values()];
  }
  let mismatch=0;
  for(const [key,vals] of Object.entries(totals)){
   const [i,m]=key.split(',').map(Number);
   const compare=rollup(actual,i,m);
   if(vals.slice(0,5).some((v,j)=>v!=null&&(compare[j]==null||Math.abs(compare[j]-v)>1)))mismatch++;
  }
  if(mismatch)warnings.push('입력 합계와 세부 합산 불일치 '+mismatch+'개 · 세부 합산 우선');
  return {...parsed,actual,rates,hasPlan,audit,extra,warnings,sources,unique,dup,hasActual:Object.values(actual).some(r=>r.slice(0,5).some(v=>v!=null))};
 }
 const parsed={parties:[]};
 return {add,finish};
}
