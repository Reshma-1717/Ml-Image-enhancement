"""High-quality classical & automated AI-style image processing engine using Pillow, NumPy & SciPy."""
from __future__ import annotations

import io
import math
import time
from dataclasses import dataclass, field
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageOps
from scipy import ndimage


@dataclass
class EnhancementParams:
    # Geometry
    crop_x: float = 0.0
    crop_y: float = 0.0
    crop_w: float = 1.0
    crop_h: float = 1.0
    rotate: float = 0.0
    flip_h: bool = False
    flip_v: bool = False
    resize_width: int | None = None
    resize_height: int | None = None

    # Core adjustments (-100..100 or 0..100)
    brightness: float = 0.0         # -100..100
    contrast: float = 0.0           # -100..100
    adaptive_contrast: float = 0.0  # 0..100 (Tone)
    portrait_light: float = 0.0     # 0..100
    black_point: float = 0.0        # -100..100
    white_point: float = 0.0        # -100..100
    highlights: float = 0.0         # -100..100
    shadows: float = 0.0            # -100..100
    saturation: float = 0.0         # -100..100
    temperature: float = 0.0        # -100..100 (Warmth: cool..warm)
    tint: float = 0.0               # -100..100 (green..magenta)
    skin_tone: float = 0.0          # -100..100
    vignette: float = 0.0           # 0..100
    color_r: float = 0.0            # -100..100
    color_g: float = 0.0            # -100..100
    color_b: float = 0.0            # -100..100 (Blue tone)
    sharpen: float = 0.0            # 0..100
    denoise: float = 0.0            # 0..100

    # Filters
    filter_name: str = "none"
    filter_strength: float = 100.0  # 0..100

    # AI-assisted operations
    ai_enhance: bool = False
    upscale_factor: int = 1       # 1, 2, or 4
    remove_bg: bool = False
    bg_sensitivity: float = 50.0  # 10..90

    # Extra info
    extras: dict[str, Any] = field(default_factory=dict)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "EnhancementParams":
        def fnum(key: str, default: float, lo: float, hi: float) -> float:
            try:
                v = float(data.get(key, default))
            except (TypeError, ValueError):
                v = default
            return max(lo, min(hi, v))

        def inum(key: str) -> int | None:
            raw = data.get(key)
            if raw in (None, "", 0, "0"):
                return None
            try:
                v = int(raw)
                return v if v > 0 else None
            except (TypeError, ValueError):
                return None

        upscale = 1
        try:
            u = int(data.get("upscale_factor", 1))
            if u in (1, 2, 4):
                upscale = u
        except (TypeError, ValueError):
            upscale = 1

        filt = str(data.get("filter_name", "none") or "none").lower().strip()
        if filt not in AVAILABLE_FILTERS:
            filt = "none"

        return cls(
            crop_x=fnum("crop_x", 0.0, 0.0, 0.95),
            crop_y=fnum("crop_y", 0.0, 0.0, 0.95),
            crop_w=fnum("crop_w", 1.0, 0.05, 1.0),
            crop_h=fnum("crop_h", 1.0, 0.05, 1.0),
            rotate=fnum("rotate", 0.0, -360.0, 360.0),
            flip_h=bool(data.get("flip_h", False)),
            flip_v=bool(data.get("flip_v", False)),
            resize_width=inum("resize_width"),
            resize_height=inum("resize_height"),
            brightness=fnum("brightness", 0.0, -100.0, 100.0),
            contrast=fnum("contrast", 0.0, -100.0, 100.0),
            adaptive_contrast=fnum("adaptive_contrast", 0.0, 0.0, 100.0),
            portrait_light=fnum("portrait_light", 0.0, 0.0, 100.0),
            black_point=fnum("black_point", 0.0, -100.0, 100.0),
            white_point=fnum("white_point", 0.0, -100.0, 100.0),
            highlights=fnum("highlights", 0.0, -100.0, 100.0),
            shadows=fnum("shadows", 0.0, -100.0, 100.0),
            saturation=fnum("saturation", 0.0, -100.0, 100.0),
            temperature=fnum("temperature", 0.0, -100.0, 100.0),
            tint=fnum("tint", 0.0, -100.0, 100.0),
            skin_tone=fnum("skin_tone", 0.0, -100.0, 100.0),
            vignette=fnum("vignette", 0.0, 0.0, 100.0),
            color_r=fnum("color_r", 0.0, -100.0, 100.0),
            color_g=fnum("color_g", 0.0, -100.0, 100.0),
            color_b=fnum("color_b", 0.0, -100.0, 100.0),
            sharpen=fnum("sharpen", 0.0, 0.0, 100.0),
            denoise=fnum("denoise", 0.0, 0.0, 100.0),
            filter_name=filt,
            filter_strength=fnum("filter_strength", 100.0, 0.0, 100.0),
            ai_enhance=bool(data.get("ai_enhance", False)),
            upscale_factor=upscale,
            remove_bg=bool(data.get("remove_bg", False)),
            bg_sensitivity=fnum("bg_sensitivity", 50.0, 10.0, 90.0),
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "crop_x": self.crop_x,
            "crop_y": self.crop_y,
            "crop_w": self.crop_w,
            "crop_h": self.crop_h,
            "rotate": self.rotate,
            "flip_h": self.flip_h,
            "flip_v": self.flip_v,
            "resize_width": self.resize_width,
            "resize_height": self.resize_height,
            "brightness": self.brightness,
            "contrast": self.contrast,
            "adaptive_contrast": self.adaptive_contrast,
            "portrait_light": self.portrait_light,
            "black_point": self.black_point,
            "white_point": self.white_point,
            "highlights": self.highlights,
            "shadows": self.shadows,
            "saturation": self.saturation,
            "temperature": self.temperature,
            "tint": self.tint,
            "skin_tone": self.skin_tone,
            "vignette": self.vignette,
            "color_r": self.color_r,
            "color_g": self.color_g,
            "color_b": self.color_b,
            "sharpen": self.sharpen,
            "denoise": self.denoise,
            "filter_name": self.filter_name,
            "filter_strength": self.filter_strength,
            "ai_enhance": self.ai_enhance,
            "upscale_factor": self.upscale_factor,
            "remove_bg": self.remove_bg,
            "bg_sensitivity": self.bg_sensitivity,
        }


