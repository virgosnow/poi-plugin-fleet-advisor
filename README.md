# 舰队参谋 / Fleet Advisor

简体中文 | [繁體中文](README.zh-TW.md) | [日本語](README.ja-JP.md)

<img src="https://raw.githubusercontent.com/virgosnow/poi-plugin-fleet-advisor/main/docs/images/fleet-advisor-icon.png" alt="舰队参谋图标" width="128">

**舰队参谋**是 poi 的编成与配装助手。它根据你实际拥有的舰娘和装备，为出击、远征和演习推荐方案。你可以先固定想带的舰娘和装备，再用「一键补全」搭配其余舰位。

| 页面 | 可以做什么 |
| --- | --- |
| 当前舰队 | 查看舰娘状态、装备和任务进度，从相关任务跳转到对应海域或远征。 |
| 常规海域 | 比较各条路线的编成与配装，核对带路、制空和索敌，展开战况预测查看沿途各点的战损和大破率。 |
| 远征 | 核对出航条件，在「成功即可」与「优先大成功」之间切换，比较大成功概率和扣除燃弹补给后的净收益。 |
| 演习 | 指定想练级的舰娘，针对对手搭配队友和装备，比较预期战果、经验与消耗。 |

## 快速上手

在 poi 的插件管理中搜索、安装并启用 [`poi-plugin-fleet-advisor`](https://www.npmjs.com/package/poi-plugin-fleet-advisor)。载入游戏数据后，打开「舰队参谋」。

### 6-5 哪条路线更适合你的舰队？

1. 在「常规海域」选择 6-5。可以从空白草稿开始，也可以导入现有舰队，先看看它能走哪些路线。
2. 按需勾选相关任务，点击「一键补全」。插件会同时规划舰队配装、基地航空队的飞机和派遣目标。
3. 比较下路、下转上和上路的制空与战损。相似编成只占一个路线选项。例如，下路的大船和航战编成会在后台比较，列表只显示本轮选出的编成。
4. 展开「战况预测」查看道中风险。预选了可评估的 A 胜或 S 胜任务时，推荐优先比较每次出击取得所需战果的机会，包括偏航和道中撤退。手选路线仍然优先；若没有可用的预设，插件会尝试一条自适应方案。

**一键补全只更新草稿。** 切换海域会清空草稿，建议先选海域再编辑。

## 界面预览

截图使用简体中文界面，演习对手的提督名已替换为示例名称。

![常规海域：路线、舰队与配装](https://raw.githubusercontent.com/virgosnow/poi-plugin-fleet-advisor/main/docs/images/normal-map.jpg)

<details>
<summary>查看远征与演习界面</summary>

![远征：出航条件、成功概率与收益](https://raw.githubusercontent.com/virgosnow/poi-plugin-fleet-advisor/main/docs/images/expedition.jpg)

![演习：对手、战况预测与推荐编成](https://raw.githubusercontent.com/virgosnow/poi-plugin-fleet-advisor/main/docs/images/practice.jpg)

</details>

## 怎样看预测

- **抵达概率**只考虑路线分歧。即使显示 100%，舰队也可能因道中大破而撤退。
- **战况预测**用于比较方案，不能当作实战胜率。演习对手的装备不可见，预测采用参考配装。
- **「待确认」**表示资料不足。推荐不保证最优，任务进度以游戏内显示为准。

<details>
<summary>更多设置与功能</summary>

- 支持简体中文、繁體中文和日本語。可分别设置出击、远征和演习的舰娘筛选与装备借用范围。远征中的舰娘和基地航空队不能借出装备。
- 在 6-4、6-5 和 7-4 可以调整基地航空队的飞机、行动方式和目标点。转场需要时间，补给会消耗资源。
- 南方海域支援远征（33、34）可比较不同支援方式的效果和基础到达率。
- 开启秋刀鱼活动后，可在海域图上查看渔点、参考出鱼率和近期渔获。打捞推荐会兼顾带路、渔具和战斗能力。
- 清理游戏数据缓存会删除本地任务进度记录。
- 在设置中启用 MCP 后，同一台电脑上的 AI 工具可通过 [MCP 接口](docs/MCP_API.md) 只读查询、评估和推荐方案。
- 仅在 MCP 开启且游戏会话已验证时，插件才在内存中保留最近 5,000 条出击和演习事件摘要，供 AI 按需查询。摘要不含原始数据，不主动推送，重新登录或重启后清空。时间指 poi 观察到事件的时刻，不是动画播放时间；战损由 poi 模拟。

</details>

自动操作默认关闭，启用可能带来账号风险。

## 文档与反馈

[架构与维护](docs/ARCHITECTURE.md) · [数据来源与同步](docs/DATA_SOURCES.md) · [MCP API](docs/MCP_API.md) · [问题反馈与建议](https://github.com/virgosnow/poi-plugin-fleet-advisor/issues)

[virgosnow](https://github.com/virgosnow) · [MIT License](LICENSE) · [第三方声明](THIRD_PARTY.md)
