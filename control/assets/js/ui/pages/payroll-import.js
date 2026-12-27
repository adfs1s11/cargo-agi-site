import {groups,months} from './profit-model.js';
import {units} from './profit-form.js';
import {payItems} from './expense-model.js';

export const departments=units.map((_,i)=>i).filter(i=>!groups[i]);
export const descendants=id=>groups[id]?groups[id].flatMap(descendants):[id];
export const modes=['인건비','인건비 + 퇴충금전입액','인건비 + 복리후생비','인건비 + 퇴충금전입액 + 복리후생비'];
export const keys=[...payItems,'평가가감급'];
const headers=keys.map(s=>s==='퇴직충당금'?'퇴충금':s.replaceAll(' ',''));
const compact=v=>String(v??'').normalize('NFKC').replace(/\s/g,'');
const normalize=v=>compact(v).replace(/_(\d+|T)$/i,'').replace(/^퇴직충당금$/,'퇴충금');
const sum=a=>a.reduce((n,v)=>n+v,0);
const col=c=>c<=26?String.fromCharCode(64+c):col(Math.floor((c-1)/26))+col((c-1)%26+1);
const checks=(test,msg)=>{if(!test)throw Error(msg);};
export const amount=v=>sum(v.slice(2));
// File amounts are department monthly totals. Headcount is informational.
export function readPayroll(wb,year){
 const sheets=wb.SheetNames.map(n=>wb.Sheets[n]).filter(s=>compact(s.A3?.v).startsWith('부서명')&&compact(s.B3?.v).startsWith('인원'));
 checks(sheets.length===1,'부서명·인원이 있는 인건비 집계 시트 한 개를 선택한 양식으로 준비하세요.');
 const s=sheets[0],years=String(s.A2?.v??'').match(/20\d{2}/g)||[];
 checks(years.length===1&&+years[0]===year,'A2 제목의 연도가 선택한 '+year+'년과 일치해야 합니다.');
 const groupsByMonth=[];
 for(let c=3;c<=240;c++){
  const h=compact(s[col(c)+'3']?.v);
  if(/^(0?[1-9]|1[0-2])월$/.test(h))groupsByMonth.push([parseInt(h,10),c]);
  if(/^(TOTAL|연간합계|합계|계)$/i.test(h)){groupsByMonth.push([13,c]);break;}
 }
 checks(groupsByMonth.length===13&&groupsByMonth.every(([m],i)=>m===i+1),'3행의 1~12월과 TOTAL 순서를 확인하세요.');
 const layout=groupsByMonth.map(([m,start],i)=>{
  const fields=new Map(),end=groupsByMonth[i+1]?.[1]??start+15;
  for(let c=start;c<end;c++){
   const label=normalize(s[col(c)+'4']?.v);
   if(m===13&&!label)break;
   const id=label==='합계'?13:headers.indexOf(label);
   checks(id>=0&&!fields.has(id),col(c)+'4 항목이 중복되거나 인식되지 않습니다.');
   fields.set(id,c);
   if(m===13&&id===13)break;
  }
  checks(payItems.every((_,i)=>fields.has(i))&&fields.has(13),(m===13?'TOTAL':m+'월')+' 필수 항목이 없습니다.');
  return fields;
 });
 function value(c,r,derived=false){
  const ref=col(c)+r,cell=s[ref];
  if(!cell||cell.v==null||cell.v===''){
   checks(!cell?.f||derived,ref+' 수식 결과가 없습니다. 엑셀에서 다시 계산 후 저장하세요.');return null;
  }
  checks(cell.t==='n'&&Number.isSafeInteger(cell.v)&&Math.abs(cell.v)<=1000000000000,ref+'에 원 단위 정수를 입력하세요.');
  return cell.v;
 }
 const rows=[];
 for(let r=5;r<=505;r++){
  const label=String(s['A'+r]?.v??'').trim(),id=compact(label);
  if(/^(총합계|합계|총계|계|TOTAL)$/i.test(id))break;
  if(/소계$/.test(id))continue;
  if(!label&&!layout.some(map=>[...map.values()].some(c=>s[col(c)+r]?.v!=null))&&!s['B'+r]?.v)continue;
  checks(r<505,'부서 행이 너무 많습니다. 부서별 집계만 사용하세요.');
  checks(label&&label.length<=80,r+'행 부서명을 확인하세요.');
  const values=[];
  for(const [i,map] of layout.slice(0,12).entries()){
   const vector=keys.map((_,j)=>map.has(j)?value(map.get(j),r):null);
   const check=value(map.get(13),r,true);
   if(vector.every(n=>n==null)){
    checks(check==null||check===0,r+'행 '+(i+1)+'월 합계만 입력됐습니다. 세부 금액을 입력하세요.');
    values.push(null);continue;
   }
   const a=vector.map(n=>n??0);
   checks(a.every((v,j)=>Math.abs(v)<=100000000000&&(j===12||v>=0))&&sum(a.slice(0,10))+a[12]>=0,r+'행 '+(i+1)+'월 금액 부호와 범위를 확인하세요.');
   checks(check==null||sum(a)===check,r+'행 '+(i+1)+'월 합계가 세부 금액과 다릅니다.');
   values.push(a);
  }
  const annual=layout[12];
  for(const [j,c] of annual){
   const n=value(c,r,true);
   const exact=sum(values.filter(Boolean).map(a=>j===13?sum(a):a[j]));
   checks(n==null||n===exact,col(c)+r+' 연간 합계와 월별 합산액이 다릅니다.');
  }
  if(!values.some(Boolean))continue;
  const count=value(2,r);
  checks(count==null||count>=0&&count<=100000,r+'행 인원은 0 이상의 정수로 입력하세요.');
  rows.push({r,label,count,values,unit:departments.find(k=>compact(units[k])===id)??-1});
 }
 checks(rows.length,'반영할 부서별 세부 금액이 없습니다.');
 return rows;
}
export function compose(rows,mode){
 checks(Number.isInteger(mode)&&modes[mode]!=null,'원장에서 대체할 비용 범위를 선택하세요.');
 const changes={};
 for(const row of rows){
  if(row.unit===-2)continue;
  checks(departments.includes(row.unit),row.r+'행의 손익 부서를 연결하거나 제외하세요.');
  row.values.forEach((v,i)=>{
   if(!v)return;
   const key=row.unit+':'+(i+1);
   checks(!changes[key],units[row.unit]+' '+(i+1)+'월의 연결이 중복됩니다.');
   changes[key]=[mode,row.count,...v];
  });
 }
 checks(Object.keys(changes).length,'선택한 부서가 없습니다.');
 return changes;
}
export function template(X,year){
 const rows=[[],[year+'년 운송사업부 부서별 인건비 계획 (월별 부서 합계 · 원)'],['부서명 (원가구분)','인원'],[null,null]];
 const merged=[];
 for(const m of [...months,13]){
  const start=rows[2].length;
  const h=[...headers.slice(0,10),...(m===9||m===13?['평가가감급']:[]),...headers.slice(10,12),'합계'];
  rows[2].push(m===13?'TOTAL':m+'월',...Array(h.length-1).fill(null));
  rows[3].push(...h.map(n=>n+'_'+(m===13?'T':m)));
  merged.push({s:{r:2,c:start},e:{r:2,c:start+h.length-1}});
 }
 for(const d of departments)rows.push([units[d]]);
 rows.push(['합계']);
 const ws=X.utils.aoa_to_sheet(rows),wb=X.utils.book_new();
 ws['!merges']=[{s:{r:1,c:0},e:{r:1,c:10}},...merged];
 ws['!cols']=rows[3].map((v,i)=>({wch:i===0?27:i===1?10:19}));
 X.utils.book_append_sheet(wb,ws,'부서별 인건비 집계');
 const guide=[['부서별 인건비 계획 작성 방법'],['1. 부서별 월 총액을 원 단위로 입력합니다. 인원은 참고값이며 금액에 곱하지 않습니다.'],['2. 월 세부 항목 전체를 비우면 기존 계획을 유지합니다. 0원 계획은 기본급에 0을 입력하세요.'],['3. 입력한 월의 빈 세부 항목은 0원으로 계산합니다. 합계와 TOTAL은 비워도 됩니다.'],['4. 평가가감급만 음수 입력이 가능합니다. 부서명과 3~4행의 항목은 유지하세요.'],['5. 명단이나 개인별 급여 내역은 입력하지 마세요. 판관비 대상 부서만 작성하세요.']];
 const notes=X.utils.aoa_to_sheet(guide);notes['!cols']=[{wch:110}];X.utils.book_append_sheet(wb,notes,'작성 안내');
 return wb;
}

