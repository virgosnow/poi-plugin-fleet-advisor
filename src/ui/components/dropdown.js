'use strict';
const {guardPointerTooltip}=require('./tooltip_pointer_guard');
const createHoverTiming=require('./hover_timing');
let nextId=0;
const activeMenus=new WeakMap();

// The manual top layer only lifts our own DOM above scrolling cards and dialogs.
// Keep the list inside its anchor's DOM subtree for theme, hover and outside clicks.
function placeMenu(button,menu){
  const viewport=button.ownerDocument.documentElement,rect=button.getBoundingClientRect();
  const below=viewport.clientHeight-rect.bottom-6,above=rect.top-6;
  menu.style.minWidth=Math.max(0,Math.min(rect.width,viewport.clientWidth-12))+'px';
  const height=Math.min(320,menu.scrollHeight+2);
  const upwards=below<height&&above>below;
  menu.style.maxHeight=Math.max(0,Math.min(320,upwards?above:below))+'px';
  const left=Math.max(6,Math.min(rect.left,viewport.clientWidth-menu.offsetWidth-6));
  menu.style.left=left+'px';
  menu.style.top=(upwards?Math.ceil(rect.top)-menu.offsetHeight:Math.floor(rect.bottom))+'px';
}
function useMenu(React,disabled){
  const [opened,setOpened]=React.useState(false),open=opened&&!disabled;
  const root=React.useRef(null),trigger=React.useRef(null),panel=React.useRef(null),source=React.useRef(null);
  const id=React.useRef(null);
  if(!id.current)id.current='paa-menu-'+(++nextId);
  const timer=React.useRef(null);
  if(!timer.current)timer.current=createHoverTiming();
  const timing=timer.current;
  const close=()=>{timing.cancel();source.current=null;setOpened(false);};
  const show=mode=>{if(!disabled){timing.opened();source.current=mode;setOpened(true);}};
  const effect=React.useLayoutEffect||React.useEffect;
  effect(()=>timing.cancel,[timing,disabled]);
  effect(()=>{
    if(disabled){close();return;}
    if(!open)return;
    const node=root.current,button=trigger.current,menu=panel.current;
    const doc=node.ownerDocument,win=doc.defaultView;
    activeMenus.get(doc)?.();activeMenus.set(doc,close);
    if(menu.showPopover&&!menu.matches(':popover-open')){menu.setAttribute('popover','manual');menu.showPopover();}
    const place=()=>{
      if(!button.getClientRects().length||button.closest('[hidden],[inert],[aria-hidden=true]')){close();return;}
      placeMenu(button,menu);
    };
    const outside=e=>{if(!node.contains(e.target))close();};
    const escape=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}};
    place();
    const observer=win.ResizeObserver&&new win.ResizeObserver(place);
    observer?.observe(button);observer?.observe(menu);
    const visibility=win.MutationObserver&&new win.MutationObserver(place);
    for(let parent=node;parent;parent=parent.parentElement)
      visibility?.observe(parent,{attributes:true,attributeFilter:['hidden','inert','aria-hidden']});
    doc.addEventListener('pointerdown',outside,true);doc.addEventListener('focusin',outside,true);
    doc.addEventListener('keydown',escape,true);doc.addEventListener('scroll',place,true);
    win.addEventListener('resize',place);win.addEventListener('blur',close);
    return()=>{
      if(activeMenus.get(doc)===close)activeMenus.delete(doc);
      observer?.disconnect();visibility?.disconnect();
      doc.removeEventListener('pointerdown',outside,true);doc.removeEventListener('focusin',outside,true);
      doc.removeEventListener('keydown',escape,true);doc.removeEventListener('scroll',place,true);
      win.removeEventListener('resize',place);win.removeEventListener('blur',close);
    };
  },[open,disabled]);
  return {open,close,show,trigger,panel,id:id.current,
    wrapper:{className:'paa-dropdown-anchor',ref:root,
      onPointerEnter:e=>{
        if(e.pointerType==='mouse'&&!e.buttons&&!disabled)timing.enter(open,()=>show('hover'));
      },
      onPointerLeave:e=>{
        if(e.pointerType==='mouse')timing.leave(open,()=>{if(source.current!=='keyboard')close();});
      },
      onClickCapture:e=>{if(source.current==='hover')timing.guardClick(e);},
      onPointerDown:()=>{if(open&&source.current==='keyboard')source.current='pointer';},
      onBlur:e=>{if(!e.currentTarget.contains(e.relatedTarget))close();}},
    toggle:e=>{
      if(!open)show(e.detail===0?'keyboard':'pointer');
      else close();
    }};
}

module.exports=function createDropdown(React){
  const h=React.createElement,effect=React.useLayoutEffect||React.useEffect;
  // Each option holds its typed value, localized label and optional disabled state.
  return function Dropdown({options,value,onChange,disabled=false,className='',...props}){
    const menu=useMenu(React,disabled),{open,id,trigger,panel}=menu;
    const [cursor,setCursor]=React.useState(null);
    const selected=options.findIndex(([key])=>key===value);
    const enabled=i=>!!options[i]&&!options[i][2];
    const active=cursor!==null&&enabled(cursor)?cursor:enabled(selected)?selected:options.findIndex((_,i)=>enabled(i));
    effect(()=>{
      if(!open){setCursor(null);return;}
      const list=panel.current,item=list.children[active];if(!item)return;
      if(item.offsetTop<list.scrollTop)list.scrollTop=item.offsetTop;
      else if(item.offsetTop+item.offsetHeight>list.scrollTop+list.clientHeight)
        list.scrollTop=item.offsetTop+item.offsetHeight-list.clientHeight;
    },[open,active]);
    const select=(i,event)=>{
      if(!enabled(i))return;
      guardPointerTooltip(event);menu.close();trigger.current.focus({preventScroll:true});
      if(i!==selected)onChange(options[i][0]);
    };
    const keyDown=e=>{
      const key=e.key;
      if(!['Enter',' ','ArrowDown','ArrowUp','Home','End'].includes(key))return;
      e.preventDefault();e.stopPropagation();
      if(open&&(key==='Enter'||key===' ')){select(active,e);return;}
      menu.show('keyboard');
      if(!open&&key!=='Home'&&key!=='End')return;
      const step=key==='ArrowUp'||key==='End'?-1:1;
      let i=key==='Home'?-1:key==='End'?options.length:active;
      for(let n=0;n<options.length;n++){
        i=(i+step+options.length)%options.length;
        if(enabled(i)){setCursor(i);break;}
      }
    };
    return h('span',menu.wrapper,
      h('button',{...props,ref:trigger,className:('paa-dropdown '+className).trim(),type:'button',disabled,
        role:'combobox','aria-haspopup':'listbox','aria-expanded':open,'aria-controls':open?id:undefined,
        'aria-activedescendant':open&&active>=0?id+'-'+active:undefined,onKeyDown:keyDown,onClick:menu.toggle},
        h('span',null,options[selected]?.[1]??'')),
      open?h('span',{className:'paa-dropdown-menu',ref:panel,role:'listbox',id,'aria-label':props['aria-label'],
        onMouseDown:e=>e.preventDefault()},
        ...options.map(([key,label,locked],i)=>h('span',{key,id:id+'-'+i,role:'option','aria-selected':i===selected,
          'aria-disabled':!!locked,'data-active':i===active,onClick:e=>{e.preventDefault();e.stopPropagation();select(i,e);}},label))):null);
  };
};
module.exports.useMenu=useMenu;
module.exports.placeMenu=placeMenu;
