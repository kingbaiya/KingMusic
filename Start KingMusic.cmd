@echo off
cd /d "%~dp0"
title KingMusic
".\node.exe" ".\start.mjs"
if errorlevel 1 pause

