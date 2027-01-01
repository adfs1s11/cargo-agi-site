import {esc,nf} from '../core/utils.js';

// Collects what needs action from the desk, the driver app and SMS results.
// A source that did not answer is named on screen and is never shown as normal.
const sum=(rows,test)=>rows.reduce((n,r)=>n+(test(r)?Number(r.n)||0:0),0);

export function activityCounts(trips,sms,isLate){
 return {
  trips:trips&&(rows=>({departed:rows.length,arrived:rows.filter(r=>r.arrived).length,late:rows.filter(isLate).length}))(trips.rows.filter(r=>r.dept==='수입차')),
  sms:sms&&{failed:sum(sms.deliveryRows||sms.rows,r=>['failed','uncertain'].includes(r.status))}
 };
}

export function nowItems({desk,activity,feeds}){
 const items=[];
 const feed=f=>items.push({tone:f.old?'todo':'warn',label:f.name,value:f.state,detail:f.tip,href:f.href,action:f.page});
 (feeds?.open||[]).filter(f=>!f.old).forEach(feed);
 if(feeds?.stale)items.push({tone:'warn',label:'장애 감시 지연',value:'점검 기록 없음',detail:'수집 상태를 최신으로 볼 수 없습니다.',href:'#/ops-dashboard',action:'자동화 운영 현황'});
 if(activity?.trips?.late)items.push({tone:'warn',label:'도착 예정 경과',value:nf(activity.trips.late)+'건',detail:'기사가 입력한 도착 예정 시각이 지났고 도착 보고가 없습니다.',open:'trips',filter:'late',action:'운행 목록 보기'});
 if(activity?.sms?.failed)items.push({tone:'warn',label:'고객 문자 실패·불명확',value:nf(activity.sms.failed)+'건',detail:'다시 보내기 전에 전달 결과를 먼저 확인하세요.',open:'sms',filter:'check',action:'발송 이력 보기'});
 if(desk?.waiting)items.push({tone:'todo',label:'기사 섭외 필요',value:nf(desk.waiting)+'대',detail:'아직 기사가 정해지지 않은 운송입니다.',href:desk.waitingHref,action:'배차판 열기'});
 if(desk?.followup)items.push({tone:'todo',label:'별도 확인',value:nf(desk.followup)+'대',detail:'배정 전에 추가 확인이 필요한 운송입니다.',href:desk.followupHref,action:'배차판 열기'});
 (feeds?.open||[]).filter(f=>f.old).forEach(feed);
 return items;
}

// undefined: still loading, null: failed.
export function sourceStates({desk,activity,feeds,admin}){
 const list=[['배차',desk&&desk.waiting==null?null:desk]];
 if(!activity?.outside)list.push(['기사 앱 운행',activity?.trips],['고객 문자',activity?.sms]);
 if(admin)list.push(['자료 수집',feeds]);
 return {loading:list.filter(x=>x[1]===undefined).map(x=>x[0]),failed:list.filter(x=>x[1]===null).map(x=>x[0]),ready:list.filter(x=>x[1]!=null).map(x=>x[0])};
}

// Without any driver app report, departure and arrival are unknown, not zero.
// Vehicle checks can only come from assignments linked to a driver account.
export function tripStages({desk,activity}){
 const t=activity?.outside?null:activity?.trips,none=t?.departed===0;
 const stage=(label,value,base,of)=>({label,value,note:value!=null&&base?of+' '+Math.min(100,Math.round(100*value/base))+'%':'—',share:value!=null&&base?Math.min(100,100*value/base):null});
 const report=(label,key)=>none?{label,text:'보고 없음',note:'기사 앱 보고 0건',share:null}:stage(label,t?t[key]:t,desk?.people,'배정의');
 return [
  {label:'기사 배정',value:desk?desk.people:desk,note:'실기사 배정 기준',share:null},
  desk?.linked===0?{label:'차량 확인',text:'앱 연결 없음',note:'연결된 배정 0건',share:null}:stage('차량 확인',desk?desk.confirmed:desk,desk?.linked,desk?.linked?'앱 연결 '+nf(desk.linked)+'건의':''),
  report('출발 보고','departed'),report('도착 보고','arrived')
 ];
}

