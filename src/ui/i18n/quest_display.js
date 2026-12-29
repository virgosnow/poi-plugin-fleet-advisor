'use strict';
const {shipFormLabel,alternativeLabels}=require('../../domain/quests/ship_forms');
const questRequirements=require('../../domain/quests/quest_requirements');
// Only call goal() for labels produced by our quest definitions. Unknown
// api_detail and all player/game names must bypass these formatters.
const {t,registerCatalog,getLocale}=require('../../shared/i18n');
const rows={
 'quest.other':['その他：{value}','其他：{value}'],
 'quest.expeditionNumber':['遠征 {id}','{id} 號遠征'],
 'quest.anyExpedition':['任意の遠征','任意遠征'],
 'quest.anyMap':['任意の海域','任意海域'],
 '前往 {map}':['{map}へ移動','前往 {map}'],
 '{map} 胜利':['{map} 勝利','{map} 勝利'],
 '{map} S胜':['{map} S勝利','{map} S勝'],
 '{map} {rank}胜以上':['{map} {rank}勝以上','{map} {rank}勝以上'],
 'quest.practice':['演習','演習'],
 'quest.afterPractice':['演習達成後：','演習完成後：'],
 'quest.practiceCount':['{when}演習{rank} {count}回','{when}演習{rank} {count}次'],
 'quest.today':['本日','本日'], 'quest.week':['今週','本週'],
 'quest.win':['勝利','勝利'], 'quest.rank':['{rank}勝以上','{rank}勝以上'], 'quest.sRank':['S勝利','S勝'],
 'quest.expGoal':['{mission}{action} {count}回','{mission}{action} {count}次'],
 'quest.expeditionSum':['遠征 {ids} の合計','{ids} 號遠征合計'],
 'quest.depart':['出発','出發'], 'quest.success':['成功','成功'], 'quest.great':['大成功','大成功'],
 'quest.mapGoal':['{place}{action} {count}回','{place}{action} {count}次'],
 'quest.node':['{map} {node}マス','{map} {node}點'], 'quest.phase':['{map} 第{phase}段階','{map} 第{phase}階段'],
 'quest.bossWin':[' ボス {rank}',' Boss {rank}'], 'quest.battleWin':[' {rank}',' {rank}'],
 'quest.battle':['で戦闘','交戰'], 'quest.bossBattle':[' ボスで戦闘',' Boss交戰'],
 'quest.allowDefeat':['（敗北可）','（可敗北）'], 'quest.bossReach':['でボス到達','抵達Boss'],
 'quest.reachGoal':['で終点到達','抵達終點'], 'quest.reachNode':['到達','抵達'],
 'quest.clear':['のゲージを破壊','擊破血條'], 'quest.sortie':['に出撃','出擊'],
 'quest.equipped':['戦闘糧食 {count}個を装備（達成時に消費）','裝備戰鬥糧食 {count}個（領取時消耗）'],
 'quest.fleetSize':['艦数{sign}{count}','艦數{sign}{count}'], 'quest.fleetIndex':['第{n}艦隊','第{n}艦隊'],
 'quest.count':['{name} {quantity}','{name} {quantity}'], 'quest.shipCount':['{n}隻','{n}艘'],
 'quest.flagship':['旗艦：','旗艦：'], 'quest.escort':['随伴艦：','僚艦：'], 'quest.position':['{n}番艦：','第{n}艦：'],
 'quest.noEquip':['編成不可','不得編入'], 'quest.minShips':['≥{n}隻','≥{n}艘'], 'quest.rangeShips':['{min}–{max}隻','{min}–{max}艘'],
 'quest.noExact':['{name}をちょうど{n}隻にできない','{name}不得剛好{n}艘'],
 'quest.resource':['{name}≥{n}（達成時に消費）','{name}≥{n}（領取時消耗）'],
 'quest.unknownEnemy':['この海域の対象敵艦は未確認','本海域目標敵艦資料待確認'],
 'quest.noRetreat':['目標到達時に必要な艦娘が退避していない','抵達目標時所需艦娘均未退避'],
 'quest.recheck':['目標到達時も指定編成を維持','抵達目標時仍須保持指定編成'],
 'quest.selectShip':['艦娘を選択してください','請先選擇艦娘'],
 'quest.sameShip':['同じ艦娘の別個体／形態を重複して数えられません','同艦娘的不同個體／型態不能重複計入'],
 'quest.distinct':['各艦娘が別々の指定艦位／編成条件を満たす','每艘艦娘分別符合一個指定艦位／編成角色'],
 'quest.missingFleet':['任務の編成条件は未収録','任務編成資料尚未收錄'],
 'quest.sink':['{enemy}を{count}隻撃沈','擊沉{enemy} {count}艘'],
 'quest.exclude':['（{names}を除く）','（不含{names}）'],
 'quest.transport':['輸送艦','運輸艦'],
 'quest.mapTotal':['{maps}のボスで{rank}合計 {count}回','{maps} Boss合計{rank} {count}次'],
 'quest.choose':['いずれか：{options}','任選：{options}'],
 'quest.or':[' または ',' 或 '],
 'quest.fixedNot':['{name}をちょうど{n}隻にできない','{name}不得剛好{n}艘'],
 'quest.and':['かつ','且'],
 'quest.not':['{name}以外','非{name}'],
 'quest.level':['レベル≥{n}','等級≥{n}'],
 'quest.speed':['速力≥{value}','速力≥{value}'],
 'quest.shipTypeNumber':['艦種{n}','艦種{n}'],
 'quest.countryUS':['米国艦','美國艦'],
 'quest.countryGB':['英国艦','英國艦'],
 'quest.countryDE':['ドイツ艦','德國艦'],
 'quest.countryIT':['イタリア艦','義大利艦'],
 'quest.countryFR':['フランス艦','法國艦'],
 'quest.countryRU':['ソ連艦','蘇聯艦'],
 'quest.countrySE':['スウェーデン艦','瑞典艦'],
 'quest.countryAU':['豪州艦','澳洲艦'],
 'quest.countryNL':['オランダ艦','荷蘭艦'],
 'quest.item.buckets':['高速修復材','高速修復材'],
 'quest.item.build':['高速建造材','高速建造材'],
 'quest.item.dev':['開発資材','開發資材'],
 'quest.item.screw':['改修資材','改修資材'],
 'quest.item.boxSmall':['家具箱（小）','家具箱（小）'],
 'quest.item.boxMedium':['家具箱（中）','家具箱（中）'],
 'quest.item.boxLarge':['家具箱（大）','家具箱（大）'],
 'quest.item.ranking':['戦果','戰果'],
 'quest.item.repairTeam':['応急修理要員','應急修理人員'],
 'quest.item.repairGoddess':['応急修理女神','應急修理女神'],
 'quest.item.arsenal':['工廠資源','工廠資源'],'quest.item.slots':['装備枠','裝備欄位'],'quest.item.medal':['勲章','勳章'],
 'quest.item.expansion':['補強増設','補強增設'],
 '秋刀鱼库存：{count} / {total}':['秋刀魚の所持数：{count} / {total}','秋刀魚持有數：{count} / {total}'],
 '秋刀鱼库存待同步':['秋刀魚の所持数を同期中','秋刀魚持有數待同步'],
 '当前持有：{count} / {total}':['現在の所持数：{count} / {total}','目前持有：{count} / {total}'],
 '当前装备：{count} / {total}':['現在の装備：{count} / {total}','目前裝備：{count} / {total}'],
 '库存待同步':['所持数を同期中','持有數待同步'],
 '熟练度最大':['熟練度最大','熟練度最大'], '未上锁':['ロック解除','未上鎖'],
 '未配置在基地航空队':['基地航空隊に未配備','未配置在基地航空隊'],
 '★{level}以上':['★{level}以上','★{level}以上'],
 '旗舰装备 {name}':['旗艦に {name}を装備','旗艦裝備 {name}'],
 '旗舰第 {slot} 槽及以后装备 {name}':['旗艦の第{slot}スロット以降に {name}を装備','旗艦第 {slot} 格及以後裝備 {name}'],
 '，其余普通槽位留空':['、他の通常スロットは空にする','，其餘普通槽位留空'],
 '旗舰装备 {name}（达成时消耗）':['旗艦に {name}を装備（達成時に消費）','旗艦裝備 {name}（達成時消耗）'],
 '旗舰第 {slot} 槽装备 {name}':['旗艦の第{slot}スロットに {name}を装備','旗艦第 {slot} 格裝備 {name}'],
 '废弃装备（按件数）':['装備を廃棄（個数）','廢棄裝備（按件數）'],
 '废弃 {name}':['{name}を廃棄','廢棄 {name}'],
 '废弃装备（按次数）':['装備を廃棄（回数）','廢棄裝備（按次數）'],
 '用航空母舰 ×5 同时改修正规或装甲空母':['空母5隻を同時使用して正規／装甲空母を改修','用航空母艦 ×5 同時改修正規或裝甲空母'],
 '用驱逐舰 ×3 同时改修驱逐舰':['駆逐艦3隻を同時使用して駆逐艦を改修','用驅逐艦 ×3 同時改修驅逐艦'],
 '用轻巡 ×3 同时改修驱逐舰':['軽巡3隻を同時使用して駆逐艦を改修','用輕巡 ×3 同時改修驅逐艦'],
 '用轻巡级 ×3 同时改修轻巡级':['軽巡級3隻を同時使用して軽巡級を改修','用輕巡級 ×3 同時改修輕巡級'],
 '用重巡级 ×3 同时改修轻巡级':['重巡級3隻を同時使用して軽巡級を改修','用重巡級 ×3 同時改修輕巡級'],
 '用轻巡级 ×3 同时改修最上型':['軽巡級3隻を同時使用して最上型を改修','用輕巡級 ×3 同時改修最上型'],
 '用重巡级 ×4 同时改修最上型':['重巡級4隻を同時使用して最上型を改修','用重巡級 ×4 同時改修最上型'],
 '用驱逐舰 ×5 同时改修海防舰':['駆逐艦5隻を同時使用して海防艦を改修','用驅逐艦 ×5 同時改修海防艦'],
 '用川内型轻巡 ≥3 艘同时改修吹雪型':['川内型3隻以上を同時使用して吹雪型を改修','用川內型輕巡 ≥3 艘同時改修吹雪型'],
 '用睦月型驱逐舰 ×4 同时改修驱逐舰':['睦月型4隻を同時使用して駆逐艦を改修','用睦月型驅逐艦 ×4 同時改修驅逐艦'],
 '用吹雪型驱逐舰 ×5 同时改修绫波型':['吹雪型5隻を同時使用して綾波型を改修','用吹雪型驅逐艦 ×5 同時改修綾波型'],
 '用轻巡 ×4 同时改修重巡级':['軽巡4隻を同時使用して重巡級を改修','用輕巡 ×4 同時改修重巡級'],
 '用轻空母 ×5 同时改修正规空母':['軽空母5隻を同時使用して正規空母を改修','用輕空母 ×5 同時改修正規空母'],
 '用重巡级 ≥3 艘同时改修夕云型':['重巡級3隻以上を同時使用して夕雲型を改修','用重巡級 ≥3 艘同時改修夕雲型'],
 '准备 {name} ×{count}（达成时消耗）':['{name} ×{count}を準備（達成時に消費）','準備 {name} ×{count}（達成時消耗）'],
 '准备 {name} ×{count}':['{name} ×{count}を準備','準備 {name} ×{count}'],
 '旗舰第 {slot} 槽装备 {name}（达成时消耗）':['旗艦の第{slot}スロットに {name}を装備（達成時に消費）','旗艦第 {slot} 格裝備 {name}（達成時消耗）'],
 'quest.item.newArmament':['新型兵装資材','新型兵裝資材'],
 'quest.item.airArmament':['新型航空兵装資材','新型航空兵裝資材'],'quest.item.saury':['秋刀魚','秋刀魚'],
 'quest.levelMinimum':[' ★{level}以上',' ★{level}以上'],
 'quest.factoryCategory':['工廠','工廠'],'quest.factoryEquip':['旗艦の第{slots}スロットに {name}{level}を装備','旗艦第{slots}格裝備 {name}{level}'],
 'quest.flagshipExchange':['第1艦隊旗艦の第{slots}スロットにロックしていない{name}を各1個装備（報酬受取時に{replacement}に交換）','第一艦隊旗艦第{slots}格各裝備一件未上鎖的{name}（領取時換成{replacement}）'],
 'quest.duringPractice':['演習時に','演習時'],
 '方案 {planned}/{total} · 实装 {actual}/{total}':['編成案 {planned}/{total} · 装備中 {actual}/{total}','方案 {planned}/{total} · 實裝 {actual}/{total}'],
 'quest.factoryDiscard':['{name} ×{count}を廃棄','廢棄 {name} ×{count}'],
 'quest.factoryPrepare':['{items}を準備（達成時に消費）','準備 {items}（達成時消耗）'],
 'quest.factoryReplaced':['（達成時に★10と交換）','（達成時替換為★10）'],
 'quest.factoryConsumed':['（達成時に消費）','（達成時消耗）']
};
for(const [key,[ja,tw]] of Object.entries(rows)){registerCatalog('ja',{[key]:ja});registerCatalog('zh-TW',{[key]:tw});}
// Stable IDs describe task rules; translated words are presentation only.
const structured={
  'quest.composition.fourOnly':['舰队只能编入指定的4艘','指定された4隻のみで編成','艦隊只能編入指定的4艘'],
  'quest.composition.eleventh':['吹雪、白雪、初雪、丛云、深雪中任选4艘，舰队仅限4艘','吹雪・白雪・初雪・叢雲・深雪から4隻のみで編成','吹雪、白雪、初雪、叢雲、深雪中任選4艘，艦隊僅限4艘'],
  'quest.type.escort':['海防','海防艦','海防艦'],'quest.type.destroyer':['驱逐','駆逐艦','驅逐艦'],
  'quest.type.lightCruiser':['轻巡','軽巡','輕巡'],'quest.type.torpedoCruiser':['雷巡','雷巡','雷巡'],
  'quest.type.heavyCruiser':['重巡','重巡','重巡'],'quest.type.aviationCruiser':['航巡','航巡','航巡'],
  'quest.type.lightCarrier':['轻空母','軽空母','輕空母'],'quest.type.fastBattleship':['高速战舰','高速戦艦','高速戰艦'],
  'quest.type.battleship':['战舰','戦艦','戰艦'],'quest.type.aviationBattleship':['航战','航空戦艦','航空戰艦'],
  'quest.type.carrier':['正规空母','正規空母','正規空母'],'quest.type.submarine':['潜水舰','潜水艦','潛水艦'],
  'quest.type.submarineCarrier':['潜水空母','潜水空母','潛水空母'],'quest.type.seaplaneTender':['水母','水母','水母'],
  'quest.type.landingShip':['扬陆舰','揚陸艦','登陸艦'],'quest.type.armoredCarrier':['装甲空母','装甲空母','裝甲空母'],
  'quest.type.repairShip':['工作舰','工作艦','工作艦'],'quest.type.submarineTender':['潜水母舰','潜水母艦','潛水母艦'],
  'quest.type.trainingCruiser':['练巡','練巡','練巡'],'quest.type.oiler':['补给舰','補給艦','補給艦'],
  'quest.class.kageroYugumo':['阳炎型／夕云型','陽炎型／夕雲型','陽炎型／夕雲型'],
  'quest.class.fletcherButler':['Fletcher级／John C.Butler级','Fletcher級／John C.Butler級','Fletcher級／John C.Butler級'],
  'quest.class.french':['法国舰','フランス艦','法國艦'],
  'quest.selector.unknown':['指定舰娘','指定艦娘','指定艦娘'],
  'quest.selector.anyShip':['舰娘','艦娘','艦娘'],
  'quest.currentFleet':['当前查看：第{n}舰队','表示中：第{n}艦隊','目前查看：第{n}艦隊'],
  'quest.allSpeed':['全舰高速以上','全艦高速以上','全艦高速以上'],
  'quest.combinedCarrier':['空母机动部队联合舰队','空母機動部隊の連合艦隊','空母機動部隊聯合艦隊'],
  'quest.rule.unknown':['条件待确认','条件は要確認','條件待確認'],
  'quest.rule.free':['自由舰位','自由枠','自由艦位'],
  'quest.join.and':['且','かつ','且'],'quest.join.or':[' 或 ',' または ',' 或 '],
  'quest.rule.choose':['任选：{options}','いずれか：{options}','任選：{options}'],
  'quest.rule.not':['非{name}','{name}以外','非{name}'],
  'quest.rule.level':['等级≥{n}','レベル≥{n}','等級≥{n}'],
  'quest.rule.levelRange':['等级{min}–{max}','レベル{min}–{max}','等級{min}–{max}'],
  'quest.rule.speed':['速力≥{value}','速力≥{value}','速力≥{value}'],
  'quest.rule.fleetSize':['舰数{sign}{count}','艦数{sign}{count}','艦數{sign}{count}'],
  'quest.rule.fleetIndex':['第{n}舰队','第{n}艦隊','第{n}艦隊'],
  'quest.rule.flagship':['旗舰：','旗艦：','旗艦：'],'quest.rule.escort':['随伴：','随伴艦：','僚艦：'],
  'quest.rule.position':['第{n}舰：','{n}番艦：','第{n}艦：'],
  'quest.rule.forbidden':['不得编入','編成不可','不得編入'],
  'quest.rule.quantity':['{n}艘','{n}隻','{n}艘'],
  'quest.rule.min':['≥{n}艘','≥{n}隻','≥{n}艘'],
  'quest.rule.range':['{min}–{max}艘','{min}–{max}隻','{min}–{max}艘'],
  'quest.rule.forbiddenCount':['{name}不得恰好{n}艘','{name}をちょうど{n}隻にできない','{name}不得剛好{n}艘'],
  'quest.rule.unknownType':['舰种{n}','艦種{n}','艦種{n}']
};
for(const [key,[cn,ja,tw]] of Object.entries(structured)){registerCatalog('zh-CN',{[key]:cn});registerCatalog('ja',{[key]:ja});registerCatalog('zh-TW',{[key]:tw});}
const shipTypes={1:'escort',2:'destroyer',3:'lightCruiser',4:'torpedoCruiser',5:'heavyCruiser',6:'aviationCruiser',7:'lightCarrier',8:'fastBattleship',9:'battleship',10:'aviationBattleship',11:'carrier',13:'submarine',14:'submarineCarrier',16:'seaplaneTender',17:'landingShip',18:'armoredCarrier',19:'repairShip',20:'submarineTender',21:'trainingCruiser',22:'oiler'};
const countries={US:'quest.countryUS',GB:'quest.countryGB',UK:'quest.countryGB',DE:'quest.countryDE',IT:'quest.countryIT',FR:'quest.countryFR',RU:'quest.countryRU',SE:'quest.countrySE',AU:'quest.countryAU',NL:'quest.countryNL'};
// Some selectors describe several classes with a source-language label rather
// than a game master name. Match their numeric IDs, never the displayed label.
const classGroups={'30,38':'kageroYugumo','87,91':'fletcherButler','70,79,128,129':'french'};
const countryCN={US:'美国舰',GB:'英国舰',UK:'英国舰',DE:'德国舰',IT:'意大利舰',FR:'法国舰',RU:'苏联舰',SE:'瑞典舰',AU:'澳大利亚舰',NL:'荷兰舰'};
function structuredSelector(selector={},masters){
  if(selector.not)return t('quest.rule.not',{name:structuredSelector(selector.not,masters)});
  if(selector.anyOf)return alternativeLabels(selector.anyOf,structuredSelector,masters);
  if(selector.allOf)return selector.allOf.filter(s=>s.kind!=='shipType'||s.stypeIds?.length<20).map(s=>structuredSelector(s,masters)).join(t('quest.join.and'));
  const type=id=>shipTypes[id]?t(`quest.type.${shipTypes[id]}`):t('quest.rule.unknownType',{n:id});
  switch(selector.kind){
    case 'ship':return shipFormLabel(selector,masters)||t('quest.selector.unknown');
    case 'shipFamily':return selector.name||t('quest.selector.unknown');
    case 'anyShip':return t('quest.selector.anyShip');
    case 'shipClass':{const key=(selector.ctypeIds||[]).slice().sort((a,b)=>a-b).join(',');
      return classGroups[key]?t(`quest.class.${classGroups[key]}`):selector.name||t('quest.selector.unknown');}
    case 'shipType':return (selector.stypeIds||[]).map(type).join('／');
    case 'shipTypeExclusion':return t('quest.rule.not',{name:(selector.stypeIds||[]).map(type).join('／')});
    case 'country':return getLocale()==='zh-CN'?(countryCN[selector.code]||`${selector.code}舰`):countries[selector.code]?t(countries[selector.code]):`${selector.code}艦`;
    case 'level':return selector.max!==undefined?t('quest.rule.levelRange',{min:selector.min,max:selector.max}):t('quest.rule.level',{n:selector.min});
    case 'speed':return t('quest.rule.speed',{value:t(({5:'低速',10:'高速',15:'高速强化',20:'最速'})[selector.min]||String(selector.min))});
    case 'remodelName':return selector.contains;
    default:return t('quest.rule.unknown');
  }
}
function fleetRule(rule={},masters){
  if(rule.anyOf)return t('quest.rule.choose',{options:rule.anyOf.map(r=>fleetRule(r,masters)).join(t('quest.join.or'))});
  if(rule.allOf)return rule.allOf.filter(r=>r.kind!=='freeSlots').map(r=>fleetRule(r,masters)).join('，');
  if(rule.kind==='count'){
    const position=rule.positions?.length===1?(rule.positions[0]===1?t('quest.rule.flagship'):t('quest.rule.position',{n:rule.positions[0]})):rule.positions?.length?t('quest.rule.escort'):'';
    const quantity=rule.max===0?t('quest.rule.forbidden'):rule.min===rule.max?t('quest.rule.quantity',{n:rule.min}):rule.max===undefined?t('quest.rule.min',{n:rule.min||0}):t('quest.rule.range',{min:rule.min||0,max:rule.max});
    return `${position}${structuredSelector(rule.selector,masters)} ${quantity}`;
  }
  if(rule.kind==='fleetSize')return t('quest.rule.fleetSize',{sign:rule.exact!==undefined?'＝':rule.max!==undefined?'≤':'≥',count:rule.exact??rule.max??rule.min});
  if(rule.kind==='allSpeed')return t('quest.allSpeed');
  if(rule.kind==='combinedCarrier')return t('quest.combinedCarrier');
  if(rule.kind==='fleetIndex')return t('quest.rule.fleetIndex',{n:rule.index});
  if(rule.kind==='forbiddenCount')return t('quest.rule.forbiddenCount',{name:structuredSelector(rule.selector,masters),n:rule.equal});
  return t(rule.kind==='freeSlots'?'quest.rule.free':'quest.rule.unknown');
}
const rank=raw=>raw==='胜利'?t('quest.win'):raw==='S胜'?t('quest.sRank'):raw&&/^([A-Z])胜以上$/.test(raw)?t('quest.rank',{rank:raw[0]}):raw||'';
// Task goals are game-independent data. Format them from their kind and fields
// so punctuation or wording changes cannot change the translated result.
function structuredGoal(goal,period){
  if(!goal?.kind||getLocale()==='zh-CN')return goal?.label||'';
  const count=Number(goal.count||1),rankText=goal.rankMin==='win'?t('quest.win'):goal.rankMin==='S'?t('quest.sRank'):
    goal.rankMin&&goal.rankMin!=='any'?t('quest.rank',{rank:goal.rankMin}):'';
  const {missionNumber}=questRequirements;
  let place=goal.map==='any'?t('quest.anyMap'):goal.map||'';
  const node=questRequirements.displayGoalNode(goal);
  if(node)place=t('quest.node',{map:place,node});
  else if(goal.phase)place=t('quest.phase',{map:place,phase:goal.phase});
  let result;
  switch(goal.kind){
    case 'sauryInventory':result=t('持有秋刀鱼 {count} 条（领取不消耗）',{count:goal.quantity});break;
    case 'practice':case 'practiceWin':result=t('quest.practiceCount',{when:goal.withinDay||goal.within==='sameDay'?t('quest.today'):period==='weekly'?t('quest.week'):'',rank:rankText,count});break;
    case 'factoryEquip':result=goal.replaceWith?(goal.requiredDuringPractice?t('quest.duringPractice'):'')+t('quest.flagshipExchange',{slots:goal.slots.join('、'),name:goal.name,replacement:goal.replaceWith}):
      t('quest.factoryEquip',{slots:goal.slots.join('、'),name:goal.name,level:(goal.levelMin?t('quest.levelMinimum',{level:goal.levelMin}):goal.level?` ★${goal.level}`:'')+(goal.replaceMax?t('quest.factoryReplaced'):goal.consume||goal.level?t('quest.factoryConsumed'):'')});break;
    case 'factoryDiscard':result=t('quest.factoryDiscard',{name:goal.name,count:goal.quantity});break;
    case 'factoryPrepare':result=t('quest.factoryPrepare',{items:goal.items.map(item=>`${item.name||t(({dev:'quest.item.dev',build:'quest.item.build',saury:'quest.item.saury',airArmament:'quest.item.airArmament',newArmament:'quest.item.newArmament',arsenal:'quest.item.arsenal'})[item.key]||item.key)}${item.levelMin?t('quest.levelMinimum',{level:item.levelMin}):''} ×${item.quantity}`).join('、')});break;
    case 'equippedItems':result=t('quest.equipped',{count});break;
    case 'bossWin':result=t('quest.mapGoal',{place,action:t('quest.bossWin',{rank:rankText}),count});break;
    case 'battleWin':result=t('quest.mapGoal',{place,action:t('quest.battleWin',{rank:rankText}),count});break;
    case 'battle':result=t('quest.mapGoal',{place,action:t(goal.bossOnly?'quest.bossBattle':'quest.battle'),count})+(goal.defeatAllowed?t('quest.allowDefeat'):'');break;
    case 'departSortie':result=t('quest.mapGoal',{place:place||t('quest.anyMap'),action:t('quest.sortie'),count});break;
    case 'bossReach':case 'reachGoal':case 'reachNode':case 'mapGaugeClear':result=t('quest.mapGoal',{place,action:t(({bossReach:'quest.bossReach',reachGoal:'quest.reachGoal',reachNode:'quest.reachNode',mapGaugeClear:'quest.clear'})[goal.kind]),count});break;
    case 'sinkEnemy':result=t('quest.sink',{enemy:t(({carrier:'空母',submarine:'潜水舰',transport:'quest.transport'})[goal.enemyGroup]||goal.enemyGroup),count})+(goal.excludedNames?.length?t('quest.exclude',{names:goal.excludedNames.join('／')}):'');break;
    case 'sortie':result=t('quest.mapTotal',{maps:(goal.anyTargets||[]).map(target=>target.map).join('／'),rank:rankText,count});break;
    case 'expeditionDepart':case 'expeditionReturn':{
      const mission=goal.anyMissionIds?t('quest.expeditionSum',{ids:goal.anyMissionIds.join('／')}):goal.missionId==='any'?t('quest.anyExpedition'):t('quest.expeditionNumber',{id:missionNumber(goal.missionId)});
      result=t('quest.expGoal',{mission,action:t(goal.kind==='expeditionDepart'?'quest.depart':goal.resultMin==='greatSuccess'?'quest.great':'quest.success'),count});break;
    }
    case 'noRetreatedShips':result=t('quest.noRetreat');break;
    case 'recheckFleetAtGoal':result=t('quest.recheck');break;
    default:return goal.label||'';
  }
  return goal.afterPractice?t('quest.afterPractice')+result:result;
}
function destination(row){
  if(!row||typeof row.label!=='string'||getLocale()==='zh-CN')return row?.label||'';
  if(row.kind==='normal'&&row.node)return t('quest.node',{map:row.area,node:row.node});
  if(row.kind==='practice')return t('quest.practice');
  if(row.kind==='expedition'&&Object.hasOwn(row,'missionId'))return row.missionId===null?t('quest.anyExpedition'):
    t('quest.expeditionNumber',{id:questRequirements.missionNumber(row.missionId)});
  if(row.kind==='normal'&&Object.hasOwn(row,'area')&&row.area===null)return t('quest.anyMap');
  return row.label;
}
function navigationLabel(label,destination,goal){
  if(destination?.kind!=='normal'||typeof label!=='string'||label.trim()!==destination.area||!/^\d+-\d+$/.test(label.trim()))return label;
  const map=label.trim(),targets=goal?.anyTargets?.filter(target=>String(target.map)===map)||[];
  const condition=targets.length===1?{...goal,...targets[0]}:goal;
  if((!goal?.anyTargets||targets.length===1)&&['bossWin','battleWin','sortie'].includes(condition?.kind)){
    const rank=condition.rankMin??'win';
    if(rank==='win')return t('{map} 胜利',{map});
    if(rank==='S')return t('{map} S胜',{map});
    if(['A','B','C','D','E'].includes(rank))return t('{map} {rank}胜以上',{map,rank});
  }
  return t('前往 {map}',{map});
}
function goal(raw,known){
  if(!known||typeof raw!=='string'||getLocale()==='zh-CN')return raw;
  if(raw==='废弃装备（按次数）'||raw==='废弃装备（按件数）')return t(raw);
  if(raw.startsWith('废弃 '))return t('废弃 {name}',{name:raw.slice(3)});
  if(raw.startsWith('演习完成后：'))return t('quest.afterPractice')+goal(raw.slice('演习完成后：'.length),true);
  const exact={'到达目标时所需舰娘均未退避':'quest.noRetreat','到达目标时仍须保持指定编成':'quest.recheck'};
  if(exact[raw])return t(exact[raw]);
  const exchange=raw.match(/^(演习时)?第一舰队旗舰第([\d、]+)槽各装备一件(?:未上锁的)? (.+)（(?:领取|达成)时替换为(.+)）$/);
  if(exchange)return (exchange[1]?t('quest.duringPractice'):'')+t('quest.flagshipExchange',{slots:exchange[2],name:exchange[3],replacement:exchange[4]});
  let m=raw.match(/^(本日|本周)?演习(胜利|[A-Z]胜以上|S胜)? (\d+)次$/);
  if(m)return t('quest.practiceCount',{when:m[1]?t(m[1]==='本日'?'quest.today':'quest.week'):'',rank:rank(m[2]),count:m[3]});
  m=raw.match(/^装备战斗粮食 (\d+)件（领取时消耗）$/);if(m)return t('quest.equipped',{count:m[1]});
  m=raw.match(/^击沉(空母|运输舰|潜水舰) (\d+)艘(?:（不含(.+)）)?$/);
  if(m)return t('quest.sink',{enemy:m[1]==='运输舰'?t('quest.transport'):t(m[1]),count:m[2]})+(m[3]?t('quest.exclude',{names:m[3]}):'');
  m=raw.match(/^([\d\-／]+) Boss合计(胜利|[A-Z]胜以上|S胜) (\d+)次$/);
  if(m)return t('quest.mapTotal',{maps:m[1],rank:rank(m[2]),count:m[3]});
  m=raw.match(/^(任意远征|[A-Z]?\d+号远征|[A-Z\d／]+号远征合计)(出发|成功|大成功) (\d+)次$/i);
  if(m){const mission=m[1]==='任意远征'?t('quest.anyExpedition'):m[1].endsWith('合计')?t('quest.expeditionSum',{ids:m[1].replace(/号远征合计$/,'')}):t('quest.expeditionNumber',{id:m[1].replace(/号远征$/,'')});return t('quest.expGoal',{mission,action:t(m[2]==='出发'?'quest.depart':m[2]==='大成功'?'quest.great':'quest.success'),count:m[3]});}
  m=raw.match(/^(任意海域|\d+-\d+)(?: ([A-Z])点| 第(\d+)阶段)?( Boss (胜利|[A-Z]胜以上|S胜)| (胜利|[A-Z]胜以上|S胜)|( Boss)?交战|抵达Boss|抵达终点|抵达|击破血条|出击) (\d+)次(（败北也可）)?$/);
  if(m){let place=m[1]==='任意海域'?t('quest.anyMap'):m[1];if(m[2])place=t('quest.node',{map:place,node:m[2]});if(m[3])place=t('quest.phase',{map:place,phase:m[3]});
    const action=m[5]?t('quest.bossWin',{rank:rank(m[5])}):m[6]?t('quest.battleWin',{rank:rank(m[6])}):t({'交战':'quest.battle',' Boss交战':'quest.bossBattle','抵达Boss':'quest.bossReach','抵达终点':'quest.reachGoal','抵达':'quest.reachNode','击破血条':'quest.clear','出击':'quest.sortie'}[m[4]]||'quest.battle');
    return t('quest.mapGoal',{place,action,count:m[8]})+(m[9]?t('quest.allowDefeat'):'');}
  return raw;
}
function selectorName(raw){
  const countries={'美国舰':'quest.countryUS','英国舰':'quest.countryGB','德国舰':'quest.countryDE','意大利舰':'quest.countryIT','法国舰':'quest.countryFR','苏联舰':'quest.countryRU','瑞典舰':'quest.countrySE','澳大利亚舰':'quest.countryAU','荷兰舰':'quest.countryNL'};
  const names={'阳炎型':'陽炎型','夕云型':'夕雲型'};
  return raw.split(/([／且])/).map(part=>{
    if(part==='／')return part;if(part==='且')return t('quest.and');
    if(part.startsWith('非'))return t('quest.not',{name:selectorName(part.slice(1))});
    if(countries[part])return t(countries[part]);if(names[part])return names[part];
    const lv=part.match(/^等级≥(\d+)$/);if(lv)return t('quest.level',{n:lv[1]});
    const speed=part.match(/^速力≥(.+)$/);if(speed)return t('quest.speed',{value:t(speed[1])});
    const shipType=part.match(/^舰种(\d+)$/);if(shipType)return t('quest.shipTypeNumber',{n:shipType[1]});
    if(/^(海防|驱逐|轻巡|雷巡|重巡|航巡|轻空母|高速战舰|战舰|航战|正规空母|潜水舰|潜水空母|水母|扬陆舰|装甲空母|工作舰|潜水母舰|练巡|补给舰)$/.test(part))return t(part);
    return part.endsWith('级')?part.slice(0,-1)+'級':part;
  }).join('');
}
function check(raw){
  if(typeof raw!=='string'||getLocale()==='zh-CN')return raw;
  if(raw.startsWith('任选：'))return t('quest.choose',{options:raw.slice(3).split(' 或 ').map(group=>group.split('，').map(check).join('，')).join(t('quest.or'))});
  const exact={'本海域目标敌舰资料待确认':'quest.unknownEnemy','请先选择舰娘':'quest.selectShip','同舰娘的不同实例／形态不能重复计入':'quest.sameShip','每艘舰娘分别满足一个指定舰位／编成角色':'quest.distinct','任务编成资料尚未收录':'quest.missingFleet'};
  if(exact[raw])return t(exact[raw]);
  let m=raw.match(/^舰数([≥≤＝])(\d+)$/);if(m)return t('quest.fleetSize',{sign:m[1],count:m[2]});
  m=raw.match(/^(.+?)不得恰好(\d+)艘$/);if(m)return t('quest.fixedNot',{name:selectorName(m[1]),n:m[2]});
  m=raw.match(/^第(\d+)舰队$/);if(m)return t('quest.fleetIndex',{n:m[1]});
  m=raw.match(/^(燃料|弹药|钢材|铝土)≥(\d+)（领取消耗）$/);if(m)return t('quest.resource',{name:t(m[1]),n:m[2]});
  m=raw.match(/^(旗舰：|随伴：|第\d+舰：)?(.+?) (不得编入|≥\d+艘|\d+–\d+艘|\d+艘)$/);
  if(m){const p=m[1]?(m[1]==='旗舰：'?t('quest.flagship'):m[1]==='随伴：'?t('quest.escort'):t('quest.position',{n:m[1].match(/\d+/)[0]})):'';
    // Translate complete known ship-type tokens only; ship names remain intact.
    const name=selectorName(m[2]);
    const q=m[3]==='不得编入'?t('quest.noEquip'):/^≥/.test(m[3])?t('quest.minShips',{n:m[3].match(/\d+/)[0]}):m[3].includes('–')?t('quest.rangeShips',{min:m[3].match(/\d+/g)[0],max:m[3].match(/\d+/g)[1]}):t('quest.shipCount',{n:m[3].match(/\d+/)[0]});return p+t('quest.count',{name,quantity:q});}
  return raw;
}
function reward(item){
  const name=item?.name||'',key={'高速修复材':'quest.item.buckets','高速建造材':'quest.item.build','开发资材':'quest.item.dev','改修资材':'quest.item.screw','家具箱（小）':'quest.item.boxSmall','家具箱（中）':'quest.item.boxMedium','家具箱（大）':'quest.item.boxLarge','战果':'quest.item.ranking','应急修理人员':'quest.item.repairTeam','应急修理女神':'quest.item.repairGoddess','新型兵装资材':'quest.item.newArmament','新型航空兵装资材':'quest.item.airArmament','工厂资源':'quest.item.arsenal','补强增设':'quest.item.expansion','装备栏位':'quest.item.slots','勋章':'quest.item.medal'}[name];
  return key&&getLocale()!=='zh-CN'?t(key):name;
}
module.exports={goal,structuredGoal,destination,navigationLabel,check,reward,fleetRule};
