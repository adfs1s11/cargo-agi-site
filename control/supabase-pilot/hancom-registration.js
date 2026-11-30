const endpoint='https://api.sdk.hancom.com/api/api-services';
const enc=new TextEncoder();
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');

async function jobKey(secret) {
  return crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}

export async function hancomSubmit({secret,actor,vehicle,raw,format,callback,fetcher=fetch}) {
  const form=new FormData();
  const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
  const extension=format==='jpg'?'jpeg':'png';
  form.set('file',new Blob([bytes],{type:'image/'+extension}),'registration.'+extension);
  form.set('webhook_url',callback);
  const response=await fetcher(endpoint+'/convert',{method:'POST',headers:{'X-API-Key':secret},body:form,redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error('한컴 접수 실패 · API 키와 크레딧을 확인하세요.');
  const result=await response.json(), id=result.data?.api_history_id;
  if(result.success!==true||!Number.isSafeInteger(id)||id<=0)throw Error('한컴에서 접수번호를 받지 못했습니다.');
  const until=Date.now()+3600000;
  const signature=hex(await crypto.subtle.sign('HMAC',await jobKey(secret),enc.encode(JSON.stringify([actor,vehicle,id,until]))));
  return {ok:true,state:'processing',ticket:{id,until,signature}};
}

function extractLines(value,lines,depth=0) {
  if(!value||typeof value!=='object'||depth>28||lines.length>5000)return;
  if(Array.isArray(value)){for(const item of value)extractLines(item,lines,depth+1);return;}
  for(const key of ['text','inferText','recognizedText','content','value','label']){
    if(typeof value[key]==='string'&&value[key].trim()){lines.push(value[key].slice(0,3000));return;}
  }
  for(const item of Object.values(value))extractLines(item,lines,depth+1);
}

export async function hancomResult({secret,actor,vehicle,ticket,parse,fetcher=fetch}) {
  const {id,until,signature}=ticket||{};
  if(!Number.isSafeInteger(id)||id<=0||!Number.isSafeInteger(until)||until<Date.now()||!(/^[0-9a-f]{64}$/).test(signature||''))throw Error('조회 기한이 끝났거나 접수정보가 다릅니다.');
  const bytes=Uint8Array.from(signature.match(/../g),v=>parseInt(v,16));
  if(!await crypto.subtle.verify('HMAC',await jobKey(secret),bytes,enc.encode(JSON.stringify([actor,vehicle,id,until]))))throw Error('본인 접수 건만 조회할 수 있습니다.');
  const get=part=>fetcher(endpoint+'/'+part+'/'+id,{headers:{'X-API-Key':secret},redirect:'error',signal:AbortSignal.timeout(20000)});
  const status=await get('status');if(!status.ok)throw Error('한컴 처리 상태 조회에 실패했습니다.');
  const result=await status.json();
  if(result.success!==true)throw Error('한컴 처리 상태를 확인하지 못했습니다.');
  if(['PENDING','PROCESSING'].includes(result.data?.status))return {ok:true,state:'processing'};
  if(result.data?.status!=='DONE')throw Error('한컴 인식에 실패했습니다. 원본을 확인하세요.');
  const output=await get('download');if(!output.ok)throw Error('한컴 결과 다운로드에 실패했습니다.');
  const reader=output.body.getReader(),decoder=new TextDecoder();let length=0,text='';
  try{while(true){const part=await reader.read();if(part.done)break;length+=part.value.length;if(length>4000000){await reader.cancel();throw Error('인식 결과가 너무 큽니다.');}text+=decoder.decode(part.value,{stream:true});}}finally{reader.releaseLock();}
  const lines=[];extractLines(JSON.parse(text+decoder.decode()),lines);
  const parsed=parse(lines.join('\n'));
  if(!Object.keys(parsed.fields).length)throw Error('차량 제원을 찾지 못했습니다. 다른 인식 방식이나 직접 입력을 사용하세요.');
  return {ok:true,state:'done',...parsed,provider:'hancom'};
}

