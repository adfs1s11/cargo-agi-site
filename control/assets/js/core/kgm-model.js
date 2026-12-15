// KGM dispatch is a separate ledger. Short chassis identifiers are not import-car VINs.
export const KGM_STATUS={pending:'미배차',assigned:'배차 확정',transit:'운송 중',completed:'배송 완료',hold:'보류',cancelled:'취소'};
export const KGM_AVAILABILITY={unknown:'미확인',available:'가용',off:'휴무',maintenance:'정비'};
export const text=v=>String(v??'').trim();
export const canonical=v=>text(v).replace(/\s+/g,'').toUpperCase();
export const kgmKey=r=>canonical(r.model)+'|'+canonical(r.chassis)+'|'+(Number(r.leg)||1);
export function validDay(s){return /^20\d\d-\d\d-\d\d$/.test(s)&&!isNaN(Date.parse(s))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
export function looksLikeKgm(row){const h=row.map(c=>canonical(c));return h.includes('TP번호')&&h.includes('차대번호')&&h.includes('차량세부도착지');}
function sourceDate(v){const s=text(v);if(!s)return '';let n=Number(s);if(Number.isFinite(n)&&n>=20000101&&n<=20991231){const d=String(Math.trunc(n));return d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6,8);}if(Number.isFinite(n)&&n>=36526&&n<73051)return new Date(Date.UTC(1899,11,30)+Math.floor(n)*86400000).toISOString().slice(0,10);const m=s.match(/^(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})$/);return m?`${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`:s;}
function id(v){if(typeof v==='number'&&Number.isSafeInteger(v))return String(v);return text(v);}
export function parseKgmRows(matrix,{sheet='',day='',hiddenRows=[],normalized=false}={}){
 if(!validDay(day))throw Error('배차 기준일을 연도까지 확인하세요.');
 const header=matrix.slice(0,30).findIndex(looksLikeKgm);if(header<0)throw Error('KGM 배차표의 TP번호·차대번호·차량세부도착지 열을 찾지 못했습니다.');
 const rawHeader=matrix[header].map(text);
 if(!normalized&&rawHeader[3]==='차종'&&rawHeader[7]==='차대번호'&&rawHeader[15]==='출고일자'&&rawHeader[16]==='TP번호'&&rawHeader[17]==='이름'&&/^\d{4}$/.test(sheet)){
  const hidden=new Set(hiddenRows),main=[["기준일","원본탭","원본행","숨김여부","검토사항","매출처","출고시간_원본","고객명","차종","스팩","컬러","ST","차대번호","I열_원본","영업소","차량세부도착지","코드","비고","용역비","계약일","출고일자","TP번호","TP상태","이름_원본","연락처","U열_조회값","V열_조회값"]],extra=[main[0]],notes=new Map();
  let last=header,tail=false;
  for(let i=header+1;i<matrix.length;i++){
   const r=matrix[i],model=text(r[3]),release=sourceDate(r[15]);
   if(looksLikeKgm(r)||/^01[0-9][- ]/.test(model)||text(r[7])==='차량번호'||(!validDay(release)&&(!model||!/^\d{5,6}$/.test(text(r[7]))))||(!model&&!text(r[7])))continue;
   if(i-last>100)tail=true;
   last=i;
   const why=tail?'본문과 떨어진 추가 내역':!validDay(release)?'출고일자 확인':Math.abs(Date.parse(day)-Date.parse(release))>31*86400000?'출고일자 차이 확인':'';
   const tp=text(r[16]),flag=/미회수|미도착/.test(tp);
   (why?extra:main).push([day,sheet,i+1,hidden.has(i+1)?'예':'아니오','',...r.slice(0,16),flag?'':tp,flag?tp:'',r[17],r[18],r[20],r[21]]);
   if(why)notes.set(i+1,why);
  }
  const batches=[main,extra].filter(a=>a.length>1).map(a=>parseReviewTab(a,0,{sheet,day}));
  if(!batches.length)throw Error('배차 행이 없습니다.');
  const rows=batches.flatMap(x=>x.rows).sort((a,b)=>a.sourceRow-b.sourceRow);
  for(const row of rows)if(notes.has(row.sourceRow))row.issues.push(notes.get(row.sourceRow));
  return {...batches[0],rows,issues:rows.filter(r=>r.issues.length),ignored:matrix.length-header-1-rows.length};
 }
 if(!normalized&&matrix[header].some(v=>['원본행','출고시간_원본','이름_원본'].includes(text(v))))return parseReviewTab(matrix,header,{sheet,day,hiddenRows});
 const names=matrix[header].map(text),col=k=>names.indexOf(k),at=(r,k)=>r[col(k)],rows=[],issues=[],groups=[];
 const driverColumn=['기사명','기사 이름','운전자명','이름'].map(col).find(i=>i>=0);
 const phoneColumn=['기사 연락처','기사연락처','기사 휴대폰'].map(col).find(i=>i>=0);
 function driverPhone(r){
  const raw=text(phoneColumn!==undefined?r[phoneColumn]:driverColumn!==undefined&&!names[driverColumn+1]?r[driverColumn+1]:'');
  const digits=raw.replace(/[- ()]/g,'').replace(/^10(\d{8})$/,'010$1');
  return /^01[016789]\d{7,8}$/.test(digits)?raw:'';
 }
 let ignored=0,group='',roster=false;
 for(let i=header+1;i<matrix.length;i++){
  const r=matrix[i]||[],model=id(at(r,'차종')),chassis=id(at(r,'차대번호'));if(looksLikeKgm(r))continue;
  if(chassis==='차량번호'&&['번호','연락처'].includes(model)){roster=true;ignored++;continue;}
  if(roster){if(!r.some(v=>text(v)))roster=false;else if(validDay(sourceDate(at(r,'출고일자')))&&model&&!/^01[0-9][\s-]/.test(model))roster=false;else{ignored++;continue;}}
  if(/^01[0-9][\s-]/.test(model)){ignored++;continue;}
  if(!normalized&&!model&&!chassis){ignored++;const label=text(at(r,'차량세부도착지'));if(label&&!r.some((v,j)=>j!==col('차량세부도착지')&&text(v))&&i<400){group=label;if(!groups.includes(group))groups.push(group);}continue;}
  const item={day,model,chassis,customer:text(at(r,'매출처')),customerName:text(at(r,'고객명')),spec:text(at(r,'스팩')),color:text(at(r,'컬러')),sourceStage:id(at(r,'ST')),salesOffice:text(at(r,'영업소')),destination:text(at(r,'차량세부도착지')),region:text(at(r,'코드')),note:text(at(r,'비고')),releaseDate:sourceDate(at(r,'출고일자')),releaseTime:id(at(r,'출고시간')),contractDate:sourceDate(at(r,'계약일')),serviceNote:text(at(r,'용역비')),sourceTp:id(at(r,'TP번호')),sourceDriver:text(r[driverColumn]),sourcePhone:driverPhone(r),section:group,sourceSheet:sheet,sourceRow:i+1};
  const errors=[];if(hiddenRows.includes(i+1))errors.push("숨김행");if(!model||!chassis)errors.push('차종·차대번호 누락');if(!item.destination)errors.push('도착지 누락');if([model,chassis,item.destination].some(v=>/^#(N\/A|REF!|VALUE!|DIV\/0!)/.test(v)))errors.push('필수값 엑셀 오류');if(item.releaseDate&&!validDay(item.releaseDate))errors.push('출고일자 형식 확인');
  if(item.sourceTp&&!/^[\p{L}\p{N} -]{1,30}$/u.test(item.sourceTp))errors.push('TP번호 확인');
  item.issues=errors;rows.push(item);if(errors.length)issues.push({row:i+1,errors});
 }
 const byVehicle=new Map();for(const r of rows){if(normalized&&!/^\d{5,6}$/.test(r.chassis)){r.leg=1;r.legCount=1;continue;}const k=canonical(r.model)+'|'+canonical(r.chassis);const list=byVehicle.get(k)||[];r.leg=list.length+1;list.push(r);byVehicle.set(k,list);}for(const list of byVehicle.values()){for(const r of list){r.legCount=list.length;if(list.length>1&&list.filter(x=>canonical(x.destination)===canonical(r.destination)).length>1)r.issues.push('같은 차량·도착지 중복 확인 필요');}}
 return {rows,ignored,header:header+1,groups,issues:rows.filter(r=>r.issues.length)};
}
export function resourceCandidates(rows){const map=new Map();for(const r of rows){if(r.issues?.length||!r.sourceTp||!r.sourceDriver)continue;const key=canonical(r.sourceTp);let v=map.get(key);if(!v){v={tp:r.sourceTp,driverName:r.sourceDriver,phone:r.sourcePhone,vehicleNo:'',capacity:0,conflict:false,count:0};map.set(key,v);}if(canonical(v.driverName)!==canonical(r.sourceDriver)||v.phone.replace(/\D/g,'')!==r.sourcePhone.replace(/\D/g,''))v.conflict=true;v.count++;}return [...map.values()].sort((a,b)=>a.driverName.localeCompare(b.driverName,'ko'));}
export function reviewKgmImport(rows,existing){const map=new Map(existing.map(r=>[kgmKey(r),r]));return rows.map(r=>{const found=map.get(kgmKey(r));return {...r,review:r.issues?.length?'invalid':!found?'new':JSON.stringify(sourcePayload(r))===JSON.stringify(sourcePayload(found.source||found))?'same':'changed',existingId:found?.id};});}
export function sourcePayload(r){return Object.fromEntries(['model','chassis','leg','customer','customerName','spec','color','sourceStage','salesOffice','destination','region','note','releaseDate','releaseTime','contractDate','serviceNote','sourceTp','sourceDriver','sourcePhone','section'].map(k=>[k,k==='leg'?String(Number(r[k])||1):text(r[k])]));}
export function csv(rows){return '\ufeff'+rows.map(row=>row.map(value=>{const s=String(value??'');return '"'+(/^[=+@\-\t\r]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';}).join(',')).join('\r\n');}

// Opening or reviewing a workbook is read-only; only validated new rows are unsaved.
export function kgmImportState(review=[],analyzed=false){
 const counts={new:0,same:0,changed:0,invalid:0};for(const row of review)if(Object.hasOwn(counts,row.review))counts[row.review]++;
 return {...counts,unsaved:analyzed&&counts.new>0,canSave:analyzed&&counts.new>0&&counts.new<=500,label:!analyzed?'시트 분석 후 저장할 수 있습니다.':counts.new>500?'신규 건이 500건을 초과했습니다. 시트를 나누어 업로드해주세요.':counts.new?'신규 '+counts.new+'건을 서버에 저장해주세요.':counts.same&&!counts.changed&&!counts.invalid?'모두 이미 서버에 저장된 자료입니다. 추가 저장이 필요하지 않습니다.':'저장할 신규 건이 없습니다. 변경 확인·등록 제외 사유를 검토해주세요.'};
}

// Normalized review tabs carry the original MMDD tab and row, independent of the Google sheet row.
function reviewClock(value){
 const raw=text(value);
 if(!raw)return '';
 if(typeof value==='number'&&value>=0&&value<73051){
  const minute=Math.round((value%1)*1440)%1440;
  return String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
 }
 const m=raw.match(/^(?:20\d\d[-/.]\d{1,2}[-/.]\d{1,2}[ T])?([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
 return m?m[1].padStart(2,'0')+':'+m[2]:'';
}
function parseReviewTab(matrix,header,{sheet,day,hiddenRows=[]}){
 const fields=matrix[header].map(text);
 const required=['기준일','원본탭','원본행','숨김여부','검토사항','차종','차대번호','차량세부도착지','출고일자','출고시간_원본','TP번호','TP상태','이름_원본','연락처'];
 const bad=required.filter(key=>fields.filter(f=>f===key).length!==1);
 if(bad.length)throw Error('연동검토 양식에 없거나 중복된 열을 확인하세요. '+bad.join(' · '));
 const entries=[],used=new Set();
 const legacy=fields.map(k=>({'출고시간_원본':'출고시간','이름_원본':'기사명','연락처':'기사 연락처'}[k]||k));
 const normalized=[legacy];
 for(let i=header+1;i<matrix.length;i++){
  const raw=matrix[i]||[];
  if(!raw.some(v=>text(v)))continue;
  const get=k=>text(raw[fields.indexOf(k)]),row=raw.slice(),issues=[],warnings=[];
  const sourceRow=Number(get('원본행')),tab=get('원본탭').padStart(4,'0'),date=sourceDate(get('기준일'));
  if(date!==day)throw Error((i+1)+'행 기준일 '+(date||'누락')+' · 선택한 배차일 '+day+'과 일치하지 않습니다.');
  if(tab!==day.slice(5).replace('-',''))throw Error((i+1)+'행의 원본탭과 배차 기준일을 확인하세요.');
  if(!Number.isInteger(sourceRow)||sourceRow<1||sourceRow>99999||used.has(sourceRow))throw Error((i+1)+'행 원본행 번호 누락·중복을 확인하세요.');
  used.add(sourceRow);
  const hidden=hiddenRows.includes(i+1)?'예':get('숨김여부'),status=get('TP상태'),driver=get('이름_원본');
  if(hidden!=='아니오')issues.push(hidden==='예'?'숨김행':'숨김여부 확인');
  if(status)issues.push('TP '+status);
  if(!/^\d{5,6}$/.test(get('차대번호')))issues.push('차대번호 확인');
  if(driver&&(/^\d+$/.test(driver)||/^#|^(미회수|미도착|연기|셀프|취소)$/.test(driver))){
   row[fields.indexOf('이름_원본')]='';warnings.push('기사명 확인 · 미배차');
  }
  const time=reviewClock(raw[fields.indexOf('출고시간_원본')]);
  if(!time&&get('출고시간_원본'))warnings.push('출고시간 형식 확인');
  row[fields.indexOf('출고시간_원본')]=time;
  if(get('I열_원본')==='전시차')warnings.push('전시차');
  for(const flag of get('검토사항').split(/[,，]/).map(text))if(flag&&!issues.includes(flag))warnings.push(flag);
  entries.push({sourceRow,sourceTab:tab,reviewRow:i+1,hidden:hidden==='예',tpStatus:status,warnings:[...new Set(warnings)],issues});
  normalized.push(row);
 }
 if(!entries.length)throw Error('연동검토 시트에 배차 행이 없습니다.');
 const result=parseKgmRows(normalized,{sheet,day,normalized:true});
 if(result.rows.length!==entries.length)throw Error('연동검토 시트에 운송 외 행이 있습니다. 차종과 원본행을 확인하세요.');
 const rows=result.rows.map((r,i)=>{
  const entry=entries[i];
  return {...r,...entry,issues:[...new Set([...entry.issues,...r.issues])]};
 });
 return {...result,header:header+1,reviewTab:true,rows,issues:rows.filter(r=>r.issues.length)};
}

export function parseKgmPaste(raw){
 if(!raw?.trim())throw Error('구글시트에서 머리글과 배차 행을 함께 복사하세요.');
 if(raw.length>5000000)throw Error('붙여넣을 자료를 나누거나 엑셀로 업로드하세요.');
 const matrix=[];
 let row=[],cell='',quoted=false;
 for(let i=0;i<raw.length;i++){
  const c=raw[i];
  if(quoted){
   if(c==='"'&&raw[i+1]==='"'){cell+='"';i++;}
   else if(c==='"')quoted=false;
   else cell+=c;
  }else if(!cell&&c==='"')quoted=true;
  else if(c==='\t'){row.push(cell);cell='';}
  else if(c==='\n'||c==='\r'){
   if(c==='\r'&&raw[i+1]==='\n')i++;
   row.push(cell);matrix.push(row);row=[];cell='';
  }else cell+=c;
  if(row.length>100||matrix.length>20000)throw Error('붙여넣는 행·열 수를 확인하세요.');
 }
 if(quoted)throw Error('따옴표 또는 줄바꿈으로 잘린 행이 있습니다. 범위를 다시 복사하세요.');
 if(row.length||cell)matrix.push([...row,cell]);
 const header=matrix[0]?.map(text)||[];
 if(!header.includes('원본탭')||!header.includes('기준일')||!header.includes('원본행'))throw Error('연동검토 탭의 첫 행부터 A~AA열을 복사하세요.');
 return matrix;
}
