const sourceDigest='54e4a4c931d6fa368e581e2fcc76e083d845ba334d015430bdee0e40cdd97db2';

// Only the company's designated source may receive the old account credentials.
export async function migrationSource(value){
  const url=String(value||'').trim();
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url))throw Error('기존 원장의 Google 웹 앱 배포 주소를 확인하세요.');
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url));
  const digest=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  if(digest!==sourceDigest)throw Error('회사에서 지정한 이전 원장의 주소와 일치하지 않습니다.');
  return url;
}
