# Build, install and start on the TV: the same as 6-install-on-tv.ps1.
[CmdletBinding()]
param([string]$TvAddress = '', [string]$PairAddress = '', [string]$Serial = '', [string]$WebDir = '', [switch]$SkipBuild)
& (Join-Path $PSScriptRoot '6-install-on-tv.ps1') -TvAddress $TvAddress -PairAddress $PairAddress -Serial $Serial -WebDir $WebDir -SkipBuild:$SkipBuild
