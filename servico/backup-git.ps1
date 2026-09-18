# Backup diario do Radar no GitHub (privado): commit do que mudou + push.
# Tarefa agendada "Radar Instagram - Backup Git" (23:30). Log em %USERPROFILE%\RadarInstagram\logs\backup-git.log.
# Segredos nunca sobem: .env, chaves/ e dados/ estao no .gitignore, e o script aborta se achar cara de token no que vai subir.
$ErrorActionPreference = 'Continue'
$Raiz = Split-Path -Parent $PSScriptRoot
$Log  = Join-Path $env:USERPROFILE 'RadarInstagram\logs\backup-git.log'
$Git  = @("$env:ProgramFiles\Git\cmd\git.exe", "$env:ProgramFiles\Git\bin\git.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
function L([string]$m) { Add-Content -Path $Log -Value ('{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m) -Encoding UTF8 }

if (-not $Git) { L 'ERRO: git.exe nao encontrado'; exit 1 }
Set-Location $Raiz
& $Git add -A 2>&1 | Out-Null
$mudancas = & $Git status --porcelain
if ($mudancas) {
  # varredura de segredos no que esta prestes a subir (token Meta, Anthropic, Telegram)
  $suspeitos = & $Git diff --cached -U0 | Select-String -Pattern 'EAA[A-Za-z0-9]{30,}|sk-ant-[A-Za-z0-9_-]{20,}|[0-9]{8,10}:[A-Za-z0-9_-]{35}' | Select-Object -First 1
  if ($suspeitos) { & $Git reset -q; L "ABORTADO: texto com cara de token no commit ($($suspeitos.Line.Substring(0, [Math]::Min(60, $suspeitos.Line.Length)))...)"; exit 1 }
  $n = ($mudancas | Measure-Object).Count
  & $Git -c core.safecrlf=false commit -q -m "Backup automatico $(Get-Date -Format 'yyyy-MM-dd HH:mm') ($n arquivo(s))" 2>&1 | Out-Null
  L "Commit automatico com $n arquivo(s)"
} else {
  L 'Nada novo para commitar'
}
$saida = & $Git push origin main 2>&1
if ($LASTEXITCODE -eq 0) { L "Push OK: $(& $Git rev-parse --short HEAD)" } else { L "ERRO no push: $($saida -join ' | ')" }
