$ErrorActionPreference='Stop'
$source=Join-Path $PSScriptRoot 'resume-long-bench.ps1'
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile($source,[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'Supervisor parse failed'}
foreach($function in $ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst]},$false)){
 . ([scriptblock]::Create($function.Extent.Text))
}
$base=Join-Path ([IO.Path]::GetTempPath()) ('snow-resume-test-'+[guid]::NewGuid())
[IO.Directory]::CreateDirectory($base)|Out-Null
$statePath=Join-Path $base 'supervisor.json'
$ids=@('sipin','rc26-shape')
$failurePath=Join-Path $base 'failure.json'
function Expect-Rejected([scriptblock]$action){
 $rejected=$false
 try{& $action}catch{$rejected=$true}
 if(!$rejected){throw 'Expected rejection'}
}
function Write-Failure([string]$message){
 @{error=$message;active=@('rc26-shape')}|ConvertTo-Json|Set-Content -LiteralPath $failurePath
}
Write-Failure 'Worker failed: rc26-shape'
Expect-Rejected {Archive-MemoryFailure}
if(!(Test-Path -LiteralPath $failurePath)){throw 'Non-resource failure lost'}
Write-Failure "Memory limit reached: free=$([long]7GB) workers=$([long]5GB)"
Expect-Rejected {Archive-MemoryFailure}
Write-Failure "Memory limit reached: free=$([long]9GB) workers=$([long]1GB)"
Expect-Rejected {Archive-MemoryFailure}
Write-Failure "Memory limit reached: free=$([long]7GB) workers=$([long]1GB)"
'preserved evidence'|Set-Content -LiteralPath (Join-Path $base 'rc26-shape.stderr.log')
Archive-MemoryFailure
if(Test-Path -LiteralPath $failurePath){throw 'Resource failure not archived'}
$saved=Get-Content -LiteralPath $statePath -Raw|ConvertFrom-Json
if((Get-Content -LiteralPath (Join-Path $saved.details.archive 'rc26-shape.stderr.log')).Trim() -ne 'preserved evidence'){throw 'Evidence lost'}
if(@(Get-Pending).Count -ne 2){throw 'Pending schemes lost'}
@{id='sipin';definition='真实边界';sampleSha256='same'}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $base 'sipin-summary.json')
Expect-Rejected {Get-Pending}
''|Set-Content -LiteralPath (Join-Path $base 'sipin-paths.jsonl')
if(@(Get-Pending) -join ',' -ne 'rc26-shape'){throw 'Completed scheme not skipped'}
@{id='rc26-shape';definition='真实边界';sampleSha256='different'}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $base 'rc26-shape-summary.json')
Expect-Rejected {Get-Pending}
Write-Host "Supervisor checks passed; retained test evidence: $base"
$collector=[Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'benchmark-long-corpus.ps1'),[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'Collector parse failed'}
$budgetIf=$collector.Find({param($node) $node -is [Management.Automation.Language.IfStatementAst] -and $node.Extent.Text -like '*throw "Memory limit reached:*'},$true)
if(!$budgetIf){throw 'Missing memory budget check'}
$budgetCondition=[scriptblock]::Create($budgetIf.Clauses[0].Item1.Extent.Text)
foreach($free in @(0L,7GB,12GB)){
 foreach($usage in @(1GB,4GB,(4GB+1))){
  if([bool](& $budgetCondition) -ne ($usage -gt 4GB)){throw "Incorrect budget at free=$free usage=$usage"}
 }
}
$startLoop=$collector.Find({param($node) $node -is [Management.Automation.Language.WhileStatementAst] -and $node.Condition.Extent.Text -like '*Parallelism*'},$true)
$pending=[Collections.Generic.Queue[string]]::new();$pending.Enqueue('sipin')
$active=[Collections.Generic.List[object]]::new();$Parallelism=1;$free=0L
if(!(& ([scriptblock]::Create($startLoop.Condition.Extent.Text)))){throw 'Low system memory still prevents starting'}
Write-Host 'Worker-only memory budget checks passed (including exact 4 GiB boundary)'
