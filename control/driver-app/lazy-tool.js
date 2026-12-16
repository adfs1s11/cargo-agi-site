export function loadTool(name){
 if(window[name])return Promise.resolve(window[name]);
 const path={XLSX:'../vendor/xlsx.full.min.js',Tesseract:'../driver/vendor/tesseract.min.js'}[name];
 return new Promise((resolve,reject)=>{
  const s=document.createElement('script');s.src=path;
  s.onload=()=>window[name]?resolve(window[name]):s.onerror();
  s.onerror=()=>{s.remove();reject(Error('처리 도구를 불러오지 못했습니다. 연결 상태를 확인하세요.'))};
  document.head.append(s);
 });
}
