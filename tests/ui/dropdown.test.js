'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const createDropdown=require('../../src/ui/components/dropdown');
const createDatePicker=require('../../src/ui/battles/date_picker');
const mouse={pointerType:'mouse'};
const options=[[1,'一'],[2,'二',true],[3,'三']];

function fixture(create=createDropdown,initial=1){
  const hooks=[],changes=[];let cursor,tree,focus=0;
  const React={createElement:(type,props,...children)=>({type,props:props||{},children}),
    useRef(initial){return hooks[cursor++]??={current:initial};},
    useState(initial){const i=cursor++;if(!(i in hooks))hooks[i]=initial;return [hooks[i],value=>{hooks[i]=value;}];},
    useEffect(){}};
  const Component=create(React);
  const props={options,value:initial,'aria-label':'选择',onChange:value=>{props.value=value;changes.push(value);}};
  const render=()=>{
    cursor=0;tree=Component(props);
    tree.children[0].props.ref.current={focus:()=>focus++};
    assert.equal(tree.children[0].type,'button');
    assert.equal(tree.children[0].props.type,'button');
  };
  const event={stopPropagation(){},preventDefault(){}};
  render();
  return {changes,props,render,get open(){return tree.children[0].props['aria-expanded'];},
    get focus(){return focus;},get list(){return tree.children[1];},
    blocked(detail){
      let stopped=false,prevented=false;
      tree.props.onClickCapture({detail,preventDefault(){prevented=true;},stopPropagation(){stopped=true;}});
      assert.equal(stopped,prevented);return stopped;
    },
    enter(e=mouse){tree.props.onPointerEnter(e);render();},
    leave(){tree.props.onPointerLeave(mouse);render();},
    click(){tree.children[0].props.onClick({detail:1});render();},
    key(key){tree.children[0].props.onKeyDown({...event,key});render();},
    pick(i){tree.children[1].children[i].props.onClick(event);render();}};
}
test('custom dropdown shares the 500 ms open and close delays and cancels a pending departure',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const ui=fixture(),tick=ms=>{t.mock.timers.tick(ms);ui.render();};
  ui.enter({pointerType:'touch'});ui.enter({...mouse,buttons:1});tick(500);assert(!ui.open);
  ui.enter();tick(499);assert(!ui.open);ui.leave();tick(500);assert(!ui.open);
  ui.enter();tick(499);assert(!ui.open);tick(1);assert(ui.open);assert.equal(ui.list.props.role,'listbox');
  ui.leave();tick(499);assert(ui.open);ui.enter();tick(500);assert(ui.open);
  ui.leave();tick(499);assert(ui.open);tick(1);assert(!ui.open);
  ui.enter();tick(100);ui.click();assert(ui.open);ui.click();tick(500);assert(!ui.open);
  ui.props.disabled=true;ui.enter();ui.click();tick(500);assert(!ui.open);
});
test('custom menus protect hover clicks for 300 ms while keyboard input and direct opening stay immediate',t=>{
  t.mock.timers.enable({apis:['setTimeout','Date']});
  for(const component of [createDropdown,createDatePicker]){
    const ui=fixture(component,component===createDropdown?1:'2024-01-31');
    ui.enter();t.mock.timers.tick(500);ui.render();assert(ui.open);
    t.mock.timers.tick(299);assert(ui.blocked(1));assert(!ui.blocked(0));
    t.mock.timers.tick(1);assert(!ui.blocked(1));ui.click();assert(!ui.open);
    ui.click();assert(ui.open);assert(!ui.blocked(1));
    ui.leave();ui.key('ArrowDown');t.mock.timers.tick(500);ui.render();assert(ui.open);
  }
});
test('custom dropdown skips disabled choices, keeps numeric values and restores focus',()=>{
  const ui=fixture();
  ui.click();ui.pick(1);assert(ui.open);assert.deepEqual(ui.changes,[]);
  ui.pick(2);assert(!ui.open);assert.equal(ui.focus,1);assert.deepEqual(ui.changes,[3]);
  ui.key('ArrowUp');ui.leave();assert(ui.open);
  ui.key('ArrowUp');ui.key('Enter');assert.deepEqual(ui.changes,[3,1]);assert(!ui.open);
  ui.key('End');ui.key(' ');assert.deepEqual(ui.changes,[3,1,3]);
});
test('menu placement joins the trigger on either side and stays inside the window',()=>{
  const button={ownerDocument:{documentElement:{clientWidth:320,clientHeight:240}},
    getBoundingClientRect:()=>({left:242,width:62,top:22,bottom:48.6})};
  const menu={scrollHeight:500,offsetHeight:154,offsetWidth:190,style:{}};
  createDropdown.placeMenu(button,menu);
  assert.equal(menu.style.left,'124px');assert.equal(menu.style.top,'48px');
  assert.equal(menu.style.maxHeight,'185.4px');
  button.getBoundingClientRect=()=>({left:2,width:62,top:208.5,bottom:235});
  createDropdown.placeMenu(button,menu);
  assert.equal(menu.style.left,'6px');assert.equal(menu.style.top,'55px');
});
test('custom history calendar handles leap days, month boundaries and clearing the filter',()=>{
  const ui=fixture(createDatePicker,'2024-01-31');
  ui.click();assert.equal(ui.list.props.role,'dialog');ui.key('PageDown');ui.key('Enter');
  assert.deepEqual(ui.changes,['2024-02-29']);assert(!ui.open);
  ui.key('Enter');ui.key('ArrowRight');ui.key('Enter');assert.equal(ui.changes[1],'2024-03-01');
  ui.key('Delete');assert.equal(ui.changes[2],'');
});
