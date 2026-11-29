/**
 * Local fork (2026-11-27): where the Pokémon of a triple battle stand and in which order they are drawn (stage C of the
 * Double / Triple Battle challenges; plan docs/더블_트리플_챌린지_계획_20261126.md, screen survey
 * docs/더블_트리플_조사_20261126.md "survey:triple-ui"). Single and double battles never read this module: their spots
 * (`FieldPosition.CENTER` / `LEFT` / `RIGHT`) stay in `Pokemon.getFieldPositionOffset` exactly as they were, and every
 * helper here that touches the scene does nothing outside a triple battle.
 *
 * Field coordinates are the field container's own (320 x 132 visible, the message window below y 132). A Pokémon's
 * container origin is its feet (bottom centre). The offsets are added to where the Pokémon stands at the centre: the
 * player's (106, 148), the enemy's (234, 84) after the encounter slide (an enemy reserve sent out later is built at
 * x 236, 2 px to the right, as in single and double battles).
 *
 * The last part (2026-11-27 evening and night) is the giant layouts of a triple battle with a big (G-Max / Dynamax /
 * alpha giant) sprite: P5 when only the player's side has one (no zoom, the player's side drawn 0.75x on a larger
 * platform), D3 when the enemy's side has one (a fixed 0.6 zoom, a larger ground), each with feet tables by where the
 * giants stand. The field zoom (`fieldZoomFor`) is read in every battle, but it gives single and double battles, and a
 * triple without a big sprite, exactly the zoom they had; a giant layout is only ever turned on in a triple battle
 * (`applyTripleFieldLayout`), and a centre spot reads it only while it is on.
 * @module
 */

import { globalScene } from "#app/global-scene";
import { BattlerTagType } from "#enums/battler-tag-type";
import { FieldPosition } from "#enums/field-position";

/** A triple field slot: 0 left, 1 centre, 2 right (the field index of the Pokémon standing there) */
export type TripleSlot = 0 | 1 | 2;

/**
 * What the draw order reads from a Pokémon on the field (`Pokemon` has all of it; a structural type keeps this module
 * free of an import back from pokemon.ts, which imports it)
 */
export interface FieldSlotPokemon {
  readonly fieldPosition: FieldPosition;
  isPlayer(): boolean;
  getFieldIndex(): number;
  getFieldPositionOffset(): [number, number];
}

/** An `[x, y]` offset in field pixels */
export type FieldOffset = readonly [x: number, y: number];

/** Where a Pokémon stands at the centre of its side (its feet), before any field position offset */
export const FIELD_CENTER_FEET: Readonly<Record<"player" | "enemy", FieldOffset>> = {
  player: [106, 148],
  enemy: [234, 84],
};

/**
 * The triple field's spots, offsets from the centre ({@linkcode FIELD_CENTER_FEET}) by slot. Measured in the survey:
 * player feet (60, 138) / (106, 143) / (150, 148), enemy feet (186, 74) / (232, 79) / (276, 84). Spacing 44-46 px (64 in
 * a double battle), each slot 5 px further forward than the one to its left, so sprites up to about 84 px wide fit
 * whole and every foot stays on the arena platforms. No sprite shrink (the user's decision).
 */
export const TRIPLE_SLOT_OFFSETS: Readonly<
  Record<"player" | "enemy", readonly [FieldOffset, FieldOffset, FieldOffset]>
> = {
  player: [
    [-46, -10],
    [0, -5],
    [44, 0],
  ],
  enemy: [
    [-48, -10],
    [-2, -5],
    [42, 0],
  ],
};

/**
 * How far a Pokémon steps aside from its Substitute doll in a triple battle (`Pokemon.getSubstituteOffset`): about two
 * thirds of the single / double battle's [-30, 10] / [30, -10], so it does not land on its neighbour 44-46 px away
 */
export const TRIPLE_SUBSTITUTE_OFFSETS: Readonly<Record<"player" | "enemy", FieldOffset>> = {
  player: [-20, 8],
  enemy: [20, -8],
};

/** The triple slot a field position stands for, or `null` for the single / double battle positions */
export function tripleSlotOf(position: FieldPosition): TripleSlot | null {
  switch (position) {
    case FieldPosition.TRIPLE_LEFT:
      return 0;
    case FieldPosition.TRIPLE_CENTER:
      return 1;
    case FieldPosition.TRIPLE_RIGHT:
      return 2;
    default:
      return null;
  }
}

/** Whether a field position is one of the triple field's spots */
export function isTripleFieldPosition(position: FieldPosition): boolean {
  return tripleSlotOf(position) !== null;
}

/**
 * The offset of a triple slot's spot for one side (a fresh array, so callers may change it)
 * @param slot - The triple slot
 * @param player - Whether the Pokémon is the player's
 */
export function tripleSlotOffset(slot: TripleSlot, player: boolean): [number, number] {
  const [x, y] = TRIPLE_SLOT_OFFSETS[player ? "player" : "enemy"][slot];
  return [x, y];
}

/** The Substitute offset of a triple battle for one side (a fresh array) */
export function tripleSubstituteOffset(player: boolean): [number, number] {
  const [x, y] = TRIPLE_SUBSTITUTE_OFFSETS[player ? "player" : "enemy"];
  return [x, y];
}

/** Whether the current battle is a triple battle (three field slots per side) */
export function isTripleBattleField(): boolean {
  return (globalScene?.currentBattle?.getBattlerCount() ?? 1) >= 3;
}

/**
 * Local fork (2026-11-27): a Pokémon drawn larger than this (G-Max and Dynamax 1.5x, an alpha giant 1.65x, the
 * starmobiles; not the alpha's 1.1x) is a giant: it puts a triple battle in a giant layout ({@linkcode
 * tripleFieldLayoutFor}). Until the user's decision of 16:55 it also sent that Pokémon to the back of its side; the
 * draw order is strictly by slot now.
 */
export const TRIPLE_BIG_SPRITE_SCALE = 1.25;

/** What {@linkcode fieldDepthOrder} sorts by */
export interface FieldDepthKey {
  /** The player's side is drawn above the whole enemy side */
  readonly player: boolean;
  /** The rank within its side, higher drawn above: the triple slot (0 left at the back, 2 right in front) */
  readonly rank: number;
  /** The tie-break, lower first */
  readonly fieldIndex: number;
}

/**
 * The back-to-front draw order of a triple field: every enemy below every player Pokémon; within a side strictly by
 * rank, the slot, so slot 3 (field index 2, the right) is in front, slot 2 in the middle and slot 1 at the back, on
 * both sides and whatever their size (the user, 2026-11-27 16:55: "1 / 2 / 3 순으로 있다면 3번이 가장 앞(뒷면이든
 * 앞면이든)으로 보이고, 2가 중간, 1이 뒤가 되도록"); ties by field index, then by the input order. Pure.
 * @param entries - The Pokémon (or anything else) to order
 * @param key - What to sort each entry by
 * @returns A new array, back first
 */
export function fieldDepthOrder<T>(entries: readonly T[], key: (entry: T) => FieldDepthKey): T[] {
  return entries
    .map((entry, index) => ({ entry, index, k: key(entry) }))
    .sort(
      (a, b) =>
        Number(a.k.player) - Number(b.k.player)
        || a.k.rank - b.k.rank
        || a.k.fieldIndex - b.k.fieldIndex
        || a.index - b.index,
    )
    .map(e => e.entry);
}

/**
 * Puts the items of `ordered` that are in `list` into that order, using only the places they already take in `list`
 * (every other item keeps its index, e.g. a Substitute doll or an animation sprite between two Pokémon). Works on a
 * Phaser container's `list` the way `Container.swap` does (a plain array swap, no events). Pure on its arguments.
 * @param list - The array to reorder in place
 * @param ordered - The wanted order, back first; items not in `list` and repeats are skipped
 * @returns Whether anything moved
 */
export function reorderWithin<T>(list: T[], ordered: readonly T[]): boolean {
  const members = ordered.filter((item, i) => ordered.indexOf(item) === i && list.includes(item));
  const places = members.map(item => list.indexOf(item)).sort((a, b) => a - b);
  let moved = false;
  members.forEach((item, i) => {
    const current = list.indexOf(item);
    const place = places[i];
    if (current !== place) {
      [list[current], list[place]] = [list[place], list[current]];
      moved = true;
    }
  });
  return moved;
}

/**
 * The depth key of a Pokémon on the field: its side and its rank, the triple slot of its spot, else its field index (a
 * lone survivor moved to the centre keeps its own slot's rank). Its size and its spot's y no longer count (16:55).
 */
export function pokemonDepthKey(pokemon: FieldSlotPokemon): FieldDepthKey {
  return {
    player: pokemon.isPlayer(),
    rank: tripleSlotOf(pokemon.fieldPosition) ?? pokemon.getFieldIndex(),
    fieldIndex: pokemon.getFieldIndex(),
  };
}

/**
 * Local fork (2026-11-27), QA fix: a draw order with each Pokémon's Substitute doll right beside it: under a player's
 * Pokémon (which stands in front of its doll, as `bringToTop` leaves it in single and double battles), over an enemy's
 * (which steps back behind it). Pure.
 * @param ordered - The Pokémon, back first
 * @param isPlayer - Whether an entry is the player's
 * @param dollOf - An entry's doll, if it has one
 */
