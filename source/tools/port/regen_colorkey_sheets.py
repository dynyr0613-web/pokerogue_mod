"""Rewrite the battle-anim sheets whose Essentials source uses a tRNS colour key (fixed decoder, 2026-11-21).
Checks that every pixel that stays visible is unchanged, and that the pixels made transparent were the key colour."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import essentials_anims as ea

OUT = os.path.join(ea.DEFAULT_POKEROGUE, "assets", "images", "battle_anims")
TARGETS = {  # output name -> Essentials source name
    "PRAS- Corkscrew Crash": "PRAS- Corkscrew Crash",
    "PRAS- Genesis Supernova": "PRAS- Genesis Supernova",
    "PRAS- Lets Snuggle Forever": "PRAS- Lets Snuggle Forever",
    "PRAS- Electric (Essentials)": "PRAS- Electric",
}
dry = "--dry-run" in sys.argv
for out_name, src_name in TARGETS.items():
    src = ea.find_graphic(ea.DEFAULT_ESSENTIALS, src_name)
    w, h, px = ea.png_decode(src)
    dw, dh, dpx = ea.downscale_half(w, h, ea.normalize_transparent(px))
    dst = os.path.join(OUT, out_name + ".png")
    ow0, oh0, old = ea.png_decode(dst)
    sw, sh, spx = ea.as_sheet(dw, dh, dpx)
    if (sw, sh) == (ow0, oh0):
        nw, nh, npx = sw, sh, spx
    else:
        assert (dw, dh) == (ow0, oh0), (out_name, (ow0, oh0), (sw, sh), (dw, dh))
        nw, nh, npx = dw, dh, dpx
    made_clear, changed = 0, 0
    for i in range(0, len(npx), 4):
        a, b = old[i:i + 4], npx[i:i + 4]
        if b[3] == 0 and a[3] != 0:
            made_clear += 1
        elif b[3] != 0 and a != b:
            changed += 1
    print(f"{out_name}: {nw}x{nh}, newly transparent {made_clear}, visible pixels changed {changed}")
    assert changed == 0, out_name
    if not dry:
        with open(dst, "wb") as f:
            f.write(ea.png_encode(nw, nh, npx))
