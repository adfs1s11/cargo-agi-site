import {units} from './profit-form.js';
import {detail,groups,sheet,sum,months} from './profit-model.js';

export const journalLabel='전표 기준 · 본사 인건비·공통비 배부 전';
export function selectedYear(params){
 const year=Number(params?.get('year'));
 return Number.isInteger(year)&&year>=2020&&year<=2050?year:2026;
}
const departments=new Map(Object.entries({
 "GW10": ["사업지원팀",0],
 "IC30": ["경기(화성)",2],
 "IC40": ["경기(평택)",3],
 "IC70": ["경기(테슬라)",4],
 "IC50": ["경기(김포)",6],
 "IC60": ["경기(서산)",9],
 "OCI0": ["OCI운송팀",10],
 "RW20": ["렌터카(울산)",11],
 "RW30": ["렌터카(여주)",12],
 "SY10": ["KG(내수)",15],
 "SY20": ["KG(수출)",16],
 "WS20": ["보세운송(상용)",20],
 "BC50": ["보세운송(컨테)",21],
 "WS30": ["보세운송(부산)",23],
 "FW20": ["포워딩부산",24],
 "GM10": ["GM창원(운송)",29],
 "GM11": ["GM창원(VDC)",30],
 "GM20": ["GM평택쎈터",32],
 "IC00": ["경기지사",19],
 "GW20": ["경기지사(지원)",19],
 "SY00": ["KG지사",18],
 "WS10": ["보세운송",28],
 "RW10": ["렌터카운송",14]
}));
const rows=new Map(Object.entries({
 "8": "D05000",
 "9": "D05010",
 "10": "D05015",
 "11": "D05020",
 "12": "D04500",
 "13": "D05040",
 "18": "F01040 F01055 F01060 F01070",
 "19": "F01505",
 "21": "F10510 F10506",
 "22": "F08530",
 "23": "F10520",
 "24": "F10550 F10565",
 "25": "F05006 F08535",
 "26": "F04006",
 "27": "F09010 F09011",
 "28": "F05510",
 "29": "F02580 F02585 F02590 F02595 F02600",
 "30": "F06501 F06506 F06511 F06516",
 "37": "F01000 F01005 F01010 F01020 F01025 F01033 F01035",
 "38": "F01500",
 "40": "F02500 F02505 F02510 F02525 F02530 F02535 F02545 F02550 F02560",
 "41": "F03000 F03005 F03010",
 "42": "F03500 F03505 F03515 F03530",
 "43": "F04000 F04005 F04010",
 "44": "F04500 F04505 F04510 F04515 F04520 F04525 F04540",
 "45": "F05005 F05010 F05015",
 "46": "F05500",
 "47": "F06000 F06005 F06015 F06020 F06030",
 "48": "F06500 F06505 F06510 F06515",
 "49": "F07010",
 "50": "F07500",
 "51": "F08000 F08005",
 "52": "F09000 F09005 F09015",
 "53": "F10005",
 "54": "F10515 F10525 F10530 F10540",
 "55": "F10505",
 "56": "F08500 F09500 F09510 F11505 F12500"
}).flatMap(([r,codes])=>codes.split(' ').map(code=>[code,+r])));
const fields=['분개번호','차변원화','대변원화','승인년월','승인번호','부서코드','부서명','계정코드','적요','거래처명'];
const text=v=>String(v??'').trim();
function monthKey(value){
 const s=typeof value==='number'&&value<10000?value.toFixed(2):text(value);
 const m=s.match(/^(\d{4})[.\/-]?(0?[1-9]|1[012])$/);
 return m&&+m[1]>=2020&&+m[1]<=2050?m[1]+'-'+m[2].padStart(2,'0'):null;
}
function money(v,loc){
 const s=text(v);
 if(!s)return 0;
 if(!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s)||!Number.isSafeInteger(Number(s.replaceAll(',',''))))throw Error(loc+' 원화 금액 확인 필요');
 return Number(s.replaceAll(',',''));
}
export function journalJob(){
 const seen=new Map(),monthsByKey=new Map(),vouchers=new Map();
 let dup=0;
 function add(X,wb,name){
  let count=0;
  for(const tab of wb.SheetNames){
   const grid=X.utils.sheet_to_json(wb.Sheets[tab],{header:1,raw:true,blankrows:true,defval:null});
   const head=(grid[0]||[]).map(text);
   if(!head.includes('분개번호'))continue;
   const cols=fields.map(k=>head.indexOf(k));
   if(cols.includes(-1))throw Error(name+' · '+tab+' · '+fields[cols.indexOf(-1)]+' 열이 없습니다.');
   if(grid.length===65536||grid.length===65535)throw Error(name+' · 엑셀 행 제한 가능성 · 기간을 나눠 다시 내려받으세요.');
   for(let i=1;i<grid.length;i++){
    const row=grid[i];
    if(!row.some(v=>text(v)))continue;
    const loc=name+' · '+tab+' '+(i+1)+'행';
    // Some legacy exports overflow the memo into the currency column.
    const shifted=cols[3]===13&&cols[7]===17&&head[8]==='통화'&&!monthKey(row[13])&&monthKey(row[14])&&row[9]==='KRW'&&/^\d{4}\.\d\d\.\d\d$/.test(row[13])&&/^[A-Z]\d{5}$/.test(row[18]);
    if(shifted){row[7]=text(row[7])+text(row[8]);row.splice(8,1);}
    const [id,d,c,ym,no,code,dept,acct,memo,party]=cols.map(j=>row[j]);
    const key=monthKey(ym),num=text(acct),dep=text(dept),dc=text(code);
    if(!key||!text(id)||!text(no)||!dc||!dep||!/^[A-Z]\d{5}$/.test(num))throw Error(loc+' 승인년월·분개번호·승인번호·부서·계정 확인 필요');
    if(key.startsWith('2026-'))throw Error(loc+' 2026년 자료는 구글시트 또는 2026 브라우저 메뉴에서 반영하세요.');
    const db=money(d,loc),cr=money(c,loc),delta=db-cr;
    const k=key.slice(0,4)+'/'+text(id),sig=JSON.stringify([key,no,dc,dep,num,db,cr,text(party),text(memo)]);
    count++;
    if(seen.has(k)){
     if(seen.get(k)!==sig)throw Error(loc+' 같은 분개번호에 다른 내용이 있습니다.');
     dup++;continue;
    }
    seen.set(k,sig);
    const v=key+'/'+text(no);
    vouchers.set(v,(vouchers.get(v)||0)+delta);
    if(!monthsByKey.has(key))monthsByKey.set(key,{a:[0,0,0,0,0,0,0],t:new Map(),x:[0,0],c:new Map()});
    const {a,t,x,c:clients}=monthsByKey.get(key);
    a[0]++;a[1]+=db;a[2]+=cr;if(shifted)a[5]++;
    const sale=num[0]==='D',direct=num==='F08530';
    if(sale)a[3]++;if(direct)a[4]++;
    if(!/^[DFGH]/.test(num))continue;
    const mapping=departments.get(dc),byName=units.indexOf(dep);
    const unit=mapping?.[1]??byName;
    if(mapping&&![mapping[0],units[unit]].includes(dep))throw Error(loc+' '+dc+' 부서명 변경 확인 필요');
    if(!mapping&&(unit<0||groups[unit]||dep.includes('공란')))continue;
    const r=num[0]==='G'?66:num[0]==='H'?67:rows.get(num);
    if(!r)throw Error(loc+' 운송사업부 미분류 계정 '+num);
    const amount=sale||num[0]==='G'?-delta:delta;
    a[6]++;
    const pair=unit+','+r;
    if(!t.has(pair))t.set(pair,[unit,r,0]);
    t.get(pair)[2]+=amount;
    if(!sale&&!direct)continue;
    const common=dc==='IC00'&&direct&&text(memo).includes('수입차');
    if(common){x[0]++;x[1]+=amount;}
    if(common||[2,3,4,6].includes(unit)){
     const label=common?'경기지사 미배부':units[unit],customer=text(party)||'거래처 미기재';
     const client=label+'/'+customer;
     if(!clients.has(client))clients.set(client,[label,+key.slice(5),customer,0,0,0]);
     const entry=clients.get(client);
     entry[3]++;entry[sale?4:5]+=amount;
    }
   }
  }
  if(!count)throw Error(name+' · 전사 전표 원본과 첫 행의 열 이름을 확인하세요.');
 }
 function finish(){
  const patch={};
  for(const [key,balance] of vouchers)if(balance)throw Error(key.slice(0,7)+' 승인번호별 차대 불일치 · 분할 파일을 모두 선택하세요.');
  for(const key of [...monthsByKey.keys()].sort()){
   const {a,t,x,c}=monthsByKey.get(key);
   if(a[1]!==a[2]||!a.every(Number.isSafeInteger)||!a[6]||!a[3]||!a[4])throw Error(key+' 차대 합계 또는 운송 실적 누락 확인 필요');
   patch[key]={a,x,t:[...t.values()].sort((a,b)=>a[0]-b[0]||a[1]-b[1]),c:[...c.keys()].sort().map(k=>c.get(k))};
  }
  if(!seen.size)throw Error('전표가 없습니다.');
  return {patch,dup};
 }
 return {add,finish};
}
export const statementLabel='운송사업부 손익실적 집계표 기준';
function statementLedger(statement){
 const ledger={},ids=new Set();
 for(const [id,rows] of statement){
  if(!Number.isInteger(id)||!units[id]||groups[id]||ids.has(id)||rows.length!==12)throw Error('손익표 부서·기간 오류');
  ids.add(id);
  for(const m of months){
   const line=rows[m-1];
   if(line.length!==detail.length||!line.every(Number.isSafeInteger))throw Error('손익표 세부 금액 오류');
   detail.forEach((r,j)=>{ledger[[id,m,r]]=line[j];});
  }
 }
 if(!ids.size)throw Error('빈 손익 집계표입니다.');
 return ledger;
}
export function unpack(data,y,statement){
 const reported=statement?statementLedger(statement):null;
 const ledger={},audit={},extra={},parties=[],actual={},warnings=[];
 let unique=0;
 for(const m of months){
  const entry=data[y+'-'+String(m).padStart(2,'0')];
  if(!entry)continue;
  const {a,x,t,c}=entry;
  audit[m]=a;extra[m]=x;unique+=a[0];
  if(c)parties.push(...c);
  if(a[5])warnings.push(m+'월 적요 열 밀림 '+a[5]+'건 보정 · 차대 일치');
  // Direct branch postings belong to their subtotal only, never to a child team.
  const key=(i,r)=>groups[i]?['delta',m,i,r]:[i,m,r];
  for(const i of new Set(t.map(row=>row[0])))for(const r of detail)ledger[key(i,r)]=0;
  for(const [i,r,n] of t)ledger[key(i,r)]=n;
  if(c)units.forEach((_,i)=>{
   const v=sheet({[y]:{actual:ledger}},y,'actual',i,[m]);
   const a=reported?sheet({[y]:{actual:reported}},y,'actual',i,[m]):v;
   actual[[i,m]]=[a[5],a[22],a[16],a[37],a[36],v[5],v[22]];
  });
 }
 if(reported&&Object.keys(audit).length!==12)throw Error('손익표와 대조할 월별 전표가 부족합니다.');
 return unique?{ledger:reported||ledger,journalLedger:ledger,statement:!!reported,audit,extra,parties,actual,warnings,unique,dup:0,journal:true}:null;
}
export const journalLine=(data,id,ms)=>Array.from({length:7},(_,j)=>sum(ms.map(m=>data.actual[[id,m]]?.[j])));

// The server returns the newest statement as the default. A choice only affects the current report.
export function actualOptions(result,year){
 const current=result.statements?.[year],prior=result.previousStatements?.[year];
 const options={};
 if(current){
  if(prior){
   options.finance=['재무팀 손익표',current];
   options.previous=['기존 손익표',prior];
  }else options.statement=[statementLabel,current];
 }
 options.journal=['전표 (배부 전)',null];
 const keys=Object.keys(options);
 const get=preferred=>keys.includes(preferred)?preferred:keys[0];
 return {
  select(el,preferred){
   el.replaceChildren(...keys.map(k=>new Option(options[k][0]+(k===keys[0]?' · 기본':''),k)));
   el.value=get(preferred);
   el.hidden=keys.length<2;
  },
  read(preferred){
   const basis=get(preferred),[label,items]=options[basis];
   const parsed=unpack(result.data,year,items);
   return parsed&&{...parsed,basis,sourceLabel:items?label:journalLabel};
  },
  multiple:keys.length>1
 };
}
