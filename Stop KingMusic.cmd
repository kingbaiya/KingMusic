@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -Command "$runtime = Join-Path (Get-Location) 'node.exe'; Get-Process -Name node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $runtime -and (netstat -ano -p tcp | Select-String -Pattern ('127\.0\.0\.1:17322\s+0\.0\.0\.0:0\s+\S+\s+' + $_.Id + '\s*$')) } | ForEach-Object { $marker = Join-Path (Get-Location) ('data\stop-' + $_.Id + '.flag'); [System.IO.File]::WriteAllText($marker, 'stop'); Stop-Process -Id $_.Id }"
