<h1 align="center"><img src="docs/images/masthead.png" alt="舰队参谋 · Fleet Advisor"></h1>

<p align="center"><strong>简体中文</strong> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja-JP.md">日本語</a>｜<a href="#安装">安装</a> · <a href="docs/ARCHITECTURE.md">技术文档</a></p>

<h2></h2>

<p align="center">舰队参谋是《舰队收藏》的 poi 插件。<br>
它可以根据你持有的舰娘和装备，为你规划出击路线、推荐编成与配装，并通过战斗推演比较不同方案的道中损耗与目标点胜率。</p>

[![常规海域 3-2 キス島沖：1 轻巡、5 驱逐，全队高速＋，海图标出 C 点的两条分支及概率](docs/images/normal-map.jpg)](docs/images/normal-map.jpg)

<p align="center"><strong>示例：3-2 キス島沖</strong> / 1 轻巡 · 5 驱逐 / 高速＋</p>

## 安装

在 poi 插件管理中搜索 [poi-plugin-fleet-advisor](https://www.npmjs.com/package/poi-plugin-fleet-advisor)，点击安装即可。

## 路线规划

选定海域后，插件按舰种、速力、电探和索敌条件筛选路线。可以先固定想用的舰娘或装备，再让插件补全其余位置。

<table width="100%">
<tr><th width="50%">3-2 · 分支概率</th><th width="50%">6-5 · 陆航派遣</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/route-probability.png"><img width="100%" src="docs/images/route-probability.png" alt="3-2 高速＋编成在 C 点的两条分支"></a></td>
<td width="50%" align="center"><a href="docs/images/airstrike.webp"><img width="100%" src="docs/images/airstrike.webp" alt="第一航空队的两波攻击均投向 M 点"></a></td>
</tr>
<tr>
<td valign="top">C 点有 <strong>40%</strong> 的概率前往 E 点，<strong>60%</strong> 的概率经过 G 点燃料漩涡。两条路径在 F 点汇合，都通往 L 点。</td>
<td valign="top">青色为舰队航线，黄色为陆航航迹。一键补全先选舰队和路线，优先安排选中路线的陆航，再在后台补齐其他可用路线的战况。图中第一航空队两波集中攻击 M 点，道中风险较高时也会考虑分兵支援。</td>
</tr>
</table>

<table width="100%">
<tr><th width="50%">2-1 · 双目标空母流</th><th width="50%">2-4 · 开发资材周回</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/task-route.png"><img width="100%" src="docs/images/task-route.png" alt="2-1 双目标空母流，C → B → A"></a></td>
<td width="50%" align="center"><a href="docs/images/resource-route.png"><img width="100%" src="docs/images/resource-route.png" alt="2-4 从 B 点直达或经 C 点前往 G 点取得开发资材，再经 H 点前往 I 点"></a></td>
</tr>
<tr>
<td valign="top">同时接取击沉空母和补给舰的日常任务后，无需预选，任务栏会自动推荐 <strong>2-1 A 点</strong>。这里有 1 艘轻空母和 2 艘运输舰，两项目标可以一起推进。</td>
<td valign="top">从 B 点直达 G 点，或绕经 C 点的燃料漩涡，都能在 <strong>G 点</strong>取得开发资材。图中方案经 H 点前往 I 点，战斗后撤退。</td>
</tr>
</table>

## 战斗推演

<p align="center"><a href="docs/images/4-4.jpg"><img width="340" src="docs/images/4-4.jpg" alt="4-4 侧栏海图：从右侧出发，经 A、E、I 三个道中战斗点抵达 K 点"></a></p>

**4-4 推演示例**　沿 A → E → I → K 前进。每条路径模拟 **1,024 次**，必要时增至 **4,096 次**。模拟会将每战结束时的耐久、燃弹和剩余机数带入下一战，结果仅供参考。

<table width="100%">
<tr><th width="50%">逐舰大破率</th><th width="50%">逐点大破率</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/ship-risk.png"><img width="100%" src="docs/images/ship-risk.png" alt="道中大破撤退率 15.1%，夕立改二 5.3%，五十铃改二 5.0%"></a></td>
<td width="50%" align="center"><a href="docs/images/node-risk.png"><img width="100%" src="docs/images/node-risk.png" alt="A 点 3.0%、E 点 5.4%、I 点 7.5%、K 点 29.2%"></a></td>
</tr>
<tr>
<td valign="top">全部模拟出击中，舰队因道中大破撤退的比例为 <strong>15.1%</strong>。其中夕立改二最容易大破，可优先尝试换舰或调整配装。</td>
<td valign="top">按各点的抵达次数统计，道中最容易劝退的是 I 点，大破率为 <strong>7.5%</strong>。K 点是 Boss 点，战后大破不计入道中撤退。</td>
</tr>
</table>

战况预测按路线目标显示评价指标。偏航和道中撤退降低抵达率，抵达后 S 胜率和旗舰击沉率只统计进入目标战的样本。舰队状态变化导致预测失效时，战况区域会显示「点击按当前阵容重算」。点击卡片任意位置即可按当前草稿和所选路线重新模拟，保留舰娘、配装和基地派遣。

第五海域按战斗评分的 Boss 路线，先按无支援综合分从预设和自适应路线中合取前 16 个候选，再为尚未入围的每条路线补入最高分编成。入围候选中，只要有一队无支援抵达率低于 50%，就对全体模拟道中支援。只要有一队无支援抵达后 S 胜率低于 50%，就对全体模拟决战支援。两者可同时启用，统一复评后重排。战况预测在相应指标下显示追加支援的结果，战况等级按复评结果计算。

战力条以旗舰击沉为目标时，如果追加决战支援后抵达 Boss 的旗舰击沉率仍低于 50%，战况预测会在抵达率和旗舰击沉率下分别显示「刷闪后（士气>54）」。模拟将主队中出发士气不超过 54 的舰娘提升至 55，保留原支援条件，从出发开始重算。全员出发士气都达到 55 时跳过这项对照。该对照不改变推荐排名和战况等级。

标准炮击支援为三战舰、一航母、两驱逐，只有旗舰有闪。道中在每个适用战斗点独立判定，支援到达率约 66%。主队受损、抵达率、抵达后战果和主队消耗随之重算。决战支援仅改变 Boss 战的 S 胜率或旗舰击沉率。两种模拟都不计支援舰队的开销。

综合资源消耗只显示五档评级。所有海域按每次出击的平均折算总量取整，低于 250 为极低，250～499 为较低，500～899 为平衡，900～1499 为较高，1500 及以上为极高。

抵达率、S 胜率和旗舰击沉率以 20%、40%、60%、80% 为分界，从低到高依次显示为红、橙、灰、蓝、绿。资源消耗越低，颜色越偏向绿色。颜色和评级不影响推荐排序。

路线推荐和战况图标使用同一套评分。任务的编成要求和实际达成条件保持不变。

- **战斗**涵盖普通 Boss、击沉条、指定胜级或击沉敌舰的任务和练级。抵达率占 20%，抵达后 S 胜率占 60%，综合资源节约占 20%。未指定胜级任务时，战力条削血和斩杀阶段用抵达后旗舰击沉率替换 S 胜率。该条通关后恢复使用 S 胜率。
- **运输**在模拟结果中分别显示当前编成经过卸载点后的 S 胜和 A 胜运输量。A 胜取全队 S 胜运输量的 70%，向下取整。两项都显示完整运输量。评分仍按抵达后的期望运输量计算，已知剩余 TP 时只计实际需要的部分。秋刀鱼周回同样采用 20%、60%、20%，中间一项按各渔点抵达后的纯 A 胜和 S 胜分别估算渔获。
- **安全抵达和只需到达的解谜**按抵达率 80%、综合资源节约 20% 评分。5-6 完成运输后只需抵达 R 点。7-5 的解谜要求 M 点 S 胜，按战斗评分。
- **资源周回**看实际终点。6-3 航空侦察和 2-4 取材后在 I 点打完撤退按战斗评分，继续到 K 或 N 点结束按安全抵达评分。不同分支分别评分，再按分岐概率合并。

舰队会带着沿途战损和剩余燃弹进入 Boss 战。模拟分别抽取同航、反航、T 字有利和 T 字不利。若 T 字不利时的目标战果明显低于反航，推荐会尝试装上可用的彩云，在对应的 S 胜率或旗舰击沉率与综合分都提高时采用。

常规出击按实际耐久筛选舰娘，入选后统一按满耐久出发，沿途战损逐点累积。消耗包括舰队沿途燃弹、本次战损的修理燃料和钢材，以及高速修复材。每艘本次出击新达到中破或大破的舰按用一桶估算，撤退也计入。按远征 2 的参考净收益，**一桶折合 204 资源**。胜算较高时还会试换更省的战舰，手动固定的舰娘会保留。

## 战报与预测验证

战报是默认关闭的实验功能。在**设置 → 实验功能 → 战报与预测验证**中开启，关闭后停止记录但保留已有战报。开启后可从顶部的**战报**进入，按日期、海域、类型、战果或预测关联筛选。展开一条出击可查看舰队、装备、逐点战果和攻击明细。账号验证后即在本机被动记录，不需要开启 MCP。战后耐久为推算值。

**预测验证**只比较出击前显示的正式战况与匹配的完整出击。每次出击的胜率计入道中撤退和已知偏航；抵达后的胜率只看抵达目标的出击。战果筛选不影响验证统计。旧战报需确认全部属于当前账号后手动导入，按单场展示，不补造预测。

战报与其他缓存共用磁盘上限，**不按时间或数量过期**。空间不足时不删除旧战报；可到设置的缓存文件区域提高上限或清理其他缓存。清理战斗记录或全部缓存会永久删除本机所有账号的战报和关联预测，不影响原始 poi 战报。

## 装备调优

以同一艘**由良改二**为例。三个常规装备槽不变，换装后，卡片上的能力标签会显示这套配装能发动哪些攻击。

<table width="100%">
<tr><th width="50%">水上战 · 先制雷击与夜战连击</th><th width="50%">对潜战 · 先制对潜与协同</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/yura-surface.png"><img width="100%" src="docs/images/yura-surface.png" alt="由良改二搭载两门 15.2cm 连装炮和甲标的甲型"></a></td>
<td width="50%" align="center"><a href="docs/images/yura-asw.png"><img width="100%" src="docs/images/yura-asw.png" alt="由良改二搭载四式水听、三式爆雷投射机和二式爆雷"></a></td>
</tr>
<tr>
<td valign="top">甲标的用于先制雷击，两门主炮保留夜战连击。</td>
<td valign="top">水听、爆雷投射机和爆雷组成三件套。这艘由良满足先制对潜条件，同时获得对潜协同加成。</td>
</tr>
</table>

<table width="100%">
<tr><th width="50%">航空战 · 开幕航空攻击</th><th width="50%">对地攻击 · 登陆与火箭</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/yura-air.png"><img width="100%" src="docs/images/yura-air.png" alt="由良改二三槽分别搭载瑞云、瑞云 12 型和瑞云（六三四空）"></a></td>
<td width="50%" align="center"><a href="docs/images/yura-ground.png"><img width="100%" src="docs/images/yura-ground.png" alt="由良改二搭载战车大发、WG42 和特二式内火艇"></a></td>
</tr>
<tr>
<td valign="top">三个槽位都搭载瑞云系列水上轰炸机，参与开幕航空战。由良搭载量小，需留意沿途损耗。</td>
<td valign="top">用战车大发、WG42 和特二式内火艇对付陆上目标。具体加成取决于敌方设施类型。</td>
</tr>
</table>

## 远征

远征推荐会核对舰种、等级、运输桶数量和搭载舰数，并根据目标分配大发动艇。可以优先满足出航条件，也可以优先争取大成功。

<table width="100%">
<tr><th width="50%">远征 38 · 东京急行（贰）</th><th width="50%">每小时净收益</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/expedition-gear.png"><img width="100%" src="docs/images/expedition-gear.png" alt="初霜改二搭载两艘大发动艇和一个运输桶"></a></td>
<td width="50%" align="center"><a href="docs/images/expedition.jpg"><img width="100%" src="docs/images/expedition.jpg" alt="成功与大成功时扣除补给后的每小时净收益"></a></td>
</tr>
<tr>
<td valign="top">4 艘舰合计搭载 10 个运输桶。图中初霜改二分担 1 个运输桶，另配 2 艘大发动艇；全队装备收益加成为 <strong>20%</strong>。</td>
<td valign="top">扣除燃弹补给后，每小时燃料净收益为成功 <strong>+142.6</strong>、大成功 <strong>+229</strong>。可切换为单次收益，按远征时长比较方案。</td>
</tr>
</table>

## 演习

你可以指定优先培养的舰娘。舰队参谋会根据演习对手的编成推荐僚舰与配装，并估算胜率和可获得的经验。

<table width="100%">
<tr><th width="50%">旗舰与随伴经验</th><th width="50%">演习胜负预测</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/practice-training.png"><img width="100%" src="docs/images/practice-training.png" alt="飞龙改二任旗舰，预计经验 903～1,089，随伴 602～726"></a></td>
<td width="50%" align="center"><a href="docs/images/practice.jpg"><img width="100%" src="docs/images/practice.jpg" alt="预计 S 胜约 97%，A 胜约 3%，B 胜不足 1%"></a></td>
</tr>
<tr>
<td valign="top">图中以飞龙改二为旗舰，预计获得 <strong>903～1,089</strong> 经验，随伴舰为 602～726。</td>
<td valign="top">对手装备不可见，模拟采用参考配装。本例预计 S 胜率约为 <strong>97%</strong>。</td>
</tr>
</table>

## 任务 · 多编成预选

预选多项任务后，插件会推荐一支同时满足各项编成要求的舰队，并规划合适的路线。

<table width="100%">
<tr><th width="50%">2-3 · 双任务预选示例</th><th width="50%">推荐编成 · 第一舰队</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/tasks.png"><img width="100%" src="docs/images/tasks.png" alt="B103 旗艦「由良」、抜錨！和 Bq9 空母戦力の投入による兵站線戦闘哨戒，2-3 水母轻航流"></a></td>
<td width="50%" align="center"><a href="docs/images/quest-fleet.png"><img width="100%" src="docs/images/quest-fleet.png" alt="按推荐顺序为由良改二、三隈改二特、隼鹰改二、夕立改二、初月改二、村雨改二"></a></td>
</tr>
<tr>
<td valign="top"><strong>B103</strong> 要求由良改二担任第一舰队旗舰，并从指定舰中选 2 艘随伴；<strong>Bq9</strong> 要求至少编入 1 艘空母。</td>
<td valign="top">插件选了<strong>夕立改二、村雨改二</strong>作为指定随伴，由<strong>隼鹰改二</strong>满足空母要求，再补入三隈改二特和初月改二。</td>
</tr>
</table>

两项任务均已在游戏中接取时，一次 Boss S 胜即可同时完成各自的 **2-3 目标**。预选不会代为接取任务。

## 资料范围与限时活动

目前支持常规海域。限时活动海域（E 图）尚未开放，相关支持已列入开发计划。活动开放后，我们会第一时间跟进适配。

舰娘与装备库存来自 poi，内置资料分项更新。

<table width="100%">
<tr><th width="190">类别</th><th width="490">收录内容</th><th width="250">核对或采集日期</th></tr>
<tr><td>常规海域</td><td>路线与编成预设<br>北方、中部、南西海域部分编成补充</td><td align="center">2026-10-29<br>2026-12-29</td></tr>
<tr><td>敌情</td><td>按海域、攻略阶段核对敌方编成</td><td align="center">2026-12-15</td></tr>
<tr><td>基地航空队</td><td>派遣与航空战资料</td><td align="center">2026-11-04</td></tr>
<tr><td>装备加成</td><td>对潜加成<br>战斗加成</td><td align="center">2026-10-14<br>2026-10-16</td></tr>
<tr><td>任务</td><td>编成条件<br>任务目标表</td><td align="center">2026-10-22<br>2026-12-17</td></tr>
<tr><td>远征</td><td>远征报酬与资源收益</td><td align="center">2026-10-21</td></tr>
</table>

**限时活动**　限时任务随游戏开放情况更新。「秋刀鱼活动界面」默认关闭。在设置中开启后，可查看渔点、参考出鱼率、本机渔获记录，以及 1-5、1-4、3-3 的专用周回路线。活动开放时间以游戏为准。[资料来源](docs/DATA_SOURCES.md)

## 高级功能

**本机只读 MCP**　可让支持 MCP 的 AI 助手查询库存、任务与战报，评估编成或比较常规路线。例如：“用我现有的装备，能否让这支舰队达到高速＋，同时保留先制雷击？” [接口文档](docs/MCP_API.md)

**开发测试**　设置中的「自动操作」是默认关闭的实验功能，仅供开发人员测试插件运行，禁止用于实际游戏操作。

<h2></h2>

<p align="center"><a href="https://github.com/virgosnow/poi-plugin-fleet-advisor/issues">问题反馈</a> · <a href="LICENSE">MIT 许可</a> · <a href="THIRD_PARTY.md">第三方声明</a></p>
