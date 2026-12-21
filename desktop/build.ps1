param([Parameter(Mandatory=$true)][string]$Tools,[switch]$Pack,[ValidatePattern('^[0-9]+\.[0-9]+\.[0-9]+$')][string]$Version)
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
$out=if($Version){"release\Windows-$Version"}else{'release\Windows'}
$zip=if($Version){"release\KingMusic-Windows-x64-$Version.zip"}else{'release\KingMusic-Windows-x64.zip'}
New-Item -ItemType Directory -Force -Path $out,'package-build' | Out-Null
$web="$Tools\web"
Copy-Item "$web\lib\net462\Microsoft.Web.WebView2.Core.dll","$web\lib\net462\Microsoft.Web.WebView2.WinForms.dll","$web\runtimes\win-x64\native\WebView2Loader.dll","$web\LICENSE.txt","$web\NOTICE.txt" -Destination $out
Copy-Item "$Tools\naudio\lib\net35\NAudio.dll",desktop\NAudio-LICENSE.txt -Destination $out
Add-Type -AssemblyName System.Drawing
$b=New-Object System.Drawing.Bitmap 64,64
$g=[System.Drawing.Graphics]::FromImage($b)
$g.Clear([System.Drawing.Color]::FromArgb(18,29,35))
$pen=New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(94,231,193)),6
$pen.StartCap='Round';$pen.EndCap='Round'
for($i=0;$i -lt 5;$i++){$h=@(7,16,22,13,6)[$i];$g.DrawLine($pen,10+$i*10,32+$h,14+$i*10,32-$h)}
$icon=[System.Drawing.Icon]::FromHandle($b.GetHicon())
$stream=[IO.File]::Create((Join-Path (Get-Location) 'package-build\app.ico'))
$icon.Save($stream);$stream.Close();$g.Dispose();$b.Dispose()
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /codepage:65001 /win32icon:package-build\app.ico /out:$out\KingMusic.exe /reference:$out\Microsoft.Web.WebView2.Core.dll /reference:$out\Microsoft.Web.WebView2.WinForms.dll /reference:$out\NAudio.dll /reference:System.Web.Extensions.dll /reference:System.Core.dll desktop\KingMusic.cs desktop\Native.cs desktop\Shell.cs
if($LASTEXITCODE){throw 'csc'}
if(!$Pack){return}
$stage=Join-Path (Get-Location) ('package-build\win-'+[Guid]::NewGuid().ToString('N'))
$project=Join-Path $stage 'Project'
New-Item -ItemType Directory -Path $project,"$stage\Music","$project\public\chunks" -Force|Out-Null
Copy-Item "$out\*" -Destination $stage
New-Item -ItemType File "$stage\portable.flag"|Out-Null
# Ship the runtime entry points and their modules. The UI is bundled in public.
Copy-Item node.exe,package.json,package-lock.json,LICENSE,OPEN_SOURCE.md,server.mjs,start.mjs,desktop-host.mjs -Destination $project
foreach ($folder in 'src\server','src\shared') {
  Get-ChildItem -LiteralPath $folder -File -Recurse |
    Where-Object { $_.Extension -in '.mjs','.js','.ts','.cjs' -and $_.Name -notmatch '\.(test|tmp|local|secret)\.' } |
    ForEach-Object {
      $relative = [IO.Path]::GetRelativePath((Get-Location).Path, $_.FullName)
      $target = Join-Path $project $relative
      New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
      Copy-Item -LiteralPath $_.FullName -Destination $target
    }
}
Copy-Item vendor -Recurse -Destination $project
New-Item -ItemType Directory "$project\node_modules"|Out-Null
# Only copy production packages. The NetEase SDK is already bundled with the allowed methods.
$runtime = .\node.exe -e "for(const [dir,pkg] of Object.entries(require('./package-lock.json').packages))if(/^node_modules\/(?:@[^/]+\/)?[^/]+$/.test(dir) && !pkg.dev)console.log(dir)"
if($LASTEXITCODE){throw 'runtime manifest'}
foreach ($item in $runtime){
  if(!(Test-Path -LiteralPath $item)){continue}
  $target=Join-Path $project $item
  New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
  Copy-Item -LiteralPath $item -Recurse -Destination $target
}
Copy-Item desktop\README.txt -Destination $stage
Get-ChildItem public -File | Where-Object Name -in "index.html","app.js","style.css","ui.css","explore.css","icon.svg","hero.png" | Copy-Item -Destination "$project\public"
$chunks= .\node.exe --input-type=module -e "import {buildClient} from './scripts/build.mjs';for(const k of Object.keys((await buildClient({write:false})).metafile.outputs))if(k.startsWith('public/chunks/')) console.log(k)"
if($LASTEXITCODE){throw 'client'}
foreach($item in $chunks){Copy-Item $item -Destination "$project\public\chunks"}
if(Test-Path "$project\data"){throw 'private data'}
tar.exe -a -cf $zip --exclude=*.log --exclude=*.p12 --exclude=*.key --exclude=*.sqlite --exclude=*.db --exclude=.env -C $stage .
if($LASTEXITCODE){throw 'zip'}
Write-Output $stage
if($Version){
  & "$PSScriptRoot\setup.ps1" -Tools $Tools -Stage $stage -Version $Version
}else{
  & "$PSScriptRoot\setup.ps1" -Tools $Tools -Stage $stage
}