export function withSubstituteDolls<T>(
  ordered: readonly T[],
  isPlayer: (entry: T) => boolean,
  dollOf: (entry: T) => unknown,
): unknown[] {
  return ordered.flatMap(entry => {
    const doll = dollOf(entry);
    if (doll == null) {
      return [entry];
    }
    return isPlayer(entry) ? [doll, entry] : [entry, doll];
  });
}

/** The Substitute doll a Pokémon has on the field (its Substitute tag's sprite, once the doll has come out) */
function substituteDollOf(pokemon: FieldSlotPokemon): unknown {
  const owner = pokemon as { getTag?(type: BattlerTagType): { sprite?: unknown } | undefined };
  return owner.getTag?.(BattlerTagType.SUBSTITUTE)?.sprite;
}

/**
 * Re-sorts the field Pokémon's sprites by {@linkcode fieldDepthOrder} (enemies below players, strictly by slot within a
 * side, slot 2 in front), each one's Substitute doll beside it. Called after every summon and reposition (a size change
 * no longer moves anything); does nothing outside a triple battle, where the single / double battle code keeps its own
 * `moveBelow` / `bringToTop` calls.
 */
export function sortFieldDepth(): void {
  if (!isTripleBattleField() || !globalScene.field) {
    return;
  }
  const pokemon: FieldSlotPokemon[] = [...globalScene.getEnemyField(), ...globalScene.getPlayerField()];
  const ordered = withSubstituteDolls(fieldDepthOrder(pokemon, pokemonDepthKey), p => p.isPlayer(), substituteDollOf);
  reorderWithin<unknown>(globalScene.field.list, ordered);
}

/**
 * Moves `items` (in that order) right below or right above `anchor` in `list`, as a plain array move like
 * `Container.moveBelow` (no events). Phaser's `moveAbove` / `moveBelow` leave an item that already is above / below
 * alone, wherever it is. Pure on its arguments; nothing moves when `anchor` is not in `list`.
 */
export function placeBeside<T>(list: T[], items: readonly T[], anchor: T, above: boolean): void {
  if (!list.includes(anchor)) {
    return;
  }
  const moving = items.filter((item, i) => item !== anchor && items.indexOf(item) === i && list.includes(item));
  for (const item of moving) {
    list.splice(list.indexOf(item), 1);
  }
  const at = list.indexOf(anchor) + (above ? 1 : 0);
  list.splice(at, 0, ...moving);
}

/**
 * Local fork (2026-11-27), QA fix: a Substitute doll (and its white flash) that the animation just added on top of the
 * field goes right beside its Pokémon in a triple battle: under the player's Pokémon, over the enemy's (as
 * {@linkcode withSubstituteDolls}), so the draw order of the slots holds (an enemy doll was drawn over the player's side,
 * and `bringToTop` put the player's Pokémon over its neighbours)
 * @returns `false` outside a triple battle (the caller runs the single / double battle code)
 */
export function placeSubstituteDoll(owner: FieldSlotPokemon, sprites: readonly unknown[]): boolean {
  if (!isTripleBattleField() || !globalScene.field) {
    return false;
  }
  placeBeside<unknown>(globalScene.field.list, sprites, owner, !owner.isPlayer());
  return true;
}

/**
 * Local fork (2026-11-27), QA fix: the flash of a Substitute doll that breaks goes right above the doll in a triple
 * battle (the single / double battle code adds it on top of the field)
 * @returns `false` outside a triple battle, or when the doll is not on the field
 */
export function placeOverDoll(doll: unknown, sprites: readonly unknown[]): boolean {
  if (!isTripleBattleField() || !globalScene.field?.list.includes(doll as never)) {
    return false;
  }
  placeBeside<unknown>(globalScene.field.list, sprites, doll, true);
  return true;
}

/**
 * The back-to-front order of the field Pokémon's info boxes in a triple battle: the enemy's slots 0-2, then the
 * player's slots 0-2 (a lower slot's box under the next one's, as slot 0's is under slot 1's in a double battle), by
 * the triple slot of each one's spot, else its field index (a lone survivor at the centre). Pure.
 */
export function fieldInfoDepthOrder<T extends FieldSlotPokemon>(pokemon: readonly T[]): T[] {
  return fieldDepthOrder(pokemon, pokemonDepthKey);
}

/**
 * Sends `ordered` to the back of a container in that order (the first item ends up at the very back, the last right
 * above the others), the way `Pokemon.showInfo` sends a box back with `Container.sendToBack`
 */
export function sendToBackInOrder<T>(container: { sendToBack(child: T): unknown }, ordered: readonly T[]): void {
  for (let i = ordered.length - 1; i >= 0; i--) {
    container.sendToBack(ordered[i]);
  }
}

// --- Local fork (2026-11-27): the giant layouts of a triple battle (a G-Max / Dynamax / alpha giant on the field) ---
// The user's decisions: 16:50 "d3로 하는 대신, 땅(포켓몬 밑에 나오는 것)도 다이맥스 적용되었을때 키워서 작아보이지 않게
// 하고, 포켓몬들이 위로 붕 떠보이지 않게 위치도 아래쪽으로 조정 ... n은 적용하지 말구요" (variant D3 of
// docs/트리플_화면_20261127/배치_후보, ground and feet from the prototype tools/triple_ui/dynamax_d3_ground.py, candidate
// G1.2 in docs/트리플_화면_20261127/다이맥스_D3); the evening's second round: "우리만 다이맥스가 있고, 적은 다이맥스가
// 없는 상황의 트리플배틀도 또 다른 배치가 되도록" + "다이맥스 포켓몬이 어디 있느냐에 따라 포켓몬 배치도 다 다르게
// 만들어야할수도 있겠군요" + "0.75배 (P5)", the G-Max nudges ("잠만보도 조금 더 내려야 ... 적 라프라스는 조금 더
// 왼쪽", "잠만보만 6픽셀 정도 더 내린다면"); the tables come from tools/triple_ui/giant_layouts_v2.py
// (docs/트리플_화면_20261127/거인_배치_2차/giant_tables.json).
//
// Three layouts, picked from the field on every BattleScene.updateFieldScale of a triple battle:
// - plain: no giant on the field. Today's triple battle, untouched (its spots, its zoom by the old formula).
// - P5: giants only on the player's side. No zoom; the enemy side (Pokémon, platform, strips) exactly as in the plain
//   triple; the player's Pokémon drawn at 0.75x (a 1.5x giant at 1.125x), the player platform 1.4x and the player feet
//   from a table by which player slots hold giants (a lone survivor, always a giant here, on its own spot).
// - D3: any enemy giant. The fixed 0.6 zoom, the platforms 1.2x on screen, and the feet of both sides from tables by
//   which slots of that side hold giants (neighbours step away from a giant; a giant in enemy slot 3 is no longer cut
//   by the right edge).
// In both giant layouts a few G-Max sprites stand a little aside (GMAX_SPRITE_CORRECTIONS). Single and double battles
// never leave the plain layout. Everything is designed on screen (game px, 320 x 180, the message window from y 132)
// and turned into field px here.

/** The field zoom's fixed point, the same in field and screen px: the bottom centre of the field (BattleScene.setFieldScale) */
export const FIELD_ZOOM_ANCHOR: FieldOffset = [160, 132];

/** The field zoom of the D3 layout (an enemy giant), the same for a 1.5x G-Max / Dynamax sprite and a 1.65x alpha giant */
export const TRIPLE_WIDE_ZOOM = 0.6;

/**
 * The D3 feet on screen with no giant on that side, by slot (the first D3 of 11-27 evening, and the player side's row
 * while it has no giant): 56 px apart; the enemy's all at y 89, as low as they go above the player's strips (y 90.5);
 * the player's at y 136, just behind the message window
 */
export const TRIPLE_WIDE_SCREEN_FEET: Readonly<
  Record<"player" | "enemy", readonly [FieldOffset, FieldOffset, FieldOffset]>
> = {
  player: [
    [56, 136],
    [112, 136],
    [168, 136],
  ],
  enemy: [
    [180, 89],
    [236, 89],
    [292, 89],
  ],
};

/**
 * The arena platforms in the D3 layout: drawn on screen at 1.2x their normal size (not shrunk with the field), each
 * centred under its side's centre slot. A point of the platform's texture is put on a point of the screen: the enemy
 * platform's ellipse centre (216, 73) on (236, 80), so every enemy foot is 0.70-0.81 of the way down the ground under it;
 * the player platform's centre column on its cut (widest) row, (104, 132), on (112, 132), so the cut stays at the
 * message window's top edge as it always is
 */
export const TRIPLE_WIDE_GROUND = {
  screenScale: 1.2,
  player: { texturePoint: [104, 132] as FieldOffset, screenPoint: [112, 132] as FieldOffset },
  enemy: { texturePoint: [216, 73] as FieldOffset, screenPoint: [236, 80] as FieldOffset },
} as const;

/** Where the arena platforms' containers rest (field px) once the encounter slide is done (BattleScene.reset +300) */
export const ARENA_BASE_REST: Readonly<Record<"player" | "enemy", FieldOffset>> = {
  player: [0, 0],
  enemy: [20, 0],
};

