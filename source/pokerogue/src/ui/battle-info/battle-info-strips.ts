/**
 * Local fork (2026-11-27): the Triple Battle challenge's one-row info strips (더블·트리플 C단계; plan
 * docs/더블_트리플_챌린지_계획_20261126.md, survey docs/더블_트리플_조사_20261126.md "survey:triple-ui"). The user's
 * decision (11-26): three slim one-row strips per side (status, name, gender, Lv, HP bar; 13 px high), made from the
 * info box art by a recipe script (tools/triple_ui/make_strips.py), that open into the double battle's boxes while the
 * stats key is held.
 *
 * This module is plain data and pure functions (no game objects): where each slot's strip and its opened box stand,
 * where the strip's parts go inside it, and which strips may open while the move detail card is shown. `BattleInfo`
 * applies it (`setTripleSlot`); the tests read it.
 *
 * Coordinates are the field UI's (the battle info containers' parent: y = 0 is the bottom of the screen), each a
 * container's origin: the right-middle of its box, as the double battle's boxes.
 */

/** A slot of the triple field (field index) */
export type TripleSlot = 0 | 1 | 2;
/** Which side's strips */
export type StripSide = "player" | "enemy";

/** The strip's size (the textures pbinfo_player_strip / pbinfo_enemy_strip, both themes) */
export const TRIPLE_STRIP_WIDTH = 136;
export const TRIPLE_STRIP_HEIGHT = 13;

/** The strips' textures (the legacy theme's copies load with them: `loadImage` in loading-scene.ts) */
export const TRIPLE_STRIP_TEXTURES: Readonly<Record<StripSide, string>> = Object.freeze({
  player: "pbinfo_player_strip",
  enemy: "pbinfo_enemy_strip",
});
/** The compact effectiveness label's 3-slice (the strip's end, plain body, the end mirrored) */
export const TRIPLE_STRIP_LABEL_TEXTURE = "pbinfo_enemy_strip_label";
/** The width of each end of the label's 3-slice */
export const TRIPLE_STRIP_LABEL_END = 8;

/**
 * Where each slot's strip stands (its right-middle), stair-stepped as the double battle's boxes, 14 px apart: on screen
 * the foes' strips take y 24-37 / 38-51 / 52-65 (x 8-144 / 4-140 / 0-136), the player's y 90-103 / 104-117 / 118-131
 * (x 176-312 / 180-316 / 184-320)
 */
export const TRIPLE_STRIP_POSITIONS: Readonly<Record<StripSide, readonly (readonly [number, number])[]>> =
  Object.freeze({
    enemy: [
      [144, -149.5],
      [140, -135.5],
      [136, -121.5],
    ],
    player: [
      [312, -83.5],
      [316, -69.5],
      [320, -55.5],
    ],
  });

/**
 * Where each slot's box stands while its strip is open (the stats key held): the double battle's boxes (mini, or the
 * boss box) stacked by slot without overlap (`TRIPLE_EXPANDED_EXTENT`; the legacy theme's boxes are taller)
 */
export const TRIPLE_EXPANDED_POSITIONS: Readonly<
  Record<"normal" | "legacy", Readonly<Record<StripSide, readonly (readonly [number, number])[]>>>
> = Object.freeze({
  normal: {
    enemy: [
      [140, -141],
      [135, -117],
      [130, -93],
    ],
    player: [
      [304, -100],
      [312, -76],
      [320, -52],
    ],
  },
  legacy: {
    enemy: [
      [140, -141],
      [135, -113],
      [130, -85],
    ],
    player: [
      [304, -108],
      [312, -81],
      [320, -54],
    ],
  },
});

/**
 * The opened box's rows above and below its container's y: the mini boxes' opaque rows (the enemy's ends at row 24,
 * 9.5 below, as the move detail card's `FOE_INFO_BOX_BOTTOM`). The legacy theme's boxes have an outer line and a drop
 * shadow: the enemy's rows 0-27 (as `FOE_INFO_BOX_BOTTOM.legacy`), the player's 0-26 (its shadow goes under the next)
 */
export const TRIPLE_EXPANDED_EXTENT: Readonly<
  Record<"normal" | "legacy", Readonly<Record<StripSide, readonly [number, number]>>>
> = Object.freeze({
  normal: { enemy: [-13.5, 9.5], player: [-19, 4] },
  legacy: { enemy: [-15.5, 12.5], player: [-21, 6] },
});

