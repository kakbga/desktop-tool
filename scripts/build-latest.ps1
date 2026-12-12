[CmdletBinding()]
param([string]$OutputDirectory, [switch]$AutoTranslate)
$ErrorActionPreference = 'Stop'
$source = & (Join-Path $PSScriptRoot 'download-latest.ps1')
& (Join-Path $PSScriptRoot 'generate.ps1') -AppPath $source.AppPath -OutputDirectory $OutputDirectory -AutoTranslate:$AutoTranslate
