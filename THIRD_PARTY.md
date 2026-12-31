# 来源、依赖与权利声明

本文说明 Fleet Advisor 1.1 使用的软件依赖、规则数据与游戏素材。来源版本、取得信息和校验值以数据文件、锁文件及随附许可证为准。

运输条的舰种与装备 TP、A 胜折算及 5-6 目标规则参考[ぜかまし运输量表](https://zekamashi.net/kancolle-kouryaku/yusou-tp/)与[日文 Wiki 5-6](https://wikiwiki.jp/kancolle/南方海域/5-6)。仅用于普通舰队运输量估算。

秋刀鱼周回使用[艦ろぐ 2026 年各点分胜级观测](https://kanlog.info/saury2026/)中对应的 S、A 胜战斗数与掉落数估算，未推算未公开的渔具倍率和渔场衰减。空袭点无伤 S 胜参考[日文 Wiki 胜利条件](https://wikiwiki.jp/kancolle/勝利条件)。

## 许可证范围

本项目自有源码采用 MIT License，Copyright (c) 2026 virgosnow，全文见 [LICENSE](LICENSE)。第三方软件保留其许可证和署名。游戏图片、画面识别模板、提取轮廓及第三方文字的原有权利，不因存入本项目而转为本项目的 MIT 授权。

## 软件依赖

| 依赖 | 用途 | 许可与分发方式 |
| --- | --- | --- |
| `pngjs` 7.0.0 | PNG 编解码 | MIT；根锁文件固定版本，插件包保留代码和许可证 |
| React、ReactDOM、Electron | 界面与运行宿主 | 由 poi 提供，不由插件捆绑 |
| Pillow | 开发素材处理与图片测试 | HPND；版本见 `requirements-test.txt`，由 Python 安装包提供许可证，不进入插件包 |

MCP 服务采用 Node.js 内置 HTTP 实现，不捆绑协议 SDK 或客户端适配器。

## 任务报酬资料

常驻任务的结构化固定和可选报酬取自 [cnxin/poi-plugin-quest-line](https://github.com/cnxin/poi-plugin-quest-line) 的任务资料，匹配任务游戏编号、Wiki 编号及日文名称后，仅提取奖励种类、编号、数量和改修等级；演习任务的内部 P 编号通过已核对的 Wiki C 编号匹配。来源快照哈希记录在 `data/quests/rewards.json`。该项目采用 MIT License，Copyright (c) 2026 cnxin，许可全文见 [SOURCE_LICENSE](data/quests/SOURCE_LICENSE)。资料来源和游戏名称的原有权利不因提取而改变。2026 南瓜任务报酬另按[日文 Wiki 新着任务](https://wikiwiki.jp/kancolle/任務/新着任務)记录，供玩家参考。

其他任务的参考说明、资源和奖励也来自上述 MIT 任务资料；其中可匹配的结构化条件补充自 [kcwikizh/kcwiki-quest-data](https://github.com/kcwikizh/kcwiki-quest-data) 和 [AriakeRika/poi-plugin-quest-planner](https://github.com/AriakeRika/poi-plugin-quest-planner)。前者在 package.json 中声明 MIT License，许可文本见 [KCWIKI_SOURCE_LICENSE](data/quests/KCWIKI_SOURCE_LICENSE)；后者采用 MIT License，Copyright (c) 2026 Rika，许可全文见 [PLANNER_SOURCE_LICENSE](data/quests/PLANNER_SOURCE_LICENSE)。快照来源及哈希记录在 `data/quests/other.json`；各资料的更新日期不同，显示时必须同时匹配游戏编号和日文名称。

## 远征资料

33、34 的支援类型、基础到达率和扣甲前攻击力参考[日文 Wiki 支援舰队](https://wikiwiki.jp/kancolle/支援艦隊)。基础到达率不含通信装备的额外判定。炮击与航空按双方单纵阵，以南方海域道中或 Boss 已知非潜艇目标的命中中位数和范围估算。各编号等权，不代表遭遇频率。对潜采用潜水ヨ级旗舰的实测参考值。命中公式与实测来源见[支援舰队的命中率](https://wikiwiki.jp/kancolle/命中と回避について#supporthit)。

道中和决战炮击支援共用的[参考模板](src/domain/expeditions/support_damage.js)仅按舰种设置，各海域共用。战舰和航母以单纵阵同航战的 171 为基础攻击力目标。炮击支援的软上限仍为 170，超过的第 1 点经平方根处理后完整保留。

| 舰种 | 数量 | 基础攻击力 | 无闪命中项 |
| --- | ---: | ---: | ---: |
| 战舰 | 3 | 171 | 101 |
| 航母 | 1 | 171 | 106 |
| 驱逐 | 2 | 74 | 108 |

命中项按 Lv.99、初始运、无补强增设标定。战舰和航母从游戏主数据中选取有四个普通装备槽、能达到目标的改造形态。战舰用火力 26 的主炮，航母用爆装 10 的舰爆，达到目标后剩余槽装命中 8 的电探。44 个战舰样本平均可装 1.16 部电探，25 个航母样本平均可装 1.80 部。驱逐按三部命中 5 的电探计算。逐个样本计算无闪命中项，再等权平均并四舍五入。

驱逐按 [2026 年 11 月支援舰推荐表](https://anastasiatetris.com/kancolle-shien-kanmusu-ranking)和 [2026 年 9 月炮击支援驱逐分析](https://note.com/genji_world/n/ncf90f9f43886)中明确推荐的候选取并集，同舰去重，雪风按改二计。排除仅用于对比的舰。按游戏主数据的满改裸火力等权计算，七个数值为 74、76、66、67、69、69、69，合计 490，均值 70。假设电探不增加火力，加上炮击支援常数 4，得到 74。样本独立于玩家库存，未按全服出场率加权。

仅战舰旗舰有闪，按[支援舰队](https://wikiwiki.jp/kancolle/支援艦隊)的基础到达率估算，道中每个适用战斗点为 51% + 15% = 66%，决战为 100%。开幕夜战的炮击支援按隐藏交战形态计算，不影响主队夜战。旗舰命中项按 101 × 1.2 四舍五入取 121。模板输出的命中项已含士气，尚未计入阵形及敌舰回避。基础攻击力尚未计入阵形和交战形态。实际支援编成仍按各舰面板和装备计算，超过 170 的部分按软上限公式折算。

远征收益、补给与大成功概率根据日文 Wiki 独立实现，入口为 `src/domain/expeditions/expedition_income.js` 和 `expeditions.js`。数值存在差异时优先采用 Wiki。

| 内容 | 来源 |
| --- | --- |
| 成功条件、大成功条件和参考概率 | [远征：成功・大成功条件](https://wikiwiki.jp/kancolle/遠征#success) |
| 奖励、时长和消耗 | [远征](https://wikiwiki.jp/kancolle/遠征)及详细列表 |
| 大发系、鬼怒改二与改修收益 | [远征：大发动艇相关](https://wikiwiki.jp/kancolle/遠征#daihatsu) |
| 合计属性、装备蓝字、远征改修和飞机搭载补正 | [远征：要求属性时的改修与舰载机](https://wikiwiki.jp/kancolle/遠征#about_stat)；`expedition_stats.js` 独立实现，未确认的飞机贡献使用保守下限 |
| 特大发组合加成 | [特大発動艇](https://wikiwiki.jp/kancolle/特大発動艇) |
| 婚舰补给修正 | [ケッコンカッコカリ](https://wikiwiki.jp/kancolle/ケッコンカッコカリ) |
| 交战类型、损伤及修理消耗 | [远征：交战型远征](https://wikiwiki.jp/kancolle/遠征#monthlyensei)、[入渠：修理时间与费用](https://wikiwiki.jp/kancolle/入渠)。Ⅰ型按最多三艘降至中破门槛，Ⅱ型按全队剩余各 1 点耐久估计维修上限。两者均为保守比较情景，平均损伤未知 |

`tools/data/import-expedition-wiki.py` 解析奖励、装备加成、特大发组合和大成功参考表，保存地址、取得信息及原文 SHA-256。完整 Wiki 原文只存项目外。

普通成功条件与大成功概率分开。概率采用参考表和旗舰等级公式；普通远征不足四舰的数值由 Wiki 四／五舰示例作线性参考，属于估计。基础／改修收益与特大发额外收益分别取整；婚舰补给在基础消耗取整后应用 85% 修正。社区估计不等同游戏官方公布值。

## 任务资料

任务指定舰娘的后续改造、改名及转舰种判定所参考的 Wiki 和攻略见[任务目录与报酬核对](docs/DATA_SOURCES.md#任务目录与报酬核对)。

`data/quests/requirements.json` 的常驻出击与远征要求来自[日文 Wiki 任务](https://wikiwiki.jp/kancolle/任務)，结合[舰娘百科任务](https://zh.kcwiki.cn/wiki/任务)及[英文 Wiki Quests](https://en.kancollewiki.net/Quests)核对。各项保留原任务编号、来源链接、编成与行动要求；用户确认的保守口径另记于数据来源说明。结构化转换不改变原资料的权利归属，原始网页和完整审计输入不随插件分发。

`tests/fixtures/quests/` 中用于回归测试的 2026 南瓜节及秋刀鱼任务依据[日文 Wiki 新任务](https://wikiwiki.jp/kancolle/任務/新着任務)整理，游戏内部 ID 和名称对照 [KC3Kai 任务数据](https://github.com/KC3Kai/kc3-translations/blob/master/data/jp/quests.json)。活动结束时间未确认时保留为空。

任务是否当前可受领或进行中，以游戏实际返回为准；Wiki 前置关系不用于推断账号的解锁状态。

## 海域、攻略与敌情

| 本项目资料 | 来源与记录方式 |
| --- | --- |
| `data/normal_routes/*.json` | [NGA 地图配置2.0](https://bbs.nga.cn/read.php?tid=16820397)整理资料；逐图记录中文 Wiki、NGA 回复地址和哈希 |
| `data/normal_route_guides.json` | 根据带路与敌情独立编成分析、对照[日文 Wiki](https://wikiwiki.jp/kancolle/)修订的推荐预设；逐海域保留日文 Wiki 与[舰娘百科](https://zh.kcwiki.cn/)带路来源链接；游戏规则仍以 NGA 带路数据为准 |
| `data/sortie/encounter_distributions.json` | [KCNav](https://tsunkit.net/nav/6-4?cleared=1&minHqLevel=110&maxHqLevel=120&start=2020-03-01) 的 6-4 击破后玩家上报战斗数，按舰船 ID、敌阵形、入口和等级区间汇总；取得日期、过滤条件和计数保留于数据文件。频率是观察样本而非官方概率，可能存在投稿和时期偏差 |
| `src/domain/routes/saury.js` | [2026 秋刀鱼渔场与编成](https://zekamashi.net/kancolle-kouryaku/sannma2026-drop-hensei/)的已记录节点；装备与舰种参考[日文 Wiki 秋刀鱼祭](https://wikiwiki.jp/kancolle/アイテム/期間限定収集イベント/鎮守府秋刀魚祭り2026)，不将资料中的未确认掉率作为已知数值 |
| `data/saury_cell_routes.json`、`data/battle_cell_routes.json` | 十四个渔场海域及其余二十三个常规海域的 API 路段到节点映射取自 [poi-plugin-yulaiyulai 1.4.1](https://www.npmjs.com/package/poi-plugin-yulaiyulai/v/1.4.1) 的 `data/map-routes.json`；只用于识别已观察的节点，不作为分岐规则。MIT License，Copyright (c) 2026 poi-plugin-yulaiyulai contributors，全文见 [SAURY_CELL_LICENSE](data/SAURY_CELL_LICENSE) |
| `data/sortie/encounter_distributions_5-5.json` | [KCNav 5-5](https://tsunkit.net/nav/5-5) P、S 点敌方舰序与阵形的匿名汇总计数；按司令部等级、血条阶段分层。日期和查询参数保留在文件内，不含个人出击记录，不代表官方概率。 |
| `data/sortie/encounters/*.json` | [日文 Wiki](https://wikiwiki.jp/kancolle/)敌编成及血条，保留中文 Wiki 交叉核对。按[南方海域 5-5 敌编成表](https://wikiwiki.jp/kancolle/南方海域/5-5)区分 S 点击破前（含斩杀）1–5、击破后 6–8；通关后不再返回击破计数的处理参照 [poi 的地图数据更新逻辑](https://github.com/poooi/poi/blob/master/views/redux/info/maps.ts)。 |
| `data/sortie/enemy_catalog.json` | 敌舰身份、装备与属性资料；部分搭载按 [KCNav](https://tsunkit.net/nav) 公开上报的首轮敌机数、[游戏装备主数据](https://api.kcwiki.moe/start2)和[制空権シミュレータ](https://noro6.github.io/kc-web/)的[搭载](https://noro6.net/kc-web-data/master.json)及[编成](https://noro6.net/kc-web-data/cells.json)核对。仅保留必要事实、匿名计数及推算依据，不含原始战报或第三方数据库；见[制空证据与复算](data/sortie/README.md#制空证据与复算) |
| `data/sortie/enemy_equipment.json` | [日文 Wiki 敌方装备表](https://wikiwiki.jp/kancolle/敵艦船#enemy_weapon)的装备分类、属性与射程，保留来源和原文哈希 |
| `data/sortie/land_base/assignment_costs.json` | 根据[日文 Wiki 基地航空队机种性能表](https://wikiwiki.jp/kancolle/基地航空隊/機種別性能表)整理的装备编号及整槽配置铝耗；缺失机型不推定成本。 |
| `data/sortie/enemy_evasion.json` | [kcwiki 敌舰资料](https://github.com/kcwiki/kancolle-data/blob/6ad0d810ca256da1e550ab76b0a4cb45ff315097/wiki/enemy.json)与[作战室公开主数据](https://storage.googleapis.com/kcfleethub/data/master_data.json?generation=1797599037613648)交叉核对的水面舰、潜艇和陆上目标总回避、运及舰体索敌。1576 按来源标记暂取 52（另表 48），其他冲突值不导入。离线生成见 `tools/data/import_enemy_evasion.py`。 |
| `data/sortie/practice_evasion.json` | [作战室公开主数据](https://storage.googleapis.com/kcfleethub/data/master_data.json?generation=1797599037613648)的舰娘编号、名称、舰种及回避端点。由 `tools/data/import_practice_evasion.py` 校验文件摘要后提取，供演习对手估计。 |
| `data/sortie/enemy_accuracy.json` | [舰娘百科深海栖舰列表](https://zh.kcwiki.cn/wiki/深海栖舰列表)的等级、运和装备命中参考，按敌舰编号及日文名称与已有资料核对；保留来源差异 |
| `data/sortie/adjudications.json` | 来源冲突、依据和裁定状态 |
| `data/expedition_requirements.json` | 日文 Wiki 远征条件与解锁关系 |

项目分发整理后的程序数据、必要说明、来源地址和哈希，不包含完整论坛回复、原始网页或登录信息。来源原文保持原权利；更新资料须保留来源及尚未解决的差异。

## 地图图片与坐标

主要坐标与公共图集来自 [KagamiChan/kcs2-mapdata](https://github.com/KagamiChan/kcs2-mapdata)，固定提交 `796a7564eac5de79d32ae0e086a673052ee65ad0`。上游 MIT 声明为 Copyright (c) 2018 かがみ，全文保留在 [SOURCE_LICENSE](data/sortie/maps/SOURCE_LICENSE)；游戏美术仍归原权利人。

`data/sortie/maps/index.json` 记录 37 张海图的坐标、裁切、资源路径、阶段偏移、来源地址和 SHA-256。5-6 的分阶段游戏资源单独记录在索引中。运行图片从缓存、poi 或登记地址获取，使用前验证尺寸和哈希。

项目不分发海域开发参考大图。公共 `map_common.png` 只保留 Boss、出发点及必要插值边缘，保持画布尺寸和使用帧像素；来源、原始哈希、运行哈希和保留帧见 `map_common.source.json`。`boss_marker.png` 从 Boss 原图生成，只调整边缘透明度并增加透明边距，生成方式见 `tools/data/build-boss-marker.py`。`map_common.json` 的原始字节参与来源校验，不能改变换行或格式。

生成与像素核对使用 `tools/data/import-map-assets.py`、`build-5-6.py` 和 `optimize-map-assets.py`；说明见[地图资源](data/sortie/maps/README.md)。

## 装备、资源与识别图像

`src/domain/combat/gun_fit.js` 的昼战主炮适重参考[日文 Wiki 命中与回避](https://wikiwiki.jp/kancolle/命中と回避について#fitarms)和[英文 Wiki 适重炮](https://en.kancollewiki.net/Hidden_Fit_Bonuses)独立整理。系数为社区验证与估算；已识别但资料不足的主炮组合及提速状态显示待确认，未确认修正不作为已知零修正计入评分。适重属于舰娘整套配装的昼战命中项修正，不是装备固有的面板命中或实际命中率。

`data/org_clear_escorts.json` 的选舰移除按钮模板来自游戏的 `organize_filter.png`，重建脚本位于 `tools/vision/build-organization-detach.py`。

`data/equip_clear_all.json` 的普通槽卸装按钮模板来自游戏的 `remodel_main.png`，重建脚本位于 `tools/vision/build-equipment-remove.py`。

`data/equip_borrow.json` 的装备来源切换和排序模板来自游戏界面，仅保留识别所需像素。

`data/port_return_button.json` 的母港按钮负例模板来自游戏的 `port_skin_1.png`，重建脚本位于 `tools/vision/build-port-return.py`。

上述模板的来源如上，原始图集不随插件分发；相关测试画面已脱敏，仅用于识别回归。

| 范围 | 来源与处理 |
| --- | --- |
| `data/icons/t3/` | 游戏装备分类图标；图集与帧见 `data/equip_icon_index.json` |
| 机制标签轮廓 | 提取自游戏装备图标；飞机轮廓包含 AI 辅助重绘 |
| `data/icons/material/` | 来自 poi 安装资源的游戏资源图标 |
| `data/icons/items/` | [游戏静态资源](https://w16s.kancolle-server.com/kcs2/resources/useitem/card/059.png)中的道具图标；家具币使用游戏的 `card_` 资源 |
| 数字与控件 JSON 模板 | 从游戏画面提取，用于 `src/vision/` |
| `tests/fixtures/` | 依据 `privacy.json` 脱敏的识别测试素材 |
| `docs/images/` | 三语页眉使用项目图标、字标及原创海图等深线。界面素材取自 poi 插件面板，按组裁切、拼排或补齐背景，不含自定义舰队名、提督名、签名或实验操作入口。路线图分别展示 3-2、6-5、2-1 和 2-4；`airstrike.webp` 是陆航派遣预览，不是游戏录像。`4-4.jpg` 为常规海域侧栏的原生海图预览，`ship-risk.png`、`node-risk.png` 为同一路线的战况特写。`yura-*.png` 为由良改二的四套手动示例配装。远征和演习图为插件实拍。`tasks.png`、`quest-fleet.png` 取自独立演示工作台：使用 B103 和 Bq9 的示例任务状态与实际库存生成推荐，按原舰序拼排六张舰娘卡片的头像与舰名，非账号任务实况。 |

这些图像、模板和轮廓不构成游戏美术的独立 MIT 授权。识别使用本地像素模板与游戏状态核对，不捆绑 OCR 引擎。

## 装备适配与蓝字

插件从 poi 读取舰种、单舰装备许可和补强增设条件。普通槽同时检查 poi 选择器与 `data/equipment_rules.json` 的槽位限制，任一方明确禁止时均不允许安装。数据中的槽位从 0 开始计数。新增限制已对照[制空权模拟器的槽位资料](https://github.com/noro6/kc-web/blob/b3cd08f8a2bfb7d340ba8c8a2c1bedb3d513fb08/src/classes/constants/ships.ts)及日文 Wiki 的[扶桑改二補](https://wikiwiki.jp/kancolle/扶桑改二補)、[北上改三](https://wikiwiki.jp/kancolle/北上改三)、[由良改二偵](https://wikiwiki.jp/kancolle/由良改二偵)、[川内改二偵](https://wikiwiki.jp/kancolle/川内改二偵)、[高波改二偵](https://wikiwiki.jp/kancolle/高波改二偵)、[青葉改偵](https://wikiwiki.jp/kancolle/青葉改偵)、[伊58改哨](https://wikiwiki.jp/kancolle/伊58改哨)、[嵐改襲](https://wikiwiki.jp/kancolle/嵐改襲)、[萩風改偵](https://wikiwiki.jp/kancolle/萩風改偵)、[五月雨改補](https://wikiwiki.jp/kancolle/五月雨改補)及[速力分组](https://wikiwiki.jp/kancolle/速力#table01)。由良改二偵的第 4 槽依日文 Wiki 另禁特型内火艇。

蓝字事实和对应舰级、国家条件来自 [noro6/kc-web 的 bonusData.ts](https://github.com/noro6/kc-web/blob/b3cd08f8a2bfb7d340ba8c8a2c1bedb3d513fb08/src/classes/item/bonusData.ts)。

| 数据 | 固定来源提交 |
| --- | --- |
| `data/asw_bonuses.json` | `b3cd08f8a2bfb7d340ba8c8a2c1bedb3d513fb08` |
| `data/combat_bonuses.json` | `b3cd08f8a2bfb7d340ba8c8a2c1bedb3d513fb08` |

表内保留数值、改修、数量、搭配条件和输入哈希，不捆绑上游应用或求值器。提取工具为 `tools/data/import-asw-bonuses.js`，独立计算入口为 `src/domain/combat/equipment_bonuses.js`。

33 式换装计算从观测面板扣除原装备素值与蓝字，还原本体，再加入新装备的已确认有效蓝字，普通槽和增设均参与。带路有效性依据[日文 Wiki 索敌装备加成表](https://wikiwiki.jp/kancolle/ルート分岐#equipment_bonus)。SG 初期型、紫雲与 SOC Seagull 按已确认事实处理；SG 后期型等未确认项保留上下界。紫雲与 SOC Seagull 的验证链接分别为[紫雲验证](https://twitter.com/CC_jabberwock/status/1383499343798276096)、[SOC Seagull 验证](https://twitter.com/CC_jabberwock/status/1389570408609767433)，本项目依据 Wiki 收录，不声称直接取得原帖全文。

零式小型水上机及熟练型的蓝字按[ぜかまし的说明](https://zekamashi.net/kancolle-kouryaku/igousensuikan-kakuzyuu/comment-page-1/)计入本体索敌。舰上侦察机通用改修蓝字参考同类规则，并保留 [PL101(侦察)通用／专属表](https://wikiwiki.jp/kancolle/PL101%28%E5%81%B5%E5%AF%9F%29)作为依据；通用蓝字有效不表示所有专属蓝字均有效。舰型、改修档位与叠加条件仍受事实表约束。具体海域门槛和判定顺序采用分岐资料，不由显示系数替代。

## 战斗机制

[PT 小鬼](src/domain/combat/pt_boats.js)的昼夜命中、装备与天雾补正采用[日文 Wiki 命中与回避](https://wikiwiki.jp/kancolle/命中と回避について#antiPtTerms)，攻击力参考 [PT 小鬼群](https://wikiwiki.jp/kancolle/PT小鬼群#y6a20d6f)。[英文 Wiki](https://en.kancollewiki.net/Accuracy) 用于对照分型回避与适用范围，舰爆与喷气机炮击命中取英文表的 1.375 倍，两组按较大数量取档。双特四式与双武装艇的第二件补正不叠加。武装大发及 AB 艇改修取全部平均，指数最多为 2。普通陆航对 PT 命中修正仅有 1637–1640 的资料，未外推至 S 艇。天雾的选敌参考 [ぜかましねっと](https://zekamashi.net/kancolle-kouryaku/ptboat-taisaku/)。A、D 型按单纵回避项 81、84 估算，S 艇借用 B、C 型平均素回避。雷击命中暂借用无装备加成的 PT 命中压缩，夜战伤害暂用昼炮补正，航空伤害两档暂按等概率。

[常规运输量](src/domain/combat/transport_points.js)的舰种、装备和胜利等级换算参考 [ぜかましねっと艦これ！运输量说明](https://zekamashi.net/kancolle-kouryaku/yusou-tp/)，卸载点与运输阶段参考 [5-6 攻略](https://zekamashi.net/kancolle-kouryaku/5-6/)。

对地、对空、对潜、夜战和特殊攻击的独立实现位于 `src/domain/combat/`，对地参数还保存在 `data/installation_effects.json`。参考资料：

- [对地攻击](https://wikiwiki.jp/kancolle/対地攻撃)、[对空特殊攻击](https://wikiwiki.jp/kancolle/対空砲火/対空カットイン一覧表)、[对潜攻击](https://wikiwiki.jp/kancolle/対潜攻撃)。
- [伤害与适重](https://wikiwiki.jp/kancolle/戦闘について/与ダメージの算定に関わる要素の考察)、[改修效果](https://wikiwiki.jp/kancolle/改修工廠)、[夜战](https://wikiwiki.jp/kancolle/夜戦)、[甲板人员](https://wikiwiki.jp/kancolle/熟練甲板要員＋航空整備員)。
- [长门改二的一次出击发动限制](https://wikiwiki.jp/kancolle/長門改二)及 [4-5 双战舰路线](https://wikiwiki.jp/kancolle/西方海域/4-5)，另参考 [B99 编成攻略](https://totoneko.net/kancolle-mission-2)。
- 各舰日文 Wiki 特殊攻击章节及[英文 Wiki Special Attacks](https://en.kancollewiki.net/Special_Attacks)。
- 对地主鱼电的判定及未发动时的单击依据[对地攻击的行为](https://wikiwiki.jp/kancolle/対地攻撃#AGBehavior)，击数比采用[夜战](https://wikiwiki.jp/kancolle/夜戦)的参考估计。敌对潜核对 [1622](https://en.kancollewiki.net/Destroyer_Ro-Class_Late_Model_Elite)、[1762](https://en.kancollewiki.net/Light_Carrier_Nu-Class_Elite) 及本地装备资料；[PT 小鬼群](https://en.kancollewiki.net/PT_Imp_Pack) 未列确切对潜值，不据下限反推。
- 金刚型参考发动率及榛名电探修正依据 [NGA 41784769](https://bbs.nga.cn/read.php?tid=41784769)与第 26 楼；大和三舰齐射按前两舰计算，保留参考性质。模型细节见 `src/domain/combat/special_attacks.js`。
- 舰载喷气航空依据[景云改：喷式强袭与钢耗](https://wikiwiki.jp/kancolle/噴式景雲改#JetAssault)、[橘花改](https://wikiwiki.jp/kancolle/橘花改)、[震电改三](https://wikiwiki.jp/kancolle/震電改三%28試製%20噴式震電%29)、[航空战](https://wikiwiki.jp/kancolle/航空戦#Airstrike)、[射击回避](https://wikiwiki.jp/kancolle/対空砲火#avoid_AAfire)和[战爆联合](https://wikiwiki.jp/kancolle/戦闘について#FAcutin)独立实现。另与 [noro6/kcTools 的模拟器](https://github.com/noro6/kcTools/blob/develop/js/simulator.js)核对阶段和取整顺序，不复制上游实现。公式、资料缺口和推荐策略边界见架构文档；不捆绑网页或上游应用。

喷式强袭图标 `data/icons/material/jet-assault.svg` 参考游戏喷气装备图标的斜俯视角，经内置 image_gen 重新绘制双发喷气机，再从透明剪影提取轮廓，并非直接提取游戏图标像素。参考素材的原有权利不因重绘而改变；原始生成图与处理记录保存在项目外，不进入发行包。

参考攻击力按已实现的固定条件计算，未扣敌甲，不等同最终伤害或胜率。资料不足的条件、系数及发动率保留“待确认”或“参考”标记。
