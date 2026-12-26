'use strict';
const {t}=require('../../shared/i18n');

// Match flex-wrap in source order, including the gap only within a line.
// Measure both formats once; never toggle the live badges to count rows.
function fit(width,full,compact,gap,more){
  function fits(items,count,extra=0){
    let used=0,lines=1;
    for(let i=0;i<count+Number(extra>0);i++){
      const size=i<count?items[i]:extra;
      if(size>width)return false;
      if(used&&used+gap+size>width){
        if(++lines>2)return false;
        used=0;
      }
      used+=(used?gap:0)+size;
    }
    return true;
  }
  if(fits(full,full.length))return {compact:false,visible:full.length};
  let visible=compact.length;
  if(!fits(compact,visible)){
    do{visible--;}while(visible>0&&!fits(compact,visible,more));
  }
  return {compact:true,visible};
}

module.exports=React=>{
  const h=React.createElement;
  return function MechanismBadgeRow({label,children}){
    const badges=React.Children.toArray(children),root=React.useRef(null),full=React.useRef(null),compact=React.useRef(null),moreRef=React.useRef(null);
    const [layout,setLayout]=React.useState({compact:false,visible:badges.length});
    const effect=React.useLayoutEffect||React.useEffect;
    const signature=badges.map(b=>[b.key,b.props['aria-label'],b.props['data-tooltip-content'],...React.Children.toArray(b.props.children).filter(c=>typeof c==='string')].join('|')).join('\n');
    const normalized=badge=>{
      const parts=React.Children.toArray(badge.props.children),hasIcon=parts.some(p=>p&&typeof p==='object'&&/paa-wb-(mechanism-icon|mechanism-icons|speed-gauge)/.test(p.props?.className||''));
      const content=parts.map((part,i)=>typeof part==='string'||typeof part==='number'?h('span',{key:'label-'+i,className:'paa-mechanism-label'},part):part?.type==='small'?h('span',{key:'state-'+i,className:'paa-mechanism-label'},part):part);
      if(!hasIcon){const text=parts.find(p=>typeof p==='string')||'';content.push(h('span',{key:'short',className:'paa-mechanism-short','aria-hidden':true},Array.from(text).slice(0,2).join('')));}
      return React.cloneElement(badge,{'data-has-icon':hasIcon||undefined},...content);
    };
    const rendered=badges.map(normalized);
    effect(()=>{
      const row=root.current,one=full.current,two=compact.current,control=moreRef.current;
      if(!row||!one||!two||!control)return;
      const win=row.ownerDocument.defaultView;
      const update=()=>{
        const width=row.getBoundingClientRect().width;if(!width)return;
        const widths=node=>[...node.children].map(child=>child.getBoundingClientRect().width);
        const gap=parseFloat(win.getComputedStyle(one).columnGap)||0;
        const next=fit(width,widths(one),widths(two),gap,control.getBoundingClientRect().width);
        setLayout(old=>old.compact===next.compact&&old.visible===next.visible?old:next);
      };
      update();const observer=win.ResizeObserver?new win.ResizeObserver(update):null;
      for(const node of [row,one,two,control])observer?.observe(node);
      win.addEventListener('resize',update);return()=>{observer?.disconnect();win.removeEventListener('resize',update);};
    },[signature]);
    const count=Math.max(0,badges.length-Math.min(layout.visible,badges.length));
    const remaining=count?t('另有 {count} 个机制未显示',{count}):'';
    return h('div',{ref:root,className:'paa-wb-mechanisms','aria-label':label},
      h('div',{className:'paa-mechanism-measure','aria-hidden':true},
        h('div',{ref:full,className:'paa-mechanism-measure-row'},...rendered),
        h('div',{ref:compact,className:'paa-mechanism-measure-row paa-mechanism-compact'},...rendered),
        h('span',{ref:moreRef,className:'paa-mechanism-more'},'+99')),
      h('div',{className:'paa-mechanism-visible'+(layout.compact?' paa-mechanism-compact':'')},...rendered.slice(0,layout.visible),
        count?h('span',{className:'paa-mechanism-more',role:'status','aria-label':remaining,'data-tooltip':remaining},'+'+count):null));
  };
};
module.exports.fit=fit;
