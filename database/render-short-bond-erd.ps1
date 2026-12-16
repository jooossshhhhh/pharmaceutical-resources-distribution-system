# High-Resolution Short Bond Paper ERD Renderer (300 DPI, 2550 x 3300 px)
# Crow's Foot Notation, Draw.io Native "Table 1" Format, Arial Font, Pure Entity Tables Only
Add-Type -AssemblyName System.Drawing

$width = 2550
$height = 3300
$scale = 3.0

$bmp = New-Object System.Drawing.Bitmap $width, $height
$bmp.SetResolution(300, 300)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic

$g.Clear([System.Drawing.Color]::White)

# Fonts
$fontHeader = New-Object System.Drawing.Font("Arial", 12.0, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Point)
$fontPkName = New-Object System.Drawing.Font("Arial", 11.5, [System.Drawing.FontStyle]"Bold, Underline", [System.Drawing.GraphicsUnit]::Point)
$fontColName = New-Object System.Drawing.Font("Arial", 11.0, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Point)
$fontPkFk = New-Object System.Drawing.Font("Arial", 10.5, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Point)
$fontCard = New-Object System.Drawing.Font("Arial", 9.5, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Point)

$brushBlack = [System.Drawing.Brushes]::Black
$brushHeaderBg = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(252, 252, 252))
$penBorder = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 2.5)
$penLine = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 2.0)
$penThin = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 1.4)
$penOuterFrame = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(160, 160, 160), 1.5)

# Outer Document Frame
$g.DrawRectangle($penOuterFrame, [float](10 * $scale), [float](8 * $scale), [float](($width - 20 * $scale)), [float](($height - 16 * $scale)))

# String Formats
$sfCenter = New-Object System.Drawing.StringFormat
$sfCenter.Alignment = [System.Drawing.StringAlignment]::Center
$sfCenter.LineAlignment = [System.Drawing.StringAlignment]::Center

$sfLeft = New-Object System.Drawing.StringFormat
$sfLeft.Alignment = [System.Drawing.StringAlignment]::Near
$sfLeft.LineAlignment = [System.Drawing.StringAlignment]::Center

