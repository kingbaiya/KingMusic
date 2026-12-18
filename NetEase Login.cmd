@echo off
cd /d "%~dp0"
title KingMusic - NetEase Music
".\node.exe" ".\src\server\accounts\netease-account.mjs" manual
if errorlevel 1 pause