/** A platform's ground sprites' place and size inside their `ArenaBase` container */
export interface GroundTransform {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/** The ground sprites' own transform outside the giant layouts (as `ArenaBase` makes them) */
export const GROUND_HOME: GroundTransform = { x: 0, y: 0, scale: 1 };

/** The field point drawn at a screen point under a field zoom (both in game px). Pure. */
export function fieldPointFromScreen(point: FieldOffset, zoom: number): [number, number] {
  const [ax, ay] = FIELD_ZOOM_ANCHOR;
  return [ax + (point[0] - ax) / zoom, ay + (point[1] - ay) / zoom];
}

/** The screen point a field point is drawn at under a field zoom (both in game px). Pure. */
export function screenPointFromField(point: FieldOffset, zoom: number): [number, number] {
  const [ax, ay] = FIELD_ZOOM_ANCHOR;
  return [ax + (point[0] - ax) * zoom, ay + (point[1] - ay) * zoom];
}

/** The offset of a triple slot's spot in D3 with no giant on that side, from its side's centre feet (a fresh array). Pure. */
export function tripleWideSlotOffset(slot: TripleSlot, player: boolean): [number, number] {
  const side = player ? "player" : "enemy";
  return offsetFromScreenFeet(TRIPLE_WIDE_SCREEN_FEET[side][slot], TRIPLE_WIDE_ZOOM, player);
}

/** The offset from a side's centre feet of the field point drawn at a screen foot under a zoom (a fresh array). Pure. */
function offsetFromScreenFeet(feet: FieldOffset, zoom: number, player: boolean): [number, number] {
  const [fx, fy] = fieldPointFromScreen(feet, zoom);
  const [cx, cy] = FIELD_CENTER_FEET[player ? "player" : "enemy"];
  return [fx - cx, fy - cy];
}

/**
 * A platform's ground transform inside its `ArenaBase` container for a screen size and anchor under a field zoom:
 * scaled by screenScale / zoom, moved so the texture point lands on its screen point while the container rests at
 * {@linkcode ARENA_BASE_REST}. A container on its way in (the encounter slides) carries the sprites along. Pure.
 */
function groundTransformFor(
  player: boolean,
  screenScale: number,
  texturePoint: FieldOffset,
  screenPoint: FieldOffset,
  zoom: number,
): GroundTransform {
  // the texture's top-left corner on screen, then in field px, less where the container rests
  const [ox, oy] = fieldPointFromScreen(
    [screenPoint[0] - screenScale * texturePoint[0], screenPoint[1] - screenScale * texturePoint[1]],
    zoom,
  );
  const [rx, ry] = ARENA_BASE_REST[player ? "player" : "enemy"];
  return { x: ox - rx, y: oy - ry, scale: screenScale / zoom };
}

/** The ground sprites' transform in the D3 layout: 1.2 / 0.6 = 2 inside the zoomed field, on their screen points. Pure. */
export function tripleWideGroundTransform(player: boolean): GroundTransform {
  const { texturePoint, screenPoint } = TRIPLE_WIDE_GROUND[player ? "player" : "enemy"];
  return groundTransformFor(player, TRIPLE_WIDE_GROUND.screenScale, texturePoint, screenPoint, TRIPLE_WIDE_ZOOM);
}

// --- The giant layouts' tables (second round, 11-27 night) ---

/** A triple battle's layout: no giant, giants only on the player's side, an enemy giant */
export type TripleLayoutMode = "plain" | "p5" | "d3";

/** Which slots (1-3) of one side hold a giant, in order; "" for none */
export type GiantPattern = "" | "1" | "2" | "3" | "12" | "13" | "23" | "123";

/** Every giant pattern */
export const GIANT_PATTERNS: readonly GiantPattern[] = ["", "1", "2", "3", "12", "13", "23", "123"];

/** Three feet on screen, slot 1 to 3 */
type ScreenFeet = readonly [FieldOffset, FieldOffset, FieldOffset];

/**
 * The enemy feet on screen in D3, by the enemy slots that hold a giant (giant_layouts_v2.py, 16 scenes per pattern,
 * an edge cut weighed 5x): a giant in slot 3 stands well inside the right edge (168 px cut off before), neighbours step
 * away from a giant. All at y 89 as before.
 */
export const D3_ENEMY_SCREEN_FEET: Readonly<Record<GiantPattern, ScreenFeet>> = {
  "": TRIPLE_WIDE_SCREEN_FEET.enemy,
  "1": [
    [179, 89],
    [245, 89],
    [296, 89],
  ],
  "2": [
    [171, 89],
    [236, 89],
    [300, 89],
  ],
  "3": [
    [174, 89],
    [217, 89],
    [277, 89],
  ],
  "12": [
    [172, 89],
    [242, 89],
    [300, 89],
  ],
  "13": [
    [174, 89],
    [225, 89],
    [278, 89],
  ],
  "23": [
    [171, 89],
    [219, 89],
    [278, 89],
  ],
  "123": [
    [174, 89],
    [225, 89],
    [279, 89],
  ],
};

/**
 * The player feet on screen in D3, by the player slots that hold a giant (a player giant in slot 3 is no longer hidden
 * 782 px by the strips); without a player giant the first D3 row (56 / 112 / 168), all at y 136
 */
export const D3_PLAYER_SCREEN_FEET: Readonly<Record<GiantPattern, ScreenFeet>> = {
  "": TRIPLE_WIDE_SCREEN_FEET.player,
  "1": [
    [50, 136],
    [111, 136],
    [158, 136],
  ],
  "2": [
    [50, 136],
    [109, 136],
    [168, 136],
  ],
  "3": [
    [50, 136],
    [88, 136],
    [143, 136],
  ],
  "12": [
    [50, 136],
    [121, 136],
    [172, 136],
  ],
  "13": [
    [50, 136],
    [102, 136],
    [152, 136],
  ],
  "23": [
    [50, 136],
    [98, 136],
    [152, 136],
  ],
  "123": [
    [50, 136],
    [111, 136],
    [173, 136],
  ],
};

/** P5: how large the player's Pokémon are drawn (the user's choice "0.75배 (P5)"): a 1.5x giant at 1.125x */
export const P5_PLAYER_DISPLAY_SCALE = 0.75;

/**
 * The player feet on screen in P5 (no zoom, so field px = screen px), by the player slots that hold a giant: the row
 * at y 136, a giant 3 px lower at 139. "" never happens (P5 always has a player giant): an even row as a fallback.
 */
export const P5_PLAYER_SCREEN_FEET: Readonly<Record<GiantPattern, ScreenFeet>> = {
  "": [
    [42, 136],
    [104, 136],
    [166, 136],
  ],
  "1": [
    [53, 139],
    [120, 136],
    [166, 136],
  ],
  "2": [
    [31, 136],
    [99, 139],
    [168, 136],
  ],
  "3": [
    [30, 136],
    [74, 136],
    [141, 139],
  ],
  "12": [
    [53, 139],
    [123, 139],
    [179, 136],
  ],
  "13": [
    [52, 139],
    [109, 136],
    [167, 139],
  ],
  "23": [
    [29, 136],
    [88, 139],
    [152, 139],
  ],
  "123": [
    [55, 139],
    [112, 139],
    [167, 139],
  ],
};

/** P5: where a lone player survivor (always a giant in P5) stands on screen: clear of the single info box and the edges */
export const P5_LONE_GIANT_FEET: FieldOffset = [104, 139];

/** P5: the player platform 1.4x, its centre column on its cut row (104, 132) kept at (104, 132); no zoom */
export const P5_PLAYER_GROUND = {
  screenScale: 1.4,
  texturePoint: [104, 132] as FieldOffset,
  screenPoint: [104, 132] as FieldOffset,
} as const;

/**
 * The G-Max sprites that stand a little aside in the giant layouts, in the sprite's own px (key: "back/" for the player's
 * back sprite, then the species id and form key). On screen they move by these times the giant's drawn size (D3 0.9,
 * P5 1.125, an alpha giant 1.1x that). Snorlax's back and Lapras's front are the user's own nudges (P5: Snorlax 6 px
 * lower; Lapras a little to the left, by eye: its heavy grey shell is right of its feet); the others are measured bodies
 * off the sprite's centre by more than 8 px (Pikachu 8.4, Cinderace's ball 9.7 and 3 empty rows, Corviknight 10.8 /
 * 12.2). Every other G-Max sprite, Eternatus and the starmobiles stay at 0.
 */
export const GMAX_SPRITE_CORRECTIONS: Readonly<Record<string, FieldOffset>> = {
  "back/143-gigantamax": [0, 16 / 3],
  "131-gigantamax": [-7, 0],
  "25-gigantamax": [8, 0],
  "back/25-gigantamax": [-8, 0],
  "815-gigantamax": [10, 3],
  "back/815-gigantamax": [-10, 3],
  "823-gigantamax": [-11, 0],
  "back/823-gigantamax": [12, 0],
};

/** A triple battle's layout now: the mode, the giant patterns, and the giants' sprite corrections */
export interface TripleFieldLayout {
  readonly mode: TripleLayoutMode;
  /** The enemy slots that hold a giant */
  readonly enemyGiants: GiantPattern;
  /** The player slots that hold a giant */
  readonly playerGiants: GiantPattern;
  /**
   * The G-Max corrections (field px) of the giants on the field, by Pokémon, fixed when the layout is picked (so a
   * form change before the next pick moves nobody by itself). 11-28 review fix: keyed by the Pokémon object, not its
   * id: a caught foe's id goes on to the new party member (EnemyPokemon.addToParty), which took the foe's correction
   * and stood that far off its spot for good.
   */
  readonly corrections: ReadonlyMap<object, FieldOffset>;
}

/** The plain layout: every single and double battle, and a triple battle without a giant */
export const PLAIN_TRIPLE_LAYOUT: TripleFieldLayout = Object.freeze({
  mode: "plain",
  enemyGiants: "",
  playerGiants: "",
  corrections: new Map<object, FieldOffset>(),
});

/** What {@linkcode tripleFieldLayoutFor} reads of a Pokémon of the field slots (`Pokemon` has all of it) */
export interface LayoutPokemon {
  readonly fieldPosition: FieldPosition;
  /** Whether it left the field (Pokemon.leaveField) and has not been set up on it again (Pokemon.fieldSetup) */
  readonly switchOutStatus: boolean;
  isPlayer(): boolean;
  isOnField(): boolean;
  getFieldIndex(): number;
  getSpriteScale(): number;
  getBattleSpriteId(): string;
}

/** Whether a sprite scale makes a giant (G-Max / Dynamax 1.5x, an alpha giant 1.65x, the starmobiles; not 1.1x). Pure. */
export function isGiantSpriteScale(scale: number): boolean {
  return scale > TRIPLE_BIG_SPRITE_SCALE;
}

/**
 * The giant pattern of one side from the slots its giants stand in (`null`: the centre spot of a lone survivor, which
 * counts as slot 2). Pure.
 */
export function giantPatternOf(slots: readonly (TripleSlot | null)[]): GiantPattern {
  return [...new Set(slots.map(slot => (slot ?? 1) + 1))].sort((a, b) => a - b).join("") as GiantPattern;
}

/** The layout for where the giants are: any enemy giant D3, else any player giant P5, else plain. Pure. */
export function tripleLayoutModeFor(enemyGiant: boolean, playerGiant: boolean): TripleLayoutMode {
  if (enemyGiant) {
    return "d3";
  }
  return playerGiant ? "p5" : "plain";
}

/**
 * The key of a battle sprite id in {@linkcode GMAX_SPRITE_CORRECTIONS}: "back/" kept, shiny / female / variant dropped
 * ("back__shiny__143-gigantamax_2" -> "back/143-gigantamax"). Pure.
 */
export function giantCorrectionKey(battleSpriteId: string): string {
  return battleSpriteId
    .split("__")
    .filter(part => part !== "shiny" && part !== "female")
    .join("/")
    .replace(/_[1-3]$/, "");
}

/** How large a side's Pokémon are drawn in a layout, times their own sprite scale: the player's 0.75 in P5, else 1. Pure. */
export function layoutDisplayScale(mode: TripleLayoutMode, player: boolean): number {
  return player && mode === "p5" ? P5_PLAYER_DISPLAY_SCALE : 1;
}

/**
 * Local fork (2026-11-28): how large the player's side's damage numbers are drawn in P5, times the Pokémon's own sprite
 * scale. They followed the side's drawn 0.75 (about 11.3 px against the foes' 15); the user: "P5 데미지 숫자 크기는
 * 과하지 않을 정도로만 줄여봅시다", so halfway: 0.875 (about 13 px).
 */
export const P5_PLAYER_DAMAGE_NUMBER_SCALE = 0.875;

/**
 * How large a side's damage numbers are drawn in a layout, times the Pokémon's own sprite scale: the player's 0.875 in
 * P5, else 1 (the foes' in P5, both sides in D3, every single, double and plain triple battle: as before). Pure.
 */
export function layoutDamageNumberScale(mode: TripleLayoutMode, player: boolean): number {
  return player && mode === "p5" ? P5_PLAYER_DAMAGE_NUMBER_SCALE : 1;
}

/**
 * The slot a Pokémon of the field slots counts in for the giant patterns: its spot's (`null` for the centre spot of a
 * lone survivor). 11-28 review fix: one not sent out yet this battle (still on the centre spot `init` gave it, neither
 * on the field nor gone from it, e.g. a trainer's third Pokémon while the first two come out) counts in the slot its
 * field index will take, not as the centre's slot 2, so a giant there no longer passes through the wrong pattern's
 * table until it is out. Pure.
 */
export function layoutSlotOf(pokemon: LayoutPokemon): TripleSlot | null {
  const slot = tripleSlotOf(pokemon.fieldPosition);
  if (slot !== null || pokemon.isOnField() || pokemon.switchOutStatus) {
    return slot;
  }
  const index = pokemon.getFieldIndex();
  return index >= 0 && index <= 2 ? (index as TripleSlot) : null;
}

/**
 * The layout of a triple battle's field (BattleScene.updateFieldScale): the mode by where the giants are, each side's
 * giant pattern, and the field px corrections of the giants whose sprite has one (in D3 both sides', in P5 the player's;
 * a sprite px times the giant's container scale). Pure on the Pokémon given.
 * @param field - The Pokémon of the field slots ({@linkcode tripleLayoutField})
 */
export function tripleFieldLayoutFor(field: readonly LayoutPokemon[]): TripleFieldLayout {
  const giants = field.filter(p => isGiantSpriteScale(p.getSpriteScale()));
  const enemyGiants = giants.filter(p => !p.isPlayer());
  const playerGiants = giants.filter(p => p.isPlayer());
  const mode = tripleLayoutModeFor(enemyGiants.length > 0, playerGiants.length > 0);
  if (mode === "plain") {
    return PLAIN_TRIPLE_LAYOUT;
  }
  const corrections = new Map<object, FieldOffset>();
  for (const giant of mode === "d3" ? giants : playerGiants) {
    const shift = GMAX_SPRITE_CORRECTIONS[giantCorrectionKey(giant.getBattleSpriteId())];
    if (shift != null) {
      const k = giant.getSpriteScale() * layoutDisplayScale(mode, giant.isPlayer());
      corrections.set(giant, [shift[0] * k, shift[1] * k]);
    }
  }
  return {
    mode,
    enemyGiants: giantPatternOf(enemyGiants.map(layoutSlotOf)),
    playerGiants: giantPatternOf(playerGiants.map(layoutSlotOf)),
    corrections,
  };
}

/**
 * Local fork (2026-11-28), review fix: the Pokémon a triple battle's layout and zoom are picked from: the field slots'
 * Pokémon that can fight (`getField(true)`), less the giants that left the field and are not on it (fled, Roared away,
 * recalled: a wild Dynamax Golisopod gone by Emergency Exit kept D3 on until the next wave, and the player's giants
 * recalled before a trainer wave turned P5 on at the trainer's first send-out, the player's platform 1.4x beside the
 * player's trainer). Only giants: the layout reads nothing else, and the plain triple's zoom (the old formula) keeps
 * every other Pokémon it always counted, so a triple without a giant is exactly as before. One being sent out again is
 * on the field container already (SummonPhase adds it before it picks the layout), so it counts; one not sent out yet
 * this battle counts in its slot ({@linkcode layoutSlotOf}).
 */
export function tripleLayoutField(): ReturnType<typeof globalScene.getField> {
  const { field } = globalScene;
  if (summoningFoe != null && field.getIndex(summoningFoe as never) >= 0) {
    summoningFoe = null; // it is out: it counts like any other one on the field
  }
  return globalScene.getField(true).filter(p => countsForLayout(p, field));
}

/**
 * Local fork (2026-11-28): the layout and zoom BattleScene.updateFieldScale gives a triple battle's field as it is now
 * (the zoom by the old formula from the same Pokémon in the plain layout, D3's 0.6, P5's 1)
 */
export function tripleFieldTarget(): { layout: TripleFieldLayout; zoom: number } {
  const field = tripleLayoutField();
  const layout = tripleFieldLayoutFor(field);
  return {
    layout,
    zoom: fieldZoomFor(
      field.map(p => p.getSpriteScale()),
      layout.mode,
    ),
  };
}

/** Whether two layouts put everyone in the same place at the same size. Pure. */
export function sameTripleLayout(a: TripleFieldLayout, b: TripleFieldLayout): boolean {
  if (a === b) {
    return true;
  }
  if (
    a.mode !== b.mode
    || a.enemyGiants !== b.enemyGiants
    || a.playerGiants !== b.playerGiants
    || a.corrections.size !== b.corrections.size
  ) {
    return false;
  }
  for (const [pokemon, [x, y]] of a.corrections) {
    const other = b.corrections.get(pokemon);
    if (other == null || other[0] !== x || other[1] !== y) {
      return false;
    }
  }
  return true;
}

/**
 * A spot's feet on screen in D3, from its side's table. 11-28: a lone survivor on the centre spot is its side's only
 * Pokémon, so it takes slot 2 of the row for one giant when that side has a giant and of the row for none when not,
 * whatever slot pattern the layout was picked with before it slid to the centre (ToggleDoublePositionPhase moves it
 * there without picking the layout again). Pure.
 */
function d3ScreenFeet(layout: TripleFieldLayout, slot: TripleSlot | null, player: boolean): FieldOffset {
  const table = player ? D3_PLAYER_SCREEN_FEET : D3_ENEMY_SCREEN_FEET;
  const giants = player ? layout.playerGiants : layout.enemyGiants;
  if (slot === null) {
    return table[giants === "" ? "" : "2"][1];
  }
  return table[giants][slot];
}

/**
 * The offset of a spot from its side's centre feet in a layout (a fresh array). Pure.
 * @param layout - The layout
 * @param slot - The triple slot, or `null` for the centre spot (a lone survivor; [0, 0] in the plain layout)
 * @param player - Whether it is the player's side
 */
export function layoutSpotOffset(
  layout: TripleFieldLayout,
  slot: TripleSlot | null,
  player: boolean,
): [number, number] {
  if (layout.mode === "d3") {
    return offsetFromScreenFeet(d3ScreenFeet(layout, slot, player), TRIPLE_WIDE_ZOOM, player);
  }
  if (layout.mode === "p5" && player) {
    const feet = slot === null ? P5_LONE_GIANT_FEET : P5_PLAYER_SCREEN_FEET[layout.playerGiants][slot];
    return offsetFromScreenFeet(feet, 1, true);
  }
  return slot === null ? [0, 0] : tripleSlotOffset(slot, player);
}

/** A side's ground transform in a layout: D3's 1.2x for both sides, P5's 1.4x for the player's, else home. Pure. */
export function layoutGroundTransform(layout: TripleFieldLayout, player: boolean): GroundTransform {
  if (layout.mode === "d3") {
    return tripleWideGroundTransform(player);
  }
  if (layout.mode === "p5" && player) {
    const { screenScale, texturePoint, screenPoint } = P5_PLAYER_GROUND;
    return groundTransformFor(true, screenScale, texturePoint, screenPoint, 1);
  }
  return GROUND_HOME;
}

/**
 * The field zoom for the sprite sizes on the field (BattleScene.updateFieldScale): D3's fixed 0.6, P5's 1 (no zoom),
 * otherwise exactly the old formula, floor((1 / largest) ^ 0.7 * 40) / 40 (1.5x: 0.75, 1.65x: 0.7, an empty field
 * Infinity as it always was), which every single and double battle and a plain triple keep. Pure.
 * @param spriteScales - The field Pokémon's sprite scales
 * @param mode - The triple layout (plain outside a triple battle)
 */
export function fieldZoomFor(spriteScales: readonly number[], mode: TripleLayoutMode = "plain"): number {
  if (mode === "d3") {
    return TRIPLE_WIDE_ZOOM;
  }
  if (mode === "p5") {
    return 1;
  }
  const largest = spriteScales.reduce((highest, scale) => Math.max(scale, highest), 0);
  return Math.floor(Math.pow(1 / largest, 0.7) * 40) / 40;
}

/**
 * Local fork (2026-11-27 evening), D3 QA fix: the zoom the old formula gives these sprite sizes, which is what the field
 * had before the giant layouts existed (1.5x: 0.75, 1.65x: 0.7), and 1 for no sprite at all (where that formula gives
 * Infinity). BattleScene.leaveTripleWideField takes it when a wave that is not a triple battle leaves a giant layout,
 * and with an empty list (1) when a recall empties a triple field. Pure.
 */
export function legacyFieldZoom(spriteScales: readonly number[]): number {
  if (spriteScales.length === 0) {
    return 1;
  }
  return fieldZoomFor(spriteScales);
}

/** The minimum span (field scale units, 200 ms each) of a layout change: 400 ms when only the spots move */
export const TRIPLE_LAYOUT_MIN_SPAN = 2;

/**
 * How long (in the field scale units BattleScene.setFieldScale turns into ms, 200 each) a zoom and layout change takes:
 * the zoom's own span when the layout stays (every single and double battle, exactly as before), else the larger of
 * the zoom's span, the player's drawn size change (P5's 0.75 in and out) and {@linkcode TRIPLE_LAYOUT_MIN_SPAN}. Pure.
 * @param from - The layout now
 * @param to - The layout wanted
 * @param fromZoom - The zoom now
 * @param toZoom - The zoom wanted
 * @param zoomSpan - |field.scale change| (6 per zoom unit)
 */
export function tripleLayoutSpan(
  from: TripleFieldLayout,
  to: TripleFieldLayout,
  fromZoom: number,
  toZoom: number,
  zoomSpan: number,
): number {
  if (sameTripleLayout(from, to)) {
    return zoomSpan;
  }
  const playerSpan =
    Math.abs(toZoom * layoutDisplayScale(to.mode, true) - fromZoom * layoutDisplayScale(from.mode, true)) * 6;
  return Math.max(zoomSpan, playerSpan, TRIPLE_LAYOUT_MIN_SPAN);
}

// --- The layout now (BattleScene.tripleFieldLayout; only applyTripleFieldLayout and clearTripleFieldLayout change it) ---

/** The layout now (the plain one before the scene exists) */
export function currentTripleLayout(): TripleFieldLayout {
  return globalScene?.tripleFieldLayout ?? PLAIN_TRIPLE_LAYOUT;
}

/** Whether the field is in the D3 layout now (0.6 zoom; BattleScene.tripleWideField) */
export function isTripleWideField(): boolean {
  return currentTripleLayout().mode === "d3";
}

/** Whether the field is in a giant layout now (P5 or D3; only a triple battle turns one on) */
export function isTripleGiantLayout(): boolean {
  return currentTripleLayout().mode !== "plain";
}

/** The layout a triple battle may take (any other battle keeps the plain one) */
export function resolveTripleLayout(layout: TripleFieldLayout): TripleFieldLayout {
  return isTripleBattleField() ? layout : PLAIN_TRIPLE_LAYOUT;
}

/** The offset of a triple slot's spot now (Pokemon.getFieldPositionOffset) */
export function tripleSpotOffset(slot: TripleSlot, player: boolean): [number, number] {
  return layoutSpotOffset(currentTripleLayout(), slot, player);
}

/** The offset of the centre spot now: [0, 0], except a lone survivor's spot in a giant layout */
export function centerSpotOffset(player: boolean): [number, number] {
  return layoutSpotOffset(currentTripleLayout(), null, player);
}

/**
 * A spot's offset plus the G-Max correction a Pokémon has in the layout now (Pokemon.getFieldPositionOffset); the same
 * array when it has none (every single and double battle)
 */
export function withGiantCorrection(offset: [number, number], pokemon: object): [number, number] {
  const shift = currentTripleLayout().corrections.get(pokemon);
  if (shift == null) {
    return offset;
  }
  return [offset[0] + shift[0], offset[1] + shift[1]];
}

/** How large a side's Pokémon are drawn now, times their own sprite scale (Pokemon.getFieldDisplayScale): 1 but in P5 */
export function fieldDisplayScale(player: boolean): number {
  return layoutDisplayScale(currentTripleLayout().mode, player);
}

/** How large a side's damage numbers are drawn now, times the sprite scale (DamageNumberHandler.add): 1 but in P5 */
export function damageNumberDisplayScale(player: boolean): number {
  return layoutDamageNumberScale(currentTripleLayout().mode, player);
}

/**
 * Local fork (2026-11-28): how large a Pokémon's side will be drawn once the layout follows the field as it is now
 * (Pokemon.updateScale and changeForm, which size a Pokémon whose sprite scale just changed right before
 * BattleScene.updateFieldScale picks the layout). A player's giant made or ended on the field of a triple battle so
 * snaps straight to its size in the coming layout, as a Dynamax snaps in a double battle (into P5: 1x to 1.125x, not
 * to 1.5x and then down; out of P5: 1.125x to 1x, not to 0.75x and then up), and the layout's tween leaves it there
 * while the others change with it. The layout now's size for a Pokémon off the field and any battle that is not a
 * triple.
 *
 * 11-28 review fix: also through the coming zoom, for both sides, when the field is in or goes into a giant layout: a
 * foe that Dynamaxes on a plain or P5 triple field went to 1.5x in one frame (its top off the screen) and then down to
 * 0.9x on screen with D3's zoom; its Dynamax ending in D3 dropped it to 0.6x and grew it back to 1x. Now it is drawn at
 * once at its size on the coming field (sprite scale x coming zoom / zoom now), and the layout's tween takes its field
 * size to the sprite scale in step with the zoom, so its drawn size holds (applyTripleFieldLayout). A plain triple
 * field staying plain: 1, exactly as before.
 * @returns The factor its sprite scale is set to now (Pokemon.updateScale)
 */
export function comingFieldSizeFactor(pokemon: LayoutPokemon & object): number {
  const player = pokemon.isPlayer();
  freshSizes.delete(pokemon);
  if (!isTripleBattleField() || !pokemon.isOnField()) {
    return fieldDisplayScale(player);
  }
  const { layout, zoom } = tripleFieldTarget();
  if (layout.mode === "plain" && !isTripleGiantLayout()) {
    return 1;
  }
  const display = layoutDisplayScale(layout.mode, player);
  const zoomNow = (globalScene.field?.scale ?? 6) / 6;
  if (!(zoomNow > 0) || !Number.isFinite(zoom) || zoom === zoomNow) {
    return display;
  }
  const base = pokemon.getSpriteScale();
  const factor = (display * zoom) / zoomNow;
  freshSizes.set(pokemon, { from: base * factor, to: base * display });
  return factor;
}

/**
 * The Pokémon {@linkcode comingFieldSizeFactor} just drew at their coming size through a zoom change: the field size
 * set then (`from`) and the one it is in the coming layout (`to`); applyTripleFieldLayout takes the one it finds still
 * at `from` to `to` with the zoom and forgets them all
 */
const freshSizes = new WeakMap<object, { from: number; to: number }>();

/** Something with a place on the field */
interface Placed {
  x: number;
  y: number;
}

/** Something with a size on the field */
interface Scaled {
  scaleX: number;
  scaleY: number;
  setScale(scale: number): unknown;
}

/** What this module reads of a running tween's property data (Phaser's TweenData) */
interface PropertyTweenData {
  readonly key: string;
  start: number;
  end: number;
  current: number;
  getTarget(): object;
  isPlayingForward(): boolean;
  isPlayingBackward(): boolean;
  isHolding(): boolean;
  isRepeating(): boolean;
}

/** Whether a tween's data moves `target`'s x or y and has read its start value (it is running) */
function isRunningPositionData(data: PropertyTweenData, target: Placed): boolean {
  return (
    "key" in data
    && (data.key === "x" || data.key === "y")
    && data.getTarget() === target
    && (data.isPlayingForward() || data.isPlayingBackward() || data.isHolding() || data.isRepeating())
  );
}

/**
 * Moves `target` by (dx, dy) and every running tween of its x / y with it (their start and end, as if it had stood
 * there all along), so a move it is making at the same time (an encounter slide, a step to the centre, a summon's
 * ease-in) still lands on the new spot. A tween that has not read its start yet reads the moved value.
 */
function nudge(target: Placed, dx: number, dy: number): void {
  if (dx === 0 && dy === 0) {
    return;
  }
  target.x += dx;
  target.y += dy;
  for (const data of runningPositionData(target)) {
    const d = data.key === "x" ? dx : dy;
    data.start += d;
    data.end += d;
    data.current += d;
  }
}

/** The data of every running tween of `target`'s x / y ({@linkcode isRunningPositionData}) */
function runningPositionData(target: Placed): PropertyTweenData[] {
  return (globalScene.tweens.getTweensOf(target) ?? [])
    .flatMap(tween => (tween.data ?? []) as unknown as PropertyTweenData[])
    .filter(data => isRunningPositionData(data, target));
}

/**
 * Local fork (2026-11-28), QA fix: scales `target`'s place about the field zoom's anchor ({@linkcode FIELD_ZOOM_ANCHOR})
 * by `ratio`, with every running tween of its x / y (their start, end and current value), so a field point drawn at
 * one zoom is drawn on the same screen point at `zoom / ratio`, and a slide it is making goes the same way on screen
 */
function scaleAboutZoomAnchor(target: Placed, ratio: number): void {
  if (ratio === 1) {
    return;
  }
  const [ax, ay] = FIELD_ZOOM_ANCHOR;
  target.x = ax + (target.x - ax) * ratio;
  target.y = ay + (target.y - ay) * ratio;
  for (const data of runningPositionData(target)) {
    const a = data.key === "x" ? ax : ay;
    data.start = a + (data.start - a) * ratio;
    data.end = a + (data.end - a) * ratio;
    data.current = a + (data.current - a) * ratio;
  }
}

/** Whether `target` is drawn at exactly `scale` now (a size the layout gave it, not one another tween is changing) */
function restsAt(target: Partial<Scaled>, scale: number): target is Scaled {
  return (
    typeof target.setScale === "function"
    && typeof target.scaleX === "number"
    && Math.abs(target.scaleX - scale) < 1e-9
    && Math.abs((target.scaleY ?? target.scaleX) - scale) < 1e-9
  );
}

/** The arena platforms' ground sprites (base and props), with the side each belongs to */
function groundSprites(): { sprite: Phaser.GameObjects.Sprite; player: boolean }[] {
  const scene = globalScene;
  return [scene.arenaPlayer, scene.arenaPlayerTransition, scene.arenaEnemy, scene.arenaNextEnemy]
    .filter(base => base != null)
    .flatMap(base =>
      [base.base, ...base.props].filter(s => s != null).map(sprite => ({ sprite, player: base.player })),
    );
}

/** The layout's transition running now, if any */
let layoutTransition: { finish(): void } | undefined;

/** The transform this module last gave each ground sprite (nothing else moves them; none yet is GROUND_HOME) */
const groundPlaced = new WeakMap<object, GroundTransform>();

/** Gives a ground sprite its place and size inside its `ArenaBase` container */
function placeGround(sprite: Phaser.GameObjects.Sprite, t: GroundTransform): void {
  sprite.setPosition(t.x, t.y);
  sprite.setScale(t.scale);
  groundPlaced.set(sprite, t);
}

/**
 * Local fork (2026-11-27 evening), D3 QA fix: how far a layout change has gone in field px when the zoom tween is at
 * `v` (0-1, the same eased progress for both): v * z1 / z(v), z(v) = z0 + (z1 - z0) * v. A field point moved by
 * that share of its change then goes in a straight line on screen at the zoom's pace (moved by v itself, an outer
 * slot's feet bulged 4-5.5 px out and back while the zoom changed). A field size changed by that share changes its
 * drawn size in a straight line too (the player's P5 0.75 in and out of D3: the drawn size is target / zoom each
 * frame, no bump). 0 at v 0, 1 at v 1; v itself when the zoom stays. Pure.
 * @param v - The zoom tween's progress
 * @param fromZoom - The field zoom it starts from (z0)
 * @param toZoom - The field zoom it ends on (z1)
 */
export function wideTransitionShare(v: number, fromZoom: number, toZoom: number): number {
  if (v <= 0 || v >= 1 || !(fromZoom > 0) || !(toZoom > 0) || fromZoom === toZoom) {
    return v;
  }
  return (v * toZoom) / (fromZoom + (toZoom - fromZoom) * v);
}

/**
 * Puts the field in a layout (BattleScene.setFieldScale, in step with the zoom: same duration and ease, one counter for
 * everything). Every party member of both sides whose spot moves is moved by the difference, relatively (`nudge`): the
 * ones on the field (and their Substitute dolls) over the duration, the others at once; the player's Pokémon and dolls
 * at their resting size change to the new drawn size (P5's 0.75) in the same steps (a Pokémon another tween is sizing,
 * a summon's grow, is left to it: that tween aims at the new size); the four arena platforms' ground sprites go to the
 * new layout's transform. Nothing happens when the layout already is as asked; outside a triple battle only the plain
 * layout is taken.
 * @param next - The layout wanted
 * @param duration - The zoom tween's duration (0: at once)
 * @param fromZoom - The field zoom the zoom tween starts from (with `toZoom`, the moves go in straight lines on screen)
 * @param toZoom - The field zoom it ends on
 * @returns A promise for the end of the change, `undefined` when nothing changes
 */
export function applyTripleFieldLayout(
  next: TripleFieldLayout,
  duration: number,
  fromZoom = 1,
  toZoom = 1,
): Promise<void> | undefined {
  const scene = globalScene;
  if (!scene) {
    return;
  }
  const want = resolveTripleLayout(next);
  if (sameTripleLayout(scene.tripleFieldLayout ?? PLAIN_TRIPLE_LAYOUT, want)) {
    return;
  }
  layoutTransition?.finish();

  const from = scene.tripleFieldLayout ?? PLAIN_TRIPLE_LAYOUT;
  type PartyMember = FieldSlotPokemon & Placed & { isOnField(): boolean; getSpriteScale(): number };
  const party: PartyMember[] = [...scene.getEnemyParty(), ...scene.getPlayerParty()];
  const before = party.map(p => p.getFieldPositionOffset());
  scene.tripleFieldLayout = want;

  const moves: { target: Placed; dx: number; dy: number }[] = [];
  /**
   * The Pokémon and dolls on the field whose size the layout changes, from one field size to another: the player's at
   * their resting size (P5's 0.75 in and out), and (11-28) a giant made or ended just before (comingFieldSizeFactor)
   */
  const sizes: { target: Scaled; from: number; to: number; last: number }[] = [];
  const f0 = layoutDisplayScale(from.mode, true);
  const f1 = layoutDisplayScale(want.mode, true);
  party.forEach((pokemon, i) => {
    // 11-28: a size comingFieldSizeFactor set through the zoom change goes to its coming one with the zoom
    const fresh = freshSizes.get(pokemon);
    freshSizes.delete(pokemon);
    const freshTarget = pokemon as unknown as Partial<Scaled>;
    const freshNow = fresh != null && pokemon.isOnField() && restsAt(freshTarget, fresh.from);
    if (freshNow) {
      sizes.push({ target: freshTarget as Scaled, from: fresh.from, to: fresh.to, last: fresh.from });
    }
    const after = pokemon.getFieldPositionOffset();
    const dx = after[0] - before[i][0];
    const dy = after[1] - before[i][1];
    const doll = substituteDollOf(pokemon) as (Placed & Partial<Scaled>) | undefined;
    const onField = pokemon.isOnField();
    for (const target of doll == null ? [pokemon] : [pokemon, doll]) {
      if (onField) {
        moves.push({ target, dx, dy });
      } else {
        nudge(target, dx, dy);
      }
    }
    if (f0 === f1 || !pokemon.isPlayer()) {
      return;
    }
    const spriteScale = pokemon.getSpriteScale();
    for (const [target, base] of [
      [freshNow ? undefined : pokemon, spriteScale],
      [doll, spriteScale * 0.5],
    ] as [Partial<Scaled> | undefined, number][]) {
      if (target == null || !restsAt(target, base * f0)) {
        continue;
      }
      if (onField) {
        sizes.push({ target, from: base * f0, to: base * f1, last: base * f0 });
      } else {
        target.setScale(base * f1);
      }
    }
  });
  const ground = groundSprites().map(({ sprite, player }) => ({
    sprite,
    from: groundPlaced.get(sprite) ?? GROUND_HOME,
    to: layoutGroundTransform(want, player),
  }));
  // 11-28 QA fix: an enemy trainer shown now (BattlePhase.showEnemyTrainer) stays on its screen point through the zoom
  const followTrainer = followShownTrainer(fromZoom, toZoom);

  let done = 0;
  let progress = 0;
  const step = (v: number) => {
    progress = v;
    // the share of the change made by now, so each foot and ground point moves straight on screen (QA fix), and each
    // size changes straight on screen
    const share = v >= 1 ? 1 : wideTransitionShare(v, fromZoom, toZoom);
    for (const { target, dx, dy } of moves) {
      nudge(target, dx * (share - done), dy * (share - done));
    }
    done = share;
    for (const size of sizes) {
      if (!restsAt(size.target, size.last)) {
        // another tween took it over (a summon's grow, a recall's shrink): it is not the layout's to size any more
        size.last = Number.NaN;
        continue;
      }
      size.last = share >= 1 ? size.to : size.from + (size.to - size.from) * share;
      size.target.setScale(size.last);
    }
    for (const { sprite, from: g0, to: g1 } of ground) {
      placeGround(
        sprite,
        share >= 1
          ? g1
          : {
              x: g0.x + (g1.x - g0.x) * share,
              y: g0.y + (g1.y - g0.y) * share,
              scale: g0.scale + (g1.scale - g0.scale) * share,
            },
      );
    }
    followTrainer?.(share);
  };
  if (Number(duration) <= 0) {
    step(1);
    return Promise.resolve();
  }
  return new Promise<void>(resolve => {
    let counter: Phaser.Tweens.Tween | undefined;
    const transition = {
      finish: () => {
        counter?.stop();
        step(1);
        if (layoutTransition === transition) {
          layoutTransition = undefined;
        }
        resolve();
      },
    };
    layoutTransition = transition;
    counter = scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration,
      ease: "Sine.easeInOut",
      onUpdate: tween => step(tween.getValue() ?? progress),
      onComplete: () => transition.finish(),
    });
  });
}

