param([Parameter(Mandatory=$true)][string]$Tools,[string]$ApkName='KingMusic-Android.apk')
if ($ApkName -notmatch '^KingMusic-Android(?:-[0-9.]+)?\.apk$') {throw 'Invalid APK filename'}
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
$jdk=(Get-ChildItem "$Tools\jdk17" -Directory | Select-Object -First 1).FullName
$bin="$jdk\bin"
$bt="$Tools\build\android-15"
$lib="$Tools\platform\android-35\android.jar"
$dir=Join-Path (Get-Location) ('package-build\android-'+[Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path "$dir\res\drawable","$dir\gen","$dir\classes",'release' | Out-Null
New-Item -ItemType Directory -Force -Path "$dir\res\layout","$dir\res\xml"|Out-Null
Copy-Item android\widget.xml -Destination "$dir\res\layout"
Copy-Item android\provider.xml -Destination "$dir\res\xml"
Copy-Item android\logo.xml -Destination "$dir\res\drawable"
Copy-Item android\icons\*.xml -Destination "$dir\res\drawable"
function Invoke-BuildStep([string]$tool,[string[]]$options){
 & $tool @options
 if($LASTEXITCODE){throw "$tool failed"}
}
& .\android\node-build.ps1 $dir $jdk
New-Item -ItemType Directory -Force "$dir\assets" |Out-Null
Invoke-BuildStep ".\node.exe" @('scripts/build-netease.mjs')
Invoke-BuildStep ".\node_modules\@esbuild\win32-x64\esbuild.exe" @('android/netease.mjs','--bundle','--platform=node','--target=node18','--format=cjs',"--outfile=$dir\assets\account.cjs")
Copy-Item vendor\mobile-runtime\*.txt "$dir\assets"
Copy-Item vendor\music-together\LICENSE "$dir\assets\music-together-LICENSE.txt"
Copy-Item OPEN_SOURCE.md "$dir\assets"
Copy-Item node_modules\@neteasecloudmusicapienhanced\api\LICENSE "$dir\assets\netease-LICENSE.txt"
Invoke-BuildStep "$bt\aapt2.exe" @('compile','--dir',"$dir\res",'-o',"$dir\resources.zip")
Invoke-BuildStep "$bt\aapt2.exe" @('link','-o',"$dir\raw.apk",'-I',$lib,'--manifest','android\AndroidManifest.xml','--java',"$dir\gen","$dir\resources.zip")
Invoke-BuildStep "$bin\javac.exe" @('-encoding','UTF-8','-source','8','-target','8','-bootclasspath',"$bt\core-lambda-stubs.jar;$lib",'-d',"$dir\classes",'android\AccountVault.java','android\Netease.java','android\Studio.java','android\Widget.java','android\Sound.java','android\Companion.java','android\Home.java','android\Skin.java','android\RadioHome.java','android\Player.java','android\Lrc.java','android\Online.java','android\Sync.java','android\TransferLink.java',"$dir\gen\app\kingmusic\player\R.java")
Invoke-BuildStep "$bin\jar.exe" @('cf',"$dir\app.jar",'-C',"$dir\classes",'.')
Invoke-BuildStep "$bin\java.exe" @('-cp',"$bt\lib\d8.jar",'com.android.tools.r8.D8','--min-api','26','--lib',$lib,'--output',$dir,"$dir\app.jar")
Invoke-BuildStep "$bin\jar.exe" @('uf',"$dir\raw.apk",'-C',$dir,'classes.dex','-C',$dir,'lib','-C',$dir,'assets','LICENSE','-C','android','LUCIDE-LICENSE.txt')
Invoke-BuildStep "$bt\zipalign.exe" @('-P','16','4',"$dir\raw.apk","$dir\aligned.apk")
$key='data\signing\preview.p12'
$pass='data\signing\preview.secret.xml'
if(!(Test-Path $key)){
 New-Item -ItemType Directory -Force -Path data\signing | Out-Null
 $bytes=New-Object byte[] 32
 [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
 ConvertTo-SecureString ([Convert]::ToBase64String($bytes)) -AsPlainText -Force | Export-Clixml $pass
}
try{
 $env:KM_SIGN=([PSCredential]::new('app',(Import-Clixml $pass))).GetNetworkCredential().Password
 if(!(Test-Path $key)){
  Invoke-BuildStep "$bin\keytool.exe" @('-genkeypair','-storetype','PKCS12','-keystore',$key,'-storepass:env','KM_SIGN','-alias','preview','-keyalg','RSA','-keysize','3072','-validity','10000','-dname','CN=KingMusic Local Preview')
 }
 $apk=Join-Path 'release' $ApkName
 Invoke-BuildStep "$bin\java.exe" @('-jar',"$bt\lib\apksigner.jar",'sign','--ks',$key,'--ks-pass','env:KM_SIGN','--v4-signing-enabled','false','--out',$apk,"$dir\aligned.apk")
 Invoke-BuildStep "$bin\java.exe" @('-jar',"$bt\lib\apksigner.jar",'verify','--verbose',$apk)
 Invoke-BuildStep "$bt\zipalign.exe" @('-c','4',$apk)
 & "$bt\aapt.exe" dump badging $apk | Select-String 'package:|SdkVersion|permission|launchable'
}finally{$env:KM_SIGN=$null}