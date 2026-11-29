'use strict';
async function copyText(document,text){
  try{await document.defaultView.navigator.clipboard.writeText(text);return true;}catch(_){}
  let field;
  try{
    field=document.createElement('textarea');field.value=text;field.style.position='fixed';field.style.opacity='0';
    document.body.appendChild(field);field.select();return document.execCommand('copy')===true;
  }catch(_){return false;}finally{field?.remove();}
}
module.exports={copyText};
