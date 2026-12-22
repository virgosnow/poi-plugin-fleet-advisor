<h1 align="center"><img src="docs/images/ja-JP/masthead.png" alt="艦隊参謀 · Fleet Advisor"></h1>

<p align="center"><a href="README.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <strong>日本語</strong>｜<a href="#インストール">導入</a> · <a href="docs/ARCHITECTURE.md">技術資料</a></p>

<h2></h2>

<p align="center">艦隊参謀は『艦これ』用の poi プラグインです。<br>
手持ちの艦娘と装備をもとに編成を提案し、道中の消耗や目標マスでの勝率を編成ごとに比較できます。</p>

[![通常海域 3-2 キス島沖。軽巡1隻、駆逐艦5隻を高速＋で統一。海域マップには C マスからの分岐確率を表示](docs/images/ja-JP/normal-map.jpg)](docs/images/ja-JP/normal-map.jpg)

<p align="center"><strong>編成例：3-2 キス島沖</strong> / 軽巡1・駆逐5 / 高速＋統一</p>

## インストール

poi のプラグイン管理で [poi-plugin-fleet-advisor](https://www.npmjs.com/package/poi-plugin-fleet-advisor) を検索し、「インストール」をクリックします。

## ルート選択

艦種・速力・電探搭載艦数・索敵値などの分岐条件からルートを絞り込みます。使いたい艦娘や装備を先に指定して、残りの枠だけを補うこともできます。

<table width="100%">
<tr><th width="50%">3-2 · 分岐確率</th><th width="50%">6-5 · 基地航空隊</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/ja-JP/route-probability.png"><img width="100%" src="docs/images/ja-JP/route-probability.png" alt="3-2 高速＋統一編成の C マス分岐"></a></td>
<td width="50%" align="center"><a href="docs/images/ja-JP/airstrike.webp"><img width="100%" src="docs/images/ja-JP/airstrike.webp" alt="第一航空隊が M マスを2回攻撃する様子"></a></td>
</tr>
<tr>
<td valign="top">この編成では C マスから <strong>40%</strong> で E マスへ、<strong>60%</strong> で燃料うずしおの G マスへ進みます。どちらも F マスで合流し、ボスの L マスへ向かいます。</td>
<td valign="top">水色は艦隊の進路、黄色は基地航空隊の飛行経路です。図のように第一航空隊を M マスに集中させる案と、道中に振り分ける案を比較できます。</td>
</tr>
</table>

<table width="100%">
<tr><th width="50%">2-1 · 空母・輸送艦狩り</th><th width="50%">2-4 · 開発資材集め</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/ja-JP/task-route.png"><img width="100%" src="docs/images/ja-JP/task-route.png" alt="2-1 の空母編成で C → B → A と進むルート"></a></td>
<td width="50%" align="center"><a href="docs/images/ja-JP/resource-route.png"><img width="100%" src="docs/images/ja-JP/resource-route.png" alt="2-4 で B から直接または C 経由で G に進み、開発資材を回収して H → I へ"></a></td>
</tr>
<tr>
<td valign="top">空母と補給艦の撃沈任務を同時に遂行中なら、事前選択なしで<strong>2-1 の A マス</strong>を自動で提案します。軽空母1隻と輸送艦2隻が出現し、両方の任務を進められます。</td>
<td valign="top">B から直行しても、燃料うずしおの C を経由しても、<strong>G マス</strong>で開発資材を回収できます。図の例では H を経て I マスで戦闘後に撤退します。</td>
</tr>
</table>

## 戦闘シミュレーション

<p align="center"><a href="docs/images/ja-JP/4-4.jpg"><img width="340" src="docs/images/ja-JP/4-4.jpg" alt="4-4 の海域プレビュー。右から出撃し、道中の A・E・I マスを経てボスの K マスへ"></a></p>

**4-4 のシミュレーション例**　ルートは A → E → I → K。経路ごとに **1,024 回**、必要に応じて最大 **4,096 回** シミュレートします。耐久、燃料・弾薬、残機数は次の戦闘に引き継ぎます。予測値はあくまで目安です。

<table width="100%">
<tr><th width="50%">艦娘別の道中大破率</th><th width="50%">マス別の大破率</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/ja-JP/ship-risk.png"><img width="100%" src="docs/images/ja-JP/ship-risk.png" alt="道中大破撤退率 15.1%、夕立改二 5.3%、五十鈴改二 5.0%"></a></td>
<td width="50%" align="center"><a href="docs/images/ja-JP/node-risk.png"><img width="100%" src="docs/images/ja-JP/node-risk.png" alt="A マス 3.0%、E マス 5.4%、I マス 7.5%、K マス 29.2%"></a></td>
</tr>
<tr>
<td valign="top">全出撃のうち、道中大破撤退は <strong>15.1%</strong>。この例では夕立改二の大破率が最も高く、装備や編成を見直す際の目安になります。</td>
<td valign="top">各マスの到達回数を分母にすると、道中で最も大破率が高いのは I マスの <strong>7.5%</strong> です。ボスの K マスでの大破は道中撤退に含みません。</td>
</tr>
</table>

通常は戦力の高い編成を優先します。A 勝利以上や S 勝利が条件の対応任務を選ぶと、ルート逸れや道中撤退も含めた**出撃1回あたりの条件達成率**を優先します。

## 戦闘記録と予測検証

戦闘記録は初期設定では無効です。**設定 → 実験機能 → 戦闘記録と予測検証** で有効にしてください。無効に戻しても過去の記録は残ります。上部の**戦闘記録**では日付・海域・種別・戦果・予測との照合で絞り込み、各出撃の艦隊、装備、マス別の戦果や攻撃明細を確認できます。アカウント確認後、MCP の設定に関係なく端末内に記録します。戦闘後の耐久は推定値です。

**予測の検証**では、出撃前に表示された正式な予測と条件が一致する完全な出撃だけを比較します。出撃あたりの勝率は道中撤退と既知のルート逸れを含み、到達時の勝率は目標に到達した出撃だけが対象です。戦果の絞り込みは検証に影響しません。過去の poi 記録はすべて現在のアカウントのものと確認できた場合のみ手動で取り込んでください。マス単位で表示し、検証には含めません。

他のキャッシュと容量上限を共有し、**経過日数や件数では削除しません**。容量不足時は古い戦闘記録を残し、新規保存を停止します。設定で上限を増やすか、他のキャッシュを削除してください。戦闘記録または全キャッシュを削除すると、この端末の全アカウントの戦闘記録と予測が消去されます。元の poi 記録は変更しません。

## 装備の調整と能力ラベル

同じ**由良改二**の通常スロット3枠を使った装備例です。装備を入れ替えると、発動できる攻撃に応じて艦娘カードのラベルも変わります。

<table width="100%">
<tr><th width="50%">水上戦 · 開幕雷撃と夜戦連撃</th><th width="50%">対潜戦 · 先制対潜とシナジー</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/ja-JP/yura-surface.png"><img width="100%" src="docs/images/ja-JP/yura-surface.png" alt="由良改二に 15.2cm 連装砲系2基と甲標的 甲型を装備"></a></td>
<td width="50%" align="center"><a href="docs/images/ja-JP/yura-asw.png"><img width="100%" src="docs/images/ja-JP/yura-asw.png" alt="由良改二に四式水中聴音機・三式爆雷投射機・二式爆雷を装備"></a></td>
</tr>
<tr>
<td valign="top">甲標的で開幕雷撃を可能にし、主砲2基で夜戦連撃も狙います。</td>
<td valign="top">ソナー・爆雷投射機・爆雷の3点セット。この由良は先制対潜の条件を満たし、対潜シナジーも得られます。</td>
</tr>
</table>

<table width="100%">
<tr><th width="50%">航空戦 · 開幕航空攻撃</th><th width="50%">対地攻撃 · 上陸用舟艇とロケット弾</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/ja-JP/yura-air.png"><img width="100%" src="docs/images/ja-JP/yura-air.png" alt="由良改二に瑞雲・瑞雲12型・瑞雲（六三四空）を搭載"></a></td>
<td width="50%" align="center"><a href="docs/images/ja-JP/yura-ground.png"><img width="100%" src="docs/images/ja-JP/yura-ground.png" alt="由良改二に陸戦隊・WG42・特二式内火艇を装備"></a></td>
</tr>
<tr>
<td valign="top">3スロットとも瑞雲系の水上爆撃機を搭載して航空戦に参加します。搭載数が少ないため、道中での全滅に注意が必要です。</td>
<td valign="top">陸戦隊、WG42、特二式内火艇を組み合わせた対地装備です。補正は敵の陸上型の種類によって異なります。</td>
</tr>
</table>

## 遠征

艦種やレベル、ドラム缶の個数と搭載艦数を確認し、大発動艇を割り当てます。成功条件を満たす編成と、大成功を優先する編成を選べます。

<table width="100%">
<tr><th width="50%">遠征 38 · 東京急行（弐）</th><th width="50%">1時間あたりの収支</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/ja-JP/expedition-gear.png"><img width="100%" src="docs/images/ja-JP/expedition-gear.png" alt="大発動艇2個とドラム缶1個を装備した初霜改二"></a></td>
<td width="50%" align="center"><a href="docs/images/ja-JP/expedition.jpg"><img width="100%" src="docs/images/ja-JP/expedition.jpg" alt="成功時と大成功時の補給費を差し引いた収支"></a></td>
</tr>
<tr>
<td valign="top">4隻にドラム缶を計10個搭載。初霜改二にはドラム缶1個と大発動艇2個を載せ、艦隊全体で <strong>20%</strong> の報酬ボーナスを確保しています。</td>
<td valign="top">補給費を引いた1時間あたりの燃料収支は成功時 <strong>+142.6</strong>、大成功時 <strong>+229</strong>。遠征1回あたりの表示にも切り替えられます。</td>
</tr>
</table>

## 演習

優先して育成したい艦娘を指定できます。艦隊参謀は演習相手の編成に合わせて僚艦と装備を提案し、勝率と獲得経験値を予測します。

<table width="100%">
<tr><th width="50%">旗艦・随伴艦の経験値</th><th width="50%">演習の勝敗予測</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/ja-JP/practice-training.png"><img width="100%" src="docs/images/ja-JP/practice-training.png" alt="飛龍改二を旗艦にした場合の経験値は 903～1,089、随伴艦は 602～726"></a></td>
<td width="50%" align="center"><a href="docs/images/ja-JP/practice.jpg"><img width="100%" src="docs/images/ja-JP/practice.jpg" alt="S 勝利が約 97%、A 勝利が約 3%、B 勝利が 1% 未満"></a></td>
</tr>
<tr>
<td valign="top">図の例では、旗艦の飛龍改二は <strong>903～1,089</strong>、随伴艦は 602～726 の経験値を獲得する見込みです。</td>
<td valign="top">相手の装備は非公開のため、想定装備で試算します。この例の S 勝利率は約 <strong>97%</strong> です。</td>
</tr>
</table>

## 任務 · 複数の編成条件をまとめて満たす

複数の任務を事前に選ぶと、すべての編成条件を満たす艦隊と、その艦隊で通れるルートを提案します。

<table width="100%">
<tr><th width="50%">2-3 · 任務の事前選択例</th><th width="50%">提案された第1艦隊の編成</th></tr>
<tr>
<td width="50%" align="center"><a href="docs/images/ja-JP/tasks.png"><img width="100%" src="docs/images/ja-JP/tasks.png" alt="B103 旗艦「由良」、抜錨！と Bq9 空母戦力の投入による兵站線戦闘哨戒を事前選択"></a></td>
<td width="50%" align="center"><a href="docs/images/ja-JP/quest-fleet.png"><img width="100%" src="docs/images/ja-JP/quest-fleet.png" alt="由良改二、三隈改二特、隼鷹改二、夕立改二、初月改二、村雨改二の順に編成"></a></td>
</tr>
<tr>
<td valign="top"><strong>B103</strong> は第1艦隊の旗艦に由良改二、随伴艦に指定艦から2隻が必要です。<strong>Bq9</strong> では空母を1隻以上編成します。</td>
<td valign="top">指定随伴艦に<strong>夕立改二と村雨改二</strong>、空母枠に<strong>隼鷹改二</strong>を選び、残りの2枠を三隈改二特と初月改二で補った例です。</td>
</tr>
</table>

両任務を受諾していれば、ボス戦で一度 S 勝利すると、両方の **2-3 の達成条件**を満たせます。プラグインでの事前選択とゲーム内での受諾は別です。

## 収録データと期間限定任務

現在は通常海域の攻略に対応しています。期間限定海域（E マップ）は現在開放されていませんが、今後対応する予定です。イベント開始後は、速やかに対応を進めます。

艦娘・装備の所持状況は poi から取得し、内蔵データは項目別に更新しています。

<table width="100%">
<tr><th width="190">分野</th><th width="490">収録内容</th><th width="250">確認日・取得日</th></tr>
<tr><td>通常海域</td><td>ルート・編成プリセット</td><td align="center">2026-10-29</td></tr>
<tr><td>敵編成</td><td>海域・攻略段階ごとの敵編成の照合</td><td align="center">2026-12-15</td></tr>
<tr><td>基地航空隊</td><td>派遣と航空戦の資料</td><td align="center">2026-11-04</td></tr>
<tr><td>装備ボーナス</td><td>対潜関連<br>戦闘関連</td><td align="center">2026-10-14<br>2026-10-16</td></tr>
<tr><td>任務</td><td>編成条件<br>任務目標一覧</td><td align="center">2026-10-22<br>2026-12-17</td></tr>
<tr><td>遠征</td><td>遠征報酬と資源収支</td><td align="center">2026-10-21</td></tr>
</table>

**期間限定任務**　2026 年のクリスマス出撃任務 4 件と、南瓜祭り・秋月型演習・秋刀魚祭りの一部の任務を収録。「秋刀魚イベント表示」は初期設定では無効です。設定で有効にすると、漁場・参考ドロップ率・端末に記録した漁獲実績を確認でき、1-5・1-4・3-3 の専用周回ルートも利用できます。開催状況はゲーム内でご確認ください。[データの出典（中国語）](docs/DATA_SOURCES.md)

## 高度な機能

**ローカル MCP（読み取り専用）**　MCP 対応の AI アシスタントから所持艦・装備、任務、戦闘記録を参照し、編成の評価やルートの比較ができます。質問例：「手持ちの装備で開幕雷撃を維持したまま高速＋に統一できる？」 [API 仕様](docs/MCP_API.md)

**開発者向け**　設定の「自動操作」は、開発者がプラグインの動作をテストするための実験機能です。初期設定では無効です。実際のゲームプレイでの使用は禁止します。

<h2></h2>

<p align="center"><a href="https://github.com/virgosnow/poi-plugin-fleet-advisor/issues">不具合報告・ご要望</a> · <a href="LICENSE">MIT ライセンス</a> · <a href="THIRD_PARTY.md">第三者の著作物について</a></p>
