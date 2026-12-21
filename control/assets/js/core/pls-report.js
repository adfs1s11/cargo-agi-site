// PLS counts are by dealer arrival date. Do not apply this scope to other yards.
const excluded = new Set(['LEXUS','AUDI','TOYOTA','VOLKSWAGEN']);
const text = v => String(v ?? '').normalize('NFKC').trim();
const key = v => text(v).replace(/\s+/g,'').toUpperCase();
const required = ['브랜드','차대번호','딜러도착일','출고승인일','출고일','시간','도착지','차종'];
export const plsStates = {
  pending:'승인 후 미출고', noApproval:'승인일 미기재', today:'당일 출고', before:'이전 출고', check:'시각 확인'
};
function parseDay(value,n) {
  if(!value)return '';
  const m=value.match(/^(\d{4})[-./]?(\d{2})[-./]?(\d{2})$/);
  if(m){
    const iso=m.slice(1).join('-'), t=Date.parse(iso);
    if(Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===iso)return iso;
  }
  throw Error(n+'행 날짜 형식을 확인하세요.');
}
export function parsePls(rows,day){
  const header=rows.slice(0,20).findIndex(row=>required.every(h=>row.map(key).includes(h)));
  if(header<0)throw Error('PLS 출고관리 엑셀의 열 이름을 확인하세요. 딜러도착일, 출고승인일, 출고일, 시간 등이 필요합니다.');
  const columns=rows[header].map(key);
  const match=rows.slice(0,header).flat().join(' ').match(/출력\s*일시\s*[:：]?\s*(\d{4}-\d\d-\d\d)\s+([01]\d|2[0-3]):([0-5]\d)/);
  if(!match)throw Error('출력일시가 있는 PLS 출고관리 원본을 선택하세요.');
  const printed=parseDay(match[1],1)+' '+match[2]+':'+match[3];
  const seen=new Map(),list=[];
  let matched=0;
  for(let i=header+1;i<rows.length;i++){
    const row=rows[i],get=h=>text(row[columns.indexOf(h)]);
    if(!row.some(text))continue;
    const brand=key(get('브랜드'));
    if(excluded.has(brand))continue;
    const vin=key(get('차대번호')),arrival=parseDay(get('딜러도착일'),i+1);
    if(!arrival)throw Error((i+1)+'행 딜러도착일을 확인하세요.');
    if(arrival!==day)continue;
    matched++;
    if(!brand||!vin)throw Error((i+1)+'행 브랜드 또는 차대번호가 비어 있습니다.');
    if(seen.has(vin))throw Error('차대번호가 중복된 '+seen.get(vin)+'행과 '+(i+1)+'행을 확인하세요.');
    seen.set(vin,i+1);
    const approval=parseDay(get('출고승인일'),i+1),release=parseDay(get('출고일'),i+1);
    const raw=get('시간'),clock=raw.match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
    const time=clock?clock[1].padStart(2,'0')+':'+clock[2]:raw;
    let state='check';
    if(!release&&!time)state=approval?'pending':'noApproval';
    else if(release&&clock&&release+' '+time<=printed&&release<=day)state=release===day?'today':'before';
    list.push({brand,vin,arrival,approval,release,time,state,model:get('차종'),dest:get('도착지'),
      dealer:get('딜러'),tp:get('T/P'),color:get('외장'),pdi:get('PDI완료일'),line:i+1});
  }
  if(!matched)throw Error(day+' 딜러도착일에 해당하는 당사 운송 차량이 없습니다. 배차판 날짜와 파일을 확인하세요.');
  return {printed,list};
}
