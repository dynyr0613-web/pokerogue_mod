"""Recipe: the triple battle's party screen backgrounds (local fork, 2026-11-27).

The user (2026-11-26): the triple party-screen background is made from the double background by a recipe script
(default + legacy themes, normal + item-manage modes). No AI, no hand drawing: every pixel comes from the existing
party_bg_double* PNGs by cutting, pasting and recolouring.

What it does, per theme (default = pokerogue/assets/images/ui, legacy = .../ui/legacy):
1. Finds the empty-slot frames ("ghost" frames: where a party slot is drawn when the party has a Pokemon there) in
   party_bg_double.png and party_bg_double_manage.png.
2. Erases them, giving the bare background:
   - default theme: the frames are a purple tint over a grid that repeats every 32 px; a 32x32 grid tile is cut from
     the pixels no frame touches (all of them must agree) and pasted over the frames;
   - legacy theme: the frames are opaque; each pixel comes from whichever double background has no frame there, or
     else from the nearest such pixel of the same stripe parity in its column.
3. Cuts one frame of each kind as a "decal": the short active frame (default: double_manage's; legacy: the double's,
   8 middle rows cut out so it fits the 41-px short slot) and the bench frame. A decal pixel is either a fixed colour
   or a class whose colour depends on the background under it (default: interior / outline tint: the source pixel
   itself where the grid under it is the same as at the source, else the class's usual tint of that grid colour,
   learned from the source; legacy: every pixel fixed, the frame is opaque with its own stripes). Every decal is checked by pasting it back at its
   source spot on the erased background: it must give the source image again, pixel for pixel.
4. Pastes three active frames and three bench frames at the triple layout (TRIPLE_PARTY_LAYOUT in
   src/ui/handlers/party-ui-handler.ts; keep the two in step) and writes party_bg_triple.png (bench beside the
   active column) and party_bg_triple_manage.png (bench at the top, the mode toggle button below it), in the source
   palette.
5. Writes previews: docs/트리플_화면_20261127/build_party_textures.png (every double and triple background, both
   themes) and build_party_layout_<theme>.png (the backgrounds with the real slot, cancel and toggle-button sprites at
   the handler's coordinates, double for comparison).

Run:  py -3 -X utf8 D:/PokeRogueDev/tools/triple_ui/make_party_bg.py [--check]
--check only rebuilds in memory and compares with the PNGs on disk (exit code 1 when they differ).
"""

from __future__ import annotations

import json
import sys
from collections import deque
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path("D:/PokeRogueDev")
UI = ROOT / "pokerogue/assets/images/ui"
DOCS = ROOT / "docs/트리플_화면_20261127"

THEMES = {"default": UI, "legacy": UI / "legacy"}

# ---- the triple layout (screen px = UI y + 180); TRIPLE_PARTY_LAYOUT in party-ui-handler.ts ----
ACTIVE_X = 9
ACTIVE_Y = [18, 62, 106]  # activeY -162, pitch 44
BENCH_X = 143
BENCH_Y = [34, 70, 106]  # benchY -146, pitch 36
BENCH_Y_MANAGE = [18, 54, 90]  # benchYManage -162
TOGGLE_CENTRE = (198, 131)  # toggleButtonX 198, toggleButtonY -49
CANCEL_CENTRE = (291, 164)  # PartyCancelButton(291, -16)

# ---- the double layout (for the comparison preview only; PartySlot's constructor) ----
DOUBLE_ACTIVE_Y = [23.5, 87.5]  # -148.5 - 8 + 64 * i
DOUBLE_ACTIVE_Y_MANAGE = [11.5, 58.5]  # -148.5 - 20 + 47 * i
DOUBLE_BENCH_Y = [16, 52, 88, 124]  # -236 + 36 * i, i = 2..5
DOUBLE_TOGGLE_CENTRE = (64, 122)  # DISCARD_BUTTON_X/Y_DOUBLES (64, -58)

# Where a frame sits against its slot sprite (measured on the double backgrounds; the default short frame is centred
# in the 41-px slot: 2 px above and below)
FRAME_OFFSET = {
    "default": {"active": (2, 2), "bench": (2, 1)},
    "legacy": {"active": (1, 1), "bench": (1, 0)},
}

