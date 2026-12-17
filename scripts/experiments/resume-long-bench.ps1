param([Parameter(Mandatory)][string]$OutputBase,[switch]$Publish,[switch]$ValidateOnly)
$ErrorActionPreference='Stop'
$base=[IO.Path]::GetFullPath($OutputBase)
$ids=@('sipin','oc21-shape','oc21-tone','qingyun','rc26-shape','rc26-tone','liandao','huandao','classic-shape','classic-tone','sbxh','flypy')
$statePath=Join-Path $base 'supervisor.json'
function Save-State([string]$stage,$extra) {
 [IO.File]::WriteAllText($statePath,(@{stage=$stage;updatedAt=(Get-Date).ToUniversalTime().ToString('o');details=$extra}|ConvertTo-Json -Depth 6))
}
function Archive-MemoryFailure {
 $path=Join-Path $base 'failure.json'
 if(!(Test-Path -LiteralPath $path)){return}
 $failure=Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
 if($failure.error -notmatch '^Memory limit reached: free=(\d+) workers=(\d+)$') {throw "Non-resource failure requires investigation: $($failure.error)"}
 if([long]$Matches[1] -ge 8GB -or [long]$Matches[2] -gt 4GB) {throw 'Worker memory exceeded budget; automatic retry forbidden'}
 $archive=Join-Path $base ('resource-interruptions/'+(Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssfffffffZ'))
 [IO.Directory]::CreateDirectory($archive)|Out-Null
 foreach($id in $failure.active){
  if($id -notin $ids){throw "Unknown worker: $id"}
  foreach($suffix in @('stdout.log','stderr.log')) {
   $log=Join-Path $base "$id.$suffix"
   if(Test-Path -LiteralPath $log){Copy-Item -LiteralPath $log -Destination $archive}
  }
 }
 Move-Item -LiteralPath $path -Destination (Join-Path $archive 'failure.json')
 Save-State 'resource-failure-archived' @{archive=$archive}
}
function Get-Pending {
 $sample=$null
 foreach($id in $ids){
  $path=Join-Path $base "$id-summary.json"
  if(!(Test-Path -LiteralPath $path)){ $id;continue }
  $summary=Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
  if($summary.id -ne $id -or $summary.definition -notlike '*真实边界*'){throw "Invalid completed summary: $id"}
  if($sample -and $sample -ne $summary.sampleSha256){throw 'Mixed corpus summaries'}
  $sample=$summary.sampleSha256
  if(!(Test-Path -LiteralPath (Join-Path $base "$id-paths.jsonl"))){throw "Missing completed paths: $id"}
 }
}
$lock=$null
try {
 $lock=[IO.File]::Open((Join-Path $base 'supervisor.lock'),[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
 bun scripts/experiments/benchmark-long-inputs.ts $base
 if($LASTEXITCODE -ne 0){throw 'Input fingerprint mismatch'}
 if($ValidateOnly){@{pending=@(Get-Pending)}|ConvertTo-Json;return}
 $env:BENCHMARK_PHYSICAL='1';$env:BENCHMARK_SHORTEST='0';$env:BENCHMARK_CACHE_BASE=$base
 while($true){
  Archive-MemoryFailure
  $pending=@(Get-Pending)
  if(!$pending.Count){break}
  Save-State 'collecting' @{pending=$pending;parallelism=1;workerLimitBytes=4GB;systemFreeMemoryGate=$false}
  try {
   & scripts/experiments/benchmark-long-corpus.ps1 -Parallelism 1 -OutputBase $base -Schemes $pending
   if($LASTEXITCODE -ne 0){throw 'Collector nonzero exit'}
  } catch {
   # Only historical system-memory interruptions are retryable. New worker-budget failures stop.
   if(!(Test-Path -LiteralPath (Join-Path $base 'failure.json'))){throw}
   Archive-MemoryFailure
  }
 }
 Save-State 'validation-and-publication' @{}
 & scripts/experiments/continue-ckt-bench.ps1 -OutputBase $base -Publish:$Publish
 if($LASTEXITCODE -ne 0){throw 'Continuation failed'}
 Save-State 'complete' @{}
} catch {
 if($lock){Save-State 'failed' @{error=$_.Exception.Message}}
 throw
} finally {if($lock){$lock.Dispose()}}