function stagesHtml(stages){
 return '<ol class="desk-stages">'+stages.map(s=>'<li><span>'+esc(s.label)+'</span><strong>'+esc(s.text||(s.value===undefined?'조회 중':s.value===null?'확인 필요':nf(s.value)+'건'))+'</strong>'+
  (s.share==null?'':'<progress max="100" value="'+s.share+'" aria-label="'+esc(s.label)+' 비율"></progress>')+'<small>'+esc(s.note)+'</small></li>').join('')+'</ol>';
}

export function mountDeskNow(head,{date,today,admin,alive,readFeeds,openActivity}){
 const panel=document.createElement('section');
 panel.className='desk-panel desk-now';
 panel.innerHTML='<div><h3>'+(date<today?'남은 확인 항목':'지금 막힌 곳')+'</h3><div data-now-list></div><p class="small" role="status" data-now-status></p></div>'+
  '<div><h3>운송 단계</h3><div data-now-stages></div><p class="small">수입차 기준입니다. 차량 확인, 출발, 도착은 기사 앱 기록만 집계하므로 실제 운행보다 적을 수 있습니다.</p></div>';
 head.after(panel);
 // Collection health describes the present, not a past transport day.
 const watchFeeds=admin&&date>=today;
 const data={desk:undefined,activity:undefined,feeds:undefined,admin:watchFeeds};
 const q=s=>panel.querySelector(s);
 function draw(){
  const items=nowItems(data),{loading,failed,ready}=sourceStates(data);
  q('[data-now-list]').innerHTML=items.length?'<ul class="desk-now-list">'+items.map(x=>'<li class="desk-now-'+x.tone+'"><div><b>'+esc(x.label)+'</b><strong>'+esc(x.value)+'</strong><small>'+esc(x.detail)+'</small></div>'+
    (x.open?'<button type="button" class="btn btn-sm" data-open-activity="'+x.open+'" data-filter="'+x.filter+'">'+esc(x.action)+'</button>':'<a class="btn btn-sm" data-link href="'+esc(x.href)+'">'+esc(x.action)+'</a>')+'</li>').join('')+'</ul>':
   !loading.length&&!failed.length?'<p>확인한 범위에서 막힌 항목이 없습니다.</p>':
   !loading.length?'<p>조회된 항목은 없지만 아직 확인하지 못한 자료가 있습니다.</p>':'';
  q('[data-now-status]').textContent=[failed.length&&'조회하지 못함: '+failed.join(', ')+(data.feeds===null?' (자료 수집은 약 5분 뒤 다시 조회)':''),
   data.feeds?.delayed&&'자료 수집은 '+new Date(data.feeds.at).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+' 조회 기준',loading.length&&'조회 중: '+loading.join(', '),ready.length&&'확인함: '+ready.join(', '),data.activity?.trips?.departed===0&&'기사 앱 보고가 없어 도착 지연은 확인할 수 없습니다.',data.activity?.outside&&'기사 앱 운행과 고객 문자는 최근 90일부터 내일까지만 조회합니다.'].filter(Boolean).join(' · ');
  q('[data-now-stages]').innerHTML=stagesHtml(tripStages(data));
 }
 panel.addEventListener('click',e=>{
  const b=e.target.closest('[data-open-activity]');
  if(b)openActivity(b.dataset.openActivity,b.dataset.filter);
 });
 const set=part=>{if(alive()&&panel.isConnected){Object.assign(data,part);draw();}};
 draw();
 if(watchFeeds){
  let busy=false,at=0;
  const load=async()=>{
   if(busy||document.hidden)return;
   busy=true;at=Date.now();
   try{set({feeds:{...await readFeeds(),at:Date.now()}});}
   // Keep incidents already seen, so a failed refresh never looks like a recovery.
   catch{set({feeds:data.feeds?{...data.feeds,delayed:true}:null});}
   finally{busy=false;}
  };
  const timer=setInterval(()=>{
   if(!alive()||!panel.isConnected){clearInterval(timer);return;}
   if(Date.now()-at>=300000)void load();
  },60000);
  void load();
 }
 return set;
}
