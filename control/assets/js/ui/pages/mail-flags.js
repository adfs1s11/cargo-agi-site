import {workspaceRpc} from '../../core/supabase-session.js';
import {esc} from '../../core/utils.js';

const teams={dispatch:'배차',settlement:'정산',both:'배차·정산'};
const sources={company:'공용',personal:'본인 전용'};
const tabs={pending:'검토 대기',shared:'공유 중',hidden:'제외'};
const date=t=>t?new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'연결 대기';
const fetchFlags=p_input=>workspaceRpc('mm_mail_flags',{p_input});
const btn=(op,label,primary=false)=>'<button type="button" class="btn btn-sm '+(primary?'btn-primary':'btn-outline')+'" data-op="'+op+'">'+label+'</button>';
const choice=(dict,val)=>Object.entries(dict).map(([k,t])=>'<option value="'+k+'" '+(val===k?'selected':'')+'>'+t+'</option>').join('');
function line(r,admin,tab){
 const body='<span class="badge blue">'+(teams[r.target]||'검토 전')+'</span> <strong>'+esc(r.day||'일자 미지정')+'</strong> · 승인 '+date(r.approved)+'<p>'+esc(r.summary||'')+'</p>';
 if(!admin)return body;
 const mail='https://mail.google.com/mail/?authuser='+(r.src==='personal'?'0':'1')+'#all/'+encodeURIComponent(r.mid);
 const head='<span class="badge '+(r.src==='personal'?'amber':'blue')+'">'+sources[r.src]+'</span> '+date(r.received)+'　<strong>'+esc(r.brand)+' · '+esc(r.labels.join(' · '))+'</strong> '+(r.suffix?'VIN 끝 '+esc(r.suffix):'')+
 '　<a class="btn btn-sm" href="'+esc(mail)+'" rel="noopener noreferrer" target="_blank">Gmail 원문 확인 ↗</a>';
 if(tab==='hidden')return head+'　'+btn('restore','검토 대기로 복원');
 return head+(tab==='shared'?'<div>'+body+'</div>':'')+
 '<details><summary class="btn btn-sm">'+(tab==='shared'?'요약 수정':'공유할 요약 작성')+'</summary><p>원문을 확인한 뒤 업무에 필요한 내용만 적으세요. 개인 정보와 발신자 정보는 제외하세요.</p>'+
 '<label>대상 <select class="select select-sm" name="team"><option value="">선택</option>'+choice(teams,r.target)+'</select></label> '+
 '<label>적용일 <input class="input input-sm" name="day" type="date" value="'+esc(r.day||'')+'"></label>'+
 '<label>업무 요약 <textarea class="input" name="summary" rows="3" maxlength="360" placeholder="브랜드, 운송 구간, 확인할 사항을 적으세요.">'+esc(r.summary||'')+'</textarea></label> '+
 btn('share','확인 후 공유',true)+'</details> '+btn('hide',tab==='shared'?'공유 중지':'제외');
}
export default async function render(view){
 let tab='pending',offset=0,seq=0;
 view.innerHTML='<section class="card card-pad"><h2>메일 특이사항</h2><p>배차·마감 참고용입니다. 운송일, 금액, 수신처는 자동으로 변경되지 않습니다.</p><div data-bar></div><p role="status"></p></section><div data-items></div><div data-pages></div>';
 const q=s=>view.querySelector(s),items=q('[data-items]'),status=q('[role=status]'),bar=q('[data-bar]'),pages=q('[data-pages]');
 async function refresh(){
   const n=++seq;status.textContent='조회 중…';items.replaceChildren();pages.replaceChildren();bar.replaceChildren();
   try{
    const res=await fetchFlags({op:'list',tab,offset});
    if(n!==seq||!items.isConnected)return;tab=res.tab;
    bar.innerHTML=(res.admin?'<p>'+res.sources.map(s=>sources[s.src]+' · 수집 기준 '+date(s.until)+(s.until&&Date.now()-Date.parse(s.until)>25*60000?' (지연)':'')).join('　 /　 ')+'</p><p>제목·본문·첨부는 Gmail에만 남습니다. 자동 분류한 단서는 검토자에게만 보입니다.</p>'+
     Object.keys(tabs).map(k=>btn(k,tabs[k],tab===k)).join(' '):'<strong>관리자가 승인한 참고사항</strong>')+' '+btn('refresh','새로고침');
    const list=res.rows.slice(0,30);
    status.textContent=list.length?'현재 '+(offset+1)+'~'+(offset+list.length)+'건':(res.admin?tabs[tab]:'공유')+' 내역이 없습니다.';
    if(!list.length&&offset){offset=Math.max(0,offset-30);return refresh();}
    list.forEach(r=>{
     const card=document.createElement('article');card.className='card card-pad';card.innerHTML=line(r,res.admin,tab);items.append(card);
     card.addEventListener('click',async e=>{
       const el=e.target.closest('button[data-op]');if(!el||!r.id||card.ariaBusy==='true')return;
       const op=el.dataset.op,args={op,id:r.id,version:r.version};
       if(op==='share'){
         args.summary=card.querySelector('textarea').value.trim();args.day=card.querySelector('[name=day]').value;args.target=card.querySelector('[name=team]').value;
         if(!args.target||args.summary.length<4){status.textContent='공유 대상과 업무 요약을 입력하세요.';return;}
         if(!confirm(teams[args.target]+' 담당자에게 다음 내용과 적용일을 공유할까요?\n'+(args.day||'일자 미지정')+'\n'+args.summary))return;
       }else if(tab==='shared'&&!confirm('담당자 화면에서 공유를 중지할까요?'))return;
       card.ariaBusy='true';el.disabled=true;
       try{await fetchFlags(args);if(n===seq&&items.isConnected)await refresh();}
       catch(err){status.textContent=err.message;card.ariaBusy='false';el.disabled=false;}
     });
    });
    pages.innerHTML=(offset?btn('prev','이전'):'')+(res.rows.length>30?btn('next','다음'):'');
   }catch(err){status.textContent='조회하지 못했습니다. '+err.message;bar.innerHTML=btn('refresh','다시 조회');}
 }
 bar.onclick=pages.onclick=e=>{const op=e.target.closest('button')?.dataset.op;if(!op)return;
   if(Object.hasOwn(tabs,op)){tab=op;offset=0;}else if(op==='prev'||op==='next')offset+=op==='prev'?-30:30;
   refresh();};
 await refresh();
}
