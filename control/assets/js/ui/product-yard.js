import {esc,openModal,loadWorkbookLibrary} from '../core/utils.js';
import {workspaceRpc} from '../core/supabase-session.js';
import {readServerPeriod} from '../core/supabase-cloud.js';
import {parseYardWorkbook,yardIndex,yardMatch} from '../core/product-yard.js';

export const readYard=day=>workspaceRpc('mm_staff_yard',{p_day:day});
export function openProductYard(day,onSaved=()=>{},mobile=false){
 const body='<p>배차판은 직접 입력한 위치를 우선합니다. 벤츠는 SONA의 지역 / 위치 / 번호를 연결하고, 위치가 없으면 별도 위치 엑셀을 사용합니다. 배차 시트의 위치 열은 제외합니다.</p><label>운송일<input type="date" data-day value="'+esc(day)+'"></label><label>상품차량 차대번호<input data-vin maxlength="17" autocomplete="off" placeholder="VIN 17자리"></label><button class="btn" data-find>차량 확인</button><p data-vehicle></p><div data-entry hidden><label>현재 위치<input data-pos maxlength="120" placeholder="구역-열-칸"></label><button class="btn btn-primary" data-save>현장 위치 저장</button></div>'+
 (mobile?'':'<hr><h3>브랜드 공통 위치 업로드</h3><a class="btn" href="./templates/product-yard.xlsx" download="상품차량_위치_공통양식.xlsx">공통 엑셀 양식 다운로드</a><p>운송일, 차대번호 17자리, 차량위치를 입력하세요. 한 파일에 여러 날짜와 브랜드를 함께 넣을 수 있습니다.</p><label>공통 양식 또는 기존 MBK 출고 리스트 (.xlsx)<input type="file" accept=".xlsx" data-file></label><div data-preview></div><button class="btn btn-primary" data-import disabled>미리 본 위치 반영</button>')+'<p data-status role="status"></p>';
 openModal({title:'상품차량 위치',body,foot:'<button class="btn" data-close>닫기</button>',onMount(el){
  const q=s=>el.querySelector(s),status=q('[data-status]');let found=null,plan=[],version=0,busy=false;
  const invalidate=()=>{version++;found=null;q('[data-entry]').hidden=true;q('[data-vehicle]').textContent='';};
  q('[data-day]').oninput=q('[data-vin]').oninput=invalidate;
  function bind(selector,fn){const button=q(selector);if(button)button.onclick=async()=>{if(busy)return;busy=true;button.disabled=true;try{await fn();}catch(e){status.textContent=e.message;}finally{busy=false;button.disabled=selector==='[data-import]'&&!plan.length;}};}
  bind('[data-find]',async()=>{
   invalidate();const seq=version,date=q('[data-day]').value,vin=q('[data-vin]').value.trim().toUpperCase();
   if(!date||!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin))throw Error('운송일과 VIN 17자리를 입력하세요.');
   status.textContent='차량 확인 중…';
   const [locations,orders]=await Promise.all([readYard(date),readServerPeriod(date,date,()=>{},['dispatch']).then(r=>r.records.dispatch)]);if(seq!==version)return;
   const idx=yardIndex(locations),record=idx.get(vin);
   const routes=orders.filter(r=>r.date===date&&!r.archivedAt&&(r.vin===vin||yardMatch(idx,r)?.vin===vin));
   if(!routes.length&&!record)throw Error('이 날짜의 배차 또는 업로드 자료에서 VIN을 확인할 수 없습니다.');
   q('[data-vehicle]').textContent=[vin,...routes.map(r=>[r.model,r.origin+' → '+r.destination].filter(Boolean).join(' · ')),!routes.length?'출고 리스트 확인 · 배차 연결 대기':''].filter(Boolean).join(' / ');
   found={date,vin,revision:record?.revision||0};q('[data-pos]').value=record?.position||'';q('[data-entry]').hidden=false;status.textContent='';
  });
  bind('[data-save]',async()=>{if(!found)return;const {date,vin,revision}=found,position=q('[data-pos]').value.trim();if(!position)throw Error('위치를 입력하세요.');
   await workspaceRpc('mm_staff_yard',{p_day:date,p_source:'field',p_rows:[{vin,position,revision}]});invalidate();status.textContent='현장 위치를 저장했습니다.';onSaved(date);
  });
  const file=q('[data-file]');if(!file)return;
  let fileSeq=0;
  file.onchange=async()=>{const seq=++fileSeq;plan=[];q('[data-import]').disabled=true;q('[data-preview]').replaceChildren();const src=file.files[0];if(!src)return;
   try{status.textContent='날짜별 위치 대조 중…';const lib=await loadWorkbookLibrary(),book=lib.read(await src.arrayBuffer(),{type:'array'}),{days,issues}=parseYardWorkbook(book,lib);
    const preview=[],next=[],common=book.SheetNames.includes('차량위치');
    for(const batch of days){if(seq!==fileSeq)return;
     const [locations,period]=batch.rows.length?await Promise.all([readYard(batch.day),common?readServerPeriod(batch.day,batch.day,()=>{},['dispatch']):null]):[[],null];
     const index=yardIndex(locations),linked=new Set();
     if(period)for(const order of period.records.dispatch){
      if(order.archivedAt||order.duplicateOf)continue;
      linked.add(yardMatch(index,order)?.vin||String(order.vin||'').trim().toUpperCase());
     }
     const rows=batch.rows.map(r=>({...r,revision:index.get(r.vin)?.revision||0}));
     const matched=rows.filter(r=>linked.has(r.vin)).length;
     preview.push('<details><summary>'+esc(batch.day)+' · 위치 '+rows.length+'건'+(common?' · 배차 연결 '+matched+'대 · 연결 대기 '+(rows.length-matched)+'대':'')+' · 공란 '+batch.blank+'건 · 중복 '+batch.duplicates+'건 · 확인 필요 '+batch.review+'건</summary>'+rows.map(r=>'<div>'+esc(r.vin)+' · '+esc(r.position)+(index.get(r.vin)?.source==='field'?' · 현장 입력 우선':'')+'</div>').join('')+'</details>');
     for(let offset=0;offset<rows.length;offset+=1000)next.push({day:batch.day,rows:rows.slice(offset,offset+1000)});
    }
    if(seq!==fileSeq)return;plan=next;q('[data-preview]').innerHTML=preview.join('')+issues.map(msg=>'<p>'+esc(msg)+'</p>').join('');
    status.textContent='현장 입력 위치를 우선합니다. 연결 대기 차량은 같은 운송일과 차대번호의 배차가 등록되면 표시됩니다.';q('[data-import]').disabled=!plan.length;
   }catch(e){if(seq===fileSeq)status.textContent=e.message;}
  };
  bind('[data-import]',async()=>{file.disabled=true;let saved=0,same=0;try{while(plan.length){const batch=plan[0];status.textContent=batch.day+' 반영 중…';const res=await workspaceRpc('mm_staff_yard',{p_day:batch.day,p_rows:batch.rows,p_source:'workbook'});plan.shift();saved+=res.saved;same+=res.unchanged;onSaved(batch.day);}
   status.textContent='반영 완료 · 저장 '+saved+'건 · 기존 유지 '+same+'건';
  }catch(e){throw Error('완료한 묶음은 저장됐습니다. 남은 운송일 '+plan[0]?.day+' · '+e.message);}finally{file.disabled=false;}});
 }});
}
