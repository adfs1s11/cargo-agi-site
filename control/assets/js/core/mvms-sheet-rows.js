const columns = {
  vin:'차대번호', commission:'Commission', day:'딜러도착일', approval:'출고승인일', release:'반출일',
  destination:'도착', tp:'T/P', zone:'구역', area:'지역', slot:'위치', number:'번호',
  model:'Vehicle Model', status:'작업상태', dealerGroup:'딜러그룹', note:'출고요청비고'
};
const clean = value => String(value ?? '').trim();
function isoDate(value) {
  const parts = /^(\d{4})[.\/-]\s*(\d{1,2})[.\/-]\s*(\d{1,2})\.?$/.exec(value);
  if (!parts) return null;
  const day = parts[1]+'-'+parts[2].padStart(2,'0')+'-'+parts[3].padStart(2,'0');
  const stamp = Date.parse(day);
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0,10)===day ? day : null;
}
export function parseSheetRows(headers, rows) {
  if (!Array.isArray(headers) || !Array.isArray(rows) || rows.length>10000) throw Error('시트 헤더와 최대 10,000행 범위를 확인하세요.');
  const names=headers.map(clean);
  const indices=Object.entries(columns).map(([key,label])=>{
    const i=names.indexOf(label);
    if (i<0 || names.lastIndexOf(label)!==i) throw Error(label+' 열 제목을 확인하세요.');
    return [key,i];
  });
  const result=[];
  for (const [i,line] of rows.entries()) {
    if (!Array.isArray(line)) throw Error((i+2)+'행의 형식을 확인하세요.');
    if (!line.some(value=>clean(value))) continue;
    const row=Object.fromEntries(indices.map(([key,col])=>[key,clean(line[col])]));
    row.model ||= clean(line[names.indexOf('차종')]);
    row.vin=row.vin.toUpperCase();
    if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(row.vin)) throw Error((i+2)+'행 차대번호를 확인하세요.');
    if (row.commission) {
      if (!/^\d{9,10}$/.test(row.commission)) throw Error((i+2)+'행 Commission을 확인하세요.');
      row.commission=row.commission.padStart(10,'0');
    }
    for (const key of ['day','approval','release']) {
      if (key!=='day' && !row[key]) continue;
      row[key]=isoDate(row[key]);
      if (!row[key]) throw Error((i+2)+'행 '+columns[key]+' 날짜를 확인하세요.');
    }
    result.push(row);
  }
  if (!result.length) throw Error('시트가 비어 있어 마지막 정상 자료를 유지합니다.');
  return result;
}
