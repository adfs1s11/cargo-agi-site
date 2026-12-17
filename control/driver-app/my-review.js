import {touchFields} from './touch-controls.js';
import {scoreBreakdown,sampleScore} from './score-breakdown.js';
const types=['사고','클레임','원인 불명 데미지'];
const grades=['등급 미정','중대사고','대형사고','일반사고','미세데미지','클레임'];
const states=['과거 이력','접수','진행 중','완료','확인 필요'];
export function renderReview(view,{demo,today,request}){
 view.innerHTML='<section class="run-sheet"><h1>내 평가·사고</h1><label>조회 월<input type="month" min="2026-01" max="'+today.slice(0,7)+'" value="'+today.slice(0,7)+'"></label><div role="status"></div><button class="secondary">다시 조회</button></section>';
 const month=view.querySelector('input'),body=view.querySelector('[role=status]'),retry=view.querySelector('button');
 touchFields(view);
 let seq=0;
 async function load(){
  const id=++seq,selected=month.value;
  retry.disabled=true;body.textContent='이번 달 기록을 확인하고 있습니다…';
  try{
   const r=demo?{grade:'A',score:77.5,penalty:0,detail:sampleScore,events:[{day:selected+'-01',type:1,grade:5,status:3,pending:false,points:0}]}:await request(selected);
   if(id!==seq||!view.isConnected)return;
   const valid=/^[SABCDF]$/.test(r.grade)&&Number.isFinite(r.score);
   const points=n=>Number.isFinite(n)&&n>0?'−'+n+'점':'없음';
   body.innerHTML=(demo?'<p>체험용 예시</p>':'')+'<div class="my-grade"><span>'+selected.replace('-','년 ')+'월 · 본인 평가</span><h2>'+(valid?r.grade+'등급 · '+r.score+'점':'평가 실적 없음')+'</h2><span>확정 사고 감점 '+points(r.penalty)+'</span></div><p class="muted">월 단위로 집계하며 진행 중인 달은 실적에 따라 바뀝니다. 과거 이력과 단순 클레임은 감점하지 않습니다.</p><h2>사고·클레임 '+r.events.length+'건</h2>';
   if(valid&&r.detail)body.querySelector('.my-grade').after(scoreBreakdown(r));
   if(!r.events.length)body.insertAdjacentHTML('beforeend','<p>본인에게 연결된 기록이 없습니다.</p>');
   for(const e of r.events){
    const el=document.createElement('article'),title=document.createElement('strong'),detail=document.createElement('p');
    title.textContent=e.day+' · '+(types[e.type]||'기타')+' · '+(states[e.status]||'확인 필요');
    detail.textContent=(grades[e.grade]&&e.grade?e.grade+'등급 '+grades[e.grade]:'등급 미정')+(e.pending?' (예상 · 확인 필요)':'')+' · 확정 감점 '+points(e.points);
    el.append(title,detail);body.append(el);
   }
  }catch(e){if(id===seq)body.textContent=[401,403].includes(e.status)?'본인 평가와 사고 이력은 휴대폰 문자 인증 후 조회할 수 있습니다. 다시 로그인하세요.':'평가를 불러오지 못했습니다. 조회 월과 로그인 상태를 확인한 뒤 다시 조회하세요.'}
  finally{if(id===seq)retry.disabled=false}
 }
 month.onchange=load;retry.onclick=load;load();
}
