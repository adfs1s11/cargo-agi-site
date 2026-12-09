const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// The driver-scoped feed never enters local storage or the public notice center.
export function bindDeliveryAdvice(host,{rpc,getDay}){
 let stopped=false,busy=false,pending=false,serial=0,rows=[],shownDay='',acknowledging=false;
 function paintOrders(){
  const byOrder=new Map();
  if(shownDay===getDay())for(const row of rows)for(const id of row.orders||[]){const entries=byOrder.get(id)||[];entries.push(row);byOrder.set(id,entries);}
  for(const el of document.querySelectorAll('[data-order-advice]')){
   const entries=byOrder.get(el.dataset.orderAdvice)||[];el.replaceChildren();
   if(!entries.length)continue;
   const detail=document.createElement('details'),title=document.createElement('summary');
   title.textContent='운송 주의사항 '+entries.length+'건';detail.append(title);
   for(const r of entries){const p=document.createElement('p');p.className='nc-body';p.textContent=r.title+' · '+r.body;detail.append(p);}
   el.append(detail);
  }
 }
 function draw(){
  paintOrders();
  const unread=rows.filter(r=>!r.read).length;
  if(!rows.length){host.innerHTML='';return;}
  host.innerHTML='<section class="delivery-advice"><h2>배차 주의사항·관리자 공지</h2><p role="status">'+escape(shownDay)+' 배차 · 미확인 '+unread+'건</p>'+rows.map((r,i)=>{
   const affected=Array.isArray(r.orders)?' · 해당 배차 '+r.orders.length+'건':' · 전체 기사';
   const label=(r.urgent?'긴급 · ':'')+r.title;
   const body='<p>'+escape(r.route||'')+escape(affected)+'</p><p class="nc-body">'+escape(r.body)+'</p>';
   return r.read?'<details><summary>확인 완료 · '+escape(label)+'</summary>'+body+'</details>':'<article><strong>'+escape(label)+'</strong>'+body+'<button data-advice="'+i+'">내용 확인</button></article>';
  }).join('')+'<p data-error role="alert"></p></section>';
  host.querySelectorAll('[data-advice]').forEach(b=>b.onclick=async()=>{
   if(acknowledging||shownDay!==getDay())return;acknowledging=true;
   const row=rows[b.dataset.advice],day=shownDay;const seq=++serial;b.disabled=true;
   try{await rpc('mm_driver_delivery_advice',{p_day:day,p_ack:row.key});
    if(!stopped&&host.isConnected&&seq===serial&&getDay()===day){row.read=true;draw();}
   }catch(e){if(host.isConnected&&seq===serial){host.querySelector('[data-error]').textContent=e.message;b.disabled=false;}}
   finally{acknowledging=false;if(pending&&!busy){pending=false;void refresh();}}
  });
 }
 async function refresh(){
  if(stopped||!host.isConnected||document.hidden)return;
  const day=getDay();if(day!==shownDay){rows=[];host.replaceChildren();shownDay=day;paintOrders();}
  if(busy||acknowledging){pending=true;return;}busy=true;const seq=++serial;
  try{const next=await rpc('mm_driver_delivery_advice',{p_day:day});if(!stopped&&seq===serial&&host.isConnected&&getDay()===day){if(!host.dataset.loaded||JSON.stringify(rows)!==JSON.stringify(next)||host.querySelector('[data-retry]')){rows=next;draw();host.dataset.loaded='yes';}}}
  catch(e){if(!stopped&&seq===serial&&host.isConnected&&getDay()===day){rows=[];paintOrders();host.innerHTML='<section><p role="alert">운송 주의사항 조회 지연</p><button data-retry>다시 확인</button></section>';host.querySelector('button').onclick=refresh;}}
  finally{busy=false;if(pending&&!stopped&&!acknowledging){pending=false;void refresh();}}
 }
 const timer=setInterval(refresh,180000);document.addEventListener('visibilitychange',refresh);void refresh();
 return {refresh,paintOrders,stop(){stopped=true;clearInterval(timer);document.removeEventListener('visibilitychange',refresh);}};
}