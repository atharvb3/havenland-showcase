# Capture pipeline: real place → Gaussian splat

Offline steps (not part of the app) that turn a piece of land into a splat file the 3D view can load. Every tool here is free.

The goal is one cleaned `.spz` (or `.ply`/`.sog`) in `data/splats/`, attached to a site in the app.

```
phone/drone video ─┬─ Path A: Scaniverse (on-device) ───────────────────────────┐
                   └─ Path B: ffmpeg frames → COLMAP poses → Brush/LichtFeld ───┴→ SuperSplat cleanup → data/splats/<site>.spz
```

No scan yet? `.\fetch_sample.ps1` downloads Spark's sample landscape (`sample-valley.spz`) so the viewer has something to show.

---

## 1. Capture well (both paths)

Most bad splats come from bad footage, not bad training.

- **Light:** overcast or open shade is best. Avoid noon sun (hard shadows) and golden hour (the light changes while you walk). Never shoot into the sun.
- **Walk slowly:** roughly half your normal walking pace. Motion blur ruins frames.
- **Overlap:** every part of the site should appear in many frames from different angles. Aim for 60–80% overlap between consecutive frames.
- **Pattern:** walk two loops. Do an outer loop around the site facing inward, then an inner loop facing outward. Add a few passes at different heights (phone at chest height, then held high).
- **Frames:** 200–600 sharp frames is the sweet spot. A 2–3 minute video is plenty.
- **Lock it:** lock exposure and focus if your camera app allows it. Turn off HDR and stabilization "zoom".
- **Avoid:** moving people, cars, and animals; long featureless walls; water and glass (they reflect and won't reconstruct well).
- **Scale reference:** put something of known size in the scene (a 1 m stick or a folding chair). Splats are not measurement-grade, but it helps you sanity-check block sizes later.

## 2a. Path A: phone only with Scaniverse (start here)

Scaniverse (Niantic) is free and processes the scan on the phone.

1. Install Scaniverse (iOS or Android). Choose **Splat** mode.
2. Scan using the capture tips above. For outdoor land, the "Large area" setting works best.
3. Let it process on-device (a few minutes).
4. **Share → Export → SPZ**. AirDrop or upload the file to your PC.
5. Go to step 3 (cleanup).

Backups: Polycam (free tier is 1 scan/month) or Luma AI (free tier; good with vegetation and sky).

## 2b. Path B: train locally (best quality, fully free)

Use this when you want more control or the phone result is mushy. The RTX 5090 Laptop GPU trains a 300-frame scene in minutes (not yet timed here), and the app draws a 4.4M-splat scan at 170+ fps (measured 2026-10-26).

### Frames (PowerShell)

```powershell
# winget install Gyan.FFmpeg   (once)
.\extract_frames.ps1 -Video C:\scans\backyard.mp4 -Out C:\scans\backyard\images -Frames 300
```

WSL2 equivalent: `./extract_frames.sh backyard.mp4 backyard/images 300`.

### Camera poses with COLMAP (WSL2)

```bash
sudo apt install colmap          # once (or build with CUDA for speed)
./run_colmap.sh /mnt/c/scans/backyard              # sequential matcher, for video
./run_colmap.sh /mnt/c/scans/backyard exhaustive   # for loose photos (<300)
```

The script writes `backyard/sparse/0/`. Check the "Registered images" line: it should be close to your frame count. If fewer than ~80% of frames register, recapture with more overlap, or try **VGGT** (Meta, free, gated on Hugging Face). VGGT produces poses from a handful of images in seconds.

Native Windows also works: download the COLMAP Windows release and run the same three commands with `COLMAP.bat`.

### Train

- **Brush** (Apache-2.0, recommended on Windows): download the Windows release and open the scene folder (`backyard/` with `images/` and `sparse/0/`). Train until the preview stops improving (often 15–30k steps), then export a `.ply`.
- **LichtFeld Studio** (GPL-3.0, CUDA 12.8+): faster on NVIDIA. Building from source is free; Windows prebuilts are donation-ware. It exports PLY, SPZ, and SOG.

## 3. Clean up in SuperSplat (always)

[SuperSplat](https://superspl.at/editor) is PlayCanvas's free browser editor (MIT).

1. Drag the `.ply`/`.spz` into the editor.
2. Delete floaters: use sphere or box select on the junk around the edges, then press Delete.
3. Crop to the site. A smaller file loads faster and frames better.
4. Level it: rotate the scene so the ground is flat. That makes the app's ground-plane estimate and block placement work much better.
5. Optionally color-grade.
6. **Export → SPZ** (smallest) or SOG.

## 4. Load it in Havenland

1. Copy the file to `data/splats/<site-name>.spz`. The folder is gitignored, so never commit splats. To share, upload to R2 and use the URL.
2. In the app, pick it from the splat list (or use **Open local file…** for a quick look).
3. If it shows upside down, toggle **Flip upright**.

Acceptance for this task: one real site (backyard, campus green, or a desert lot) scanned and loading in the viewer.
