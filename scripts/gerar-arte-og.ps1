# Arte de compartilhamento (Open Graph) do WilPrintFlow v2: foto de fundo + texto exato. Uso: og2.ps1 <fundo.png> <saida.png>
Add-Type -AssemblyName System.Drawing
$W = 1200; $H = 630
$fundo = [System.Drawing.Image]::FromFile($args[0])
$bmp = New-Object System.Drawing.Bitmap $W, $H
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'; $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'

# recorte do fundo para 1200x630 (proporção 1,905), preservando o topo da impressora
$altRecorte = [int]($fundo.Width / ($W / $H))
$yRecorte = [int][Math]::Max(0, ($fundo.Height - $altRecorte) * 0.35)
$origem = New-Object System.Drawing.Rectangle 0, $yRecorte, $fundo.Width, $altRecorte
$g.DrawImage($fundo, (New-Object System.Drawing.Rectangle 0, 0, $W, $H), $origem, [System.Drawing.GraphicsUnit]::Pixel)

$preto   = [System.Drawing.Color]::FromArgb(255, 8, 8, 10)
$laranja = [System.Drawing.Color]::FromArgb(255, 255, 122, 0)
$branco  = [System.Drawing.Color]::White
$cinza   = [System.Drawing.Color]::FromArgb(255, 214, 217, 224)

# véu escuro à esquerda (legibilidade) e embaixo (faixa da oferta)
$r1 = New-Object System.Drawing.Rectangle 0, 0, 820, $H
$v1 = New-Object System.Drawing.Drawing2D.LinearGradientBrush $r1, ([System.Drawing.Color]::FromArgb(245, 8, 8, 10)), ([System.Drawing.Color]::FromArgb(0, 8, 8, 10)), 0.0
$g.FillRectangle($v1, $r1)
$r2 = New-Object System.Drawing.Rectangle 0, 470, $W, 160
$v2 = New-Object System.Drawing.Drawing2D.LinearGradientBrush $r2, ([System.Drawing.Color]::FromArgb(0, 8, 8, 10)), ([System.Drawing.Color]::FromArgb(235, 8, 8, 10)), 90.0
$g.FillRectangle($v2, $r2)

function Fonte($tam, $estilo) { New-Object System.Drawing.Font('Segoe UI', $tam, $estilo, [System.Drawing.GraphicsUnit]::Pixel) }
function Texto($t, $tam, $estilo, $cor, $x, $y) {
  $f = Fonte $tam $estilo; $b = New-Object System.Drawing.SolidBrush $cor
  $g.DrawString($t, $f, $b, [single]$x, [single]$y); $m = $g.MeasureString($t, $f); $f.Dispose(); $b.Dispose(); return $m
}
function Caixa($x, $y, $w, $h, $r, $cor) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath; $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90); $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90); $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90); $p.CloseFigure()
  $b = New-Object System.Drawing.SolidBrush $cor; $g.FillPath($b, $p); $b.Dispose(); $p.Dispose()
}
$B = [System.Drawing.FontStyle]::Bold; $N = [System.Drawing.FontStyle]::Regular

# marca: selo laranja com camadas + nome
Caixa 64 54 60 60 14 $laranja
$cam = New-Object System.Drawing.SolidBrush $preto
foreach ($i in 0..3) { $g.FillRectangle($cam, (78 + $i * 3), (96 - $i * 9), (32 - $i * 6), 6) }
$m = Texto 'Wil' 42 $B $branco 138 56
$null = Texto 'PrintFlow' 42 $B $laranja (138 + $m.Width - 13) 56

# título
$null = Texto 'Gestão para quem' 74 $B $branco 58 160
$null = Texto 'imprime em 3D' 74 $B $laranja 58 242

# benefícios
$y = 356
foreach ($linha in @('Custo real por peça, com energia e desgaste', 'Fila de produção com prazo e status', 'Orçamento com margem, sem planilha')) {
  Caixa 66 ($y + 11) 12 12 6 $laranja
  $null = Texto $linha 28 $N $cinza 92 $y
  $y += 44
}

# oferta e endereço
Caixa 58 538 446 58 29 $laranja
$null = Texto '14 dias grátis · sem cartão' 30 $B $preto 84 548
$f = Fonte 30 $B; $larg = $g.MeasureString('wilprintflow.com.br', $f).Width; $f.Dispose()
$null = Texto 'wilprintflow.com.br' 30 $B $branco ($W - $larg - 50) 548

$bmp.Save($args[1], [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose(); $fundo.Dispose()
"salvo: $($args[1]) ($([math]::Round((Get-Item $args[1]).Length / 1KB)) KB)"
