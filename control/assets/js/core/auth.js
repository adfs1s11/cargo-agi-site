import {initSharedAccess,sharedMode,sharedSession,sharedAuthenticated,sharedLogin,sharedChange,clearSharedSession,sharedCall} from './shared-auth.js';
import {supabaseMode} from './supabase-session.js';
import {confirmBox} from './utils.js';
import {hasPendingSupabase,confirmSupabaseSaved,pendingSaveInfo,leaveAfterWarning} from './supabase-cloud.js';
export {sharedMode} from './shared-auth.js';
/* Browser-local demonstration access. Production access requires server authentication. */
const ACCOUNT_KEY = 'mmtc.admin.account.v1';
const SESSION_KEY = 'mmtc.admin.session.v1';
const MAX_AGE = 8 * 60 * 60 * 1000;
const bytes = (hex) => Uint8Array.from(hex.match(/.{2}/g), (x) => parseInt(x, 16));
const hex = (buffer) => [...new Uint8Array(buffer)].map((x) => x.toString(16).padStart(2, '0')).join('');

async function derive(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: bytes(salt), iterations: 120000, hash: 'SHA-256' }, key, 256));
}
async function makeAccount(username, password) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { username, salt, hash: await derive(password, salt), revision: crypto.randomUUID() };
}
export async function initAccount() {
  if(await initSharedAccess()) return sharedSession();
  return getAccount();
}
function read(key, storage) {
  try { return JSON.parse(storage.getItem(key)); } catch { return null; }
}
export function needsLocalSetup(){return !sharedMode()&&['localhost','127.0.0.1','[::1]',''].includes(location.hostname)&&!getAccount();}
export async function createLocalAccount(username,password){
  if(await initSharedAccess()||!needsLocalSetup())throw Error('로컬 체험 계정을 설정할 수 없습니다.');
  username=username.trim();
  if(!/^[A-Za-z0-9_-]{3,40}$/.test(username)||Array.from(password).length < 12||password.length>128)throw Error('아이디는 영문·숫자·밑줄·하이픈 3~40자, 비밀번호는 12~128자로 입력하세요.');
  const account=await makeAccount(username,password);
  if(!needsLocalSetup())throw Error('이미 계정이 설정되었습니다. 다시 로그인하세요.');
  localStorage.setItem(ACCOUNT_KEY,JSON.stringify(account));
}
function getAccount() { return read(ACCOUNT_KEY, localStorage); }
export function accountName() { return sharedMode() ? sharedSession()?.username || '회사 공용 계정' : getAccount()?.username || 'ADMIN'; }
export function isAuthenticated() {
  if(sharedMode())return sharedAuthenticated();
  const session = read(SESSION_KEY, sessionStorage);
  const account = getAccount();
  return !!(account && session && session.revision === account.revision && session.expires > Date.now());
}
export async function login(username, password) {
  if(sharedMode())return sharedLogin(username,password);
  const account = await initAccount();
  if (!account || username.trim() !== account.username || await derive(password, account.salt) !== account.hash) return false;
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ revision: account.revision, expires: Date.now() + MAX_AGE }));
  return true;
}
let logoutRequest;
export function logout(){
  return logoutRequest??=finishLogout().finally(()=>{logoutRequest=null;});
}
window.addEventListener('workspace-request-logout',logout);
async function finishLogout() {
  if (supabaseMode() && hasPendingSupabase()) {
    let timer;
    try {await Promise.race([confirmSupabaseSaved({timeoutMs:5000}),new Promise(resolve=>{timer=setTimeout(resolve,5000);})]);}
    catch {} finally {clearTimeout(timer);}
    if(hasPendingSupabase()){
      const {count,time}=pendingSaveInfo();
      const summary=(count===null?'대기 건수 확인 중':'남은 변경 '+count+'건')+(time?' · 마지막 변경 '+new Date(time).toLocaleTimeString('ko-KR'):'');
      if(!await confirmBox(summary+' · 지금 로그아웃하면 서버에서 확인되지 않은 변경이 이 PC에서 삭제될 수 있습니다. 작업 백업이 필요하면 취소하세요.',{title:'저장 확인 대기 중',ok:'그래도 로그아웃',danger:true}))return;
    }
    leaveAfterWarning();
  }
  if (sharedMode()) {
    await sharedCall('auth.logout');
    await clearSharedSession();
  }
  sessionStorage.removeItem(SESSION_KEY);
  location.reload();
}
export async function changeAccount({ currentPassword, username, password }) {
  if(sharedMode()){if(!sharedAuthenticated())throw Error('다시 로그인하세요.');return sharedChange({currentPassword,username,password});}
  if (!isAuthenticated()) throw Error('다시 로그인해 주세요.');
  const account = getAccount();
  if (await derive(currentPassword, account.salt) !== account.hash) throw Error('현재 비밀번호가 일치하지 않습니다.');
  username = username.trim();
  if (!/^[A-Za-z0-9_-]{3,40}$/.test(username)) throw Error('아이디는 영문·숫자·밑줄·하이픈 3~40자로 입력하세요.');
  if (password && (Array.from(password).length < 12 || password.length > 128)) throw Error('새 비밀번호는 12~128자로 입력하세요.');
  const updated = password ? await makeAccount(username, password) : { ...account, username, revision: crypto.randomUUID() };
  localStorage.setItem(ACCOUNT_KEY, JSON.stringify(updated));
  sessionStorage.removeItem(SESSION_KEY);
}
window.addEventListener('storage', (event) => {
  if (event.key === ACCOUNT_KEY && !isAuthenticated()) location.reload();
});
