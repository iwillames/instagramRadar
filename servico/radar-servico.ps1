# ============================================================
# Vigia do Radar Instagram (servico do Windows, sem depender do app Claude)
# - uma unica copia (mutex)
# - impede a suspensao por ociosidade enquanto roda (tela bloqueada nao para nada)
# - sobe o servidor Node oculto, com log em %USERPROFILE%\RadarInstagram\logs
#   (fora do AppData: o app Claude e MSIX e redireciona o AppData\Local dos processos dele)
# - confere /api/saude a cada 20 s; caiu ou travou -> reinicia
# - Chrome fechado -> reabre (a extensao do agente vive nele)
# Iniciado pela tarefa agendada "Radar Instagram - Servico" (servico\instalar-servico.ps1).
# ============================================================
$ErrorActionPreference = 'Continue'

$Raiz      = Split-Path -Parent $PSScriptRoot
$Porta     = 3100
$UrlSaude  = "http://127.0.0.1:$Porta/api/saude"
$Maquina   = 'DESKTOP-E3VLOJE'
$DirDados  = Join-Path $env:USERPROFILE 'RadarInstagram'
$DirLogs   = Join-Path $DirDados 'logs'
$LogVigia  = Join-Path $DirLogs 'vigia.log'
$ArqParar  = Join-Path $DirDados 'PARAR_SERVICO'   # crie este arquivo para o vigia parar sem reiniciar nada
$IntervaloSeg   = 20
$FalhasParaMatar = 4      # ~80 s sem resposta com processo vivo = travado
$CarenciaSeg    = 90      # tempo para o servidor subir antes de contar falhas
$ReabrirChrome  = $true

New-Item -ItemType Directory -Force -Path $DirLogs | Out-Null

function Log([string]$msg) {
  $linha = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  try { Add-Content -Path $LogVigia -Value $linha -Encoding UTF8 } catch { }
  try { if ((Get-Item $LogVigia).Length -gt 5MB) { Move-Item $LogVigia "$LogVigia.1" -Force } } catch { }
}

if ($env:COMPUTERNAME -ne $Maquina) { Log "Maquina $env:COMPUTERNAME nao e a $Maquina. Vigia nao sobe."; exit 0 }

# Uma unica copia do vigia
$criado = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\RadarInstagramVigia', [ref]$criado)
if (-not $criado) { exit 0 }

# Impede suspensao por ociosidade enquanto o vigia estiver vivo (nao mexe no plano de energia)
Add-Type -Namespace Radar -Name Energia -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
function ManterAcordado { [void][Radar.Energia]::SetThreadExecutionState([uint32]2147483649) }  # ES_CONTINUOUS | ES_SYSTEM_REQUIRED
ManterAcordado

function AcharNode {
  $cands = @()
  $cands += Get-ChildItem "$env:LOCALAPPDATA\Autodesk\webdeploy\production\*\NODEJS\node.exe" -ErrorAction SilentlyContinue
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd) { $cands += Get-Item $cmd.Source }
  $bons = foreach ($c in $cands) {
    try { $v = [version]((& $c.FullName --version) -replace '^v', ''); if ($v -ge [version]'22.5.0') { [pscustomobject]@{ Caminho = $c.FullName; Versao = $v } } } catch { }
  }
  ($bons | Sort-Object Versao -Descending | Select-Object -First 1).Caminho
}

function Saude {
  try {
    $r = Invoke-RestMethod -Uri $UrlSaude -TimeoutSec 10 -UseBasicParsing
    if ($r.ok) { return $r }
  } catch { }
  return $null
}

function PidNaPorta {
  try { (Get-NetTCPConnection -LocalPort $Porta -State Listen -ErrorAction Stop | Select-Object -First 1).OwningProcess } catch { $null }
}

