import {directoryKey,primaryDriverId,installDirectoryLinks,matchingPlateCandidate} from '../core/driver-directory.js';
import {validDriverName} from '../core/driver-master.js';
import {workspaceRpc} from '../core/supabase-session.js';
import {esc,openModal,confirmBox} from '../core/utils.js';

const rpc=(action,input={})=>workspaceRpc('tms_directory_review',{p_action:action,p_input:input});
export function openDirectoryReview(drivers,equipment,refresh){
 const groups=new Map();
 for(const d of drivers.filter(d=>validDriverName(d.name))){
   const key=directoryKey(d.name);
   if(!groups.has(key))groups.set(key,[]);groups.get(key).push(d);
 }
 const duplicates=[...groups].filter(([,ds])=>ds.length>1);
 const statusNames=drivers.filter(d=>!validDriverName(d.name));
 const plates=drivers.flatMap(d=>equipment.filter(e=>(e.driverId===d.id||directoryKey(e.driverName)===directoryKey(d.name))&&matchingPlateCandidate(d.vehicleNo,e.plateNo)).map(e=>[d,e]));
 const label=d=>[d.name,d.company,d.vehicleNo||'차량 미등록',d.phone?'휴대폰 끝 '+String(d.phone).replace(/\D/g,'').slice(-4):'전화 미등록',d.id].filter(Boolean).join(' · ');
 const options=ds=>ds.map(d=>'<option value="'+esc(d.id)+'">'+esc(label(d))+'</option>').join('');
 const byId=new Map(drivers.map(d=>[d.id,d]));
 openModal({title:'기사 중복·변경 확인',size:'wide',body:'<p>근무 이력과 연락처를 대조한 뒤 현재 사용할 대표 기사를 선택하세요. 대표 연결은 과거 운송의 원래 기사번호와 기사 앱 로그인 계정을 보존합니다.</p>'+
 duplicates.map(([name,ds])=>'<details><summary>'+esc(name)+' · '+ds.length+'개 기록</summary><label><input type="checkbox" data-batch> 이 두 기록을 동일 기사 연결 대상으로 선택</label><label>확인할 기록<select class="select" data-source>'+options(ds)+'</select></label><label>대표로 사용할 기록<select class="select" data-target><option value="">대표 기사 직접 선택</option>'+options(ds)+'</select></label><p>'+ds.map(d=>esc(label(d))+(primaryDriverId(d.id)!==d.id?' → '+esc(label(byId.get(primaryDriverId(d.id))||d)):'')).join('<br>')+'</p><label>확인 사유<input class="input" maxlength="240" data-reason placeholder="예: 승무 변경일과 인사 명부 대조"></label><button class="btn btn-primary" data-choice="same">동일 기사로 연결</button> <button class="btn" data-choice="separate">다른 기사로 기록</button> <button class="btn" data-choice="reset">대표 연결 해제</button> <button class="btn" data-history>확인 이력</button><p role="status"></p></details>').join('')+
 '<details><summary>기사 외 상태·업체 표기 '+statusNames.length+'건</summary>'+statusNames.map(d=>esc(d.name)).join(' · ')+'</details><details><summary>차량번호 글자 누락 후보 '+plates.length+'건</summary>'+plates.map(([d,e])=>'<p>'+esc(d.name)+' · 명부 '+esc(d.vehicleNo)+' / 장비 '+esc(e.plateNo)+' <a class="btn" data-equipment href="#/equipment?q='+encodeURIComponent(e.plateNo)+'">장비 명부 확인</a></p>').join('')+'</details>',
 foot:'<button class="btn btn-primary" data-batch-save>체크한 연결 제안 확인</button><button class="btn" data-close>닫기</button>',onMount(el,close){
   const batch=el.querySelector('[data-batch-save]');
   batch.onclick=async()=>{
     const chosen=[...el.querySelectorAll('[data-batch]:checked')].map(check=>{
       const group=check.closest('details'),a=byId.get(group.querySelector('[data-source]').value),b=byId.get(group.querySelector('[data-target]').value);
       return {check,a,b,group,reason:group.querySelector('[data-reason]').value.trim()};
     });
     if(!chosen.length){batch.textContent='먼저 연결 제안을 체크하세요';return;}
     if(chosen.some(({a,b,reason})=>!a||!b||a===b||!reason)){batch.textContent='각 행에서 서로 다른 기록과 확인 사유를 지정하세요';return;}
     const affiliation=d=>String(d.company||d.affiliation||'').trim().toLowerCase();
     if(chosen.some(({a,b})=>affiliation(a)&&affiliation(b)&&affiliation(a)!==affiliation(b))){
       batch.textContent='소속이 다른 동명 기록은 변경 이력을 개별 확인하세요';return;
     }
     if(!await confirmBox(chosen.map(({a,b})=>label(a)+' → '+label(b)).join(' / '),{title:'선택한 '+chosen.length+'쌍을 동일 기사로 연결할까요?',ok:'확인한 기사만 연결'}))return;
     batch.disabled=true;
     try{
       for(const {a,b,check,group,reason} of chosen){
         try{
           const history=await rpc('history',{source:a.id});
           const latest=history.find(h=>(h.source_id===a.id&&h.target_id===b.id)||(h.source_id===b.id&&h.target_id===a.id));
           if(latest?.choice==='separate')throw Error('다른 기사로 확인된 기록입니다. 일괄 연결에서 제외하세요.');
           await rpc('save',{source:a.id,target:b.id,choice:'same',reason,sourceName:a.name,targetName:b.name,sourcePhone:a.phone||'',targetPhone:b.phone||'',sourcePlate:a.vehicleNo||'',targetPlate:b.vehicleNo||''});
         }
         catch(e){group.querySelector('[role=status]').textContent=e.message;group.open=true;break;}
         check.checked=false;group.querySelector('[role=status]').textContent='대표 기사 연결 완료';
       }
       installDirectoryLinks(await rpc('links'));
       if(!el.querySelector('[data-batch]:checked')){close();refresh();}
     }catch(e){batch.textContent=e.message;}finally{batch.disabled=false;}
   };
   el.querySelectorAll('[data-equipment]').forEach(a=>a.onclick=()=>close());
   for(const group of el.querySelectorAll('details:has([data-source])')){
     const source=group.querySelector('[data-source]'),target=group.querySelector('[data-target]'),msg=group.querySelector('[role=status]');
     const check=group.querySelector('[data-batch]');
     const resetChoice=()=>{check.checked=false;group.querySelector('[data-reason]').value='';msg.textContent='';};
     source.onchange=()=>{target.value='';resetChoice();};
     target.onchange=resetChoice;
     group.querySelector('[data-history]').onclick=async()=>{try{const h=await rpc('history',{source:source.value});msg.textContent=h.map(e=>e.at.slice(0,10)+' · '+({same:'대표 연결',reset:'연결 해제',separate:'별도 인물'}[e.choice])+' · '+e.reason).join(' / ')||'확인 이력이 없습니다.';}catch(e){msg.textContent=e.message;}};
     group.querySelectorAll('[data-choice]').forEach(btn=>btn.onclick=async()=>{
       const a=byId.get(source.value),b=byId.get(target.value),choice=btn.dataset.choice,reason=group.querySelector('[data-reason]').value.trim();
       if(!a||!b||a===b||!reason){msg.textContent='서로 다른 두 기록과 확인 사유를 선택하세요.';return;}
       if(!await confirmBox(label(a)+' → '+label(b)+' · '+reason,{title:btn.textContent,ok:'확인 후 저장'}))return;
       btn.disabled=true;
       try{await rpc('save',{source:a.id,target:b.id,choice,reason,sourceName:a.name,targetName:b.name,sourcePhone:a.phone||'',targetPhone:b.phone||'',sourcePlate:a.vehicleNo||'',targetPlate:b.vehicleNo||''});installDirectoryLinks(await rpc('links'));close();refresh();}
       catch(e){msg.textContent=e.message;btn.disabled=false;}
     });
   }
 }});
}
