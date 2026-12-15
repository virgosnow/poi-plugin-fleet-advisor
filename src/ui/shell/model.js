'use strict';
const format=value=>JSON.stringify(value,null,2);
function parse(text){
  try {const value=JSON.parse(text);if(!value||Array.isArray(value)||typeof value!=='object')throw Error('方案应为一个 JSON 对象');return {value};}
  catch(error){return {error:error.message};}
}
function shipName(state,id){
  if(!id||id<0)return '空位';
  const ship=state.info?.ships?.[id],master=state.const?.$ships?.[ship?.api_ship_id];
  return master?`${master.api_name} · Lv.${ship.api_lv}`:`舰船 #${id}`;
}
const baseActions={swap:'拖动',set:'换装',crossSwap:'交换',supply:'补给',mode:'调整行动',open:'打开面板'};
const baseSlot=value=>Number.isInteger(value)&&value>=1&&value<=4;
// The progress reference uses the source text even when the panel is localized.
function landBaseProgress(p,t=(key,params)=>key.replace(/\{(\w+)\}/g,(_,name)=>params[name])){
  if(!Object.hasOwn(baseActions,p.operation))return t('正在配置基地航空队第 {base} 队',p);
  let location='陆航{base}队';
  if(baseSlot(p.slot)){
    location='陆航{base}队 {slot}槽';
    if(p.operation==='swap'&&baseSlot(p.sourceSlot))location='陆航{base}队 {sourceSlot}槽→{slot}槽';
    if(p.operation==='crossSwap'&&baseSlot(p.sourceSlot)&&Number.isInteger(p.sourceBase)&&p.sourceBase>0)
      location='陆航{sourceBase}队{sourceSlot}槽↔{base}队{slot}槽';
  }
  const where=t(location,p),action=t(baseActions[p.operation]);
  if(p.stage==='waiting'||p.stage==='confirm'){
    // The arrows already describe the move. Keep the wait reason visible beside the timer.
    const subject=p.operation==='swap'||p.operation==='crossSwap'?where:`${where} ${action}`;
    return `${subject} · ${t(p.stage==='waiting'?'等待游戏响应':'等待游戏确认')}`;
  }
  return `${where} · ${t(p.stage==='prepare'?'准备{action}':'正在{action}',{action})}`;
}
function progressText(p,state){
  if(p?.phase==='recognition-fallback')return '控件识别不可用，切换图像识别继续';
  if(p?.phase==='recognition-retry')return p.returningHome?'控件识别失败，返回母港后重试':'控件识别超时，正在重新识别';
  if(p.phase==='organization-start')return '正在准备舰队编成';
  if(p.phase==='organized')return `第 ${p.slot} 位 · 已编入 ${shipName(state,p.ship)}`;
  if(p.phase==='organization-ready')return '舰队已编入 · 正在准备换装';
  if(p.phase==='equipment-start')return '正在准备逐舰换装';
  if(p.phase==='equipment-ship')return `${shipName(state,p.ship)} · 正在换装`;
  if(p.phase==='equipment-step')return `${shipName(state,p.ship)} · 已完成 ${p.completed} / ${p.total} 步`;
  if(p.phase==='equipment-done')return `${shipName(state,p.ship)} · 已换装完毕`;
  if(p.phase==='land-base')return landBaseProgress(p);
  if(p.phase==='fleet-supply')return `正在补给第 ${p.fleet} 舰队`;
  if(p.phase==='fleet-complete')return '舰队编成与换装已完成';
  if(p.phase==='clear-escorts')return `第 ${p.fleet} 舰队 · 正在解除随伴舰`;
  if(p.phase==='remove-escort')return `第 ${p.fleet} 舰队 · 正在移除第 ${p.slot} 位多余舰娘`;
  if(p.phase==='picker')return `第 ${p.slot} 位 · 正在定位 ${shipName(state,p.target)}`;
  if(p.phase==='equipment')return p.detail||`${shipName(state,p.ship)} · ${p.slot==='all'?'解除普通槽装备':p.slot==='ex'?'调整补强增设':`调整普通槽 ${p.slot}`}`;
  if(p.phase==='return-home')return '正在返回母港';
  return '正在核对游戏状态';
}
module.exports={format,parse,shipName,progressText,landBaseProgress};
