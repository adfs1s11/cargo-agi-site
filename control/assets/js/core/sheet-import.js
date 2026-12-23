import {transportCount,unitsOf} from "./quantity.js";
import {loadRegionMappings} from './destination-regions-store.js';
import {createDispatchLedger,assignedDriver,dispatchMemo,providerOnly} from './dispatch-metrics.js';
import { transportKey } from './dispatch-identity.js';
import {sameSheetTransport,sheetMatchIndex,classifySheetTransport,coreDifferences,vinKey} from './sheet-match-policy.js';
import * as db from './db.js';
import { uid, norm, normalizePlate } from './utils.js';
import { reloadStores, invalidateDispatch } from './data.js';
import { validDate } from './schedule.js';

// Full writable stores used by commitSheetRows, the review and the work-date update.
import {indexDispatchDrivers} from './dispatch-metrics.js';
export const sheetImportStores=['dispatch','imports','closings','assignments','settlements','drivers','equipment','settings'];

export function spreadsheetId(value) {
  const text=String(value || '').trim();
  if(/^[A-Za-z0-9_-]{20,}$/.test(text))return text;
  const match=text.match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]+)(?:\/|$)/);
  if (!match) throw Error('① SOURCE_SPREADSHEET_ID 행의 값을 복사하거나 원본 배차판 주소(docs.google.com/spreadsheets/d/…)를 입력하세요. 프로젝트 설정 주소·스크립트 ID·라이브러리 URL·웹 앱 URL은 이 칸에 넣지 않습니다.');
  return match[1];
}
export function validatePeriod(from,to) {
  if(!validDate(from)||!validDate(to)||from>to)throw Error('불러올 시작일과 종료일을 확인하세요.');
  if(from.slice(0,4)!==to.slice(0,4)||(Date.parse(to)-Date.parse(from))/86400000>30)throw Error('같은 연도 안에서 최대 31일을 선택하세요.');
}
export function tabDate(name,year) {
  const m=String(name).match(/^(\d{2})(\d{2})$/), full=String(name).match(/^(20\d{2})[-.]?(\d{2})[-.]?(\d{2})$/);
  const date=full?`${full[1]}-${full[2]}-${full[3]}`:m?`${year}-${m[1]}-${m[2]}`:'';
  return validDate(date)?date:'';
}
export async function sourceCall(config, action, payload={}) {
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(config.url || ''))throw Error('읽기 전용 Apps Script 웹앱 /exec URL을 입력하세요.');
  if(String(config.token || '').length<32)throw Error('연결 토큰은 32자 이상이어야 합니다.');
  const ctrl=new AbortController(), timer=setTimeout(()=>ctrl.abort(),45000);
  try {
    const response=await fetch(config.url,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({token:config.token,action,payload}),signal:ctrl.signal,redirect:'follow',cache:'no-store'});
    if(!response.ok)throw Error('연결 응답 오류 ('+response.status+')');
    let data;try{data=await response.json();}catch{throw Error('연결 주소·배포 권한·읽기 전용 코드 버전을 확인하세요.');}
    if(!data.ok)throw Error(data.error || '원본 조회 실패');
    return data.data;
  }catch(e){if(e.name==='AbortError')throw Error('조회 시간이 초과되었습니다. 기간을 줄여 다시 시도하세요.');throw e;}finally{clearTimeout(timer);}
}
const COLS={customer:'거래처',date:'출발시간',origin:'출발지',destination:'도착지',vin:'차대번호',color:'색상',position:'위치',model:'차종',driver:'운전자',count:'댓수',turn:'회전',code:'코드',note:'비고',sourceClaim:'청구',sourceHabul:'하불',unloadName:'하차담당자',customerName:'고객',vehicleNo:'차량번호',driverPhone:'기사연락처'};
const text=v=>String(v ?? '').trim();
const canonical=row=>JSON.stringify(['date','arrivalDate','customer','origin','destination','vin','model','driver','vehicleNo','count','turn','color','position','code','note','sourceClaim','sourceHabul','unloadName','unloadPhone','customerName','customerPhone','driverPhone'].map(k=>row[k] ?? ''));
const identity=transportKey;
export const sheetRecordIdentity=identity;
async function digest(value){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(x=>x.toString(16).padStart(2,'0')).join('');}

