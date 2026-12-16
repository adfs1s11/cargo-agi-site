import {matchMany} from '../assets/js/core/multi-search.js';
import {scanPortPhoto,scanYardFrame} from './port-work.js?v=20261211-gm-load';

export function labelVins(raw){
  let value=String(raw??'');
  try{value=decodeURIComponent(value);}catch{/* Some labels contain literal percent signs. */}
  return [...new Set(value.toUpperCase().split(/[^A-Z0-9]+/).filter(token=>/^[A-HJ-NPR-Z0-9]{17}$/.test(token)))];
}

export function renderGwangmyeong(host,{rpc,signal,onDirty}){
  host.innerHTML=`<section><h1>테슬라 출고장 · 광명 상차</h1>
    <label>오늘 지정된 운송 묶음<select data-group></select></label>
    <p data-count></p><div data-trips></div><button type="button" data-refresh>명단 다시 조회</button>
    <fieldset data-work hidden><legend data-turn>이번 회전 상차</legend>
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
      <button type="button" data-submit>점검 완료 · 일괄 상차 보고</button>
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
    const limit=Math.min(8,group.quota-group.loaded);
    if(selected.size>=limit)return status('이번 보고는 최대 '+limit+'대까지 선택할 수 있습니다.');
    selected.set(vin,method);onDirty(true);status(vin.slice(-6)+' 선택됨');draw();
  }
  function draw(){
    const remaining=group?group.quota-group.loaded:0;
    q('[data-count]').textContent=group?'사전 배정 '+group.quota+'대 · 누적 상차 '+group.loaded+'대 · 남은 물량 '+remaining+'대':'오늘 지정된 광명 테슬라 상차 묶음이 없습니다.';
    work.hidden=!group||remaining<=0||!inspect.hidden;pick.disabled=busy||uncertain;
    q('[data-refresh]').disabled=busy||uncertain;
    const history=q('[data-trips]');history.replaceChildren();
    if(!group)return;
    for(const trip of group.trips){
      const card=el('article',''),details=el('details','');
      const label=trip.turn?trip.turn+'회전':'이전 상차';
      const state=trip.arrived===trip.loaded?'도착 완료':trip.arrived?'일부 도착':'운송 중';
      card.append(el('strong',label+' · '+state),el('p','상차 '+trip.loaded+'대 · 도착 '+trip.arrived+'대'));
      details.append(el('summary','상차 VIN '+trip.loaded+'대 확인'),...trip.vins.map(v=>el('p',v)));
      card.append(details);
      if(trip.arrived<trip.loaded){
        const b=el('button',label+' 남은 '+(trip.loaded-trip.arrived)+'대 도착 완료');b.type='button';b.disabled=busy||uncertain||selected.size>0;
        b.onclick=async()=>{
          if(busy||selected.size||!window.confirm(label+' · '+group.destination+'에 남은 '+(trip.loaded-trip.arrived)+'대가 모두 도착했습니까?'))return;
          const target=group.id;busy=true;stop();draw();
          try{await rpc('mm_gm_arrive_turn',{p_report:trip.id,p_vins:trip.vins});
            if(signal.aborted)return;busy=false;if(await load(target))status(label+' 도착을 기록했습니다.');
          }catch(e){if(!signal.aborted)status('도착 상태를 다시 확인하세요. '+e.message);}
          finally{busy=false;if(!signal.aborted)draw();}
        };card.append(b);
      }
      history.append(card);
    }
    q('[data-turn]').textContent=group.nextTurn+'회전 상차 · 이번 선택 '+selected.size+'대';
    const buttons=document.createDocumentFragment(),query=q('[data-search]').value.trim().toUpperCase();
    for(const car of group.cars.filter(c=>matchMany(c.vin, query))){
      const b=el('button','');b.type='button';b.className='secondary';b.disabled=car.claimed||car.locked||selected.has(car.vin);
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
    const seq=++loadSeq;clear();group=null;groups=[];pick.replaceChildren();draw();status('명단 조회 중…');
    try{const next=await rpc('mm_gm_turn_pool');if(signal.aborted||seq!==loadSeq)return false;
      groups=next;for(const g of groups)pick.add(new Option(g.origin+' → '+g.destination+' · '+g.quota+'대 · '+g.id.slice(-4),g.id));
      group=groups.find(g=>g.id===prefer)||groups[0];if(group)pick.value=group.id;draw();status('');return true;
    }catch(e){if(!signal.aborted&&seq===loadSeq)status('명단 조회 실패 · '+e.message);return false;}
  }
  const discard=()=>!selected.size||window.confirm('선택한 차량을 비우고 명단을 다시 열까요?');
  pick.onchange=()=>{if(!discard()){pick.value=group.id;return;}clear();group=groups.find(g=>g.id===pick.value);draw();status('');};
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
    q('[data-review]').replaceChildren(el('strong',group.nextTurn+'회전 · '+selected.size+'대 상차'),...Array.from(selected.keys(),vin=>el('p',vin)));
    draw();status('각 차량을 실제로 확인한 뒤 보고하세요.');};
  q('[data-back]').onclick=()=>{if(busy||uncertain)return;inspect.hidden=true;request=null;for(const c of inspect.querySelectorAll('input'))c.checked=false;draw();};
  q('[data-submit]').onclick=async()=>{
    if(busy||signal.aborted)return;
    const checks=Object.fromEntries(Array.from(inspect.querySelectorAll('input'),c=>[c.name,c.checked]));
    if(Object.values(checks).includes(false))return status('점검 항목을 모두 확인하세요.');
    request??=crypto.randomUUID();const target=group.id,selection=Array.from(selected,([vin,method])=>({vin,method}));
    const turn=group.nextTurn;busy=true;inspect.disabled=true;draw();status(turn+'회전 상차 보고 중…');
    try{const count=await rpc('mm_gm_report_turn',{p_group:target,p_request:request,p_selection:selection,p_checks:checks,p_turn:turn});
      if(signal.aborted)return;busy=false;const refreshed=await load(target);if(refreshed)status(turn+'회전 '+count+'대 상차 보고 완료');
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