AVAILABLE_FILTERS = {
    "none",
    "vivid",
    "warm",
    "cool",
    "grayscale",
    "sepia",
    "vintage",
    "dramatic",
    "cyberpunk",
    "soft_glow",
    "sketch",
    "vista",
    "honey",
    "isla",
    "clay",
    "metro",
}


def validate_and_open_image(raw_bytes: bytes, allowed_formats: list[str]) -> tuple[Image.Image, str]:
    """Validate actual image contents with Pillow and normalize EXIF orientation."""
    try:
        img = Image.open(io.BytesIO(raw_bytes))
        img.load()
    except Exception as exc:
        raise ValueError("Uploaded file is not a valid image.") from exc

    detected = (img.format or "").lower()
    if detected == "jpeg":
        normalized_fmt = "jpeg"
    elif detected in ("png", "webp", "jpg"):
        normalized_fmt = detected
    else:
        raise ValueError(f"Unsupported image format: {detected or 'unknown'}. Allowed: JPG, JPEG, PNG, WEBP.")

    allowed_set = {f.lower() for f in allowed_formats}
    if normalized_fmt == "jpeg" and ("jpg" not in allowed_set and "jpeg" not in allowed_set):
        raise ValueError("JPEG format is currently disabled by administrator settings.")
    if normalized_fmt != "jpeg" and normalized_fmt not in allowed_set:
        raise ValueError(f"{normalized_fmt.upper()} format is currently disabled by administrator settings.")

    img = ImageOps.exif_transpose(img)
    return img, normalized_fmt


def _split_rgb_alpha(img: Image.Image) -> tuple[np.ndarray, np.ndarray | None]:
    has_alpha = img.mode in ("RGBA", "LA") or ("transparency" in img.info)
    rgba = img.convert("RGBA") if has_alpha else img.convert("RGB")
    arr = np.asarray(rgba, dtype=np.float32)
    if has_alpha:
        return arr[:, :, :3], arr[:, :, 3]
    return arr, None


def _merge_rgb_alpha(rgb: np.ndarray, alpha: np.ndarray | None) -> Image.Image:
    rgb_u8 = np.clip(rgb, 0, 255).astype(np.uint8)
    if alpha is not None:
        a_u8 = np.clip(alpha, 0, 255).astype(np.uint8)
        return Image.fromarray(np.dstack([rgb_u8, a_u8]), mode="RGBA")
    return Image.fromarray(rgb_u8, mode="RGB")