# The colours that make up the frames
FRAME_COLOURS = {
    "default": {(30, 38, 47), (34, 42, 51), (52, 48, 69), (73, 69, 89), (56, 52, 73)},
    "legacy": {(72, 72, 96), (224, 232, 136), (96, 88, 0)},
}
DEFAULT_INTERIOR = {(52, 48, 69), (73, 69, 89), (56, 52, 73)}
DEFAULT_GRID_PERIOD = 32
LEGACY_STRIPE_PERIOD = 2
# The default theme's bottom strip (message area) starts here; frames are all above it
DEFAULT_GRID_BOTTOM = 150


def load_rgb(path: Path) -> Image.Image:
    return Image.open(path).convert("RGB")


def pixels(img: Image.Image) -> list:
    """Every pixel in row order (Pillow 13 renamed getdata)"""
    getter = getattr(img, "get_flattened_data", None) or img.getdata
    return list(getter())


def find_frames(img: Image.Image, colours: set) -> list[tuple[int, int, int, int]]:
    """Bounding boxes (x0, y0, x1, y1 inclusive) of the frames: 4-connected groups of frame colours, larger than 20 px"""
    px = img.load()
    w, h = img.size
    seen = set()
    boxes = []
    for y in range(h):
        for x in range(w):
            if (x, y) in seen or px[x, y] not in colours:
                continue
            q = deque([(x, y)])
            seen.add((x, y))
            xs, ys = [], []
            while q:
                a, b = q.popleft()
                xs.append(a)
                ys.append(b)
                for da, db in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    c, d = a + da, b + db
                    if 0 <= c < w and 0 <= d < h and (c, d) not in seen and px[c, d] in colours:
                        seen.add((c, d))
                        q.append((c, d))
            if len(xs) > 20:
                boxes.append((min(xs), min(ys), max(xs), max(ys)))
    return sorted(boxes, key=lambda b: (b[0], b[1]))


def in_any(x: int, y: int, boxes, pad: int = 1) -> bool:
    return any(b[0] - pad <= x <= b[2] + pad and b[1] - pad <= y <= b[3] + pad for b in boxes)


# ---------------------------------------------------------------------------------------------------------------
# 2. erasing the frames
# ---------------------------------------------------------------------------------------------------------------


def default_grid_tile(sources: list[tuple[Image.Image, list]]) -> dict:
    """The default theme's 32x32 grid tile, {(x % 32, y % 32): colour}, from every pixel above the bottom strip that no
    frame touches; they must all agree (the grid repeats exactly) and fill the tile"""
    tile: dict = {}
    for img, boxes in sources:
        px = img.load()
        w, _ = img.size
        for y in range(DEFAULT_GRID_BOTTOM):
            for x in range(w):
                if in_any(x, y, boxes):
                    continue
                key = (x % DEFAULT_GRID_PERIOD, y % DEFAULT_GRID_PERIOD)
                if tile.setdefault(key, px[x, y]) != px[x, y]:
                    raise SystemExit(f"default theme: the grid does not repeat at ({x}, {y})")
    if len(tile) != DEFAULT_GRID_PERIOD * DEFAULT_GRID_PERIOD:
        raise SystemExit("default theme: the frames hide part of the grid tile")
    return tile


def erase_default(img: Image.Image, boxes, tile: dict) -> Image.Image:
    out = img.copy()
    px = out.load()
    for box in boxes:
        for y in range(box[1] - 1, box[3] + 2):
            for x in range(box[0] - 1, box[2] + 2):
                px[x, y] = tile[(x % DEFAULT_GRID_PERIOD, y % DEFAULT_GRID_PERIOD)]
    return out


