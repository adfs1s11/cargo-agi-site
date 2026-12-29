import {esc} from '../core/utils.js';
import {workspaceRpc} from '../core/supabase-session.js';
import {yardIndex} from '../core/product-yard.js';
import {releaseSite,indexRelease,tripIndex,shippingStage,sourceHealth} from '../core/board-shipping.js';

const reports={'SONA':'mm_sona_sheet_view','PH선광':'mm_tesla_ph_view','PLS':'mm_pls_release_view'};
const tones=['gray','amber','gray','blue','blue','green'];
const read=(name,day)=>workspaceRpc(name,{p_day:day},{timeoutMs:12000});

// Share concurrent position and SONA reads with the yard column. No shared
// browser storage, driver messages or changes to dispatch/settlement records.
export function boardShipping(owner,context,fetch=read){
  const pages=new Map(),active=new Map(),inflight=new Map();
  let view=null,days=new Map(),visible=new Set(),running=0,timer,scheduled=0;
  function request(name,day){
    const key=name+day;
    if(!inflight.has(key))inflight.set(key,Promise.resolve().then(()=>fetch(name,day)).finally(()=>inflight.delete(key)));
    return inflight.get(key);
  }
  function reset(){
    view=context();
    pages.clear();days=new Map();visible.clear();active.clear();
    if(!view)return;
    for(const r of view.rows){
      const d=r.date;
      if(!days.has(d))days.set(d,{orders:[],sites:new Set()});
      const data=days.get(d),site=releaseSite(r);
      data.orders.push(r);
      if(site)data.sites.add(site);
      active.set(r.id,{r,site});
    }
  }
  function clockTime(site,day,row,snap,clocks){
    if(!row?.release||!row.vin||site==='PLS')return;
    const sheet=site==='SONA'&&snap.source==='sheet';
    const clock=clocks?.[sheet?'sheet':site==='SONA'?'sona':'ph'];
    const observed=sheet?snap.sync?.changedAt:snap.at;
    const t=clock?.times?.[row.vin];
    return Date.parse(clock?.observed)===Date.parse(observed)&&Date.parse(t)<=Date.parse(observed)?t:null;
  }
  function get(id,now){
    const entry=active.get(id);
    if(!entry)return null;
    const {site,r:order}=entry,data=pages.get(order.date),source=data?.[site],gm=view.gm(id);
    const item=view.ledger.byId.get(id),row=source?.index?.get(id);
    const health=site&&(!source?'조회 중':source.failed?'조회 실패':sourceHealth(site,order.date,source.snap,now));
    return shippingStage({order,site,kind:item?.kind,duplicate:item?.duplicate,row,health,
      firstAt:source?.times?.get(id),trip:data?.trips?.get(id),gm,now});
  }
  function cell(id,now=Date.now()){
    const info=get(id,now);
    if(!info)return '<span class="muted">—</span>';
    return '<span class="badge '+tones[info.rank]+'" title="'+esc(info.source||info.label)+'">'+esc(info.label)+'</span>'+
      '<div class="tiny muted">'+esc(info.detail)+'</div>';
  }
  function paint(){
    scheduled=0;
    if(!owner.isConnected||document.hidden)return;
    const now=Date.now();
    for(const el of owner.querySelectorAll('[data-shipping-id]')){
      const html=cell(el.dataset.shippingId,now);
      if(el._shipping!==html){el.innerHTML=html;el._shipping=html;}
    }
  }
  function queuePaint(){if(!scheduled)scheduled=requestAnimationFrame(paint);}
  async function load(day,group,entry){
    const current=()=>pages.get(day)===entry&&owner.isConnected;
    async function report(site){
      try{
        const snap=await request(reports[site],day);
        const yard=site==='SONA'?await entry.locations:new Map();
        if(!current())return;
        const clocks=site==='PLS'?null:await entry.clocks;
        if(!current())return;
        const index=indexRelease(site,day,group.orders,snap,yard);
        const times=new Map();
        if(!sourceHealth(site,day,snap,Date.now())){
          for(const [id,row] of index)times.set(id,clockTime(site,day,row,snap,clocks));
        }
        entry[site]={snap,index,times};
      }catch{if(current())entry[site]={failed:true};}
      if(current())queuePaint();
    }
    entry.clocks=group.sites.has('SONA')||group.sites.has('PH선광')?request('mm_board_release_clock',day).catch(()=>null):null;
    entry.locations=group.sites.has('SONA')?request('mm_staff_yard',day).then(yardIndex).catch(()=>new Map()):null;
    const trips=request('mm_staff_driver_trips',day).then(result=>{
      if(current())entry.trips=tripIndex(result,group.orders);
    }).catch(()=>{if(current())entry.trips=null;}).finally(queuePaint);
    await Promise.all([trips,...Array.from(group.sites,report)]);
  }
  function pump(){
    if(!owner.isConnected||document.hidden)return;
    for(const day of visible){
      if(running>=2)break;
      const group=days.get(day);
      if(!group)continue;
      const entry=pages.get(day)||{};
      if(entry.loading||entry.readAt&&Date.now()-entry.readAt<55000)continue;
      pages.set(day,entry);entry.loading=true;running++;
      load(day,group,entry).finally(()=>{
        running--;entry.loading=false;entry.readAt=Date.now();queuePaint();pump();
      });
    }
  }
  function tick(){
    if(!owner.isConnected){clearInterval(timer);document.removeEventListener('visibilitychange',tick);return;}
    if(document.hidden||!visible.size)return;
    pump();queuePaint();
  }
  function connect(rows){
    visible=new Set(rows.map(r=>r.date));
    if(!visible.size)return;
    if(!timer){timer=setInterval(tick,15000);document.addEventListener('visibilitychange',tick);}
    tick();
  }
  function refresh(){
    for(const day of visible){const entry=pages.get(day);if(entry)entry.readAt=0;}
    tick();
  }
  return {reset,connect,refresh,paint:queuePaint,slot:r=>'<div data-shipping-id="'+esc(r.id)+'">'+cell(r.id)+'</div>',
    rank:r=>get(r.id,Date.now())?.rank||0,locations:d=>request('mm_staff_yard',d),report:d=>request(reports.SONA,d)};
}
