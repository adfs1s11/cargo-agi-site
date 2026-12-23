// Compressed captures normally stay below 420 kB. Keep larger legacy images readable.
export function safeIncidentImage(value){
  const limit=5*1024*1024;
  if(typeof value!=='string'||value.length>4*Math.ceil(limit/3)+32)return false;
  const header=/^data:image\/(jpeg|png|webp);base64,/.exec(value);
  if(!header)return false;
  const data=value.slice(header[0].length);
  if(!data.length||data.length%4||!/^[a-zA-Z0-9+/]+={0,2}$/.test(data))return false;
  if(data.length*3/4-(data.endsWith('==')?2:data.endsWith('=')?1:0)>limit)return false;
  const sig=atob(data.slice(0,16));
  if(header[1]==='jpeg')return sig.startsWith('\xff\xd8\xff');
  if(header[1]==='png')return sig.startsWith('\x89PNG\r\n\x1a\n');
  return sig.startsWith('RIFF')&&sig.slice(8,12)==='WEBP';
}