function SubirServidor {
  $node = AcharNode
  if (-not $node) { Log 'ERRO: node.exe >= 22.5 nao encontrado.'; return $null }
  $carimbo = Get-Date -Format 'yyyyMMdd-HHmmss'
  $out = Join-Path $DirLogs "servidor-$carimbo.log"
  $err = Join-Path $DirLogs "servidor-$carimbo.err.log"
  # guarda so os 30 logs mais recentes
  Get-ChildItem $DirLogs -Filter 'servidor-*.log' | Sort-Object LastWriteTime -Descending | Select-Object -Skip 30 | Remove-Item -Force -ErrorAction SilentlyContinue
  # Banco tem de existir: se sumir, NAO subir (o servidor criaria um banco vazio e carregaria dados demo)
  if (-not (Test-Path (Join-Path $DirDados 'instagram.db'))) { Log "ERRO: banco $DirDados\instagram.db nao encontrado. Servidor NAO iniciado."; return $null }
  $p = Start-Process -FilePath $node -ArgumentList "`"$Raiz\src\server.js`"" -WorkingDirectory $Raiz -WindowStyle Hidden -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
  $script:pidServidor = $p.Id
  Log "Servidor iniciado: PID $($p.Id) ($node) log $out"
  return $p
}

function ChromeAberto { [bool](Get-Process chrome -ErrorAction SilentlyContinue) }
function AbrirChrome {
  $exe = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($exe) { Start-Process -FilePath $exe -WindowStyle Minimized; Log 'Chrome estava fechado: reaberto (extensao do agente).' }
  else { Log 'Chrome fechado e chrome.exe nao encontrado.' }
}

Log "Vigia iniciado (PID $PID, raiz $Raiz)."

# Ligou o PC com login automatico? Bloqueia a tela na primeira volta do vigia (o Radar sobe mesmo bloqueado). So quando o login automatico do Windows esta ativo e o PC acabou de ligar.
$autoLogon = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon' -ErrorAction SilentlyContinue).AutoAdminLogon -eq '1'
$ligadoHaMin = ((Get-Date) - (Get-CimInstance Win32_OperatingSystem).LastBootUpTime).TotalMinutes
$bloquearTela = $autoLogon -and $ligadoHaMin -lt 10
$inicioVigia = Get-Date
if ($bloquearTela) { Log "PC ligado ha $([int]$ligadoHaMin) min com login automatico: a tela sera bloqueada agora." }
$inicioServidor = [datetime]::MinValue
$falhas = 0
$chromeFechado = 0
$script:pidServidor = 0

while ($true) {
  try {
    if (Test-Path $ArqParar) { Log 'Arquivo PARAR_SERVICO encontrado: vigia encerrado (servidor nao foi tocado).'; break }
    ManterAcordado

    $s = Saude
    if ($s) {
      if ($falhas -gt 0) { Log "Servidor respondeu de novo (PID $($s.pid))." }
      $falhas = 0
    } else {
      $pidPorta = PidNaPorta
      $emCarencia = ((Get-Date) - $inicioServidor).TotalSeconds -lt $CarenciaSeg
      if (-not $pidPorta -and -not $emCarencia) {
        Log 'Servidor fora do ar (porta livre). Subindo.'
        # processo que ainda nao abriu a porta mas passou da carencia: mata antes de subir outro
        Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ProcessId -eq $script:pidServidor -or $_.CommandLine -match 'instagram-radar\\src\\server\.js' } | ForEach-Object { Log "Encerrando node sem porta PID $($_.ProcessId)"; Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
        SubirServidor | Out-Null
        $inicioServidor = Get-Date
        $falhas = 0
      } elseif ($pidPorta -and -not $emCarencia) {
        $falhas++
        Log "Servidor na porta (PID $pidPorta) sem responder ($falhas/$FalhasParaMatar)."
        $nomeDono = (Get-Process -Id $pidPorta -ErrorAction SilentlyContinue).ProcessName
        if ($nomeDono -ne 'node') { if ($falhas -eq 1) { Log "ATENCAO: porta $Porta ocupada por '$nomeDono' (nao e o Radar). Nada sera encerrado." } }
        elseif ($falhas -ge $FalhasParaMatar) {
          Log "Servidor travado: encerrando PID $pidPorta e subindo de novo."
          Stop-Process -Id $pidPorta -Force -ErrorAction SilentlyContinue
          Start-Sleep -Seconds 3
          SubirServidor | Out-Null
          $inicioServidor = Get-Date
          $falhas = 0
        }
      }
    }

    # Bloqueia logo (a tela bloqueada nao atrapalha o servidor nem o Chrome) para a sessao ficar exposta o minimo
    if ($bloquearTela) {
      Start-Process rundll32.exe -ArgumentList 'user32.dll,LockWorkStation'
      Log 'Tela bloqueada apos login automatico (Radar segue rodando).'
      $bloquearTela = $false
    }

    if ($ReabrirChrome) {
      if (ChromeAberto) { $chromeFechado = 0 } else { $chromeFechado++; if ($chromeFechado -eq 3) { AbrirChrome } }
    }
  } catch {
    Log "Erro no vigia: $($_.Exception.Message)"
  }
  Start-Sleep -Seconds $IntervaloSeg
}

[void][Radar.Energia]::SetThreadExecutionState([uint32]2147483648)
$mutex.ReleaseMutex()

