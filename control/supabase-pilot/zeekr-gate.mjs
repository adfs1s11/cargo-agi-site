// Deploy as zeekr-gate. Driver authorization is evaluated inside the user-scoped scan RPC.
const cors={'Access-Control-Allow-Origin':'https://cargo-agi.com','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{...cors,'Content-Type':'application/json'}});
async function rpc(name,args,key,bearer){
 const result=await fetch(Deno.env.get('SUPABASE_URL')+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,Authorization:bearer,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(20000)});
 const data=await result.json();if(!result.ok)throw Error(result.status<500&&data.code==='P0001'?data.message:'배차 및 로그인 상태를 다시 확인하세요.');return data;
}
async function submit(job,attempt){
 let state='uncertain',providerId=null;
 try{
  const apiKey=Deno.env.get('SOLAPI_API_KEY')||Deno.env.get('solapi-api'),secret=Deno.env.get('SOLAPI_API_SECRET'),from=(Deno.env.get('KGM_SOLAPI_FROM')||'').replace(/[- ]/g,'');
  const origin=Deno.env.get('SOLAPI_RELAY_ORIGIN'),relay=Deno.env.get('SOLAPI_RELAY_TOKEN');
  if(!apiKey||!secret||!/^0[0-9]{7,10}$/.test(from)||(origin&&(!origin.startsWith('https://')||!relay)))return {state:'failed',providerId};
  const date=new Date().toISOString(),salt=crypto.randomUUID().replaceAll('-',''),enc=new TextEncoder();
  const signing=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',signing,enc.encode(date+salt))),b=>b.toString(16).padStart(2,'0')).join('');
  const headers={'Content-Type':'application/json',Authorization:'HMAC-SHA256 apiKey='+apiKey+', date='+date+', salt='+salt+', signature='+signature};
  if(origin)headers['X-Relay-Token']=relay;
  const res=await fetch((origin?new URL(origin).origin:'https://api.solapi.com')+'/messages/v4/send-many/detail',{method:'POST',headers,body:JSON.stringify({messages:[{from,to:job.to,text:job.text,type:'LMS',customFields:{noticeId:attempt}}],showMessageList:true,allowDuplicates:false}),redirect:'error',signal:AbortSignal.timeout(13000)});
  const data=await res.json();
  if(data.failedMessageList?.length||[400,401,403,422].includes(res.status))state='failed';
  else if(res.ok&&data.messageList?.[0]?.messageId){state='accepted';providerId=data.messageList[0].messageId;}
 }catch{/* An unknown provider outcome remains blocked against automatic repeats. */}
 return {state,providerId};
}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers:cors});
 if(req.method!=='POST')return json({message:'허용되지 않는 요청입니다.'},405);
 const bearer=req.headers.get('Authorization')||'';
 if(!/^Bearer \S+$/i.test(bearer))return json({message:'기사 로그인이 필요합니다.'},401);
 try{
  const body=await req.json(),anon=Deno.env.get('SUPABASE_ANON_KEY'),service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const result=await rpc('mm_zeekr_gate_scan',{p_date:body.day,p_token:body.token,p_turn:body.turn,p_load:body.load},anon,bearer);
  const delivery=args=>rpc('mm_zeekr_gate_delivery',args,service,'Bearer '+service);
  const process=async r=>{
   if(!r.attempt)return {id:r.id,state:r.state};
   const job=await delivery({p_attempt:r.attempt});
   if(job.state!=='claimed')return {id:r.id,state:job.state};
   const {state,providerId}=await submit(job,r.attempt);
   await delivery({p_attempt:r.attempt,p_result:state,p_provider:providerId});
   return {id:r.id,state};
  };
  const records=[];
  for(let i=0;i<result.length;i+=5)records.push(...await Promise.all(result.slice(i,i+5).map(r=>process(r).catch(()=>({id:r.id,state:'check'})))));
  return json({records});
 }catch(e){return json({message:e.message||'출문 기록을 확인하세요.'},400);}
});

