'use strict';
// Keep the package's reviewed map data available to an already-running plugin
// while npm temporarily replaces its installation directory.
const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'../../data');
function load(directory){
  return new Map(fs.readdirSync(directory).filter(name=>/^\d-\d\.json$/.test(name))
    .map(name=>[name.slice(0,-5),require(path.join(directory,name))]));
}
const routes=load(path.join(root,'normal_routes'));
const encounters=load(path.join(root,'sortie/encounters'));
function get(data,area,kind){
  if(data.has(area))return data.get(area);
  const error=new Error(`Cannot find ${kind} data for ${area}`);error.code='MODULE_NOT_FOUND';throw error;
}
module.exports={getRoute:area=>get(routes,area,'route'),getEncounter:area=>get(encounters,area,'encounter')};
