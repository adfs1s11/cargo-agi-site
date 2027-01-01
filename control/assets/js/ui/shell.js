import {renderHeader} from './hybrid.js';
import {intentLabel} from './menu-intent.js';
import {weeklyAlerts} from './weekly-review.js';
import {allowedGroups,activeTask} from './menu-catalog.js';
import {validDate} from '../core/schedule.js';
import {dispatchWorkflow,workflowHash} from './dispatch-workflow.js';
import {workspaceStoresReady} from '../core/supabase-cloud.js';
import {supabaseMode,workspaceProfile,workspaceRpc} from '../core/supabase-session.js';
import {canOpenPage} from '../core/workspace-access.js';
import { $, $$, esc, icon, dateLabel, todayStr, addDays, toast, openModal, num } from '../core/utils.js';
import { state, setWorkdate, subscribe, seoulWorkday, operatingWorkdate } from '../core/data.js';
import * as db from '../core/db.js';
import { safetySnapshot } from '../core/safety.js';

export const NAV = allowedGroups(id => !['executive','actual-review','profit','division-results'].includes(id), true);
export function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [pathPart, queryPart] = raw.split('?');
  const segments = pathPart.split('/').filter(Boolean);
  const params = new URLSearchParams(queryPart || '');
  return { path: segments.join('/'), segments, params, raw };
}

export function navigate(hash) {
  if (location.hash === hash) renderRoute();
  else location.hash = hash;
}

