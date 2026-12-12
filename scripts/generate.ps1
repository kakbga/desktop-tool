[CmdletBinding()]
param([string]$AppPath, [string]$OutputDirectory, [switch]$AutoTranslate)
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$nodeCommand = Get-Command node -CommandType Application -ErrorAction SilentlyContinue
$nodeCandidates = @()
if ($null -ne $nodeCommand) { $nodeCandidates += $nodeCommand.Source }
$nodeCandidates += @(
    (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe'),
    (Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe')
)
$nodeExecutable = $null
foreach ($candidate in $nodeCandidates | Select-Object -Unique) {
    if (Test-Path -LiteralPath $candidate) {
        $version = & $candidate --version
        if ($LASTEXITCODE -eq 0 -and $version -match '^v(\d+)\.' -and [int]$Matches[1] -ge 22) { $nodeExecutable = $candidate; break }
    }
}
if ($null -eq $nodeExecutable) { throw '请安装 Node.js 22 或更高版本，再重新生成。' }

$output = Join-Path $project 'dist'
if ($OutputDirectory) { $output = $OutputDirectory }

function Invoke-Node([string[]]$arguments) {
    $previousEncoding = [Console]::OutputEncoding
    try {
        [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
        & $nodeExecutable @arguments
        if ($LASTEXITCODE -ne 0) { throw "命令执行失败：node $($arguments -join ' ')" }
    } finally { [Console]::OutputEncoding = $previousEncoding }
}

function Invoke-Generate {
    $arguments = @((Join-Path $PSScriptRoot 'generate.cjs'))
    if ($AppPath) { $arguments += @('--app', $AppPath) }
    if ($OutputDirectory) { $arguments += @('--output', $OutputDirectory) }
    Invoke-Node $arguments
}

# 第一步：生成候选清单和汉化包。
Invoke-Generate

if ($AutoTranslate) {
    # 第二步：把看起来像界面文案的候选交给 DeepL，并写入词典。
    $resultPath = Join-Path $output 'auto-translation-result.json'
    Invoke-Node @((Join-Path $PSScriptRoot 'translate-candidates.cjs'), '--dist', $output, '--result', $resultPath)
    if (-not (Test-Path -LiteralPath $resultPath)) { throw "找不到自动翻译结果：$resultPath" }
    $result = Get-Content -LiteralPath $resultPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($result.dictionaryChanged) {
        # 第三步：词典已更新，重新生成汉化包并刷新统计。
        Write-Host '词典已更新，重新生成汉化包…'
        Invoke-Generate
    } else {
        Write-Host '词典没有变化，无需重新生成。'
    }
}

$directory = Get-ChildItem -LiteralPath $output -Directory -Filter 'app-*' |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'manifest.json') } |
    Sort-Object { (Get-Item -LiteralPath (Join-Path $_.FullName 'manifest.json')).LastWriteTimeUtc } -Descending |
    Select-Object -First 1
if ($null -eq $directory) { throw "生成目录中找不到有效的翻译包：$output" }
$zip = Join-Path $output "GitHubDesktop-$($directory.Name.Substring(4))-zh-CN.zip"
Compress-Archive -LiteralPath $directory.FullName -DestinationPath $zip -Force
Write-Host "压缩包：$zip"