$tables = @(
  # Column 1
  @{
    id = "facilities"; name = "Facilities"; x = 28; y = 35; w = 182;
    pk = "id"; fks = @();
    attrs = @("facility_name", "facility_code", "facility_type", "address", "status", "latitude", "longitude")
  },
  @{
    id = "profiles"; name = "Profiles"; x = 28; y = 245; w = 182;
    pk = "id"; fks = @("facility_id", "approved_by");
    attrs = @("first_name", "last_name", "email", "role", "status", "created_at")
  },
  @{
    id = "activity_logs"; name = "Activity Logs"; x = 28; y = 645; w = 182;
    pk = "id"; fks = @("user_id");
    attrs = @("action", "module", "details", "created_at")
  },
  @{
    id = "notifications"; name = "Notifications"; x = 28; y = 840; w = 182;
    pk = "id"; fks = @("user_id");
    attrs = @("title", "message", "is_read", "created_at")
  },

  # Column 2
  @{
    id = "medicines"; name = "Medicines"; x = 232; y = 35; w = 186;
    pk = "id"; fks = @();
    attrs = @("generic_name", "unit_of_measure", "dosage", "categories")
  },
  @{
    id = "facility_thresholds"; name = "Facility Thresholds"; x = 232; y = 195; w = 186;
    pk = "id"; fks = @("facility_id", "medicine_id");
    attrs = @("threshold", "is_custom")
  },
  @{
    id = "inventory"; name = "Inventory"; x = 232; y = 355; w = 186;
    pk = "id"; fks = @("facility_id", "medicine_id");
    attrs = @("batch_number", "brand_name", "po_number", "unit_cost", "quantity", "threshold", "date_received", "expiration_date", "status")
  },
  @{
    id = "stock_returns"; name = "Stock Returns"; x = 232; y = 645; w = 186;
    pk = "id"; fks = @("medicine_id", "facility_id", "submitted_by_id", "verified_by_id");
    attrs = @("lot_no", "medicine_name", "brand_name", "quantity", "unit_cost", "expiration_date", "reason", "status")
  },
  @{
    id = "forecasting"; name = "Forecasting"; x = 232; y = 945; w = 186;
    pk = "id"; fks = @("medicine_id", "facility_id");
    attrs = @("forecast_month", "predicted_quantity", "generated_at")
  },

  # Column 3
  @{
    id = "medicine_requests"; name = "Medicine Requests"; x = 440; y = 35; w = 190;
    pk = "id"; fks = @("requested_by", "facility_id", "approved_by");
    attrs = @("request_date", "status", "request_source")
  },
  @{
    id = "medicine_request_items"; name = "Medicine Request Items"; x = 440; y = 235; w = 190;
    pk = "id"; fks = @("request_id", "medicine_id");
    attrs = @("quantity")
  },
  @{
    id = "request_fulfillments"; name = "Request Fulfillments"; x = 440; y = 380; w = 190;
    pk = "id"; fks = @("request_id", "request_item_id", "source_inventory_id", "destination_inventory_id", "fulfilled_by");
    attrs = @("quantity", "fulfilled_at")
  },
  @{
    id = "other_programs"; name = "Other Programs"; x = 440; y = 600; w = 190;
    pk = "id"; fks = @("facility_id");
    attrs = @("program_name", "program_date", "status")
  },
  @{
    id = "program_medicines"; name = "Program Medicines"; x = 440; y = 765; w = 190;
    pk = "id"; fks = @("program_id", "medicine_id");
    attrs = @("quantity_used")
  },

  # Column 4
  @{
    id = "patients"; name = "Patients"; x = 652; y = 35; w = 172;
    pk = "id"; fks = @("facility_id");
    attrs = @("patient_code", "first_name", "last_name", "gender", "date_of_birth", "address")
  },
  @{
    id = "medicine_dispensing"; name = "Medicine Dispensing"; x = 652; y = 255; w = 172;
    pk = "id"; fks = @("patient_id", "facility_id", "medicine_id", "inventory_id", "dispensed_by");
    attrs = @("quantity", "needed_quantity", "dispense_date")
  },
  @{
    id = "patient_medicine_records"; name = "Patient Medicine Records"; x = 652; y = 495; w = 172;
    pk = "id"; fks = @("patient_id", "medicine_dispensing_id", "medicine_id", "dispensed_by");
    attrs = @("medicine_quantity", "date_stamp")
  }
)

$headerH = 26.0 * $scale
$pkRowH = 24.0 * $scale
$lineH = 17.0 * $scale
$pkW = 32.0 * $scale

$tblLookup = @{}
foreach ($t in $tables) {
  $totalCount = $t.fks.Count + $t.attrs.Count
  $attrH = [Math]::Max(26.0 * $scale, ($totalCount * $lineH) + (6.0 * $scale))
  $t.attrH = $attrH
  $t.h = $headerH + $pkRowH + $attrH
  $tblLookup[$t.id] = $t
}

function Draw-OneOne($g, $pen, $font, $brush, $x, $y, $dir) {
  $tickLen = 7.0 * $scale
  if ($dir -eq "down") {
    $y1 = $y + (5.0 * $scale)
    $y2 = $y + (10.0 * $scale)
    $g.DrawLine($pen, [float]($x - $tickLen), [float]$y1, [float]($x + $tickLen), [float]$y1)
    $g.DrawLine($pen, [float]($x - $tickLen), [float]$y2, [float]($x + $tickLen), [float]$y2)
    $g.DrawString("1..1", $font, $brush, [float]($x + (9.0 * $scale)), [float]($y1 - 2.0))
  } elseif ($dir -eq "up") {
    $y1 = $y - (5.0 * $scale)
    $y2 = $y - (10.0 * $scale)
    $g.DrawLine($pen, [float]($x - $tickLen), [float]$y1, [float]($x + $tickLen), [float]$y1)
    $g.DrawLine($pen, [float]($x - $tickLen), [float]$y2, [float]($x + $tickLen), [float]$y2)
    $g.DrawString("1..1", $font, $brush, [float]($x + (9.0 * $scale)), [float]($y2 - 2.0))
  } elseif ($dir -eq "right") {
    $x1 = $x + (5.0 * $scale)
    $x2 = $x + (10.0 * $scale)
    $g.DrawLine($pen, [float]$x1, [float]($y - $tickLen), [float]$x1, [float]($y + $tickLen))
    $g.DrawLine($pen, [float]$x2, [float]($y - $tickLen), [float]$x2, [float]($y + $tickLen))
    $g.DrawString("1..1", $font, $brush, [float]($x1 - 2.0), [float]($y - (14.0 * $scale)))
  } elseif ($dir -eq "left") {
    $x1 = $x - (5.0 * $scale)
    $x2 = $x - (10.0 * $scale)
    $g.DrawLine($pen, [float]$x1, [float]($y - $tickLen), [float]$x1, [float]($y + $tickLen))
    $g.DrawLine($pen, [float]$x2, [float]($y - $tickLen), [float]$x2, [float]($y + $tickLen))
    $g.DrawString("1..1", $font, $brush, [float]($x2 - (18.0 * $scale)), [float]($y - (14.0 * $scale)))
  }
}

