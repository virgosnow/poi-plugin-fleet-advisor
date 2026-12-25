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
    const badges=React.Children.toArray(children),root=React.useRef(null),full=React.useRef(null),compact=React.useRef(null),moreRef=React.useRef(null),panel=React.useRef(null),timer=React.useRef(null),pinned=React.useRef(false),suppressFocus=React.useRef(false),restoreFocus=React.useRef(false);
    const [layout,setLayout]=React.useState({compact:false,visible:badges.length});
    const [open,setOpen]=React.useState(false);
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
    effect(()=>{
      const node=panel.current,button=root.current?.querySelector('.paa-mechanism-visible>.paa-mechanism-more');
      if(!open||!node||!button)return;
      const doc=node.ownerDocument,win=doc.defaultView;
      if(typeof node.showPopover==='function'&&!node.matches(':popover-open'))node.showPopover();
      const anchor=button.getBoundingClientRect(),box=node.getBoundingClientRect();
      node.style.left=Math.max(8,Math.min(anchor.right-box.width,win.innerWidth-box.width-8))+'px';
      node.style.top=Math.max(8,Math.min(anchor.bottom+5,win.innerHeight-box.height-8))+'px';
      node.style.visibility='visible';
      const close=()=>{pinned.current=false;setOpen(false);};
      const outside=e=>{if(!node.contains(e.target)&&!button.contains(e.target))close();};
      const key=e=>{if(e.key==='Escape'){restoreFocus.current=true;close();}};
      const scroll=e=>{if(!node.contains(e.target))close();};
      doc.addEventListener('pointerdown',outside,true);doc.addEventListener('focusin',outside,true);doc.addEventListener('keydown',key,true);win.addEventListener('resize',close);doc.addEventListener('scroll',scroll,true);
      return()=>{doc.removeEventListener('pointerdown',outside,true);doc.removeEventListener('focusin',outside,true);doc.removeEventListener('keydown',key,true);win.removeEventListener('resize',close);doc.removeEventListener('scroll',scroll,true);if(typeof node.hidePopover==='function'&&node.matches(':popover-open'))node.hidePopover();if(restoreFocus.current){restoreFocus.current=false;win.setTimeout(()=>{if(button.isConnected&&doc.activeElement!==button){suppressFocus.current=true;button.focus({preventScroll:true});}},0);}};
    },[open,layout.visible]);
    React.useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current);},[]);
    const cancel=()=>{if(timer.current){clearTimeout(timer.current);timer.current=null;}};
    const leave=()=>{cancel();timer.current=setTimeout(()=>{if(!pinned.current)setOpen(false);},120);};
    const show=()=>{cancel();setOpen(true);};
    const count=Math.max(0,badges.length-Math.min(layout.visible,badges.length));
    React.useEffect(()=>{if(!count){pinned.current=false;setOpen(false);}},[count]);
    return h('div',{ref:root,className:'paa-wb-mechanisms','aria-label':label},
      h('div',{className:'paa-mechanism-measure','aria-hidden':true},
        h('div',{ref:full,className:'paa-mechanism-measure-row'},...rendered),
        h('div',{ref:compact,className:'paa-mechanism-measure-row paa-mechanism-compact'},...rendered),
        h('button',{ref:moreRef,type:'button',className:'paa-mechanism-more',tabIndex:-1},'+99')),
      h('div',{className:'paa-mechanism-visible'+(layout.compact?' paa-mechanism-compact':'')},...rendered.slice(0,layout.visible),
        count?h('button',{type:'button',className:'paa-mechanism-more','aria-label':t('查看全部标签'),'aria-expanded':open,'aria-haspopup':'dialog',onPointerEnter:show,onPointerLeave:leave,onFocus:()=>{if(suppressFocus.current){suppressFocus.current=false;return;}show();},onBlur:e=>{if(!root.current?.contains(e.relatedTarget))leave();},onClick:()=>{pinned.current=!pinned.current;setOpen(pinned.current);}},'+'+count):null),
      open&&count?h('div',{ref:panel,className:'paa-mechanism-popover',popover:'manual',role:'dialog','aria-label':t('全部标签'),style:{visibility:'hidden'},onPointerEnter:cancel,onPointerLeave:leave,onFocus:cancel,onBlur:e=>{if(!root.current?.contains(e.relatedTarget))leave();}},...rendered):null);
  };
};
module.exports.fit=fit;
