import {listOrder} from './column-order.js';
import {matchMany} from '../core/multi-search.js';
import {mountSheetRefresh} from './sheet-refresh-day.js';
import {readDispatchSheet as sourceCall} from '../core/supabase-session.js';
import {loadClosingStatus} from '../core/closing-status.js';
import {loadSheetConnection,rememberSheetConnection,validSheetConnection} from '../core/sheet-connection.js';
import {flushShared} from '../core/cloud.js';
import {referencePeriod,ensureWorkspaceStores,saveSheetPeriod} from '../core/supabase-cloud.js';
import {supabaseMode,workspaceProfile} from '../core/supabase-session.js';
import { state,saveSettings,setWorkdate } from '../core/data.js';
import { esc,nf,todayStr,openModal,toast,exportXlsx } from '../core/utils.js';
import { spreadsheetId,validatePeriod,tabDate,reviewSheetRows,commitSheetRows,planPeriodImport } from '../core/sheet-import.js';

export function splitSheetCandidates(result,updatesOnly){
  const changes=[],fresh=[];
  for(const r of result.rows)(r.importDisposition==='coreChanged'?changes:fresh).push(r);
  return {changes,fresh,actionable:updatesOnly?result.updates:[...fresh,...result.updates]};
}

export function sheetChangeNotice(changes){
  if(!changes.length)return '';
  return `<details open class="route-review"><summary><strong>원장과 다른 배차 ${nf(changes.length)}건</strong></summary>
    <p>아래 일괄 반영에서는 중복 오더를 만들지 않습니다. 오늘·내일은 서버 자동 갱신 또는 오늘 갱신·내일 갱신으로 대상 건을 기존 배차에 반영합니다. 기사 공개·확정 편성·운행·마감·중복 건은 별도 확인하세요.</p>
    <div class="scroll-x"><table class="data"><thead><tr><th>운송일 · 차대번호</th><th>변경 항목</th><th>기존 배차</th><th>구글시트</th></tr></thead>
    <tbody>${changes.map(r=>{
      const link='#/board?'+new URLSearchParams({view:'manage',date:r.date,from:r.date,q:r.vin});
      const diffs=r.coreChanges||[];
      return diffs.map((c,i)=>`<tr>${i?'':`<td rowspan="${diffs.length}">${esc(r.date)}<br><a href="${esc(link)}" target="_blank" rel="noopener noreferrer" title="배차판에서 해당 일자와 차량 조회">${esc(r.vin)} ↗</a><br>${esc(r.tab)} · ${nf(r.rowNumber)}행${r.relatedCount>1?'<br>복수 배차 · 비교 후보 1건 표시':''}</td>`}<td>${esc(c.label)}</td><td>${esc(c.before)}</td><td><strong>${esc(c.after)}</strong></td></tr>`).join('');
    }).join('')}</tbody></table></div></details>`;
}

