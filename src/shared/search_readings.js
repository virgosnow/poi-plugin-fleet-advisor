'use strict';

// Picker vocabulary, keyed by normalizeName spellings. Each group starts with
// the unaccented syllable shared by the following characters (v for ü).
const pinyin=`
a阿 ai爱哀 an岸安 ao奥 ba八 bai白百 ban板半 bao爆薄包 bei备北 ben本 bi壁比 biao标 bie别 bin滨 bing丙兵柄 bo波泊舶
bu补部步不 cai材彩 cang苍仓 cao草 ce测 ceng层 cha察 chan产 chang场长 chao超潮朝 che彻车撤 cheng程城 chi赤
chong铳虫冲 chou雠 chu初出触 chuan川船钏 chui吹 chun春䲠 ci次 cong丛 cun村 da大搭打 dai待代 dan弹单丹 dang宕
dao刀导岛稻 deng登灯 di的地第底敵敌 dian电淀 ding钉丁 dong动东冬 dou斗 du度渡独 duan短端 dui对队 duo多 e囮 er二弐 fa发
fan幡泛反 fang防方放 fei飞榧 fen分 feng风凤峰蜂封 fou缶 fu复副付伏敷扶福浮佛 gai改 gang钢鋼刚港 gao高皋 ge隔葛搁 gen根
gong攻工 gu古谷 guan关观管 guang光 gui规鬼 guo国 hai海还 han寒 hang航 hao号 he河合贺鹤和 hei黑 heng横 hou后
hu户护瑚 hua化花 huai坏 huan环 huang荒 hui彗挥回 huo火 ji给机急集诘计济疾击矶级姫积季极基 jia甲架加荚 jian舰建见间㭴 jiang江
jiao角蛟鲛礁 jie解戒接 jin进金津近 jing景井镜精鲸警京 jiu九酒 ju距橘局菊 juan卷 jue決决 jun军 kai开 ke珂 kong空 lai来
lan岚兰 lei雷 leng冷 li理立利笠离 lian练连涟 liang良粮两凉量 liao料 lie烈劣 lin林 ling零令〇绫铃 liu流六 long龙胧笼
lu陆露鹿路 lun轮 luo螺络落 lv铝鋁履吕 ma马 mai埋 man满 mao猫卯 mei梅美妹 men门 mi迷弥米 mian面 miao妙 mie滅灭
ming明名 mo摩磨 mu母幕睦木暮 na那 nan南 nei内 neng能 ni逆 niang娘 niao鸟 niu牛 nu怒弩 nv女 ou鸥欧 pai派 pao炮
pei配 pen喷 pi毗 ping平 po迫破 pu浦 qi其七期气栖旗埼骑 qian潜前千遣 qiang强 qiao桥 qin亲 qing轻晴青清 qiu秋球萩
qu驱屈取渠 qun群 ran燃 ren人任 ri日 ru如 rui瑞锐叡 ruo若 sai塞 san三散 sang桑 shan山杉珊 shang上商 shao哨 she设射
shen神深矧 sheng生 shi试式施仕食时实十势矢石 shou首守収 shu殊输鼠熟曙枢 shuang双霜 shui水 si丝四司 song送松 sou捜搜 su速素
suan酸 sui岁穗 sun隼 suo所鎖索锁 ta他塔 tai台太 tan探 tao桃 te特 teng藤 ti鹈 tian天田 tiao调条 ting听艇
tong桶通桐 tou投 tu土屠突 tuan团 tuo驮 wai外 wan丸湾完 wang望 wei囲未隈威卫 wen温文 wu物五戊武乌雾舞无屋務务 xi袭夕吸汐西習习
xia下峡霞狭夏 xian现霰線线 xiang响祥骧向翔香 xiao小晓 xin信新 xing型行星 xiong熊雄匂 xiu修休 xue雪 xun巡迅 ya压
yan验岩燕烟沿炎演 yang洋扬样阳 yao药要 ye夜野叶耶 yi一仪乙舣翼伊衣 yin音银 ying应鹰 yong用永 you油友游诱由有 yu鱼御狱雨羽玉予域
yuan员远垣源援原 yue月约 yun运云運 zai载 zang藏 zao造早 ze择 zei贼 zeng曾增 zhan战占站 zhang张丈 zhao照昭
zhen侦震阵榛振 zheng正整 zhi知制指置智枝支 zhong种重中 zhou洲州 zhu主逐筑竹諸诸 zhuan转 zhuang装 zhun准 zhuo捉
zi资子紫資 zong宗 zu阻足 zui最 zuo作座佐
`;