def erase_legacy(sources: list[tuple[Image.Image, list]]) -> Image.Image:
    """The legacy theme's bare background from the double backgrounds: each pixel from a source whose frames do not
    touch it (where several sources have it, they must agree); a pixel that every source covers is copied from the
    nearest such known pixel of the same stripe parity in its column (never from the rounded corner above the first
    frame, which only a source without a frame there knows)"""
    w, h = sources[0][0].size
    known: dict = {}
    for img, boxes in sources:
        px = img.load()
        for y in range(h):
            for x in range(w):
                if in_any(x, y, boxes):
                    continue
                if known.setdefault((x, y), px[x, y]) != px[x, y]:
                    raise SystemExit(f"legacy theme: the double backgrounds differ at ({x}, {y})")
    out = sources[0][0].copy()
    px = out.load()
    for y in range(h):
        for x in range(w):
            if (x, y) in known:
                px[x, y] = known[(x, y)]
                continue
            for k in range(1, 90):
                hit = next(
                    (
                        known[(x, yy)]
                        for yy in (y - k * LEGACY_STRIPE_PERIOD, y + k * LEGACY_STRIPE_PERIOD)
                        if (x, yy) in known
                    ),
                    None,
                )
                if hit is not None:
                    px[x, y] = hit
                    break
            else:
                raise SystemExit(f"legacy theme: no known pixel for ({x}, {y})")
    return out


def check_clean(clean: Image.Image, theme: str) -> None:
    """No frame colour may be left on the bare background"""
    px = clean.load()
    w, h = clean.size
    left = {px[x, y] for y in range(h) for x in range(w)} & FRAME_COLOURS[theme]
    if theme == "default":
        left = {px[x, y] for y in range(DEFAULT_GRID_BOTTOM) for x in range(w)} & FRAME_COLOURS[theme]
    if left:
        raise SystemExit(f"{theme}: frame colours left after erasing: {left}")


# ---------------------------------------------------------------------------------------------------------------
# 3. decals
# ---------------------------------------------------------------------------------------------------------------


class Decal:
    """A frame cut from a background. `pixels`: {(dx, dy): ("fixed", rgb) | ("map", class, source grid colour, source
    colour)}; `tables`: {class: {grid colour: the class's usual colour over it}}"""

    def __init__(self, theme: str, pixels: dict, tables: dict, size: tuple[int, int]):
        self.theme = theme
        self.pixels = pixels
        self.tables = tables
        self.size = size

    def layout(self) -> dict:
        """The decal's shape: {(dx, dy): kind or class}"""
        return {p: (v[1] if v[0] == "map" else v[0]) for p, v in self.pixels.items()}

    def paste(self, img: Image.Image, clean: Image.Image, at: tuple[int, int]) -> None:
        px = img.load()
        under = clean.load()
        for (dx, dy), value in self.pixels.items():
            x, y = at[0] + dx, at[1] + dy
            if value[0] == "fixed":
                px[x, y] = value[1]
            else:
                _, cls, source_base, source_colour = value
                base = under[x, y]
                if base == source_base:
                    px[x, y] = source_colour
                elif base in self.tables[cls]:
                    px[x, y] = self.tables[cls][base]
                else:
                    raise SystemExit(f"{self.theme}: no {cls} colour learned over {base} at ({x}, {y})")


def cut_default_decal(img: Image.Image, clean: Image.Image, box) -> Decal:
    """The default frame in `box`: its tinted interior and the one-pixel outline around it (4-neighbours)"""
    px = img.load()
    under = clean.load()
    interior = {
        (x, y)
        for y in range(box[1], box[3] + 1)
        for x in range(box[0], box[2] + 1)
        if px[x, y] in DEFAULT_INTERIOR
    }
    outline = set()
    for x, y in interior:
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            p = (x + dx, y + dy)
            if p not in interior:
                outline.add(p)
    counts: dict = {"interior": {}, "outline": {}}
    pixels = {}
    for cls, group in (("interior", interior), ("outline", outline)):
        for x, y in group:
            base, out = under[x, y], px[x, y]
            counts[cls].setdefault(base, {}).setdefault(out, 0)
            counts[cls][base][out] += 1
            pixels[(x - box[0], y - box[1])] = ("map", cls, base, out)
    # the usual colour of each class over each grid colour (the art has a few odd outline pixels; they stay where the
    # grid under them is the same as at the source)
    tables = {cls: {base: max(outs, key=outs.get) for base, outs in by_base.items()} for cls, by_base in counts.items()}
    return Decal("default", pixels, tables, (box[2] - box[0] + 1, box[3] - box[1] + 1))


