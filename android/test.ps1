param([Parameter(Mandatory=$true)][string]$Tools)
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
$env:JAVA_HOME=(Get-ChildItem "$tools\jdk17" -Directory | Select-Object -First 1).FullName; $env:Path="$env:JAVA_HOME\bin;"+$env:Path; $proj=(Get-Location).Path;Set-Location $tools; Set-Location robolab
$gen=(Get-ChildItem "$proj\package-build" -Directory -Filter 'android-*' | Sort-Object LastWriteTime -Descending|Select-Object -First 1).FullName
foreach($a in (Get-ChildItem deps\*.aar)){tar.exe -xf $a.FullName classes.jar;Copy-Item classes.jar -Destination ("deps\"+$a.BaseName+".jar") -Force}
$platform="$tools\platform\android-35\android.jar"
New-Item -ItemType Directory classes -Force|Out-Null
& javac.exe -encoding UTF-8 -source 8 -target 8 -cp "deps/*;$platform" -d classes "$proj\android\AccountVault.java" "$proj\android\Netease.java" "$proj\android\Studio.java" "$proj\android\Sound.java" "$proj\android\Widget.java" "$proj\android\Companion.java" "$proj\android\Home.java" "$proj\android\Skin.java" "$proj\android\RadioHome.java" "$proj\android\Player.java" "$proj\android\Online.java" "$proj\android\Sync.java" "$proj\android\TransferLink.java" "$proj\android\Lrc.java" "$gen\gen\app\kingmusic\player\R.java" "$proj\android\HomeTest.java" "$proj\android\Check.java"
if($LASTEXITCODE){throw 'compile'}
& java.exe "-Dfile.encoding=UTF-8" "-Drobolectric.usePreinstrumentedJars=false" "-Drobolectric.dependency.dir=$tools" -cp "classes;deps/*;$tools\android-all-15-robolectric-12650502.jar" org.junit.runner.JUnitCore app.kingmusic.player.HomeTest
$exitCode=$LASTEXITCODE
Set-Location -LiteralPath $proj
if($exitCode){throw 'Android tests failed'}