"""Generate the 程序小桌面 app icon (assets/icon.ico and icon.png).

The mark is a translucent glass tile with four white window panes, matching the
four-square brand mark used in the widget header and tray.
"""

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
SIZE = 1024


def diagonal_gradient(size: int) -> Image.Image:
    yy, xx = np.mgrid[0:size, 0:size]
    t = (xx + yy) / (2 * (size - 1))
    t = t**1.35
    start = np.array([104, 169, 255], dtype=np.float32)
    end = np.array([118, 83, 255], dtype=np.float32)
    rgb = start[None, None, :] * (1 - t[..., None]) + end[None, None, :] * t[..., None]
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), "RGB")


def make_icon() -> Image.Image:
    tile_mask = Image.new("L", (SIZE, SIZE), 0)
    mask_draw = ImageDraw.Draw(tile_mask)
    radius = int(SIZE * 0.23)
    mask_draw.rounded_rectangle((0, 0, SIZE - 1, SIZE - 1), radius=radius, fill=255)

    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    gradient = diagonal_gradient(SIZE).convert("RGBA")
    canvas.paste(gradient, (0, 0), tile_mask)

    # Soft light bloom near the top-left for a glass/refraction feel.
    glow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    glow_draw = ImageDraw.Draw(glow)
    glow_draw.ellipse((int(-0.25 * SIZE), int(-0.35 * SIZE), int(0.85 * SIZE), int(0.62 * SIZE)),
                      fill=(255, 255, 255, 78))
    glow = glow.filter(ImageFilter.GaussianBlur(int(0.11 * SIZE)))
    canvas = Image.alpha_composite(canvas, Image.composite(glow, Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0)), tile_mask))

    # Faint inner border.
    border = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    border_draw = ImageDraw.Draw(border)
    border_draw.rounded_rectangle(
        (int(SIZE * 0.018), int(SIZE * 0.018), SIZE - int(SIZE * 0.018), SIZE - int(SIZE * 0.018)),
        radius=radius - int(SIZE * 0.018),
        outline=(255, 255, 255, 92),
        width=max(2, int(SIZE * 0.012)),
    )
    canvas = Image.alpha_composite(canvas, border)

    # Four window panes.
    pane = int(SIZE * 0.185)
    gap = int(SIZE * 0.052)
    total = pane * 2 + gap
    start = (SIZE - total) // 2
    pane_radius = int(SIZE * 0.044)

    shadow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    shadow_draw = ImageDraw.Draw(shadow)
    for row in range(2):
        for col in range(2):
            x = start + col * (pane + gap)
            y = start + row * (pane + gap)
            shadow_draw.rounded_rectangle((x, y + int(SIZE * 0.018), x + pane, y + pane + int(SIZE * 0.018)),
                                          radius=pane_radius, fill=(24, 32, 72, 62))
    shadow = shadow.filter(ImageFilter.GaussianBlur(int(SIZE * 0.018)))
    shadow = Image.composite(shadow, Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0)), tile_mask)
    canvas = Image.alpha_composite(canvas, shadow)

    panes = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    panes_draw = ImageDraw.Draw(panes)
    for row in range(2):
        for col in range(2):
            x = start + col * (pane + gap)
            y = start + row * (pane + gap)
            panes_draw.rounded_rectangle((x, y, x + pane, y + pane), radius=pane_radius,
                                         fill=(255, 255, 255, 246))
    canvas = Image.alpha_composite(canvas, panes)
    return canvas


def main() -> None:
    ASSETS.mkdir(parents=True, exist_ok=True)
    icon = make_icon()
    icon_256 = icon.resize((256, 256), Image.Resampling.LANCZOS)
    icon.save(ASSETS / "icon.ico", format="ICO",
              sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    icon.resize((512, 512), Image.Resampling.LANCZOS).save(ASSETS / "icon.png", format="PNG")
    print(f"Wrote {ASSETS / 'icon.ico'} and {ASSETS / 'icon.png'}")


if __name__ == "__main__":
    main()
