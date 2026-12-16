# 艦隊參謀 / Fleet Advisor

[简体中文](README.md) | 繁體中文 | [日本語](README.ja-JP.md)

<img src="https://raw.githubusercontent.com/virgosnow/poi-plugin-fleet-advisor/main/docs/images/fleet-advisor-icon.png" alt="艦隊參謀圖示" width="128">

**艦隊參謀**是 poi 的編成與配裝助手。它根據你實際擁有的艦娘和裝備，為出擊、遠征和演習推薦方案。你可以先固定想帶的艦娘和裝備，再用「一鍵補全」搭配其餘艦位。

| 頁面 | 可以做什麼 |
| --- | --- |
| 目前艦隊 | 查看艦娘狀態、裝備和任務進度，從相關任務前往對應海域或遠征。 |
| 常規海域 | 比較各條路線的編成與配裝，確認帶路、制空和索敵，展開戰況預測查看沿途各點的戰損和大破率。 |
| 遠征 | 確認出航條件，在「成功即可」與「優先大成功」之間切換，比較大成功機率和扣除燃彈補給後的淨收益。 |
| 演習 | 指定想練等的艦娘，針對對手搭配隊友和裝備，比較預期戰果、經驗值與消耗。 |

## 快速上手

在 poi 的外掛管理中搜尋、安裝並啟用 [`poi-plugin-fleet-advisor`](https://www.npmjs.com/package/poi-plugin-fleet-advisor)。載入遊戲資料後，開啟「艦隊參謀」。

### 6-5 哪條路線更適合你的艦隊？

1. 在「常規海域」選擇 6-5。可以從空白草稿開始，也可以匯入現有艦隊，先看看能走哪些路線。
2. 視需要勾選相關任務，點選「一鍵補全」。外掛會一併規劃艦隊配裝、基地航空隊的飛機和派遣目標。
3. 切換推薦路線，比較沿途的制空和戰損。展開「戰況預測」，看看哪一戰最容易大破，再比較各方案在 Boss 點的表現。

**一鍵補全只會更新草稿。** 切換海域會清空草稿，建議先選海域再編輯。

## 介面預覽

截圖使用繁體中文介面，演習對手的提督名已替換為示例名稱。

![常規海域：路線、艦隊與配裝](https://raw.githubusercontent.com/virgosnow/poi-plugin-fleet-advisor/main/docs/images/zh-TW/normal-map.jpg)

<details>
<summary>查看遠征與演習介面</summary>

![遠征：出航條件、成功機率與收益](https://raw.githubusercontent.com/virgosnow/poi-plugin-fleet-advisor/main/docs/images/zh-TW/expedition.jpg)

![演習：對手、戰況預測與推薦編成](https://raw.githubusercontent.com/virgosnow/poi-plugin-fleet-advisor/main/docs/images/zh-TW/practice.jpg)

</details>

## 如何解讀預測

- **抵達機率**只考慮路線分歧。即使顯示 100%，艦隊也可能因道中大破而撤退。
- **戰況預測**可用來比較方案，無法直接當作實戰勝率。演習對手的裝備不可見，預測採用參考配裝。
- **「待確認」**表示資料不足。推薦不保證是最佳方案，任務進度以遊戲內顯示為準。

<details>
<summary>更多設定與功能</summary>

- 支援簡體中文、繁體中文和日文。可分別設定出擊、遠征和演習的艦娘篩選與裝備借用範圍。遠征中的艦娘和基地航空隊無法借出裝備。
- 在 6-4、6-5 和 7-4 可以調整基地航空隊的飛機、行動方式和目標點。轉場需要時間，補給會消耗資源。
- 南方海域支援遠征（33、34）可比較不同支援方式的效果和基礎抵達率。
- 開啟秋刀魚活動後，可在海域圖上查看漁點、參考出魚率和近期漁獲。捕撈推薦會兼顧帶路、漁具和戰鬥能力。
- 清除遊戲資料快取會刪除本機任務進度紀錄。
- 在設定中啟用 MCP 後，同一台電腦上的 AI 工具可透過 [MCP 介面](docs/MCP_API.md) 唯讀查詢、評估和推薦方案。
- 僅在 MCP 開啟且遊戲工作階段已驗證時，外掛才在記憶體中保留最近 5,000 筆出擊和演習事件摘要，供 AI 按需查詢。摘要不含原始資料，不主動推送，重新登入或重新啟動後清空。時間指 poi 觀察到事件的時刻，不是動畫播放時間；戰損由 poi 模擬。

</details>

自動操作預設關閉，啟用可能帶來帳號風險。

## 文件與回饋

[架構與維護](docs/ARCHITECTURE.md) · [資料來源與同步](docs/DATA_SOURCES.md) · [MCP API](docs/MCP_API.md) · [問題回報與建議](https://github.com/virgosnow/poi-plugin-fleet-advisor/issues)

[virgosnow](https://github.com/virgosnow) · [MIT License](LICENSE) · [第三方聲明](THIRD_PARTY.md)
