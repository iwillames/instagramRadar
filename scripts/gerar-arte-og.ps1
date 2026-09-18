# Arte de compartilhamento (Open Graph) do WilPrintFlow: 1200x630, laranja/preto/branco, texto exato.
Add-Type -AssemblyName System.Drawing
$W = 1200; $H = 630
$bmp = New-Object System.Drawing.Bitmap $W, $H
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'; $g.InterpolationMode = 'HighQualityBicubic'

$preto   = [System.Drawing.Color]::FromArgb(255, 11, 11, 13)
$laranja = [System.Drawing.Color]::FromArgb(255, 255, 122, 0)
$laranja2 = [System.Drawing.Color]::FromArgb(255, 255, 160, 40)
$branco  = [System.Drawing.Color]::White
$cinza   = [System.Drawing.Color]::FromArgb(255, 176, 180, 190)
$grafite = [System.Drawing.Color]::FromArgb(255, 26, 27, 32)

# fundo preto com brilho laranja discreto no canto direito
$g.Clear($preto)
$caminho = New-Object System.Drawing.Drawing2D.GraphicsPath
$caminho.AddEllipse(640, -260, 900, 900)
$brilho = New-Object System.Drawing.Drawing2D.PathGradientBrush $caminho
$brilho.CenterColor = [System.Drawing.Color]::FromArgb(70, 255, 122, 0)
$brilho.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 255, 122, 0))
$g.FillPath($brilho, $caminho)

function Texto($t, $fonte, $tam, $estilo, $cor, $x, $y) {
  $f = New-Object System.Drawing.Font($fonte, $tam, $estilo, [System.Drawing.GraphicsUnit]::Pixel)
  $b = New-Object System.Drawing.SolidBrush $cor
  $g.DrawString($t, $f, $b, [single]$x, [single]$y)
  $m = $g.MeasureString($t, $f); $f.Dispose(); $b.Dispose(); return $m
}
function Caixa($x, $y, $w, $h, $r, $cor) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90); $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90); $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90); $p.CloseFigure()
  $b = New-Object System.Drawing.SolidBrush $cor; $g.FillPath($b, $p); $b.Dispose(); $p.Dispose()
}

# marca: quadrado laranja com "camadas" (peça impressa) + nome
Caixa 72 64 64 64 14 $laranja
$camada = New-Object System.Drawing.SolidBrush $preto
foreach ($i in 0..3) { $g.FillRectangle($camada, 88, (80 + $i * 10), (32 - $i * 0), 5) }
$g.FillRectangle($camada, 100, 72, 8, 8)
$null = Texto 'Wil' 'Segoe UI' 44 ([System.Drawing.FontStyle]::Bold) $branco 152 66
$mW = $g.MeasureString('Wil', (New-Object System.Drawing.Font('Segoe UI', 44, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)))
$null = Texto 'PrintFlow' 'Segoe UI' 44 ([System.Drawing.FontStyle]::Bold) $laranja (152 + $mW.Width - 14) 66

# título
$null = Texto 'Gestão para quem' 'Segoe UI' 76 ([System.Drawing.FontStyle]::Bold) $branco 66 178
$null = Texto 'imprime em 3D' 'Segoe UI' 76 ([System.Drawing.FontStyle]::Bold) $laranja 66 262

# benefícios
$y = 376
foreach ($linha in @('Custo real por peça, com energia e desgaste', 'Fila de produção com prazo e status', 'Orçamento com margem, sem planilha')) {
  Caixa 72 ($y + 10) 14 14 7 $laranja
  $null = Texto $linha 'Segoe UI' 30 ([System.Drawing.FontStyle]::Regular) $cinza 100 $y
  $y += 46
}

# faixa inferior com a oferta
$g.FillRectangle((New-Object System.Drawing.SolidBrush $grafite), 0, 540, $W, 90)
$g.FillRectangle((New-Object System.Drawing.SolidBrush $laranja), 0, 540, $W, 4)
Caixa 66 560 470 52 26 $laranja
$null = Texto '14 dias grátis · sem cartão' 'Segoe UI' 30 ([System.Drawing.FontStyle]::Bold) $preto 92 567
$null = Texto 'wilprintflow.com.br' 'Segoe UI' 30 ([System.Drawing.FontStyle]::Bold) $branco 870 567

# ilustração à direita: impressora estilizada imprimindo uma peça em camadas
$lin = New-Object System.Drawing.Pen($laranja, 8); $lin.LineJoin = 'Round'; $lin.StartCap = 'Round'; $lin.EndCap = 'Round'
$fina = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 90, 94, 104), 6)
$g.DrawRectangle($fina, 820, 150, 300, 330)          # moldura
$g.DrawLine($lin, 820, 215, 1120, 215)               # eixo X
$g.FillRectangle((New-Object System.Drawing.SolidBrush $branco), 945, 196, 50, 40)   # cabeçote
$bico = @((New-Object System.Drawing.Point 958, 236), (New-Object System.Drawing.Point 982, 236), (New-Object System.Drawing.Point 970, 258))
$g.FillPolygon((New-Object System.Drawing.SolidBrush $laranja), $bico)
$g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 60, 63, 72))), 850, 440, 240, 12)   # mesa
$larguras = @(170, 170, 150, 150, 120, 120, 90, 90, 60)
for ($i = 0; $i -lt $larguras.Count; $i++) {
  $lw = $larguras[$i]; $cor = if ($i % 2) { $laranja2 } else { $laranja }
  $g.FillRectangle((New-Object System.Drawing.SolidBrush $cor), (970 - $lw / 2), (424 - $i * 17), $lw, 14)
}

$saida = $args[0]
$bmp.Save($saida, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
"salvo: $saida ($([math]::Round((Get-Item $saida).Length / 1KB)) KB)"