/**
 * Where the strip's parts go, from its right-middle: [name, fitted, title dropped][gender][Lv up to 3 digits, or the
 * status in its place][48-px HP bar]. The status takes the level's place (as the Gen 3 boxes do): 136 px leave the name
 * 39 px beside the level and the bar; a status in front of the name would leave it 14.
 * - name: its text's top-left (the 12 px letters stand 2.2-9.8 px below it, centred on the strip)
 * - level: the level container ("Lv" ends 5.5 px right of it, its digits follow: up to x -57.5)
 * - status: the status icon's top-left (20x8), where "Lv" starts
 * - hpBar: the 48x2 bar's top-left, inside the slot the recipe pasted at columns 80-131 (82-129 for the bar)
 *
 * Local fork (2026-11-28): the level's digits are drawn at 5/6 (the user, 11-27 evening: "레벨에서 숫자텍스트 살짝만
 * 줄여보죠, 픽셀 자체를 줄이진말고 배율을 좀 쳐서": the same art, every art pixel 5 canvas pixels instead of 6), left-aligned
 * after "Lv" and on its bottom line. Three digits take 20 px instead of 24 and still end at x -57.5, so "Lv" (and the
 * status in its place) moved 4 px right and the name got the 4 px: 39 px (35 before) with the gender symbol's room.
 */
export const TRIPLE_STRIP_LAYOUT = Object.freeze({
  nameX: -132,
  nameY: -6.2,
  levelX: -83,
  levelY: 0,
  /** The scale of the level's digits in the strip (8x8 art, 6.67 px drawn) */
  levelDigitScale: 5 / 6,
  /** The digits' pitch in the strip (8 px apart at full size) */
  levelDigitPitch: (8 * 5) / 6,
  /** The digits' left edge, from the level container (where "Lv" ends) */
  levelDigitsX: 5.5,
  /** The digits' bottom, from the level container ("Lv"'s bottom line) */
  levelDigitsBottom: 3.5,
  statusX: -85,
  statusY: -4,
  hpBarX: -54,
  hpBarY: -0.5,
  /** The effectiveness label's left edge, right of the strip */
  labelX: 1,
  /** The label's text, from the label's left edge (and its top, as the name's) */
  labelTextX: 4,
});

/**
 * How far right of its place a boss's info box stands while shown: `Pokemon.showInfo` slides a boss's box in from
 * 198 px left by 246 px (and `hideInfo` back), for the 48-px-wider boss box. The strip is not wider, so it is placed
 * this much left of its slot to land on it.
 */
export const BOSS_SHOW_SHIFT = 48;

/** A strip's box on screen (field UI coordinates) */
export interface StripRect {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** Where `side`'s strip of `slot` is drawn */
export function getTripleStripRect(side: StripSide, slot: TripleSlot): StripRect {
  const [x, y] = TRIPLE_STRIP_POSITIONS[side][slot];
  return {
    left: x - TRIPLE_STRIP_WIDTH,
    right: x,
    top: y - TRIPLE_STRIP_HEIGHT / 2,
    bottom: y + TRIPLE_STRIP_HEIGHT / 2,
  };
}

/** The rows `side`'s opened box of `slot` takes (its x is not needed: every box of a side shares its columns) */
export function getTripleExpandedRows(side: StripSide, slot: TripleSlot, legacy: boolean): [number, number] {
  const theme = legacy ? "legacy" : "normal";
  const y = TRIPLE_EXPANDED_POSITIONS[theme][side][slot][1];
  const [above, below] = TRIPLE_EXPANDED_EXTENT[theme][side];
  return [y + above, y + below];
}

/**
 * Which of a side's strips open while the stats key is held: all of them, but (the foes' side only) while the move
 * detail card is shown none whose box would reach under the card's top, and none whose box would cover a strip that
 * stays closed (the closed one would be hidden under it). Today's numbers leave no foe strip open under the card.
 * @param side - Whose strips
 * @param slots - The slots whose strips are shown
 * @param cardTop - The move detail card's top (field UI y), `null` when no card is shown
 * @param legacy - Whether the legacy theme's (taller) boxes are drawn
 * @returns The slots that open, in slot order
 */
export function getExpandingStripSlots(
  side: StripSide,
  slots: readonly TripleSlot[],
  cardTop: number | null,
  legacy: boolean,
): TripleSlot[] {
  const shown = [...new Set(slots)].sort();
  let open = shown.filter(
    slot => side === "player" || cardTop == null || getTripleExpandedRows(side, slot, legacy)[1] <= cardTop,
  );
  for (let changed = true; changed; ) {
    changed = false;
    const closed = shown.filter(slot => !open.includes(slot));
    for (const slot of open) {
      const [top, bottom] = getTripleExpandedRows(side, slot, legacy);
      if (
        closed.some(
          other => top < getTripleStripRect(side, other).bottom && getTripleStripRect(side, other).top < bottom,
        )
      ) {
        open = open.filter(s => s !== slot);
        changed = true;
        break;
      }
    }
  }
  return open;
}

// #region The move detail card's top, for the rule above

let moveDetailCardTop: number | null = null;

/** The shown move detail card's top (field UI y), `null` when none is shown */
export function getMoveDetailCardTop(): number | null {
  return moveDetailCardTop;
}

/** Note the shown move detail card's top (`null` when it closes); `noteMoveDetailCard` in battle-info.ts calls it */
export function setMoveDetailCardTop(top: number | null): void {
  moveDetailCardTop = top;
}

// #endregion
