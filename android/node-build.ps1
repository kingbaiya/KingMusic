param($dir,$jdk)
$ErrorActionPreference='Stop'
$cache = Join-Path (Get-Location) 'package-build'
# Pinned build inputs. No React Native UI or JS application is bundled.
function Fetch-Verified([string]$file,[string]$url,[string]$hash) {
  $target=Join-Path $cache $file
  if(!(Test-Path $target)){Invoke-WebRequest -UseBasicParsing $url -OutFile $target}
  if((Get-FileHash $target).Hash -ne $hash){throw "Unexpected checksum for $file"}
  return $target
}
$node=Fetch-Verified 'comapeo-nodejs-mobile-react-native-18.20.4-2.tgz' 'https://registry.npmjs.org/@comapeo/nodejs-mobile-react-native/-/nodejs-mobile-react-native-18.20.4-2.tgz' '152BFC41AED25951ADA96757BCE26DBFFB1772A7DAFE7B935660E0E9E387A2B1'
$react=Fetch-Verified 'react.aar' 'https://repo.maven.apache.org/maven2/com/facebook/react/react-android/0.78.2/react-android-0.78.2-release.aar' '8FA4ACB44BACFE71A14521B7AE536E52472E5CED5218C56FC9D3FEC7389B5062'
$compiler=Fetch-Verified 'oven-zig-win32-x64-0.12.0-dev.1286.tgz' 'https://registry.npmjs.org/@oven/zig-win32-x64/-/zig-win32-x64-0.12.0-dev.1286.tgz' 'B912E51EFF7D0DD51664CD087961CC2E01186331D62EFB457E79FF1298298359'
New-Item -Type Directory -Force "$cache\mobile-node","$cache\zig"|Out-Null
tar.exe -xf $node -C "$cache\mobile-node" package/android/libnode/bin package/LICENSE
if($LASTEXITCODE){throw 'mobile runtime'}
tar.exe -xf $react -C $cache 'jni/*/libc++_shared.so'
if($LASTEXITCODE){throw 'C++ runtime'}
tar.exe -xf $compiler -C "$cache\zig" package/zig.exe
if($LASTEXITCODE){throw 'compiler'}
$zig="$cache\zig\package\zig.exe"
$inc="$dir\inc"
New-Item -ItemType Directory -Force $inc | Out-Null
Set-Content "$inc\stdio.h" '' -Encoding ASCII
Set-Content "$inc\stdarg.h" 'typedef __builtin_va_list va_list;' -Encoding ASCII
Set-Content "$inc\jni_md.h" @'
#define JNIEXPORT __attribute__((visibility("default")))
#define JNIIMPORT
#define JNICALL
typedef int jint;
typedef long long jlong;
typedef signed char jbyte;
'@ -Encoding ASCII
foreach($abi in 'arm64-v8a','x86_64','armeabi-v7a') {
 $triple=@{'arm64-v8a'='aarch64-linux-android26';'x86_64'='x86_64-linux-android26';'armeabi-v7a'='armv7a-linux-androideabi26'}[$abi]
 $out="$dir\lib\$abi"
 New-Item -ItemType Directory -Force $out|Out-Null
 Copy-Item "$cache\mobile-node\package\android\libnode\bin\$abi\libnode.so","$cache\jni\$abi\libc++_shared.so" -Destination $out
 & $zig clang -cc1 -triple $triple -emit-obj -mrelocation-model pic -pic-level 2 -O2 -I "$jdk\include" -I $inc android/node-bridge.c -o "$dir\bridge.o"
 if($LASTEXITCODE){throw "JNI compile $abi"}
 & $zig ld.lld -shared -soname libkingnode.so -z max-page-size=16384 -z defs "$dir\bridge.o" "$out\libnode.so" -o "$out\libkingnode.so"
 if($LASTEXITCODE){throw "JNI link $abi"}
}