/**
 * Leaves any giant layout at once without moving anyone (BattleScene.reset: the Pokémon are gone, the next battle starts
 * from the normal spots); the ground sprites go back home
 */
export function clearTripleFieldLayout(): void {
  layoutTransition?.finish();
  summoningFoe = null;
  if (!globalScene) {
    return;
  }
  globalScene.tripleFieldLayout = PLAIN_TRIPLE_LAYOUT;
  for (const { sprite } of groundSprites()) {
    placeGround(sprite, GROUND_HOME);
  }
  showParkedArena();
}

// --- Local fork (2026-11-27 evening): QA fixes of the wide layout (the D3 review) ---

/**
 * How much further left (field px) the next wave's foes and their platform start in the D3 layout, and how much
 * further they slide (NextEncounterPhase / NewBiomeEncounterPhase): the usual 300 px slide is only 180 px on screen at
 * 0.6, which left the new foes standing on screen at x 0 / 56 / 112 and their 1.2x platform whole at x 0-133 on the
 * slide's first frame. 300 + 224 = 524 px is 314 px on screen, about the 300 of a normal slide, and starts the
 * platform's right edge (x 132.8 on screen from its usual -280) just off screen. P5 has no zoom and the enemy side of a
 * plain triple: the usual slide.
 */
export const TRIPLE_WIDE_SLIDE_EXTRA = 224;

