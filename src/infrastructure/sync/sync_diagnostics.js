'use strict';

// Only fixed messages are logged: never include game responses, account IDs,
// URLs, session keys or exception text. Repeated messages are rate limited.
const messages=Object.freeze({
  started:'同步诊断已启用',
  frame_unavailable:'等待游戏画面',
  account_unavailable:'等待账号信息',
  document_unready:'游戏画面尚未准备好',
  session_transition:'等待登录切换完成',
  transport_unavailable:'游戏读取接口暂不可用，将继续重试',
  waiting_idle:'等待游戏空闲或其他读取完成',
  context_failed:'检查游戏状态失败，将继续重试',
  identity_unavailable:'账号校验读取失败，将按间隔重试',
  identity_mismatch:'账号校验不一致，将按间隔重试',
  identity_interrupted:'账号校验被中断，将重试',
  identity_verified:'账号校验通过',
  session_backoff:'游戏会话暂不可用，后台同步等待重试',
  session_paused:'后台同步已达到重试上限，等待游戏恢复或重新登录',
  read_failed:'游戏数据读取失败，后台同步将按间隔重试',
  quest_read:'任务数据同步完成',
  quest_cached:'任务数据已就绪',
  quest_failed:'任务数据同步失败，将重试',
  quest_backoff:'任务数据等待重试',
  quest_exhausted:'任务数据已达到重试上限，等待新会话或游戏自然更新',
  practice_ready:'演习数据同步完成',
  practice_cached:'演习数据已就绪',
  practice_failed:'演习数据同步失败，将重试',
  practice_backoff:'演习数据等待重试',
  tick_failed:'后台同步出错，将继续重试',
  map_unlock_failed:'海域解谜记录读写失败，请手动选择攻略阶段',
  battle_event_failed:'战报记录异常，本次记录可能不完整，其他同步继续运行',
  observation_invalid:'观察状态已失效，等待重新同步，无法确认的事件不计入任务进度'
});
const interruptions=new Set(['frame_unavailable','account_unavailable','document_unready','session_transition','transport_unavailable',
  'context_failed','identity_unavailable','identity_mismatch','identity_interrupted','session_backoff','session_paused','read_failed','tick_failed']);
// These coordinator outcomes change readiness but have no message to print.
const silentChanges=new Set(['quest_waiting','quest_unsafe','quest_deferred','practice_deferred','practice_exhausted']);
class SyncDiagnostics{
  constructor({now=()=>Date.now(),write=message=>console.info(message),intervalMs=60000}={}){
    this.now=now;this.write=write;this.intervalMs=intervalMs;this.last=new Map();this.cached=new Set();
  }
  resetSession(){this.cached.clear();}
  report(code){
    if(typeof code!=='string')return;
    // A cache hit is a state, not a heartbeat. Track each channel separately
    // and rearm it even if the intervening error itself is rate limited.
    const channel=code.split('_',1)[0];
    if(!Object.hasOwn(messages,code)){
      if(silentChanges.has(code))this.cached.delete(channel);
      return;
    }
    if(code==='quest_cached'||code==='practice_cached'){
      if(this.cached.has(channel))return;
      this.cached.add(channel);
    }else{
      if(channel==='quest'||channel==='practice')this.cached.delete(channel);
      else if(interruptions.has(code))this.resetSession();
      const now=Number(this.now()),last=this.last.get(code);
      if(last!==undefined&&now>=last&&now-last<this.intervalMs)return;
      this.last.set(code,now);
    }
    try{this.write('[舰队参谋][同步] '+messages[code]+' ('+code+')',code);}catch(error){}
  }
}
module.exports={SyncDiagnostics};
