<h1 align="center"><img src="docs/images/zh-TW/masthead.png" alt="艦隊參謀 · Fleet Advisor"></h1>

<p align="center"><a href="README.md">简体中文</a> · <strong>繁體中文</strong> · <a href="README.ja-JP.md">日本語</a>｜<a href="#安裝">安裝</a> · <a href="docs/ARCHITECTURE.md">技術文件</a></p>

<h2></h2>

<p align="center">艦隊參謀是《艦隊收藏》的 poi 外掛。<br>
它可以依據你持有的艦娘與裝備，為你規劃出擊路線、推薦編成與配裝，並透過戰鬥模擬比較不同方案的道中損耗與目標點勝率。</p>

[![常規海域 3-2 キス島沖：1 輕巡、5 驅逐，全隊高速＋，海圖標出 C 點的兩條分歧路線與機率](docs/images/zh-TW/normal-map.jpg)](docs/images/zh-TW/normal-map.jpg)

<p align="center"><strong>範例：3-2 キス島沖</strong> / 1 輕巡 · 5 驅逐 / 高速＋</p>

## 安裝

在 poi 的外掛管理中搜尋 [poi-plugin-fleet-advisor](https://www.npmjs.com/package/poi-plugin-fleet-advisor)，點選「安裝」即可。

## 路線規劃

選定海域後，外掛會依艦種、速力、電探與索敵條件篩選路線。也能先指定想用的艦娘或裝備，再由外掛補齊其餘位置。

<table width="100%">
<tr><th width="50%">3-2 · 分歧機率</th><th width="50%">6-5 · 陸航派遣</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/zh-TW/route-probability.png"><img width="100%" src="docs/images/zh-TW/route-probability.png" alt="3-2 高速＋編成在 C 點的兩條分歧路線"></a></td>
<td width="50%" align="center"><a href="docs/images/zh-TW/airstrike.webp"><img width="100%" src="docs/images/zh-TW/airstrike.webp" alt="第一航空隊的兩波攻擊都集中在 M 點"></a></td>
</tr>
<tr>
<td valign="top">從 C 點出發，有 <strong>40%</strong> 的機率前往 E 點，<strong>60%</strong> 的機率經過 G 點的燃料漩渦。兩條路線在 F 點會合，都通往 L 點。</td>
<td valign="top">青色為艦隊航線，黃色為陸航航跡。圖中第一航空隊兩波都集中攻擊 M 點，也能比較分兵支援道中的方案。</td>
</tr>
</table>

<table width="100%">
<tr><th width="50%">2-1 · 雙目標空母流</th><th width="50%">2-4 · 開發資材周回</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/zh-TW/task-route.png"><img width="100%" src="docs/images/zh-TW/task-route.png" alt="2-1 雙目標空母流，C → B → A"></a></td>
<td width="50%" align="center"><a href="docs/images/zh-TW/resource-route.png"><img width="100%" src="docs/images/zh-TW/resource-route.png" alt="2-4 從 B 點直達或經 C 點前往 G 點取得開發資材，再經 H 點前往 I 點"></a></td>
</tr>
<tr>
<td valign="top">同時接取擊沉空母與補給艦的每日任務後，不必預選，任務欄會自動推薦 <strong>2-1 A 點</strong>。這裡有 1 艘輕空母與 2 艘運輸艦，可同時累計兩項任務的進度。</td>
<td valign="top">從 B 點出發，無論直達或經過 C 點的燃料漩渦，都能在 <strong>G 點</strong>取得開發資材。圖中編成再經 H 點前往 I 點，戰鬥後撤退。</td>
</tr>
</table>

## 戰鬥推演

<p align="center"><a href="docs/images/zh-TW/4-4.jpg"><img width="340" src="docs/images/zh-TW/4-4.jpg" alt="4-4 側欄海圖：從右側出發，經 A、E、I 三個道中戰鬥點抵達 K 點"></a></p>

**4-4 模擬範例**　沿 A → E → I → K 前進。每條路徑模擬 **1,024 次**，必要時增加至 **4,096 次**。每場戰鬥後的耐久、燃彈與剩餘機數會帶入下一戰，模擬結果僅供參考。

<table width="100%">
<tr><th width="50%">各艦大破機率</th><th width="50%">各點大破機率</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/zh-TW/ship-risk.png"><img width="100%" src="docs/images/zh-TW/ship-risk.png" alt="道中大破撤退率 15.1%，夕立改二 5.3%，五十鈴改二 5.0%"></a></td>
<td width="50%" align="center"><a href="docs/images/zh-TW/node-risk.png"><img width="100%" src="docs/images/zh-TW/node-risk.png" alt="A 點 3.0%、E 點 5.4%、I 點 7.5%、K 點 29.2%"></a></td>
</tr>
<tr>
<td valign="top">以全部模擬出擊次數計算，艦隊因道中大破撤退的比例為 <strong>15.1%</strong>。夕立改二的大破機率最高，可優先嘗試換艦或調整配裝。</td>
<td valign="top">以抵達該點的次數計算，I 點的道中大破機率最高，為 <strong>7.5%</strong>。K 點是王點，戰後大破不計入道中撤退。</td>
</tr>
</table>

預設優先推薦戰力較強的方案。若預選的任務要求 A 勝以上或 S 勝，且可評估達成條件，則優先比較**每趟出擊達標的機率**，偏航與道中撤退也計入總出擊次數。

## 戰報與預測驗證

戰報是預設關閉的實驗功能。在**設定 → 實驗功能 → 戰報與預測驗證**中開啟，關閉後停止記錄但保留既有戰報。開啟後可從頂端的**戰報**進入，依日期、海域、類型、戰果或預測關聯篩選。展開出擊可查看艦隊、裝備、逐點戰果和攻擊明細。帳號驗證後即在本機被動記錄，不需開啟 MCP。戰後耐久為推算值。

**預測驗證**只比較出擊前顯示的正式戰況與相符的完整出擊。每趟出擊的勝率計入道中撤退及已知偏航；抵達後的勝率只看抵達目標的出擊。戰果篩選不影響驗證統計。舊戰報須確認全部屬於目前帳號後手動匯入，按單場顯示，不補造預測。

戰報與其他快取共用磁碟上限，**不因時間或數量過期**。空間不足時不刪除舊戰報，可在設定提高上限或清除其他快取。清除戰鬥紀錄或全部快取會永久刪除本機所有帳號的戰報與關聯預測，不影響原始 poi 戰報。

## 配裝最佳化

以同一艘**由良改二**為例。三個一般裝備欄不變，換裝後，艦娘卡片上的能力標籤會顯示這套配裝能發動哪些攻擊。

<table width="100%">
<tr><th width="50%">水上戰 · 先制雷擊與夜戰連擊</th><th width="50%">對潛戰 · 先制對潛與協同</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/zh-TW/yura-surface.png"><img width="100%" src="docs/images/zh-TW/yura-surface.png" alt="由良改二搭載兩門 15.2cm 連裝砲和甲標的甲型"></a></td>
<td width="50%" align="center"><a href="docs/images/zh-TW/yura-asw.png"><img width="100%" src="docs/images/zh-TW/yura-asw.png" alt="由良改二搭載四式水聽、三式爆雷投射機和二式爆雷"></a></td>
</tr>
<tr>
<td valign="top">甲標的用於先制雷擊，兩門主砲則保留夜戰連擊。</td>
<td valign="top">水聽、爆雷投射機與爆雷組成三件套。這艘由良符合先制對潛條件，也能獲得對潛協同加成。</td>
</tr>
</table>

<table width="100%">
<tr><th width="50%">航空戰 · 開幕航空攻擊</th><th width="50%">對地攻擊 · 登陸與火箭</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/zh-TW/yura-air.png"><img width="100%" src="docs/images/zh-TW/yura-air.png" alt="由良改二三格分別搭載瑞雲、瑞雲 12 型與瑞雲（六三四空）"></a></td>
<td width="50%" align="center"><a href="docs/images/zh-TW/yura-ground.png"><img width="100%" src="docs/images/zh-TW/yura-ground.png" alt="由良改二搭載戰車大發、WG42 與特二式內火艇"></a></td>
</tr>
<tr>
<td valign="top">三格都搭載瑞雲系列水上轟炸機，參與開幕航空戰。由良搭載量小，須留意沿途損耗。</td>
<td valign="top">以戰車大發、WG42 與特二式內火艇對付陸上目標。實際加成依敵方設施類型而異。</td>
</tr>
</table>

## 遠征

遠征推薦會核對艦種、等級、運輸桶數量與搭載艦數，並依目標分配大發動艇。可選擇優先滿足出航條件，或優先爭取大成功。

<table width="100%">
<tr><th width="50%">遠征 38 · 東京急行（貳）</th><th width="50%">每小時淨收益</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/zh-TW/expedition-gear.png"><img width="100%" src="docs/images/zh-TW/expedition-gear.png" alt="初霜改二搭載兩艘大發動艇和一個運輸桶"></a></td>
<td width="50%" align="center"><a href="docs/images/zh-TW/expedition.jpg"><img width="100%" src="docs/images/zh-TW/expedition.jpg" alt="成功與大成功時扣除補給後的每小時淨收益"></a></td>
</tr>
<tr>
<td valign="top">4 艘艦合計搭載 10 個運輸桶。圖中初霜改二分擔 1 個運輸桶，另配 2 艘大發動艇；全隊裝備收益加成為 <strong>20%</strong>。</td>
<td valign="top">扣除燃彈補給後，每小時燃料淨收益為成功 <strong>+142.6</strong>、大成功 <strong>+229</strong>。也能切換為單次收益，依遠征時間比較方案。</td>
</tr>
</table>

## 演習

你可以指定優先培養的艦娘。艦隊參謀會依演習對手的編成推薦僚艦與配裝，並預估勝率和可獲得的經驗值。

<table width="100%">
<tr><th width="50%">旗艦與僚艦經驗值</th><th width="50%">演習勝負預測</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/zh-TW/practice-training.png"><img width="100%" src="docs/images/zh-TW/practice-training.png" alt="飛龍改二擔任旗艦，預估經驗值 903～1,089，僚艦 602～726"></a></td>
<td width="50%" align="center"><a href="docs/images/zh-TW/practice.jpg"><img width="100%" src="docs/images/zh-TW/practice.jpg" alt="預估 S 勝約 97%，A 勝約 3%，B 勝不到 1%"></a></td>
</tr>
<tr>
<td valign="top">圖中以飛龍改二為旗艦，預估獲得 <strong>903～1,089</strong> 經驗值，僚艦為 602～726。</td>
<td valign="top">對手裝備不公開，模擬採用假設配裝。本例預估 S 勝機率約為 <strong>97%</strong>。</td>
</tr>
</table>

## 任務 · 多項編成條件預選

預選多項任務後，外掛會推薦一支同時符合各項編成條件的艦隊，並規劃合適的路線。

<table width="100%">
<tr><th width="50%">2-3 · 雙任務預選範例</th><th width="50%">推薦編成 · 第一艦隊</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/zh-TW/tasks.png"><img width="100%" src="docs/images/zh-TW/tasks.png" alt="B103 旗艦「由良」、抜錨！與 Bq9 空母戦力の投入による兵站線戦闘哨戒，2-3 水母輕航流"></a></td>
<td width="50%" align="center"><a href="docs/images/zh-TW/quest-fleet.png"><img width="100%" src="docs/images/zh-TW/quest-fleet.png" alt="推薦順序為由良改二、三隈改二特、隼鷹改二、夕立改二、初月改二、村雨改二"></a></td>
</tr>
<tr>
<td valign="top"><strong>B103</strong> 要求由良改二擔任第一艦隊旗艦，並從指定艦中選 2 艘隨伴；<strong>Bq9</strong> 要求至少編入 1 艘空母。</td>
<td valign="top">外掛選用<strong>夕立改二、村雨改二</strong>作為指定僚艦，以<strong>隼鷹改二</strong>滿足空母條件，再補入三隈改二特與初月改二。</td>
</tr>
</table>

兩項任務都已在遊戲中接取時，一次王點 S 勝就能同時達成各自的 **2-3 目標**。預選不會代為接取任務。

## 資料範圍與期間限定活動

目前支援常規海域。期間限定海域（E 圖）尚未開放，相關功能已納入開發計畫。活動開放後，我們會第一時間跟進支援。

艦娘與裝備庫存來自 poi，內建資料分項更新。

<table width="100%">
<tr><th width="190">類別</th><th width="490">收錄內容</th><th width="250">核對或蒐集日期</th></tr>
<tr><td>常規海域</td><td>路線與編成預設</td><td align="center">2026-10-29</td></tr>
<tr><td>敵情</td><td>依海域、攻略階段核對敵方編成</td><td align="center">2026-12-15</td></tr>
<tr><td>基地航空隊</td><td>派遣與航空戰資料</td><td align="center">2026-11-04</td></tr>
<tr><td>裝備加成</td><td>對潛加成<br>戰鬥加成</td><td align="center">2026-10-14<br>2026-10-16</td></tr>
<tr><td>任務</td><td>編成條件<br>任務目標表</td><td align="center">2026-10-22<br>2026-12-17</td></tr>
<tr><td>遠征</td><td>遠征報酬與資源收益</td><td align="center">2026-10-21</td></tr>
</table>

**期間限定活動**　收錄 2026 年聖誕節的 4 項出擊任務，以及南瓜祭、秋月型演習和秋刀魚祭的部分任務。「秋刀魚活動介面」預設關閉。在設定中開啟後，可查看漁點、參考掉落率與本機漁獲紀錄，並提供 1-5、1-4、3-3 專用周回路線。活動開放時間以遊戲為準。[資料來源](docs/DATA_SOURCES.md)

## 進階功能

**本機唯讀 MCP**　可讓支援 MCP 的 AI 助理查詢庫存、任務與戰報，評估編成或比較常規路線。例如：「用我現有的裝備，能否讓這支艦隊達到高速＋，同時保留先制雷擊？」[介面文件](docs/MCP_API.md)

**開發測試**　設定中的「自動操作」是預設關閉的實驗功能，僅供開發人員測試外掛運作，禁止用於實際遊戲操作。

<h2></h2>

<p align="center"><a href="https://github.com/virgosnow/poi-plugin-fleet-advisor/issues">問題回報</a> · <a href="LICENSE">MIT 授權</a> · <a href="THIRD_PARTY.md">第三方聲明</a></p>
