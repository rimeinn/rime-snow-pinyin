param(
	[string]$OutputBase = 'output/ckt-v6-multidomain-v2',
	[ValidateRange(1, 4)][int]$Parallelism = 3,
	[string[]]$Schemes = @('rc26-tone','rc26-shape','huandao','classic-shape','liandao','oc21-shape','classic-tone','oc21-tone','sipin','qingyun','sbxh','flypy'),
	[string]$Domains = '',
	[switch]$LegacyNoOpt,
	[switch]$SkipSummary,
	[long]$MaxWorkerBytes = 6GB
)
$ErrorActionPreference = 'Stop'
$Schemes = @($Schemes | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$root = (Get-Location).Path
$base = [IO.Path]::GetFullPath($OutputBase)

function Resolve-RimeDll {
	if ($env:RIME_DLL) { return $env:RIME_DLL }
	$candidates = @(
		(Join-Path $root 'output/bench-transfer/engine/rime.dll'),
		'F:\Tool\Inputer\weasel-0.17.4\rime.dll'
	)
	foreach ($regPath in @(
		'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
		'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
		'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
	)) {
		Get-ItemProperty -Path $regPath -ErrorAction SilentlyContinue | ForEach-Object {
			if ($_.UninstallString -and $_.UninstallString -match '(?i)(weasel|rime)' -and $_.UninstallString -match '"?([^"]+\\uninstall\.exe)"?') {
				$candidates += (Join-Path (Split-Path $Matches[1] -Parent) 'rime.dll')
			}
		}
	}
	foreach ($candidate in $candidates) {
		if ($candidate -and (Test-Path -LiteralPath $candidate)) { return $candidate }
	}
	throw 'Missing RIME_DLL; set RIME_DLL or install Weasel with rime.dll'
}

$env:BENCHMARK_PHYSICAL = '1'
$env:BENCHMARK_SHORTEST = '0'
$env:BENCHMARK_CACHE_BASE = $base
if ($Domains) { $env:BENCHMARK_DOMAINS = $Domains } else { Remove-Item Env:BENCHMARK_DOMAINS -ErrorAction SilentlyContinue }
if ($LegacyNoOpt) { $env:BENCHMARK_LEGACY_NO_OPT = '1' } else { Remove-Item Env:BENCHMARK_LEGACY_NO_OPT -ErrorAction SilentlyContinue }

$env:RIME_DLL = Resolve-RimeDll
if (!$env:RIME_SHARED_DATA) {
	$env:RIME_SHARED_DATA = Join-Path (Split-Path $env:RIME_DLL -Parent) 'data'
}
if (!(Test-Path -LiteralPath $env:RIME_DLL)) { throw "Missing RIME_DLL: $($env:RIME_DLL)" }
if (!(Test-Path -LiteralPath (Join-Path $env:RIME_SHARED_DATA 'essay.txt'))) {
	throw "Missing RIME_SHARED_DATA/essay.txt under $($env:RIME_SHARED_DATA)"
}

function Resolve-BunExe {
	$direct = Get-Command bun.exe -ErrorAction SilentlyContinue
	if ($direct) { return $direct.Source }
	$cmd = Get-Command bun -ErrorAction Stop
	$dir = Split-Path $cmd.Source -Parent
	foreach ($candidate in @(
		(Join-Path $dir 'node_modules\bun\bin\bun.exe'),
		(Join-Path $dir 'bun.exe')
	)) {
		if (Test-Path -LiteralPath $candidate) { return $candidate }
	}
	throw "Cannot resolve real bun.exe from $($cmd.Source)"
}

$bunExe = Resolve-BunExe
[IO.Directory]::CreateDirectory($base) | Out-Null
$lockPath = Join-Path $base 'runner.lock'
$lock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')

function Write-JsonAtomic([string]$path, $obj) {
	$tmp = "$path.next"
	[IO.File]::WriteAllText($tmp, ($obj | ConvertTo-Json -Depth 6))
	for ($attempt = 0; $attempt -lt 10; $attempt++) {
		try { Move-Item -LiteralPath $tmp -Destination $path -Force; return }
		catch { Start-Sleep -Milliseconds 50 }
	}
}

try {
	& $bunExe scripts/experiments/benchmark-multidomain.ts --check $base
	if ($LASTEXITCODE -ne 0) { throw 'Corpus/scope validation failed' }
	& $bunExe scripts/experiments/benchmark-long-inputs.ts $base
	if ($LASTEXITCODE -ne 0) { throw 'Production inputs check failed' }

	$scope = Get-Content -LiteralPath (Join-Path $base 'corpus-scope.json') -Raw -Encoding utf8 | ConvertFrom-Json

	function Get-NextAction([string]$id) {
		$summaryPath = Join-Path $base "$id-summary.json"
		if (!(Test-Path -LiteralPath $summaryPath)) { return 'collect' }
		$summary = Get-Content -LiteralPath $summaryPath -Raw -Encoding utf8 | ConvertFrom-Json
		if ($summary.sampleSha256 -ne $scope.sampleSha256) { throw "Corpus mismatch in existing summary: $id" }
		if ($id -eq 'flypy') { return 'done' }
		$replayPath = Join-Path $base "$id-replay-validation.json"
		if (Test-Path -LiteralPath $replayPath) {
			$r = Get-Content -LiteralPath $replayPath -Raw -Encoding utf8 | ConvertFrom-Json
			if ($r.sourceSampleSha256 -eq $scope.sampleSha256 -and $r.failures.Count -eq 0) { return 'done' }
		}
		return 'replay'
	}

	$queue = [Collections.Generic.Queue[object]]::new()
	$completed = [Collections.Generic.List[string]]::new()
	foreach ($id in $Schemes) {
		$action = Get-NextAction $id
		if ($action -eq 'done') { $completed.Add($id) | Out-Null }
		else { $queue.Enqueue(@{ Scheme = $id; Stage = $action }) }
	}

	$active = [Collections.Generic.List[object]]::new()
	$peakTotalBytes = 0L
	$peakSingleBytes = 0L
	$minFreeBytes = [long]::MaxValue
	$maxCpuPct = 0.0
	$timer = [Diagnostics.Stopwatch]::StartNew()

	try {
		while ($queue.Count -gt 0 -or $active.Count -gt 0) {
			foreach ($job in @($active.ToArray())) {
				$job.Process.Refresh()
				if ($job.Process.HasExited) {
					$job.Process.WaitForExit()
					$code = $job.Process.ExitCode
					$active.Remove($job) | Out-Null
					if ($code -ne 0) {
						throw "$($job.Stage) failed for $($job.Scheme) (exit $code); see $($job.Stderr)"
					}
					Write-Output ("[{0:n1}s] {1} {2} finished" -f $timer.Elapsed.TotalSeconds, $job.Scheme, $job.Stage)
					$next = Get-NextAction $job.Scheme
					if ($next -eq 'done') { $completed.Add($job.Scheme) | Out-Null }
					else { $queue.Enqueue(@{ Scheme = $job.Scheme; Stage = $next }) }
				}
			}

			while ($queue.Count -gt 0 -and $active.Count -lt $Parallelism) {
				$task = $queue.Dequeue()
				$id = $task.Scheme
				$stage = $task.Stage
				if ($stage -eq 'collect') {
					$argsList = @('scripts/experiments/benchmark-multidomain.ts', $id, $base)
					$stdout = Join-Path $base "$id.stdout.log"
					$stderr = Join-Path $base "$id.stderr.log"
				} else {
					$argsList = @('scripts/experiments/verify-long-replay.ts', $id, $base)
					$stdout = Join-Path $base "$id.replay.stdout.log"
					$stderr = Join-Path $base "$id.replay.stderr.log"
				}
				$quoted = ($argsList | ForEach-Object { '"' + $_ + '"' }) -join ' '
				$p = Start-Process $bunExe -ArgumentList $quoted -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
				try { $p.PriorityClass = 'BelowNormal' } catch {}
				$active.Add(@{
					Process = $p
					Scheme = $id
					Stage = $stage
					Stdout = $stdout
					Stderr = $stderr
					StartedAt = [DateTime]::UtcNow.ToString('o')
				})
				Write-Output ("[{0:n1}s] started {1} ({2}, pid={3}, BelowNormal)" -f $timer.Elapsed.TotalSeconds, $id, $stage, $p.Id)
			}

			$free = [long](Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1024
			$minFreeBytes = [Math]::Min($minFreeBytes, $free)
			$totalUsage = 0L
			$activeInfo = @()
			foreach ($job in $active) {
				$job.Process.Refresh()
				if (!$job.Process.HasExited) {
					$ws = $job.Process.WorkingSet64
					$totalUsage += $ws
					$peakSingleBytes = [Math]::Max($peakSingleBytes, $ws)
					if ($ws -gt $MaxWorkerBytes) {
						throw "Worker memory limit reached: $($job.Scheme) ws=$ws > $MaxWorkerBytes"
					}
					$activeInfo += @{ scheme = $job.Scheme; stage = $job.Stage; pid = $job.Process.Id; workingSetBytes = $ws }
				}
			}
			$peakTotalBytes = [Math]::Max($peakTotalBytes, $totalUsage)
			$cpuLoad = [double]((Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average)
			if ($cpuLoad -gt $maxCpuPct) { $maxCpuPct = $cpuLoad }

			Write-JsonAtomic (Join-Path $base 'progress.json') @{
				phase = 'running'
				parallelism = $Parallelism
				legacyNoOpt = [bool]$LegacyNoOpt
				domains = $Domains
				rimeDll = $env:RIME_DLL
				wallSeconds = [Math]::Round($timer.Elapsed.TotalSeconds, 2)
				active = $activeInfo
				pending = $queue.Count
				completed = @($completed)
				totalWorkingSetBytes = $totalUsage
				peakTotalWorkingSetBytes = $peakTotalBytes
				peakSingleWorkingSetBytes = $peakSingleBytes
				minimumFreeBytes = $minFreeBytes
				currentCpuLoadPercent = $cpuLoad
				peakCpuLoadPercent = $maxCpuPct
				updatedAt = [DateTime]::UtcNow.ToString('o')
			}

			if ($queue.Count -gt 0 -or $active.Count -gt 0) {
				Start-Sleep -Seconds 2
			}
		}
	} catch {
		Write-JsonAtomic (Join-Path $base 'failure.json') @{
			error = $_.Exception.Message
			wallSeconds = [Math]::Round($timer.Elapsed.TotalSeconds, 2)
			peakTotalWorkingSetBytes = $peakTotalBytes
			peakSingleWorkingSetBytes = $peakSingleBytes
			minimumFreeBytes = $minFreeBytes
			peakCpuLoadPercent = $maxCpuPct
			active = @($active | ForEach-Object { "$($_.Scheme):$($_.Stage)" })
			updatedAt = [DateTime]::UtcNow.ToString('o')
		}
		throw
	} finally {
		foreach ($job in $active) {
			try { if (!$job.Process.HasExited) { Stop-Process -Id $job.Process.Id -Force } } catch {}
		}
	}

	& $bunExe scripts/experiments/benchmark-long-inputs.ts $base
	if ($LASTEXITCODE -ne 0) { throw 'Production inputs changed during collection' }
	& $bunExe scripts/experiments/benchmark-multidomain.ts --check $base
	if ($LASTEXITCODE -ne 0) { throw 'Corpus changed during collection' }

	if (!$SkipSummary -and !$Domains) {
		python scripts/experiments/summarize-multidomain.py $base --schemes ($Schemes -join ',')
		if ($LASTEXITCODE -ne 0) { throw 'Summary validation failed' }
	}

	Write-JsonAtomic (Join-Path $base 'progress.json') @{
		phase = 'complete'
		parallelism = $Parallelism
		legacyNoOpt = [bool]$LegacyNoOpt
		domains = $Domains
		rimeDll = $env:RIME_DLL
		schemes = $Schemes
		wallSeconds = [Math]::Round($timer.Elapsed.TotalSeconds, 2)
		peakTotalWorkingSetBytes = $peakTotalBytes
		peakSingleWorkingSetBytes = $peakSingleBytes
		minimumFreeBytes = $minFreeBytes
		peakCpuLoadPercent = $maxCpuPct
		updatedAt = [DateTime]::UtcNow.ToString('o')
	}
	Write-Output ("All requested schemes complete in {0:n1}s (peakCPU={1:n0}%, peakSingleRAM={2:n2} GiB, peakTotalRAM={3:n2} GiB)" -f $timer.Elapsed.TotalSeconds, $maxCpuPct, ($peakSingleBytes/1GB), ($peakTotalBytes/1GB))
} finally {
	$lock.Dispose()
}
