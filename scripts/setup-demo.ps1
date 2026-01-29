param(
  [string]$GeneratorZip = ".\_seed\Imaginieur_Demo_Generator_With_Seed.zip"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Ensure-Dir([string]$p) {
  if (!(Test-Path $p)) { New-Item -ItemType Directory -Path $p | Out-Null }
}

Ensure-Dir ".\tools\demo-generator"
Ensure-Dir ".\public\brand"

if (!(Test-Path $GeneratorZip)) {
  throw "Missing generator zip: $GeneratorZip`nDownload Imaginieur_Demo_Generator_With_Seed.zip from this chat and place it in .\_seed\"
}

# Unpack generator
Expand-Archive -Path $GeneratorZip -DestinationPath ".\tools\demo-generator" -Force

# Download a usable Imaginieur logo (white PNG) from the public site
$logoUrl = "https://imaginieur.com/wp-content/uploads/2025/02/1200x1200-white-transparent-without-gold-border-150x150.png"
$logoPath = ".\public\brand\imaginieur-logo-white.png"
Invoke-WebRequest -Uri $logoUrl -OutFile $logoPath

# Patch demo JSON so generator can embed the logo on covers/separators
$jsonPath = ".\tools\demo-generator\demo_tender_library.json"
if (Test-Path $jsonPath) {
  $obj = Get-Content $jsonPath -Raw | ConvertFrom-Json
  if (-not $obj.brand) { $obj | Add-Member -NotePropertyName brand -NotePropertyValue (@{}) }

  # Generator reads a filesystem path; we point at the file we just downloaded.
  $obj.brand | Add-Member -NotePropertyName logo_path -NotePropertyValue (Resolve-Path $logoPath).Path -Force

  # Keep the existing palette unless you want to match site CSS later
  $obj | ConvertTo-Json -Depth 50 | Set-Content -Path $jsonPath -Encoding UTF8
}

Write-Host "✅ Demo generator installed in tools\demo-generator"
Write-Host "✅ Logo saved to public\brand\imaginieur-logo-white.png"
Write-Host "✅ demo_tender_library.json patched with brand.logo_path"
