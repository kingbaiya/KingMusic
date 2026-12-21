Unicode True
!include "MUI2.nsh"
!ifdef Version
Name "KingMusic ${Version}"
OutFile "..\release\KingMusic-Setup-x64-${Version}.exe"
!else
Name "KingMusic 0.4"
OutFile "..\release\KingMusic-Setup-x64.exe"
!endif
InstallDir "$LOCALAPPDATA\Programs\KingMusic"
InstallDirRegKey HKCU "Software\KingMusic" "Install"
RequestExecutionLevel user
SetCompressor zlib
!define MUI_ICON "..\package-build\app.ico"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
Section "KingMusic"
 ReadRegStr $0 HKCU "Software\KingMusic" "Install"
 StrCmp $0 "" checkdir
 StrCmp $0 "$INSTDIR" checkdir
 MessageBox MB_OK "已有安装版本。请使用现有安装路径升级，或先卸载旧版。"
 Abort
 checkdir:
 IfFileExists "$INSTDIR\*.*" 0 ready
 IfFileExists "$INSTDIR\km-installed.flag" ready
 MessageBox MB_OK "请选一个空目录，以免覆盖现有文件。"
 Abort
 ready:
 SetOutPath "$INSTDIR"
 File /r "${Stage}\*.*"
 FileOpen $0 "$INSTDIR\km-installed.flag" w
 FileWrite $0 "KingMusic 0.4"
 FileClose $0
 CreateDirectory "$INSTDIR\Music"
 WriteUninstaller "$INSTDIR\Uninstall.exe"
 CreateShortCut "$DESKTOP\KingMusic.lnk" "$INSTDIR\KingMusic.exe"
 CreateShortCut "$SMPROGRAMS\KingMusic.lnk" "$INSTDIR\KingMusic.exe"
 WriteRegStr HKCU "Software\KingMusic" "Install" "$INSTDIR"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KingMusic" "DisplayName" "KingMusic"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KingMusic" "DisplayVersion" "0.4.0"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KingMusic" "DisplayIcon" "$INSTDIR\KingMusic.exe"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KingMusic" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd
!macro Unregister ext
 DeleteRegValue HKCU "Software\Classes\${ext}\OpenWithProgids" "KingMusic.Audio"
 DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\${ext}\shell\KingMusicAdd"
 DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\${ext}\shell\KingMusicPlay"
!macroend
Section "Uninstall"
 ReadRegStr $0 HKCU "Software\KingMusic" "Install"
 StrCmp $0 "$INSTDIR" +2
 Abort
 IfFileExists "$INSTDIR\km-installed.flag" +2
 Abort
 ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "KingMusic"
 StrCmp $0 '"$INSTDIR\KingMusic.exe"' 0 +2
 DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "KingMusic"
 ReadRegStr $0 HKCU "Software\Classes\KingMusic.Audio" "Owner"
 StrCmp $0 "$INSTDIR\KingMusic.exe" 0 keep
 !insertmacro Unregister ".mp3"
 !insertmacro Unregister ".wav"
 !insertmacro Unregister ".m4a"
 !insertmacro Unregister ".aac"
 !insertmacro Unregister ".wma"
 !insertmacro Unregister ".flac"
 DeleteRegKey HKCU "Software\Classes\KingMusic.Audio"
 keep:
 DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KingMusic"
 DeleteRegValue HKCU "Software\KingMusic" "Install"
 Delete "$DESKTOP\KingMusic.lnk"
 Delete "$SMPROGRAMS\KingMusic.lnk"
 !include "..\package-build\remove-program.nsh"
 Delete "$INSTDIR\Uninstall.exe"
 Delete "$INSTDIR\km-installed.flag"
 RMDir "$INSTDIR"
SectionEnd