def _apply_geometry(img: Image.Image, p: EnhancementParams, max_output_pixels: int) -> Image.Image:
    # Crop
    if p.crop_x > 0.001 or p.crop_y > 0.001 or p.crop_w < 0.999 or p.crop_h < 0.999:
        w, h = img.size
        left = int(round(w * p.crop_x))
        top = int(round(h * p.crop_y))
        right = int(round(min(w, w * (p.crop_x + p.crop_w))))
        bottom = int(round(min(h, h * (p.crop_y + p.crop_h))))
        if right - left >= 8 and bottom - top >= 8:
            img = img.crop((left, top, right, bottom))

    # Flip
    if p.flip_h:
        img = ImageOps.mirror(img)
    if p.flip_v:
        img = ImageOps.flip(img)

    # Rotate
    if abs(p.rotate % 360) > 0.01:
        angle = p.rotate % 360
        if abs(angle - 90) < 0.01:
            img = img.transpose(Image.Transpose.ROTATE_270)
        elif abs(angle - 180) < 0.01:
            img = img.transpose(Image.Transpose.ROTATE_180)
        elif abs(angle - 270) < 0.01:
            img = img.transpose(Image.Transpose.ROTATE_90)
        else:
            rgba = img.convert("RGBA")
            img = rgba.rotate(-p.rotate, resample=Image.Resampling.BICUBIC, expand=True)

    # Resize
    if p.resize_width or p.resize_height:
        cur_w, cur_h = img.size
        target_w = p.resize_width or max(1, int(round(cur_w * (p.resize_height / cur_h))))
        target_h = p.resize_height or max(1, int(round(cur_h * (p.resize_width / cur_w))))
        target_w = max(8, min(target_w, 8000))
        target_h = max(8, min(target_h, 8000))
        if target_w * target_h <= max_output_pixels:
            img = img.resize((target_w, target_h), Image.Resampling.LANCZOS)

    return img


def _edge_preserving_denoise(rgb: np.ndarray, strength: float) -> np.ndarray:
    """Fast edge-preserving noise reduction blending bilateral-style gradient gating."""
    if strength <= 0:
        return rgb
    s = np.clip(strength / 100.0, 0.0, 1.0)
    sigma = 0.65 + s * 1.9
    smooth = np.empty_like(rgb)
    for c in range(3):
        smooth[:, :, c] = ndimage.gaussian_filter(rgb[:, :, c], sigma=sigma)

    # Compute local luminance edge strength to preserve sharp boundaries
    lum = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    gx = ndimage.sobel(lum, axis=1)
    gy = ndimage.sobel(lum, axis=0)
    grad = np.hypot(gx, gy)
    edge_thresh = 28.0 + (1.0 - s) * 24.0
    edge_mask = np.exp(-((grad / edge_thresh) ** 2))[:, :, None]

    # Stronger smoothing in flat noisy areas, gentle retention on edges
    blend = edge_mask * (0.35 + 0.60 * s)
    return rgb * (1.0 - blend) + smooth * blend