// Subtract the corresponding ledger amounts once per affected department and month.
// The original ledger stays available as the comparison column.
export function replacement(items,unit,used,ledger){
 const changes={},rows=[],cache=new Map(),ids=descendants(unit);
 for(const [key,v] of Object.entries(items)){
  const [id,m]=key.split(':').map(Number);
  if(!ids.includes(id)||!used.includes(m))continue;
  if(!cache.has(id))cache.set(id,ledger(id));
  const lines=cache.get(id);
  const valid=a=>a&&[37,38,40,5,16,36].every(k=>Number.isFinite(a[k]));
  const actual=lines?.[m-1],data=valid(actual)?[actual]:(lines||[]).filter(valid);
  checks(data.length,units[id]+' 인건비 비교 원장을 먼저 확인하세요.');
  const prior=k=>sum(data.map(a=>a[k]))/data.length;
  const before=[prior(37),v[0]&1?prior(38):0,v[0]&2?prior(40):0];
  const after=[sum(v.slice(2,12))+v[14],v[13],v[12]];
  const change=changes[m]??=[0,0,0];
  after.forEach((n,i)=>change[i]+=n-before[i]);
  rows.push([units[id],m,v[1],modes[v[0]],...v.slice(2),amount(v),sum(before),amount(v)-sum(before)]);
 }
 return {changes,rows};
}
