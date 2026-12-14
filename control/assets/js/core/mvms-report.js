import {commissionKey} from './mvms-sheet-rows.js';
import {transportBrand} from './transport-brands.js';
import {yardMatch} from './product-yard.js';
export {parseSheetRows} from './mvms-sheet-rows.js';
const clean = value => String(value ?? '').trim();
const vinPattern = /^[A-HJ-NPR-Z0-9]{17}$/;
const fields = {
  vin:'차대번호', commission:'Commission', day:'딜러도착일', approval:'출고승인일',
  release:'반출일', destination:'도착', tp:'T/P', zone:'구역', area:'지역', slot:'위치', number:'번호'
};
const optional = {driver:'기사명', truck:'운송차량번호'};
const dateFields = new Set(['day','approval','release']);
export function locationOf(row){
  const parts=['area','slot','number'].map(k=>clean(row?.[k]));
  return parts.every(Boolean)&&!parts.every(x=>/^0+$/.test(x))?parts.join(' / '):'';
}
export function sonaOrder(order){
  const brand=transportBrand(order);
  if(brand!=='기타')return brand==='MBK';
  return /벤츠|MBK|MERCEDES|BENZ/i.test([order.brand,order.customer].join(' '))||
    (!/테슬라|TESLA|지커|ZEEKR/i.test(order.brand||'')&&/SONA|소나/i.test(order.origin||''));
}
export function releaseStatus(row){
  if(typeof row?.release!=='string')return '출고 미확인';
  const d=clean(row.release);
  if(!d)return '미출고';
  return /^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d?'출고':'출고 미확인';
}
export function parseReport(bytes, lib, day) {
  const head = new TextDecoder().decode(bytes.slice(0,600));
  const html = /<html\b/i.test(head);
  const book = html ? lib.read(new TextDecoder('utf-8',{fatal:true}).decode(bytes),{type:'string',raw:true})
    : lib.read(bytes,{type:'array',cellDates:false});
  const sheet = book.Sheets[book.SheetNames[0]];
  const table = lib.utils.sheet_to_json(sheet,{header:1,defval:'',raw:false,dateNF:'yyyy-mm-dd'});
  const at = table.findIndex(line=>line.map(clean).includes('딜러도착일') && line.map(clean).includes('차대번호'));
  if(at<0)throw Error('운송사 출고 리포트의 열 제목을 찾지 못했습니다.');
  const headers = table[at].map(clean);
  for(const label of Object.values(fields))if(headers.filter(x=>x===label).length!==1)throw Error(label+' 열을 확인하세요.');
  const rows = [];
  for(let i=at+1;i<table.length;i++){
    const line=table[i];
    if(!line.some(v=>clean(v)))continue;
    const row={};
    for(const [key,label] of Object.entries({...fields,...optional})){
      const col=headers.indexOf(label);
      let value=col<0?'':clean(line[col]);
      if(dateFields.has(key)&&value){
        const cell=sheet[lib.utils.encode_cell({r:i,c:col})];
        if(cell?.t==='n'){
          const d=lib.SSF.parse_date_code(cell.v,{date1904:!!book.Workbook?.WBProps?.date1904});
          if(d)value=[d.y,String(d.m).padStart(2,'0'),String(d.d).padStart(2,'0')].join('-');
        }
        if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||Number.isNaN(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)
          throw Error((i+1)+'행 '+label+' 날짜를 확인하세요.');
      }
      row[key]=value;
    }
    row.vin=row.vin.toUpperCase();
    if(!vinPattern.test(row.vin)||(row.commission&&!commissionKey(row.commission)))throw Error((i+1)+'행 차대번호 또는 Commission을 확인하세요.');
    if(row.day!==day)throw Error('배차판에서 딜러도착일 '+(row.day||'미입력')+'에 해당하는 하루를 선택하고, 그 날짜 전체 보고서를 올리세요.');
    rows.push(row);
  }
  if(!rows.length||rows.length>3000)throw Error('하루 전체 차량 1~3,000대가 포함된 출고 리포트를 선택하세요.');
  return rows;
}