// Keep this rule identical in the automatic reader and staff preview.
function dispatchNoteTiming(note,destination,day){
  const place=text(destination).normalize('NFKC').replace(/제\s+주/g,'제주');
  const island=/(?:^|[^가-힣]|신|구)(?:제주(?!문)|서귀포)|제주(?:특별자치도|도|시|항|전시장|센터)$|서귀포시/.test(place)&&!/(?:제주|서귀포)(?:도|항)?\s*(?:경유|발(?:송)?\s*[→>])/.test(place);
  const compact=note.replace(/\s/g,'');
  const stop=/취소|연기|이월|보류|미출고|(?:익일|다음날|내일)(?:로)?(?:변경|조정|이동)|(?:일자|날짜|일정|배송일|운송일|도착일|배차일|출고일|출발일)(?:변경|수정|조정|이동)|변경(?:일자|날짜|일정)/.test(compact);
  const relative=/익일|다음날|내일/.test(compact);
  // Strip only complete clock ranges and quantities. Keep dates before a clock.
  const body=note
    .replace(/(?<![\d./-])(?:[01]?\d|2[0-3])(?::[0-5]\d|시(?:\s*[0-5]?\d분)?)?\s*[-~–—]\s*(?:[01]?\d|2[0-3])(?::[0-5]\d|시(?!간))/g,' ')
    .replace(/(?<![\d./-])\d+\s*(?:시간|분\s*단위|일\s*간)/g,' ')
    .replace(/(?<!\d)0\d{1,2}[-. ]\d{3,4}[-. ]\d{4}(?!\d)/g,' ');
  let voyage=false;
  const pattern=/(?<!\d)(?:(20\d\d)\s*[./년-]\s*)?(?:(\d{1,2})\s*[./월-]\s*)?(\d{1,2})(일|(?!\d))/g;
  for(const match of body.matchAll(pattern)){
    const [,y,m,d,unit]=match;
    if((!m&&unit!=='일')||+d<1||+d>31||(m&&(+m<1||+m>12)))continue;
    if((!y||+y===+day.slice(0,4))&&(!m||+m===+day.slice(5,7))&&+d===+day.slice(-2))continue;
    const tail=body.slice(match.index+match[0].length);
    // A previous trip cited as damage history is not a new delivery date.
    const prior=(y?+y:+day.slice(0,4))*10000+(m?+m:+day.slice(5,7))*100+(+d)<Number(day.replaceAll('-',''));
    if(prior&&m&&/^\s*[가-힣]{2,5}\s*운송\s+[^0-9\n]{0,45}(?:까짐|찢김|손상|파손|데미지|스크래치)/.test(tail))continue;
    if(!island||/^\s*(?:로|으로)?\s*(?:변경|조정|이동|수정)/.test(tail))return {hold:true};
    voyage=true;
  }
  return {hold:stop||(!island&&relative),voyage:island&&(voyage||relative)};
}
// A relay needs two distinct source lines and one unambiguous handover.
function markSheetLegs(rows,batches){
 const normalize=v=>String(v??'').trim().replace(/\s/g,'').toUpperCase();
 const group=new Map(),raw=new Map();
 for(const batch of batches){
  const vi=batch.headers.findIndex(h=>String(h).trim()==='차대번호');
  if(vi<0)continue;
  for(const line of batch.rows){
   const key=batch.sheetId+'|'+normalize(line.values[vi]);
   raw.set(key,(raw.get(key)||0)+1);
  }
 }
 for(const r of rows){
  const key=r.sourceSheetId+'|'+normalize(r.vin);
  if(raw.get(key)!==2)continue;
  if(!group.has(key))group.set(key,[]);
  group.get(key).push(r);
 }
 const known=s=>s.length>=2&&!/^(미정|공란|미입력|없음|확인|UNKNOWN|[-.0]+)$/.test(s);
 function connects(a,b){
  const [start,end,via,finish]=[a.origin,a.destination,b.origin,b.destination].map(normalize);
  if(![start,end,via,finish].every(known)||new Set([start,via,finish]).size!==3)return false;
  if(end===via)return true;
  const memo=normalize(a.note);
  if(end!==finish||via.length<3||!memo.startsWith(via))return false;
  return /^(?:경유|환적|인계)?(?:[-:·/](?:경유|환적|인계|[0-9,]+만?원))?$/.test(memo.slice(via.length));
 }
 for(const list of group.values()){
  if(list.length!==2)continue;
  const [a,b]=list;
  if(!/^[A-HJ-NPR-Z0-9]{17}$/.test(normalize(a.vin))||a.date!==b.date||
    a.sourceRowNumber===b.sourceRowNumber||normalize(a.model)!==normalize(b.model)||
    list.some(r=>r.status!=='normal'||!r.customer||r.count!==1||r.sourceQuantity?.basis!=='explicit'||
     /취소|연기|보류|미출고|이월|변경요청|경유\s*(?:안함|없음)/.test(r.note||'')))continue;
  const ab=connects(a,b),ba=connects(b,a);
  if(ab===ba)continue;
  const [first,last]=ab?[a,b]:[b,a];
  for(const [i,r] of [first,last].entries()){
   r.sheetLeg=i+1;r.sheetVia=last.origin;r.sheetOriginalDestination=r.destination;
   // Keep the original memo in the source snapshot; never copy amounts to a driver-facing remark.
   r.note=String(r.note||'').replace(/[-:·/ ]*\d[\d,]*\s*만?\s*원/g,'').trim();
  }
  first.destination=last.origin;
 }
}

