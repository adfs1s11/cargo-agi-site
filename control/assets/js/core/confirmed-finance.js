export function confirmedSheets(rows) {
  if (!Array.isArray(rows)) throw Error('마감 자료 형식을 확인하세요.');
  const head=['운송일','운송 ID','거래처','기사','차대번호','마감 대상','수신처','담당자','전화','이메일','공급가','부가세','합계','수신처 기준','마감 번호','확정 시각'];
  const sheets={'매출 확정':[head],'매입 확정':[head],'수신처 확인 필요':[['구분',...head]]};
  const totals={sale:[0,0,0],purchase:[0,0,0]},seen=new Set();
  for (const row of rows) {
    const side=row.side, key=JSON.stringify([side,row.id]);
    const amount=row.amount,vat=row.vat;
    if (!['sale','purchase'].includes(side)||!row.id||seen.has(key)||![amount,vat,amount+vat].every(n=>Number.isSafeInteger(n)&&n>=0)) throw Error('확정 건이나 금액이 중복되거나 잘못되어 파일을 만들 수 없습니다.');
    seen.add(key);
    const name=side==='sale'?'매출':'매입',r=row.recipient||{};
    const line=[row.day,row.id,row.customer,row.driver,row.vin,row.party,r.name,r.contact,r.phone,r.email,amount,vat,amount+vat,r.source||'마감 당시 기록 없음',row.batch,row.closed_at];
    sheets[name+' 확정'].push(line);
    if (!r.email) sheets['수신처 확인 필요'].push([name,...line]);
    const t=totals[side]; t[0]++;t[1]+=amount;t[2]+=vat;
    if (![t[1],t[2],t[1]+t[2]].every(Number.isSafeInteger)) throw Error('월 합계가 엑셀 처리 범위를 초과했습니다.');
  }
  return {'월 집계':[['구분','확정 건수','공급가','부가세','합계'],...Object.entries(totals).map(([s,[n,a,v]])=>[s==='sale'?'매출':'매입',n,a,v,a+v])],...sheets};
}