function Draw-CrowsFoot($g, $pen, $font, $brush, $x, $y, $dir) {
  $spread = 8.0 * $scale
  $depth = 12.0 * $scale
  $crossOffset = 16.0 * $scale
  $tickLen = 7.0 * $scale

  if ($dir -eq "down") {
    $g.DrawLine($pen, [float]($x - $spread), [float]$y, [float]$x, [float]($y - $depth))
    $g.DrawLine($pen, [float]($x + $spread), [float]$y, [float]$x, [float]($y - $depth))
    $g.DrawLine($pen, [float]($x - $tickLen), [float]($y - $crossOffset), [float]($x + $tickLen), [float]($y - $crossOffset))
    $g.DrawString("1..*", $font, $brush, [float]($x + (9.0 * $scale)), [float]($y - (12.0 * $scale)))
  } elseif ($dir -eq "up") {
    $g.DrawLine($pen, [float]($x - $spread), [float]$y, [float]$x, [float]($y + $depth))
    $g.DrawLine($pen, [float]($x + $spread), [float]$y, [float]$x, [float]($y + $depth))
    $g.DrawLine($pen, [float]($x - $tickLen), [float]($y + $crossOffset), [float]($x + $tickLen), [float]($y + $crossOffset))
    $g.DrawString("1..*", $font, $brush, [float]($x + (9.0 * $scale)), [float]($y + (6.0 * $scale)))
  } elseif ($dir -eq "right") {
    $g.DrawLine($pen, [float]$x, [float]($y - $spread), [float]($x - $depth), [float]$y)
    $g.DrawLine($pen, [float]$x, [float]($y + $spread), [float]($x - $depth), [float]$y)
    $g.DrawLine($pen, [float]($x - $crossOffset), [float]($y - $tickLen), [float]($x - $crossOffset), [float]($y + $tickLen))
    $g.DrawString("1..*", $font, $brush, [float]($x - (26.0 * $scale)), [float]($y - (14.0 * $scale)))
  } elseif ($dir -eq "left") {
    $g.DrawLine($pen, [float]$x, [float]($y - $spread), [float]($x + $depth), [float]$y)
    $g.DrawLine($pen, [float]$x, [float]($y + $spread), [float]($x + $depth), [float]$y)
    $g.DrawLine($pen, [float]($x + $crossOffset), [float]($y - $tickLen), [float]($x + $crossOffset), [float]($y + $tickLen))
    $g.DrawString("1..*", $font, $brush, [float]($x + (10.0 * $scale)), [float]($y - (14.0 * $scale)))
  }
}