/** Something that slides in on the next wave's encounter */
interface Sliding {
  x: number;
}

/**
 * The next wave's slide (NextEncounterPhase / NewBiomeEncounterPhase): in the D3 layout the incoming objects start
 * {@linkcode TRIPLE_WIDE_SLIDE_EXTRA} further left and every object slides that much further; anywhere else nothing
 * moves and the slide stays the usual 300 px.
 * @param incoming - What slides in from the left (the new foes, their platform, a new trainer); `null`s are skipped
 * @returns How far (field px) everything slides
 */
export function encounterSlideDistance(incoming: readonly (Sliding | null | undefined)[]): number {
  if (!isTripleWideField()) {
    return 300;
  }
  for (const target of new Set(incoming)) {
    if (target != null) {
      target.x -= TRIPLE_WIDE_SLIDE_EXTRA;
    }
  }
  return 300 + TRIPLE_WIDE_SLIDE_EXTRA;
}

/** An arena platform waiting off screen at -280 that the D3 layout would show, hidden until it slides in */
let parkedHidden: { setVisible(visible: boolean): unknown } | undefined;

/**
 * Hides a platform just parked at -280 (SwitchBiomePhase) while the D3 layout is on: its 1.2x ground reaches x 133
 * on screen from there, a second platform on the left through the biome's fade until the next encounter slides it in.
 * Nothing happens outside D3 (P5 leaves the enemy platforms as they are).
 */