let badgeCache=null;
export function navBadges() {
  const today = state.workdate || todayStr();
  const sources=[today,state.incidents,state.products,state.safety];
  if(badgeCache&&sources.every((v,i)=>v===badgeCache.sources[i]))return badgeCache.value;
  const openInc = state.incidents.filter((i) => i.status !== 'closed' && i.status !== 'history').length;
  const stale = state.products.filter((p) => !p.updatedAt || p.updatedAt < addDaysLocal(today, -31)).length;
  const safety = safetySnapshot(state.safety);
  const value={incidents:openInc,products:stale,safety:safety.attention};
  badgeCache={sources,value};return value;
}
const addDaysLocal = (s, n) => { const d = new Date(s); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

export function visibleMenuGroups(){
  const role = workspaceProfile()?.role;
  return supabaseMode() ? allowedGroups(id => canOpenPage(role,id), ['admin','dispatch','safety','settlement'].includes(role),['dispatch','safety'].includes(role)||typeof workspaceProfile()?.boardEdit==='boolean') : NAV;
}

// Preserve the selected dispatch day when switching between the board and planning.
const isKgmPage=id=>['kgm','kgm-import','kgm-notify','kgm-resources'].includes(id);
export function taskHash(item, current) {
  const target=item.hash==='#/board'&&supabaseMode()?'#/board?view=manage':item.hash;
  if(isKgmPage(item.id)&&isKgmPage(current.path)&&validDate(current.params.get('date'))){
    return target+(target.includes('?')?'&':'?')+'date='+current.params.get('date');
  }
  if(['board','formation','dashboard','schedule','customer-share','sale-closing','purchase-closing'].includes(current.path)&&
     !(['board','formation'].includes(current.path)&&item.id==='board')&&
     ['board','schedule','customer-share','sale-closing','purchase-closing'].includes(item.id)&&item.id!==current.path){
    const day=current.params.get('date')||current.params.get('day')||
      (current.path==='board'&&supabaseMode()?(current.params.get('follow')==='tomorrow'?addDays(seoulWorkday(),1):seoulWorkday()):state.workdate);
    if(validDate(day)){
      const query=new URLSearchParams({date:day});
      if(item.id==='customer-share')query.set('day',day);
      return target+(target.includes('?')?'&':'?')+query;
    }
  }
  if (!['board','formation'].includes(item.id) || !['board','formation','assign','engine'].includes(current.path)) return target;
  if(current.path==='board'&&!current.params.has('date')&&supabaseMode()){
    const follow=current.params.get('follow');
    if(item.id==='board')return target+(['next-day','tomorrow'].includes(follow)?'&follow='+follow:'');
    const today=seoulWorkday();
    return target+(target.includes('?')?'&':'?')+'date='+(follow==='tomorrow'?addDays(today,1):today);
  }
  const day = current.params.get('date') || state.workdate;
  if (!validDate(day)) return target;
  return target + (target.includes('?') ? '&' : '?') + 'date=' + day;
}
export function menuEntry(id) {
  return activeTask(visibleMenuGroups(),id)?.item;
}
const foldedGroups=new Set(), knownGroups=new Set();
let lastPage;
export function renderSidebar(active) {
  if (['engine','assign'].includes(active)) active = 'formation';
  const badges = navBadges();
  const nav = $('#nav');
  const groups=visibleMenuGroups();
  const current = parseHash();
  const context=activeTask(groups,active);
  const area=context?.group;
  const top=document.querySelector('.topbar-title');
  if(top){
    let crumb=top.querySelector('.wm-breadcrumb');
    if(!crumb){crumb=document.createElement('small');crumb.className='wm-breadcrumb';top.prepend(crumb);}
    crumb.textContent=context ? (context.item.kind==='h'?'업무 안내':area.group+' › '+context.task.label)+' · '+intentLabel(context.item.kind) : '직원 업무';
    top.dataset.area=area?.workspace||'office';
  }
  const directoryAllowed=!supabaseMode()||canOpenPage(workspaceProfile()?.role,'work-menu');
  const directory=directoryAllowed ? `<a class="wm-directory-link ${active==='work-menu'?'active':''}" href="#/work-menu" data-link ${active==='work-menu'?'aria-current="page"':''}>${icon('menu')} 전체 메뉴 찾기</a>` : '';
  const changed=lastPage!==active;
  lastPage=active;
  nav.innerHTML=directory+groups.map(group=>{
    const key=group.workspace;
    if(!knownGroups.has(key)||(changed&&area)){
      if(group!==area && groups.length>1)foldedGroups.add(key);
      knownGroups.add(key);
    }
    if(changed&&group===area)foldedGroups.delete(key);
    const open=!foldedGroups.has(key);
    const alerts=group.items.filter(i=>badges[i.id]).map(i=>i.label+' '+badges[i.id]);
    return `<section class="nav-section nav-operations" data-workspace="${esc(key)}" aria-label="${esc(group.group)}">
      <button type="button" class="nav-group" data-fold aria-expanded="${open}" aria-controls="items-${esc(key)}">
        ${esc(group.group)}${alerts.length?`<span class="wm-alert" title="${esc(alerts.join(' · '))}" aria-label="${esc(alerts.join(' · '))}"></span>`:''}<span aria-hidden="true" class="wm-fold"></span>
      </button>
      <div id="items-${esc(key)}" data-items ${open?'':'hidden'}>${group.tasks.map(task=>`
        <div class="wm-branch" role="group" aria-label="${esc(task.label)}"><div class="wm-stage">${esc(task.label)}</div>
        ${task.items.map(item=>{
          const selected=item.id===active;
          const badge=badges[item.id]?`<span class="nav-badge">${badges[item.id]}</span>`:'';
          return `<a class="nav-item ${selected?'active':''}" href="${esc(taskHash(item,current))}" ${selected?'aria-current="page"':''} title="${esc(item.description)}" data-link>${icon(item.icon)}<span>${esc(item.label)}</span>${badge}</a>`;
        }).join('')}</div>`).join('')}
      </div></section>`;
  }).join('');
  const weekly=renderHeader({groups,current,context,active,directoryAllowed,hash:item=>taskHash(item,current),
   user:supabaseMode()?workspaceProfile()?.id:'local',badges,ready:id=>!supabaseMode()||workspaceStoresReady([id])});
  if(supabaseMode())weeklyAlerts(weekly||nav);
  if(changed && area)nav.querySelector('.nav-item.active')?.scrollIntoView({block:'nearest'});
  const directoryButton=$('[data-action="open-settings"]');
  if(directoryButton){directoryButton.hidden=supabaseMode()&&!canOpenPage(workspaceProfile()?.role,'settings');}
  $('#foot-icon').innerHTML = icon('mobile');
  const forwardingOnly=supabaseMode()&&workspaceProfile()?.role==='forwarding';
  document.querySelectorAll('[data-action="open-mobile-hub"]').forEach(el=>el.hidden=forwardingOnly);
  const brandLogo = $('#brand-logo');
  if (brandLogo && state.settings.logo) brandLogo.src = state.settings.logo;

  const mobileItems = forwardingOnly ? [
    {id:'forwarding',label:'업무현황',icon:'dashboard'},
    {id:'forwarding-orders',label:'오더',icon:'board'},
    {id:'fleet',label:'가용 차량',icon:'truck'}
  ] : [
    {id:'dashboard',label:'홈',icon:'dashboard'},
    {id:'board',label:'배차판',icon:'board'},
    {id:'schedule',label:'스케줄',icon:'calendar'},
    {id:'incidents',label:'사고·클레임',icon:'alert'}
  ];
  const accessible = new Set(groups.flatMap(group => group.items.map(item => item.id)));
  const mobile = mobileItems.filter(item => accessible.has(item.id));
  if(directoryAllowed)mobile.push({id:'work-menu',label:'전체 메뉴',icon:'menu'});
  $('#mobile-nav').innerHTML = mobile.map(item => {
    const selected = item.id===active || (item.id==='board' && active==='formation');
    return `<a href="${esc(taskHash({...item,hash:'#/'+item.id},current))}" data-link class="${selected?'active':''}" ${selected?'aria-current="location"':''}>${icon(item.icon)}<span>${esc(item.label)}</span></a>`;
  }).join('');
}

let lastTitle = '';
export function setPageMeta(title, sub) {
  if(!document.body.classList.contains('role-mode'))title=menuEntry(lastPage)?.label||title;
  $('#page-title').textContent = title;
  $('#page-sub').textContent = sub || '';
  document.title = `${title} · M&M 통합 운송 관제`;
  lastTitle = title;
}

export function setTopbarActions(html) {
  $('#topbar-actions').innerHTML = html || '';
}

function displayedDate() {
  const {segments,params}=parseHash(),day=segments[0]==='dashboard'&&params.get('date');
  if(isKgmPage(segments[0]))return validDate(params.get('date'))?params.get('date'):seoulWorkday();
  const valid=/^20\d{2}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day;
  const boardDay=segments[0]==='board'&&supabaseMode()&&(params.get('from')||params.get('date')||seoulWorkday());
  const deskDay=segments[0]==='dashboard'&&supabaseMode()&&(params.get('follow')==='today'?seoulWorkday():operatingWorkdate());
  return valid?day:boardDay&&validDate(boardDay)?boardDay:deskDay||currentFlow()?.date||state.workdate||todayStr();
}
export function updateWorkdateLabel() {
  $('#workdate-label').textContent = dateLabel(displayedDate());
}

let storageTicket=0;
export async function updateStorage() {
  const ticket=++storageTicket;
  const est = await db.estimateStorage();
  if(ticket!==storageTicket)return;
  state.storage = est;
  const dot = $('#storage-dot');
  const label = $('#storage-label');
  if(!dot||!label)return;
  label.title='이 브라우저의 사이트 전체 추정치입니다. 메뉴에 따른 자료 및 캐시 적재로 변동되며 서버 원장 크기와 다릅니다.';
  if (!est) { label.textContent = '저장소 정보 없음'; return; }
  const mb = (n) => `${(n / 1024 / 1024).toFixed(1)}MB`;
  label.textContent = `브라우저 추정 사용량 ${mb(est.usage)} / ${mb(est.quota)}`;
  dot.className = `dot ${est.ratio > 0.85 ? 'bad' : est.ratio > 0.7 ? 'warn' : ''}`;
}

function currentFlow() {
  const {segments,params} = parseHash();
  return dispatchWorkflow(segments[0],params,state.workdate || todayStr());
}
export async function applyWorkdate(date) {
  const route=parseHash();
  if(isKgmPage(route.path)){
    if(!validDate(date))return toast('배차 기준일을 확인하세요.', 'warn');
    route.params.set('date',date);
    const next='#/'+route.path+'?'+route.params;
    if(location.hash!==next)location.hash=next;
    return;
  }
  const flow = currentFlow();
  if (flow && date === flow.date) return;
  if (flow && !window.dispatchEvent(new Event('formation-date-change',{cancelable:true}))) return;
  await setWorkdate(date);
  if (flow) location.hash = workflowHash(flow.tab,date);
  else if(['board','dashboard'].includes(parseHash().segments[0])){
    const {path,params:query}=parseHash();query.set('date',date);query.delete('from');query.delete('follow');
    const next='#/'+path+'?'+query;if(next===location.hash)renderRoute();else location.hash=next;
  }else renderRoute();
}

export function openWorkdatePicker() {
  const selected=displayedDate();
  const kgm=isKgmPage(parseHash().path),today=seoulWorkday();
  const dates = kgm?[today,addDays(today,1)]:[...new Set(state.dispatch.map((r) => r.date).filter(Boolean))].sort().reverse();
  openModal({
    title: kgm?'KGM 배차 기준일 선택':'기준일 선택',
    sub: kgm?'선택한 운송일의 배차표와 업로드 내역을 조회합니다.':'대시보드와 가배차의 기준 날짜입니다.',
    body: `
      <div class="field">
        <label>직접 선택</label>
        <input class="input" type="date" id="wd-input" value="${selected}">
      </div>
      <div class="section layout-margin-top-16px-92c18f">
        <div class="section-head"><h3>${kgm?'운송일 빠른 선택':'배차 데이터가 있는 날짜'}</h3><span class="hint">${kgm?'한국시간':dates.length+'일'}</span></div>
        <div class="chips layout-max-height-220px-e9391a">
          ${dates.slice(0, 60).map((d) => `<button class="chip-toggle ${d === selected ? 'on' : ''}" data-wd="${d}">${kgm?(d===today?'당일 배차 · ':'익일 배차 · '):''}${d.slice(5)}</button>`).join('') || `<span class="muted small">${supabaseMode()&&!workspaceStoresReady(['dispatch'])?'날짜를 직접 선택하면 해당 일자를 조회합니다.':'배차 데이터가 없습니다.'}</span>`}
        </div>
      </div>`,
    foot: `<button class="btn btn-ghost" data-close>취소</button><button class="btn btn-primary" id="wd-apply">기준일 적용</button>`,
    onMount(el, close) {
      el.querySelectorAll('[data-wd]').forEach((b) => {
        b.onclick = () => { el.querySelector('#wd-input').value = b.dataset.wd; el.querySelectorAll('[data-wd]').forEach((x) => x.classList.toggle('on', x === b)); };
      });
      el.querySelector('#wd-apply').onclick = async () => {
        const v = el.querySelector('#wd-input').value;
        if (!v) return toast('날짜를 선택하세요.', 'warn');
        await applyWorkdate(v);
        close();
      };
    },
  });
}

export async function openMobileHub() {
 const canPreview=workspaceProfile()?.role==='admin'&&supabaseMode()&&await workspaceRpc('mm_can_preview_driver',{}).then(x=>x===true,()=>false);
  if(supabaseMode()){
    openModal({title:'현장 접속 안내',body:'<div class="wm-portals">'+(canPreview?'<a class="btn btn-primary" href="#/driver-app-admin?view=screen" data-close>기사 화면 조회</a><a class="btn" href="driver-app/">기사 본인 로그인</a>':'<a class="btn" href="driver-app/">기사 앱</a>')+'<a class="btn" href="customer/">고객사 배차 조회</a></div><p>고객은 발급받은 거래처 전용 링크로 배송 목록을 확인합니다.</p>'});
    return;
  }
  openModal({
    title: '현장 모바일',
    sub: '기사·주재원·고객이 휴대폰으로 접속하는 화면입니다.',
    size: 'wide',
    body: `
      <div class="hub">
        <a href="#/m/driver" data-link data-close>${'<div class="h-ic">' + icon('truck') + '</div>'}<strong>기사용</strong><small>오늘 배차·완료 보고</small></a>
        <a href="#/m/agent" data-link data-close>${'<div class="h-ic">' + icon('pin') + '</div>'}<strong>주재원용</strong><small>현장 도착·출고 확인</small></a>
        <a href="#/m/customer" data-link data-close>${'<div class="h-ic">' + icon('search') + '</div>'}<strong>고객용</strong><small>차량 위치·배송 조회</small></a>
      </div>
      <div class="insight layout-margin-top-16px-92c18f">${icon('info')}<div>모바일 화면은 같은 데이터를 사용합니다. 기사 이름 또는 차대번호로 접속하며, 추후 사내 계정·링크 배포로 확장할 수 있습니다.</div></div>`,
  });
}

let routeHandler = null;
export function setRouteHandler(fn) { routeHandler = fn; }
export function renderRoute() {
  if (routeHandler) routeHandler(parseHash());
}

export function initShell() {
  document.addEventListener('click', (e) => {
    const fold=e.target.closest('[data-fold]');
    if(fold){
      const parent=fold.closest('.nav-section'),items=parent.querySelector('[data-items]');
      items.hidden=!items.hidden;fold.setAttribute('aria-expanded',String(!items.hidden));
      if(items.hidden)foldedGroups.add(parent.dataset.workspace);else foldedGroups.delete(parent.dataset.workspace);
      return;
    }
    const link = e.target.closest('[data-link]');
    if (link && link.getAttribute('href')?.startsWith('#')) {
      e.preventDefault();
      const hash = link.getAttribute('href');
      if (location.hash === hash) renderRoute(); else location.hash = hash;
      $('#sidebar')?.classList.remove('open');
      document.querySelector('.nav-backdrop')?.remove();
    }
    const act = e.target.closest('[data-action]');
    if (act) {
      const a = act.dataset.action;
      if (a === 'open-settings') { location.hash = '#/settings'; }
      if (a === 'change-workdate') openWorkdatePicker();
      if (a === 'toggle-nav') {
        const sb = $('#sidebar');
        if (sb.classList.contains('open')) { sb.classList.remove('open'); document.querySelector('.nav-backdrop')?.remove(); }
        else {
          sb.classList.add('open');
          const bd = document.createElement('div');
          bd.className = 'nav-backdrop';
          bd.onclick = () => { sb.classList.remove('open'); bd.remove(); };
          document.body.appendChild(bd);
        }
      }
      if (a === 'open-mobile-hub') openMobileHub();
    }
  });
  window.addEventListener('hashchange', renderRoute);
  subscribe((ev) => {
    if(['data','ready','seed','settings','workdate'].includes(ev))badgeCache=null;
    if (ev === 'workdate') updateWorkdateLabel();
    if (ev === 'data' || ev === 'ready' || ev === 'seed') renderSidebar(parseHash().segments[0] || 'dashboard');
    if (ev === 'settings') renderSidebar(parseHash().segments[0] || 'dashboard');
  });
  updateStorage();
  setInterval(updateStorage, 30000);
}