export function sheetIssueRows(result,batches,sourceId){
  const source=new Map();for(const b of batches)for(const r of b.rows||[])source.set(b.title+'|'+r.rowNumber,{b,r});
  return [...result.held.map(x=>({...x,kind:'보류'})),...result.outside.map(x=>({...x,kind:'날짜 불일치'}))].map(x=>{
    const hit=source.get(x.sheet+'|'+x.row),b=hit?.b||batches.find(b=>b.title===x.sheet),values=hit?.r.values||[],headers=b?.headers||[];
    const cell=name=>{const i=headers.indexOf(name);return i<0?'':String(values[i]??'');};
    const missing=['거래처','출발지','도착지','차대번호'].filter(k=>!cell(k).trim());
    const row=Number(x.row),url=b&&Number.isInteger(row)&&row>0?'https://docs.google.com/spreadsheets/d/'+encodeURIComponent(sourceId)+'/edit#gid='+encodeURIComponent(b.sheetId)+'&range='+encodeURIComponent('A'+row+':V'+row):'';
    return {...x,url,customer:cell('거래처'),dateRaw:cell('출발시간'),vin:cell('차대번호'),model:cell('차종'),countRaw:cell('댓수'),origin:cell('출발지'),destination:cell('도착지'),missing:missing.join(' · ')};
  });
}
export function openSheetIssues(issues){
  let page=0;
  openModal({title:'원본 문제 행 확인',sub:'원본은 자동 수정하지 않습니다. 담당자가 확인·수정한 뒤 일자 확인·미리보기를 다시 실행하세요.',size:'wide',body:'<div class="row layout-gap-10px-010670"><label>문제 구분<select class="select" id="issue-kind"><option value="">전체</option><option>보류</option><option>날짜 불일치</option></select></label><label data-ui-layout="layout-flex-1-83725d">검색<input class="input" id="issue-search" placeholder="탭·행 번호·거래처·VIN·문제 사유"></label></div><div id="issue-table" data-ui-layout="layout-margin-top-12px-0ee7f6"></div>',foot:'<button class="btn btn-primary" data-close>닫기</button>',onMount(el,close){
    el.querySelector('#issue-search').focus();
    const columnOrder=listOrder();
  const draw=()=>{const q=el.querySelector('#issue-search').value.trim().toLowerCase(),kind=el.querySelector('#issue-kind').value,rows=issues.filter(r=>(!kind||r.kind===kind)&&(!q||matchMany([r.sheet,r.row,r.customer,r.vin,r.reason,r.missing,r.model].join(' ').toLowerCase(), q))),pages=Math.max(1,Math.ceil(rows.length/50));page=Math.min(page,pages-1);
      el.querySelector('#issue-table').innerHTML=`<p><b>${nf(rows.length)}행</b> · ${page+1}/${pages}페이지 · 공란은 임의로 채우지 마세요.</p><div class="scroll-x layout-max-height-55vh-8b25df"><table class="data"><thead><tr><th>원본 위치</th><th>문제·확인 사항</th><th>거래처·차종</th><th>원문 일자·대수</th><th>VIN·구간</th></tr></thead><tbody>${columnOrder.rows(rows,r=>[r.sheet+' '+r.row,r.kind+' '+r.reason,r.customer,r.dateRaw,r.vin]).slice(page*50,page*50+50).map(r=>`<tr><td>${esc(r.sheet)} · ${nf(r.row)}행<br>${r.url?`<a class="btn btn-sm btn-ghost" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">원본 행 열기 ↗</a>`:''}</td><td><b>${esc(r.kind)}</b><p>${esc(r.reason)}</p>${r.missing?`<p class="text-red">공란: ${esc(r.missing)}</p>`:''}</td><td>${esc(r.customer||'미입력')}<br>${esc(r.model||'미입력')}</td><td>${esc(r.dateRaw||'일자 공란')}<br>댓수: ${esc(r.countRaw||'미입력')}</td><td>${esc(r.vin||'VIN 미입력')}<br>${esc(r.origin||'출발지 미입력')} → ${esc(r.destination||'도착지 미입력')}</td></tr>`).join('')||'<tr><td colspan="5">검색 조건에 해당하는 문제가 없습니다.</td></tr>'}</tbody></table></div><div class="row layout-gap-10px-30f429"><button class="btn btn-ghost" id="issue-prev" ${page===0?'disabled':''}>이전</button><button class="btn btn-ghost" id="issue-next" ${page>=pages-1?'disabled':''}>다음</button></div>`;
      columnOrder.bind(el.querySelector('#issue-table'),()=>{page=0;draw();});
  el.querySelector('#issue-prev').onclick=()=>{page--;draw();};el.querySelector('#issue-next').onclick=()=>{page++;draw();};
    };for(const id of ['issue-kind','issue-search'])el.querySelector('#'+id).oninput=()=>{page=0;draw();};draw();
  }});
}

