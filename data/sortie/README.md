# 常规海域数据

本目录提供 Fleet Advisor 1.1 的节点敌情、战斗属性、Boss 血条和地图资源。路线连接及分岐判断由 `../normal_routes/` 定义；敌编成或地图图片不能据此新增出口。

## 文件职责

| 路径 | 内容 |
| --- | --- |
| `encounters/<海域>.json` | 逐节点、阶段和编成模式的敌情，schemaVersion 2 |
| `enemy_catalog.json` | 敌舰 ID、舰种、属性、装备、搭载和制空 |
| `enemy_equipment.json` | 日文 Wiki 敌方装备表的属性、射程及分类，保留锚点、来源和原文哈希 |
| `adjudications.json` | 来源差异、待确认项与裁定结果 |
| `crosscheck_evidence.json` | 经逐条核对的中文 Wiki 敌编成制空值与阶段证据 |
| `maps/` | 地图坐标、图片资源索引和公共图集 |

每图保存来源地址、原文 SHA-256 和必要的定位字段。完整网页与抓取输入存项目外。来源与权利范围见 [THIRD_PARTY.md](../../THIRD_PARTY.md)。

敌方装备结构化数据可用 `python tools/data/build-enemy-equipment.py` 从项目外暂存的 Wiki 源码重新生成；脚本校验源码哈希和字段格式。Wiki 同名装备可能具有不同属性，使用锚点匹配；图标根据装备类别映射。敌空母属性表的第二个火力数字是单纵阵、同航战下的昼战炮击火力参考。

## 敌情结构

顶层字段包括 `area`、`source`、`operationName`、`gauges`、`sortieRequirement`、`remarksRaw`、`bossNodes`、`nodes` 及验证结果。

| 层级／字段 | 含义 |
| --- | --- |
| `source` | 页面、取得信息、原文与敌编成段落哈希、表头 |
| `gauges` | 阶段、原文、击破次数、Boss 点及其依据；`mechanism` 区分击破与到达 |
| `nodes.*.kind` | 水上战、对潜、夜战、航空战、空袭、资源、漩涡、无战斗、能动分歧或航空侦察 |
| `nodes.*.phases` | 默认 `base`，按资料区分 `beforeClear` / `afterClear` |
| `nodes.*.appearanceRates` | 节点级编成出现率；保留清图前后作用域、模式、比例与不确定性 |
| `patterns[].enemyShips` | 舰名、Wiki 目标、回填 API ID 和识别状态 |
| `patterns[].formation` / `formationStatus` | 原表阵形及直读／继承状态 |
| `patterns[].enemyAirPower` / `airSuperiority` / `airSupremacy` | 敌制空与空优、空确线；冲突保留来源值并登记 |
| `patterns[].rowRef` / `sameAsPattern` | 原表行号与模式复用关系 |
| `patterns[].hqLevelRange` / `availability` / `finalForm` | 等级区间、可用阶段和最终形态 |
| `patterns[].escortFleet.enemyShips` | 联合敌舰队的护卫成员 |
| `fuelFraction` / `ammoFraction` | 明确记载的消耗；未知为 `null`，不按零处理 |
| `effect` | 非战斗节点效果及原文 |

模式还可包含经验、制空注释、出现率和陆航半径。血条原文没有点位且全图仅有一个 Boss 时，可从 `bossNodes` 回填，并明确记录回填依据；多 Boss 不作猜测。

## 制空证据与复算

敌舰身份按海域、节点、阶段及完整有序的主队／护卫 ID 核对。普通舰队制空逐槽向下取整后相加；对基地航空队另计侦察机。没有制空栏不表示敌方制空为零。`airStatus: computed` 表示按已核对的编成计算，`airStatus: estimated` 和装备的 `slotCapacityEstimated` 表示参考模型。`stageUncertain` 表示观测未细分磨血与斩杀，不提供阶段出现概率。

