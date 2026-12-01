import {unzipSync,zipSync,strFromU8,strToU8} from '../../../vendor/fflate.js';
export const company='엠앤엠통운(주)';
export function contractFields(row){
 const normalize=s=>String(s||'').replace(/주식회사|\(주\)|㈜|\s/g,'');
 return {scope:row.owner?(normalize(row.owner)===normalize(company)?'yes':'no'):'unknown',employment:'unknown',employee:'',contract:'',driver:row.driver||'',birth:'',joined:'',license:'',cargo:'',drv:'',reason:'',...row.fields};
}
export function issues(f){
 const list=[];
 if(!f.driver)list.push('실운전자 공란');
 if(f.employment==='unknown')list.push('고용 여부 미확인');
 if(f.employment==='yes'&&(!f.employee||!f.contract))list.push('고용 성명·계약일 확인');
 if(f.driver){
  if(!f.birth)list.push('생년월일 미입력');
  if(!f.joined)list.push('협회 입사일 미입력');
  if(!f.license||!f.cargo)list.push('취득연도 미입력');
  if(!f.drv)list.push('DRV 등록일 미입력');
 }
 if(f.joined&&f.drv){
  const [y,m]=f.joined.split('-').map(Number);
  if(f.drv>new Date(Date.UTC(y,m,10)).toISOString().slice(0,10))list.push('입사 지연보고 확인');
 }
 if(f.cargo&&f.license&&f.cargo<f.license)list.push('취득연도 역전');
 return list;
}
const date=s=>s.replaceAll('-','.');
export async function makeContractBook(rows,day,author){
 const response=await fetch(new URL('../../../templates/district-contract-v1.xlsx',import.meta.url));
 if(!response.ok)throw Error('서식 4를 불러올 수 없습니다.');
 const zip=unzipSync(new Uint8Array(await response.arrayBuffer())),name='xl/worksheets/sheet1.xml';
 const doc=new DOMParser().parseFromString(strFromU8(zip[name]),'application/xml');
 const xml=doc.documentElement.namespaceURI,el=name=>doc.createElementNS(xml,name);
 function put(c,value){
  c.replaceChildren();c.setAttribute('t','inlineStr');const is=el('is'),t=el('t');t.textContent=String(value??'');is.append(t);c.append(is);
 }
 put(doc.querySelector('c[r="A2"]'),'□ 작성일  '+date(day));
 put(doc.querySelector('c[r="I2"]'),'□ 작성자  '+author);
 const data=doc.querySelector('sheetData'),sample=data.querySelector('row[r="6"]');sample.remove();
 rows.forEach((row,i)=>{
  const f=contractFields(row),r=sample.cloneNode(true),y=i+6;
  r.setAttribute('r',y);r.setAttribute('ht',Math.max(34,16*Math.ceil(f.reason.length/24),16*f.reason.split('\n').length));
  const values=[i+1,row.plate,f.employment==='yes'?f.employee:'',f.employment==='yes'?date(f.contract):'',f.driver,f.birth,date(f.joined),f.license,f.cargo,date(f.drv),f.reason];
  [...r.children].forEach((c,j)=>{c.setAttribute('r',String.fromCharCode(65+j)+y);put(c,values[j]);});data.append(r);
 });
 doc.querySelector('dimension').setAttribute('ref','A1:K'+(5+rows.length));
 zip[name]=strToU8(new XMLSerializer().serializeToString(doc));return zipSync(zip);
}
