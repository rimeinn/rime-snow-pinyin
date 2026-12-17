param([int]$CollectorPid, [string]$OutputBase='output/ckt-v6-long-production', [switch]$Publish)
$ErrorActionPreference='Stop'
$base=[IO.Path]::GetFullPath($OutputBase)
$statePath=Join-Path $base 'continuation.json'
function Save-State([string]$stage,[string]$status) {
 [IO.File]::WriteAllText($statePath,(@{stage=$stage;status=$status;updatedAt=(Get-Date).ToUniversalTime().ToString('o')}|ConvertTo-Json))
}
function Run-Checked([string]$stage,[string]$program,[string[]]$arguments) {
 Save-State $stage 'running'
 & $program @arguments
 if($LASTEXITCODE -ne 0){throw "$stage failed: $LASTEXITCODE"}
 Save-State $stage 'passed'
}
try {
 Save-State 'waiting-for-collector' 'running'
 while($CollectorPid -and (Get-Process -Id $CollectorPid -ErrorAction SilentlyContinue)){Start-Sleep -Seconds 10}
 if(Test-Path (Join-Path $base 'failure.json')){throw 'Collector failure.json exists; inspect before continuing'}
 $env:BENCHMARK_SHORTEST='0'
 $env:BENCHMARK_PHYSICAL='1'
 Run-Checked 'input-fingerprint' 'bun' @('scripts/experiments/benchmark-long-inputs.ts',$base)
 Run-Checked 'long-summary' 'bun' @('scripts/experiments/summarize-long-corpus.ts',$base)
 foreach($id in @('sipin','oc21-shape','oc21-tone','qingyun','rc26-shape','rc26-tone','liandao','huandao','classic-shape','classic-tone','sbxh')) {
  Run-Checked "replay-$id" 'bun' @('scripts/experiments/verify-long-replay.ts',$id,$base)
 }
 Run-Checked 'mixed-5500' 'bun' @('scripts/run-5500-benchmark.ts')
 foreach($id in @('sipin','oc21-shape','oc21-tone','qingyun','rc26-shape','rc26-tone','liandao','huandao','classic-shape','classic-tone','sbxh')) {
  Run-Checked "mixed-replay-$id" 'bun' @('scripts/experiments/verify-5500-replay.ts',$id,$base)
 }
 Run-Checked 'ckt-word-length-evidence' 'python' @('scripts/experiments/analyze-ckt-long.py',$base)
 Save-State 'ready-for-bench-review-and-commit' 'passed'
 if($Publish) {
  Run-Checked 'publish-bench-then-ckt' 'python' @('scripts/experiments/finalize-ckt-bench.py',$base,'--publish')
  Save-State 'complete' 'passed'
 }
} catch {
 Save-State $_.Exception.Message 'failed'
 throw
}
