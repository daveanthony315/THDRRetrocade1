param(
  [string]$ZipPath = "C:\Users\David\Desktop\retrobak.zip",
  [string]$OutDir = "C:\Users\David\Desktop\THDR_TV_Test_SD",
  [int]$RomsPerSystem = 5,
  [string[]]$Systems = @("NES", "SNES", "GBA", "GENESIS", "ARCADE"),
  [string]$CopyToDrive = ""
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.Drawing

if (-not (Test-Path -LiteralPath $ZipPath)) {
  throw "Backup ZIP not found at $ZipPath. Pass -ZipPath <path-to-retrobak.zip>."
}

Write-Host "=== THDR RetroCade: CUBEGM Offline TV Test SD Builder ===" -ForegroundColor Cyan
Write-Host "Source ZIP : $ZipPath"
Write-Host "Output Dir : $OutDir"
Write-Host "Systems    : $($Systems -join ', ') ($RomsPerSystem sample ROMs each)"

if (Test-Path -LiteralPath $OutDir) {
  Remove-Item -LiteralPath $OutDir -Recurse -Force
}
New-Item -ItemType Directory -Path (Join-Path $OutDir "CUBEGM\SAVES") -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $OutDir "CUBEGM\STATES") -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $OutDir "ROMS") -Force | Out-Null

