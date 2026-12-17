import {matchMany} from '../assets/js/core/multi-search.js';
import {scanPortPhoto,scanYardFrame} from './port-work.js?v=20261211-gm-load';

export function labelVins(raw){
  let value=String(raw??'');
  try{value=decodeURIComponent(value);}catch{/* Some labels contain literal percent signs. */}
  return [...new Set(value.toUpperCase().split(/[^A-Z0-9]+/).filter(token=>/^[A-HJ-NPR-Z0-9]{17}$/.test(token)))];
}

export function renderGwangmyeong(host,{rpc,signal,onDirty}){
  host.innerHTML=`<section class="gm-route"><h1>테슬라 출고장 · 광명 상차</h1>
    <label>운송 구간<select data-group></select></label>
    <ol class="gm-steps"><li>1 상차</li><li>2 출발</li><li>3 도착</li></ol>
    <p data-count></p><div data-trips></div><button type="button" data-refresh>명단 다시 조회</button>
    <fieldset data-work hidden><legend data-turn>이번 상차</legend>
      <button type="button" data-camera>QR 연속 촬영</button><video muted playsinline hidden></video>
      <label class="camera-action">차대번호 촬영<input class="camera-input" type="file" accept="image/*" capture="environment" data-photo></label>
      <label>차대번호 검색<input type="search" data-search placeholder="VIN 전체 또는 끝자리"></label>
      <div data-list class="gm-list"></div><h2>선택한 차량</h2><div data-cart></div>
      <button type="button" data-next>선택 차량 점검</button>
    </fieldset>
    <fieldset data-inspect hidden><legend>선택한 모든 차량을 확인하세요</legend>
      <div data-review></div>
      <label><input type="checkbox" name="vin"> 실물 VIN과 운송 구간 확인</label>
      <label><input type="checkbox" name="condition"> 외관 점검 및 이상 유무 확인</label>
      <label><input type="checkbox" name="secured"> 차량 고정 상태 확인</label>
      <button type="button" data-submit>점검 완료 · 상차 보고</button>
      <button type="button" data-back class="secondary">선택 수정</button>
    </fieldset><p role="status" aria-live="polite"></p></section>`;
  const q=s=>host.querySelector(s), el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
  const status=t=>{q('[role=status]').textContent=t;};
  const pick=q('[data-group]'),work=q('[data-work]'),inspect=q('[data-inspect]'),video=q('video');
  let groups=[],group,selected=new Map(),request=null,stream=null,scanEpoch=0,loadSeq=0,busy=false,uncertain=false;
  const stop=()=>{scanEpoch++;stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;video.hidden=true;q('[data-camera]').textContent='QR 연속 촬영';};
  signal.addEventListener('abort',stop,{once:true});
  function clear(){stop();selected.clear();request=null;uncertain=false;inspect.hidden=true;onDirty(false);for(const c of inspect.querySelectorAll('input'))c.checked=false;}
  function choose(vin,method){
    if(busy||uncertain||!group||!inspect.hidden)return;
    const car=group.cars.find(c=>c.vin===vin);
    if(!car)return status('오늘 이 광명 운송 묶음에 없는 VIN입니다. 배차팀에 확인하세요.');
    if(car.claimed)return status('이미 '+(car.by||'다른')+' 기사가 상차 보고한 차량입니다.');
    if(car.locked)return status('원장 또는 운행 상태가 바뀌었습니다. 배차팀에 확인하세요.');
    if(selected.has(vin))return status('이미 선택된 차량입니다.');
    const limit=group.limit||0;
    if(selected.size>=limit)return status('이번 보고는 최대 '+limit+'대까지 선택할 수 있습니다.');
    selected.set(vin,method);onDirty(true);
    if(selected.size===limit)stop();
    status(selected.size===limit?'상차 한도에 도달했습니다. 선택 차량을 점검하세요.':vin.slice(-6)+' 선택됨');draw();
  }
  function draw(){
    const limit=group?.limit||0, full=selected.size>=limit, active=group?.active;
    const history=q('[data-trips]');history.replaceChildren();
    pick.disabled=busy||uncertain||!!active; q('[data-refresh]').disabled=busy;
    work.hidden=!group||!!active||limit<1||!inspect.hidden;
    const at=t=>new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
    const step=active?(active.departedAt?3:2):(group?.last&&!limit?4:1);
    q('.gm-steps').hidden=!group;
    q('.gm-steps').querySelectorAll('li').forEach((node,i)=>{node.className=i+1===step?'current':i<step-1?'done':'';node.setAttribute('aria-current',i+1===step?'step':'false')});
    const info=q('[data-count]');
    if(!group){info.textContent='오늘 지정된 광명 테슬라 상차 묶음이 없습니다.';return;}
    if(active){
      const driving=Boolean(active.departedAt), action=driving?'도착 보고':'출발 보고', count=active.vins.length;
      info.textContent=active.plate+' · '+count+'대 · '+(driving?'배차 확정 · 운송 중':'상차 완료 · 출발 대기');
      const card=el('article','');card.className='gm-confirm';
      card.append(el('strong','도착지  '+group.destination),el('p','상차 '+at(active.loadedAt)+(driving?' · 출발 '+at(active.departedAt):'')));
      const roster=el('ol','');for(const vin of active.vins)roster.append(el('li',vin));
      const b=el('button',count+'대 '+action);b.disabled=busy;b.type='button';b.dataset.phase=driving?'arrive':'depart';
      card.append(roster,el('p',driving?'목록의 차량이 모두 도착했을 때 보고하세요.':'실물과 목록을 대조하세요. 출발을 보고하면 배차가 확정됩니다.'),b);
      b.onclick=async()=>{
        if(busy||signal.aborted||!window.confirm(group.destination+' · '+count+'대\n'+(driving?'모두 도착했습니까?':'실제 상차한 차량으로 배차를 확정하고 출발합니까?')))return;
        const target=group.id;busy=true;stop();draw();status(action+' 중…');
        try{
          await rpc(driving?'mm_gm_arrive_turn':'mm_gm_depart_turn',{p_report:active.id,p_vins:active.vins});
          if(signal.aborted)return;
          busy=false;if(await load(target))status(driving?'도착 보고 완료 · 운송이 종료되었습니다.':'출발 보고 완료 · 배차가 확정되었습니다.');
        }catch(e){if(!signal.aborted)status(action+' 확인 필요 · '+e.message+' · 명단 다시 조회로 확인하세요.');}
        finally{busy=false;if(!signal.aborted)draw();}
      };
      history.append(card);return;
    }
    info.textContent=group.loaded>=group.quota?'배정 물량 상차 완료':!limit?'운송 장비·적재 한도 미확인 · 배차팀에 문의하세요.':
      group.plate+' · 이번 한도 '+limit+'대 · '+(full?'추가 선택 불가':(limit-selected.size)+'대 선택 가능');
    if(group.last&&inspect.hidden){
      const done=el('details','');done.append(el('summary','도착 완료 · '+group.last.vins.length+'대 · '+at(group.last.arrivedAt)),...group.last.vins.map(v=>el('p',v)));history.append(done);
    }
    if(!limit)return;
    q('[data-turn]').textContent='상차 차량 선택  '+selected.size+' / '+limit+'대';
    q('[data-camera]').disabled=full||busy;q('[data-photo]').disabled=full||busy;
    const buttons=document.createDocumentFragment(),query=q('[data-search]').value.trim().toUpperCase();
    for(const car of group.cars.filter(c=>matchMany(c.vin, query))){
      const b=el('button','');b.type='button';b.className='secondary';b.disabled=full||busy||car.claimed||car.locked||selected.has(car.vin);
      b.append(el('strong',car.vin.slice(-6)+' · '+(car.model||'차종 미입력')),el('small',car.vin+' · '+(car.claimed?'상차 완료':car.locked?'배차팀 확인':selected.has(car.vin)?'선택됨':'미상차')));
      b.onclick=()=>choose(car.vin,'list');buttons.append(b);
    }
    q('[data-list]').replaceChildren(buttons);
    q('[data-cart]').replaceChildren(...Array.from(selected.keys(),vin=>{
      const b=el('button',vin+' ×');b.className='secondary';b.type='button';b.setAttribute('aria-label',vin+' 선택 해제');
      b.onclick=()=>{selected.delete(vin);onDirty(selected.size>0);draw();};return b;
    }));
    q('[data-next]').disabled=busy||!selected.size;
  }
  async function load(prefer){
    const seq=++loadSeq;clear();q('[data-search]').value='';group=null;groups=[];pick.replaceChildren();draw();status('명단 조회 중…');
    try{const next=await rpc('mm_gm_turn_pool');if(signal.aborted||seq!==loadSeq)return false;
      groups=next;for(const g of groups)pick.add(new Option(g.origin+' → '+g.destination+' · '+g.id.slice(-4),g.id));
      group=groups.find(g=>g.id===prefer)||groups[0];if(group)pick.value=group.id;draw();status('');return true;
    }catch(e){if(!signal.aborted&&seq===loadSeq)status('명단 조회 실패 · '+e.message);return false;}
  }
  const discard=()=>!busy&&(!selected.size||window.confirm('선택한 차량을 비우고 명단을 다시 열까요?'));
  pick.onchange=()=>{if(!discard()){pick.value=group.id;return;}clear();q('[data-search]').value='';group=groups.find(g=>g.id===pick.value);draw();status('');};
  q('[data-refresh]').onclick=()=>{if(discard())load(group?.id);};
  q('[data-search]').oninput=draw;
  q('[data-photo]').onchange=async e=>{const file=e.target.files[0],g=group,seq=scanEpoch;e.target.value='';if(!file)return;
    try{const hits=await scanPortPhoto(file,labelVins);if(signal.aborted||g!==group||seq!==scanEpoch)return;
      if(hits.length===1)choose(hits[0],'qr');else status('QR 하나가 선명하게 나오도록 다시 촬영하세요.');
    }catch(err){if(!signal.aborted)status(err.message);}
  };
  q('[data-camera]').onclick=async()=>{
    if(stream||!video.hidden){stop();return;}
    const seq=++scanEpoch;video.hidden=false;const canvas=document.createElement('canvas');
    try{const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
      if(seq!==scanEpoch||signal.aborted){s.getTracks().forEach(t=>t.stop());return;}
      stream=s;video.srcObject=s;await video.play();q('[data-camera]').textContent='촬영 종료';
      let previous='';while(seq===scanEpoch&&!signal.aborted){
        const hits=await scanYardFrame(video,canvas,labelVins);if(seq!==scanEpoch||signal.aborted)break;
        if(hits.length===1&&hits[0]!==previous)choose(hits[0],'qr');
        if(hits.length>1)status('한 번에 차량 QR 하나만 맞춰 주세요.');
        previous=hits.length===1?hits[0]:'';await new Promise(r=>setTimeout(r,240));
      }
    }catch(e){if(seq===scanEpoch&&!signal.aborted){stop();status('카메라를 열지 못했습니다. QR 사진 또는 VIN 검색을 이용하세요.');}}
  };
  q('[data-next]').onclick=()=>{if(!selected.size)return;stop();inspect.hidden=false;
    q('[data-review]').replaceChildren(el('strong','실물 확인 · '+selected.size+'대 상차'),...Array.from(selected.keys(),vin=>el('p',vin)));
    draw();inspect.scrollIntoView({block:'start'});status('각 차량을 실제로 확인한 뒤 보고하세요.');};
  q('[data-back]').onclick=()=>{if(busy||uncertain)return;inspect.hidden=true;request=null;for(const c of inspect.querySelectorAll('input'))c.checked=false;draw();};
  inspect.onchange=()=>status([...inspect.querySelectorAll('input')].every(c=>c.checked)?'실물 확인 후 상차 보고를 눌러주세요.':'점검 항목을 모두 확인하세요.');
  q('[data-submit]').onclick=async()=>{
    if(busy||signal.aborted)return;
    const checks=Object.fromEntries(Array.from(inspect.querySelectorAll('input'),c=>[c.name,c.checked]));
    if(Object.values(checks).includes(false))return status('점검 항목을 모두 확인하세요.');
    request??=crypto.randomUUID();const target=group.id,selection=Array.from(selected,([vin,method])=>({vin,method}));
    const turn=group.nextTurn;busy=true;inspect.disabled=true;draw();status('상차 보고 중…');
    try{const count=await rpc('mm_gm_stage',{p_group:target,p_request:request,p_selection:selection,p_checks:checks,p_turn:turn});
      if(signal.aborted)return;busy=false;host.scrollIntoView({block:"start"});const refreshed=await load(target);if(refreshed)status(count+'대 상차 보고 완료');
      else if(!signal.aborted)status(count+'대 상차 보고 완료 · 명단 다시 조회가 필요합니다.');
    }catch(e){if(!signal.aborted){
      uncertain=!e.status||e.status>=500;
      if(!uncertain)request=null;
      status(uncertain?'서버 응답 미확인 · 같은 내용으로 다시 보고하세요.':e.message+' · 선택 수정 또는 명단 다시 조회');
    }}finally{busy=false;if(!signal.aborted){inspect.disabled=false;for(const c of inspect.querySelectorAll('input'))c.disabled=uncertain;
      q('[data-back]').disabled=uncertain;draw();}}
  };
  load();
}

