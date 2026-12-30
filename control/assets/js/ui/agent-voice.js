import {mic,openDictation} from '../core/voice-dictation.js';
import {connectFreightSpeech} from '../core/logistics-speech.js?v=voice1';
import {workspaceRpc,supabaseMode} from '../core/supabase-session.js';
import {readButton,voiceSettings} from '../core/voice-tools.js?v=voice1';

export function agentVoice(host,getText,label){
 if(supabaseMode())connectFreightSpeech(p=>workspaceRpc('mm_voice_terms',{p:{...p,app:'staff'}},{timeoutMs:5000}));
 const bar=document.createElement('div');
 bar.className='mm-voice-bar';
 bar.append(readButton(getText,label),voiceSettings());
 host.prepend(bar);
}
export function agentMic(field,title){
 const usable=()=>field.isConnected&&!field.disabled&&!field.readOnly&&!field.closest('[hidden],[inert]');
 const button=document.createElement('button');
 button.type='button';button.className='mm-voice mm-agent-mic';
 button.setAttribute('aria-label',title+' 음성 입력');button.setAttribute('aria-haspopup','dialog');
 button.innerHTML=mic+(field.type==='search'?'':'음성 입력');
 button.onclick=()=>openDictation(field,{title,usable,agent:true});
 const wrapper=field.closest('label');
 if(wrapper)wrapper.after(button);
 else{
  const row=document.createElement('div');row.className='mm-agent-search';
  field.before(row);row.append(field,button);
 }
}
