# Para o Radar de proposito (manutencao). Para voltar: servico\instalar-servico.ps1
$ErrorActionPreference = 'Continue'
$dados = Join-Path $env:USERPROFILE 'RadarInstagram'
New-Item -ItemType File -Force -Path (Join-Path $dados 'PARAR_SERVICO') | Out-Null   # impede o vigia de subir de novo
Stop-ScheduledTask -TaskName 'Radar Instagram - Servico' -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'radar-servico\.ps1' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'server\.js' -and ($_.CommandLine -match 'instagram-radar\\src\\server\.js' -or (Get-NetTCPConnection -LocalPort 3100 -State Listen -ErrorAction SilentlyContinue).OwningProcess -contains $_.ProcessId) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
"Radar parado. Enquanto existir $dados\PARAR_SERVICO o vigia nao sobe."
