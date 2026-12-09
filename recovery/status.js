const base='https://wlrtwatqcspdroraeuni.supabase.co';
const configUrl='/control/shared-access.json';
const button=document.querySelector('#check');
async function probe(id,check){
  const label=document.getElementById(id),start=performance.now();
  label.textContent='점검 중…';delete label.dataset.ok;
  try{
    await check(AbortSignal.timeout(10000));
    label.dataset.ok='true';label.textContent='정상 · '+((performance.now()-start)/1000).toFixed(1)+'초';
  }catch(error){label.dataset.ok='false';label.textContent=error.name==='TimeoutError'?'10초 응답 지연':'확인 필요';}
}
async function run(){
  button.disabled=true;
  const check=async(url,signal,options={})=>{
    const res=await fetch(url,{...options,signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
    if(!res.ok)throw Error('unavailable');
    return res;
  };
  // The public key also lets the two backend checks run if the portal itself is unavailable.
  const headers={apikey:'sb_publishable_X_es9eEzcGtnx28lcu1dPQ_O854sEm4','Content-Type':'application/json'};
  await Promise.all([
    probe('web',async signal=>{const cfg=await (await check(configUrl,signal)).json();if(cfg.supabase?.url!==base)throw Error('config');const html=await (await check('/control/',signal)).text();if(!html.includes('type="importmap"'))throw Error('shell');}),
    probe('auth',async signal=>{const r=await (await check(base+'/auth/v1/health',signal,{headers})).json();if(!r.version)throw Error('auth');}),
    probe('database',async signal=>{const ok=await (await check(base+'/rest/v1/rpc/tms_portal_health',signal,{method:'POST',headers,body:'{}'})).json();if(ok!==true)throw Error('database');})
  ]);
  document.querySelector('#time').textContent='점검 완료 · '+new Date().toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' (한국시간)';
  button.disabled=false;
}
button.addEventListener('click',run);run();
