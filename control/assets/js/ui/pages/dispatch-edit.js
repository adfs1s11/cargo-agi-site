import {esc,toast,openModal} from '../../core/utils.js';
import {workspaceRpc,workspaceProfile} from '../../core/supabase-session.js';
import {reloadSupabase} from '../../core/supabase-cloud.js';
export const dispatchEditor=()=>workspaceProfile()?.role==='dispatch';
const fields={
 drivers:[['baseOrigin','기본 출발지'],['skillLevel','숙련도',5],['availableFrom','운행 가능 시작','time'],['availableTo','운행 가능 종료','time'],['stopPreference','하차지 선호','select'],['preferred','선호 권역 · 쉼표로 구분','list'],['avoid','기피 권역 · 쉼표로 구분','list']],
 equipment:[['manufacturer','제조사'],['model','장비 모델'],['capacity','적재 대수',20],['maxLoadKg','최대 적재량 (kg)',100000],['insuranceExpiry','보험 만료일','date'],['inspectionExpiry','검사 만료일','date']],
 products:[['weightKg','중량 (kg)',40000],['lengthMm','전장 (mm)',40000],['widthMm','전폭 (mm)',6000],['heightMm','전고 (mm)',6000],['wheelbaseMm','축거 (mm)',40000],['minSkill','최소 숙련도',5]]
};
export async function editOperational(store,row){
 if(!row||!dispatchEditor())return;
 const call=p=>workspaceRpc('mm_dispatch_field',{p:{store,id:row.id,...p}});
 const route=location.hash;
 let saving=false;
 try{
  const {rev,values}=await call({op:'get'});
  if(route!==location.hash||!dispatchEditor())return;
  const input=([k,label,t])=>{
   const v=values[k]??'';
   const widget=t==='select'?'<select class="select" name="'+k+'">'+Object.entries({'':'미등록',single:'단일 하차 선호',multi:'복수 하차 가능',either:'무관'}).map(([id,text])=>'<option value="'+id+'" '+(v===id?'selected':'')+'>'+text+'</option>').join('')+'</select>':
   '<input class="input" name="'+k+'" type="'+(Number.isInteger(t)?'number" min="1" max="'+t:['date','time'].includes(t)?t:'text')+'" maxlength="80" value="'+esc(String(Array.isArray(v)?v.join(', '):v))+'">';
   return '<label class="field"><span>'+label+'</span>'+widget+'</label>';
  };
  openModal({title:'운영 정보 수정',sub:esc(row.name||row.plateNo||[row.brand,row.model,row.trim].filter(Boolean).join(' ')),canDismiss:()=>!saving,
   body:'<form id="op-fields" class="form-grid">'+fields[store].map(input).join('')+'</form><p role="status" id="op-state">변경한 항목만 저장합니다. 계정과 소속 연결은 관리자가 변경합니다.</p>',
   foot:'<button type="button" class="btn btn-ghost" data-close>취소</button><button class="btn btn-primary" type="submit" form="op-fields">변경 저장</button>',
   onMount(el,close){
    const form=el.querySelector('#op-fields'),state=el.querySelector('#op-state'),btn=el.querySelector('[form=op-fields]');
    const before=new FormData(form);
    form.onsubmit=async event=>{
     event.preventDefault();if(saving)return;
     const patch={};
     for(const [k,label,t] of fields[store]){
      const value=form.elements[k].value.trim();
      if(value===before.get(k))continue;
      if(!value&&(Number.isInteger(t)||t==='date')){state.textContent=label+' 항목을 확인하세요.';return}
      patch[k]=Number.isInteger(t)?Number(value):t==='list'?[...new Set(value.split(',').map(x=>x.trim()).filter(Boolean))]:value;
     }
     if(!Object.keys(patch).length){state.textContent='변경된 항목이 없습니다.';return}
     saving=btn.disabled=true;state.textContent='변경 확인 중…';
     try{
      if(!(await call({op:'save',rev,patch}))?.saved)throw Error('저장 결과를 확인하세요.');
      saving=false;close();toast('변경 사항을 저장했습니다.','success');
      await reloadSupabase().catch(()=>toast('저장 완료 · 목록을 새로 조회하세요.','warn'));
     }catch(e){state.textContent=e.message||'다시 조회 후 확인하세요.';}
     finally{saving=btn.disabled=false}
    };
   }});
 }catch(e){toast(e.message,'error')}
}
