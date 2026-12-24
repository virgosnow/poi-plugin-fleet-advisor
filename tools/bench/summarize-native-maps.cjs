#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {isDeepStrictEqual}=require('node:util');
const sum=(rows,value)=>rows.reduce((a,row)=>a+value(row),0);
const seconds=ms=>(ms/1000).toFixed(2);
const pct=n=>Number.isFinite(n)?(n*100).toFixed(2)+'%':'—';
// Don't round a small but real fallback count up to full native coverage.
const coverage=(n,total)=>n<total&&pct(n/total)==='100.00%'?(100*n/total).toFixed(4)+'%':pct(n/total);
function summarize(rows){
  const expected=Object.entries(require('../../data/normal_route_guides.json').maps)
    .filter(([key,m])=>m.target==='boss'||key==='1-6').map(([key])=>key);
  assert.deepEqual(rows.map(r=>r.key),expected,'Require every stage, in order, from a single run');
  const {gpu,parallel=false}=rows[0];
  assert(rows.every(r=>r.threads===6&&r.gpu===gpu&&!!r.parallel===parallel&&
    (!parallel||r.stageTimes==='summed-worker-ms')),'Inconsistent timing or device configuration');
  const counts={native:0,mixed:0,js:0,none:0,error:0},reasons=new Map();
  const names={native:'决选全原生',mixed:'混合',js:'决选全 JS',none:'无决选项',error:'异常'};
  const usable=[],lines=[],different=[],missing=[];
  let native=0,total=0,advanced=0;
  for(const {key,js,compare,native:n} of rows){
    if(!js||!n||js.err||n.err||!compare){counts.error++;missing.push(key);continue;}
    assert(!js.hit&&!n.hit,'Warm recommendation cache');
    const s=n.stats,k=s.cpu+s.gpu;
    assert.equal(k+s.js,s.items,key);assert.equal(sum(Object.values(s.reasons),x=>x),s.js,key);
    const type=!s.items?'none':!k?'js':s.js?'mixed':'native';
    counts[type]++;native+=k;total+=s.items;advanced+=s.advanced;
    for(const [code,count] of Object.entries(s.reasons))reasons.set(code,(reasons.get(code)||0)+count);
    const diff=['sameRoutes','sameShips','sameEquipment','sameBaseEquipment','sameOutcome'].filter(k=>compare[k]!==true);
    for(const run of [js,n]){
      assert.equal(run.count,run.routes.length,key);
      assert.equal(run.invalid,run.routes.filter(r=>!r.preview).length,key);
      assert.equal(run.estimated,run.routes.filter(r=>r.combat==='estimated').length,key);
    }
    if(!isDeepStrictEqual(js.routes,n.routes))diff.push('routeDetails');
    if(js.selected!==n.selected)diff.push('selected');
    if(js.win!==n.win||js.arrival!==n.arrival)diff.push('rates');
    if(diff.length)different.push(`${key}: ${diff.join(', ')}`);
    const details=Object.entries(s.reasons).map(([k,v])=>`${k}=${v}`).join(' ');
    lines.push(`|${key}|${seconds(js.ms)}|${seconds(n.ms)}|${n.count}|${names[type]}|${k}/${s.items}|${n.selected??'—'}|${pct(n.arrival)}|${pct(n.win)}|${diff.join(', ')||'一致'}|${details||'—'}|`);
    usable.push({key,js,native:n});
  }
  const overview=['js','native'].map(mode=>{
    const data=usable.map(r=>r[mode]),times=data.map(r=>r.ms).sort((a,b)=>a-b);
    const median=(times[(times.length-1)>>1]+times[times.length>>1])/2;
    return `|${mode==='js'?'正式 JS':'原生优先'}|${data.filter(r=>r.count).length}|${sum(data,r=>r.count)}|${sum(data,r=>r.estimated)}|${sum(data,r=>r.invalid)}|${seconds(sum(data,r=>r.ms))}|${seconds(median)}|${seconds(times[Math.ceil(times.length*.9)-1])}|${seconds(sum(data,r=>r.bossMs))}|`;
  });
  const backend=gpu!=null?`${parallel?'并行编表，共享 ':''}OpenCL ${gpu}`:
    parallel?'CPU 并行编表，每个工作线程配一个单线程 C++ 进程':'C++ CPU 六线程';
  const timeNote=parallel?'决选阶段按墙钟计时，明细 stats 中的分段时间为工作线程之和，不与墙钟相除。':'';
  const timeouts=mode=>sum(usable,r=>r[mode].routes.filter(x=>x.timedOut).length);
  const faster=usable.filter(({js,native:n})=>n.ms<js.ms).length;
  const summary=`# 全海域真实库存离线推荐对照\n\n共 ${new Set(rows.map(r=>r.area)).size} 图 ${rows.length} 阶段，${usable.length} 组有效配对。第一舰队、默认空优、1-6 终点 N；保留观察到的筛选条件，非当前阶段为规划。JS 与原生优先（${backend}）在同一份只读内存数据上交错运行，六线程推荐池，独立冷缓存。每阶段各运行一次，计时覆盖快照、搜索、战况与预览，不含 UI。${timeNote}原生优先总耗时较短的阶段为 ${faster}/${usable.length}，单次差值不代表稳定提速。独立战况超时：JS ${timeouts('js')}，原生优先 ${timeouts('native')}。\n\n|方式|有方案阶段|方案|有战况|预览失败|总秒|中位秒|P90 秒|决选阶段秒|\n|---|---:|---:|---:|---:|---:|---:|---:|---:|\n${overview.join('\n')}\n\n${counts.native} 个阶段决选项全部由原生返回，${counts.mixed} 个混合，${counts.js} 个全 JS，${counts.none} 个没有决选项；异常：${missing.join('、')||'无'}。共 ${native}/${total} 个候选×种子项使用原生结果（${coverage(native,total)}）。每个种子每条路径 64 个样本，多路径按已知权重合并。计数不含舰体搜索、配装、陆航初选和展示预测，这些仍是 JS。高级战斗执行完成 ${advanced} 个路径×种子项（可包含同一候选其他分支后来回退的工作），不据此计入原生覆盖。\n\n对照差异：${different.join('；')||'无'}。比较按排序的路线、舰娘、装备、基地方案、决选战果、独立战况及预览字段；不等同于每一击均经 JS 复算。胜率按每次出击计算，通常为 S 胜，1-6 目标为抵达。无决选时取独立战况参考；缺值用 —，不作零胜。\n\n|阶段|JS 秒|原生优先秒|方案|决选覆盖|原生/总项|首选|抵达|目标胜率|比较|回退分类|\n|---|---:|---:|---:|---|---:|---|---:|---:|---|---|\n${lines.join('\n')}\n\n## 回退分类\n\n${[...reasons].sort((a,b)=>b[1]-a[1]).map(([k,n])=>'- '+k+': '+n).join('\n')}\n\ncombined、base、jet、ground、submarine、salvo、air、table 按未能编译的整条路线所包含的机制分类，不是精确故障点，也包括参数帧超限。preflight 表示正式准备未通过或不能确认路径权重；arrivalBudget 表示到达状态分组超过 64 组。prefixMismatch 或 diagnosticsMismatch 表示数值核验不一致，回退结果不当作原生通过。\n`;
  return {counts,native,total,advanced,different,missing,summary};
}
function summarizeDevices(rows){
  const modes=['js','native','gpu0','gpu1'],names=['正式 JS','C++ CPU','OpenCL 0','OpenCL 1'];
  const compared=modes.slice(1).map((mode,i)=>summarize(rows.map(r=>({...r,gpu:i?i-1:null,native:r[mode],
    compare:i?r['compareGpu'+(i-1)]:r.compare}))));
  for(const [i,r] of rows.entries()){
    const shift=i%3;
    assert.deepEqual(r.order,['js',...modes.slice(1+shift),...modes.slice(1,1+shift)]);
    assert(r.parallel&&r.gpu===null);
  }
  const different=compared.flatMap((r,i)=>r.different.map(s=>names[i+1]+' '+s));
  const missing=compared.flatMap((r,i)=>r.missing.map(s=>names[i+1]+' '+s));
  const usable=rows.filter(r=>modes.every(k=>r[k]&&!r[k].err)&&r.compare&&r.compareGpu0&&r.compareGpu1);
  assert(usable.length,'No complete device comparisons');
  const stats=modes.map((mode,i)=>{
    const runs=usable.map(r=>r[mode]),times=runs.map(r=>r.ms).sort((a,b)=>a-b);
    const total=field=>sum(runs,r=>r.stats?.[field]??0);
    const reasons={};
    for(const r of runs)for(const [key,n] of Object.entries(r.stats?.reasons??{}))reasons[key]=(reasons[key]||0)+n;
    return {mode,plans:sum(runs,r=>r.count),estimated:sum(runs,r=>r.estimated),invalid:sum(runs,r=>r.invalid),
      timeouts:sum(runs,r=>r.routes.filter(x=>x.timedOut).length),ms:sum(runs,r=>r.ms),boss:sum(runs,r=>r.bossMs),
      median:(times[(times.length-1)>>1]+times[times.length>>1])/2,p90:times[Math.ceil(times.length*.9)-1],
      faster:usable.filter(r=>r[mode].ms<r.js.ms).length,fasterBoss:usable.filter(r=>r[mode].bossMs<r.js.bossMs).length,
      items:total('items'),cpu:total('cpu'),gpu:total('gpu'),js:total('js'),frames:total('frames'),summaryFrames:total('summaryFrames'),
      sent:total('sentBytes'),received:total('receivedBytes'),reasons};
  });
  const lines=['# 全海域四后端离线对照','',
    `${new Set(rows.map(r=>r.area)).size} 图 ${rows.length} 阶段，${usable.length} 组完整配对。每阶段先 JS，随后轮换三种原生后端顺序。每次使用独立冷缓存和六个准备线程；每次 GPU 推荐共用一个 OpenCL 进程，含初始化、传输、准备与预览。每阶段只测一次。`,
    '',`方案差异：${different.join('；')||'无'}。缺失或异常：${missing.join('；')||'无'}。`, '',
    '|方式|总秒|决选秒|中位秒|P90 秒|快于 JS 阶段|方案|有战况|预览失败|战况超时|','|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...stats.map((s,i)=>`|${names[i]}|${seconds(s.ms)}|${seconds(s.boss)}|${seconds(s.median)}|${seconds(s.p90)}|${i?s.faster:'—'}|${s.plans}|${s.estimated}|${s.invalid}|${s.timeouts}|`),
    '','按候选×种子计数；仅 Boss 决选交给原生端。下表列实际设备，CPU 后备不计为 GPU。传输按管道字节统计，不含 GPU 总线及准备线程间传递。','',
    '|方式|决选项|CPU|GPU|JS|汇总帧 / 总帧|发送 MiB|接收 MiB|JS 回退原因|','|---|---:|---:|---:|---:|---:|---:|---:|---|',
    ...stats.slice(1).map((s,i)=>`|${names[i+1]}|${s.items}|${s.cpu}|${s.gpu}|${s.js}|${s.summaryFrames}/${s.frames}|${(s.sent/1048576).toFixed(2)}|${(s.received/1048576).toFixed(2)}|${JSON.stringify(s.reasons)}|`),
    '','|阶段|JS 秒|CPU 秒|OpenCL 0 秒|OpenCL 1 秒|方案|','|---|---:|---:|---:|---:|---:|',
    ...usable.map(r=>`|${r.key}|${modes.map(k=>seconds(r[k].ms)).join('|')}|${r.js.count}|`),''];
  return {stats,different,missing,summary:lines.join('\n')};
}
if(require.main===module){
  const [input,output]=process.argv.slice(2);
  const rows=fs.readFileSync(input,'utf8').trim().split(/\r?\n/).map(JSON.parse);
  const {summary,...stats}=rows.some(r=>r.order)?summarizeDevices(rows):summarize(rows);
  fs.writeFileSync(output,summary,{flag:'wx'});console.log(stats);
}
module.exports={summarize,summarizeDevices};
