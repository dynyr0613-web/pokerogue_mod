"""Recipe: the Triple Battle challenge's one-row info strips (2026-11-27, 더블·트리플 C단계).

Only cuts, pastes and mirrors pixels of the game's own info boxes (no AI, no drawing):

  pbinfo_player_strip.png / pbinfo_enemy_strip.png (136x13, ui/ and ui/legacy/)
      The mini box's body rows, shortened to 13 rows (the top rows, then the same rows mirrored for the bottom),
      widened to 136 px by repeating one plain middle column, with the HP slot (the black frame of the 48-px bar,
      cut from the box's lower band) pasted at the right end so the bar's first pixel is column 82 and its two rows
      are rows 6-7 (the code puts the bar at x -54, y -0.5 from the strip's right-middle).
  pbinfo_enemy_strip_label.png (20x13, ui/ and ui/legacy/)
      The strip's left end (8 columns), 4 plain body columns and the left end mirrored: a 3-slice for the compact
      effectiveness label beside a foe's strip (left 8 / right 8).

Run (Git Bash):  py -3 -X utf8 D:/PokeRogueDev/tools/triple_ui/make_strips.py
It rewrites the PNGs above and the preview sheet docs/트리플_화면_20261127/build_strips_textures.png.
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path("D:/PokeRogueDev/pokerogue/assets/images/ui")
DOCS = Path("D:/PokeRogueDev/docs/트리플_화면_20261127")
FONT = Path("D:/PokeRogueDev/pokerogue/assets/fonts/pokemon-emerald-pro.ttf")

STRIP_W = 136
STRIP_H = 13
# The bar's first column and its first row in the strip (the code: hpBar x = -136 + 82 = -54, y = 6 - 6.5 = -0.5)
BAR_COL = 82
BAR_ROW = 6

# Per theme: which source rows make the 13 strip rows (top rows, then the same mirrored), how many rows the HP slot
# takes (it is cut from rows 18..23 of the box, whose bar is on row 20) and how far left of the bar the slot starts
THEMES = {
    "default": {"rows": [2, 3, 4, 5, 6, 7, 8, 7, 6, 5, 4, 3, 2], "slot_left": 2, "slot_right": 49},
    "legacy": {"rows": [0, 1, 2, 3, 5, 6, 7, 8, 9, 3, 2, 1, 0], "slot_left": 3, "slot_right": 49},
}
SLOT_ROWS = range(18, 24)
SLOT_BAR_ROW = 20
# Where the 48-px bar starts in each source box: the box is 130 px wide with its origin at the right, the bar at
# hpBarX (player -61, enemy -71)
SOURCES = {
    "player": {"file": "pbinfo_player_mini.png", "bar_col": 130 - 61},
    "enemy": {"file": "pbinfo_enemy_mini.png", "bar_col": 130 - 71},
}


def load(theme: str, side: str) -> Image.Image:
    folder = ROOT / "legacy" if theme == "legacy" else ROOT
    im = Image.open(folder / SOURCES[side]["file"]).convert("RGBA")
    assert im.size == (130, 42 if side == "player" else 31), (theme, side, im.size)
    return im


def opaque_span(im: Image.Image, rows: list[int]) -> tuple[int, int]:
    """The leftmost and rightmost opaque column over `rows`"""
    xs = [x for y in set(rows) for x in range(im.width) if im.getpixel((x, y))[3] > 0]
    return min(xs), max(xs)


def make_strip(theme: str, side: str) -> Image.Image:
    spec = THEMES[theme]
    src = load(theme, side)
    rows = spec["rows"]
    c0, c1 = opaque_span(src, rows)
    width = c1 - c0 + 1
    filler = STRIP_W - width
    assert 0 <= filler <= 30, (theme, side, width)

    # 1. The body: each strip row is a source row, its columns from c0 to c1 with `filler` copies of one plain
    # middle column inserted at the middle (every column there is the same outline / body / outline)
    split = c0 + width // 2
    strip = Image.new("RGBA", (STRIP_W, STRIP_H), (0, 0, 0, 0))
    for y, sy in enumerate(rows):
        x = 0
        for sx in range(c0, split):
            strip.putpixel((x, y), src.getpixel((sx, sy)))
            x += 1
        for _ in range(filler):
            strip.putpixel((x, y), src.getpixel((split - 1, sy)))
            x += 1
        for sx in range(split, c1 + 1):
            strip.putpixel((x, y), src.getpixel((sx, sy)))
            x += 1
        assert x == STRIP_W

    # 2. The HP slot: the frame around the bar, cut from the box's lower band, pasted so the bar lands on BAR_COL /
    # BAR_ROW
    bar_col = SOURCES[side]["bar_col"]
    left = bar_col - spec["slot_left"]
    right = bar_col + spec["slot_right"]
    slot = src.crop((left, SLOT_ROWS.start, right + 1, SLOT_ROWS.stop))
    assert slot.getchannel("A").getextrema() == (255, 255), (theme, side, "slot not opaque")
    strip.paste(slot, (BAR_COL - spec["slot_left"], BAR_ROW - (SLOT_BAR_ROW - SLOT_ROWS.start)))
    return strip


def make_label(strip: Image.Image) -> Image.Image:
    """A 20x13 3-slice: the strip's left end, 4 plain columns, the left end mirrored"""
    end = strip.crop((0, 0, 8, STRIP_H))
    label = Image.new("RGBA", (20, STRIP_H), (0, 0, 0, 0))
    label.paste(end, (0, 0))
    label.paste(strip.crop((8, 0, 12, STRIP_H)), (8, 0))
    label.paste(end.transpose(Image.Transpose.FLIP_LEFT_RIGHT), (12, 0))
    return label


