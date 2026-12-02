"""Generate the extension icons (padlock + clock). Run: python3 scripts/make_icons.py"""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "extension" / "icons"
S = 512  # draw large, then downscale


def draw():
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((16, 16, S - 16, S - 16), radius=110, fill=(79, 70, 229, 255))
    # shackle
    d.rounded_rectangle((150, 70, 362, 300), radius=106, outline=(255, 255, 255, 255), width=46)
    # body
    d.rounded_rectangle((104, 220, 408, 450), radius=44, fill=(255, 255, 255, 255))
    # clock face
    cx, cy, r = 256, 335, 78
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(79, 70, 229, 255))
    d.line((cx, cy, cx, cy - 52), fill=(255, 255, 255, 255), width=18)
    d.line((cx, cy, cx + 40, cy + 14), fill=(255, 255, 255, 255), width=18)
    d.ellipse((cx - 13, cy - 13, cx + 13, cy + 13), fill=(255, 255, 255, 255))
    return img


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    base = draw()
    for size in (16, 32, 48, 128):
        base.resize((size, size), Image.LANCZOS).save(OUT / f"icon{size}.png")
    print("icons written to", OUT)


if __name__ == "__main__":
    main()
