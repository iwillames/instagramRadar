# Registra (ou atualiza) a tarefa agendada que mantem o Radar no ar.
# Uso:  powershell -ExecutionPolicy Bypass -File servico\instalar-servico.ps1
# Nao precisa de administrador: tarefa do proprio usuario, roda com a tela bloqueada.
$ErrorActionPreference = 'Stop'
$Nome = 'Radar Instagram - Servico'
$vbs = Join-Path $PSScriptRoot 'iniciar-oculto.vbs'
$usuario = "$env:USERDOMAIN\$env:USERNAME"

$acao = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\wscript.exe" -Argument "`"$vbs`""
$noLogon = New-ScheduledTaskTrigger -AtLogOn -User $usuario
# Rede de seguranca: a cada 5 min tenta de novo (se o vigia ja roda, a nova tentativa e ignorada)
$repetir = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 3650)
$ajustes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId $usuario -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $Nome -Action $acao -Trigger @($noLogon, $repetir) -Settings $ajustes -Principal $principal `
  -Description 'Mantem o Radar Instagram (WilPrintFlow) no ar: vigia que sobe/reinicia o servidor Node na porta 3100 e impede a suspensao.' -Force | Out-Null

Remove-Item (Join-Path $env:USERPROFILE 'RadarInstagram\PARAR_SERVICO') -ErrorAction SilentlyContinue
Start-ScheduledTask -TaskName $Nome
"Tarefa '$Nome' registrada e iniciada."