export function hideParkedArenaInWide(base: { setVisible(visible: boolean): unknown }): void {
  if (!isTripleWideField()) {
    return;
  }
  base.setVisible(false);
  parkedHidden = base;
}

/** Shows the platform {@linkcode hideParkedArenaInWide} hid, when it slides in (or on a reset); nothing otherwise */
export function showParkedArena(): void {
  parkedHidden?.setVisible(true);
  parkedHidden = undefined;
}

/**
 * Puts `sprites` right under `anchor` in the field's draw order in a triple battle (the Commander animations: the
 * Tatsugiri that jumps in or out goes under its Dondozo, where `bringToTop(dondozo)` broke the slot order and put an
 * enemy Dondozo over the player's side)
 * @returns `false` outside a triple battle (the caller runs the single / double battle code)
 */
export function placeUnderInTriple(anchor: unknown, sprites: readonly unknown[]): boolean {
  if (!isTripleBattleField() || !globalScene.field) {
    return false;
  }
  placeBeside<unknown>(globalScene.field.list, sprites, anchor, false);
  return true;
}

/**
 * Where a stat change's arrow tile starts in a giant layout (StatStageChangePhase), in the scene's own (canvas) px:
 * x at the Pokémon's feet on screen, y at its feet (a fall, sliding down) or 160 px below them (a rise, sliding up),
 * through the field's zoom and place. The old placement scaled the centre spot by the zoom without the field's
 * place, which at 0.6 left a fall's tile above most Pokémon (no arrows on a normal-size foe), and the P5 feet are far
 * from the centre spot. `null` outside the giant layouts, where the old placement stays.
 */
