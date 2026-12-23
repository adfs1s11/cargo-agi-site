import {workspaceRpc} from '../core/supabase-session.js';
import {koreaTime,sheetRunLabel} from '../core/workspace-freshness.js';
import {addDays} from '../core/utils.js';

export function mountSheetRefresh(host,onComplete=()=>{},onRequest=()=>{}){
  const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  host.innerHTML='<h3>서버에서 배차 갱신</h3><p>오늘·내일은 운송일과 차량 식별번호가 한 건씩 일치하면 미출발 배차의 수기 수정도 시트 기준으로 갱신합니다. 기사 공개·확정 편성·운행·마감 건과 중복은 보호합니다. 반영 전후는 배차판의 시트 변경 이력에서 확인하세요.</p><div class="row"><button type="button" class="btn btn-primary" data-offset="0">오늘 갱신</button><button type="button" class="btn btn-ghost" data-offset="1">내일 갱신</button><button type="button" class="btn btn-ghost" data-resume hidden>진행 결과 다시 확인</button></div><p role="status" aria-live="polite"></p>';
  const buttons=[...host.querySelectorAll('[data-offset]')],resume=host.querySelector('[data-resume]'),note=host.querySelector('[role=status]');
  let pending=null,busy=false;
  async function run(day,id){
    if(busy)return;
    busy=true; onRequest(day,true); [...buttons,resume].forEach(b=>b.disabled=true);
    resume.hidden=true;
    note.textContent=day+' · 서버 대조 상태 확인 중…';
    const until=Date.now()+110000;
    try{
      while(host.isConnected){
        const job=await workspaceRpc('mm_sheet_refresh_day',{p_day:day,p_run:id},{timeoutMs:12000});
        if(!host.isConnected)return;
        id=job.id; pending={day,id};
        if(job.status==='verified'){
          note.textContent=day+' · '+koreaTime(job.finished)+' 대조 완료 · 원본 '+job.reviewed+'행 · 자동 반영 신규 '+job.inserted+'건 · 변경 '+job.updated+'건 · 확인 필요 '+job.held+'행'
            +(job.held?' · 원본에서 빠진 기존 기록과 실기사 대기 등도 확인 대상에 포함됩니다.':'')
            +(job.editing?' (구글시트 편집 중 변경이 확인된 '+job.editing+'행은 다음 갱신에서 다시 확인합니다.)':'');
          pending=null;
          onComplete({...job,day});
          return;
        }
        if(job.status!=='running'&&job.status!=='queued'){
          note.textContent=day+' · '+sheetRunLabel(job)+' · 원본을 확인한 후 다시 갱신할 수 있습니다.';
          pending=null;
          return;
        }
        if(Date.now()>=until){note.textContent=day+' · 서버 대조 결과를 기다리고 있습니다. 잠시 후 진행 결과를 다시 확인하세요.';return;}
        note.textContent=day+' · '+sheetRunLabel(job)+' · 창을 닫아도 서버에서 계속합니다.';
        await new Promise(resolve=>setTimeout(resolve,3500));
      }
    }catch(error){
      if(host.isConnected)note.textContent=day+' · '+error.message+(pending?' · 진행 결과를 다시 확인하세요.':'');
    }finally{
      busy=false; onRequest(day,false); [...buttons,resume].forEach(b=>b.disabled=false);resume.hidden=!pending;
    }
  }
  buttons.forEach(b=>{b.onclick=()=>{pending=null;return run(addDays(today(),Number(b.dataset.offset)),null);};});
  resume.onclick=()=>pending&&run(pending.day,pending.id);
}
