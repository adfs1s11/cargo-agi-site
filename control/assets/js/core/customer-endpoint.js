export function customerEndpoint(config){
 if(config.provider==='supabase'){
  if(config.supabase?.url!=='https://wlrtwatqcspdroraeuni.supabase.co'||!config.cloud||!config.enabled)throw Error('고객 조회 연결을 준비 중입니다.');
  return config.supabase.url+'/functions/v1/customer-read';
 }
 // Production customer links must always resolve to the configured Supabase project.
 if (['cargo-agi.com','www.cargo-agi.com'].includes(globalThis.location?.hostname)) throw Error('고객 조회 연결 설정을 확인하세요.');
 if(!config.cloud||!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(config.endpoint||''))throw Error('고객 조회 연결을 준비 중입니다.');
 return config.endpoint;
}
