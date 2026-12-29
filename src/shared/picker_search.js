'use strict';
// Discovery only. Never use phonetic matches to resolve a plan or an ID.
const {normalizeName}=require('./name_matching');
const readings=require('./search_readings');
const normalize=value=>normalizeName(value).toLowerCase();
const pinyin=new Map(),words=new Map();
for(const group of readings.pinyin.trim().split(/\s+/)){
  const [,syllable,chars]=group.match(/^([a-z]+)(.+)$/);
  for(const char of chars)pinyin.set(char,syllable);
}
for(const entry of readings.japanese.trim().split(/\s+/)){
  const [,word,reading]=entry.match(/^(\p{Script=Han}+)([a-z]+)$/u);
  words.set(word,reading);
}
const compounds=new RegExp([...words.keys()].sort((a,b)=>b.length-a.length).join('|'),'gu');

const kana=new Map();
for(const row of [
  'あいうえお a i u e o','かきくけこ ka ki ku ke ko','さしすせそ sa shi su se so',
  'たちつてと ta chi tsu te to','なにぬねの na ni nu ne no','はひふへほ ha hi fu he ho',
  'まみむめも ma mi mu me mo','やゆよ ya yu yo','らりるれろ ra ri ru re ro','わをん wa wo n',
  'がぎぐげご ga gi gu ge go','ざじずぜぞ za ji zu ze zo','だぢづでど da ji zu de do',
  'ばびぶべぼ ba bi bu be bo','ぱぴぷぺぽ pa pi pu pe po','ゔぁぃぅぇぉ vu a i u e o'
]){
  const [chars,...sounds]=row.split(' ');
  [...chars].forEach((c,i)=>kana.set(c,sounds[i]));
}
const pairs={'ふぁ':'fa','ふぃ':'fi','ふぇ':'fe','ふぉ':'fo','てぃ':'ti','でぃ':'di','とぅ':'tu','どぅ':'du',
  'うぃ':'wi','うぇ':'we','うぉ':'wo','しぇ':'she','ちぇ':'che','じぇ':'je','ゔぁ':'va','ゔぃ':'vi','ゔぇ':'ve','ゔぉ':'vo'};
function romanize(text){
  const input=text.replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)).replace(compounds,key=>words.get(key));
  let result='',double=false;
  for(let i=0;i<input.length;i++){
    const c=input[i],next=input[i+1];
    if(c==='っ'){double=true;continue;}
    if(c==='ー'){if(/[aeiou]$/.test(result))result+=result.at(-1);continue;}
    let sound=kana.get(c)||c;
    if(pairs[c+next]){sound=pairs[c+next];i++;}
    else if(sound.endsWith('i')&&/[ゃゅょ]/.test(next)){
      sound=sound.slice(0,-1)+(['shi','chi','ji'].includes(sound)?'':'y')+({'ゃ':'a','ゅ':'u','ょ':'o'})[next];
      i++;
    }
    if(double){result+=sound[0];double=false;}
    result+=sound;
  }
  return result;
}

// Cache vocabulary, never queries, instance IDs or whole roster rows.
const cache=new Map();
function aliases(value){
  if(cache.has(value))return cache.get(value);
  const text=normalize(value);
  let full='',initials='';
  for(const c of text){
    const sound=pinyin.get(c)||c;
    full+=sound;initials+=sound[0];
  }
  const romaji=romanize(text);
  const forms=new Set([full,initials,romaji,romaji.replace(/ou|oo|uu|aa|ii|ee/g,s=>s[0])]);
  if(text.includes('零战'))forms.add(romaji.replace('zerosen','reisen'));
  if(text.includes('零式'))forms.add(romaji.replace('reishiki','zeroshiki'));
  if(text.includes('补给'))forms.add(full.replace('buji','bugei'));
  if(text.includes('朝'))forms.add(full.replace('chao','zhao'));
  if(text.startsWith('朝'))forms.add('z'+initials.slice(1));
  if(text.includes('铝')||text.includes('吕'))forms.add(full.replaceAll('lv','lu'));
  const index=[...forms].map(s=>s.replace(/[\s.・/()+-]/g,'')).join(' ');
  if(cache.size>=4096)cache.clear();
  cache.set(value,index);
  return index;
}

const imeSpellings={sy:'sh',ty:'ch',zy:'j',si:'shi',ti:'chi',tu:'tsu',hu:'fu',zi:'ji'};
function pickerQuery(value){
  const term=normalize(value);
  const latin=term.replace(/[üǖǘǚǜ]/g,'v').normalize('NFD').replace(/\p{M}/gu,'').replace(/[\s.'()+/-]/g,'');
  const phonetic=/^[a-z0-9]+$/.test(latin)&&/[a-z]/.test(latin);
  // Accept common IME spellings alongside Hepburn, without rewriting English names.
  const ime=latin.replace(/[stz]y(?=[auo])|si|ti|tu|hu|zi/g,key=>imeSpellings[key]);
  return {term,matches(text,...fields){
    if(!term||text.includes(term))return true;
    return phonetic&&fields.some(field=>{
      if(!field)return false;
      const index=aliases(field);
      return index.includes(latin)||ime!==latin&&index.includes(ime);
    });
  }};
}

function matchesShip(query,row,store,extra=''){
  if(!query.term)return true;
  const text=row.searchText||normalize(row.name+' '+row.type+' '+(extra||row.id));
  const reading=store.const.$ships[row.masterId??store.info.ships[row.id]?.api_ship_id]?.api_yomi;
  // api_yomi is the hull's reading, shared by its remodels.
  const suffix=row.name.match(/(?:[航乙丁]?改[二三四甲乙丙丁戊护護重]*|航|甲)$/)?.[0]||'';
  return query.matches(text,row.name,row.type,store.const.$shipTypes?.[row.typeId]?.api_name,reading&&reading+suffix);
}
module.exports={pickerQuery,matchesShip};