// SONA preserves a leading zero which numeric dispatch spreadsheets discard.
// Only the full 9/10-digit commission field participates in this normalization.
function reportKey(value){
  const number=commissionKey(value);
  return number?'COM:'+number:clean(value).toUpperCase();
}
function indexRows(rows){
  const index=new Map();
  for(const row of rows)for(const key of [row.vin,row.commission].filter(Boolean).map(reportKey)){
    if(!index.has(key))index.set(key,[]);
    index.get(key).push(row);
  }
  return index;
}
const compact=value=>clean(value).replace(/[\s/-]/g,'').toUpperCase();
const labels={...fields,...optional,model:'차종',status:'작업상태',dealerGroup:'딜러그룹',note:'출고요청비고'};
function differences(old,row){
  if(!old)return [];
  const value=(r,k)=>k==='commission'?reportKey(r[k]):r[k]||'';
  return Object.keys(labels).filter(k=>value(old,k)!==value(row,k)).map(k=>labels[k]+' '+(old[k]||'공란')+' → '+(row[k]||'공란'));
}
export function compareReport(orders,snapshot,nearby=[]){
  const current=snapshot?.rows||[], previous=snapshot?.previous||[];
  const index=indexRows(current),prior=indexRows(previous),other=indexRows(nearby);
  const used=new Set(), output=[],counts=new Map();
  const candidates=orders.map(order=>{
    const key=clean(order.vin).toUpperCase();
    const keys=[key,order.yardVin,order.commission].map(v=>clean(v).toUpperCase()).filter(x=>vinPattern.test(x)||commissionKey(x));
    const hits=Array.from(new Set(keys.flatMap(k=>index.get(reportKey(k))||[])));
    for(const row of hits)counts.set(row,(counts.get(row)||0)+1);
    return {order,keys,hits};
  });
  for(const {order,keys,hits} of candidates){
    hits.forEach(row=>used.add(row));
    const row=hits[0],notes=[];
    if(!row || hits.length!==1 || counts.get(row)!==1 || keys.some(k=>vinPattern.test(k)?k!==row.vin:row.commission&&commissionKey(k)!==commissionKey(row.commission))){
      const alternatives=Array.from(new Set(keys.flatMap(k=>other.get(reportKey(k))||[]).map(x=>x.day)));
      notes.push(row?'식별번호 중복·충돌':alternatives.length?'다른 딜러도착일 후보 '+alternatives.join(', '):'출고 원본 미확인');
      output.push({order,notes,conflict:!!row,category:'unknown',changes:[]});continue;
    }
    const plate=compact(order.vehicleNo);
    const tp=clean(row.tp);
    let truckCheck='원본 번호 없음';
    if(row.truck&&plate){
      truckCheck=compact(row.truck)===plate?'전체 번호 일치':'전체 번호 불일치';
      if(truckCheck.includes('불일치'))notes.push('배정 차량 불일치');
    }else if(/^\d{4}$/.test(tp)&&/\d{4}$/.test(plate)){
      truckCheck=plate.slice(-4)===tp?'T/P 끝 4자리 일치':'T/P 끝 4자리 차이';
      if(plate.slice(-4)!==tp)notes.push('배정 차량 확인');
    }else if(tp||row.truck)truckCheck='번호 대조 필요';
    let driverCheck='SONA 기사명 미제공';
    if(row.driver){
      driverCheck=order.driver?(compact(order.driver)===compact(row.driver)?'기사명 일치':'기사명 차이'):'배정 기사 미입력';
      if(driverCheck!=='기사명 일치')notes.push(driverCheck);
    }
    if(!row.release)notes.push('미출고');
    const changes=differences(prior.get(row.vin)?.[0],row);
    if(snapshot?.hasPrevious && !prior.has(row.vin))changes.push('보고서에 추가');
    output.push({order,row,notes,driverCheck,truckCheck,changes,category:notes.length?'attention':'matched'});
  }
  for(const row of current.filter(r=>!used.has(r))){
    const changes=differences(prior.get(row.vin)?.[0],row);
    if(snapshot.hasPrevious&&!prior.has(row.vin))changes.push('보고서에 추가');
    output.push({row,notes:['배차 미연결'],changes,category:'source'});
  }
  for(const row of previous.filter(r=>!index.has(r.vin)))
    output.push({old:row,notes:['최신 보고서에서 빠짐'],changes:['이전 보고서에만 있음'],category:'removed'});
  return output;
}
// Resolve against the whole day's active orders, never a filtered page. Do not
// write report values into the manual yard store or the dispatch spreadsheet.
export function sonaDay(day,orders,snapshot,index){
  const rows=(snapshot?.rows||[]).filter(r=>r.day===day);
  const report={...snapshot,rows};
  const stale=!!(report.source==='sheet'&&report.sync?.error);
  const linked=orders.filter(o=>o.date===day&&sonaOrder(o)).map(order=>{
    const yard=yardMatch(index,order)||index.get('MBK:'+commissionKey(order.vin));
    return {...order,yardVin:yard?.vin,yard};
  });
  const comparison=compareReport(linked,report,snapshot?.nearby);
  const byId=new Map(),seen=new Set(),duplicates=new Set();
  for(const r of rows){
    for(const k of [r.vin,commissionKey(r.commission)].filter(Boolean)){
      if(seen.has(k))duplicates.add(k);
      seen.add(k);
    }
  }
  for(const item of comparison){
    const {order,row}=item;
    if(!order)continue;
    const existing=order.yard||index.get(row?.vin);
    const number=commissionKey(row?.commission);
    const conflict=item.conflict||!!row&&(
      duplicates.has(row.vin)||duplicates.has(number)||
      (number&&index.has('MBK:'+number)&&index.get('MBK:'+number)?.vin!==row.vin)||
      (number&&existing?.commission&&commissionKey(existing.commission)!==number));
    const source=conflict?null:row;
    const automatic=locationOf(source);
    const useManual=existing?.source==='field'&&existing.position;
    const position=useManual||automatic||existing?.position||'';
    const origin=useManual?'직접 입력':automatic?(stale?'SONA 이전':'SONA'):existing?.position?'위치 엑셀':'';
    const vin=source?.vin||existing?.vin||clean(order.vin).toUpperCase();
    const commission=existing?.commission||source?.commission||commissionKey(order.vin)||null;
    const status=stale||conflict?'출고 미확인':releaseStatus(source);
    item.yard={vin,commission,position,origin,status,revision:existing?.revision||0,
      editable:!conflict&&vinPattern.test(vin),conflict,release:source?.release,automatic};
    if(conflict&&!item.conflict){
      item.category='unknown';
      item.notes.push('식별번호 중복·충돌');
    }
    byId.set(order.id,item.yard);
  }
  return {byId,report,linked,comparison,stale};
}
export function unreleasedVehicles(orders,snapshot){
  return vehiclesByRelease(snapshot,compareReport(orders,snapshot),'미출고');
}
export function vehiclesByRelease(snapshot,comparison,status){
  const byRow=new Map(comparison.filter(item=>item.row).map(item=>[item.row,item]));
  const byVin=new Map();
  for(const row of snapshot.rows||[]){
    if(!byVin.has(row.vin))byVin.set(row.vin,[]);
    byVin.get(row.vin).push(row);
  }
  const result=[];
  for(const records of byVin.values()){
    // A missing field or conflicting release date is not evidence of a pending release.
    if(!records.every(r=>releaseStatus(r)===status))continue;
    const row=records[0];
    if(records.length===1&&byRow.has(row))result.push(byRow.get(row));
    else result.push({row,notes:['배차 연결 확인 필요 · 식별번호 중복 또는 충돌'],changes:[],category:'unknown'});
  }
  // Unmatched source vehicles retain their source order after all linked dispatches.
  const rank=item=>item.order?.formationSlot?.rank??Number.MAX_SAFE_INTEGER;
  const turn=o=>Number(o?.turn)>0?Number(o.turn):Number.MAX_SAFE_INTEGER;
  return result.sort((a,b)=>Number(!a.order)-Number(!b.order)||rank(a)-rank(b)||
    Number(!a.order?.driver)-Number(!b.order?.driver)||
    clean(a.order?.driver).localeCompare(clean(b.order?.driver),'ko')||turn(a.order)-turn(b.order));
}
