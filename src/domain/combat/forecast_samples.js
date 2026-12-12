'use strict';

// Keep expensive previews out of the inner hull / aircraft search.
const SCREEN=32,COMPARISON=256,FINAL=1024,EXTENDED=4096;
const finalForecast=Object.freeze({samples:FINAL,adaptive:true});
module.exports={SCREEN,COMPARISON,FINAL,EXTENDED,finalForecast};
