import {appendFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';

const base='https://wlrtwatqcspdroraeuni.supabase.co';
const headers={apikey:'sb_publishable_X_es9eEzcGtnx28lcu1dPQ_O854sEm4','Content-Type':'application/json'};
const repo=process.env.GITHUB_REPOSITORY;
const gh=path=>JSON.parse(execFileSync('gh',['api','repos/'+repo+path],{encoding:'utf8'}));
const output=(key,val)=>appendFile(process.env.GITHUB_OUTPUT,key+'='+val+'\n');
async function get(url,options={}){
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(12000),...options});
  if(!response.ok)throw Error('HTTP '+response.status);
  return response;
}
async function sample(){
  const probes={
    web:async()=>(await (await get('https://cargo-agi.com/control/')).text()).includes('type="importmap"'),
    auth:async()=>Boolean((await (await get(base+'/auth/v1/health',{headers})).json()).version),
    database:async()=>(await (await get(base+'/rest/v1/rpc/tms_portal_health',{method:'POST',headers,body:'{}'})).json())===true,
  };
  const checks=await Promise.all(Object.entries(probes).map(async([key,probe])=>{try{return await probe()?null:key;}catch{return key;}}));
  return checks.filter(Boolean);
}
async function priorState(){
  const list=gh('/actions/artifacts?name=portal-health-state&per_page=100');
  for(const a of list.artifacts){
    const w=a.workflow_run;
    if(a.expired||!w||w.head_repository_id!==980306320||w.head_branch!=='main'||String(w.id)===process.env.GITHUB_RUN_ID)continue;
    const run=gh('/actions/runs/'+w.id);
    if(run.path!=='.github/workflows/portal-health.yml'||!['schedule','workflow_dispatch','push'].includes(run.event))continue;
    const bytes=execFileSync('gh',['api','repos/'+repo+'/actions/artifacts/'+a.id+'/zip'],{maxBuffer:65536});
    await writeFile('previous.zip',bytes);
    const state=JSON.parse(execFileSync('unzip',['-p','previous.zip','health-state.json'],{encoding:'utf8',maxBuffer:4096}));
    if(!['healthy','claimed'].includes(state.phase))throw Error('Invalid monitoring checkpoint');
    return state;
  }
  return {phase:'healthy'};
}
async function gate(mode,stage){
  const tokenURL=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
  tokenURL.searchParams.set('audience','cargo-agi:portal-monitor');
  const token=(await (await get(tokenURL,{headers:{Authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}})).json()).value;
  const res=await fetch(base+'/functions/v1/portal-incident-sms',{method:'POST',redirect:'error',signal:AbortSignal.timeout(22000),headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({mode,stage})});
  const result=await res.json().catch(()=>({}));
  if(!res.ok||result.state!==(mode==='check'?'ready':'accepted'))throw Error('Notification gateway: '+(result.state||res.status));
  console.log(mode==='check'?'Notification configuration verified':'Incident message accepted');
}
if(process.argv[2]==='notify'){
  await gate('incident',process.env.FAILED_STAGE);
}else{
  const previous=await priorState();
  let failures=await sample();
  if(failures.length||previous.phase==='claimed'){
    await new Promise(r=>setTimeout(r,30000));
    const again=await sample();
    // Clear an open incident only after two healthy checks.
    failures=previous.phase==='claimed'?[...new Set([...failures,...again])]:failures.filter(k=>again.includes(k));
  }
  const stage=failures[0]||'',send=Boolean(stage)&&previous.phase==='healthy';
  await writeFile('health-state.json',JSON.stringify({phase:stage?'claimed':'healthy',stage,at:new Date().toISOString()}));
  await output('send',send);await output('stage',stage);
  console.log(stage?'Service failure: '+failures.join(', '):'Portal, Auth and database responded');
  if(!stage&&process.env.GITHUB_EVENT_NAME!=='schedule')await gate('check');
}