$zip = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
try {
  $firmwareCount = 0
  $romCounts = @{}
  foreach ($s in $Systems) { $romCounts[$s.ToUpper()] = 0 }
  $availableCores = New-Object System.Collections.Generic.HashSet[string]

  foreach ($entry in $zip.Entries) {
    if ([string]::IsNullOrEmpty($entry.Name)) { continue }

    $norm = $entry.FullName -replace '\\', '/'
    # Strip leading "retrobak/" prefix if present
    $rel = if ($norm -match '^[^/]+/(CUBEGM|ROMS)/(.+)$') { "$($Matches[1])/$($Matches[2])" }
           elseif ($norm -match '^(CUBEGM|ROMS)/(.+)$') { $norm }
           else { $null }
    if (-not $rel) { continue }

    # 1. Copy all essential CUBEGM boot firmware, cores, BIOS, UI, fonts, and sounds (skip large SAVES/STATES)
    if ($rel -like "CUBEGM/*") {
      if ($rel -like "CUBEGM/SAVES/*" -or $rel -like "CUBEGM/STATES/*") { continue }
      $dest = Join-Path $OutDir ($rel -replace '/', '\')
      New-Item -ItemType Directory -Path (Split-Path $dest -Parent) -Force | Out-Null
      [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $dest, $true)
      $firmwareCount++
      if ($rel -like "CUBEGM/CORES/*.so") {
        $null = $availableCores.Add($entry.Name.ToLower())
      }
      continue
    }

    # 2. Copy ROMS/ROOT.DAT and a small sample of ROMs per requested console
    if ($rel -ieq "ROMS/ROOT.DAT") {
      $dest = Join-Path $OutDir "ROMS\ROOT.DAT"
      [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $dest, $true)
      continue
    }

    if ($rel -match '^ROMS/([^/]+)/([^/]+)$') {
      $folder = $Matches[1]
      $file = $Matches[2]
      $key = $folder.ToUpper()
      if (-not $romCounts.ContainsKey($key)) { continue }

      $isMeta = $file -match '\.(xml|txt|dat)$'
      if (-not $isMeta -and $romCounts[$key] -ge $RomsPerSystem) { continue }

      $dest = Join-Path $OutDir "ROMS\$folder\$file"
      New-Item -ItemType Directory -Path (Split-Path $dest -Parent) -Force | Out-Null
      [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $dest, $true)
      if (-not $isMeta) {
        $romCounts[$key]++
      }
    }
  }
} finally {
  $zip.Dispose()
}

# 3. Back up original CONFIG.XML and write upgraded CONFIG.XML enabling all cores found in CUBEGM/CORES
$configPath = Join-Path $OutDir "CUBEGM\CORES\CONFIG.XML"
if (Test-Path -LiteralPath $configPath) {
  Copy-Item -LiteralPath $configPath -Destination "$configPath.orig" -Force
}

$allCoreDefs = @(
  @{ name="libemu_fbafast.so"; file="libemu_fbafast.so"; exts=@("ZIP") },
  @{ name="libemu_fba.so"; file="libemu_fba.so"; exts=@("ZIP") },
  @{ name="libemu_pgm.so"; file="libemu_pgm.so"; exts=@("ZIP","7Z") },
  @{ name="fbalpha2012"; file="libemu_fbalpha2012.so"; exts=@("ZIP") },
  @{ name="mame2000"; file="libemu_mame2000.so"; exts=@("ZIP") },
  @{ name="libemu_cps2.so"; file="libemu_cps2.so"; exts=@("ZIP") },
  @{ name="libemu_capcom.so"; file="libemu_capcom.so"; exts=@("ZIP") },
  @{ name="libemu_extend.so"; file="libemu_extend.so"; exts=@("ZIP") },
  @{ name="libemu_fba3100.so"; file="libemu_fba3100.so"; exts=@("ZIP") },
  @{ name="Snes9x"; file="libemu_snes9x.so"; exts=@("SMC","SFC","SWC","FIG") },
  @{ name="Snes9x 2005"; file="libemu_sfc.so"; exts=@("SMC","FIG","SFC","GD3","GD7","DX2","BSX","SWC") },
  @{ name="Snes9x 2010"; file="libemu_snes9x2010.so"; exts=@("SMC","FIG","SFC","GD3","GD7","DX2","BSX","SWC") },
  @{ name="mgba"; file="libemu_mgba.so"; exts=@("GBA","GB","GBC") },
  @{ name="gpSP"; file="libemu_gpsp.so"; exts=@("GBA") },
  @{ name="VBA-M"; file="libemu_vbam.so"; exts=@("GBA") },
  @{ name="picodrive"; file="libemu_md.so"; exts=@("BIN","GEN","SMD","MD","SMS","GG") },
  @{ name="FCEUmm"; file="libemu_nes.so"; exts=@("NES","FDS","UNIF","UNF") },
  @{ name="NEStopia"; file="libemu_nestopia.so"; exts=@("NES") },
  @{ name="Stella"; file="libemu_stella.so"; exts=@("A26") },
  @{ name="Atari5200"; file="libemu_a5200.so"; exts=@("A52","BIN","CAR") },
  @{ name="ProSystem"; file="libemu_prosystem.so"; exts=@("A78") },
  @{ name="Handy"; file="libemu_handy.so"; exts=@("LNX","LYX") },
  @{ name="NeoPop"; file="libemu_ngp.so"; exts=@("NGP","NGC","NPC") },
  @{ name="Mednafen PCE"; file="libemu_pce.so"; exts=@("PCE","SGX") },
  @{ name="WonderSwan"; file="libemu_wswan.so"; exts=@("WS","WSC") },
  @{ name="TGB Dual"; file="libemu_tgbdual.so"; exts=@("GB","GBC","SGB") }
)

$xmlLines = New-Object System.Collections.Generic.List[string]
$xmlLines.Add('<?xml version="1.0" encoding="utf-8" ?>')
foreach ($c in $allCoreDefs) {
  if ($availableCores.Count -gt 0 -and -not $availableCores.Contains($c.file.ToLower())) { continue }
  $xmlLines.Add('<core>')
  $xmlLines.Add("<emucore name=`"$($c.name)`" file=`"$($c.file)`" />")
  foreach ($e in $c.exts) {
    $xmlLines.Add("<supported_extensions>$e</supported_extensions>")
  }
  $xmlLines.Add('</core>')
  $xmlLines.Add('')
}
[System.IO.File]::WriteAllText($configPath, ($xmlLines -join "`r`n"), (New-Object System.Text.UTF8Encoding($false)))

# 4. Generate custom THDR RETROCADE boot logo matching original xgame-logo.bmp exact dimensions
$logoPath = Join-Path $OutDir "CUBEGM\xgame-logo.bmp"
$logoW = 1280
$logoH = 720
if (Test-Path -LiteralPath $logoPath) {
  Copy-Item -LiteralPath $logoPath -Destination "$logoPath.orig" -Force
  try {
    $origImg = [System.Drawing.Image]::FromFile($logoPath)
    $logoW = $origImg.Width
    $logoH = $origImg.Height
    $origImg.Dispose()
  } catch { }
}

$bmp = New-Object System.Drawing.Bitmap([int]$logoW, [int]$logoH, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
try {
  $rect = New-Object System.Drawing.Rectangle([int]0, [int]0, [int]$logoW, [int]$logoH)
  $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $rect,
    [System.Drawing.Color]::FromArgb(9, 13, 34),
    [System.Drawing.Color]::FromArgb(20, 32, 74),
    [float]90
  )
  $g.FillRectangle($bgBrush, $rect)
  $borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(250, 204, 21), [float][Math]::Max(4, [int]($logoH / 120)))
  $pad = [int]([Math]::Min($logoW, $logoH) * 0.05)
  $g.DrawRectangle($borderPen, [int]$pad, [int]$pad, [int]($logoW - ($pad * 2)), [int]($logoH - ($pad * 2)))

  $titleFont = New-Object System.Drawing.Font("Segoe UI", [float][Math]::Max(24, [int]($logoW / 18)), [System.Drawing.FontStyle]::Bold)
  $subFont = New-Object System.Drawing.Font("Segoe UI", [float][Math]::Max(14, [int]($logoW / 42)), [System.Drawing.FontStyle]::Bold)
  $sf = New-Object System.Drawing.StringFormat
  $sf.Alignment = [System.Drawing.StringAlignment]::Center
  $sf.LineAlignment = [System.Drawing.StringAlignment]::Center

  $cyanBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(0, 240, 255))
  $goldBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(250, 204, 21))
  $titleRect = New-Object System.Drawing.RectangleF([float]0, [float]($logoH * 0.30), [float]$logoW, [float]($logoH * 0.25))
  $subRect = New-Object System.Drawing.RectangleF([float]0, [float]($logoH * 0.54), [float]$logoW, [float]($logoH * 0.16))
  $g.DrawString("THDR RETROCADE", $titleFont, $cyanBrush, $titleRect, $sf)
  $g.DrawString("OFFLINE TV TEST EDITION", $subFont, $goldBrush, $subRect, $sf)
} finally {
  $g.Dispose()
  $bmp.Save($logoPath, [System.Drawing.Imaging.ImageFormat]::Bmp)
  $bmp.Dispose()
}