$relationships = @(
  @{
    fromDir = "down"; toDir = "down";
    pts = @(
      @{ x = 119; y = 35 + ($tblLookup["facilities"].h / $scale) },
      @{ x = 119; y = 245 }
    )
  },
  @{
    fromDir = "down"; toDir = "down";
    pts = @(
      @{ x = 119; y = 245 + ($tblLookup["profiles"].h / $scale) },
      @{ x = 119; y = 645 }
    )
  },
  @{
    fromDir = "left"; toDir = "right";
    pts = @(
      @{ x = 28; y = 346 },
      @{ x = 16; y = 346 },
      @{ x = 16; y = 914 },
      @{ x = 28; y = 914 }
    )
  },
  @{
    fromDir = "down"; toDir = "down";
    pts = @(
      @{ x = 325; y = 35 + ($tblLookup["medicines"].h / $scale) },
      @{ x = 325; y = 195 }
    )
  },
  @{
    fromDir = "down"; toDir = "down";
    pts = @(
      @{ x = 325; y = 195 + ($tblLookup["facility_thresholds"].h / $scale) },
      @{ x = 325; y = 355 }
    )
  },
  @{
    fromDir = "down"; toDir = "down";
    pts = @(
      @{ x = 325; y = 355 + ($tblLookup["inventory"].h / $scale) },
      @{ x = 325; y = 645 }
    )
  },
  @{
    fromDir = "down"; toDir = "down";
    pts = @(
      @{ x = 325; y = 645 + ($tblLookup["stock_returns"].h / $scale) },
      @{ x = 325; y = 945 }
    )
  },
  @{
    fromDir = "right"; toDir = "right";
    pts = @(
      @{ x = 210; y = 160 },
      @{ x = 221; y = 160 },
      @{ x = 221; y = 220 },
      @{ x = 232; y = 220 }
    )
  },
  @{
    fromDir = "right"; toDir = "right";
    pts = @(
      @{ x = 210; y = 200 },
      @{ x = 222; y = 200 },
      @{ x = 222; y = 406 },
      @{ x = 232; y = 406 }
    )
  },
  @{
    fromDir = "down"; toDir = "down";
    pts = @(
      @{ x = 535; y = 35 + ($tblLookup["medicine_requests"].h / $scale) },
      @{ x = 535; y = 235 }
    )
  },
  @{
    fromDir = "down"; toDir = "down";
    pts = @(
      @{ x = 535; y = 235 + ($tblLookup["medicine_request_items"].h / $scale) },
      @{ x = 535; y = 380 }
    )
  },
  @{
    fromDir = "right"; toDir = "right";
    pts = @(
      @{ x = 418; y = 100 },
      @{ x = 428; y = 100 },
      @{ x = 428; y = 291 },
      @{ x = 440; y = 291 }
    )
  },
  @{
    fromDir = "right"; toDir = "right";
    pts = @(
      @{ x = 418; y = 430 },
      @{ x = 440; y = 430 }
    )
  },
  @{
    fromDir = "down"; toDir = "down";
    pts = @(
      @{ x = 535; y = 600 + ($tblLookup["other_programs"].h / $scale) },
      @{ x = 535; y = 765 }
    )
  },
  @{
    fromDir = "right"; toDir = "right";
    pts = @(
      @{ x = 210; y = 53 },
      @{ x = 220; y = 53 },
      @{ x = 220; y = 20 },
      @{ x = 430; y = 20 },
      @{ x = 430; y = 639 },
      @{ x = 440; y = 639 }
    )
  },
  @{
    fromDir = "up"; toDir = "down";
    pts = @(
      @{ x = 137; y = 35 },
      @{ x = 137; y = 15 },
      @{ x = 738; y = 15 },
      @{ x = 738; y = 35 }
    )
  },
  @{
    fromDir = "down"; toDir = "down";
    pts = @(
      @{ x = 738; y = 35 + ($tblLookup["patients"].h / $scale) },
      @{ x = 738; y = 255 }
    )
  },
  @{
    fromDir = "down"; toDir = "down";
    pts = @(
      @{ x = 738; y = 255 + ($tblLookup["medicine_dispensing"].h / $scale) },
      @{ x = 738; y = 495 }
    )
  },
  @{
    fromDir = "right"; toDir = "right";
    pts = @(
      @{ x = 418; y = 534 },
      @{ x = 636; y = 534 },
      @{ x = 636; y = 336 },
      @{ x = 652; y = 336 }
    )
  }
)

