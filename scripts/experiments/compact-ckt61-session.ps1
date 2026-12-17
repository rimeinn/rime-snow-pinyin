param([switch]$Apply)
$ErrorActionPreference = 'Stop'
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$helper = Join-Path $PSScriptRoot 'freeze-ckt61-session.py'
$planPath = Join-Path $repoRoot 'output/ckt61-session-retained-20261208/cleanup-plan.json'
$plan = Get-Content -LiteralPath $planPath -Raw | ConvertFrom-Json
$allowed = @('output/ckt61-wsx4-local-v7', 'output/ckt61-wsx4-deeper-v7', 'output/ckt61-wsx4-fivefold-v7')
if ([IO.Path]::GetFullPath($plan.root) -ne $repoRoot -or ($plan.allowedScopes -join '|') -ne ($allowed -join '|')) {
    throw 'Cleanup plan does not match the fixed repository and scopes.'
}
$checkedTargets = foreach ($entry in $plan.entries) {
    $target = [IO.Path]::GetFullPath((Join-Path $repoRoot $entry.path))
    $inScope = $false
    foreach ($scope in $allowed) {
        $scopePath = [IO.Path]::GetFullPath((Join-Path $repoRoot $scope))
        if ($target.StartsWith($scopePath + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
            $inScope = $true
        }
    }
    if (-not $inScope) { throw "Out-of-scope target: $target" }
    $resolved = (Resolve-Path -LiteralPath $target).Path
    if ($resolved -ne $target) { throw "Unexpected resolved target: $resolved" }
    $ancestor = Get-Item -LiteralPath $target -Force
    while ($ancestor.FullName -ne $repoRoot) {
        if ($ancestor.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Linked target: $($ancestor.FullName)" }
        $ancestor = Get-Item -LiteralPath ([IO.Path]::GetDirectoryName($ancestor.FullName)) -Force
    }
    $target
}
& python -X utf8 $helper verify-plan
if ($LASTEXITCODE -ne 0) { throw 'Evidence/source verification failed; nothing deleted.' }
if (-not $Apply) {
    Write-Output "Verified dry run: $($checkedTargets.Count) bounded targets; $($plan.removableBytes) bytes. Use -Apply to compact."
    exit 0
}
foreach ($target in $checkedTargets) {
    Remove-Item -LiteralPath $target -Recurse -Force
}
& python -X utf8 $helper receipt
if ($LASTEXITCODE -ne 0) { throw 'Cleanup receipt verification failed.' }
