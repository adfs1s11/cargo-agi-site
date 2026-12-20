self.onmessage=async({data})=>{
 try{
  importScripts('../../../../vendor/xlsx.full.min.js');
  const {collect}=await import('./aggregate.js');
  const c=collect();
  if(data.length<1||data.length>2)throw Error('원본 한두 개를 선택하세요.');
  for(const file of data){
   if(file.size>95000000)throw Error('파일당 95MB 이하만 지원합니다.');
   c.add(await file.arrayBuffer(),self.XLSX);
  }
  if(c.files.some(f=>f.check.some(n=>n!==0)))throw Error('원본 계와 상세 합계가 다릅니다.');
  postMessage({excluded:c.excluded,months:Array.from(c.months,([ym,g])=>[ym,Array.from(g.values())])});
 }catch(e){postMessage({error:String(e.message||'원본 형식 오류').slice(0,130)})}
};
