import {openModal,esc,todayStr} from '../core/utils.js';
import {downloadTeslaDoc} from '../core/incident-tesla.js';

export function reviewTeslaDoc(item,photos,allowed){
  if(!allowed())throw Error('관리자와 안전 담당자만 작성할 수 있습니다.');
  const r=item.report||{};
  const columns=['개선계획 및 조치사항','담당자','일정','현황','비고'];
  const field=(k,label,v='',type='text')=>`<label class="field ${type==='area'?'full':''}"><span>${label}</span>${type==='area'?`<textarea class="textarea" rows="3" data-key="${k}">${esc(v||'')}</textarea>`:`<input class="input" data-key="${k}" type="${type}" value="${esc(v||'')}">`}</label>`;
  const thumb=(p,i)=>p.unavailable||!/^data:image\/(?:jpeg|jpg|png|webp);base64,/i.test(p.dataUrl||'')?
    `<span class="text-red">사진 ${i+1} 확인 불가</span>`:
    `<label><input type="checkbox" data-photo-index="${i}"> 사진 ${i+1} <img width="96" src="${esc(p.dataUrl)}" alt="현장사진 ${i+1}"></label>`;
  let busy=false;
  openModal({title:'테슬라 고객사 사고보고서',size:'wide',sub:'Word 문서 전용 편집 · 사고 원장에 저장하거나 고객에게 자동 전송하지 않습니다.',
    canDismiss:()=>!busy,
    body:`<p>고객에게 전달할 내용과 사진만 남겨 주세요. 연락처, 비용, 내부 검토 내용이 포함되지 않았는지 확인하세요.</p>
      <div class="form-grid">
      ${field('reportDate','보고일',todayStr(),'date')}${field('title','사고명','테슬라 상품차량 '+(item.type||'사고'))}
      ${field('day','사고일',item.date,'date')}${field('time','발생 시각',r.time,'time')}
      ${field('place','사고 장소',r.place)}${field('model','모델명',r.productLabel||item.model)}
      ${field('vin','차대번호',item.vin)}${field('damage','파손 부위',r.property)}
      ${field('cause','사고 원인',r.cause,'area')}${field('description','사고 경위',item.description,'area')}
      ${field('progress','진행 사항 · 줄바꿈으로 구분','','area')}</div>
      <h3>현장사진 선택</h3><div class="toolbar">${photos.map(thumb).join('')||'등록된 사진이 없습니다.'}</div>
      <h3>개선 계획 및 조치 완료 사항</h3>
      ${[0,1,2,3].map(i=>`<details ${i===0?'open':''}><summary>조치 ${i+1}</summary><div class="form-grid">${columns.map((title,j)=>field('plan'+i+'_'+j,title,'',j===0?'area':'text')).join('')}</div></details>`).join('')}
      <p><label><input type="checkbox" data-review-ok> 테슬라 대상 차량과 외부 제공할 내용·사진을 확인했습니다.</label></p><p role="alert" class="text-red"></p>`,
    foot:'<button class="btn" data-close>취소</button><button type="button" class="btn btn-primary" data-docx disabled>Word 받기</button>',
    onMount(el,close){
      const q=s=>el.querySelector(s),button=q('[data-docx]'),checked=q('[data-review-ok]');
      el.addEventListener('input',e=>{if(e.target!==checked)checked.checked=false;button.disabled=busy||!checked.checked;});
      button.onclick=async()=>{
        if(busy||!checked.checked||!allowed())return;
        const data=Object.fromEntries([...el.querySelectorAll('[data-key]')].map(x=>[x.dataset.key,x.value.trim()]));
        if(!data.day||!data.reportDate||!data.title||!data.description){q('[role=alert]').textContent='보고일, 사고일, 사고명, 사고 경위를 확인하세요.';return;}
        const chosen=[...el.querySelectorAll('[data-photo-index]:checked')].map(e=>photos[Number(e.dataset.photoIndex)]);
        busy=true;button.disabled=true;button.textContent='작성 중…';q('.modal-body').inert=true;
        try{
          await downloadTeslaDoc(data,chosen,s=>{button.textContent=s;});busy=false;close();
        }catch(e){q('[role=alert]').textContent=e.message||'양식을 확인하고 다시 시도하세요.';}
        finally{busy=false;button.disabled=false;button.textContent='Word 받기';q('.modal-body').inert=false;}
      };
    }
  });
}
