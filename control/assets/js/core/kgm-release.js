const clean=v=>String(v??'').trim();
const key=v=>clean(v).replace(/\s/g,'').toUpperCase();
export const labels=['색출','용품','세차','인도','출문'];
export const codes=['find','fit','wash','hand','gate'];
export function stamp(input,dayOnly=false){
 if(!clean(input))return '';
 let v=clean(input);
 if(typeof input==='number'&&input>35000&&input<80000)v=new Date(Math.round(input*86400)*1000-2209161600000).toISOString().slice(0,19);
 const m=v.match(/^(20\d\d)[.\/-]?(\d\d)[.\/-]?(\d\d)(?:[ T]+(\d{1,2}):(\d\d)(?::(\d\d))?)?$/);
 if(!m||!dayOnly&&!m[4])throw Error('날짜·시간 형식 확인');
 const date=m.slice(1,4).join('-'),t=date+'T'+(m[4]||'00').padStart(2,'0')+':'+(m[5]||'00')+':'+(m[6]||'00');
 if(!Number.isFinite(Date.parse(t+'Z'))||new Date(t+'Z').toISOString().slice(0,19)!==t)throw Error('잘못된 시각');
 return dayOnly?date:t;
}
export function parseRelease(matrix,hidden,mode,day,includeHidden=false){
 const base=mode==='base';
 const fields=base?['계약번호','모델','차대번호','스펙','컬러','ST','대리점','탁송지','주소','출고일','고객명']:['모델','차대번호','계약번호','출고일','용품내역','색출시작','용품완료','세차완료','인도완료','출문완료'];
 const start=matrix.slice(0,12).findIndex(r=>fields.every(k=>r.map(key).includes(k)));
 if(start<0)throw Error((base?'1번 출고차량 리스트':'2번 작업 현황')+' 머리글을 확인하세요.');
 const head=matrix[start].map(key),phone=head.indexOf('고객명')+1;
 if(fields.some(k=>head.indexOf(k)!==head.lastIndexOf(k))||base&&head[phone]!=='연락처')throw Error('중복 열 또는 고객명 다음 연락처 열을 확인하세요.');
 const bad=[],list=[],count=new Map(),hide=new Set(hidden);
 for(let i=start+1;i<matrix.length;i++){
  const r=matrix[i],line=i+1,cell=k=>r[head.indexOf(k)],text=k=>clean(cell(k));
  if(!r.some(clean))continue;
  try{
   if(hide.has(line)&&(base||!includeHidden))throw Error('숨김행 보류');
   const model=key(cell('모델')),contract=key(cell('계약번호')),raw=cell('차대번호'),chassis=typeof raw==='number'?String(raw).padStart(6,'0'):key(raw);
   const releaseDate=stamp(cell('출고일'),true);
   if(!/^[A-Z0-9-]{2,20}$/.test(model)||!/^[0-9]{6}$/.test(chassis)||!/^[A-Z0-9-]{6,24}$/.test(contract)||!releaseDate)throw Error('모델·차대번호·계약번호·출고일 확인');
   const p={model,contract,chassis,releaseDate,line,hidden:hide.has(line)};
   if(releaseDate>day)throw Error('운송일 이후 출고분');
   if(base){
    const time=stamp(cell('출고일')),addr=text('주소'),place=text('탁송지');
    if(!addr&&!place)throw Error('주소 없음');
    const n=clean(r[phone]).replace(/[\s()-]/g,'');
    Object.assign(p,{addr,place,releaseTime:time.slice(11,16),phone:/^010\d{8}$/.test(n)?n:'',customerName:text('고객명'),color:text('컬러'),salesOffice:text('대리점'),spec:text('스펙'),sourceStage:text('ST')});
   }else{
    const option=text('용품내역');
    p.option=!!option&&option!=='-';p.times={};
    for(const [idx,col] of fields.slice(5).entries()){
     if(idx===1&&!p.option)continue;
     const t=stamp(cell(col));if(!t)continue;
     p.times[codes[idx]]=t;
    }
   }
   const id=model+'|'+chassis;
   count.set(id,(count.get(id)||0)+1);list.push({id,p});
  }catch(e){bad.push({line,reason:e.message})}
 }
 const rows=[];for(const {id,p} of list)if(count.get(id)===1)rows.push(p);else bad.push({line:p.line,reason:'파일 내 차량 중복'});
 return {rows,bad};
}
export function steps(p){
 if(!p)return [];
 const times=p.times||{},skip=p.option===false;
 const done=codes.reduce((n,c,i)=>times[c]?i:n,-1);
 const next=codes.findIndex((c,i)=>i>done&&(!skip||i!==1));
 return codes.map((c,i)=>({label:labels[i],time:times[c]||'',active:i===next,skip:i===1&&skip}));
}
