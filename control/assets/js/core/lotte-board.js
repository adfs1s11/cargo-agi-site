// The Lotte invoice date and movement dates have separate meanings.
// This reader has no dependency on the import-car ledger or any write function.
export const headers=['','출고장','cm계약번호','차종명','경유지','차대번호','임판번호','출고일','출발일','도착일','탁송기사','비고','1차지역','1차기사','2차지역','2차기사','순번','전산처리','실출문일','재출문일'];
const text=x=>String(x??'').trim();
const clean=x=>text(x).replace(/\s+/g,'').normalize('NFKC').toLowerCase();
const DAY=86400000;
export function dayPlus(day,delta){return new Date(Date.parse(day+'T00:00:00Z')+delta*DAY).toISOString().slice(0,10)}
export function monthTab(name){
 const m=clean(name).match(/^(?:20)?(\d{2})년(0?[1-9]|1[012])월배차$/);
 return m?'20'+m[1]+'-'+m[2].padStart(2,'0'):'';
}
export function sheetDate(input,month){
 const s=text(input);if(!s)return '';
 if(/^\d{5}(?:\.\d+)?$/.test(s)&&+s>36525&&+s<73051)return new Date((Math.floor(+s)-25569)*DAY).toISOString().slice(0,10);
 const parts=s.replace(/\s+/g,'').match(/^(?:(20\d\d|\d\d)[년./-])?(\d{1,2})[월./-](\d{1,2})[일.]?$/);
 if(!parts)return '';
 const m=+parts[2],d=+parts[3],gap=m-Number(month.slice(-2));
 const y=parts[1]?Number(parts[1])+(parts[1].length===2?2000:0):Number(month.slice(0,4))+(gap>6?-1:gap< -6?1:0);
 const dt=new Date(Date.UTC(y,m-1,d));
 return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===d?dt.toISOString().slice(0,10):'';
}
export function clipboardRows(s){
 if(!s||s.length>8000000)throw Error('머리글을 포함해 한 달 분량의 A~U열을 복사하세요.');
 const out=[];let row=[],cell='',quoted=false;
 for(let i=0;i<s.length;i++){
  const c=s[i];
  if(c==='"'&&(quoted||cell==='')){
    if(quoted&&s[i+1]==='"'){cell+='"';i++}else quoted=!quoted;
  }else if(!quoted&&(c==='\t'||c==='\n')){
    row.push(cell.trim());cell='';
    if(c==='\n'){out.push(row);row=[]}
  }else if(c!=='\r')cell+=c;
 }
 if(quoted)throw Error('복사된 셀이 중간에 끊겼습니다. 전체 범위를 다시 복사하세요.');
 if(row.length||cell)out.push([...row,cell.trim()]);
 return out;
}
function stamp(v){return text(v).replace(/\s+/g,'')}
export const states={waiting:'일정 미정',driver:'기사 미정',depart:'출발일만 입력',arrive:'도착일만 입력',both:'출발·도착 입력',hold:'미출고',cancel:'취소',check:'확인 필요'};
export function readMonth(matrix,month){
 if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(month))throw Error('원본 탭의 연월을 선택하세요.');
 if(!Array.isArray(matrix)||matrix.length>10001||matrix.length<2)throw Error('월별 배차 자료가 비어 있거나 10,000행을 넘습니다.');
 const head=matrix[0],offset=clean(head[0])==='출고장'?-1:0;
 const bad=headers.findIndex((h,j)=>j>0&&clean(head[j+offset])!==clean(h));
 if(bad>=0)throw Error('월별 배차 탭의 ‘'+headers[bad]+'’ 열을 확인하세요. 머리글부터 실출문일·재출문일까지 필요합니다.');
 const rows=[],counts=new Map();let blankContracts=0;
 for(let i=1;i<matrix.length;i++){
  const src=matrix[i];if(!Array.isArray(src))continue;
  const cols=Array.from({length:21},(_,j)=>text(src[j+offset]));
  if(!cols.some((s,j)=>s&&j!==16))continue;
  if(cols.some(s=>s.length>2000))throw Error((i+1)+'행에 긴 셀이 있습니다. 원본 열을 확인하세요.');
  const [ref,origin,contract,model,via,vin,plate,invoice,departure,arrival,driver,note,first,driver1,second,driver2,order,system,gate,reGate,extra]=cols;
  if(!contract){blankContracts++;continue}
  const key=clean(contract);
  counts.set(key,(counts.get(key)||0)+1);
  const bill=sheetDate(invoice,month),start=sheetDate(departure,month),end=sheetDate(arrival,month);
  const canceled=[vin,driver].some(x=>stamp(x)==='취소');
  const hold=stamp(vin)==='미출고';
  const warnings=[];
  if(!origin||!model||!via)warnings.push('출고장·차종·경유지 확인');
  if(/^(#N\/A|#REF!|#VALUE!|#ERROR!)$/i.test(contract))warnings.push('계약번호 오류');
  if((invoice&&!bill)||(departure&&!start)||(arrival&&!end))warnings.push('원본 날짜 확인');
  if(start&&end&&start>end)warnings.push('도착일이 출발일보다 빠름');
  if(/취소/.test(vin+note+extra+driver)&&!canceled)warnings.push('취소 문구 확인');
  if(hold&&(start||end))warnings.push('미출고와 운송일 동시 입력');
  if(!start&&end)warnings.push('출발일 누락');
  if(system&&system!=='전산완료')warnings.push('전산처리 확인');
  const status=canceled?'cancel':hold?'hold':!start&&!end?'waiting':!driver?'driver':start&&end?'both':start?'depart':'arrive';
  rows.push({ref,origin,contract,model,via,vin,plate,invoice,departure,arrival,driver,note,first,driver1,second,driver2,order,system,gate,reGate,extra,bill,start,end,status,warnings,line:i+1,key,month});
 }
 if(!rows.length)throw Error('계약번호가 있는 행이 없습니다. 기존 화면을 유지합니다.');
 for(const r of rows){
  if(counts.get(r.key)>1)r.warnings.push('계약번호 중복');
  if(r.warnings.length&&r.status!=='cancel')r.status='check';
 }
 return {month,rows,blankContracts};
}
export function matchesPeriod(row,mode,from,to){
 const inRange=s=>!!s&&s>=from&&s<=to;
 switch(mode){
  case 'all':return true;
  case 'pending':return !row.departure&&!row.arrival&&row.status!=='cancel';
  // Only span two known, ordered transport dates. Never infer a missing date from billing.
  case 'span':return row.start&&row.end&&row.start<=row.end
    ?row.start<=to&&row.end>=from:inRange(row.start)||inRange(row.end);
  case 'trip':return inRange(row.start)||inRange(row.end);
  default:return ['bill','start','end'].includes(mode)&&inRange(row[mode]);
 }
}