# 1. Render Relationship Lines
foreach ($rel in $relationships) {
  $points = $rel.pts
  for ($i = 0; $i -lt ($points.Count - 1); $i++) {
    $p1 = $points[$i]
    $p2 = $points[$i+1]
    $g.DrawLine($penLine, [float]($p1.x * $scale), [float]($p1.y * $scale), [float]($p2.x * $scale), [float]($p2.y * $scale))
  }

  $startPt = $points[0]
  Draw-OneOne $g $penLine $fontCard $brushBlack ($startPt.x * $scale) ($startPt.y * $scale) $rel.fromDir

  $endPt = $points[$points.Count - 1]
  Draw-CrowsFoot $g $penLine $fontCard $brushBlack ($endPt.x * $scale) ($endPt.y * $scale) $rel.toDir
}

# 2. Render Tables in Table 1 Format
foreach ($t in $tables) {
  $tx = [float]($t.x * $scale)
  $ty = [float]($t.y * $scale)
  $tw = [float]($t.w * $scale)
  $th = [float]($t.h)

  # Table White Background
  $g.FillRectangle([System.Drawing.Brushes]::White, $tx, $ty, $tw, $th)

  # Header Box
  $rectHeader = New-Object System.Drawing.RectangleF $tx, $ty, $tw, $headerH
  $g.FillRectangle($brushHeaderBg, $rectHeader)
  $g.DrawRectangle($penThin, $tx, $ty, $tw, $headerH)
  $g.DrawString($t.name, $fontHeader, $brushBlack, $rectHeader, $sfCenter)

  # Row 1: PK Row (PK | <u>id</u>)
  $r1Y = $ty + $headerH
  $rectPkKey = New-Object System.Drawing.RectangleF $tx, $r1Y, $pkW, $pkRowH
  $g.DrawString("PK", $fontPkFk, $brushBlack, $rectPkKey, $sfCenter)

  $rectPkVal = New-Object System.Drawing.RectangleF ($tx + $pkW + (6.0 * $scale)), $r1Y, ($tw - $pkW - (8.0 * $scale)), $pkRowH
  $g.DrawString($t.pk, $fontPkName, $brushBlack, $rectPkVal, $sfLeft)

  # Divider line below PK row
  $g.DrawLine($penThin, $tx, ($r1Y + $pkRowH), ($tx + $tw), ($r1Y + $pkRowH))

  # Vertical divider line separating PK/FK from attribute names
  $g.DrawLine($penThin, [float]($tx + $pkW), [float]$r1Y, [float]($tx + $pkW), [float]($ty + $th))

  # Row 2: Attributes Compartment
  $r2Y = $r1Y + $pkRowH

  # Draw FK tags
  for ($f = 0; $f -lt $t.fks.Count; $f++) {
    $lineTop = $r2Y + ($f * $lineH)
    $rectFk = New-Object System.Drawing.RectangleF $tx, $lineTop, $pkW, $lineH
    $g.DrawString("FK", $fontPkFk, $brushBlack, $rectFk, $sfCenter)
  }

  # Draw Attributes list
  $allAttrs = @($t.fks) + @($t.attrs)
  for ($a = 0; $a -lt $allAttrs.Count; $a++) {
    $lineTop = $r2Y + ($a * $lineH)
    $rectAttr = New-Object System.Drawing.RectangleF ($tx + $pkW + (6.0 * $scale)), $lineTop, ($tw - $pkW - (8.0 * $scale)), $lineH
    $g.DrawString($allAttrs[$a], $fontColName, $brushBlack, $rectAttr, $sfLeft)
  }

  # Outer Table Border
  $g.DrawRectangle($penBorder, $tx, $ty, $tw, $th)
}

# Save High-Resolution 300 DPI PNG
$outPng = "d:\prds\database\prds_erd_short_bond.png"
$docPng = "d:\prds\documentation\2-Database\prds_erd_short_bond.png"
$artifactPng = "C:\Users\laroa\.gemini\antigravity\brain\25d778fe-c226-4ae1-b802-cb78fb389862\prds_erd_short_bond.png"

$bmp.Save($outPng, [System.Drawing.Imaging.ImageFormat]::Png)
Copy-Item $outPng $docPng -Force
Copy-Item $outPng $artifactPng -Force

$g.Dispose()
$bmp.Dispose()

Write-Output "SUCCESS: Saved High-Resolution Short Bond ERD in Table 1 format to $outPng, $docPng, and $artifactPng"
