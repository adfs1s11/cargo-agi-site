import {matchMany} from '../core/multi-search.js';
import {workspaceRpc,workspaceProfile,credentialPhotoUrl} from '../core/supabase-session.js';
import {qualificationValues} from '../core/driver-qualification.js';
import {registrationValues} from '../core/vehicle-registration.js';
import {calendarDay} from '../core/equipment-management.js';
import {esc,confirmBox} from '../core/utils.js';
export function renderDocumentDeadlines(view,state){
 const params=new URLSearchParams(location.hash.split('?')[1]);
 const today=/^20\d{2}-\d{2}-\d{2}$/.test(params.get('date')||'')?params.get('date'):new Date(Date.now()+9*3600000).toISOString().slice(0,10),now=calendarDay(today),rows=[];
 function add(id,label,type,raw){
  const time=calendarDay(raw),days=time===null?null:(time-now)/86400000;
  rows.push({id,label,type,date:time===null?'':raw,days});
 }
 for(const e of state.equipment){add(e.id,e.plateNo,'차량보험',e.insuranceExpiry);add(e.id,e.plateNo,'차량검사',e.inspectionExpiry||registrationValues(e).inspectionExpiry);}
 for(const d of state.drivers)add(d.id,d.name,'운전면허',qualificationValues(d).licenseExpiry);
 rows.sort((a,b)=>(a.days??Infinity)-(b.days??Infinity)||String(a.label).localeCompare(String(b.label),'ko'));
 view.innerHTML='<section class="card card-pad"><a class="btn" href="#/safety">안전점검 현황</a><h2>만료 일정</h2><label>기준 <select class="select"><option value="due">만료·30일 이내</option><option value="vehicle30">차량 · 향후 30일 이내</option><option value="unknown">기한 확인 필요</option><option value="all">전체</option></select></label> <label>대상 검색 <input class="input" type="search" placeholder="차량번호 또는 기사명"></label><div data-list></div></section><section class="card card-pad" data-review></section>';
 if(params.get('filter')==='vehicle30')view.querySelector('select').value='vehicle30';
 const draw=()=>{const mode=view.querySelector('select').value,search=view.querySelector('input').value.trim();
  const filtered=rows.filter(r=>(mode==='all'||(mode==='vehicle30'?r.type!=='운전면허'&&r.days!==null&&r.days>=0&&r.days<=30:mode==='due'?r.days!==null&&r.days<=30:r.days===null))&&matchMany(String(r.label||'').replace(/\s/g,''), search));
  view.querySelector('[data-list]').innerHTML='<p>'+filtered.length+'건 · '+esc(today)+' 기준</p><table class="data"><thead><tr><th>기사·차량</th><th>종류</th><th>만료일</th><th>상태</th></tr></thead><tbody>'+filtered.map(r=>'<tr><td>'+esc(r.label||'미입력')+'</td><td>'+r.type+'</td><td>'+esc(r.date||'미입력')+'</td><td>'+esc(r.days===null?'기한 확인 필요':r.days<0?'만료 '+(-r.days)+'일 경과':r.days===0?'오늘 만료':r.days+'일 남음')+'</td></tr>').join('')+'</tbody></table>';};
 view.querySelector('select').onchange=view.querySelector('input').oninput=draw;draw();
 if(!['admin','safety'].includes(workspaceProfile()?.role))return;
 const box=view.querySelector('[data-review]'), labels={plateNo:'차량번호',vin:'차대번호',model:'차명',manufacturedAt:'제작연월',firstRegisteredAt:'최초등록일',inspectionExpiry:'검사 만료일',insuranceExpiry:'보험 만료일',licenseExpiry:'면허 갱신기한'};
 async function refresh(){
  box.innerHTML='<h2>기사 제출 서류 검토</h2><p role="status">조회 중…</p>';
  const msg=box.querySelector('p');
  try{const queue=await workspaceRpc('tms_doc_queue');if(!box.isConnected)return;
   msg.textContent=queue.length?'접수순 '+queue.length+'건 · 사진을 확인한 뒤 처리하세요.':'검토를 기다리는 서류가 없습니다.';
   for(const d of queue){const card=document.createElement('article');card.className='card card-pad';const title={registration:'등록증',insurance:'보험증명서',license:'운전면허증'}[d.kind];
    card.innerHTML='<h3>'+esc([d.driver,d.plate,title].filter(Boolean).join(' · '))+'</h3><table class="data"><thead><tr><th>항목</th><th>원장</th><th>제출값</th></tr></thead><tbody>'+Object.entries(d.fields).map(([k,v])=>'<tr><td>'+esc(labels[k]||k)+'</td><td>'+esc(d.current[k]||'미입력')+'</td><td>'+esc(v)+'</td></tr>').join('')+'</tbody></table><button class="btn" data-photo>증빙 사진 보기</button> <button class="btn btn-primary" data-ok disabled>원장 반영</button> <button class="btn" data-back>반려</button><p role="status"></p>';
    const info=card.querySelector('p'),ok=card.querySelector('[data-ok]');
    card.querySelector('[data-photo]').onclick=async()=>{try{const img=document.createElement('img');img.alt='기사 제출 서류';img.className='doc-evidence';img.referrerPolicy='no-referrer';img.onload=()=>{ok.disabled=false;};img.onerror=()=>{info.textContent='사진을 열지 못했습니다. 다시 확인하세요.';};img.src=await credentialPhotoUrl(d.path);info.replaceChildren(img);}catch(e){info.textContent=e.message;}};
    const review=async approve=>{if(!await confirmBox(approve?'제출된 항목을 원장에 반영할까요?':'이 서류를 반려하고 기사에게 재접수를 요청할까요?'))return;
     for(const b of card.querySelectorAll('button'))b.disabled=true;
     try{await workspaceRpc('tms_doc_review',{p_id:d.id,p_approve:approve});
      if(approve){for(const [k,v] of Object.entries(d.fields)){const type={insuranceExpiry:'차량보험',inspectionExpiry:'차량검사',licenseExpiry:'운전면허'}[k];
       if(type){const r=rows.find(r=>r.type===type&&r.id===d.target);if(r){r.date=v;r.days=(calendarDay(v)-now)/86400000;}}}draw();}
      await refresh();}catch(e){info.textContent=e.message;for(const b of card.querySelectorAll('button'))b.disabled=false;}};
    ok.onclick=()=>review(true);card.querySelector('[data-back]').onclick=()=>review(false);box.append(card);}
  }catch(e){msg.textContent='서류 목록 조회 실패 · '+e.message;const b=document.createElement('button');b.className='btn';b.textContent='다시 조회';b.onclick=refresh;box.append(b);}
 }
 refresh();
}
