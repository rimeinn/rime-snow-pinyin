$ErrorActionPreference='Stop'
$base=[IO.Path]::GetFullPath('output/ckt-v6-priority-5500')
[IO.Directory]::CreateDirectory($base)|Out-Null
$env:BENCHMARK_PHYSICAL='1';$env:BENCHMARK_SHORTEST='0'
# 单进程顺序复用旧观测；候选阶段检查点仍写入独立 5500 批次。
$env:BENCHMARK_CACHE_BASE=[IO.Path]::GetFullPath('output/ckt-v6-long-physical-v5')
$ids=@('rc26-shape','rc26-tone','liandao','huandao','classic-shape','classic-tone','sbxh','flypy','sipin','oc21-shape','oc21-tone','qingyun')
function State($stage){@{stage=$stage;updatedAt=(Get-Date).ToUniversalTime().ToString('o')}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $base 'priority.json')}
try{
 State 'collecting-5500-first'
 & scripts/experiments/benchmark-long-corpus.ps1 -Parallelism 1 -OutputBase $base -Schemes $ids -WorkerScript scripts/experiments/benchmark-priority-5500.ts
 if($LASTEXITCODE -ne 0){throw '5500 collection failed'}
 State 'summary-and-independent-replay'
 foreach($id in $ids){
  if($id -eq 'flypy'){continue}
  bun scripts/experiments/verify-long-replay.ts $id $base
  if($LASTEXITCODE -ne 0){throw "5500 replay failed: $id"}
 }
 $results=@($ids|ForEach-Object{Get-Content -LiteralPath (Join-Path $base "$_-summary.json") -Raw|ConvertFrom-Json})
 if(@($results.sampleSha256|Select-Object -Unique).Count -ne 1){throw 'Mixed 5500 sample fingerprints'}
 $results|ConvertTo-Json -Depth 40|Set-Content -LiteralPath (Join-Path $base '5500-results.json')
 State '5500-complete-resuming-long'
 & scripts/experiments/resume-long-bench.ps1 -OutputBase output/ckt-v6-long-physical-v5 -Publish
 if($LASTEXITCODE -ne 0){throw 'Long continuation failed'}
 State 'complete'
}catch{State ('failed: '+$_.Exception.Message);throw}