export function openSheetImport({from=state.workdate||todayStr(),to=from,onImported=()=>{},periodReview=false,refreshOnReview=false}={}){
  const account=workspaceProfile()?.id;
  const allowed=()=>!supabaseMode()||(account&&workspaceProfile()?.id===account&&workspaceProfile()?.role==='admin');
  if(!allowed()){toast('원본 시트 연결은 관리자만 사용할 수 있습니다.','warn');return;}
  if(supabaseMode()&&!periodReview){
    openModal({title:'구글시트에서 배차 불러오기',body:'<section data-refresh></section>',foot:'<button class="btn btn-ghost" data-close>닫기</button><button class="btn btn-ghost" data-preview>선택 기간 미리보기 · 수동 반영</button>',onMount(el,close){
      const previewButton=el.querySelector('[data-preview]');
      let selectedDay='';
      mountSheetRefresh(el.querySelector('[data-refresh]'),job=>{if(job.inserted||job.updated||refreshOnReview)onImported(job);},(day,busy)=>{
        selectedDay=day;
        previewButton.disabled=busy;
        previewButton.textContent=day+' 미리보기 · 수동 반영';
      });
      previewButton.onclick=()=>{close();openSheetImport({from:selectedDay||from,to:selectedDay||to,onImported,periodReview:true});};
    }});
    return;
  }
  let preview=null,busy=false,saving=false,requestVersion=0,recorded=null;
  let saved=loadSheetConnection(),editingConnection=false;
  openModal({canDismiss:()=>!saving,title:'구글시트에서 배차 불러오기',sub:'운송일은 도착일 탭 기준입니다. 출발일 차이와 취소·일정 변경을 별도로 표시합니다.',size:'wide',
    body:`<div class="form-grid"><label class="field full">① SOURCE_SPREADSHEET_ID · 원본 배차판 ID 또는 주소<input class="input" id="gi-source" type="text" autocomplete="off" data-lpignore="true" data-1p-ignore placeholder="SOURCE_SPREADSHEET_ID의 값 또는 원본 배차판 URL" value="${esc(saved.sourceUrl||'')}"><span class="small muted">복사 위치: 프로젝트 설정(⚙) → 스크립트 속성 → SOURCE_SPREADSHEET_ID 행 오른쪽 ‘값’</span></label><label class="field">시작일<input class="input" type="date" id="gi-from" value="${esc(from)}"></label><label class="field">종료일<input class="input" type="date" id="gi-to" value="${esc(to)}"></label></div><p class="small muted">같은 연도에서 최대 31일 · 날짜 탭 기준 · 명시된 다른 날짜는 제외 · 차대번호 1개인 행의 빈 댓수는 1대 적용</p><label class="check"><input type="checkbox" id="gi-updates-only">기존 운송의 배정 변경만 반영</label><p class="small muted">고객 안내 전, 원본 배차가 확정되거나 변경된 날짜를 선택해 대조하세요. 모든 브랜드에서 기사·차량·연락처·회전·취소 변경을 확인합니다.</p><label class="check layout-margin-12px-0-0e001e"><input type="checkbox" id="gi-restore">수정 보호된 빈 배정도 원본으로 복원 검토</label><p class="small muted">선택 시 사용자가 해제했거나 수정 이력으로 보호된 빈 배정을 복원 후보로 표시합니다. 원본의 기사·차량·일자·대수를 확인한 뒤 확정하세요. 같은 운송의 기사 교체와 취소·미출고·지원은 아래 미리보기에서 변경 전후를 확인하고 반영하세요. 수동 수정·확정 편성·정산·마감은 보호합니다.</p><section class="insight layout-display-block-66a84c"><b id="gi-connection-status">${validSheetConnection(saved)?'저장된 연결을 사용합니다. 로그인 정보는 입력하지 마세요.':'이 브라우저·계정에 저장된 연결이 없습니다.'}</b><p class="small">${validSheetConnection(saved)?'날짜를 선택하고 일자 확인·미리보기를 누르세요.':'아래 연결 설정을 눌러 웹앱 주소와 READ_TOKEN을 한 번 등록하세요.'}</p><button type="button" class="btn btn-sm btn-ghost" id="gi-edit-connection">${validSheetConnection(saved)?'연결 설정 변경':'연결 설정'}</button><div id="gi-connection-editor" data-ui-layout="layout-margin-top-16px-92c18f" hidden><h3>관리자 최초 연결 · Google 메뉴와 같은 이름으로 입력</h3><p class="small">Apps Script에서 <b>M&M 메인배차판 읽기 전용 연결</b> 프로젝트를 여세요. 기존에 설정한 ‘값’을 복사하면 됩니다.</p><a class="btn btn-sm btn-ghost" href="https://script.google.com/home" target="_blank" rel="noopener noreferrer">Google Apps Script 열기 ↗</a><ol class="small layout-padding-left-20px-d8c39d"><li><b>SOURCE_SPREADSHEET_ID</b>의 값 → 위 ① 입력칸</li><li><b>배포 → 배포 관리 → 웹 앱 → URL</b> → 아래 ② 입력칸</li><li><b>READ_TOKEN</b>의 값 → 아래 ③ 입력칸</li></ol><div class="form-grid layout-margin-top-12px-0ee7f6"><label class="field full">② 웹 앱 → URL · 배포된 연결 주소<textarea class="input" id="gi-url" rows="2" autocomplete="off" autocapitalize="none" spellcheck="false" data-lpignore="true" data-1p-ignore disabled placeholder="https://script.google.com/macros/s/…/exec"></textarea><span class="small muted">복사 위치: 오른쪽 위 배포 → 배포 관리 → 활성 배포 선택 → 웹 앱 → URL의 복사 버튼. 끝이 /exec인 주소입니다. 배포 ID·라이브러리 URL은 사용하지 않습니다.</span></label><label class="field full">③ READ_TOKEN · 스크립트 속성의 연결키<input class="input" type="password" id="gi-token" autocomplete="off" autocapitalize="none" spellcheck="false" data-lpignore="true" data-1p-ignore disabled placeholder="READ_TOKEN 행 오른쪽 값 · 32자 이상"><span class="small muted">복사 위치: 프로젝트 설정(⚙) → 스크립트 속성 → READ_TOKEN 행 오른쪽 ‘값’. READ_TOKEN이라는 글자나 회사 로그인 비밀번호가 아닙니다.</span></label></div><p class="small">관리자용 원본 불러오기 설정입니다. 직원은 관제 로그인 후 공용 배차판을 조회하면 되며 이 연결키를 입력할 필요가 없습니다. ${supabaseMode()?'수동 조회용 연결키는 현재 관리자 탭에서만 사용합니다. 로그아웃 후 수동 조회할 때는 다시 입력하세요. 서버 자동 갱신은 계속됩니다.':'연결키는 현재 브라우저에 저장됩니다.'}</p><p id="gi-connection-feedback" role="status" class="small" aria-live="polite"></p><button type="button" class="btn btn-primary" id="gi-test-connection">연결 확인·저장</button><button type="button" class="btn btn-sm btn-ghost" id="gi-cancel-connection">설정 변경 취소</button><button type="button" class="btn btn-sm btn-ghost" id="gi-guide">기존 배차판 연결 안내</button></div></section><div class="row layout-gap-8px-9780cc"><button class="btn btn-primary" id="gi-preview">일자 확인·미리보기</button><span id="gi-progress" role="status" class="small muted"></span></div><div id="gi-results" aria-live="polite"></div>`,
    foot:'<button class="btn btn-ghost" data-close>닫기</button><button class="btn btn-primary" id="gi-import" disabled>확인한 신규·배정 갱신 반영</button>',
    onMount(el,close){
      const get=id=>el.querySelector('#gi-'+id),invalidate=()=>{preview=null;requestVersion++;get('import').disabled=true;get('results').innerHTML='';get('progress').textContent='조건을 확인한 뒤 미리보기를 다시 실행하세요.';};
      let centralSource=null,centralRequest=null,useLocal=false;
      const central=async()=>{
        if(!centralRequest)centralRequest=sourceCall({server:true},'connectionInfo',{}).then(({spreadsheetId:id,provider})=>{
          if(typeof id!=='string'||!/^[A-Za-z0-9_-]{20,150}$/.test(id))throw Error('서버 원본 시트 설정을 확인하세요.');
          centralSource={server:true,id,provider,sourceUrl:'https://docs.google.com/spreadsheets/d/'+id+'/edit'};
          return centralSource;
        }).finally(()=>{centralRequest=null;});
        return centralRequest;
      };
      if(supabaseMode()){
        const status=get('connection-status');
        status.textContent='운영 서버에 등록된 배차 시트를 확인하고 있습니다…';
        status.nextElementSibling.textContent='조회할 시작일과 종료일을 선택하세요.';
        get('source').readOnly=true;
        get('source').nextElementSibling.textContent='회사에서 등록한 원본 배차판을 사용합니다.';
        get('edit-connection').textContent='다른 연결 설정';
        central().then(config=>{
          if(!el.isConnected||editingConnection||!allowed())return;
          get('source').value=config.sourceUrl;
          status.textContent=config.provider==='sheets-v4'?'회사 배차판 연결됨 · Google Sheets API v4':'운영 서버 원본 배차판 연결됨';
        }).catch(error=>{
          if(!el.isConnected||editingConnection)return;
          status.textContent=validSheetConnection(saved)?'현재 탭의 관리자 연결을 사용합니다.':error.message;
          status.nextElementSibling.textContent='일자 확인·미리보기를 누르면 다시 확인합니다.';
        });
      }
      const progress=(stage,done,total)=>{const message=total==null?stage:stage+' · '+nf(done)+' / '+nf(total)+'건';get('progress').textContent=message;if(get('import').disabled&&get('confirm')?.checked)get('import').textContent=message;};
      for(const id of ['source','from','to','url','token'])get(id).oninput=invalidate;get('restore').onchange=invalidate;get('updates-only').onchange=invalidate;
      const editor=active=>{editingConnection=active;get('source').readOnly=supabaseMode()&&!active;if(!active)get('source').value=(!useLocal&&centralSource?centralSource:saved).sourceUrl||'';get('connection-feedback').textContent='';get('connection-editor').hidden=!active;for(const id of ['url','token']){get(id).value='';get(id).disabled=!active;}invalidate();};
      get('edit-connection').onclick=()=>{editor(true);get('url').focus();};
      get('cancel-connection').onclick=()=>editor(false);
      const lock=active=>{busy=active;const frozen=active||!!recorded;get('preview').disabled=frozen;for(const id of ['source','from','to','url','token','restore','updates-only'])get(id).disabled=frozen||(['url','token'].includes(id)&&!editingConnection);get('edit-connection').disabled=frozen;get('cancel-connection').disabled=frozen;get('test-connection').disabled=frozen;if(get('confirm'))get('confirm').disabled=frozen;};
      const checkConnection=async year=>{
        if(!allowed())throw Error('관리자 계정을 다시 확인하세요.');
        if(supabaseMode()&&!editingConnection&&!useLocal){
          let config=centralSource;
          if(!config){
            try{config=await central();}catch(error){if(!validSheetConnection(saved))throw error;}
          }
          if(config){
            const meta=await sourceCall(config,'mainMeta',{spreadsheetId:config.id,year});
            if(!el.isConnected||!allowed()||meta.version!=='main-readonly-1'||meta.spreadsheetId!==config.id)throw Error('운영 서버의 원본 배차판을 다시 확인하세요.');
            get('source').value=config.sourceUrl;
            get('connection-status').textContent=meta.provider==='sheets-v4'?'회사 배차판 연결됨 · Google Sheets API v4':'운영 서버 원본 배차판 연결됨';
            return {meta,sourceId:config.id,config};
          }
        }
        const sourceId=spreadsheetId(get('source').value.trim()),sourceUrl='https://docs.google.com/spreadsheets/d/'+sourceId+'/edit';
        const config=editingConnection?{url:get('url').value.trim(),token:get('token').value.trim()}:saved;
        if(!validSheetConnection(config))throw Error(editingConnection?'② 웹 앱 URL은 /exec로 끝나는 주소, ③ READ_TOKEN은 32자 이상의 값입니다. 각 입력칸 아래 복사 위치를 확인하세요. 로그인 이메일·비밀번호는 사용할 수 없습니다.':'저장된 연결이 없습니다. 연결 설정에서 ①~③을 입력하고 연결 확인·저장을 누르세요.');
        const meta=await sourceCall(config,'mainMeta',{spreadsheetId:sourceId,year});
        if(!el.isConnected||!allowed())throw Error('로그인 상태가 변경되었습니다. 연결 화면을 다시 여세요.');
        if(meta.version!=='main-readonly-1'||meta.spreadsheetId!==sourceId)throw Error('① 원본 ID와 Apps Script의 SOURCE_SPREADSHEET_ID 값이 같은지 확인하세요.');
        const next={...loadSheetConnection(),...config,sourceUrl};rememberSheetConnection(next);saved=next;useLocal=true;get('source').value=sourceUrl;
        editingConnection=false;get('connection-editor').hidden=true;get('url').value='';get('token').value='';get('connection-status').textContent='연결 확인·저장 완료 · 다음에는 날짜만 선택하세요.';get('edit-connection').textContent='연결 설정 변경';
        window.dispatchEvent(new Event('sheet-connection-saved'));
        return {meta,sourceId,config};
      };
      get('test-connection').onclick=async()=>{
        if(busy)return;invalidate();lock(true);get('progress').textContent='①~③ 연결 확인 중…';get('connection-feedback').textContent='Google 원본 연결 확인 중입니다. 잠시 기다려 주세요…';
        try{const {meta}=await checkConnection(todayStr().slice(0,4));get('progress').textContent=meta.title+' · 연결 확인·저장 완료. 시작일·종료일을 선택하고 일자 확인·미리보기를 누르세요.';}
        catch(e){get('connection-feedback').textContent='저장하지 못했습니다: '+e.message;get('progress').textContent='연결 저장 실패: '+e.message;get('results').innerHTML='<p class="insight warn" role="alert">'+esc(e.message)+'</p>';}
        finally{lock(false);}
      };
      get('guide').onclick=()=>openModal({title:'배차판 연결 안내',body:'기존 원본 시트 주소와 관리자가 발급한 읽기 전용 연결을 사용하세요. 연결 확인·저장 후 날짜를 선택해 미리볼 수 있습니다.',foot:'<button class="btn" data-close>닫기</button>'});
      get('preview').onclick=async()=>{
        if(busy)return;preview=null;get('import').disabled=true;get('results').innerHTML='';
        const version=++requestVersion;
        try{
          const from=get('from').value,to=get('to').value;validatePeriod(from,to);
          const allowProtectedEmpty=get('restore').checked;lock(true);get('progress').textContent='원본의 일자 탭 확인 중…';
          const {meta,sourceId,config}=await checkConnection(from.slice(0,4));
          const selected=(meta.sheets||[]).filter(s=>{const d=tabDate(s.title,from.slice(0,4));return d&&d>=from&&d<=to;});
          if(!selected.length)throw Error('연결은 확인·저장되었습니다. 선택 기간의 일자 탭이 없습니다. 시작일·종료일을 확인하세요.');
          const batches=[],pages=[];
          const direct=config.server && meta.provider==='sheets-v4';
          const readDays=async(verifyOnly)=>{
            for(let index=0;index<selected.length;index+=3){
              const group=selected.slice(index,index+3);
              progress(`원본 ${verifyOnly?'변경 확인':'조회'} · ${index+1}~${index+group.length}/${selected.length}개 일자 탭`);
              const response=await sourceCall(config,'mainDays',{spreadsheetId:sourceId,year:from.slice(0,4),from,to,sheetIds:group.map(s=>s.sheetId),verifyOnly});
              if(response?.batches?.length!==group.length)throw Error('선택한 일자 탭을 모두 확인하지 못했습니다.');
              for(const [j,batch] of response.batches.entries()){
                if(batch.sheetId!==group[j].sheetId||batch.title!==group[j].title||!/^[a-f0-9]{64}$/.test(batch.digest))throw Error('구글시트 일자 탭이 변경되었습니다. 다시 미리보기 하세요.');
                if(verifyOnly){
                  if(batch.digest!==batches[index+j].digest)throw Error('미리보기 이후 구글시트 편집으로 원본이 변경됐습니다. 다시 미리보기 하세요.');
                }else{
                  if(!Array.isArray(batch.rows)||!Array.isArray(batch.headers)||!batch.headers.length)throw Error('일자 탭 헤더와 행을 확인하세요.');
                  batches.push(batch);
                }
              }
            }
          };
          if(direct)await readDays(false);
          else for(let i=0;i<selected.length;i++){
            const sheet=selected[i];let startRow=2,pageCount=0,firstHeaders;
            do{
              get('progress').textContent=`${i+1}/${selected.length} · ${sheet.title} 탭 ${startRow}행부터 조회 중…`;
              const data=await sourceCall(config,'mainRows',{spreadsheetId:sourceId,sheetId:sheet.sheetId,year:from.slice(0,4),from,to,startRow,limit:500});
              if(data.sheetId!==sheet.sheetId||typeof data.title!=='string'||!Array.isArray(data.headers)||!data.headers.length||!Array.isArray(data.rows))throw Error('원본 조회 형식이 일치하지 않습니다.');
              if(data.title!==sheet.title||(firstHeaders&&JSON.stringify(firstHeaders)!==JSON.stringify(data.headers)))throw Error('구글시트 편집 중 변경이 확인됐습니다. 탭 이름 또는 열 제목이 바뀌었습니다. 잠시 후 다시 미리보기 하세요.');
              firstHeaders??=data.headers;
              if(data.nextRow!==null&&(!Number.isInteger(data.nextRow)||data.nextRow<=startRow))throw Error('원본 페이지 순서가 올바르지 않습니다.');
              pages.push({startRow,data});batches.push(data);startRow=data.nextRow;if(++pageCount>200)throw Error('한 번에 조회할 행이 너무 많습니다.');
            }while(startRow!==null);
          }
          const after=await sourceCall(config,'mainMeta',{spreadsheetId:sourceId,year:from.slice(0,4)});
          if(selected.some(s=>{const now=after.sheets.find(x=>x.sheetId===s.sheetId);return !now||now.title!==s.title||now.lastRow!==s.lastRow||now.columns!==s.columns;}))throw Error('구글시트 편집 중 변경이 확인됐습니다. 원본 탭 또는 행·열이 바뀌었습니다. 잠시 후 다시 미리보기 하세요.');
          if(direct && selected.length>3)await readDays(true);
          progress('선택 기간의 운영 배차 조회 중…');
          const period=supabaseMode()
            ? await referencePeriod(from,to,({loaded})=>progress(`운영 배차 ${nf(loaded)}건 조회 중…`),['dispatch']):null;
          const existing=period?period.records.dispatch:state.dispatch.filter(row=>row.date>=from&&row.date<=to);
          if(!el.isConnected)return;
          if(supabaseMode())await ensureWorkspaceStores(['assignments','drivers']);
          const result=await reviewSheetRows(batches,{from,to,spreadsheetId:sourceId,existing,assignments:state.assignments,drivers:state.drivers,allowProtectedEmpty,onProgress:progress});
          if(version!==requestVersion)return;
          preview={...result,period,sourceSnapshot:{...result.sourceSnapshot,checkedAt:new Date().toISOString()},from,to,title:meta.title,sourceSpreadsheetId:sourceId,allowProtectedEmpty};
          const issues=sheetIssueRows(result,batches,sourceId);
          const timeNotes=result.warnings.filter(w=>w.type==='departureDiff'||w.type==='jejuVoyage');
          const {actionable,changes,fresh}=splitSheetCandidates(result,get('updates-only').checked);
          preview.actionable=actionable;
          preview.held=[...result.held,...changes.map(r=>({sheet:r.tab,row:r.rowNumber,date:r.date,reason:r.importReason}))];
          const affected=new Set(actionable.map(r=>String(r.sourceSheetId)));
          preview.checkSource=async()=>{
            if(direct){
              try{
                const latest=await sourceCall(config,'mainMeta',{spreadsheetId:sourceId,year:from.slice(0,4)});
                const current=latest.sheets.filter(s=>{const d=tabDate(s.title,from.slice(0,4));return d&&d>=from&&d<=to;});
                if(current.length!==selected.length||selected.some(s=>!current.some(t=>t.sheetId===s.sheetId&&t.title===s.title)))throw Error('선택 기간의 일자 탭이 변경됐습니다. 다시 미리보기 하세요.');
                await readDays(true);
              }catch(error){invalidate();throw error;}
              return;
            }
            for(const {startRow,data} of pages){
              if(!affected.has(String(data.sheetId)))continue;
              progress(data.title+' 탭 '+startRow+'행부터 미리보기 이후 변경 확인 중…');
              const latest=await sourceCall(config,'mainRows',{spreadsheetId:sourceId,sheetId:data.sheetId,year:from.slice(0,4),from,to,startRow,limit:500});
              if(latest?.sheetId!==data.sheetId||!Array.isArray(latest.headers)||!Array.isArray(latest.rows)||typeof latest.title!=='string'||!(latest.nextRow===null||Number.isInteger(latest.nextRow)))throw Error('원본 응답 형식을 확인할 수 없습니다. 잠시 후 다시 시도하세요.');
              if(latest.title!==data.title||latest.nextRow!==data.nextRow||JSON.stringify(latest.headers)!==JSON.stringify(data.headers)||JSON.stringify(latest.rows)!==JSON.stringify(data.rows)){
                invalidate();
                throw Error('미리보기 이후 구글시트 편집으로 원본이 변경됐습니다. 일자 확인·미리보기로 최신 내용을 확인하세요.');
              }
            }
          };
          const dates=[...new Set(actionable.map(r=>r.date))].sort();
          get('import').textContent=actionable.length?(get('updates-only').checked?'확인한 배정 변경만 반영':'확인한 신규·배정 갱신 반영'):'대조 결과 저장';
          get('progress').textContent=`${meta.title} · 조회한 일자 탭 ${selected.length}개`;
          get('results').innerHTML=`${sheetChangeNotice(changes)}${issues.length?`<div class="insight warn" role="alert" data-ui-layout="layout-margin-bottom-14px-42a6ce"><b>확인 필요 ${nf(issues.length)}행 · 이 자료는 아직 반영되지 않았습니다.</b><p>보류 ${nf(result.held.length)}행 / 날짜 불일치 ${nf(result.outside.length)}행. 신규 0건이어도 원본 전체가 반영된 것은 아닙니다.</p><button class="btn btn-primary" id="gi-issues">문제 행 바로 확인 · 원본 열기</button></div>`:''}<div class="insight">동일 기준 대조: 원본 유효 ${nf(result.sourceSnapshot.source.units)}대 (배정 ${nf(result.sourceSnapshot.source.assigned)} · 미배차 ${nf(result.sourceSnapshot.source.pending)}) / 공용 유효 ${nf(result.sourceSnapshot.stored.units)}대 (배정 ${nf(result.sourceSnapshot.stored.assigned)} · 미배차 ${nf(result.sourceSnapshot.stored.pending)})<br>공용 미배차 중 사용자 해제 ${nf(result.sourceSnapshot.stored.manualPending)}대 · 수정 이력 보호 ${nf(result.sourceSnapshot.stored.modifiedPending)}대. 원본과의 차이가 모두 오류를 뜻하지는 않습니다. 수동 해제·수정, 상태 변경과 보류 사유를 확인하세요.<br>원본 대상 ${nf(result.reviewed)}행 → 신규 ${nf(fresh.length)}건 · 기존 배차 유지 ${nf(changes.length)}건 · 배정 변경 ${nf(result.updates.length)}건 · 등록된 건·원본 중복 제외 ${nf(result.duplicates.length)}건 · 보류 ${nf(result.held.length)}건 · 기간 밖 ${nf(result.outside.length)}건<br>선택 기간 ${esc(from)} ~ ${esc(to)} · 현재 서버 원장과 다시 대조한 결과입니다. 자동 반영된 건은 중복에서 확인하세요.<br>일자 탭 날짜 적용 ${nf(result.inferredDates)}건 · 단일 VIN 배차 유지 · 대수 확인 전 정산 보류 ${nf(result.inferredCounts)}건 (원본 값 보존)<br>청구·하불은 원본 값으로 보관하며 정산 확정금액으로 자동 적용하지 않습니다.</div><p class="small">${dates.map(date=>`${esc(date)}: ${nf(actionable.filter(r=>r.date===date).length)}건`).join(' · ')||'반영할 신규·배정 갱신이 없습니다.'}</p><div class="scroll-x"><table class="data"><thead><tr><th>판정 / 운송일 / 원본</th><th>거래처 / 구간</th><th>차대번호 / 기사</th><th>대수</th></tr></thead><tbody>${actionable.slice(0,50).map(r=>`<tr><td><b>${esc(r.importReason||'신규')}</b><br>${esc(r.date)}${r.arrivalDate?`<br>도착 ${esc(r.arrivalDate)}`:''}${(r.coreChanges||[]).map(c=>`<div class="small">${esc(c.label)}: ${esc(c.before)} → ${esc(c.after)}</div>`).join('')}<div class="tiny muted">${esc(r.tab)} ${r.rowNumber}행</div></td><td>${esc(r.customer)}<div class="small muted">${esc(r.origin)} → ${esc(r.destination)}</div></td><td>${esc(r.vin)}<div class="small muted">${esc(r.driver||(r.sourceAssignmentMarker?r.sourceAssignmentMarker+' · 실기사 대기':'미배차'))}${/-[0-9]+$/.test(r.vin)?' · 재출고':r.vin.length!==17?' · 축약 번호 원문':''}</div></td><td>${nf(r.count)}</td></tr>`).join('')}</tbody></table></div><p class="small muted">신규·배정 갱신 상위 50건 표시 · VIN을 먼저 확인하고 거래처·차종·출발·도착지·운송일·도착일자를 비교합니다. 동일 핵심 내용은 등록된 건으로 제외하며 연락처·메모·금액 차이만으로 보류하지 않습니다. 핵심 변경 신규는 기존 건을 삭제하지 않습니다. 대체 운송이면 기존 건의 취소 여부를 확인하세요. 동일 운송의 기사 교체와 예외 상태도 원본과 대조하며 수동 해제·확정 정산은 보호합니다.</p><button class="btn btn-sm btn-ghost" id="gi-candidates">신규·갱신·복원 전체 후보 내려받기</button>${result.held.length?`<details><summary>보류 사유 ${nf(result.held.length)}건</summary>${result.held.slice(0,100).map(r=>`<p class="small">${esc(r.sheet)} ${r.row}행: ${esc(r.reason)}</p>`).join('')}${result.held.length>100?'<p>상위 100건 표시</p>':''}</details>`:''}${result.held.length||result.outside.length?'<button class="btn btn-sm btn-ghost" id="gi-exclusions">보류·기간 밖 전체 내역 내려받기</button>':''}<details><summary>등록된 건·원본 중복 제외 ${nf(result.duplicates.length)}건 확인</summary><p class="small">아래 자료는 다시 등록하지 않습니다. 원본 행 이동·부가정보 차이는 신규 기준이 아닙니다.</p><div class="scroll-x"><table class="data"><thead><tr><th>판정 / 원본</th><th>운송일 / VIN</th><th>거래처 / 차종</th><th>구간 / 도착일자</th></tr></thead><tbody>${result.duplicates.slice(0,100).map(r=>`<tr><td>${esc(r.importReason||'등록된 건 · 중복 제외')}<br>${esc(r.tab)} · ${nf(r.rowNumber)}행</td><td>${esc(r.date)}<br>${esc(r.vin)}</td><td>${esc(r.customer)}<br>${esc(r.model||'미입력')}</td><td>${esc(r.origin)} → ${esc(r.destination)}<br>도착일자: ${esc(r.arrivalDate||'미입력')}</td></tr>`).join('')||'<tr><td colspan="4">중복 제외 없음</td></tr>'}</tbody></table></div><p class="small">상위 100건 표시</p><button class="btn btn-sm btn-ghost" id="gi-duplicates">등록·중복 제외 전체 내역 내려받기</button></details><label class="check layout-margin-14px-0-526d1d"><input type="checkbox" id="gi-confirm">일자·신규·배정 갱신 및 복원 후보·보류 사유를 확인했습니다.</label>`;
          if(timeNotes.length){
            const info=document.createElement('details'),title=document.createElement('summary');
            title.textContent='출발일 차이·제주 항해 일정 '+nf(timeNotes.length)+'행 · 도착일 탭 기준으로 대조했습니다';
            info.className='insight warn';info.append(title);
            for(const item of timeNotes){
              const line=document.createElement('div');line.textContent=item.sheet+' 탭 '+item.row+'행 · '+item.reason;info.append(line);
            }
            get('results').prepend(info);
          }
          const support=result.sourceSnapshot.source;
          const supportNotice=document.createElement('p');
          supportNotice.className='insight';
          supportNotice.textContent=`비용 지원 ${nf(support.supportUnits)}대 · ${nf(support.supportRows)}행${support.supportUnspecified?' · 수량 확인 '+support.supportUnspecified+'행':''} · 운송 대수와 별도 집계`;
          get('results').prepend(supportNotice);
          if(get('issues'))get('issues').onclick=()=>openSheetIssues(issues);
          get('candidates').onclick=()=>exportXlsx({'반영 후보':[['운송일','원본 탭','행','VIN','출발지','도착지','기사','차량번호','대수','복원검토옵션'],...actionable.map(r=>[r.date,r.tab,r.rowNumber,r.vin,r.origin,r.destination,r.driver,r.vehicleNo,r.count,preview.allowProtectedEmpty?'선택':'미선택'])]},`배차반영후보_${from}_${to}.xlsx`);
          if(get('exclusions'))get('exclusions').onclick=()=>exportXlsx({'보류·기간밖':[['구분','원본 탭','원본 행','확인 운송일','사유'],...result.held.map(r=>['보류',r.sheet,r.row,r.date||'',r.reason]),...result.outside.map(r=>['기간 밖',r.sheet,r.row,r.date,r.reason||'선택 기간 밖'])]},`배차불러오기_제외내역_${from}_${to}.xlsx`);
          get('duplicates').onclick=()=>exportXlsx({'등록·중복 제외':[['판정','탭','행','운송일','거래처','차종','VIN','출발지','도착지','도착일자'],...result.duplicates.map(r=>[r.importReason,r.tab,r.rowNumber,r.date,r.customer,r.model,r.vin,r.origin,r.destination,r.arrivalDate||''])]},`배차_등록중복제외_${from}_${to}.xlsx`);
          get('confirm').onchange=()=>{get('import').disabled=!preview||!get('confirm').checked;};
        }catch(e){get('progress').textContent='배차 조회 중단: '+e.message;get('results').innerHTML=`<p class="insight warn" role="alert">${esc(e.message)}</p>`;}finally{lock(false);}
      };
      get('import').onclick=async()=>{
        if(busy||!preview||!get('confirm')?.checked)return;saving=true;lock(true);get('import').disabled=true;
        try{
          if(!recorded){
            const checked=preview;
            const active=()=>el.isConnected&&allowed()&&checked===preview;
            const verify=async()=>{
              const [flags]=await Promise.all([
                checked.actionable.some(r=>r.importDisposition==='registeredUpdate')?loadClosingStatus(checked.from,checked.to):new Map(),
                checked.checkSource()
              ]);
              return flags;
            };
            if(checked.period){
              recorded=await saveSheetPeriod({
                from:checked.from,to:checked.to,period:checked.period,verify,active,progress,
                needsOrders:checked.actionable.length>0,
                plan:(values,closedOrders)=>planPeriodImport(checked.actionable,{...checked,closedOrders},values)
              });
            }else{
              if(supabaseMode())throw Error('운영 원장을 다시 조회하세요.');
              const closedOrders=await verify();
              if(!active())return;
              recorded=await commitSheetRows(checked.actionable,{...checked,closedOrders,onProgress:progress});
            }
            if(recorded.inserted||recorded.updated)await setWorkdate(checked.to);
          }
          const result=recorded;
          if(!preview?.period){progress('서버 저장 확인 중…');await flushShared();}
          close();toast(`구글시트 신규 ${nf(result.inserted)}건 불러옴 · 배정 ${nf(result.updated)}건 갱신 · 중복 ${nf(result.duplicates)}건 · 변경 충돌 ${nf(result.conflicts)}건 제외 · 최종 시트 별도 대조 ${nf(preview.rows.filter(r=>r.importDisposition==='coreChanged').length)}건`,'success',6000);onImported();
        }catch(e){progress(e.message);get('import').textContent=recorded?'서버 저장 다시 확인':'다시 반영';if(!recorded&&supabaseMode()){preview=null;get('import').textContent='미리보기 필요';if(get('confirm'))get('confirm').checked=false;}toast(e.message,'warn',6000);get('import').disabled=!preview;}finally{saving=false;lock(false);}
      };
    }
  });
}
