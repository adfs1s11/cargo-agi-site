import {mountDeliveryChat} from './delivery-chat.js';
import {brandNames} from './delivery-query.js';

// The portal owns the login. Never store its token in a DOM attribute, URL or browser storage.
export function deliveryLauncher(button,session,expire){
  const dialog=document.createElement('dialog');
  dialog.id='delivery-dialog';dialog.setAttribute('aria-label','차량 배송 안내');
  const panel=document.createElement('div');
  dialog.append(panel);document.body.append(dialog);
  let scope=null,view=null,controller=null;

  function close(){
    controller?.abort();controller=null;
    view?.dispose();view=null;
    if(dialog.open)dialog.close();
  }
  function reset(){
    close();scope=null;button.hidden=true;
  }
  dialog.oncancel=e=>{e.preventDefault();close();};
  dialog.onclick=e=>{if(e.target===dialog)close();};
  window.addEventListener('pagehide',reset);
  button.onclick=()=>{
    const current=session();
    if(!scope||!current.token||Date.now()>=current.until)return expire();
    close();
    controller=new AbortController();
    const {signal}=controller;
    // Disabling the focused field during a request can move focus outside the dialog.
    document.addEventListener('keydown',e=>{
      if(dialog.open&&e.key==='Escape'&&!e.isComposing){e.preventDefault();close();}
    },{signal});
    function deny(){
      if(signal.aborted)return;
      reset();expire();
    }
    async function send(url,body){
      const r=await (current.preview||fetch)(url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},
        body:JSON.stringify(body),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',
        signal:AbortSignal.any([signal,AbortSignal.timeout(45000)])});
      if(signal.aborted||current.token!==session().token||Date.now()>=current.until)throw Error('expired');
      if([401,403].includes(r.status))throw Error('expired');
      if(r.status===429)throw Error('requestLimit');
      if(r.status===422)throw Error(url.endsWith('/customer-byd-release')?'releaseRange':'vehicle');
      if(r.status===400||r.status===409)throw Error('invalidPage');
      if(!r.ok)throw Error('unavailable');
      const reply=await r.json();
      if(!reply?.ok||!reply.data)throw Error('unavailable');
      return reply.data;
    }
    async function read(filters){
      const get=p=>send(current.endpoint,{action:'customer.read',payload:{...p,token:current.token}});
      try{return await get(filters);}
      catch(e){
        // The existing reader uses 400 both for a changed revision and a revoked link.
        if(e.message!=='invalidPage')throw e;
        let fresh;
        try{fresh=await get({offset:0,limit:1});}catch{throw Error('expired');}
        if(fresh.allowedFrom!==scope.allowedFrom||fresh.allowedTo!==scope.allowedTo||
           !fresh.brands?.includes(filters.brand))throw Error('expired');
        throw e;
      }
    }
    const submit=current.preview?null:p=>send(current.endpoint.replace(/customer-read$/,'customer-inquiry'),{...p,token:current.token});
    const release=!scope.brands.includes('BYD')?null:
      p=>send(current.preview?'preview/customer-byd-release':current.endpoint.replace(/customer-read$/,'customer-byd-release'),{...p,brand:'BYD',token:current.token});
    dialog.showModal();
    view=mountDeliveryChat(panel,{scope,read,release,submit,close,deny,logo:'../assets/logo.png'});
    if(!dialog.contains(document.activeElement)||document.activeElement===dialog)panel.querySelector('.dc-log').focus();
  };
  function update(data){
    const {preview,endpoint}=session();
    const brands=(data.brands||[]).filter(b=>Object.hasOwn(brandNames,b));
    if(!brands.length||(!preview&&!endpoint.endsWith('/functions/v1/customer-read')))return reset();
    const next={brands,allowedFrom:data.allowedFrom,allowedTo:data.allowedTo};
    if(JSON.stringify(next)!==JSON.stringify(scope))close();
    scope=next;button.hidden=false;
  }
  return {reset,update};
}
