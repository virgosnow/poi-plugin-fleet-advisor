'use strict';
// A retained page reuses its child elements (and their last visible props).
// Context still reaches those children without unmounting their local state.
const contexts=new WeakMap();
function pageActivity(React){
  if(!React.createContext||!React.useContext)return null;
  if(!contexts.has(React))contexts.set(React,React.createContext(true));
  return contexts.get(React);
}
function usePageActive(React){
  const context=pageActivity(React);
  return context?React.useContext(context):true;
}
module.exports={pageActivity,usePageActive};
