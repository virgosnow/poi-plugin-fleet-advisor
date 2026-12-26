'use strict';
const {getLocale}=require('../../shared/i18n');
const {useMenu}=require('../components/dropdown');
const t=require('./catalog');
const pad=n=>String(n).padStart(2,'0');
const stamp=date=>[date.getFullYear(),pad(date.getMonth()+1),pad(date.getDate())].join('-');

module.exports=function createDatePicker(React){
  const h=React.createElement;
  return function DatePicker({value,onChange,'aria-label':label}){
    const menu=useMenu(React,false),{open,trigger,panel,id}=menu;
    const [cursor,setCursor]=React.useState(null);
    React.useEffect(()=>{if(!open)setCursor(null);},[open]);
    const current=cursor||(value?new Date(value+'T12:00:00'):new Date());
    const y=current.getFullYear(),m=current.getMonth(),day=current.getDate();
    const date=n=>new Date(y,m,n,12),days=new Date(y,m+1,0).getDate();
    const shift=n=>setCursor(new Date(y,m+n,Math.min(day,new Date(y,m+n+1,0).getDate()),12));
    const pick=next=>{menu.close();trigger.current.focus({preventScroll:true});onChange(next);};
    const keyDown=e=>{
      const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[e.key];
      if(!delta&&!['Enter',' ','PageUp','PageDown','Delete','Backspace'].includes(e.key))return;
      e.stopPropagation();e.preventDefault();
      if(e.key==='Delete'||e.key==='Backspace'){pick('');return;}
      menu.show('keyboard');
      if(!open)return;
      if(delta)setCursor(date(day+delta));
      else if(e.key==='PageUp'||e.key==='PageDown')shift(e.key==='PageUp'?-1:1);
      else pick(stamp(current));
    };
    const button=(caption,action,name)=>h('button',{type:'button','aria-label':name,tabIndex:-1,onClick:action},caption);
    const weekday=new Intl.DateTimeFormat(getLocale(),{weekday:'narrow'});
    return h('span',menu.wrapper,
      h('button',{type:'button',ref:trigger,className:'paa-dropdown paa-date-trigger','aria-label':label,
        'aria-haspopup':'dialog','aria-expanded':open,'aria-controls':open?id:undefined,
        onClick:menu.toggle,onKeyDown:keyDown},h('span',null,value||'YYYY-MM-DD')),
      open?h('span',{id,className:'paa-dropdown-menu paa-calendar',ref:panel,role:'dialog','aria-label':label,
        onMouseDown:e=>e.preventDefault()},
        h('span',{className:'paa-calendar-row'},button('‹',()=>shift(-1),t('previousMonth')),
          h('span',{'aria-live':'polite'},stamp(current)),button('›',()=>shift(1),t('nextMonth'))),
        h('span',{className:'paa-calendar-days'},
          ...Array.from({length:7},(_,i)=>h('span',{key:'w'+i},weekday.format(new Date(2023,0,1+i)))),
          ...Array.from({length:days},(_,i)=>{
            const key=stamp(date(i+1));
            return h('button',{type:'button',key,'aria-label':key,tabIndex:-1,'aria-pressed':key===value,
              'data-active':i+1===day,style:i?undefined:{gridColumnStart:date(1).getDay()+1},onClick:()=>pick(key)},i+1);
          })),
        h('span',{className:'paa-calendar-row'},button(t('clearDate'),()=>pick('')),button(t('today'),()=>pick(stamp(new Date()))))):null);
  };
};
