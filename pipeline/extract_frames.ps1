# Runs in: PowerShell (Windows). Needs ffmpeg + ffprobe on PATH (winget install Gyan.FFmpeg).
# Pulls evenly spaced, sharp JPEG frames out of a walk-around video for COLMAP.
#   .\extract_frames.ps1 -Video C:\scans\backyard.mp4 -Out C:\scans\backyard\images -Frames 300
param(
  [Parameter(Mandatory = $true)][string]$Video,
  [Parameter(Mandatory = $true)][string]$Out,
  [int]$Frames = 300,          # 200-600 is the sweet spot
  [int]$MaxWidth = 1920
)
$ErrorActionPreference = "Stop"
$duration = [double](& ffprobe -v error -show_entries format=duration -of csv=p=0 $Video)
if ($duration -le 0) { throw "Couldn't read the video duration from $Video" }
$fps = [math]::Round($Frames / $duration, 3)
New-Item -ItemType Directory -Force -Path $Out | Out-Null
Write-Host "Video is $([math]::Round($duration,1)) s; extracting at $fps fps → ~$Frames frames into $Out"
& ffmpeg -hide_banner -loglevel warning -i $Video -vf "fps=$fps,scale='min($MaxWidth,iw)':-2" -q:v 2 (Join-Path $Out "frame_%04d.jpg")
Write-Host "Done: $((Get-ChildItem $Out -Filter *.jpg).Count) frames"