Write-Host ""
Write-Host "DONE! Minimal TV Test SD build created at: $OutDir" -ForegroundColor Green
Write-Host "  Firmware & core files copied : $firmwareCount"
Write-Host "  Boot logo generated          : xgame-logo.bmp (${logoW}x${logoH} 24-bit BMP)"
foreach ($kv in $romCounts.GetEnumerator()) {
  Write-Host "  Sample ROMs [$($kv.Key)] : $($kv.Value)"
}

if ($CopyToDrive) {
  $driveRoot = $CopyToDrive.TrimEnd('\') + '\'
  if (-not (Test-Path -LiteralPath $driveRoot)) {
    Write-Warning "Target drive $driveRoot was not found. Format your second SD card as FAT32 (MBR) first, then copy CUBEGM and ROMS from $OutDir to the root of the card."
  } else {
    Write-Host "Copying CUBEGM and ROMS to $driveRoot ..." -ForegroundColor Cyan
    Copy-Item -Path (Join-Path $OutDir "CUBEGM") -Destination $driveRoot -Recurse -Force
    Copy-Item -Path (Join-Path $OutDir "ROMS") -Destination $driveRoot -Recurse -Force
    Write-Host "Copied to $driveRoot! Safely eject the SD card and insert into your TV stick." -ForegroundColor Green
  }
} else {
  Write-Host ""
  Write-Host "Next steps:" -ForegroundColor Yellow
  Write-Host "  1. Format your SECOND SD card as FAT32 (MBR). (If it is >32 GB, use Rufus -> Non-bootable -> Large FAT32 -> MBR.)"
  Write-Host "  2. Copy both folders (CUBEGM and ROMS) from '$OutDir' directly to the root of the new SD card."
  Write-Host "  3. Safely eject, insert into your TV stick, and power on offline!"
}
