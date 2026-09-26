# Lâminas do carrossel do WilPrintFlow, 1080x1350 (4:5). Texto desenhado aqui, com os números vindos
# do Node (JSON), para não depender de IA escrever número nem de acento sobreviver a conversão.
# Uso: gerar-carrossel.ps1 <laminas.json> <pasta-de-saida>
Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'
$W = 1080; $H = 1350
$dados = Get-Content -Raw -Encoding UTF8 $args[0] | ConvertFrom-Json
$saida = $args[1]
if (-not (Test-Path $saida)) { New-Item -ItemType Directory -Path $saida | Out-Null }

$preto   = [System.Drawing.Color]::FromArgb(255, 8, 8, 10)
$grafite = [System.Drawing.Color]::FromArgb(255, 22, 23, 28)
$laranja = [System.Drawing.Color]::FromArgb(255, 255, 122, 0)
$branco  = [System.Drawing.Color]::White
$cinza   = [System.Drawing.Color]::FromArgb(255, 176, 181, 194)
$verde   = [System.Drawing.Color]::FromArgb(255, 74, 222, 128)

$B = [System.Drawing.FontStyle]::Bold; $N = [System.Drawing.FontStyle]::Regular

function Fonte($tam, $estilo) { New-Object System.Drawing.Font('Segoe UI', $tam, $estilo, [System.Drawing.GraphicsUnit]::Pixel) }
function Texto($g, $t, $tam, $estilo, $cor, $x, $y) {
  $f = Fonte $tam $estilo; $b = New-Object System.Drawing.SolidBrush $cor
  $g.DrawString($t, $f, $b, [single]$x, [single]$y)
  $m = $g.MeasureString($t, $f); $f.Dispose(); $b.Dispose(); return $m
}
function TextoCaixa($g, $t, $tam, $estilo, $cor, $x, $y, $larg) {
  $f = Fonte $tam $estilo; $b = New-Object System.Drawing.SolidBrush $cor
  $r = New-Object System.Drawing.RectangleF $x, $y, $larg, ($H - $y)
  $g.DrawString($t, $f, $b, $r)
  $m = $g.MeasureString($t, $f, [int]$larg); $f.Dispose(); $b.Dispose(); return $m
}
function Caixa($g, $x, $y, $w, $h, $r, $cor) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath; $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90); $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90); $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90); $p.CloseFigure()
  $b = New-Object System.Drawing.SolidBrush $cor; $g.FillPath($b, $p); $b.Dispose(); $p.Dispose()
}
# Marca no topo: selo laranja com as camadas da impressão + nome
function Marca($g) {
  Caixa $g 72 72 56 56 14 $laranja
  $cam = New-Object System.Drawing.SolidBrush $preto
  foreach ($i in 0..3) { $g.FillRectangle($cam, (85 + $i * 3), (112 - $i * 8), (30 - $i * 6), 5) }
  $cam.Dispose()
  $m = Texto $g 'Wil' 34 $B $branco 142 78
  Texto $g 'PrintFlow' 34 $N $cinza (142 + $m.Width - 8) 78 | Out-Null
}
# Marcador de posição no rodapé: bolinhas mostrando em qual lâmina o leitor está
function Passos($g, $i, $total) {
  $x = 72
  foreach ($k in 1..$total) {
    $cor = if ($k -eq $i) { $laranja } else { [System.Drawing.Color]::FromArgb(255, 60, 62, 70) }
    $b = New-Object System.Drawing.SolidBrush $cor
    $larg = if ($k -eq $i) { 28 } else { 10 }
    $g.FillRectangle($b, $x, ($H - 96), $larg, 10); $b.Dispose()
    $x += $larg + 10
  }
}

$n = 0
foreach ($lam in $dados.laminas) {
  $n++
  $bmp = New-Object System.Drawing.Bitmap $W, $H
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'; $g.PixelOffsetMode = 'HighQuality'
  $g.Clear($preto)

  # brilho laranja no canto superior direito, para a arte não ficar chapada
  $rg = New-Object System.Drawing.Drawing2D.GraphicsPath
  $rg.AddEllipse(620, -260, 760, 760)
  $pgb = New-Object System.Drawing.Drawing2D.PathGradientBrush $rg
  $pgb.CenterColor = [System.Drawing.Color]::FromArgb(70, 255, 122, 0)
  $pgb.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 255, 122, 0))
  $g.FillPath($pgb, $rg); $pgb.Dispose(); $rg.Dispose()

  Marca $g

  switch ($lam.tipo) {
    'capa' {
      Texto $g $lam.chapeu 30 $B $laranja 72 330 | Out-Null
      $m = TextoCaixa $g $lam.titulo 92 $B $branco 72 384 936
      $y = 384 + $m.Height + 30
      TextoCaixa $g $lam.linha 38 $N $cinza 72 $y 900 | Out-Null
      Caixa $g 72 ($H - 260) 520 96 24 $grafite
      Texto $g $lam.selo 34 $B $branco 104 ($H - 232) | Out-Null
    }
    'item' {
      Texto $g $lam.chapeu 28 $B $laranja 72 330 | Out-Null
      TextoCaixa $g $lam.titulo 72 $B $branco 72 384 936 | Out-Null
      Caixa $g 72 650 936 200 28 $grafite
      Texto $g $lam.valor 120 $B $laranja 112 682 | Out-Null
      TextoCaixa $g $lam.linha 36 $N $cinza 72 900 900 | Out-Null
    }
    'total' {
      Texto $g $lam.chapeu 28 $B $cinza 72 300 | Out-Null
      Texto $g $lam.antes 56 $N $cinza 72 352 | Out-Null
      Caixa $g 72 480 936 300 32 $grafite
      Texto $g 'CUSTO REAL' 30 $B $cinza 112 520 | Out-Null
      Texto $g $lam.valor 150 $B $laranja 112 570 | Out-Null
      Caixa $g 72 820 620 92 22 $laranja
      Texto $g $lam.destaque 40 $B $preto 104 844 | Out-Null
      TextoCaixa $g $lam.linha 36 $N $cinza 72 960 900 | Out-Null
    }
    'fecho' {
      TextoCaixa $g $lam.titulo 78 $B $branco 72 300 936 | Out-Null
      TextoCaixa $g $lam.linha 38 $N $cinza 72 560 900 | Out-Null
      Caixa $g 72 760 780 104 26 $laranja
      Texto $g $lam.selo 38 $B $preto 108 788 | Out-Null
      Texto $g $lam.rodape 32 $N $cinza 72 900 | Out-Null
    }
  }

  # rodapé fixo com o endereço da calculadora (a lâmina de fecho já traz o seu, em destaque)
  if ($lam.tipo -ne 'fecho') { Texto $g 'calculadora gratuita: wilprintflowapp.online/calculadora' 26 $N ([System.Drawing.Color]::FromArgb(255, 120, 124, 136)) 72 ($H - 150) | Out-Null }
  Passos $g $n $dados.laminas.Count
  $arq = Join-Path $saida ("lamina-{0:D2}.jpg" -f $n)
  $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
  $par = New-Object System.Drawing.Imaging.EncoderParameters 1
  $par.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 95
  $bmp.Save($arq, $codec, $par)
  $g.Dispose(); $bmp.Dispose()
  Write-Output $arq
}
