import {rpc} from './api.js';
const num=n=>Number(n).toLocaleString('ko-KR')+' P';
const dates=v=>new Date(v).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'});
const status={requested:'신청 완료',ready:'수령 대기',received:'수령 완료',returning:'반품 검토',returned:'반품 완료',cancelled:'취소'};
const captions={issue:'월 정산 적립',reserve:'구매 신청',cancel:'취소 환급',return:'반품 환급'};
function make(p,tag,value,cls=''){
 const el=document.createElement(tag);el.textContent=value;el.className=cls;p.append(el);return el;
}
export async function driverShop(root,month,active,request=p=>rpc('mm_driver_shop',{p})){
 if(!document.getElementById('point-store-style')){
  const link=make(document.head,'link','');link.rel='stylesheet';link.id='point-store-style';link.href=new URL('./point-store.css',import.meta.url).href;
 }
 const host=document.createElement('section');host.className='points-zone';root.append(host);
 const alive=()=>active()&&host.isConnected;
 let busy=false,tab='내 포인트';
 const btn=(p,label,fn,cls='')=>{
  const b=make(p,'button',label,cls);b.type='button';b.onclick=fn;return b;
 };
 async function load(notice=''){
  if(!alive())return;
  host.textContent='수령 방식과 구매 잔액을 확인하고 있습니다.';
  try{
   const s=await request({op:'view',month});
   if(!alive())return;
   draw(s,notice);
  }catch{
   if(!alive())return;
   host.textContent='구매 포인트를 확인할 수 없습니다. 처리 내역을 먼저 확인하세요.';
   btn(host,'다시 조회',()=>load());
  }
 }
 async function send(input,question,next=tab){
  if(busy||!alive()||!confirm(question))return;
  busy=true;host.inert=true;
  try{
   await request({...input,month});tab=next;
   await load('처리했습니다. 아래에서 결과를 확인하세요.');
  }catch(e){await load((e.message||'요청을 확인하지 못했습니다.')+' 다시 신청하기 전에 내역을 확인하세요.');}
  finally{busy=false;host.inert=false;}
 }
 function draw(s,message){
  host.replaceChildren();
  const top=make(host,'div','','ps-head');
  make(top,'span','사용 가능 · 전체 잔액');make(top,'strong',num(s.balance));
  const route=s.route==='cash'?'정산금':s.route==='points'?'구매 포인트':'미선택';
  make(top,'small',month+' · '+(s.grade?(s.grade==='N'?'미평가':s.grade+'등급')+' '+s.pct+'% · '+route:s.start?'이번 달 참여 대상 외':'적립 개시 전'));
  const nav=make(host,'div','','ps-tabs');
  for(const name of ['내 포인트','용품 구매','신청 내역']){
   const b=btn(nav,name,()=>{tab=name;draw(s,'')});b.setAttribute('aria-pressed',String(tab===name));
  }
  if(message)make(host,'p',message,'ps-info').setAttribute('role','status');
  const intro=txt=>make(host,'p',txt,'ps-info');
  if(tab==='내 포인트'){
   if(s.grade){
    make(host,'h3',month+' 수령 방식 · '+(s.fixed?'승인 완료':'승인 전 변경 가능'));
    intro('월 적립액 전부를 한 가지 방식으로 받습니다. 1 P = 1원입니다. 선택 전에는 승인이 보류됩니다.');
    if(!s.fixed&&s.eligible){
     const group=make(host,'div','','ps-tabs');
     for(const [key,name] of [['cash','정산금'],['points','구매 포인트']]){
      const b=btn(group,(key===s.route?'✓ ':'')+name,()=>send({op:'choose',route:key,rev:s.version},month+' 적립액 전부를 '+name+'으로 받으시겠습니까?\n승인 후에는 변경할 수 없습니다.'));
      b.disabled=key===s.route;
     }
    }
    if(s.stop)intro('이달 신규 적립을 중지했습니다. 지금까지 적립한 내역은 유지됩니다.');
    make(host,'h3','이번 달 참여 '+s.activeWeeks+'주 / 목표 '+s.weeks+'주');
    const bar=make(host,'progress','');bar.max=s.weeks;bar.value=Math.min(s.weeks,s.activeWeeks);bar.setAttribute('aria-label','활동 주 수');
    intro('월 첫 활동 +'+num(s.first)+' · 서로 다른 '+s.weeks+'주에 참여하면 +'+num(s.repeat)+' · 일·월 상한 적용');
    if(!s.stop&&month===s.current)intro('일일 안전점검, 차대번호 대조, 출발·도착 보고 등 아래 켜진 업무가 집계됩니다. 주차 후 안전한 곳에서만 조작하세요.');
   }else intro(s.start?'참여 대상 확인은 관리자에게 문의하세요.':'이달은 적립 시작 전입니다. 관리자 개시 후 참여 기사에게 수령 선택이 표시됩니다.');
   make(host,'h3',month+' 구매 포인트 내역');
   if(!s.moves.length)intro('이달 발행·구매·환급 내역이 없습니다.');
   for(const a of s.moves){
    const row=make(host,'div','','ps-line');make(row,'span',dates(a.at)+' '+captions[a.kind]+(a.order?' #'+a.order:' '+a.m.slice(0,7)));make(row,'b',(a.delta>0?'+':'')+num(a.delta));
   }
  }else if(tab==='용품 구매'){
   intro('필수 보호구는 포인트 없이 지급·교체를 요청하세요. 품절·미운영 또는 긴급한 경우 바로 안전 담당자에게 연락하세요.');
   if(!s.open)intro('현재 신규 신청이 중지되어 있습니다.');
   else if(!s.items.length)intro('현재 신청할 수 있는 품목이 없습니다.');
   if(s.items.length)intro('한 번에 1개씩 신청합니다. 신청 즉시 P와 재고를 확보하며, 현장 수령 후 직접 수령을 확인하세요.');
   for(const category of ['필수 보호구','안전용품','소모품']){
    const items=s.items.filter(x=>x.category===category);if(!items.length)continue;
    make(host,'h3',category);
    for(const x of items){
     const line=make(host,'div','','ps-line'),name=make(line,'div','');
     make(name,'b',x.name);make(name,'small',(x.price?num(x.price):'무상 지급')+' · 재고 '+x.stock+'개');
     const reason=!x.stock?'품절':s.orders.some(o=>o.name===x.name&&['requested','ready'].includes(o.state))?'신청 중':s.balance<x.price?'잔액 부족':'';
     btn(line,reason||'신청',()=>send({op:'buy',id:x.id,rev:x.rev,price:x.price,token:crypto.randomUUID()},x.name+' 1개를 신청할까요?\n'+num(x.price)+' 사용 · 신청 후 '+num(s.balance-x.price),'신청 내역')).disabled=!!reason;
    }
   }
  }else{
   intro('조회 월과 진행 중인 신청을 표시합니다. 준비 전 직접 취소, 준비 후 관리자 취소, 수령 후 7일 이내 반품 신청이 가능합니다.');
   if(!s.orders.length)intro('신청 내역이 없습니다.');
   for(const o of s.orders){
    const row=make(host,'div','','ps-line'),left=make(row,'div','');
    make(left,'b','#'+o.id+' '+o.name);make(left,'small',dates(o.at_time)+' · '+num(o.price)+' · '+status[o.state]);
    const action=o.state==='requested'?['cancel','신청 취소']:o.state==='ready'?['receive','수령 확인']:o.state==='received'&&Date.now()-Date.parse(o.received)<=7*86400000?['return','반품 신청']:null;
    if(action)btn(row,action[1],()=>send({op:action[0],id:o.id,rev:o.rev},o.name+' · '+(action[0]==='receive'?'물품을 직접 받으셨습니까?':action[1]+'하시겠습니까?')));
   }
  }
  btn(host,'잔액·신청 내역 새로고침',()=>load(),'ps-refresh');
 }
 await load();
}