def preview(made: dict[tuple[str, str], Image.Image], labels: dict[str, Image.Image]) -> Image.Image:
    """Before (the mini boxes) and after (the strips and the label), 6x, both themes"""
    z = 6
    pad = 12
    font = ImageFont.truetype(str(FONT), 48)
    tiles: list[tuple[str, Image.Image]] = []
    for theme in ("default", "legacy"):
        for side in ("player", "enemy"):
            tiles.append((f"{theme} / {side}: pbinfo_{side}_mini (before)", load(theme, side)))
            tiles.append((f"{theme} / {side}: pbinfo_{side}_strip 136x13 (after)", made[(theme, side)]))
        tiles.append((f"{theme}: pbinfo_enemy_strip_label 20x13 (3-slice 8/4/8)", labels[theme]))
    width = max(max(t.width for _, t in tiles) * z + pad * 2, 900)
    height = sum(t.height * z + 60 + pad for _, t in tiles) + pad
    sheet = Image.new("RGBA", (width, height), (96, 128, 96, 255))
    draw = ImageDraw.Draw(sheet)
    y = pad
    for title, tile in tiles:
        draw.text((pad, y), title, font=font, fill=(255, 255, 255, 255))
        y += 56
        big = tile.resize((tile.width * z, tile.height * z), Image.Resampling.NEAREST)
        sheet.alpha_composite(big, (pad, y))
        y += big.height + pad
    return sheet


def main() -> int:
    made: dict[tuple[str, str], Image.Image] = {}
    labels: dict[str, Image.Image] = {}
    for theme in ("default", "legacy"):
        folder = ROOT / "legacy" if theme == "legacy" else ROOT
        for side in ("player", "enemy"):
            strip = make_strip(theme, side)
            made[(theme, side)] = strip
            strip.save(folder / f"pbinfo_{side}_strip.png")
            print(f"wrote {folder / f'pbinfo_{side}_strip.png'} {strip.size}")
        labels[theme] = make_label(made[(theme, "enemy")])
        labels[theme].save(folder / "pbinfo_enemy_strip_label.png")
        print(f"wrote {folder / 'pbinfo_enemy_strip_label.png'} {labels[theme].size}")
    DOCS.mkdir(parents=True, exist_ok=True)
    sheet = preview(made, labels)
    sheet.save(DOCS / "build_strips_textures.png")
    print(f"wrote {DOCS / 'build_strips_textures.png'} {sheet.size}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