export function wideStatArrowOrigin(pokemon: Placed, increase: boolean): [number, number] | null {
  if (!isTripleGiantLayout()) {
    return null;
  }
  const { field } = globalScene;
  return [field.x + field.scale * pokemon.x, field.y + field.scale * pokemon.y + (increase ? 160 * 6 : 0)];
}

/** How far apart the target cursor's columns are (TargetSelectUiHandler): the plain triple's slot spacing */
const TARGET_COLUMN_STEP = 44;

/**
 * The column of a Pokémon on the field for the target cursor's up / down (TargetSelectUiHandler). In the plain layout
 * the x offset of its spot (a lone survivor at the centre counts as the middle), as before; in the giant layouts its
 * slot (left, centre, right; a lone survivor at the centre the middle), because the two sides' spots are not symmetric
 * there (P5's enemy row is the plain one, the tables move the feet by where the giants are, a G-Max correction moves
 * one Pokémon), so by x up from P2 went to E1 and E3 could not be reached.
 */
export function targetColumnOf(pokemon: Pick<FieldSlotPokemon, "fieldPosition" | "getFieldPositionOffset">): number {
  if (isTripleGiantLayout()) {
    return ((tripleSlotOf(pokemon.fieldPosition) ?? 1) - 1) * TARGET_COLUMN_STEP;
  }
  return pokemon.getFieldPositionOffset()[0];
}

/** The column of an empty field slot (as {@linkcode targetColumnOf}): its spot's, 44 px apart, in every layout */
export function emptySlotColumn(slot: TripleSlot, _player: boolean): number {
  return (slot - 1) * TARGET_COLUMN_STEP;
}

/**
 * Where a damage number shows for a field point in a triple battle's giant layout: through the field's own transform
 * (zoom and place), in the coordinates of `fieldUI` that holds the numbers. Everywhere else (single and double battles,
 * a plain triple) the old placement stays, the field point as is (wrong under a zoom: the user may choose to fix those
 * too).
 */
