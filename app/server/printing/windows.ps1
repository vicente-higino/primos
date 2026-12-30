# Receive only structured UTF-8 data on stdin. The Windows queue owns roll size and cutter settings.
$ErrorActionPreference = 'Stop'
# Any error up to the first Print() ends without the line "printing", so the caller knows that nothing went out.
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
$job = [Console]::In.ReadToEnd() | ConvertFrom-Json
$queue = Get-Printer | Where-Object { $_.Name -ceq $job.queue }
if (!$queue -or $queue.DriverName -match 'pdf|xps|onenote|\bfax\b' -or $queue.PortName -match '^(file|portprompt|nul):?$') { exit 2 }
# Do not spool to an unplugged printer: the slip would come out later, after a retry or a backup already printed it.
$state = "$($queue.PrinterStatus)"
if ($state -match 'Offline') { exit 3 }
if ($state -match 'Paused|Error|Paper(Jam|Out|Problem)|DoorOpen|NotAvailable|UserIntervention|PendingDeletion') { exit 4 }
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
# Styles come from layout.ts: a letter for each line, b for bold and B for the largest.
$bold = [System.Drawing.Font]::new('Consolas', [single]$size, [System.Drawing.FontStyle]::Bold)
$big = [System.Drawing.Font]::new('Consolas', [single]($size + 7), [System.Drawing.FontStyle]::Bold)
$document.add_PrintPage({
  param($sender, $page)
  $g = $page.Graphics
  # Page units on a printer are hundredths of an inch, independent of head DPI.
  $y = 0
  while ($script:offset -lt $script:lines.Count) {
    $line = $script:lines[$script:offset]
    $face = switch -CaseSensitive ("$($script:style)"[$script:offset]) { 'B' { $big } 'b' { $bold } default { $font } }
    $height = [Math]::Ceiling($face.GetHeight([single]100))
    if ($y + $height -gt $area.Height) { break }
    $g.DrawString($line, $face, [System.Drawing.Brushes]::Black, [single]0, [single]$y)
    $script:offset++
    $y += $height
  }
  $more = $script:offset -lt $script:lines.Count
  # Three hundredths of an inch for each square, after the text. A code that cannot fit any page is left out.
  $side = 3 * $script:qr.Count
  if (!$more -and !$script:drawn -and $side -le $area.Width -and $side -le $area.Height) {
    if ($y + $side -le $area.Height) {
      $left = [int](($area.Width - $side) / 2)
      for ($row = 0; $row -lt $script:qr.Count; $row++) {
        # Runs instead of single squares, so rounding leaves no white lines inside a bar.
        foreach ($run in [regex]::Matches($script:qr[$row], '1+')) {
          $g.FillRectangle([System.Drawing.Brushes]::Black, $left + 3 * $run.Index, $y + 3 * $row, 3 * $run.Length, 3)
        }
      }
      $script:drawn = $true
    } else { $more = $true }
  }
  $page.HasMorePages = $more
})
$script:qr = @($job.qr | Where-Object { $_ })
try {
  [Console]::Out.WriteLine('printing')
  for ($i = 0; $i -lt @($job.slips).Count; $i++) {
    $script:lines = @($job.slips)[$i].Split([char]10)
    $script:style = @($job.styles)[$i]
    $script:offset = 0
    $script:drawn = $script:qr.Count -eq 0
    $document.Print()
  }
} finally {
  $font.Dispose()
  $bold.Dispose()
  $big.Dispose()
  $document.Dispose()
}