核对 [KCNav](https://tsunkit.net/nav) 玩家上报时，`enemycomps` 的舰序、阵形和数量用于核实编成，不能把其计算的制空栏当成实测。核对参战数则按战斗去重、匹配敌舰及实际装备，排除喷式先行等前置损耗，比较普通航空战或基地第一波的 `api_stage1.api_e_count`。普通战斗的第一阶段残机减去 `api_stage2.api_e_count` 可约束未参加第二阶段的战斗机数。用制空状态反推时还需验证我方实搭载、机种、改修和熟练度范围。只保留匿名约束，不随包分发原始战报。

- 7-4 P 的 2061 首轮普通 62 架；含随伴侦察机的基地首波 65 架。第三槽推算 4 架。严格筛选的 63 条首波状态在本模型下约束对基地制空 137–140，扣除随伴 1 点后为 136–139。取 2059 分槽的两倍 `22/32/4/4` 作参考，不是唯一解。M 点复用同一旗舰。2062 是另一种编成，不能套用相同分槽。
- 5-6 X/Z 的 1971 总搭载按 87 架，1974 按 90 架。分槽参考[制空権シミュレータ](https://noro6.github.io/kc-web/)并与同编成逐槽复算核对。7-5 Q 的 1925 以及 1763、1764 的其他分槽方案仍缺乏判别证据，保留现值。

## 更新与验证

无需网络或游戏即可运行 `npm run audit:air`。它只读核对当前数据，列出估算与待复核项，遇到新增的数值、编成、观察记录或路线错误时以非零状态退出。更新资料前后各运行一次。下列生成命令则会写出文件，需先配置项目外来源目录。

```powershell
python tools/data/update-encounters.py 1-5 2-5 5-5 6-5 7-5
python tools/data/update-encounters.py 3-1 3-2
```

流水线在临时目录解析、回填敌舰 ID、交叉核对，再由 `tools/data/review-encounters.py` 校验原值并应用已审定的修订。整批通过检查后才写出结果。`--sync-ledger` 只把新差异登记为待裁定，不等于确认其正确。单舰修订由 `tools/data/build-enemy-catalog.py` 校验；变更分槽还需核对 `enemy_air_combat.json` 的装备签名。

数据必须满足以下检查：

1. 原表 `~` 按列继承，阵形和三列制空分别处理；标为继承的字段不能为空。
2. 分岐图节点与敌情双向核对；没有路线依据的敌情节点须登记差异。
3. 敌舰 ID 全部完成回填；歧义或未解析舰名不能作为有效输入。
4. 出现率挂在节点级并保留原文阶段，不由出现率推断模式归属。
5. 空优参考为敌制空的 1.5 倍向上取整，空确为 3 倍；冲突保留原值并登记，不静默覆盖。
6. 中文 Wiki 与日文 Wiki 的字段或编成差异逐项进入裁定表。
7. 原表有血条而解析结果为空时失败；击破型与到达型分别记录。

## 缺失值与来源冲突

交叉核对优先比较敌舰 API ID 序列。序列相同且双方共同记载的字段一致，才认定为字段一致；仅名称相同不能视为完整一致。字段、编成和结构差异分别保留双方依据。

`crosscheck_evidence.json` 保存经核对的原表制空值和阶段证据，另用 `airBasis: slots` 区分按完整舰序复算的修订值（例如 6-4 H）。来源快照的哈希对应原页面，不代表页面给出了修订后的数值。只有海域、节点和主队／护卫舰的完整有序 ID 都一致时才应用；已有字段与核对记录冲突时保持待确认。没有记录的阶段和制空不会仅凭舰船 ID 或类似编成推断。原始网页留在项目外，后续更新敌情时须同时复查这些记录。

没有记载的概率、等级边界和消耗填 `null`。带问号的原文保留在 raw；敌情统计不替代带路规则。`pending` 可留在资料台账中，但不能作为已确认事实。

维护时检查 `validation`、`coverageCheck`、`crossCheck` 和 `apiIdBackfill`，以 JSON 中的现行记录为准，不在文档重复维护疑点数量或修复清单。测试入口见[架构文档](../../docs/ARCHITECTURE.md#开发环境与验证)。