export function fieldPointInFieldUI(x: number, y: number): [number, number] {
  const { field, fieldUI } = globalScene;
  return [
    (field.x + field.scale * x - fieldUI.x) / fieldUI.scale,
    (field.y + field.scale * y - fieldUI.y) / fieldUI.scale,
  ];
}

// --- Local fork (2026-11-28): review fixes of the giant layouts' second round ---

/**
 * A triple battle's giant layout follows a Pokémon gone from the field (FaintPhase, Pokemon.leaveField, a run from a
 * wild battle): the layout for the field left, or (review fix) the plain triple at zoom 1 when nobody is left on it,
 * e.g. both sides down in the same turn (Perish Song), where the giant layout stayed on into the next trainer's lines.
 * Nothing outside a giant layout: every single and double battle and a plain triple keep their zoom until the next
 * summon, as before.
 */
export function followFieldInGiantLayout(): void {
  if (!isTripleGiantLayout() || layoutHeld > 0) {
    return;
  }
  if (tripleLayoutField().length > 0) {
    globalScene.updateFieldScale();
  } else {
    globalScene.leaveTripleWideField([]);
  }
}

/** How many {@linkcode withGiantLayoutHeld} tasks run now */
let layoutHeld = 0;

/**
 * Runs `task` with a giant layout held as it is ({@linkcode followFieldInGiantLayout} does nothing meanwhile):
 * PartyReorderSwitchPhase's recall of the whole field before a new trainer, biome or encounter, which leaves the layout
 * once everyone is back. Following each recall, the giant's own (a recalled giant no longer counts) put the others
 * back to their plain size for a moment before their own recall shrank them.
 */
export async function withGiantLayoutHeld<T>(task: () => Promise<T>): Promise<T> {
  layoutHeld++;
  try {
    return await task();
  } finally {
    layoutHeld--;
  }
}

/**
 * An enemy trainer shown on a triple battle's field: where it stood and how large it was before (its hidden pose, put
 * back when it hides), and the factor of its slide in field px (11-28 QA fix: 1 / 0.6 in D3, changed with the zoom
 * while it is out, so its slide back stays 16 px on screen)
 */
interface ShownTrainer {
  readonly x: number;
  readonly y: number;
  readonly scaleX: number;
  readonly scaleY: number;
  slide: number;
}

/** Each enemy trainer shown on a triple battle's field now ({@linkcode placeTrainerForWideShow}), until it has hidden */
const wideTrainerHome = new WeakMap<object, ShownTrainer>();

/** Something placed and sized on the field that can be sized on each axis (a trainer's container) */
interface PlacedTrainer extends Placed {
  scaleX: number;
  scaleY: number;
  setScale(x: number, y?: number): unknown;
}

/**
 * Local fork (2026-11-28), review fix: an enemy trainer shown during a battle in the D3 layout (BattlePhase.
 * showEnemyTrainer: a foe's switch, a send-out after a faint) stands where it stands on a plain triple field on screen,
 * its feet at (228, 80), not on its field spot through the 0.6 zoom (at (200.8, 100.8), below the foes' row and on the
 * player's info strips). Its hidden pose is moved through the zoom and its slide is 1 / 0.6 as long, so it slides in on
 * screen as far as at zoom 1 and ends on that spot. Outside D3 it is not moved.
 *
 * 11-28, the user's pick ("0.6배로 하죠", the alternative shot "같은 자리, 필드처럼 0.6배"): it keeps its own size, so
 * it is drawn 0.6x like the field around it (the review fix had sized it 1 / 0.6 to draw it 1x). The trainer of the
 * lines before a battle stays as it is (a plain field at zoom 1 by then: (228, 80), 1x).
 *
 * 11-28 QA fix: every triple battle notes the trainer it shows (outside D3 on its own pose, the 16 px slide, as
 * before), so a layout change while it is out ({@linkcode followShownTrainer}: the field leaving D3 as a recalled giant
 * leaves it, or zooming into D3 as a giant is thrown out) keeps it on its spot on screen; it is drawn at the field's
 * zoom (0.6x in D3, 1x at zoom 1). Nothing in single and double battles.
 * @returns The factor its slide is multiplied by (1 outside D3)
 */
export function placeTrainerForWideShow(trainer: PlacedTrainer | null | undefined): number {
  if (trainer == null || !isTripleBattleField()) {
    return 1;
  }
  const old = wideTrainerHome.get(trainer);
  const home = old ?? { x: trainer.x, y: trainer.y, scaleX: trainer.scaleX, scaleY: trainer.scaleY };
  const wide = isTripleWideField();
  // a fresh note each time: a layout change already following the trainer stops at a new show
  const shown: ShownTrainer = { ...home, slide: wide ? 1 / TRIPLE_WIDE_ZOOM : 1 };
  wideTrainerHome.set(trainer, shown);
  // its own size: drawn through the field's zoom like the Pokémon around it (0.6x in D3)
  const [x, y] = wide ? fieldPointFromScreen([home.x, home.y], TRIPLE_WIDE_ZOOM) : [home.x, home.y];
  if (wide || old != null) {
    trainer.x = x;
    trainer.y = y;
    trainer.setScale(home.scaleX, home.scaleY);
  }
  return shown.slide;
}

/**
 * The factor a trainer's hide slide is multiplied by: the one {@linkcode placeTrainerForWideShow} gave it, as a zoom
 * change since then left it ({@linkcode followShownTrainer}), else 1
 */
export function wideTrainerSlideFactor(trainer: object | null | undefined): number {
  return (trainer == null ? undefined : wideTrainerHome.get(trainer))?.slide ?? 1;
}

/**
 * Local fork (2026-11-28), QA fix: the step that keeps the enemy trainer shown now (BattlePhase.showEnemyTrainer, noted
 * by {@linkcode placeTrainerForWideShow}) on its screen point while the field zooms from `fromZoom` to `toZoom`
 * (applyTripleFieldLayout's step, given the share of the change made, {@linkcode wideTransitionShare}). Its place,
 * with its running slide (the show or hide tween), is scaled about the zoom's anchor by fromZoom / zoom, and its hide
 * slide's factor with it; it keeps its own size, so it is drawn at the field's zoom. A recalled D3 giant (a foe's own
 * switch, U-turn, Eject Button) took the field back to zoom 1 while the trainer was out: it stayed on its D3 field point
 * and was drawn 1x at (273, 45), its head off screen. `undefined` when no shown trainer or no zoom change; the step
 * stops once the trainer has hidden or is shown anew.
 */
function followShownTrainer(fromZoom: number, toZoom: number): ((share: number) => void) | undefined {
  const trainer = globalScene.currentBattle?.trainer as PlacedTrainer | null | undefined;
  const shown = trainer == null ? undefined : wideTrainerHome.get(trainer);
  if (trainer == null || shown == null || !(fromZoom > 0) || !(toZoom > 0) || fromZoom === toZoom) {
    return;
  }
  const ratio = fromZoom / toZoom;
  const slide = shown.slide;
  // fromZoom / zoom now: 1 + (ratio - 1) * share (the share is v * toZoom / zoom)
  let made = 1;
  return share => {
    if (wideTrainerHome.get(trainer) !== shown) {
      return;
    }
    const now = 1 + (ratio - 1) * share;
    scaleAboutZoomAnchor(trainer, now / made);
    made = now;
    shown.slide = slide * now;
  };
}

/** Puts a trainer {@linkcode placeTrainerForWideShow} moved back on its own hidden pose and size, once it has hidden */
export function restoreTrainerAfterWideShow(trainer: PlacedTrainer | null | undefined): void {
  const home = trainer == null ? undefined : wideTrainerHome.get(trainer);
  if (trainer == null || home == null) {
    return;
  }
  wideTrainerHome.delete(trainer);
  trainer.x = home.x;
  trainer.y = home.y;
  trainer.setScale(home.scaleX, home.scaleY);
}

/** The foe a triple battle's SummonPhase is throwing out now ({@linkcode pickLayoutForFoeSummon}), until it is out */
let summoningFoe: object | null = null;

/**
 * Local fork (2026-11-28), review fix: a triple battle picks its layout as a foe's ball is thrown (SummonPhase.summon),
 * counting that foe even when it is coming back from a switch (gone from the field until it lands), so a zoom into or
 * out of D3 is done before it grows out of the ball. Nothing outside a triple battle.
 */
export function pickLayoutForFoeSummon(pokemon: object): void {
  if (!isTripleBattleField()) {
    return;
  }
  summoningFoe = pokemon;
  // a plain triple staying plain: nothing here, its zoom follows at the send-out as before
  if (!isTripleGiantLayout() && tripleFieldTarget().layout.mode === "plain") {
    return;
  }
  // at the game speed's pace, so it ends before the ball (650 ms at 1x, a zoom up to 480 ms) at any speed
  globalScene.updateFieldScale(true);
}

/** Whether a Pokémon of the field slots counts for the layout: not gone from the field, or the foe being thrown out */
function countsForLayout(pokemon: LayoutPokemon & object, field: { getIndex(child: never): number }): boolean {
  if (pokemon === summoningFoe || !isGiantSpriteScale(pokemon.getSpriteScale())) {
    return true;
  }
  return !(pokemon.switchOutStatus && field.getIndex(pokemon as never) < 0);
}
