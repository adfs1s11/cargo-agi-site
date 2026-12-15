import {matchMany} from '../core/multi-search.js';
import {esc,toast} from '../core/utils.js';
import {readServerPeriod} from '../core/supabase-cloud.js';
import {supabaseMode,workspaceProfile} from '../core/supabase-session.js';

const norm=v=>String(v??'').normalize('NFKC').replace(/[\s.()·-]/g,'').toUpperCase();
const join=(...parts)=>parts.filter(Boolean).join(' · ');
const productName=p=>join(p.brand,p.model,p.trim);
const labels={driver:['기사 찾기','이름, 소속, 전화번호 끝자리, 차량번호'],truck:['운송차량 찾기','차량 끝번호, 차종, 기사명'],product:['등록 상품차량 찾기','브랜드, 차종, 세부 모델'],order:['발생일 배차 찾기','VIN·Commission, 도착지, 기사명']};
export const picker=k=>`<section class="incident-lookup"><label>${labels[k][0]}<input type="search" class="input" autocomplete="off" data-find="${k}" placeholder="${labels[k][1]}"></label>
  ${k==='order'?'<button class="btn btn-sm btn-primary" type="button" data-read-day>발생일 배차 조회</button>':''}
  <div data-match="${k}" aria-live="polite"></div><div data-linked="${k}"></div></section>`;

