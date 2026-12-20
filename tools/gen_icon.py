"""Generate multi-resolution ArkTools Rhine Lab orbital icon (.png, .ico, .svg)."""

from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
STATIC = ROOT / "static"


def generate_icons() -> None:
    ASSETS.mkdir(parents=True, exist_ok=True)
    STATIC.mkdir(parents=True, exist_ok=True)

    # 4x supersampled canvas for crisp anti-aliasing
    size = 1024
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # Warm ceramic tile background (#F2EFE9) with hairline carbon ink frame (#17181B)
    pad = 48
    radius = 128
    d.rounded_rectangle(
        [pad, pad, size - pad, size - pad],
        radius=radius,
        fill=(242, 239, 233, 255),
        outline=(23, 24, 27, 255),
        width=20,
    )

    # Subtle inner drafting frame
    inner = 96
    d.rounded_rectangle(
        [inner, inner, size - inner, size - inner],
        radius=84,
        outline=(207, 201, 188, 255),
        width=6,
    )

    # Corner registration crosshair marks
    mark_len = 26
    mark_off = 126
    mark_col = (100, 104, 111, 200)
    for cx, cy in (
        (mark_off, mark_off),
        (size - mark_off, mark_off),
        (mark_off, size - mark_off),
        (size - mark_off, size - mark_off),
    ):
        d.line([(cx - mark_len, cy), (cx + mark_len, cy)], fill=mark_col, width=5)
        d.line([(cx, cy - mark_len), (cx, cy + mark_len)], fill=mark_col, width=5)

    # Outer orbital circle (#17181B)
    cx, cy = size // 2, size // 2
    r_outer = 290
    d.ellipse([cx - r_outer, cy - r_outer, cx + r_outer, cy + r_outer], outline=(23, 24, 27, 255), width=26)

    # Top/bottom tick marks on outer ring
    d.line([(cx, cy - r_outer - 34), (cx, cy - r_outer + 34)], fill=(23, 24, 27, 255), width=18)
    d.line([(cx, cy + r_outer - 34), (cx, cy + r_outer + 34)], fill=(23, 24, 27, 255), width=18)

    # Rotated aerospace orange orbital ellipse (#E84E24)
    orbit_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    od = ImageDraw.Draw(orbit_layer)
    rx, ry = 310, 118
    od.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], outline=(232, 78, 36, 255), width=30)
    # Small orbital satellite dot
    sat_x, sat_y = cx + rx - 14, cy - 16
    od.ellipse([sat_x - 28, sat_y - 28, sat_x + 28, sat_y + 28], fill=(232, 78, 36, 255))
    orbit_layer = orbit_layer.rotate(28, resample=Image.Resampling.BICUBIC, center=(cx, cy))
    img = Image.alpha_composite(img, orbit_layer)

    # Cobalt core (#1E56A0)
    d = ImageDraw.Draw(img)
    r_core = 54
    d.ellipse([cx - r_core, cy - r_core, cx + r_core, cy + r_core], fill=(30, 86, 160, 255))

    # Save 512x512 PNG
    png_512 = img.resize((512, 512), Image.Resampling.LANCZOS)
    png_512.save(ASSETS / "icon.png", format="PNG")

    # Save multi-resolution ICO
    ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    img.save(ASSETS / "icon.ico", format="ICO", sizes=ico_sizes)

    # Save crisp SVG favicon
    svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect x="3" y="3" width="58" height="58" rx="9" fill="#F2EFE9" stroke="#17181B" stroke-width="2.4"/>
  <circle cx="32" cy="32" r="19" fill="none" stroke="#17181B" stroke-width="2.2"/>
  <ellipse cx="32" cy="32" rx="21" ry="8" transform="rotate(-28 32 32)" fill="none" stroke="#E84E24" stroke-width="2.4"/>
  <circle cx="32" cy="32" r="4" fill="#1E56A0"/>
</svg>
"""
    (STATIC / "favicon.svg").write_text(svg, encoding="utf-8")
    print("Generated assets/icon.png, assets/icon.ico, static/favicon.svg")


if __name__ == "__main__":
    generate_icons()
