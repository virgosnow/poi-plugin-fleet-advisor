'use strict';
// Compact, presentation-only copy. Keep identifiers and game names unchanged.
const {registerCatalog}=require('../../shared/i18n');
const entries={
  'quest.progressMenu': ['修改进度','進捗を編集','修改進度'],
  'quest.progressEdit': ['修改本地进度','ローカル進捗を編集','修改本機進度'],
  'quest.progressLocal': ['本地修正进度 {count}/{total}','修正後の進捗 {count}/{total}','本機修正進度 {count}/{total}'],
  'quest.progressRange': ['请输入 0 到 {total} 之间的整数','0～{total} の整数を入力してください','請輸入 0 到 {total} 之間的整數'],
  'quest.progressStale': ['无法核对当前进度，请同步任务后重新编辑。','現在の進捗を確認できません。任務の同期後にもう一度編集してください。','無法核對目前進度，請同步任務後重新編輯。'],
  'quest.progressFailed': ['未能保存本地进度，请稍后重试。','進捗を保存できませんでした。しばらくしてから再度お試しください。','未能儲存本機進度，請稍後再試。'],
  'quest.progressSave': ['保存','保存','儲存'],
  'quest.progressCancel': ['取消','キャンセル','取消'],
  'quest.wikiMenu': ['查看任务详情','任務の詳細を見る','查看任務詳情'],
  'quest.wikiJapanese': ['日文 Wiki','日本語 Wiki','日文 Wiki'],
  'quest.wikiChinese': ['中文 Wiki','中国語 Wiki','中文 Wiki'],
  'quest.original': ['任务原文','任務の原文','任務原文'],
  'quest.number': ['任务编号：{number}','任務番号：{number}','任務編號：{number}'],
  'readability.and': ['且','かつ','且'],
  'readability.resourceRewards': ['资源报酬','資源報酬','資源報酬'],
  'readability.fixedRewards': ['固定报酬','確定報酬','固定報酬'],
  'readability.fleetUnrestricted': ['自由编成','編成自由','自由編成'],
  'readability.fleetUnknown': ['编成要求待确认','編成条件は要確認','編成要求待確認'],
  'borrow.idle': ['空闲舰娘','未編成の艦娘','閒置艦娘'],
  'borrow.fleet': ['编队舰娘','編成中の艦娘','編隊艦娘'],
  '手动保留的装备不在允许借用的范围内，请调整借用设置或取消保留；当前草稿已保留':[
    '手动保留的装备不在允许借用的范围内，请调整借用设置或取消保留；当前草稿已保留',
    '固定した装備が借用可能な範囲外です。借用設定または固定を変更してください。編成案は保持されます',
    '手動保留的裝備不在允許借用的範圍內，請調整借用設定或取消保留；目前草稿已保留'],
  'readability.borrowHelp':[
    '仓库和本次编成的装备始终可用\n入渠舰可借用；远征舰不可借用',
    '装備在庫と編成艦の装備は常に使用可\n入渠中は借用可、遠征中は不可',
    '倉庫和本次編成的裝備始終可用\n入渠艦可借用；遠征艦不可借用'],
  'readability.expeditionHelp':[
    '切换远征时使用默认目标\n排除条件只影响推荐，不改已有编成',
    '遠征変更時に既定の目標を選択\n除外条件は推薦のみ。編成は保持',
    '切換遠征時使用預設目標\n排除條件只影響推薦，不改已有編成'],
  'readability.computeHelp':[
    '默认设置适用于大多数情况\n线程越多可能更快，也更占资源\n调低线程不影响推荐质量',
    '通常は初期設定で十分です\nスレッドを増やすと速くなる一方、負荷も増えます\nスレッド数は推薦品質に影響しません',
    '預設設定適用於大多數情況\n執行緒越多可能更快，也更佔資源\n調低執行緒不影響推薦品質'],
  'readability.battles':['战斗记录','戦闘記録','戰鬥紀錄'],
  'readability.clearBattles':['永久删除本机所有账号的战斗记录和预测，无法恢复。','この端末の全アカウントの戦闘記録と予測を削除します。元に戻せません。','永久刪除本機所有帳號的戰鬥紀錄和預測，無法復原。'],
  'readability.clearAll':['清理全部缓存，包括本机所有账号的战斗记录和任务记录，无法恢复。','この端末の全アカウントの戦闘・任務記録を含む全キャッシュを削除します。元に戻せません。','清除全部快取，包括本機所有帳號的戰鬥紀錄和任務紀錄，無法復原。'],
  'readability.delete':['确认删除','削除する','確認刪除'],
  'readability.cancel':['取消','キャンセル','取消'],
  'readability.cacheHelp':[
    '各类缓存共用磁盘上限。战斗记录不过期，空间不足时暂停保存\n清理游戏数据会删除本地任务记录\n清理不改变游戏舰队、预设或设置；日志可单独清理',
    '容量上限は共通です。戦闘記録は無期限で、容量不足時は保存を停止します\nゲームデータを削除するとローカル任務記録も消去\n艦隊・編成記録・設定は変わりません。ログは個別削除可',
    '各類快取共用磁碟上限。戰鬥紀錄不過期，空間不足時暫停儲存\n清除遊戲資料會刪除本機任務紀錄\n清除不改變遊戲艦隊、預設或設定；日誌可個別清除'],
  'readability.mcpHelp':[
    '仅本机 Streamable HTTP，无需认证头\n更改端口后，需同步修改 AI 工具地址',
    'ローカルの Streamable HTTP のみ。認証ヘッダー不要\nポート変更時は AI ツールの接続先も更新',
    '僅限本機 Streamable HTTP，無需驗證標頭\n變更連接埠後，需同步修改 AI 工具網址'],
  'readability.routeGuide':[
    '规则按顺序判断；概率未命中则继续判断。随机分歧不保证出口。',
    '上から順に判定。確率判定に外れると次へ進みます。ランダム分岐は出口を保証しません。',
    '規則依序判定；機率未命中時繼續。隨機分歧不保證出口。'],
  'readability.routeOff': ['不走所选出口','選択出口以外','不走所選出口'],
  'readability.airLoad': ['当前搭载','現在の搭載数','目前搭載'],
  'readability.airFull': ['出击前满载','出撃前の満載','出擊前滿載'],
  'readability.airRange': ['熟练度等未知，保留区间','熟練度など未確定のため範囲表示','熟練度等未知，保留區間'],
  'readability.airLoss': ['道中损耗为估算；分支显示可能范围','道中損耗は推定。分岐は可能な範囲を表示','道中損耗為估算；分歧顯示可能範圍'],
  'readability.losCurrent': ['带路按各节点系数与门槛','ルート判定は各マスの係数と閾値','帶路依各節點係數與門檻'],
  'readability.resourceFull': ['满补给、满载；弹药为昼战至夜战范围','補給・搭載最大。弾薬は昼戦～夜戦の範囲','滿補給、滿載；彈藥為晝戰至夜戰範圍']
};
for(const [key,values] of Object.entries(entries))for(const [i,locale] of ['zh-CN','ja-JP','zh-TW'].entries())registerCatalog(locale,{[key]:values[i]});
