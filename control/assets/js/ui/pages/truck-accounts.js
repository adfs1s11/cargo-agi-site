import {sharedCall,sharedSession} from '../../core/shared-auth.js';
import {workspaceRpc} from '../../core/supabase-session.js';
import {esc,openModal,toast} from '../../core/utils.js';
import {openCustomerContacts} from './customer-contacts.js';

export const protectedTruck=g=>g.brand==='Volvo'||g.contactOnly===true;
export const createDashboard=(ids,days)=>workspaceRpc('mm_truck_contact_dashboard',{p_ids:ids,p_days:days});
const active=g=>!g.revokedAt&&Date.parse(g.expiresAt)>Date.now();
const label=g=>[g.brand,g.customer,g.ids.length+'대'].join(' · ');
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
function companion(g,reload){
 openModal({title:'벤츠 담당자 인증 링크 추가',sub:label(g),body:`<p>기존 링크는 유지됩니다. 같은 차량을 조회할 별도 링크를 만든 후 담당자를 등록하세요.</p>
 <form><label>유효기간(일) <input type="number" value="7" required min="1" max="90"></label>
 <button class="btn btn-primary" type="submit">인증 링크 만들기</button><p role="status"></p></form>`,onMount(el,close){
 el.querySelector('form').onsubmit=async e=>{
  e.preventDefault();const b=e.target.querySelector('button');if(b.disabled)return;b.disabled=true;
  try{const made=await createDashboard(g.ids,Number(e.target.querySelector('input').value));close();await reload();await manageContacts(made,reload);}
  catch(error){if(el.isConnected){el.querySelector('[role=status]').textContent=error.message;b.disabled=false;}else toast(error.message,'error');}
 };
 }});
}
export default async function render(view,{params}={}){
 if(sharedSession()?.role!=='admin'){view.textContent='관리자만 담당자 계정을 관리할 수 있습니다.';return;}
 let filter=params?.get('brand')||'',grants=[],rows=[],counts={},busy=false;
 view.innerHTML=`<section class="card card-pad">
 <div class="row"><h2>상용트럭 담당자 계정 관리</h2><button class="btn" id="ta-refresh">새로고침</button></div>
 <div class="row"><a class="btn" href="#/commercial-volvo">볼보 차량 선택</a><a class="btn" href="#/commercial-trucks">벤츠 차량 선택</a></div>
 <p>발급된 대시보드에서 담당자를 등록하세요. 새로 만들 때는 차량을 선택한 뒤 ‘담당자 대시보드 발급’을 누르세요.</p>
 <div class="row" id="ta-tabs"></div><p role="status"></p><div id="ta-list"></div></section>`;
 const get=id=>view.querySelector('#ta-'+id),status=view.querySelector('[role=status]');
 function draw(){
  get('tabs').innerHTML=['','Volvo','Mercedes-Benz'].map(k=>`<button data-brand="${k}" class="btn btn-sm ${filter===k?'btn-primary':''}" aria-pressed="${filter===k}">${k||'전체'}</button>`).join('');
  const list=grants.filter(g=>!filter||filter===g.brand);
  const renderRow=g=>{
   const vehicles=rows.filter(r=>g.ids.includes(r.id));
   const ships=[...new Set(vehicles.map(r=>[r.vessel,r.voyage,r.eta].filter(Boolean).join(' · ')).filter(Boolean))];
   const guarded=protectedTruck(g),valid=active(g),n=counts?.[g.id]??(counts?0:null);
   const state=valid?(guarded?'문자 인증':'기존 링크'):g.revokedAt?'회수됨':'만료됨';
   return `<tr><td><strong>${esc(g.customer)}</strong><br>${esc(g.brand)}</td>
   <td>${ships.map(esc).join('<br>')}<details><summary>차량 ${g.ids.length}대 확인</summary>${vehicles.map(r=>esc(r.vin)+' · '+esc(r.model)).join('<br>')}</details></td>
   <td>${esc(state)}<br>${esc(expiry(g))}</td>
   <td>${guarded?n===null?'확인 지연':n===0?'<strong>미등록</strong>':n+'명':'계정 미사용'}</td>
   <td>${guarded?`<button class="btn btn-sm ${valid?'btn-primary':''}" data-manage="${esc(g.id)}">${!valid?'계정 정리':n===0?'담당자 등록':'계정 관리'}</button>
   ${valid?'<button class="btn btn-sm" data-address="'+esc(g.id)+'">링크 보기</button>':''}`:
   valid?`<button class="btn btn-sm" data-companion="${esc(g.id)}">인증 링크 추가</button>`:'—'}</td></tr>`;
  };
  const table=items=>items.length?`<div class="layout-overflow-auto-e2c857"><table class="data layout-width-100--b600d0"><thead><tr><th>거래처 · 브랜드</th><th>선명 · 항차 · 입항일</th><th>인증 방식 · 만료</th><th>사용 계정</th><th>관리</th></tr></thead><tbody>${items.map(renderRow).join('')}</tbody></table></div>`:'<p>사용 가능한 대시보드가 없습니다. 위에서 브랜드별 차량을 선택하세요.</p>';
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
  const {manage,address,companion:other}=b.dataset,g=grants.find(v=>v.id===(manage||address||other));if(!g)return;
  b.disabled=true;
  try{if(manage)await manageContacts(g,reload);else if(active(g)){if(address)showAddress(g);else companion(g,reload);}else await reload();}
  catch(err){toast(err.message,'error');}finally{b.disabled=false;}
 };
 await reload();
}