def cut_legacy_decal(img: Image.Image, box, drop_rows: int = 0) -> Decal:
    """The legacy frame in `box`, cut as the whole rectangle (opaque, with its own stripes, whose phase follows the
    frame and not the background's rows; its corner pixels follow the frame too); `drop_rows` middle rows cut out"""
    px = img.load()
    x0, y0, x1, y1 = box
    border = FRAME_COLOURS["legacy"]
    height = y1 - y0 + 1
    cut_from = y0 + (height - drop_rows) // 2
    if drop_rows % 2:
        raise SystemExit("legacy: cut an even number of rows (the stripes alternate)")
    if drop_rows:
        # the rows cut out and their neighbours must be plain middle rows (the same border pattern), or the frame
        # would break
        pattern = [px[x, cut_from - 1] in border for x in range(x0, x1 + 1)]
        for y in range(cut_from - 1, cut_from + drop_rows + 1):
            if [px[x, y] in border for x in range(x0, x1 + 1)] != pattern:
                raise SystemExit(f"legacy: row {y} of the frame is not a plain middle row")
    keep_rows = [y for y in range(y0, y1 + 1) if not (cut_from <= y < cut_from + drop_rows)]
    pixels = {}
    for ny, y in enumerate(keep_rows):
        for x in range(x0, x1 + 1):
            pixels[(x - x0, ny)] = ("fixed", px[x, y])
    return Decal("legacy", pixels, {}, (x1 - x0 + 1, len(keep_rows)))


def verify_decal(decal: Decal, source: Image.Image, clean: Image.Image, box) -> None:
    """Pasting the decal back at its source spot must give the source image again (the frame's box and a pixel round)"""
    test = clean.copy()
    decal.paste(test, clean, (box[0], box[1]))
    region = (box[0] - 1, box[1] - 1, box[2] + 2, box[3] + 2)
    got, want = pixels(test.crop(region)), pixels(source.crop(region))
    if got != want:
        diff = sum(1 for a, b in zip(got, want) if a != b)
        raise SystemExit(f"{decal.theme}: the decal at {box} does not rebuild its source ({diff} px differ)")


# ---------------------------------------------------------------------------------------------------------------
# 4. building
# ---------------------------------------------------------------------------------------------------------------


