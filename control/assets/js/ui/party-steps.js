// Keep the order name out of the URL and browser storage.
let requested='';
export function linkOrderCustomer(name){
 requested=name;
 location.hash='#/sale-parties?tab=link';
}
export function takeRequested(){
 const name=requested;requested='';return name;
}
export function partySteps(side,active,canClose=true){
 const sale=side==='sale',label=sale?'매출':'매입',base='#/'+side+'-parties';
 const items=[
  [base,'거래처 등록','사업자 정보와 정산 담당자'],
  [base+'?tab=link','거래처 연결',sale?'배차판 명칭과 청구처':'기사와 지급처'],
  ['#/'+side+'-closing',label+' 마감','기간 조회와 실운송 검증']
 ];
 return `<nav class="pd-steps" aria-label="${label} 정산 단계">${items.map(([href,name,help],i)=>{
  const content=`<span>${i+1}</span><div>${name}<small>${help}</small></div>`;
  if(i===2&&!canClose)return `<div aria-disabled="true"><span>3</span><div>${name}<small>관리자 · 정산 담당</small></div></div>`;
  return `<a href="${href}" ${active===i?'aria-current="step"':''}>${content}</a>`;
 }).join('')}</nav>`;
}
