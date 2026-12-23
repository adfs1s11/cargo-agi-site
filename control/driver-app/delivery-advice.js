const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// The server returns only notices applicable to the signed-in driver.
export function bindDeliveryAdvice(host,{rpc,getDay,showRouteWarnings=false,snapshot=null,watchDays=()=>[]}){
 let stopped=false,busy=false,pending=false,serial=0,rows=[],shownDay='',acknowledging=false;
 let dialog=null;
 const deferred=new Set();
 function closeWarning(){
   if(!dialog)return;
   if(dialog.open)dialog.close();
   dialog.remove();dialog=null;
 }
 function paintOrders(){
   const byOrder=new Map();
   if(shownDay===getDay())for(const row of rows)if(!row.transportDay||row.transportDay===shownDay)for(const id of row.orders||[]){
     const entries=byOrder.get(id)||[];entries.push(row);byOrder.set(id,entries);
   }
   for(const el of host.getRootNode().querySelectorAll('[data-order-advice]')){
     const entries=byOrder.get(el.dataset.orderAdvice)||[];el.replaceChildren();
     if(!entries.length)continue;
     const detail=document.createElement('details'),title=document.createElement('summary');
     const route=entries.some(r=>r.kind==='route');
     detail.className=route?'route-warning-card':'';
     detail.open=entries.some(r=>r.kind==='route'&&!r.read);
     title.textContent=(route?'배송 경고 · ':'운송 주의사항 ')+entries.length+'건';detail.append(title);
     for(const r of entries){const p=document.createElement('p');p.className='nc-body';p.textContent=r.title+' · '+r.body;detail.append(p);}
     el.append(detail);
   }
 }
 function showWarning(){
   const row=showRouteWarnings&&rows.find(r=>r.kind==='route'&&!r.read&&r.orders?.length&&!deferred.has(r.key));
   if(!row||shownDay!==getDay()){closeWarning();return;}
   if(dialog?.dataset.key===row.key&&dialog.open)return;
   closeWarning();
   const box=document.createElement('dialog');
   if(typeof box.showModal!=='function')return;
   box.className='route-warning-dialog';box.dataset.key=row.key;
   box.setAttribute('role','alertdialog');box.setAttribute('aria-labelledby','route-warning-title');
   box.setAttribute('aria-describedby','route-warning-body');
   box.innerHTML='<strong class="route-warning-label">배송 경고 · 거점·브랜드 공지</strong>'+
    '<h2 id="route-warning-title">'+escape(row.title)+'</h2><p>'+escape(row.transportDay||shownDay)+' 운송 · '+escape(row.route)+' · 해당 배차 '+row.orders.length+'건</p>'+
    '<p id="route-warning-body" class="nc-body">'+escape(row.body)+'</p><p data-error role="alert"></p>'+
    '<button type="button" data-ack>내용 확인</button><button type="button" class="secondary" data-later>나중에 확인</button>';
   dialog=box;host.after(box);
   function later(){
     if(acknowledging)return;
     deferred.add(row.key);closeWarning();showWarning();
   }
   box.addEventListener('cancel',e=>{e.preventDefault();later();});
   box.querySelector('[data-later]').onclick=later;
   if(snapshot!==null){
     box.querySelector('[data-ack]').disabled=true;
     box.querySelector('[data-later]').textContent='미리보기 닫기';
     box.show();return;
   }
   box.querySelector('[data-ack]').onclick=e=>ack(row,e.currentTarget,box);
   box.showModal();
 }
 async function ack(row,button,container){
   if(stopped||acknowledging||shownDay!==getDay())return;
   acknowledging=true;const day=shownDay,seq=++serial;button.disabled=true;
   try{
     await rpc('mm_driver_delivery_advice',{p_day:row.transportDay||day,p_ack:row.key});
     if(!stopped&&host.isConnected&&seq===serial&&getDay()===day){row.read=true;draw();}
   }catch(e){
     if(!stopped&&container.isConnected&&seq===serial){
       container.querySelector('[data-error]').textContent=e.message;button.disabled=false;
     }
   }finally{acknowledging=false;if(pending&&!busy){pending=false;void refresh();}}
 }
 function draw(){
   paintOrders();
   if(!rows.length){host.replaceChildren();closeWarning();return;}
   const unread=rows.filter(r=>!r.read).length;
   host.innerHTML='<section class="delivery-advice"><h2>배차 주의사항·관리자 공지</h2><p role="status">'+'배차 공지 · 미확인 '+unread+'건</p>'+rows.map((r,i)=>{
     const affected=Array.isArray(r.orders)?' · 해당 배차 '+r.orders.length+'건':' · 전체 기사';
     const label=(r.stale?'이전 확인분 · ':'')+(r.transportDay?r.transportDay+' · ':'')+(r.urgent?'긴급 · ':'')+(r.kind==='route'?'배송 경고 · ':'')+r.title;
     const body='<p>'+escape(r.route||'')+escape(affected)+'</p><p class="nc-body">'+escape(r.body)+'</p>';
     return r.read?'<details><summary>확인 완료 · '+escape(label)+'</summary>'+body+'</details>':'<article><strong>'+escape(label)+'</strong>'+body+'<button data-advice="'+i+'">내용 확인</button></article>';
   }).join('')+'<p data-error role="alert"></p></section>';
   host.querySelectorAll('[data-advice]').forEach(b=>{if(snapshot!==null)b.disabled=true;else b.onclick=()=>ack(rows[b.dataset.advice],b,host);});
   showWarning();
 }
 let retryTimer,failed=0;
 async function refresh(){
   if(stopped||!host.isConnected||document.hidden)return;
   const day=getDay();
   if(day!==shownDay){rows=[];host.replaceChildren();shownDay=day;deferred.clear();closeWarning();paintOrders();}
   if(busy||acknowledging){pending=true;return;}
   clearTimeout(retryTimer);
   busy=true;const seq=++serial;
   const current=()=>!stopped&&seq===serial&&host.isConnected&&getDay()===day;
   try{
     const days=[...new Set([day,...watchDays()])];
     const next=[],missing=[];
     for(const d of days){
       if(!current())return;
       try{
         const feed=await rpc('mm_driver_delivery_advice',{p_day:d});
         if(!Array.isArray(feed))throw Error('format');
         for(const r of feed)if(d===day||r.kind==='route')next.push({...r,transportDay:d});
       }catch(e){
         if(!current())return;
         if([401,403].includes(e?.status)||e?.code==='42501'||/다시 로그인|로그인.*만료/.test(e?.message)){
           rows=[];closeWarning();paintOrders();host.textContent='주의사항 조회 권한을 다시 확인하세요.';return;
         }
         missing.push(d);
         next.push(...rows.filter(r=>r.transportDay===d).map(r=>({...r,stale:true})));
       }
       if(d===day&&current()&&days.length>1&&next.some(r=>r.kind==='route'&&!r.read&&!r.stale)){
         const other=rows.filter(r=>r.transportDay!==day&&days.includes(r.transportDay));
         const early=[...next,...other];
         if(JSON.stringify(rows)!==JSON.stringify(early)){rows=early;draw();}
       }
     }
     if(!current())return;
     if(!host.dataset.loaded||JSON.stringify(rows)!==JSON.stringify(next)||host.querySelector('[data-retry]')){
       rows=next;draw();host.dataset.loaded='yes';
     }
     if(missing.length){
       const p=document.createElement('p'),b=document.createElement('button');
       p.setAttribute('role','status');p.textContent=missing.join(' · ')+' 공지 미확인 · 이전 경고는 유지됩니다.';
       b.type='button';b.dataset.retry='yes';b.textContent='다시 확인';b.onclick=refresh;
       host.append(p,b);
       if(++failed===1)retryTimer=setTimeout(refresh,5000);
     }else failed=0;
   }finally{busy=false;if(pending&&!stopped&&!acknowledging){pending=false;void refresh();}}
 }


 if(snapshot!==null){
   shownDay=getDay();rows=snapshot;draw();
   return {paintOrders};
 }
 const timer=setInterval(refresh,60000);window.addEventListener('online',refresh);window.addEventListener('pageshow',refresh);document.addEventListener('visibilitychange',refresh);void refresh();
 return {refresh,paintOrders,stop(){stopped=true;closeWarning();clearInterval(timer);clearTimeout(retryTimer);window.removeEventListener('online',refresh);window.removeEventListener('pageshow',refresh);document.removeEventListener('visibilitychange',refresh);}};
}