export async function reviewSheetRows(batches,{from,to,spreadsheetId:sourceId,existing=[],assignments=[],drivers=[],allowProtectedEmpty=false,excelFile='',closedOrders=new Map(),onProgress}) {
  await loadRegionMappings({force:true});
  validatePeriod(from,to);
  const candidates=[],held=[],outside=[],warnings=[],supportRows=[];let reviewed=0;
  let scanned=0;
  const totalRows=batches.reduce((sum,b)=>sum+(b.rows?.length||0),0);
  const references=new Map();
  const tabKey=b=>JSON.stringify([b.sheetId,b.title]);
  for(const b of batches){
    const headers=(b.headers||[]).map(text),columns=['거래처','출발지','도착지','차대번호'].map(label=>headers.indexOf(label));
    if(columns.some(i=>i<0))continue;
    const key=tabKey(b),vins=references.get(key)||new Set();
    for(const {values:v} of b.rows||[])if(v&&columns.every(i=>text(v[i])))vins.add(vinKey({vin:v[columns[3]]}));
    references.set(key,vins);
  }
  for(const batch of batches){
    const headers=(batch.headers || []).map(text), map={};
    for(const [key,label] of Object.entries(COLS)){const positions=headers.flatMap((h,i)=>h===label?[i]:[]);if(positions.length===1)map[key]=positions[0];}
    const arrivalColumns=headers.flatMap((h,i)=>['도착일자','도착일','배송도착일자','배송일자'].includes(h)?[i]:[]);
    if(arrivalColumns.length>1){held.push({sheet:batch.title,row:1,reason:'도착일자 열이 여러 개입니다. 사용할 열을 확인하세요.'});continue;}
    if(arrivalColumns.length===1)map.arrivalDate=arrivalColumns[0];
    const phones=headers.flatMap((h,i)=>h==='연락처'?[i]:[]);
    if(phones.length===2){map.unloadPhone=phones[0];map.customerPhone=phones[1];}
    const missing=['customer','origin','destination','vin'].filter(k=>map[k]===undefined);
    if(missing.length){held.push({sheet:batch.title,row:1,reason:'필수 열 누락·중복: '+missing.map(k=>COLS[k]).join(', ')});continue;}
    const transportVins=references.get(tabKey(batch))||new Set();
    for(const item of batch.rows || []){
      if(onProgress&&scanned++%250===0)onProgress('운송 행 확인',scanned-1,totalRows);
      const values=item.values || [];if(!values.some(v=>text(v)))continue;
      const row=Object.fromEntries(Object.keys(map).map(k=>[k,text(values[map[k]])]));
      if(row.vin&&values.every((value,i)=>i===map.vin||!text(value))&&transportVins.has(vinKey(row)))continue;
      const costSupport=[row.vin,row.model,row.driver].some(v=>text(v)==='지원');
      if(!costSupport&&!row.vin && !(row.customer && row.destination))continue;
      if(/^(합계|소계|총계|계)$/.test(row.customer)||/^(합계|소계|총계)$/.test(row.destination))continue;
      reviewed++;
      const fail=reason=>held.push({sheet:batch.title,row:item.rowNumber,reason});
      const tabWorkdate=tabDate(batch.title,from.slice(0,4)),originalDate=text(row.date);
      const dateMatch=originalDate.match(/^(20\d{2})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})\.?(?:\s|T|$)/);
      let date=dateMatch?`${dateMatch[1]}-${dateMatch[2].padStart(2,'0')}-${dateMatch[3].padStart(2,'0')}`:'';
      const dateInferred=!dateMatch;
      if(!excelFile){
        // The tab is the scheduled delivery day. Departure dates remain evidence only.
        if(!validDate(tabWorkdate)){fail('도착일 탭 확인 필요');continue;}
        const note=text(row.note).normalize('NFKC');
        const rebooked=/^[*※]?기존에취소되었으나,?차량재배정건$/.test(note.replace(/\s/g,''));
        const timing=dispatchNoteTiming(note,row.destination,tabWorkdate);
        if(!rebooked&&(timing.hold||/연기|보류|이월/.test(row.driver)||/취소|연기|이월|일자\s*변경/.test(originalDate))){
          fail(/취소/.test(note+originalDate)?'취소 표기 · 운송 여부 확인':'일자 변경·보류 표기 · 도착일 확인');continue;
        }
        if(timing.voyage&&!costSupport&&row.driver!=='취소')warnings.push({sheet:batch.title,row:item.rowNumber,reason:'제주 선적·항해 일정 참고 · '+tabWorkdate+' 탭 기준',type:'jejuVoyage'});
        if(dateMatch&&date!==tabWorkdate && !costSupport && row.driver!=='취소'){
          warnings.push({sheet:batch.title,row:item.rowNumber,reason:'출발일 '+date+' · 도착일 탭 '+tabWorkdate+' 기준',type:'departureDiff'});
        }else if(!dateMatch && /\d+[월일./-]|20\d{2}/.test(originalDate)){
          warnings.push({sheet:batch.title,row:item.rowNumber,reason:'출발시간 형식 확인 · 도착일 탭 기준',type:'departureDiff'});
        }
        date=tabWorkdate;
      } else if(dateInferred){
        // A dated tab supplies the workday when this column contains a time or a work memo.
        // Another explicit/partial day or an invalid numeric date must never be silently reassigned.
        if(/20\d{2}|\d{1,2}\s*월|\d{1,2}\s*일|\d{1,2}\s*[/.-]\s*\d{1,2}|^\d{4,}$/.test(originalDate)){fail('운송일 형식 또는 다른 일자 언급 확인 필요');continue;}
        date=tabWorkdate;
      }
      if(!validDate(date)){fail('운송일 또는 일자 탭 확인 필요');continue;}
      if(date<from||date>to){outside.push({sheet:batch.title,row:item.rowNumber,date,reason:'선택 기간 밖의 명시된 운송일'});continue;}
      if(tabWorkdate!==date){fail('행 운송일과 일자 탭이 다릅니다 ('+date+')');continue;}
      if(costSupport){
        const quantity=text(row.count).replaceAll(',','');
        const count=/^[1-9]\d*$/.test(quantity)&&Number.isSafeInteger(Number(quantity))?Number(quantity):null;
        supportRows.push({sheet:batch.title,row:item.rowNumber,date,count});
        continue;
      }
      if(!row.customer||!row.origin||!row.destination||!row.vin){fail('거래처·출발지·도착지·차대번호 확인 필요');continue;}
      const originalCount=text(row.count);
      const inferred=!originalCount&&/^(?:[A-Z0-9]{4,30}|[A-HJ-NPR-Z0-9]{17}-(?:[2-9]|[1-9]\d+)|(?:LRW|5YJ|7SA|XP7|7G2)[A-HJ-NPR-Z0-9]{14}-1)$/.test(text(row.vin).replace(/\s/g,'').toUpperCase())&&!!identity({...row,date});
      const {units,issue}=transportCount(row.count);
      if(issue&&!inferred){fail(issue);continue;}
      const amount=inferred?1:units;
      if(inferred)warnings.push({sheet:batch.title,row:item.rowNumber,reason:'배차 유지 · 원본 대수 공란 · 정산 전 확인 필요',type:'singleVin'});
      let turn=text(row.turn).replaceAll(',','');
      if(turn && (!/^\d+$/.test(turn)||Number(turn)<=0)){row.sourceTurn=turn;warnings.push({sheet:batch.title,row:item.rowNumber,reason:'회전 원문 보존 · 숫자 회전 미적용'});turn='';}
      const arrivalRaw=text(row.arrivalDate);row.sourceArrivalDate=arrivalRaw;row.arrivalDate='';
      if(arrivalRaw){const m=arrivalRaw.match(/^(20\d{2})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})\.?(?:\s|T|$)/);const short=arrivalRaw.match(/^(\d{1,2})\s*[-./]\s*(\d{1,2})\.?$/);row.arrivalDate=m?m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'):short?date.slice(0,4)+'-'+short[1].padStart(2,'0')+'-'+short[2].padStart(2,'0'):'';if(!validDate(row.arrivalDate)){fail('도착일자 형식 확인 필요: YYYY-MM-DD');continue;}}
      if(!excelFile&&row.arrivalDate&&row.arrivalDate!==tabWorkdate){fail('도착일과 탭 날짜가 다릅니다 · 일정 확인');continue;}
      row.sourceWorkdate={raw:originalDate,basis:excelFile&&!dateInferred?'explicit':'dateTab',tabDate:tabWorkdate};row.sourceQuantity={raw:originalCount,basis:inferred?'singleVin':'explicit'};row.date=date;row.departTime=originalDate.match(/(?:T|\s)([0-2]\d:[0-5]\d)/)?.[1] || '';
      row.count=Number(amount);row.turn=turn?Number(turn):'';row.vehicleNo=normalizePlate(row.vehicleNo);
      row.vin=text(row.vin).toUpperCase(); // Keep short/numeric identifiers exactly; never pad or guess a full VIN.
      if(/[Ee][+-]\d/.test(row.vin)){fail('지수 표기 차대번호는 원문 확인 필요');continue;}
      row.status=({취소:'cancelled',미출고:'notshipped',지원:'support'})[row.driver] || 'normal';
      if(row.status!=='normal')row.driver='';
      if(!identity(row)){fail('유효한 차대번호와 운송 구간 확인 필요');continue;}
      if(excelFile&&/^(지원|미배차|취소|미출고|미정|미입력|없음|확인필요|[?—–-]+)$/i.test(row.vin)){fail('차대번호 대신 상태·메모가 입력되어 있습니다');continue;}
      if(dateInferred)warnings.push({sheet:batch.title,row:item.rowNumber,reason:'일자 탭 날짜 적용 · 출발시간 원문 보존',type:'dateTab'});
      const snapshot=canonical(row), fingerprint=await digest(snapshot);
      if(!excelFile && row.status==='normal'){
        const label=text(row.driver).replace(/\s/g,''), contact=text(row.driverPhone).replace(/\s/g,'');
        const marker=contact==='셀프배차' && ((label==='셀프' && (!row.vehicleNo || row.vehicleNo==='가배12차3456')) || (label==='한카' && (!row.vehicleNo || row.vehicleNo==='남서12울3456')))
          ? (label==='한카'?'한국카캐리어':'셀프')
          : contact==='배차진행중' && /^\d{1,2}$/.test(label) && (!row.vehicleNo || row.vehicleNo==='케이'+label.padStart(2,label)+'쥐3456') ? '배차진행중 '+label : '';
        if(marker){
          row.sourceAssignmentMarker=marker;
          row.driver=row.driverPhone=row.vehicleNo=row.turn='';
        }
      }
      // Keep the raw fingerprint stable, but never populate vehicle locations from dispatch tabs.
      delete row.position;
      const candidate={...row,restoreProtectedEmpty:allowProtectedEmpty===true,sourceRecordType:'googleSheet',sourceSpreadsheetId:sourceId,sourceSheetId:batch.sheetId,sourceSheetTitle:batch.title,sourceRowNumber:item.rowNumber,sourceFingerprint:fingerprint,sourceSnapshot:snapshot,sourceAmounts:{claim:row.sourceClaim,habul:row.sourceHabul,taxBasis:'exclusive',confirmed:false},taxBasis:'exclusive',sourceFile:`Google Sheets ${sourceId} / ${batch.title}`,tab:batch.title,rowNumber:item.rowNumber,dedupeKey:`gs:${sourceId}:${fingerprint}`};
      if(excelFile){
        candidate.sourceRecordType='historicalExcel';
        candidate.sourceFile=excelFile;
        candidate.tab=batch.originalTitle||batch.title;
        candidate.sourceSheetTitle=candidate.tab;
        delete candidate.sourceSpreadsheetId;
        candidate.dedupeKey='xlsx:'+fingerprint;
      }
      if(row.vin.length!==17)warnings.push({sheet:batch.title,row:item.rowNumber,reason:'축약·비표준 차대번호 원문 보존'});
      candidates.push(candidate);
    }
  }

  const sourceRejected=held.length;let sourceConflicts=0;
  const fresh=[],duplicates=[],updates=[],lookup=sheetMatchIndex(existing),sourceIndex=sheetMatchIndex(),sourceUnique=[];
  if(!excelFile)markSheetLegs(candidates,batches);
  const allSource=sheetMatchIndex(candidates),contradictory=new Set();
  for(const row of candidates){
    const matches=allSource.matches(row);
    const differs=old=>Number(old.count)!==Number(row.count)||(old.status||'normal')!==(row.status||'normal')||
      norm(old.driver)!==norm(row.driver)||normalizePlate(old.vehicleNo)!==normalizePlate(row.vehicleNo)||
      (old.driverPhone && row.driverPhone && norm(old.driverPhone)!==norm(row.driverPhone))||
      (Number(old.turn)>0&&Number(row.turn)>0&&Number(old.turn)!==Number(row.turn));
    if(matches.some(differs))for(const r of matches)contradictory.add(r);
  }
  const ordered=[...candidates].sort((a,b)=>(Number(!!b.model)+Number(!!b.arrivalDate))-(Number(!!a.model)+Number(!!a.arrivalDate)));
  let compared=0;
  for(const row of ordered){
    if(onProgress&&compared++%250===0){onProgress('기존 배차와 대조',compared-1,ordered.length);await new Promise(resolve=>setTimeout(resolve,0));}
    if(excelFile&&(allSource.byVin.get(vinKey(row))||[]).some(other=>other.date===row.date&&!sameSheetTransport(other,row))){sourceConflicts++;held.push({sheet:row.tab,row:row.rowNumber,vin:row.vin,reason:'원본 내 같은 날·차대번호에 서로 다른 구간 또는 운송 정보가 있습니다'});continue;}
    if(contradictory.has(row)){sourceConflicts++;held.push({sheet:row.tab,row:row.rowNumber,reason:'원본 내 동일 운송의 대수·상태·기사·차량 중 서로 다른 값이 있습니다'});continue;}
    const inSource=classifySheetTransport(row,sourceIndex);
    if(inSource.kind==='conflict'){sourceConflicts++;held.push({sheet:row.tab,row:row.rowNumber,reason:'원본 내 반복 운송의 대수·상태·핵심 정보 확인 필요'});continue;}
    if(inSource.kind==='duplicate'){duplicates.push({...row,importDisposition:'sourceDuplicate',importReason:'원본 내 중복 · 불러오지 않음'});continue;}
    sourceIndex.add(row);sourceUnique.push(row);
    const decision=excelFile?classifyHistorical(row,lookup):classifyImport(row,lookup);
    if(!excelFile&&(row.sheetLeg||(lookup.byVin.get(vinKey(row))||[]).some(o=>o.date===row.date&&o.sheetLeg))&&
       !(row.sheetLeg&&decision.kind==='duplicate'&&decision.matches.length===1&&decision.matches[0].sheetLeg===row.sheetLeg)){
      held.push({sheet:row.tab,row:row.rowNumber,vin:row.vin,reason:'경유 2구간 · 오늘/내일 서버 갱신에서 두 구간을 함께 대조합니다'});continue;
    }
    if(!excelFile && row.status==='cancelled' && decision.kind==='new'){
      held.push({sheet:row.tab,row:row.rowNumber,vin:row.vin,reason:'취소 표시 · 신규 운송 제외'});continue;
    }
    if(decision.kind==='conflict'){held.push({sheet:row.tab,row:row.rowNumber,reason:decision.reason});continue;}
    if(decision.kind==='update'){
      const previous=decision.matches[0];
      const label=r=>({cancelled:'취소',notshipped:'미출고',support:'지원'})[r.status]||r.driver||'미배차';
      const rotation=Number(row.turn)>0&&Number(previous.turn)!==Number(row.turn)?' · 회전 '+(previous.turn||'미입력')+' → '+row.turn:'';
      updates.push({...row,importDisposition:'registeredUpdate',expectedAssignment:assignmentVersion(previous),importReason:label(previous)+' → '+label(row)+rotation});
      continue;
    }
    if(decision.kind==='duplicate'){duplicates.push({...row,importDisposition:'registered',matchedRecordIds:decision.matches.map(r=>r.id),importReason:'등록된 건 · 핵심 내용 동일 · 중복 제외'});continue;}
    const related=(lookup.byVin.get(vinKey(row))||[]).filter(old=>old.date===row.date);
    const relatedChanges=related.map(old=>({recordId:old.id,changes:coreDifferences(old,row)})).filter(x=>x.changes.length).sort((a,b)=>a.changes.length-b.changes.length);
    const change=relatedChanges[0];
    if(excelFile)row.id='dsp_xl_'+await digest(identity(row));
    fresh.push({...row,importDisposition:change?'coreChanged':'new',relatedRecordId:change?.recordId||'',...(change?{relatedCount:related.length}:{}),coreChanges:change?.changes||[],importReason:change?'최종 시트 대조 · '+change.changes.map(c=>c.label).join('·'):'신규 운송'});
  }
  const sourceIdentities=sourceUnique.map(identity);
  const summarize=(rows,withPlans=false)=>{const m=createDispatchLedger(rows.map((r,i)=>({...r,id:r.id||'source_'+i})),withPlans?{assignments,drivers}:{}).summary;return {rawRecords:m.rawRecords,units:m.units,assigned:m.assignedUnits,pending:m.pendingUnits,heldRecords:m.heldRecords,excludedRecords:m.excludedRecords,duplicateRecords:m.duplicateRecords,manualPending:m.manualPendingUnits,modifiedPending:m.modifiedPendingUnits};};
  const sourceStats=summarize(sourceUnique);sourceStats.heldRecords+=sourceRejected+sourceConflicts;sourceStats.duplicateRecords+=duplicates.filter(r=>r.importDisposition==='sourceDuplicate').length;
  sourceStats.supportUnits=supportRows.reduce((sum,r)=>sum+(r.count??0),0);
  sourceStats.supportRows=supportRows.length;
  sourceStats.supportUnspecified=supportRows.filter(r=>r.count===null).length;
  const sourceSnapshot={source:sourceStats,stored:summarize(existing.filter(r=>r.date>=from&&r.date<=to),true)};
  return {sourceSnapshot,rows:fresh,updates,duplicates,held,outside,warnings,reviewed,sourceIdentities,inferredDates:candidates.filter(r=>r.sourceWorkdate.basis==='dateTab').length,inferredCounts:candidates.filter(r=>r.sourceQuantity.basis==='singleVin').length};
}
function classifyHistorical(row,lookup){
  const result=classifySheetTransport(row,lookup);
  if(result.kind==='duplicate'){
    const differs=result.matches.some(old=>norm(old.driver)!==norm(row.driver)||
      (row.vehicleNo&&normalizePlate(old.vehicleNo)!==normalizePlate(row.vehicleNo))||
      (row.turn&&Number(old.turn||0)!==Number(row.turn))||
      (row.driverPhone&&String(old.driverPhone||'').replace(/[^0-9]/g,'')!==String(row.driverPhone).replace(/[^0-9]/g,'')));
    if(differs)return {...result,kind:'conflict',reason:'기존 운송과 배정 정보가 달라 원본 대조 필요'};
  }
  if(result.kind==='new'&&(lookup.byVin.get(vinKey(row))||[]).some(old=>old.date===row.date)){
    return {...result,kind:'conflict',reason:'같은 날·차대번호의 등록 운송과 구간·거래처·차종이 다릅니다'};
  }
  return result;
}
function fromSameTab(existing,incoming){
  return !!existing.sourceSpreadsheetId&&existing.sourceSpreadsheetId===incoming.sourceSpreadsheetId&&
    String(existing.sourceSheetId??'')!==''&&String(existing.sourceSheetId)===String(incoming.sourceSheetId);
}
function classifyImport(row,lookup){
  const result=classifySheetTransport(row,lookup,assignmentRefresh);
  if(result.kind==='conflict'&&result.matches.length===1&&assignmentRefresh(result.matches[0],row))return {...result,kind:'update'};
  if(result.kind==='duplicate'&&result.matches.some(old=>fromSameTab(old,row)&&norm(old.driver)!==norm(row.driver)&&
    (assignedDriver(old)||assignedDriver(row)||dispatchMemo(row.driver)))){
    return {...result,kind:'conflict',reason:'같은 운송의 기사 또는 배차 상태가 원본과 다릅니다. 수동 수정·확정 편성과 원본을 확인하세요.'};
  }
  return result;
}
const assignmentVersion=r=>JSON.stringify([r.id,r.updatedAt,r.status,r.driver,r.driverId,r.vehicleNo,r.driverPhone,r.turn,r.confirmedPlanId,r.manualAssignmentClearedAt]);
export function assignmentRefresh(existing,incoming){
  const restore=incoming.restoreProtectedEmpty===true&&!String(existing.driver||'').trim();
  if(!sameSheetTransport(existing,incoming)||existing.manualAssignmentClearedAt&&!restore)return null;
  if(existing.status&&existing.status!=='normal')return null;
  if(existing.updatedAt&&existing.updatedAt!==existing.sourceAssignmentRefreshedAt&&!restore)return null;
  if(norm(existing.customer)!==norm(incoming.customer)||!unitsOf(incoming)||unitsOf(existing)!==unitsOf(incoming))return null;
  const driver=String(incoming.driver||'').trim(),old=String(existing.driver||'').trim();
  const exactSource=fromSameTab(existing,incoming)&&transportKey(existing)===transportKey(incoming)&&!existing.confirmedPlanId&&!existing.manualAssignmentClearedAt;
  const exception=['cancelled','notshipped','support'].includes(incoming.status);
  const identified=assignedDriver(incoming)&&/^0\d{8,10}$/.test(String(incoming.driverPhone||'').replace(/[-.\s()]/g,''))&&!!normalizePlate(incoming.vehicleNo);
  const provider=providerOnly(incoming)&&['셀프배차','배차진행중',''].includes(norm(incoming.driverPhone));
  const samePerson=identified&&norm(old)===norm(driver);
  const contactChanged=samePerson&&(normalizePlate(existing.vehicleNo)!==normalizePlate(incoming.vehicleNo)||String(existing.driverPhone||'').replace(/\D/g,'')!==String(incoming.driverPhone||'').replace(/\D/g,''));
  if(exactSource&&(exception||contactChanged||(identified||provider)&&norm(old)!==norm(driver))){
    const next={driver:exception?'':driver,vehicleNo:exception||provider?'':incoming.vehicleNo,driverPhone:exception||provider?'':incoming.driverPhone,driverId:samePerson&&normalizePlate(existing.vehicleNo)===normalizePlate(incoming.vehicleNo)?existing.driverId||'':'',status:incoming.status||'normal'};
    if(!exception&&Number(incoming.turn)>0)next.turn=Number(incoming.turn);
    return Object.fromEntries(Object.entries(next).filter(([key,value])=>(existing[key]??'')!==value));
  }
  if(incoming.status&&incoming.status!=='normal')return null;
  const changed=norm(driver)!==norm(old);
  const temporaryDriver=/^\d+$/.test(old.normalize('NFKC'))||!!dispatchMemo(old);
  const placeholderUpdate=fromSameTab(existing,incoming)&&changed&&temporaryDriver&&!existing.driverId&&!existing.confirmedPlanId;
  if(!assignedDriver(incoming)&&!(placeholderUpdate&&dispatchMemo(driver)))return null;
  if(old&&changed&&!placeholderUpdate)return null;
  if(existing.vehicleNo&&incoming.vehicleNo&&normalizePlate(existing.vehicleNo)!==normalizePlate(incoming.vehicleNo))return null;
  const changes={};
  if(changed){changes.driver=driver;if(existing.driverId)changes.driverId='';}
  if(restore&&existing.manualAssignmentClearedAt)changes.manualAssignmentClearedAt=null;
  for(const field of ['vehicleNo','driverPhone'])if(!String(existing[field]||'').trim()&&String(incoming[field]||'').trim())changes[field]=incoming[field];
  if(Number(incoming.turn)>0&&Number(existing.turn)!==Number(incoming.turn)&&(!Number(existing.turn)||exactSource&&identified&&norm(old)===norm(driver)))changes.turn=Number(incoming.turn);
  return Object.keys(changes).length?changes:null;
}
function prepareSheet(rows,{from,to,title,sourceIdentities=[],reviewed=null,held=[],outside=[],inferredDates=0,inferredCounts=0,sourceSnapshot=null,sourceSpreadsheetId='',allowProtectedEmpty=false,excelFile='',closedOrders=new Map(),onProgress}){
  validatePeriod(from,to);
  const out={inserted:0,updated:0,duplicates:0,conflicts:0}, importId=uid('imp');
  const importRecord=()=>({id:importId,fileName:excelFile||`Google Sheets ${title} ${from}~${to}`,source:excelFile?'historicalExcel':'googleSheet',review:excelFile?{reviewed,held:held.length,outside:outside.length,inferredDates,inferredCounts}:{reviewed,held,outside,inferredDates,inferredCounts},sourceSnapshot,sourceSpreadsheetId:rows[0]?.sourceSpreadsheetId||sourceSpreadsheetId,checkedFrom:from,checkedTo:to,sourceFiles:[...new Set(rows.map(r=>r.sourceFile))],sheets:[...new Set(rows.map(r=>r.tab))],totalRows:rows.length,inserted:out.inserted,updated:out.updated,dates:[...new Set([...rows.map(r=>r.date),from,to])],importedAt:new Date().toISOString()});
  function plan(values){
      const changeset=[];
      const lookup=sheetMatchIndex(values.dispatch);
      const identify=indexDispatchDrivers(values.drivers,values.equipment);
      const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
      for(const row of rows){
        // A different route for the same vehicle may be a correction or a separate trip.
        if(!excelFile&&(row.sheetLeg||(lookup.byVin.get(vinKey(row))||[]).some(o=>o.date===row.date&&o.sheetLeg))){out.conflicts++;continue;}
        if(!excelFile && (row.importDisposition==='coreChanged' || (row.importDisposition==='new' &&
          (lookup.byVin.get(vinKey(row))||[]).some(old=>old.date===row.date&&coreDifferences(old,row).length)))){
          out.conflicts++;continue;
        }
        if(row.restoreProtectedEmpty&&!allowProtectedEmpty){throw Error('빈 배정 복원 옵션을 다시 확인하세요.');}
        if(!row.sourceFingerprint||row.date<from||row.date>to){throw Error('미리보기와 저장 대상 날짜가 일치하지 않습니다. 다시 조회하세요.');}
        if(values.closings.some(c=>c.status==='closed'&&c.month===row.date.slice(0,7))){throw Error('마감된 월의 배차는 불러올 수 없습니다. 정산 담당자에게 확인하세요.');}
        if(excelFile&&(row.sourceRecordType!=='historicalExcel'||row.sourceFile!==excelFile||row.importDisposition!=='new'||!/^dsp_xl_[a-f0-9]{64}$/.test(row.id))){
          throw Error('엑셀 신규 운송을 다시 대조하세요.');
        }
        const result=excelFile?classifyHistorical(row,lookup):classifyImport(row,lookup),decision=result.kind;
        if(row.importDisposition==='registeredUpdate'&&decision==='new'||row.importDisposition!=='registeredUpdate'&&decision==='update'){out.conflicts++;continue;}
        if(decision==='duplicate'){out.duplicates++;continue;}if(decision==='conflict'||decision==='sourceConflict'){out.conflicts++;continue;}
        if(decision==='update'){
          const matches=result.matches,previous=matches[0];
          if(matches.length!==1||closedOrders.has(previous.id)||row.expectedAssignment!==assignmentVersion(previous)||values.assignments.some(p=>p.status==='confirmed'&&(p.orderIds||[]).includes(previous.id))||values.settlements.some(s=>s.orderId===previous.id&&['confirmed','closed'].includes(s.status))){out.conflicts++;continue;}
          const changes=assignmentRefresh(previous,row);if(!changes){out.conflicts++;continue;}
          if(row.date>=today&&!previous.driverId){const id=identify({...previous,...changes});if(id)changes.driverId=id;}
          const now=new Date().toISOString(),saved={...previous,...changes,updatedAt:now,sourceAssignmentRefreshedAt:now,...(row.restoreProtectedEmpty&&!String(previous.driver||'').trim()?{sourceAssignmentRestoreReviewedAt:now}:{}),sourceAssignmentReference:{spreadsheetId:row.sourceSpreadsheetId,sheetId:row.sourceSheetId,sheetTitle:row.tab,row:row.rowNumber,fingerprint:row.sourceFingerprint},sourceAssignmentHistory:[...(previous.sourceAssignmentHistory||[]),{at:now,before:Object.fromEntries(Object.keys(changes).map(k=>[k,previous[k]??'']))}]};
          changeset.push({store:'dispatch',key:saved.id,before:previous,after:saved});lookup.add(saved);out.updated++;continue;
        }
        const cleanRow={...row};if(row.date>=today)cleanRow.driverId=identify(row)||'';delete cleanRow.restoreProtectedEmpty;const saved={...cleanRow,id:excelFile?row.id:uid('dsp'),sourceImportId:importId,createdAt:new Date().toISOString(),importedAt:new Date().toISOString()};
        changeset.push({store:'dispatch',key:saved.id,before:null,after:saved});lookup.add(saved);out.inserted++;
      }
      return changeset;
  }
  return {plan,importRecord,out};
}