def _remove_background(rgb: np.ndarray, sensitivity: float) -> np.ndarray:
    """Salient subject background removal using border color modeling & flood-connected mask."""
    h, w, _ = rgb.shape
    sens = np.clip(sensitivity / 100.0, 0.1, 0.9)

    # Collect border pixels to estimate dominant background color(s)
    border = max(3, min(h, w) // 25)
    top = rgb[:border, :, :].reshape(-1, 3)
    bottom = rgb[h - border:, :, :].reshape(-1, 3)
    left = rgb[:, :border, :].reshape(-1, 3)
    right = rgb[:, w - border:, :].reshape(-1, 3)
    samples = np.concatenate([top, bottom, left, right], axis=0)

    # Downsample border points for fast multi-seed color distance modeling
    stride = max(1, len(samples) // 240)
    palette = samples[::stride]

    # Compute weighted perceptual color distance (approx. redmean) to closest border cluster
    # Also compute median border color for fast vectorization on large images
    med_bg = np.median(palette, axis=0)
    corners = np.array([
        np.median(rgb[:border, :border, :].reshape(-1, 3), axis=0),
        np.median(rgb[:border, w - border:, :].reshape(-1, 3), axis=0),
        np.median(rgb[h - border:, :border, :].reshape(-1, 3), axis=0),
        np.median(rgb[h - border:, w - border:, :].reshape(-1, 3), axis=0),
        med_bg,
    ], dtype=np.float32)

    # Distance to nearest corner/border color prototype
    dists = np.full((h, w), 1e9, dtype=np.float32)
    for proto in corners:
        dr = rgb[:, :, 0] - proto[0]
        dg = rgb[:, :, 1] - proto[1]
        db = rgb[:, :, 2] - proto[2]
        rmean = 0.5 * (rgb[:, :, 0] + proto[0])
        d = np.sqrt((2.0 + rmean / 256.0) * dr * dr + 4.0 * dg * dg + (2.0 + (255.0 - rmean) / 256.0) * db * db)
        dists = np.minimum(dists, d)

    # Estimate natural border variance to adapt threshold automatically
    border_dists = np.concatenate([
        dists[:border, :].ravel(),
        dists[h - border:, :].ravel(),
        dists[:, :border].ravel(),
        dists[:, w - border:].ravel(),
    ])
    p85 = float(np.percentile(border_dists, 85))
    thresh = max(26.0, min(210.0, p85 * 1.15 + sens * 115.0))

    bg_candidate = dists < thresh

    # Keep only background regions connected to the image edges
    labeled, _ = ndimage.label(bg_candidate)
    edge_labels = np.unique(
        np.concatenate([labeled[0, :], labeled[-1, :], labeled[:, 0], labeled[:, -1]])
    )
    edge_labels = edge_labels[edge_labels != 0]
    connected_bg = np.isin(labeled, edge_labels)

    fg_mask = (~connected_bg).astype(np.float32)

    # Morphological cleanup to remove specks and close tiny holes in foreground
    struct = np.ones((3, 3), dtype=bool)
    fg_bool = ndimage.binary_closing(fg_mask > 0.5, structure=struct, iterations=2)
    fg_bool = ndimage.binary_fill_holes(fg_bool)
    fg_bool = ndimage.binary_opening(fg_bool, structure=struct, iterations=1)

    # If the mask accidentally removed almost everything, gently soften threshold
    if fg_bool.mean() < 0.03:
        fg_bool = dists > float(np.percentile(dists, 55))

    # Feather alpha smoothly at edges for anti-aliased cutout
    alpha = ndimage.gaussian_filter(fg_bool.astype(np.float32) * 255.0, sigma=1.15)
    # Sharpen interior opacity while keeping edge feather
    alpha = np.clip((alpha - 28.0) * (255.0 / 205.0), 0.0, 255.0)
    return alpha


def _apply_ai_auto_enhance(rgb: np.ndarray) -> np.ndarray:
    """Automatic AI-style restoration: gray-world WB, percentile levels, local contrast, vibrance & clarity."""
    # 1. Gentle chroma denoise
    work = _edge_preserving_denoise(rgb, strength=24.0)

    # 2. Balanced gray-world white balance (clamped to avoid unnatural tints)
    means = np.mean(work.reshape(-1, 3), axis=0) + 1e-5
    avg_gray = float(np.mean(means))
    gains = np.clip(avg_gray / means, 0.86, 1.16)
    # Apply 55% of correction so warm/cool scenes retain character
    gains = 1.0 + (gains - 1.0) * 0.55
    work = np.clip(work * gains[None, None, :], 0.0, 255.0)

    # 3. Robust auto-levels on luminance (stretch 1%..99% range gently)
    lum = 0.299 * work[:, :, 0] + 0.587 * work[:, :, 1] + 0.114 * work[:, :, 2]
    lo = float(np.percentile(lum, 1.2))
    hi = float(np.percentile(lum, 98.8))
    if hi - lo > 18.0:
        scale = min(1.85, 255.0 / (hi - lo))
        stretched = (work - lo) * scale
        work = work * 0.32 + stretched * 0.68

    # 4. Adaptive local contrast (clarity) with soft halo clamping
    lum2 = 0.299 * work[:, :, 0] + 0.587 * work[:, :, 1] + 0.114 * work[:, :, 2]
    local_mean = ndimage.gaussian_filter(lum2, sigma=max(8.0, min(work.shape[:2]) * 0.045))
    diff = lum2 - local_mean
    # Suppress strong step-edge halos using smooth tanh saturation
    detail = np.tanh(diff / 42.0) * 14.0 * 0.65
    work = np.clip(work + detail[:, :, None], 0.0, 255.0)

    # 5. Mild midtone lift if dark
    mean_lum = float(np.mean(lum2))
    if mean_lum < 110.0:
        gamma = np.clip(math.log(0.47) / math.log(max(mean_lum / 255.0, 0.05)), 0.72, 0.96)
        work = 255.0 * np.power(np.clip(work / 255.0, 0.0, 1.0), gamma)

    # 6. Vibrance boost (boosts muted colors more than already-saturated colors)
    max_c = np.max(work, axis=2)
    min_c = np.min(work, axis=2)
    sat = (max_c - min_c) / (max_c + 1e-5)
    vib_amount = 0.22 * (1.0 - sat)[:, :, None]
    gray = (0.299 * work[:, :, 0] + 0.587 * work[:, :, 1] + 0.114 * work[:, :, 2])[:, :, None]
    work = gray + (work - gray) * (1.0 + vib_amount)

    # 7. Crisp micro-sharpen
    blurred = np.empty_like(work)
    for c in range(3):
        blurred[:, :, c] = ndimage.gaussian_filter(work[:, :, c], sigma=0.9)
    work = work + (work - blurred) * 0.42
    return np.clip(work, 0.0, 255.0)


def _apply_upscale(img: Image.Image, factor: int, max_output_pixels: int) -> Image.Image:
    """Progressive Lanczos super-resolution upscaling with edge-aware detail recovery."""
    if factor <= 1:
        return img
    steps = [2, 2] if factor == 4 else [2]
    out = img
    for step in steps:
        new_w, new_h = out.size[0] * step, out.size[1] * step
        if new_w * new_h > max_output_pixels:
            scale = math.sqrt(max_output_pixels / (out.size[0] * out.size[1]))
            if scale <= 1.05:
                break
            new_w = max(out.size[0], int(out.size[0] * scale))
            new_h = max(out.size[1], int(out.size[1] * scale))
        out = out.resize((new_w, new_h), Image.Resampling.LANCZOS)
        # Detail reconstruction pass
        rgb, alpha = _split_rgb_alpha(out)
        blurred = np.empty_like(rgb)
        for c in range(3):
            blurred[:, :, c] = ndimage.gaussian_filter(rgb[:, :, c], sigma=0.75)
        rgb = np.clip(rgb + (rgb - blurred) * 0.55, 0.0, 255.0)
        out = _merge_rgb_alpha(rgb, alpha)
    return out


def _apply_color_adjustments(rgb: np.ndarray, p: EnhancementParams) -> np.ndarray:
    out = rgb.copy()

    # Portrait Light (soft center radial fill light lifting shadows gently)
    if p.portrait_light > 0.01:
        h, w, _ = out.shape
        yy, xx = np.ogrid[:h, :w]
        dist = ((xx - w * 0.5) / (w * 0.55)) ** 2 + ((yy - h * 0.42) / (h * 0.6)) ** 2
        spot = np.exp(-dist * 1.15)[:, :, None]
        lum_norm = (0.299 * out[:, :, 0] + 0.587 * out[:, :, 1] + 0.114 * out[:, :, 2])[:, :, None] / 255.0
        lift = spot * (1.0 - 0.55 * lum_norm) * (p.portrait_light / 100.0) * 58.0
        out = out + lift

    # Black point & White point levels
    if abs(p.black_point) > 0.01 or abs(p.white_point) > 0.01:
        bp = (p.black_point / 100.0) * 52.0
        wp = 255.0 - (p.white_point / 100.0) * 52.0
        denom = max(30.0, wp - bp)
        out = (out - bp) * (255.0 / denom)

    # Brightness
    if abs(p.brightness) > 0.01:
        out = out + p.brightness * 1.15

    # Shadows & Highlights targeted tone masks
    if abs(p.shadows) > 0.01 or abs(p.highlights) > 0.01:
        lum_n = np.clip((0.299 * out[:, :, 0] + 0.587 * out[:, :, 1] + 0.114 * out[:, :, 2]) / 255.0, 0.0, 1.0)
        if abs(p.shadows) > 0.01:
            sh_mask = ((1.0 - lum_n) ** 2.0)[:, :, None]
            out = out + sh_mask * (p.shadows * 0.85)
        if abs(p.highlights) > 0.01:
            hi_mask = (lum_n ** 2.0)[:, :, None]
            out = out + hi_mask * (p.highlights * 0.85)

    # Contrast
    if abs(p.contrast) > 0.01:
        c = p.contrast * 1.1
        factor = (259.0 * (c + 255.0)) / (255.0 * (259.0 - c))
        out = factor * (out - 128.0) + 128.0

    # Adaptive local contrast (Tone — halo-free soft tanh boost)
    if p.adaptive_contrast > 0.01:
        lum = 0.299 * out[:, :, 0] + 0.587 * out[:, :, 1] + 0.114 * out[:, :, 2]
        local_avg = ndimage.gaussian_filter(lum, sigma=max(8.0, min(out.shape[:2]) * 0.045))
        strength = (p.adaptive_contrast / 100.0) * 24.0
        out = out + (np.tanh((lum - local_avg) / 42.0) * strength)[:, :, None]

    # Temperature / Warmth (warm adds red/yellow, cool adds blue)
    if abs(p.temperature) > 0.01:
        t = p.temperature * 0.55
        out[:, :, 0] += t
        out[:, :, 1] += t * 0.22
        out[:, :, 2] -= t

    # Tint (green <-> magenta)
    if abs(p.tint) > 0.01:
        ti = p.tint * 0.45
        out[:, :, 0] += ti * 0.55
        out[:, :, 1] -= ti
        out[:, :, 2] += ti * 0.55

    # Skin tone warmth (gentle midtone peach/amber balance)
    if abs(p.skin_tone) > 0.01:
        st = p.skin_tone * 0.35
        out[:, :, 0] += st * 0.9
        out[:, :, 1] += st * 0.35
        out[:, :, 2] -= st * 0.45

    # Explicit RGB / Blue tone color balance
    if abs(p.color_r) > 0.01 or abs(p.color_g) > 0.01 or abs(p.color_b) > 0.01:
        out[:, :, 0] += p.color_r * 0.65
        out[:, :, 1] += p.color_g * 0.65
        out[:, :, 2] += p.color_b * 0.65

    # Saturation
    if abs(p.saturation) > 0.01:
        sat_factor = 1.0 + (p.saturation / 100.0) * 1.25
        gray = (0.299 * out[:, :, 0] + 0.587 * out[:, :, 1] + 0.114 * out[:, :, 2])[:, :, None]
        out = gray + (out - gray) * sat_factor

    # Vignette
    if p.vignette > 0.01:
        h, w, _ = out.shape
        yy, xx = np.ogrid[:h, :w]
        dist = ((xx - w / 2.0) / (w / 2.0)) ** 2 + ((yy - h / 2.0) / (h / 2.0)) ** 2
        strength = (p.vignette / 100.0) * 0.72
        vig = np.clip(1.0 - dist * strength, 0.2, 1.0)[:, :, None]
        out = out * vig

    return np.clip(out, 0.0, 255.0)


def _apply_filter(rgb: np.ndarray, name: str) -> np.ndarray:
    if name == "none":
        return rgb
    gray = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    if name == "grayscale":
        return np.stack([gray, gray, gray], axis=2)
    if name == "sepia":
        r = 0.393 * rgb[:, :, 0] + 0.769 * rgb[:, :, 1] + 0.189 * rgb[:, :, 2]
        g = 0.349 * rgb[:, :, 0] + 0.686 * rgb[:, :, 1] + 0.168 * rgb[:, :, 2]
        b = 0.272 * rgb[:, :, 0] + 0.534 * rgb[:, :, 1] + 0.131 * rgb[:, :, 2]
        return np.clip(np.stack([r, g, b], axis=2), 0.0, 255.0)
    if name == "vivid":
        g3 = gray[:, :, None]
        out = g3 + (rgb - g3) * 1.48
        out = (out - 128.0) * 1.15 + 128.0
        return np.clip(out, 0.0, 255.0)
    if name == "warm":
        out = rgb.copy()
        out[:, :, 0] *= 1.12
        out[:, :, 1] *= 1.03
        out[:, :, 2] *= 0.88
        return np.clip(out, 0.0, 255.0)
    if name == "cool":
        out = rgb.copy()
        out[:, :, 0] *= 0.90
        out[:, :, 1] *= 1.02
        out[:, :, 2] *= 1.14
        return np.clip(out, 0.0, 255.0)
    if name == "vintage":
        out = rgb.copy() * 0.92 + 12.0
        out[:, :, 0] += 18.0
        out[:, :, 2] -= 14.0
        # Gentle vignette
        h, w = gray.shape
        yy, xx = np.ogrid[:h, :w]
        dist = ((xx - w / 2) / (w / 2)) ** 2 + ((yy - h / 2) / (h / 2)) ** 2
        vig = np.clip(1.0 - dist * 0.32, 0.60, 1.0)[:, :, None]
        return np.clip(out * vig, 0.0, 255.0)
    if name == "dramatic":
        out = (rgb - 128.0) * 1.38 + 124.0
        g3 = (0.299 * out[:, :, 0] + 0.587 * out[:, :, 1] + 0.114 * out[:, :, 2])[:, :, None]
        out = g3 + (out - g3) * 0.72
        return np.clip(out, 0.0, 255.0)
    if name == "cyberpunk":
        out = rgb.copy()
        out[:, :, 0] = np.clip(out[:, :, 0] * 1.18 + 10.0, 0, 255)
        out[:, :, 1] = np.clip(out[:, :, 1] * 0.85, 0, 255)
        out[:, :, 2] = np.clip(out[:, :, 2] * 1.32 + 16.0, 0, 255)
        out = (out - 128.0) * 1.16 + 128.0
        return np.clip(out, 0.0, 255.0)
    if name == "soft_glow":
        glow = np.empty_like(rgb)
        for c in range(3):
            glow[:, :, c] = ndimage.gaussian_filter(rgb[:, :, c], sigma=4.0)
        # Screen blend
        out = 255.0 - ((255.0 - rgb) * (255.0 - glow * 0.55) / 255.0)
        return np.clip(rgb * 0.52 + out * 0.48, 0.0, 255.0)
    if name == "sketch":
        inv = 255.0 - gray
        blur = ndimage.gaussian_filter(inv, sigma=4.5)
        dodge = np.clip(gray * 255.0 / np.maximum(255.0 - blur, 1.0), 0.0, 255.0)
        return np.stack([dodge, dodge, dodge], axis=2)
    if name == "vista":
        # High-contrast crisp editorial monochrome (featured in demo video)
        out = np.stack([gray, gray, gray], axis=2)
        return np.clip((out - 122.0) * 1.48 + 122.0, 0.0, 255.0)
    if name == "honey":
        out = rgb.copy()
        out[:, :, 0] = out[:, :, 0] * 1.12 + 12.0
        out[:, :, 1] = out[:, :, 1] * 1.04 + 6.0
        out[:, :, 2] = out[:, :, 2] * 0.86
        return np.clip((out - 128.0) * 1.08 + 132.0, 0.0, 255.0)
    if name == "isla":
        g3 = gray[:, :, None]
        out = g3 + (rgb - g3) * 1.28
        out[:, :, 0] *= 1.06
        out[:, :, 2] *= 1.04
        return np.clip((out - 128.0) * 1.18 + 126.0, 0.0, 255.0)
    if name == "clay":
        out = rgb.copy()
        out[:, :, 0] = out[:, :, 0] * 1.09 + 8.0
        out[:, :, 1] = out[:, :, 1] * 0.99 + 4.0
        out[:, :, 2] = out[:, :, 2] * 0.90 + 10.0
        return np.clip(out * 0.94 + 8.0, 0.0, 255.0)
    if name == "metro":
        out = (rgb - 128.0) * 1.24 + 124.0
        g3 = (0.299 * out[:, :, 0] + 0.587 * out[:, :, 1] + 0.114 * out[:, :, 2])[:, :, None]
        out = g3 + (out - g3) * 0.65
        out[:, :, 2] += 10.0
        return np.clip(out, 0.0, 255.0)
    return rgb


def _apply_sharpen(rgb: np.ndarray, strength: float) -> np.ndarray:
    if strength <= 0.01:
        return rgb
    amount = (strength / 100.0) * 2.1
    blurred = np.empty_like(rgb)
    for c in range(3):
        blurred[:, :, c] = ndimage.gaussian_filter(rgb[:, :, c], sigma=1.15)
    return np.clip(rgb + (rgb - blurred) * amount, 0.0, 255.0)


def process_image(
    source: Image.Image,
    params: EnhancementParams,
    settings: dict[str, Any],
) -> tuple[Image.Image, float, bool]:
    """Run the full ordered enhancement pipeline and return (output_image, duration_ms, has_alpha)."""
    start = time.perf_counter()
    max_pixels = int(settings.get("max_output_pixels", 36_000_000))
    max_upscale = int(settings.get("max_upscale_factor", 4))

    img = source.copy()

    # 1. Geometry: crop, flip, rotate, resize
    img = _apply_geometry(img, params, max_pixels)

    rgb, alpha = _split_rgb_alpha(img)

    # 2. Noise reduction
    if params.denoise > 0.01:
        rgb = _edge_preserving_denoise(rgb, params.denoise)

    # 3. Background removal
    if params.remove_bg and settings.get("bg_removal_enabled", True):
        alpha = _remove_background(rgb, params.bg_sensitivity)

    # 4. AI auto-enhance
    if params.ai_enhance and settings.get("ai_enhance_enabled", True):
        rgb = _apply_ai_auto_enhance(rgb)

    # 5. Color, exposure, contrast & adaptive contrast
    rgb = _apply_color_adjustments(rgb, params)

    # 6. Stylistic filter with 0..100 strength blend
    if params.filter_name != "none" and params.filter_strength > 0.01:
        filtered = _apply_filter(rgb, params.filter_name)
        alpha_blend = np.clip(params.filter_strength / 100.0, 0.0, 1.0)
        rgb = rgb * (1.0 - alpha_blend) + filtered * alpha_blend

    # 7. Final sharpening before upscaling/output
    if params.sharpen > 0.01:
        rgb = _apply_sharpen(rgb, params.sharpen)

    out_img = _merge_rgb_alpha(rgb, alpha)

    # 8. Super-resolution upscaling
    upscale = min(params.upscale_factor, max_upscale)
    if upscale > 1 and settings.get("upscaling_enabled", True):
        out_img = _apply_upscale(out_img, upscale, max_pixels)

    duration_ms = (time.perf_counter() - start) * 1000.0
    has_alpha = out_img.mode == "RGBA"
    return out_img, round(duration_ms, 2), has_alpha


def encode_image(
    img: Image.Image,
    fmt: str,
    quality: int = 92,
    strip_exif: bool = True,
) -> bytes:
    """Encode a PIL image to JPG/JPEG/PNG/WEBP bytes with quality and EXIF controls."""
    norm = fmt.lower().strip()
    if norm == "jpg":
        norm = "jpeg"
    quality = max(10, min(100, int(quality)))
    buf = io.BytesIO()
    save_kwargs: dict[str, Any] = {}
    if strip_exif:
        save_kwargs["exif"] = b""

    if norm == "jpeg":
        if img.mode in ("RGBA", "LA", "P"):
            bg = Image.new("RGB", img.size, (255, 255, 255))
            rgba = img.convert("RGBA")
            bg.paste(rgba, mask=rgba.split()[3])
            out = bg
        else:
            out = img.convert("RGB")
        out.save(buf, format="JPEG", quality=quality, optimize=True)
    elif norm == "webp":
        save_kwargs.pop("exif", None)
        img.save(buf, format="WEBP", quality=quality, method=4)
    else:
        # PNG (preserves alpha transparency)
        compress_level = max(0, min(9, int(round((100 - quality) / 11))))
        save_kwargs.pop("exif", None)
        img.save(buf, format="PNG", compress_level=compress_level, optimize=True)
    return buf.getvalue()


def make_thumbnail(img: Image.Image, max_dim: int = 420) -> bytes:
    thumb = img.copy()
    thumb.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
    return encode_image(thumb, "png" if thumb.mode == "RGBA" else "webp", quality=82)


def generate_sample_image(width: int = 960, height: int = 640) -> bytes:
    """Create a rich, slightly noisy studio-style sample PNG ideal for testing every feature."""
    # Clean smooth backdrop gradient so background removal also works dramatically
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    nx = xx / max(1, width - 1)
    ny = yy / max(1, height - 1)

    bg_r = 212 + 24 * (1 - ny) + 12 * np.sin(nx * math.pi)
    bg_g = 222 + 18 * (1 - ny)
    bg_b = 236 - 10 * ny
    canvas = np.stack([bg_r, bg_g, bg_b], axis=2)
    img = Image.fromarray(np.clip(canvas, 0, 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(img)

    # Studio shadow beneath subject
    draw.ellipse((width * 0.28, height * 0.77, width * 0.72, height * 0.87), fill=(175, 185, 200))

    # Vibrant foreground camera lens / modern sculpture subject
    cx, cy = width // 2, int(height * 0.48)
    # Outer teal pedestal / frame
    draw.rounded_rectangle((cx - 190, cy - 155, cx + 190, cy + 165), radius=48, fill=(28, 42, 68))
    draw.rounded_rectangle((cx - 178, cy - 143, cx + 178, cy + 153), radius=42, fill=(40, 58, 92))
    # Top accent prism
    draw.polygon([(cx - 70, cy - 155), (cx - 40, cy - 198), (cx + 40, cy - 198), (cx + 70, cy - 155)], fill=(22, 34, 56))
    draw.ellipse((cx + 100, cy - 118, cx + 142, cy - 76), fill=(255, 108, 72))
    # Multi-ring optical glass lens
    rings = [
        (122, (16, 22, 34)),
        (106, (56, 78, 118)),
        (94, (20, 28, 46)),
        (76, (34, 116, 168)),
        (56, (18, 56, 102)),
        (36, (12, 24, 48)),
    ]
    for r, color in rings:
        draw.ellipse((cx - r, cy + 8 - r, cx + r, cy + 8 + r), fill=color)
    # Glass specular highlights
    draw.ellipse((cx - 56, cy - 38, cx - 18, cy), fill=(142, 228, 255))
    draw.ellipse((cx + 20, cy + 28, cx + 40, cy + 48), fill=(255, 198, 128))
    draw.ellipse((cx - 24, cy - 14, cx - 10, cy), fill=(255, 255, 255))
    # Colorful bottom badge bar
    draw.rounded_rectangle((cx - 120, cy + 175, cx + 120, cy + 195), radius=10, fill=(242, 168, 56))

    # Add realistic slight low-light veil + grain so AI Enhance / Denoise / Sharpen shine clearly
    arr = np.asarray(img, dtype=np.float32)
    rng = np.random.default_rng(42)
    grain = rng.normal(0.0, 6.5, size=arr.shape)
    arr = np.clip(arr * 0.88 + 14.0 + grain, 0, 255).astype(np.uint8)
    out = Image.fromarray(arr, mode="RGB")
    buf = io.BytesIO()
    out.save(buf, format="PNG")
    return buf.getvalue()
