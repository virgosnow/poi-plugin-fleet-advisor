'use strict';
const {t}=require('../../shared/i18n');
require('../shared_catalog');
require('../i18n/readability');

const PERIODS={
  once:['once','单次'],single:['once','单次'],oneTime:['once','单次'],'one-time':['once','单次'],'单次':['once','单次'],
  daily:['daily','日常'],'日常':['daily','日常'],weekly:['weekly','周常'],'周常':['weekly','周常'],
  monthly:['monthly','月常'],'月常':['monthly','月常'],quarterly:['quarterly','季常'],'季常':['quarterly','季常'],
  yearly:['yearly','年常'],annual:['yearly','年常'],'年常':['yearly','年常'],
  '限时单次':['once','单次'],'限时日常':['daily','日常'],
  '限时周常':['weekly','周常'],'限时月常':['monthly','月常'],
  '限时季常':['quarterly','季常'],'限时年常':['yearly','年常']
};
const STATES={1:['available','可受领'],2:['active','进行中'],3:['complete','已达成']};
const STATUS_ICONS={available:'M8 5v6M5 8h6',active:'M8 4.5V8l2.4 1.5',complete:'m5.1 8 2 2 3.8-4'};

module.exports=React=>{
  const h=React.createElement;
  return {
    period(value,number){
      // A time limit alone does not tell us the game's recurrence period.
      if(!value||value==='limited'||value==='限时')return null;
      const [key,label]=PERIODS[value]||['unknown',String(value)];
      return h('span',{className:'paa-quest-period','data-period':key,...number?{'data-tooltip':t('quest.number',{number}),tabIndex:0}:{}},t(label));
    },
    status(value){
      const state=STATES[Number(value)];if(!state)return null;
      return h('span',{className:'paa-quest-state','data-status':state[0]},
        h('svg',{className:'paa-quest-state-icon',viewBox:'0 0 16 16','aria-hidden':true,focusable:'false'},
          h('circle',{cx:8,cy:8,r:6.25}),h('path',{d:STATUS_ICONS[state[0]]})),t(state[1]));
    }
  };
};