export function planPeriodImport(rows,options,values){
  if(options.excelFile)throw Error('구글시트 전용 저장입니다.');
  const {plan,importRecord,out}=prepareSheet(rows,options);
  const changes=rows.length?plan(values):[];
  const record=importRecord();
  return {changes,record,out};
}
export async function commitSheetRows(rows,options){
  const {onProgress}=options;
  const {plan,importRecord,out}=prepareSheet(rows,options);
  if(!rows.length){
    await db.put('imports',importRecord());
    await reloadStores(['imports']);
    return out;
  }
  await loadRegionMappings({force:true});const database=await db.openDb();
  const result=await new Promise((resolve,reject)=>{
    const tx=database.transaction(['dispatch','imports','closings','assignments','settlements','equipment','drivers'],'readwrite'), values={};let left=6,failure;
    for(const name of ['dispatch','closings','assignments','settlements','drivers','equipment'])tx.objectStore(name).getAll().onsuccess=e=>{
      values[name]=e.target.result;if(--left)return;
      try{
        for(const {after} of plan(values))tx.objectStore('dispatch').put(after);
      }catch(error){failure=error;tx.abort();return;}
      tx.objectStore('imports').put(importRecord());
    };
    tx.oncomplete=()=>resolve(out);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(failure || tx.error || Error('불러오기를 취소했습니다.'));
  });
  invalidateDispatch();
  onProgress?.('저장한 배차 목록 갱신 중');await reloadStores(['dispatch','imports']);
  return result;
}
