import {hancomResult,hancomSubmit} from './hancom-registration.js';
import {createClient} from 'npm:@supabase/supabase-js@2';
const ORIGINS=new Set(['https://cargo-agi.com','https://www.cargo-agi.com']);
function createRegistrationOcrHandler({userClient,config,parseText,fetchImpl=fetch}){return async request=>{
 // Callback notifications are acknowledged only. Authenticated polling verifies the provider status.
 if(request.method==='POST' && new URL(request.url).searchParams.has('notify'))return new Response(null,{status:204});
 const origin=request.headers.get('origin')||'',headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin',...(ORIGINS.has(origin)?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS'}:{})},reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
 if(!ORIGINS.has(origin))return reply(403,{error:'허용된 사이트에서 요청하세요.'});if(request.method==='OPTIONS')return new Response(null,{status:204,headers});if(request.method!=='POST')return reply(405,{error:'POST 요청이 필요합니다.'});
 const auth=request.headers.get('authorization')||'';if(!/^Bearer \S+$/.test(auth))return reply(401,{error:'기사 계정으로 로그인하세요.'});
 try{const client=userClient(auth),{data:identity,error:authError}=await client.auth.getUser(auth.slice(7));if(authError||!identity?.user?.id)return reply(401,{error:'로그인을 확인하세요.'});
 const reader=request.body?.getReader();if(!reader)return reply(400,{error:'요청이 없습니다.'});let size=0,parts=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1500000){await reader.cancel();return reply(413,{error:'1MB 이하 등록증 파일을 선택하세요.'});}parts.push(value);}const all=new Uint8Array(size);let at=0;for(const p of parts){all.set(p,at);at+=p.length;}let body;try{body=JSON.parse(new TextDecoder().decode(all));}catch{return reply(400,{error:'요청 형식을 확인하세요.'});}
 const enabled=config.enabled===true&&typeof config.secret==='string'&&config.secret.length>=8;
 if(!body||typeof body!=='object')return reply(400,{error:'요청 형식을 확인하세요.'});
 const isStaff=body.scope==='staff', isHancom=body.provider==='hancom';
 const actor=identity.user.id, vehicle=isStaff?'staff':body.vehicleId;
 if(isStaff){const {data,error}=await client.rpc('tms_workspace_profile');if(error||data?.role!=='admin'||data?.id!==actor||!isHancom)return reply(403,{error:'관리자 권한을 확인하세요.'});}
 else{const {data:home,error}=await client.rpc('tms_driver_home');if(error||!home?.vehicles?.some(v=>v.id===vehicle))return reply(403,{error:'본인 연결 차량만 사용할 수 있습니다.'});}
 if(isHancom){
  const secret=config.hancom;
  if(body.action==='status')return reply(200,{ok:true,enabled:!!secret});
  if(!secret)return reply(503,{error:'한컴 OCR API 키 등록 대기 중입니다.'});
  if(body.action==='poll'){try{return reply(200,await hancomResult({secret,actor,vehicle,ticket:body.ticket,parse:parseText}));}catch(e){return reply(400,{error:e.message});}}
  if(!['jpg','png'].includes(body.format))return reply(400,{error:'한컴 OCR에는 등록증 사진을 선택하세요.'});
 }
 if(body.action==='status')return reply(200,{ok:true,enabled,message:enabled?'OCR.space 연결됨':'OCR.space 설정 전 · 기본 인식과 직접 입력을 사용할 수 있습니다.'});
 if(body.action!=='recognize')return reply(400,{error:'지원하지 않는 요청입니다.'});if(!isHancom&&!enabled)return reply(503,{error:'OCR.space 설정이 아직 완료되지 않았습니다.'});
 if(body.consent!==true||!['jpg','png','pdf'].includes(body.format)||typeof body.image!=='string'||body.image.length>1400000||!/^[A-Za-z0-9+/]+={0,2}$/.test(body.image)||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId||''))return reply(400,{error:'파일과 외부 인식 동의를 확인하세요.'});
 let raw;try{raw=atob(body.image);}catch{return reply(400,{error:'파일 인코딩을 확인하세요.'});}if(raw.length>1000000||raw.length<20)return reply(413,{error:'1MB 이하 파일을 선택하세요.'});
 const magic=body.format==='jpg'?raw.charCodeAt(0)===255&&raw.charCodeAt(1)===216:body.format==='png'?raw.slice(0,8)==='\x89PNG\r\n\x1a\n':raw.startsWith('%PDF-');if(!magic)return reply(400,{error:'파일 내용과 확장자가 일치하지 않습니다.'});
 const {data:claim,error:limitError}=await client.rpc(isStaff?'tms_registration_ocr_claim':'tms_driver_registration_ocr_claim',isStaff?{p_request:body.requestId}:{p_request:body.requestId,p_vehicle:vehicle});if(limitError||claim?.ok!==true)return reply(429,{error:'중복 요청이거나 인식 한도를 초과했습니다. 잠시 후 새 요청으로 시도하세요.'});
 if(isHancom){try{return reply(200,await hancomSubmit({secret:config.hancom,actor,vehicle,raw,format:body.format,callback:config.callback}));}catch(e){return reply(502,{error:e.message});}}
 const form=new FormData();form.set('base64Image','data:'+(body.format==='pdf'?'application/pdf':body.format==='png'?'image/png':'image/jpeg')+';base64,'+body.image);form.set('OCREngine','2');form.set('language','auto');form.set('isTable','true');form.set('detectOrientation','true');form.set('isOverlayRequired','false');form.set('isCreateSearchablePdf','false');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),35000);let response,data;try{response=await fetchImpl('https://api.ocr.space/parse/image',{method:'POST',redirect:'error',headers:{apikey:config.secret},body:form,signal:controller.signal});if(!response.ok)return reply(502,{error:'OCR.space 인식에 실패했습니다. 연결·이용 한도 또는 파일을 확인하세요.'});data=await response.json();}finally{clearTimeout(timer);}
 if(data.IsErroredOnProcessing||data.OCRExitCode!==1||!Array.isArray(data.ParsedResults)||data.ParsedResults.length!==1||data.ParsedResults[0]?.FileParseExitCode!==1)return reply(422,{error:'차량 한 대의 등록증 한 페이지씩 올려주세요. 선명한 JPG·PNG로 다시 시도할 수 있습니다.'});
 const text=data.ParsedResults[0].ParsedText;if(typeof text!=='string'||text.length>80000)return reply(422,{error:'등록증 인식 결과를 확인할 수 없습니다.'});return reply(200,{ok:true,...parseText(text),provider:'ocr-space'});
 }catch{return reply(500,{error:'인식 요청을 완료하지 못했습니다. 자동 재시도하지 않습니다. 연결 상태를 확인한 뒤 다시 시도하세요.'});}
};}

