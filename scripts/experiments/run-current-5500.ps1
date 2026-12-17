param([string]$OutputBase='output/current-5500', [string[]]$Schemes=@('oc21-shape','oc21-tone','liandao','classic-shape','classic-tone','rc26-shape','rc26-tone','huandao','sipin','qingyun','sbxh','flypy'))
$ErrorActionPreference='Stop'
$base=[IO.Path]::GetFullPath($OutputBase)
[IO.Directory]::CreateDirectory($base)|Out-Null
$lock=[IO.File]::Open((Join-Path $base 'run.lock'),[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
try {
 $env:BENCHMARK_CORPUS='mixed5500'
 $env:BENCHMARK_PHYSICAL='1'
 $env:BENCHMARK_SHORTEST='0'
 bun scripts/experiments/current-5500-external-inputs.ts $base
 if($LASTEXITCODE -ne 0){throw 'External input fingerprint check failed'}
 bun scripts/experiments/benchmark-long-inputs.ts $base
 if($LASTEXITCODE -ne 0){throw 'Input fingerprint check failed'}
 foreach($id in $Schemes) {
  if(!(Test-Path -LiteralPath (Join-Path $base "$id-summary.json"))) {
   & scripts/experiments/benchmark-long-corpus.ps1 -Parallelism 1 -OutputBase $base -Schemes @($id)
   if($LASTEXITCODE -ne 0){throw "Collection failed: $id"}
  }
  if($id -ne 'flypy' -and !(Test-Path -LiteralPath (Join-Path $base "$id-replay-validation.json"))) {
   bun scripts/experiments/verify-long-replay.ts $id $base
   if($LASTEXITCODE -ne 0){throw "Replay failed: $id"}
  }
 }
 bun scripts/experiments/current-5500-external-inputs.ts $base
 if($LASTEXITCODE -ne 0){throw 'External input fingerprint changed'}
 bun scripts/experiments/summarize-current-5500.ts $base
 if($LASTEXITCODE -ne 0){throw 'Summary failed'}
} finally { $lock.Dispose() }
