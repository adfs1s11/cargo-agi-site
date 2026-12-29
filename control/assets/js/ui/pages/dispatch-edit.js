import {esc,toast,openModal} from '../../core/utils.js';
import {workspaceRpc,workspaceProfile} from '../../core/supabase-session.js';
import {reloadSupabase} from '../../core/supabase-cloud.js';
export const dispatchEditor=()=>['dispatch','safety'].includes(workspaceProfile()?.role);
const fields={
 drivers:[['baseOrigin','기본 출발지'],['skillLevel','숙련도',5],['availableFrom','운행 가능 시작','time'],['availableTo','운행 가능 종료','time'],['stopPreference','하차지 선호','select'],['preferred','선호 권역 · 쉼표로 구분','list'],['avoid','기피 권역 · 쉼표로 구분','list']],
 equipment:[['manufacturer','제조사'],['model','장비 모델'],['capacity','적재 대수',20],['maxLoadKg','최대 적재량 (kg)',100000],['insuranceExpiry','보험 만료일','date'],['inspectionExpiry','검사 만료일','date']],
 products:[['weightKg','중량 (kg)',40000],['lengthMm','전장 (mm)',40000],['widthMm','전폭 (mm)',6000],['heightMm','전고 (mm)',6000],['wheelbaseMm','축거 (mm)',40000],['minSkill','최소 숙련도',5]]
};
export async function editOperational(store,row){
 if(!dispatchEditor()||!Object.hasOwn(fields,store))return;
 const fresh=!row;
 const identity={drivers:[['name','기사명 *'],['phone','휴대전화 *']],equipment:[['plateNo','차량번호 *'],['type','장비 유형 *'],['structure','장비 구조']],products:[['brand','브랜드 *'],['model','차종 *'],['trim','트림'] ]};
 const items=fresh?[...identity[store],...fields[store]]:fields[store];
 const call=p=>workspaceRpc('mm_dispatch_field',{p:{store,id:row?.id,...p}});
 const route=location.hash;
 let saving=false;
 try{
  const {rev,values}=fresh?{values:{}}:await call({op:'get'});
  if(route!==location.hash||!dispatchEditor())return;
  const input=([k,label,t])=>{
   const v=values[k]??'';
   const widget=t==='select'?'<select class="select" name="'+k+'">'+Object.entries({'':'미등록',single:'단일 하차 선호',multi:'복수 하차 가능',either:'무관'}).map(([id,text])=>'<option value="'+id+'" '+(v===id?'selected':'')+'>'+text+'</option>').join('')+'</select>':
   '<input class="input" name="'+k+'" type="'+(Number.isInteger(t)?'number" min="1" max="'+t:['date','time'].includes(t)?t:'text')+'" maxlength="80" value="'+esc(String(Array.isArray(v)?v.join(', '):v))+'">';
   return '<label class="field"><span>'+label+'</span>'+widget+'</label>';
  };
  openModal({title:fresh?'운영 정보 등록':'운영 정보 수정',sub:fresh?'* 필수 입력 · 계정 발급 및 기사와 차량 연결은 별도 처리합니다.':esc(row.name||row.plateNo||[row.brand,row.model,row.trim].filter(Boolean).join(' ')),canDismiss:()=>!saving,
   body:'<form id="op-fields" class="form-grid">'+items.map(input).join('')+'</form><p role="status" id="op-state">계정과 소속 연결은 관리자가 변경합니다.</p>',
   foot:'<button type="button" class="btn btn-ghost" data-close>취소</button><button class="btn btn-primary" type="submit" form="op-fields">저장</button>',
   onMount(el,close){
    const form=el.querySelector('#op-fields'),state=el.querySelector('#op-state'),btn=el.querySelector('[form=op-fields]');
    const before=new FormData(form);
    form.onsubmit=async event=>{
     event.preventDefault();if(saving)return;
     const patch={};
     for(const [k,label,t] of items){
      const value=form.elements[k].value.trim();
      if(!value&&label.endsWith('*')){state.textContent=label+' 항목을 입력하세요.';return}
      if(value===before.get(k))continue;
      if(!value&&(Number.isInteger(t)||t==='date')){state.textContent=label+' 항목을 확인하세요.';return}
      patch[k]=Number.isInteger(t)?Number(value):t==='list'?[...new Set(value.split(',').map(x=>x.trim()).filter(Boolean))]:value;
     }
     if(!Object.keys(patch).length){state.textContent='변경된 항목이 없습니다.';return}
     saving=btn.disabled=true;state.textContent='변경 확인 중…';
     try{
      if(!(await call({op:fresh?'create':'save',rev,patch}))?.saved)throw Error('저장 결과를 확인하세요.');
      saving=false;close();toast('변경 사항을 저장했습니다.','success');
      await reloadSupabase().catch(()=>toast('저장 완료 · 목록을 새로 조회하세요.','warn'));
     }catch(e){state.textContent=e.message||'다시 조회 후 확인하세요.';}
     finally{saving=btn.disabled=false}
    };
   }});
 }catch(e){toast(e.message,'error')}
}
