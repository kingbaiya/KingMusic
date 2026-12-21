param([Parameter(Mandatory=$true)][string]$Tools,[string]$Stage,[ValidatePattern('^[0-9]+\.[0-9]+\.[0-9]+$')][string]$Version)
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
if(!$Stage){$Stage=(Get-ChildItem package-build -Directory -Filter 'win-*' | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName}
if(!$Stage -or (Test-Path "$Stage\Project\data") -or (Get-ChildItem "$Stage\Music" -Force) -or !(Test-Path "$Stage\portable.flag")){throw 'invalid stage'}
$files=Get-ChildItem -LiteralPath $Stage -Recurse -File -Force
$rows=foreach($file in $files){
 $name=$file.FullName.Substring($Stage.Length+1)
 if($name -match '(?i)(^Music\\|^Project\\data\\|\.(p12|log|key|jks|sqlite|db)$|\.env$)'){throw 'unexpected user data'}
 'Delete "$INSTDIR\'+$name.Replace('$','$$')+'"'
}
$dirs=Get-ChildItem -LiteralPath $Stage -Recurse -Directory | Sort-Object { $_.FullName.Length } -Descending
$rows+=foreach($dir in $dirs){'RMDir "$INSTDIR\'+$dir.FullName.Substring($Stage.Length+1).Replace('$','$$')+'"'}
[IO.File]::WriteAllLines((Join-Path (Get-Location) 'package-build\remove-program.nsh'),[string[]]$rows,[Text.UTF8Encoding]::new($true))
$options=@("/DStage=$Stage")
if($Version){$options+="/DVersion=$Version"}
& "$Tools\nsis\makensis.exe" /V2 /INPUTCHARSET UTF8 @options desktop\Setup.nsi
if($LASTEXITCODE){throw 'installer'}
if($Version){
  Get-FileHash "release\KingMusic-*-$Version.*" | Where-Object Path -Match '\.(exe|zip|apk)$' | ForEach-Object { "$($_.Hash)  $([IO.Path]::GetFileName($_.Path))" } | Set-Content "release\SHA256SUMS-$Version.txt" -Encoding Ascii
  return
}
Set-Content 'release\version.txt' '0.4.0' -Encoding Ascii
Get-FileHash release\*.zip,release\*.apk,release\*.exe | ForEach-Object { "$($_.Hash)  $([IO.Path]::GetFileName($_.Path))" } | Set-Content release\SHA256SUMS.txt -Encoding Ascii
Get-Item release\*.zip,release\*.apk,release\*.exe | Select-Object Name,Length
