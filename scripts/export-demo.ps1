param(
  [string]$InputJson = ".\tools\demo-generator\demo_tender_library.json",
  [string]$OutDir = ".\exports\demo-out",
  [string]$ZipPath = ".\exports\Imaginieur_Demo_Submission_Pack.zip"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Resolve-Python {
  if (Get-Command python -ErrorAction SilentlyContinue) { return @{ Exe="python"; Args=@() } }
  if (Get-Command py -ErrorAction SilentlyContinue)     { return @{ Exe="py";     Args=@("-3") } }
  throw "Python not found. Install Python 3.10+ and ensure 'python' or 'py' is on PATH."
}

function Strip-Utf8BomIfPresent([string]$Path) {
  if (!(Test-Path $Path)) { throw "Missing file: $Path" }

  # Read bytes, detect UTF-8 BOM (EF BB BF), rewrite without it
  $bytes = [System.IO.File]::ReadAllBytes($Path)
  if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
    Write-Host "UTF-8 BOM detected in $Path — rewriting without BOM..."
    $newBytes = $bytes[3..($bytes.Length-1)]
    [System.IO.File]::WriteAllBytes($Path, $newBytes)
  } else {
    Write-Host "No BOM detected in $Path"
  }
}

$py = Resolve-Python
$pyExe = $py.Exe
$pyArgs = $py.Args

$toolDir = (Resolve-Path ".\tools\demo-generator").Path
$venvDir = Join-Path $toolDir ".venv"

if (!(Test-Path $venvDir)) {
  Write-Host "Creating venv in $venvDir ..."
  & $pyExe @pyArgs -m venv $venvDir
  if ($LASTEXITCODE -ne 0) { throw "venv creation failed (exit $LASTEXITCODE)" }
}

$venvPy = Join-Path $venvDir "Scripts\python.exe"
if (!(Test-Path $venvPy)) { throw "Expected venv python at $venvPy" }

Write-Host "Installing Python deps..."
& $venvPy -m pip install --upgrade pip | Out-Null
& $venvPy -m pip install python-docx reportlab openpyxl pypdf | Out-Null
if ($LASTEXITCODE -ne 0) { throw "pip install failed (exit $LASTEXITCODE)" }

# Fix BOM in JSON (PowerShell-only fix)
Strip-Utf8BomIfPresent $InputJson

New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
New-Item -ItemType Directory -Path (Split-Path $ZipPath -Parent) -Force | Out-Null

$gen = Join-Path $toolDir "generate_submission_pack.py"
if (!(Test-Path $gen)) { throw "Missing generator script: $gen" }

Write-Host "Generating demo submission pack..."
& $venvPy $gen --input $InputJson --outdir $OutDir --zip $ZipPath
if ($LASTEXITCODE -ne 0) { throw "Generator failed with exit code $LASTEXITCODE" }

if (!(Test-Path $ZipPath)) { throw "ZIP not created: $ZipPath" }

Write-Host "✅ Done"
Write-Host ("OutDir: " + (Resolve-Path $OutDir))
Write-Host ("ZIP:    " + (Resolve-Path $ZipPath))
