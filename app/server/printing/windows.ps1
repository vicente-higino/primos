# Receive only structured UTF-8 data on stdin. The Windows queue owns roll size and cutter settings.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
$job = [Console]::In.ReadToEnd() | ConvertFrom-Json
$queue = Get-Printer | Where-Object { $_.Name -ceq $job.queue }
if (!$queue -or $queue.DriverName -match 'pdf|xps|onenote|\bfax\b' -or $queue.PortName -match '^(file|portprompt|nul):?$') { exit 2 }
# Do not spool to an unplugged printer: the slip would come out later, after a retry or a backup already printed it.
if ("$($queue.PrinterStatus)" -match 'Offline') { exit 3 }
Add-Type -AssemblyName System.Drawing
$document = [System.Drawing.Printing.PrintDocument]::new()
$document.PrinterSettings.PrinterName = $job.queue
if (!$document.PrinterSettings.IsValid -or $document.PrinterSettings.PrintToFile) { exit 2 }
$document.PrintController = [System.Drawing.Printing.StandardPrintController]::new()
$document.DocumentName = 'Primos'
$area = $document.DefaultPageSettings.PrintableArea
if ($area.Width -lt 120 -or $area.Height -lt 60) { exit 2 }
$size = if ($job.large) { 14 } else { 7 }
$font = [System.Drawing.Font]::new('Consolas', [single]$size)
$document.add_PrintPage({
  param($sender, $page)
  $g = $page.Graphics
  # Page units on a printer are hundredths of an inch, independent of head DPI.
  $height = [Math]::Ceiling($font.GetHeight([single]100))
  $y = 0
  while ($script:offset -lt $script:lines.Count -and $y + $height -le $area.Height) {
    $line = $script:lines[$script:offset]
    $g.DrawString($line, $font, [System.Drawing.Brushes]::Black, [single]0, [single]$y)
    $script:offset++
    $y += $height
  }
  $page.HasMorePages = $script:offset -lt $script:lines.Count
})
try {
  foreach ($slip in $job.slips) {
    $script:lines = $slip.Split([char]10)
    $script:offset = 0
    $document.Print()
  }
} finally {
  $font.Dispose()
  $document.Dispose()
}
