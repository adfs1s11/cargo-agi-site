import {brands,brandLabel} from '../../../../truck-customer/view.js';
import {sharedCall,sharedSession} from '../../core/shared-auth.js';
import {workspaceRpc} from '../../core/supabase-session.js';
import {esc,openModal,toast} from '../../core/utils.js';
import {openCustomerContacts} from './customer-contacts.js';

export const protectedTruck=g=>g.brand==='Volvo'||g.contactOnly===true;
const active=g=>!g.revokedAt&&Date.parse(g.expiresAt)>Date.now();
export function grantRows(g,rows){
 const ids=protectedTruck(g)&&active(g)?null:new Set(g.ids);
 return rows.filter(r=>r.brand===g.brand&&r.customer===g.customer&&(!ids||ids.has(r.id)));
}
export function scopeLabel(g,rows){
 const all=protectedTruck(g)&&active(g);
 return (all?'전 항차 · 신규 포함':'지정 차량')+' '+grantRows(g,rows).length+'대';
}
const label=g=>[brandLabel(g.brand),g.customer,protectedTruck(g)?'전 항차 · 신규 포함':'지정 차량'].join(' · ');

export function issueDashboard({brand,rows,customer='',onCreated}){
 const available=rows.filter(r=>r.brand===brand&&r.customer?.trim());
 const names=[...new Set(available.map(r=>r.customer))].sort((a,b)=>a.localeCompare(b,'ko'));
 if(!brands.includes(brand)||!names.length)return toast('이 브랜드에 등록된 거래처 차량이 없습니다.','warn');
 const initial=names.includes(customer)?customer:names.length===1?names[0]:'';
 let saving=false;
 openModal({title:brandLabel(brand)+' 담당자 대시보드 발급',canDismiss:()=>!saving,body:`
  <form><label>거래처 <select class="select" name="customer" required>
   <option value="">거래처 선택</option>${names.map(name=>`<option value="${esc(name)}" ${name===initial?'selected':''}>${esc(name)}</option>`).join('')}
  </select></label>
  <p><strong data-extent></strong></p>
  <p>문자 인증을 마친 담당자는 이 브랜드와 거래처의 모든 항차를 조회합니다. 이후 등록된 차량도 자동으로 포함됩니다. 화면 검색 조건과 차량 체크는 공유 범위에 영향을 주지 않습니다.</p>
  <label>유효기간(일) <input class="input" name="days" type="number" min="1" max="90" required value="7"></label>
  <p><label><input type="checkbox" name="confirmed" required> 거래처와 전체 차량 공유 범위를 확인했습니다.</label></p>
  <button type="submit" class="btn btn-primary" disabled>전 항차 조회 링크 발급</button><p role="status"></p></form>`,
  onMount(el,close){
   const form=el.querySelector('form'),{customer,confirmed,days}=form.elements,button=form.querySelector('button');
   const scope=()=>available.filter(r=>r.customer===customer.value);
   const update=()=>{
    confirmed.checked=false;button.disabled=true;
    el.querySelector('[data-extent]').textContent=customer.value?brandLabel(brand)+' · '+customer.value+' · 현재 '+scope().length+'대':'거래처를 선택하세요.';
   };
   customer.onchange=update;update();
   confirmed.onchange=()=>{button.disabled=!confirmed.checked||!scope().length;};
   form.onsubmit=async e=>{
    e.preventDefault();
    const ids=scope().map(r=>r.id);
    if(saving||!confirmed.checked||!ids.length||!form.reportValidity())return;
    saving=button.disabled=customer.disabled=confirmed.disabled=true;
    try{
     const grant=await workspaceRpc('mm_truck_contact_dashboard',{p_ids:ids,p_days:Number(days.value)});
     if(!protectedTruck(grant)||grant.brand!==brand||grant.customer!==customer.value)throw Error('발급 범위를 다시 확인하세요.');
     saving=false;close();await onCreated(grant);
    }catch(error){if(el.isConnected)form.querySelector('[role=status]').textContent=error.message;else toast(error.message,'error');}
    finally{saving=button.disabled=customer.disabled=confirmed.disabled=false;}
   };
  }});
}
const expiry=g=>new Date(g.expiresAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'short'});
export function manageContacts(g,refresh){
 if(!protectedTruck(g))throw Error('기존 벤츠 링크는 별도 인증 링크를 만들어 주세요.');
 return openCustomerContacts({id:g.id,label:label(g),truck:true,expired:!active(g)},refresh);
}
function showAddress(g){
 const link=new URL('truck-customer/',location.href);link.hash=new URLSearchParams({scope:g.id});
 openModal({title:'담당자 로그인 링크',sub:label(g),body:`<p>등록된 담당자만 문자 인증 후 조회할 수 있습니다.</p>
 <textarea class="textarea" readonly aria-label="로그인 링크">${esc(link.href)}</textarea>
 <button type="button" class="btn btn-primary">링크 복사</button>`,onMount(el){
 el.querySelector('.modal-body button').onclick=async()=>{try{await navigator.clipboard.writeText(link.href);toast('링크를 복사했습니다.');}catch{el.querySelector('textarea').select();toast('선택한 주소를 복사하세요.');}};
 }});
}
export default async function render(view,{params}={}){
 if(sharedSession()?.role!=='admin'){view.textContent='관리자만 담당자 계정을 관리할 수 있습니다.';return;}
 let filter=params?.get('brand')==='Volvo'?'Volvo':'Mercedes-Benz',grants=[],rows=[],counts={},busy=false;
 view.innerHTML=`<section class="card card-pad">
 <div class="row"><h2>상용트럭 담당자 계정 관리</h2><button class="btn" id="ta-refresh">새로고침</button></div>
 <div class="row"><a class="btn" href="#/commercial-volvo">볼보 운송 관리</a><a class="btn" href="#/commercial-trucks">벤츠 운송 관리</a></div>
 <p>브랜드별 운송 관리에서 거래처를 지정해 대시보드를 발급하세요. 문자 인증 담당자는 해당 거래처의 모든 항차와 신규 등록 차량을 조회합니다.</p>
 <div class="row" id="ta-tabs"></div><p role="status"></p><div id="ta-list"></div></section>`;
 const get=id=>view.querySelector('#ta-'+id),status=view.querySelector('[role=status]');
 function draw(){
  get('tabs').innerHTML=brands.map(k=>`<button data-brand="${k}" class="btn btn-sm ${filter===k?'btn-primary':''}" aria-pressed="${filter===k}">${brandLabel(k)}</button>`).join('');
  const list=grants.filter(g=>filter===g.brand);
  const renderRow=g=>{
   const vehicles=grantRows(g,rows);
   const guarded=protectedTruck(g),valid=active(g),n=counts?.[g.id]??(counts?0:null);
   const state=valid?(guarded?'문자 인증':'기존 링크'):g.revokedAt?'회수됨':'만료됨';
   return `<tr><td><strong>${esc(g.customer)}</strong><br>${esc(g.brand)}</td>
   <td><details><summary>${esc(scopeLabel(g,rows))}</summary>${vehicles.map(r=>[r.vin,r.model,r.vessel,r.voyage,r.eta].filter(Boolean).map(esc).join(' · ')).join('<br>')}</details></td>
   <td>${esc(state)}<br>${esc(expiry(g))}</td>
   <td>${guarded?n===null?'확인 지연':n===0?'<strong>미등록</strong>':n+'명':'계정 미사용'}</td>
   <td>${guarded?`<button class="btn btn-sm ${valid?'btn-primary':''}" data-manage="${esc(g.id)}">${!valid?'계정 정리':n===0?'담당자 등록':'계정 관리'}</button>
   ${valid?'<button class="btn btn-sm" data-address="'+esc(g.id)+'">링크 보기</button>':''}`:
   valid?`<button class="btn btn-sm" data-companion="${esc(g.id)}">인증 링크 추가</button>`:'—'}</td></tr>`;
  };
  const table=items=>items.length?`<div class="layout-overflow-auto-e2c857"><table class="data layout-width-100--b600d0"><thead><tr><th>거래처 · 브랜드</th><th>조회 범위 · 차량 확인</th><th>인증 방식 · 만료</th><th>사용 계정</th><th>관리</th></tr></thead><tbody>${items.map(renderRow).join('')}</tbody></table></div>`:'<p>사용 가능한 대시보드가 없습니다. 해당 브랜드의 운송 관리에서 발급하세요.</p>';
  const old=list.filter(g=>!active(g));
  get('list').innerHTML=table(list.filter(active))+(old.length?`<details><summary>만료·회수 이력 ${old.length}건</summary>${table(old)}</details>`:'');
  status.textContent=counts?'':'계정 수 확인이 지연됩니다. 계정 관리에서 직접 확인하세요.';
 }
 async function reload(){
  if(busy)return;busy=true;status.textContent='담당자와 차량 정보를 확인하고 있습니다…';
  try{
   const [data,n]=await Promise.all([sharedCall('truck.list'),workspaceRpc('mm_customer_account_counts',{},{timeoutMs:5000}).catch(()=>null)]);
   if(!view.isConnected||!get('list'))return;
   rows=data.rows;grants=data.grants.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));counts=n;draw();
  }catch(err){status.textContent=err.message;}finally{busy=false;}
 }
 get('refresh').onclick=reload;
 get('tabs').onclick=e=>{if(e.target.hasAttribute('data-brand')){filter=e.target.dataset.brand;draw();}};
 get('list').onclick=async e=>{
  const b=e.target.closest('button');if(!b||b.disabled||busy)return;
  const {manage,address,companion:other}=b.dataset,g=grants.find(v=>v.id===(manage||address||other));if(!g||g.brand!==filter)return;
  b.disabled=true;
  try{if(manage)await manageContacts(g,reload);else if(active(g)){if(address)showAddress(g);else issueDashboard({brand:g.brand,customer:g.customer,rows:rows.filter(r=>r.customer===g.customer),onCreated:async made=>{await reload();await manageContacts(made,reload);}});}else await reload();}
  catch(err){toast(err.message,'error');}finally{b.disabled=false;}
 };
 await reload();
}
