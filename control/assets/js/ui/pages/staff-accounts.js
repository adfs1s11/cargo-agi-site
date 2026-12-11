import {workspaceProfile,workspaceRpc,staffAccountAction,resetWorkspacePassword} from '../../core/supabase-session.js';
import {mountStaffDirectory} from '../staff-directory.js';

export default async function render(view){
  const admin=workspaceProfile();
  if(admin?.role!=='admin'){view.textContent='직원 관리자 계정으로 로그인하세요.';return;}
  function checkSession(){
    if(!view.isConnected||workspaceProfile()?.role!=='admin'||workspaceProfile().id!==admin.id){
      throw Error('관리자 로그인 상태를 다시 확인하세요.');
    }
  }
  await mountStaffDirectory(view,{
    rpc(name,body){checkSession();return workspaceRpc(name,body);},
    call(path,body){checkSession();return staffAccountAction(path.split('/').at(-1),body);},
    recover(email){checkSession();return resetWorkspacePassword(email);}
  });
}
