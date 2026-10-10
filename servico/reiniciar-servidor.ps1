# Reinicio SEGURO do servidor do Radar (para aplicar mudancas de codigo).
# So encerra o Node quando: o agente nao esta no meio de uma acao E nenhum video esta sendo gerado
# (matar o servidor durante a geracao perde o video e os creditos ja gastos). O vigia sobe o servidor de novo sozinho.
# Uso:  powershell -ExecutionPolicy Bypass -File servico\reiniciar-servidor.ps1  [-EsperaMaxSeg 1500]
param([int]$EsperaMaxSeg = 1500)
$ErrorActionPreference = 'Stop'
$base = 'http://127.0.0.1:3100'
$t0 = Get-Date
while ($true) {
  $motivo = $null
  try {
    $a = Invoke-RestMethod "$base/api/agente" -TimeoutSec 25
    if ($a.ocupado) { $motivo = "agente ocupado em '$($a.ocupado)'" }
    if (-not $motivo) {
      $v = (Invoke-RestMethod "$base/api/videos" -TimeoutSec 25).itens | Where-Object { $_.status -eq 'GERANDO' }
      if ($v) { $motivo = "video #$(($v | Select-Object -First 1).id) sendo gerado" }
    }
    if (-not $motivo) {
      $d = Invoke-RestMethod "$base/api/video-diario" -TimeoutSec 25
      if ($d.em_execucao) { $motivo = 'video diario em execucao' }
      $n = Invoke-RestMethod "$base/api/tiktok-negocio" -TimeoutSec 25
      if ($n.em_execucao) { $motivo = 'TikTok Negocio em execucao' }
      $f = Invoke-RestMethod "$base/api/fabrica" -TimeoutSec 25
      if (@($f.ativas).Count -gt 0) { $motivo = 'Fabrica de Reels em execucao (lote ou Reel avulso)' }
      $c = (Invoke-RestMethod "$base/api/carrosseis" -TimeoutSec 25).carrosseis | Where-Object { $_.status -eq 'GERANDO' }
      if ($c) { $motivo = "carrossel #$(($c | Select-Object -First 1).id) sendo gerado" }
    }
  } catch { $motivo = $null }   # servidor ja fora do ar: nada a proteger
  if (-not $motivo) { break }
  if (((Get-Date) - $t0).TotalSeconds -gt $EsperaMaxSeg) { "DESISTI: $motivo ha mais de $EsperaMaxSeg s. Nada foi reiniciado."; exit 1 }
  "aguardando: $motivo"; Start-Sleep -Seconds 15
}
try { $s = Invoke-RestMethod "$base/api/saude" -TimeoutSec 10; Stop-Process -Id $s.pid -Force } catch { 'servidor ja estava fora do ar' }
$t1 = Get-Date
do { Start-Sleep -Seconds 5; try { $h = Invoke-RestMethod "$base/api/saude" -TimeoutSec 5 } catch { $h = $null } } until ($h -or ((Get-Date) - $t1).TotalSeconds -gt 180)
if ($h) { "servidor no ar em $([int]((Get-Date) - $t1).TotalSeconds)s (PID $($h.pid), agente $($h.agente_iniciado))" } else { 'ATENCAO: servidor nao voltou em 180 s; veja logs\vigia.log'; exit 1 }