def to_palette(img: Image.Image, palette_source: Image.Image) -> Image.Image:
    """The image in the source PNG's palette (every colour must be one of it)"""
    pal = palette_source.getpalette()
    index = {}
    for i in range(len(pal) // 3):
        index.setdefault(tuple(pal[i * 3 : i * 3 + 3]), i)
    out = Image.new("P", img.size)
    out.putpalette(pal)
    data = []
    for c in pixels(img):
        if c not in index:
            raise SystemExit(f"colour {c} is not in the source palette")
        data.append(index[c])
    out.putdata(data)
    if "transparency" in palette_source.info:
        out.info["transparency"] = palette_source.info["transparency"]
    return out


def build_theme(theme: str) -> dict[str, Image.Image]:
    folder = THEMES[theme]
    double = load_rgb(folder / "party_bg_double.png")
    manage = load_rgb(folder / "party_bg_double_manage.png")
    colours = FRAME_COLOURS[theme]
    double_boxes = find_frames(double, colours)
    manage_boxes = find_frames(manage, colours)
    # the double backgrounds: two active frames (x < 140) and four bench frames
    for name, boxes in (("double", double_boxes), ("double_manage", manage_boxes)):
        actives = [b for b in boxes if b[0] < 140]
        benches = [b for b in boxes if b[0] >= 140]
        if len(actives) != 2 or len(benches) != 4:
            raise SystemExit(f"{theme} {name}: expected 2 + 4 frames, found {boxes}")

    if theme == "default":
        tile = default_grid_tile([(double, double_boxes), (manage, manage_boxes)])
        clean_double = erase_default(double, double_boxes, tile)
        clean_manage = erase_default(manage, manage_boxes, tile)
    else:
        clean_double = clean_manage = erase_legacy([(double, double_boxes), (manage, manage_boxes)])
    check_clean(clean_double, theme)
    check_clean(clean_manage, theme)
    if pixels(clean_double) != pixels(clean_manage):
        raise SystemExit(f"{theme}: the two double backgrounds are not the same once their frames are erased")

    bench_box = [b for b in double_boxes if b[0] >= 140][0]
    if theme == "default":
        active_box = [b for b in manage_boxes if b[0] < 140][0]
        active = cut_default_decal(manage, clean_manage, active_box)
        bench = cut_default_decal(double, clean_double, bench_box)
        verify_decal(active, manage, clean_manage, active_box)
        verify_decal(bench, double, clean_double, bench_box)
        # also every other frame of the same kind must be the same decal (so any of them could have been cut)
        for box in [b for b in manage_boxes if b[0] < 140]:
            if cut_default_decal(manage, clean_manage, box).layout() != active.layout():
                raise SystemExit(f"default: active frames differ ({box})")
    else:
        active_box = [b for b in double_boxes if b[0] < 140][0]
        full = cut_legacy_decal(double, active_box)
        # shortened for the 41-px short slot: 47 -> 39 rows, as the default short frame is 8 rows below its long one
        active = cut_legacy_decal(double, active_box, drop_rows=8)
        bench = cut_legacy_decal(double, bench_box)
        test = clean_double.copy()
        for box in double_boxes:
            (full if box[0] < 140 else bench).paste(test, clean_double, (box[0], box[1]))
        if pixels(test) != pixels(double):
            raise SystemExit("legacy: the decals do not rebuild party_bg_double.png")

    offsets = FRAME_OFFSET[theme]
    outputs = {}
    for mode, bench_ys in (("party_bg_triple", BENCH_Y), ("party_bg_triple_manage", BENCH_Y_MANAGE)):
        img = clean_double.copy()
        for y in ACTIVE_Y:
            active.paste(img, clean_double, (ACTIVE_X + offsets["active"][0], y + offsets["active"][1]))
        for y in bench_ys:
            bench.paste(img, clean_double, (BENCH_X + offsets["bench"][0], y + offsets["bench"][1]))
        outputs[mode] = to_palette(img, Image.open(folder / "party_bg_double.png"))
    return outputs


# ---------------------------------------------------------------------------------------------------------------
# 5. previews
# ---------------------------------------------------------------------------------------------------------------

PREVIEW_SCALE = 2


def frame_of(folder: Path, atlas: str, frame: str) -> Image.Image:
    data = json.loads((folder / f"{atlas}.json").read_text(encoding="utf-8"))
    for f in data["textures"][0]["frames"]:
        if f["filename"] == frame:
            r = f["frame"]
            return Image.open(folder / f"{atlas}.png").convert("RGBA").crop((r["x"], r["y"], r["x"] + r["w"], r["y"] + r["h"]))
    raise SystemExit(f"no frame {frame} in {atlas}")


def sprite_folder(folder: Path, atlas: str) -> Path:
    """The legacy theme falls back to the default sprite when it has none of its own"""
    return folder if (folder / f"{atlas}.png").exists() else UI


def paste_at(canvas: Image.Image, sprite: Image.Image, x: float, y: float, centre: bool = False) -> None:
    s = PREVIEW_SCALE
    big = sprite.resize((sprite.width * s, sprite.height * s), Image.NEAREST)
    px, py = x * s, y * s
    if centre:
        px -= big.width / 2
        py -= big.height / 2
    canvas.alpha_composite(big, (round(px), round(py)))


def layout_panel(folder: Path, bg: Image.Image, actives: list, benches: list, members: int, short: bool, toggle) -> Image.Image:
    s = PREVIEW_SCALE
    canvas = bg.convert("RGBA").resize((bg.width * s, bg.height * s), Image.NEAREST)
    main_atlas = "party_slot_main_short" if short else "party_slot_main"
    main_folder = sprite_folder(folder, main_atlas)
    bench_folder = sprite_folder(folder, "party_slot")
    for i in range(members):
        selected = "_sel" if i == 0 else ""
        if i < len(actives):
            paste_at(canvas, frame_of(main_folder, main_atlas, f"{main_atlas}{selected}"), ACTIVE_X, actives[i])
        elif i - len(actives) < len(benches):
            paste_at(canvas, frame_of(bench_folder, "party_slot", f"party_slot{selected}"), BENCH_X, benches[i - len(actives)])
    cancel_folder = sprite_folder(folder, "party_cancel")
    paste_at(canvas, frame_of(cancel_folder, "party_cancel", "party_cancel"), *CANCEL_CENTRE, centre=True)
    if toggle is not None:
        transfer_folder = sprite_folder(folder, "party_transfer")
        paste_at(canvas, frame_of(transfer_folder, "party_transfer", "normal"), *toggle, centre=True)
    return canvas


def label(img: Image.Image, text: str) -> Image.Image:
    out = Image.new("RGBA", (img.width, img.height + 14), (32, 32, 40, 255))
    out.alpha_composite(img, (0, 14))
    ImageDraw.Draw(out).text((4, 1), text, fill=(235, 235, 235, 255))
    return out


def grid(panels: list[list[Image.Image]], gap: int = 6) -> Image.Image:
    w = max(sum(p.width for p in row) + gap * (len(row) + 1) for row in panels)
    h = sum(max(p.height for p in row) for row in panels) + gap * (len(panels) + 1)
    sheet = Image.new("RGBA", (w, h), (20, 20, 24, 255))
    y = gap
    for row in panels:
        x = gap
        for p in row:
            sheet.alpha_composite(p, (x, y))
            x += p.width + gap
        y += max(p.height for p in row) + gap
    return sheet


def write_previews(built: dict[str, dict[str, Image.Image]]) -> list[Path]:
    DOCS.mkdir(parents=True, exist_ok=True)
    written = []
    rows = []
    for theme, folder in THEMES.items():
        row = []
        for name in ("party_bg_double", "party_bg_double_manage"):
            img = Image.open(folder / f"{name}.png").convert("RGBA")
            row.append(label(img.resize((640, 360), Image.NEAREST), f"{theme}: {name} (source)"))
        for name, img in built[theme].items():
            row.append(label(img.convert("RGBA").resize((640, 360), Image.NEAREST), f"{theme}: {name} (new)"))
        rows.append(row)
    path = DOCS / "build_party_textures.png"
    grid(rows).save(path)
    written.append(path)

    for theme, folder in THEMES.items():
        double = Image.open(folder / "party_bg_double.png")
        double_manage = Image.open(folder / "party_bg_double_manage.png")
        triple = built[theme]["party_bg_triple"]
        triple_manage = built[theme]["party_bg_triple_manage"]
        panels = [
            [
                label(layout_panel(folder, double, DOUBLE_ACTIVE_Y, DOUBLE_BENCH_Y, 6, False, None), "double, switch (6)"),
                label(
                    layout_panel(folder, double_manage, DOUBLE_ACTIVE_Y_MANAGE, DOUBLE_BENCH_Y, 6, True, DOUBLE_TOGGLE_CENTRE),
                    "double, item manage (6)",
                ),
            ],
            [
                label(layout_panel(folder, triple, ACTIVE_Y, BENCH_Y, 6, True, None), "triple, switch (6)"),
                label(
                    layout_panel(folder, triple_manage, ACTIVE_Y, BENCH_Y_MANAGE, 6, True, TOGGLE_CENTRE),
                    "triple, item manage (6)",
                ),
            ],
            [
                label(layout_panel(folder, triple, ACTIVE_Y, BENCH_Y, 4, True, None), "triple, switch (4: two empty frames)"),
                label(
                    layout_panel(folder, triple_manage, ACTIVE_Y, BENCH_Y_MANAGE, 2, True, TOGGLE_CENTRE),
                    "triple, item manage (2)",
                ),
            ],
        ]
        path = DOCS / f"build_party_layout_{theme}.png"
        grid(panels).save(path)
        written.append(path)
    return written


def main() -> int:
    check_only = "--check" in sys.argv[1:]
    built = {theme: build_theme(theme) for theme in THEMES}
    differ = []
    for theme, outputs in built.items():
        for name, img in outputs.items():
            path = THEMES[theme] / f"{name}.png"
            if check_only:
                if not path.exists() or pixels(Image.open(path).convert("RGB")) != pixels(img.convert("RGB")):
                    differ.append(path)
            else:
                img.save(path, optimize=True)
                print(f"wrote {path} {img.size}")
    if check_only:
        for path in differ:
            print(f"differs: {path}")
        return 1 if differ else 0
    for path in write_previews(built):
        print(f"wrote {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