// Ship names come from api_yomi. Equipment and expedition masters lack kana,
// so compose readings from recurring words, with compounds taking priority.
const japanese=`
改kai 改二kaini 改三kaisan 改四kaiyon 甲kou 乙otsu 丙hei 丁tei 戊bo 护go 重juu 航kou
海防kaibou 驱逐kuchiku 轻巡keijun 雷巡raijun 重巡juujun 航巡koujun 轻空母keikuubo
高速kousoku 战舰senkan 航战kousen 正规seiki 空母kuubo 潜水sensui 水母suibo 扬陆youriku
装甲soukou 工作kousaku 练巡renjun 补给hokyuu 练習renshuu 练习renshuu 巡洋junyou 洋舰youkan 舰kan
一ichi 二ni 三san 四yon 五go 六roku 七nana 八hachi 九kyuu 〇maru 零rei 一式isshiki 二式nishiki
九七式kyuunanashiki 九九式kyuukyuushiki 四式yonshiki 式shiki 型gata 号gou 第dai
单装tansou 连装rensou 主炮shuhou 副炮fukuhou 炮hou 高角koukaku 速射sokusha 两用ryouyou
机铳kijuu 机关kikan 高射kousha 装置souchi 炮架houka 炮塔houtou 群gun 彻甲tekkou 弹dan
鱼雷gyorai 酸素sanso 爆雷bakurai 投射tousha 水中suichuu 听音chouon 探信tanshin 仪gi
甲标的kouhyouteki 对空taikuu 对地taichi 对潜taisen 对水上taisuijou 电探dentan 逆探gyakutan
探照灯tanshoutou 照明shoumei 观测kansoku 侦察teisatsu 见张员mihariin 射击shageki 指挥shiki
联络renraku 连络renraku 测距sokkyo 防御bougyo 隔壁kakuheki 发射hassha 管kan
舰战kansen 舰攻kankou 舰爆kanbaku 舰侦kantei 舰上kanjou 舰载kansai 水上suijou 水侦suitei
水战suisen 爆战bakusen 陆攻rikukou 陆战rikusen 陆上rikujou 局地kyokuchi 战斗sentou
航空koukuu 飞行hikou 机ki 天山tenzan 流星ryuusei 烈风reppuu 彗星suisei 瑞云zuiun 彩云saiun
紫电shiden 震电shinden 晴岚seiran 零战zerosen 紫云shiun 南山nanzan 景云keiun 雷电raiden 飞燕hien
银河ginga 橘花kikka 强风kyoufuu 疾风hayate 隼hayabusa 东海toukai 秋水shuusui 蛟龙kouryuu
深山shinzan 飞龙hiryuu 阵风jinpuu 屠龙toryuu 明星myoujou 友永tomonaga 江草egusa 村田murata
岩井iwai 岩本iwamoto 野中nonaka 小队shoutai 队tai 空kuu 夜侦yatei 熟练jukuren 试制shisei
试作shisaku 试验shiken 实验jikken 战车sensha 战队sentai 连队rentai 战sen 初期shoki
前期zenki 后期kouki 改良kairyou 强化kyouka 改修kaishuu 改装kaisou 新型shingata 新shin
大型oogata 中型chuugata 小型kogata 大艇taitei 大发动艇daihatsudoutei 大发daihatsu
内火艇naikatei 艇tei 增设zousetsu 喷进funshin 喷式funshiki 高温kouon 高压kouatsu 缶kan
舰本kanpon 舰首kanshu 应急oukyuu 修理shuuri 女神megami 要员youin 施设shisetsu 司令部shireibu
舰队kantai 整备seibi 员in 配备haibi 集中shuuchuu 配置haichi 迷彩meisai 仕样shiyou
粮食ryoushoku 洋上youjou 秋刀鱼sanma 缶诘kanzume 输送yusou 用you 搭载tousai 付tsuki
装备soubi 甲板kanpan 夜间yakan 爆装bakusou 爆弹bakudan 发烟hatsuen 烟幕enmaku
水雷suirai 精锐seiei 特别tokubetsu 特toku 深海shinkai 长chou 短tan 北kita 东higashi
毗bi 门mon 中chuu 设计sekkei 分解济bunkaizumi 水防suibou 望远镜bouenkyou 调整chousei 游击yuugeki
侦tei 时ji 光电kouden 备bi 迫击hakugeki 现地genchi 寒冷地kanreichi 爆baku 武装busou 台南tainan
后部koubu 诱导yuudou 复fuku 复座fukuza 所sho 落射rakusha 制sei 攻击kougeki 八幡yahata 陆军rikugun
步兵hohei 增备zoubi 阻塞气球sosokukikyuu 司令塔shireitou 通信tsuushin 爆击bakugeki 增加zouka
练爆renbaku 军gun 分队buntai 兵hei 复合fukugou 输出yushutsu 飞tobi 鱼uo 散san 劣化rekka
要塞yousai 射程shatei 沿岸engan 设置setchi 地中海chichuukai 突击totsugeki 半han
航海koukai 距离kyori 警备keibi 任務ninmu 任务ninmu 警戒keikai 海上kaijou 护卫goei
防空boukuu 演習enshuu 演习enshuu 观舰式kankanshiki 予行yokou 强行kyoukou 資源shigen 资源shigen
鼠nezumi 作战sakusen 包囲houi 撤収tesshuu 囮otori 机动kidou 部队butai 支援shien 決战kessen
援护engo 敵地tekichi 北号hokugou 哨戒shoukai 北方hoppou 運用unyou 运用unyou 航路kouro 通商tsuushou
破坏hakai 敵teki 母港bokou 空袭kuushuu 西方seihou 海域kaiiki 封鎖fuusa 派遣haken 海外kaigai
接触sesshoku 远洋enyou 前卫zenei 基地kichi 建设kensetsu 东京toukyou 急行kyuukou 弐ni
前線zensen 泊地hakuchi 冲oki 船团sendan 南西nansei 兵站heitan 海峡kaikyou 行动koudou
时间jikan 方面houmen 線sen 小笠原ogasawara 强袭kyoushuu 反击hangeki 諸岛shotou 离岛ritou
防卫bouei 捜索sousaku 击滅gekimetsu 夜袭yashuu 欧州oushuu 友军yuugun 进出shinshutsu
燃料nenryou 弹药danyaku 钢材kouzai 铝土bookisaito 修复shuufuku 材zai 建造kenzou 开发kaihatsu 资材shizai
`;

module.exports={pinyin,japanese};
