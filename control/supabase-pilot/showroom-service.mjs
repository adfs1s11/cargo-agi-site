function isZeekr(row={}) {
  const declared=String(row.brand||'').trim();
  if (/^(?:지커|ZEEKR)$/i.test(declared)) return true;
  if (declared && !/^(?:기타|미분류|미입력|UNKNOWN|-)$/i.test(declared)) return false;
  const model=String(row.model||'').trim();
  return /지커|ZEEKR/i.test(model+' '+(row.customer||'')) ||
    (/^7\s?X$/i.test(model) && /PH선광|피에이치선광|지커|ZEEKR/i.test(String(row.customer||'').replace(/\s/g,'')));
}
// Included in the authenticated workspace-actions service alongside the shared ledger functions.
function showroomKey(value){return String(value||'').trim().replace(/\s+/g,' ').toLowerCase();}
function showroomMake(row){
 if(isZeekr(row))return 'ZEEKR';
 const fromPolicy=productHistoryBrand(row);
 if(fromPolicy!=='기타')return fromPolicy;
 const s=String(row.model||'')+' '+String(row.customer||'');
 for(const [code,rx] of [['BMW',/BMW|비엠더블유/i],['AUDI',/AUDI|아우디/i],['PORSCHE',/PORSCHE|포르쉐/i],['HONDA',/HONDA|혼다/i],['VOLVO',/VOLVO|볼보/i],['BYD',/BYD|비와이디/i],['TESLA',/TESLA|테슬라/i],['MBK',/MERCEDES|벤츠/i],['POLSTAR',/POLE?STAR|폴스타/i],['GM',/쉐보레|CHEVROLET/i]])if(rx.test(s))return code;
 return '기타';
}
async function showroomNotice(actor,input,env=name=>Deno.env.get(name),call=rpc,send=fetch){
 const {mode,day,brand,stage}=input,source=input.source;
 if(!['list','send'].includes(mode)||!(['assigned','departed'].includes(stage)||(mode==='list'&&stage==='auto'))||!['dispatch','kgm'].includes(source)||typeof brand!=='string'||!brand.trim()||brand.length>60)throw Error('운송일·브랜드·안내 시점을 선택하세요.');
 const db=(action,p)=>call('mm_showroom_service',{p_actor:actor,p_mode:action,p});
 const ctx=await db('context',{day,brand,source,...(input.practice===true?{practice:true}:{})});
 const contacts=new Map(ctx.contacts.map(c=>[showroomKey(c.destination),c]));
 const candidates=source==='kgm'?ctx.dispatch.map(row=>({row,kind:row.status==='assigned'||row.status==='transit'?'assigned':'pending'})):
  [...createDispatchLedger(ctx.dispatch,{assignments:ctx.assignments||[]}).groups.values()];
 const key=env('SOLAPI_API_KEY')||env('solapi-api'),secret=env('SOLAPI_API_SECRET'),sender=String(env('KGM_SOLAPI_FROM')||'').replace(/[- ]/g,'');
 const origin=env('SOLAPI_RELAY_ORIGIN'),relayToken=env('SOLAPI_RELAY_TOKEN');
 const ready=Boolean(key&&secret&&/^0[0-9]{7,10}$/.test(sender)&&(!origin||(/^https:\/\//.test(origin)&&relayToken)));
 const records=[];
 for(const group of candidates){
  const row=group.row;
  if((source==='kgm'?'KGM':showroomMake(row))!==brand||row.archivedAt||row.duplicateOf||group.kind==='excluded')continue;
  const contact=contacts.get(showroomKey(row.destination));
  const rules=ctx.rules.filter(r=>r.customer===row.customer);
  const specific=rules.filter(r=>r.brand&&(r.brand===row.brand||canonicalProductBrand(r.brand)===brand));
  const applicable=specific.length?specific:rules.filter(r=>!r.brand);
  const policy=applicable.find(r=>['internal','external'].includes(r.channel))||applicable[0];
  const channel=brand==='TESLA'?'external':policy?.channel||'sms';
  const restricted=channel==='external'||channel==='internal';
  const trip=source==='dispatch'&&ctx.trips.find(t=>t.order_id===row.id&&t.driver_id===row.driverId&&t.scope&&JSON.stringify(JSON.parse(t.scope))===JSON.stringify([row.vin,row.customer,row.origin,row.destination].map(v=>v??null)));
  const phase=(source==='kgm'?row.status==='completed':trip?.arrived_at)?'completed':
    (source==='kgm'?row.status==='transit':trip?.departed_at)?'departed':group.kind==='assigned'&&assignedDriver(row)?'assigned':'pending';
  const noticeStage=stage==='auto'?phase:stage;
  const status=ctx.attempts[row.id+'/'+noticeStage]||'ready';
  let reason='';
  if(brand==='TESLA')reason='테슬라 자체 시스템 안내';
  else if(phase==='completed')reason='배송 완료 · 문자 없음';
  else if(group.kind!=='assigned'||!assignedDriver(row))reason=group.reason||'실기사 배정 확인 필요';
  else if(source==='dispatch'&&(dispatchChanges(row).dateChanged||row.manualAssignmentClearedAt||String(row.note||'').startsWith('[배차 연기]')))reason='배차 변경 확인 필요';
  else if(noticeStage==='departed'&&phase!=='departed')reason='출발 확인 대기';
  else if(noticeStage==='assigned'&&phase==='departed')reason='이미 출발한 운송';
  else if(restricted)reason=channel==='internal'?'사내 처리 · 문자 없음':'거래처 자체 안내 방식 적용';
  else if(!contact)reason='전시장 담당자 미등록';
  else if(status==='accepted')reason='발송사 접수';
  else if(status==='uncertain'||status==='sending')reason='발송 결과 확인 중 · 중복 발송 보류';
  else if(!ready)reason='회사 발신 설정 확인 필요';
  const draft=['[엠앤엠통운] '+(noticeStage==='assigned'?'차량이 배정되었습니다.':'배송 차량이 출발했습니다.'),day+' · '+(row.model||brand),'도착지 '+row.destination,row.vin?'차대번호 끝 '+String(row.vin).slice(-6):''].filter(Boolean).join('\n');
  records.push({id:row.id,phase,arrivalWindow:ctx.arrivalWindows?.[row.id]||'',customer:row.customer||'',channel,ruleBrand:specific.length===1?specific[0].brand:brand,ruleConflict:specific.length>1,arrivalDate:row.arrivalDate||'',external:restricted||brand==='TESLA',model:row.model||'',destination:row.destination||'',vinEnd:String(row.vin||'').slice(-6),manager:contact?.manager||'',showroom:contact?.showroom||'',last4:contact?.last4||'',contactRevision:contact?.revision||0,orderRevision:row.revision??ctx.revision,driverId:row.driverId,channelBrand:specific.find(r=>r.channel!=='sms')?.brand||specific[0]?.brand,draft,reason,status});
 }
 if(mode==='list')return {records:records.map(({driverId,channelBrand,...visible})=>visible),ready};
 const item=records.find(r=>r.id===input.id);
 if(stage==='departed'){
  const eta=input.eta;
  if(!eta||!/^20\d\d-\d\d-\d\d$/.test(eta.day)||!Number.isFinite(Date.parse(eta.day))||new Date(eta.day).toISOString().slice(0,10)!==eta.day||eta.day<day||!['오전','오후'].includes(eta.period))throw Error('도착 예정일과 오전·오후를 선택하세요.');
  if(item)item.draft+='\n도착 예정: '+eta.day+' '+eta.period;
 }
 if(!item||item.reason||item.draft!==input.draft||item.contactRevision!==input.contactRevision||item.orderRevision!==input.orderRevision)throw Error(item?.reason||'운송이나 수신처가 변경되었습니다. 다시 조회하세요.');
 const a=await db('claim',{id:item.id,source,brand,day,stage,revision:ctx.revision,orderRevision:item.orderRevision,contactRevision:item.contactRevision,driverId:item.driverId,channelBrand:item.channelBrand,request:input.request,eta:stage==='departed'?input.eta:null});
 let state='uncertain',providerId=null;
 try{
  const date=new Date().toISOString(),salt=crypto.randomUUID().replaceAll('-',''),enc=new TextEncoder();
  const signing=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',signing,enc.encode(date+salt))),v=>v.toString(16).padStart(2,'0')).join('');
  const headers={'Content-Type':'application/json',Authorization:'HMAC-SHA256 apiKey='+key+', date='+date+', salt='+salt+', signature='+sig};
  if(origin)headers['X-Relay-Token']=relayToken;
  const res=await send((origin?new URL(origin).origin:'https://api.solapi.com')+'/messages/v4/send-many/detail',{method:'POST',headers,body:JSON.stringify({messages:[{from:sender,to:a.to,text:item.draft,type:'LMS',customFields:{noticeId:a.attempt}}],showMessageList:true,allowDuplicates:false}),redirect:'error',signal:AbortSignal.timeout(13000)});
  const data=await res.json();
  if(data.failedMessageList?.length||[400,401,403,422].includes(res.status))state='failed';
  else if(res.ok&&data.messageList?.[0]?.messageId){state='accepted';providerId=data.messageList[0].messageId;}
 }catch{/* Unknown provider outcome must stay blocked against a second submission. */}
 await db('finish',{attempt:a.attempt,state,providerId});
 return {state};
}
