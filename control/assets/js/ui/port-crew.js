import {matchMany} from '../core/multi-search.js';
import {esc,icon} from '../core/utils.js';
import {workspaceRpc} from '../core/supabase-session.js';

export function mountPortCrew(panel,{reload,onSaved}){
 let directory,job,selectedDriver='',selectedTruck='',busy=false,includeAll=false;
 const get=k=>panel.querySelector('[data-'+k+']');
 panel.innerHTML='<header><h3>'+icon('truck')+' 운송 기사·화물차량</h3></header>'+
  '<div class="toolbar"><button type="button" class="btn" data-primary aria-pressed="true">항작업 주력</button><button type="button" class="btn" data-all aria-pressed="false">전체에서 추가 선택</button></div>'+
  '<label class="field">기사·화물차량 검색<input class="input" data-search placeholder="기사명 또는 화물차 번호"></label>'+
  '<div class="port-pickers"><div><h4>운송 기사</h4><div data-people></div></div><div><h4>화물차량</h4><div data-trucks></div></div></div>'+
  '<div class="port-review"><strong data-target>왼쪽 명단에서 배정할 상품차량을 선택하세요.</strong><p data-selection></p>'+
  '<div class="toolbar"><button class="btn btn-primary" data-commit disabled>기사·화물차량 배정 저장</button><button class="btn" data-release hidden>배정 해제</button></div></div>'+
  '<p role="status" data-note></p><button class="btn" data-retry hidden>명부 다시 조회</button>'+
  '<nav class="toolbar"><a href="#/drivers?create=port" data-link>신규 기사 등록</a><a href="#/equipment" data-link>화물차량 관리</a></nav>';
 const note=t=>get('note').textContent=t;
 const byId=(rows,id)=>rows.find(r=>r.id===id);
 function draw(){
  if(!directory)return;
  const {drivers,equipment}=directory;
  const person=byId(drivers,selectedDriver),truck=byId(equipment,selectedTruck);
  const q=get('search').value.trim().toLocaleLowerCase();
  function choices(rows,kind,selected){
   const limited=rows.filter(r=>includeAll||r.primary||r.id===selected);
   const list=limited.filter(r=>matchMany([r.name,r.company,r.plate,r.model].filter(Boolean).join(' ').toLocaleLowerCase(), q));
   return list.map(r=>{
    const person=kind==='person',description=person?[r.company,r.plate]:[r.model,byId(drivers,r.driver)?.name];
    return '<button type="button" class="port-choice" data-'+kind+'="'+esc(r.id)+'" aria-pressed="'+(selected===r.id)+'"><strong>'+esc(person?r.name:r.plate)+'</strong>'+
     '<small>'+esc(description.filter(Boolean).join(' · ')||(person?r.id:'화물차량'))+'</small></button>';
   }).join('')||'<small>'+(q?'검색 결과 없음':includeAll?'등록 내역 없음':'주력 미지정 · 전체에서 선택 가능')+'</small>';
  }
  get('people').innerHTML=choices(drivers,'person',selectedDriver);
  get('trucks').innerHTML=choices(equipment,'truck',selectedTruck);
  get('primary').setAttribute('aria-pressed',String(!includeAll));get('all').setAttribute('aria-pressed',String(includeAll));
  get('selection').textContent=[person?.name||'기사 미선택',truck?.plate||'화물차량 미선택'].join(' · ');
  get('commit').disabled=busy||!job||!person||!truck;
  get('release').hidden=!job?.driver;get('release').disabled=busy;
 }
 const toggle=value=>{includeAll=value;get('search').value='';draw();};
 get('primary').onclick=()=>toggle(false);get('all').onclick=()=>toggle(true);get('search').oninput=draw;
 get('people').onclick=e=>{
  const b=e.target.closest('[data-person]');if(!b||busy)return;
  selectedDriver=b.dataset.person;
  const person=byId(directory.drivers,selectedDriver),plate=(person?.plate||'').replace(/\s/g,'');
  const linked=directory.equipment.filter(r=>r.driver===selectedDriver||(!r.driver&&plate&&r.plate.replace(/\s/g,'')===plate));
  selectedTruck=linked.length===1?linked[0].id:'';draw();
 };
 get('trucks').onclick=e=>{const b=e.target.closest('[data-truck]');if(b&&!busy){selectedTruck=b.dataset.truck;draw();}};
 function select(row){
  if(busy)return false;
  job=row;selectedDriver=row?.driver||'';selectedTruck=row?.equipment_id||'';
  get('target').textContent=row?[row.model,row.vin,row.destination].join(' · '):'상품차량 명단에서 배정할 차량을 선택하세요.';
  note('');draw();return true;
 }
 async function submit(release){
  if(!job||busy||(release&&!confirm('이 상품차량의 기사·화물차량 배정을 해제할까요?')))return;
  const row=job;busy=true;draw();
  try{
   await workspaceRpc('mm_port_assign_crew',{p_job:row.job,p_revision:row.revision,p_driver:release?null:selectedDriver,p_equipment:release?null:selectedTruck});
  }catch(err){note(err.message);busy=false;draw();return;}
  busy=false;select(null);note(release?'배정을 해제했습니다.':'배정을 저장했습니다.');await reload();await onSaved(row.day);
 }
 get('commit').onclick=()=>submit(false);get('release').onclick=()=>submit(true);
 async function load(){
  get('retry').hidden=true;note('기사·화물차량 명부 조회 중…');
  try{directory=await workspaceRpc('mm_port_crew_directory',{});note('');draw();}
  catch(err){note('명부 조회 실패 · '+err.message);get('retry').hidden=false;}
 }
 get('retry').onclick=load;load();return {select};
}