const registrationPlate=v=>String(v||'').normalize('NFC').replace(/\s/g,'');
const validDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const spaced=s=>s.split('').map(c=>c.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\s*');
function parseRegistrationText(text){
 const t=String(text||'').normalize('NFKC').slice(0,80000),fields={},review=[];
 const regions='서울 부산 대구 인천 광주 대전 울산 경기 강원 충북 충남 전북 전남 경북 경남 제주 세종'.split(' ').map(spaced).join('|');
 const plates=[...new Set((t.match(new RegExp('(?:'+regions+')?\\s*\\d{2,3}\\s*[가-힣]\\s*\\d{4}','g'))||[]).map(registrationPlate))];if(plates.length===1)fields.plateNo=plates[0];else review.push('차량번호');
 const vins=[...new Set(t.toUpperCase().match(/\b[A-HJ-NPR-Z0-9]{17}\b/g)||[])];if(vins.length===1)fields.vin=vins[0];else review.push('차대번호');
 const numeric=[['grossWeightKg','총중량','kg'],['maxLoadKg','최대적재량','kg'],['lengthMm','길이','mm'],['widthMm','너비','mm'],['heightMm','높이','mm']];
 for(const [key,label,unit] of numeric){const re=new RegExp(spaced(label)+'\\s*(?:\\('+unit+'\\))?\\s*[:：]?\\s*([0-9][0-9,]*(?:\\.[0-9]+)?)\\s*('+unit+'|㎏|㎜|톤|t)?(?=\\s|$|[),])','ig');const values=[...t.matchAll(re)].map(m=>{const n=Number(m[1].replace(/,/g,''));return /^(톤|t)$/i.test(m[2]||'')&&unit==='kg'?n*1000:n;});if(values.length===1&&values[0]>0&&values[0]<=200000)fields[key]=values[0];else review.push(label);}
 for(const [key,label] of [['model','차명'],['registeredType','차종']]){const m=t.match(new RegExp('(?:^|\\n)\\s*(?:[①-⑳0-9.()]+\\s*)?'+spaced(label)+'\\s*[:：]?\\s*([^\\n:：]{1,50})','m'));if(m){const v=m[1].trim();if(v&&!/소유자|주소|주민|차대|연료|형식|용도/.test(v))fields[key]=v;}}
 const date=s=>{const m=String(s).match(/(19\d{2}|20\d{2})[.\-/년\s]+(\d{1,2})[.\-/월\s]+(\d{1,2})/);if(!m)return '';const v=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');return validDate(v)?v:'';};
 const first=t.match(new RegExp(spaced('최초등록일')+'[^\\n]{0,60}'));if(first){const v=date(first[0]);if(v)fields.firstRegisteredAt=v;}
 const made=t.match(new RegExp(spaced('제작연월')+'\\s*[:：]?\\s*(19\\d{2}|20\\d{2})[.\\-/년\\s]+(\\d{1,2})'));if(made){const v=made[1]+'-'+made[2].padStart(2,'0');if(/^\d{4}-(0[1-9]|1[0-2])$/.test(v))fields.manufacturedAt=v;}
 const expiry=t.match(new RegExp(spaced('검사유효기간')+'[^\\n]{0,100}'));if(expiry){const dates=[...expiry[0].matchAll(/(?:19|20)\d{2}[.\-/년\s]+\d{1,2}[.\-/월\s]+\d{1,2}/g)].map(m=>date(m[0])).filter(Boolean);if(dates.length===2&&dates[1]>=dates[0])fields.inspectionExpiry=dates[1];else review.push('검사 유효기간 종료일');}
 return {fields,review:[...new Set(review)],warning:'인식값을 등록증과 대조하세요. 비어 있는 항목은 직접 입력할 수 있습니다.'};
}

const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
Deno.serve(createRegistrationOcrHandler({userClient:(authorization)=>createClient(Deno.env.get('SUPABASE_URL'),Deno.env.get('SUPABASE_ANON_KEY'),{...options,global:{headers:{Authorization:authorization}}}),config:{hancom:Deno.env.get('HANCOM_OCR_API_KEY')||'',callback:Deno.env.get('SUPABASE_URL')+'/functions/v1/driver-registration-ocr?notify=1',secret:Deno.env.get('OCR_SPACE_API_KEY')||'',enabled:Deno.env.get('OCR_SPACE_ENABLED')==='true'},parseText:parseRegistrationText}));
