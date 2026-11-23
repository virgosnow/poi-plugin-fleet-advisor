'use strict';

// Other platforms keep their existing system font selection.
function windowsFontLocale(locale,platform){
  return platform==='win32'&&['zh-CN','zh-TW','ja-JP'].includes(locale)?locale:undefined;
}
module.exports={windowsFontLocale};
