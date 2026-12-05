import {validVin,normalizeVin} from './domain.js';
export function similarEndings(orders){
 const groups=new Map(),warned=new Set();
 for(const order of orders){
  const vin=normalizeVin(order.vin),end=vin.slice(-4);
  if(!validVin(vin)||!/^\d{4}$/.test(end))continue;
  if(order.similarVinOnDay===true)warned.add(end);
  if(!groups.has(end))groups.set(end,new Set());
  groups.get(end).add(vin);
 }
 for(const [end,vins] of groups)if(vins.size>1)warned.add(end);
 return [...warned].sort();
}
export function vinNotice(orders,esc){
 const values=similarEndings(orders);
 return values.length?'<p class="vin-warning" role="alert"><strong>상차 주의 · 끝 네 자리 '+esc(values.join(', '))+'</strong><br>같은 날 배차된 다른 상품차량과 끝번호가 겹칩니다. 실차의 차대번호 17자리를 촬영해 확인하세요.</p>':'';
}
export function vehicleCard(row,esc,yardAvailable=true){
 const vin=normalizeVin(row.vin);
 return '<h3 class="goods-model">'+esc(row.model||'차종 미입력')+'</h3><p class="goods-vin"><small>차대번호</small> '+(validVin(vin)?esc(vin.slice(0,-4))+'<strong>'+esc(vin.slice(-4))+'</strong>':esc(vin||'미입력'))+'</p><p class="location"><b>상품차량 위치</b> '+esc(row.position||(yardAvailable?'위치 미등록':'위치 연동 확인 필요'))+'</p>'+(row.vinCheckedAt?'<span class="tag">✓ 실차 VIN 확인 완료</span>':'');
}
export function bindVinConfirmation(container,result,save,available){
 for(const row of result.matches||[]){
  const button=document.createElement('button');
  button.textContent=row.vinCheckedAt?'차량 확인 완료':available?[row.turn&&row.turn+'회전',row.destination,'실차 확인 저장'].filter(Boolean).join(' · '):'확인 저장 연결 대기';
  button.disabled=!!row.vinCheckedAt||!available;
  button.onclick=async()=>{button.disabled=true;try{await save(row);}catch(e){button.disabled=false;const msg=document.createElement('p');msg.textContent=e.message;container.append(msg);}};
  container.append(button);
 }
}