export function bindIncidentLinks(el,d,drivers,state){
  const q=s=>el.querySelector(s),field=k=>q('#i-'+k),box=k=>q('[data-find="'+k+'"]');
  const history=d.status==='history',fixedVin=norm(d.vin);
  if(history)box('order').value=d.vin||'';
  const links=Object.fromEntries(['equipmentId','productId','productLabel','dispatchId'].map(k=>[k,d.report?.[k]||'']));
  const products=(state.products||[]).filter(p=>p.id&&!p.archivedAt);
  const trucks=state.equipment.filter(t=>t.id&&t.plateNo);
  const choose=(k,text,clear)=>{
    const target=q('[data-linked="'+k+'"]');
    target.innerHTML=text?'<strong>'+esc(text)+'</strong> <button type="button" class="btn btn-sm">연결 해제</button>':'';
    if(text)target.querySelector('button').onclick=()=>{clear();target.replaceChildren();};
  };
  const compact=(k)=>{box(k).value='';q('[data-match="'+k+'"]').replaceChildren();};
  function search(k,items,label,select,extra=()=>'',empty=false){
    const out=q('[data-match="'+k+'"]'),tokens=box(k).value.trim().split(/\s+/).map(norm).filter(Boolean);
    if(!tokens.length&&!empty){out.replaceChildren();return;}
    const hits=items.filter(x=>{const source=norm(label(x)+' '+extra(x));return matchMany(source,box(k).value);});
    out.innerHTML=(hits.length>8?'상위 8건 · 검색어를 추가하세요':'')+(hits.length?hits.slice(0,8).map((x,i)=>'<button type="button" class="btn btn-sm" data-hit="'+i+'">'+esc(label(x))+'</button>').join(''):'일치하는 항목이 없습니다.');
    out.querySelectorAll('[data-hit]').forEach(btn=>btn.onclick=()=>{select(hits[btn.dataset.hit]);compact(k);});
  }
  function linkTruck(t){
    links.equipmentId=t?.id||'';
    choose('truck',t?join(t.plateNo,t.model):'',()=>{links.equipmentId='';});
  }
  function matchTruck(){
    const hits=trucks.filter(t=>norm(t.plateNo)===norm(field('vehicle').value));
    linkTruck(hits.length===1?hits[0]:null);
  }
  const unbindOrder=()=>{links.dispatchId='';choose('order','');};
  function linkProduct(p){
    links.productId=p?.id||'';links.productLabel=p?productName(p):'';
    choose('product',links.productLabel,()=>linkProduct(null));
  }
  if(links.equipmentId)linkTruck(trucks.find(t=>t.id===links.equipmentId&&norm(t.plateNo)===norm(field('vehicle').value)));
  if(links.productId)choose('product',links.productLabel,()=>linkProduct(null));
  if(links.dispatchId)choose('order',join('배차 연결',d.vin,d.destination),unbindOrder);
  const selectDriver=x=>{field('driver').value=x.id;field('driver').dispatchEvent(new Event('change'));};
  box('driver').oninput=()=>search('driver',drivers,x=>join(x.name,x.vehicleNo,x.affiliation||x.company,String(x.phone||'').slice(-4)),selectDriver,x=>[x.phone,...(x.aliases||[])].join(' '));
  field('driver').addEventListener('change',()=>{matchTruck();unbindOrder();compact('driver');});
  box('truck').oninput=()=>search('truck',trucks,t=>join(t.plateNo,t.model,t.company,...drivers.filter(x=>norm(x.vehicleNo)===norm(t.plateNo)).map(x=>x.name)),t=>{
    field('vehicle').value=t.plateNo;field('vehicle').dataset.auto='';linkTruck(t);unbindOrder();
  });
  field('vehicle').addEventListener('input',()=>{matchTruck();unbindOrder();});
  box('product').oninput=()=>search('product',products,productName,linkProduct,p=>(p.sourceMembers||[]).map(m=>m.model).join(' '));
  let day='',orders=[],serial=0;
  function showOrders(){
    if(!day||day!==field('date').value)return;
    search('order',orders,o=>join(o._past?'과거 운송':'배차',o.vin,o.model,o.driver,o.vehicleNo,o.destination,o.turn&&o.turn+'회전'),o=>{
      if(history&&fixedVin&&norm(o.vin)!==fixedVin&&norm(o.commission)!==fixedVin)return;
      if(history&&!window.confirm('이 운송을 연결할까요?\n'+join(o.vin,o.driver,o.vehicleNo,o.destination)+'\n배차 원본과 정산은 변경하지 않습니다.'))return;
      const exact=drivers.filter(x=>o.driverId?x.id===o.driverId:norm(x.name)===norm(o.driver)&&o.vehicleNo&&norm(x.vehicleNo)===norm(o.vehicleNo));
      if(exact.length===1)selectDriver(exact[0]);
      else {if(!history)field('driver').value='';toast('기사 연결을 직접 확인하세요.','warn');}
      if(!history)field('vin').value=o.vin||'';
      field('customer').value=o.customer||(history?field('customer').value:'');field('dest').value=o.destination||(history?field('dest').value:'');
      field('vehicle').value=o.vehicleNo||(history?field('vehicle').value:exact[0]?.vehicleNo||'');field('vehicle').dataset.auto='';matchTruck();
      links.dispatchId=o.id;choose('order',join('배차 연결',o.vin,o.destination),unbindOrder);
      if(!history)linkProduct(null);
      const matched=products.filter(p=>norm(o.model)&&norm(p.model)===norm(o.model)&&norm(p.brand)&&norm(p.brand)===norm(o.brand));
      if(matched.length===1)linkProduct(matched[0]);
      else if(!history||!links.productLabel){box('product').value=o.model||'';box('product').oninput();}
    },o=>join(o.customer,o.commission),true);
  }
  box('order').oninput=showOrders;
  for(const name of ['vin','customer','dest'])field(name).addEventListener('input',unbindOrder);
  field('date').addEventListener('change',()=>{serial++;day='';orders=[];compact('order');unbindOrder();});
  q('[data-read-day]').onclick=async()=>{
    const date=field('date').value,turn=++serial,out=q('[data-match="order"]');
    day='';out.textContent='발생일 배차를 조회합니다…';
    try{
      const stores=history&&workspaceProfile()?.role==='admin'?['dispatch','transportHistory']:['dispatch'];
      const records=supabaseMode()?(await readServerPeriod(date,date,()=>{},stores)).records:state;
      const result=[...records.dispatch,...(stores.length>1?(records.transportHistory||[]).map(o=>({...o,_past:true})):[])].filter(o=>o.date===date);
      if(turn!==serial)return;
      day=date;orders=result.filter(o=>o.id&&!o.archivedAt&&!o.duplicateOf&&!['cancelled','canceled','취소','return'].includes(o.status)
        &&(!history||!fixedVin||norm(o.vin)===fixedVin||norm(o.commission)===fixedVin));
      if(history&&!orders.length){out.textContent='발생일과 VIN이 일치하는 조회 가능 배차가 없습니다. 직접 입력한 내용은 유지됩니다.';return;}
      showOrders();
    } catch(e){if(turn===serial)out.textContent='배차 조회 실패 · '+e.message+' · 아래에서 개별 등록할 수 있습니다.';}
  };
  return ()=>({...links});
}
