/**
 * Local fork (2026-11-27): 기술 정보 카드 (candidate D of the move window redesign; docs/새_이름_UI_후보_20261127.md 3-5,
 * the user, 11-27: "C를 누르면 설명이 기술 이름을 덮습니다"). While the info key (C / Stats) is held, a card opens above
 * the fight menu instead of covering the move names: the type and category icons and the name, one line 위력 · 명중률 ·
 * 우선도 · PP, tags (category, contact, target range, the side effect's chance and main effect), one effectiveness
 * sentence per foe (only when Type Hints may show it), and the description, which scrolls by itself when it is long
 * (as the move info overlay does). A Tera command shows the Tera STAB power ("90→135") and a "테라 자속 ×1.5" tag; a
 * Z / Max slot shows the converted move. Where the full card would cover a foe's info box (a double battle: holding the
 * key shows the stat changes there), it is drawn compact: no effectiveness lines, one line of description (2.0.0 review).
 *
 * It is an add-on (the standard since 2.0.0, with the table: "C+D에 2.0.0 포켓로그:오버클럭"): the display setting "기술
 * 정보 카드" (on by default) turns it on for both looks of "기술 창" (표 목록, 클래식); only that setting turns it on. With
 * the setting off, the info key behaves as in 1.2.0 (classic: the description box over the names; the table: the
 * description over its number columns). `FightUiHandler` owns the card (made the first time it is needed, in the fight
 * menu's style layer).
 *
 * The facts are worked out first as plain data ({@linkcode buildMoveDetailCardInfo}, no game objects), then drawn by
 * {@linkcode MoveDetailCard}; tests read both.
 */

import { globalScene } from "#app/global-scene";
import { settings } from "#app/global-settings-manager";
import { allMoves } from "#data/data-lists";
import { MoveCategory } from "#enums/move-category";
import { MoveStyle } from "#enums/move-style";
import { MoveTarget } from "#enums/move-target";
import { PokemonType } from "#enums/pokemon-type";
import { Stat } from "#enums/stat";
import { StatusEffect } from "#enums/status-effect";
import { TextStyle } from "#enums/text-style";
import type { Pokemon } from "#field/pokemon";
import type { Move } from "#moves/move";
import { SettingKeyboard } from "#system/settings-keyboard";
import { noteMoveDetailCard } from "#ui/battle-info";
import { buildMoveView, type MoveView, rateMoveViewWithHeldItem } from "#ui/move-window/move-view";
import type { MoveDetailOverride, MoveWindowOpenState } from "#ui/move-window/move-window-renderer";
import { foeColumnNames } from "#ui/move-window/style-c/table-layout";
import { addTextObject, getTextColor } from "#ui/text";
import { addWindow } from "#ui/ui-theme";
import { fixedInt, getLocalizedSpriteKey } from "#utils/common";
import { addMask } from "#utils/mask-utils";
import i18next from "i18next";
import Phaser from "phaser";

// #region Layout (game px; the UI root's y = 0 is the bottom of the screen, as for the fight menu)

/** The card's left edge */
export const MOVE_DETAIL_CARD_X = 0;
/** The card's width (the mockup's 172: it ends where the player's info box starts) */
export const MOVE_DETAIL_CARD_WIDTH = 172;
/** The card's bottom (1 px over the fight menu's window, whose top is at -48) */
export const MOVE_DETAIL_CARD_BOTTOM = -47;
/** The card's height without an effectiveness line; each line adds {@linkcode MOVE_DETAIL_LINE_HEIGHT} */
export const MOVE_DETAIL_CARD_BASE_HEIGHT = 69;
/** One line of the small text (56 px font) */
export const MOVE_DETAIL_LINE_HEIGHT = 9;
/** The inner left margin */
const PAD_X = 8;
/** Where the name starts (after the type badge and the category icon) */
const NAME_X = 74;
/** The room for the name (up to the key icon) */
export const MOVE_DETAIL_NAME_ROOM = MOVE_DETAIL_CARD_WIDTH - NAME_X - 22;
/** The room for one line of tags, effectiveness or description */
export const MOVE_DETAIL_LINE_ROOM = MOVE_DETAIL_CARD_WIDTH - PAD_X * 2;
/** The description shows this many lines at once (more scroll) */
export const MOVE_DETAIL_DESC_LINES = 2;
/**
 * Local fork (2026-11-27 review): the card's height when the full card would cover a foe's info box (a double battle:
 * the second foe's box ends 57 px over the card's bottom, 54 in the legacy theme): no effectiveness lines (the table's
 * columns and the classic look's flyouts show them) and one line of description (the rest scrolls)
 */
export const MOVE_DETAIL_CARD_COMPACT_HEIGHT = 54;
/** The compact card's lines of description */
export const MOVE_DETAIL_COMPACT_DESC_LINES = 1;
/**
 * Where a foe's info box ends below its y: the box sprite is 31 px with its origin at the middle; the box itself ends
 * at row 24 (the legacy theme's at row 27; the drop shadow below that may be covered)
 */
export const FOE_INFO_BOX_BOTTOM = Object.freeze({ normal: 9.5, legacy: 12.5 });
/** The font sizes the name may take (canvas px), then it is squeezed */
const NAME_FONT_SIZES = [96, 72, 64] as const;
/** The font size of the other lines (TextStyle.MOVE_INFO_CONTENT) */
const SMALL_FONT = 56;
/** The narrowest squeeze of the name */
const MIN_NAME_SQUEEZE = 0.6;
/** The height of a tag */
const TAG_HEIGHT = 7;

// #endregion

// #region Colours

type Rgb = readonly [number, number, number];

const TAG_FILL: Readonly<Record<MoveDetailTagKind, Rgb>> = Object.freeze({
  physical: [174, 72, 48],
  special: [78, 102, 180],
  status: [120, 120, 126],
  plain: [78, 66, 94],
  effect: [70, 104, 70],
  tera: [40, 110, 140],
  z: [160, 120, 24],
  max: [174, 36, 72],
  styleStrong: [60, 150, 40],
  styleAgile: [40, 110, 200],
  unusable: [140, 52, 52],
});
const WHITE = "#f8f8f8";
const LABEL = { normal: ["#a8a0b8", "#3a3044"], legacy: ["#787070", "#d0d0c8"] } as const;
const GREEN = { normal: ["#78e050", "#2f5a20"], legacy: ["#2f8a10", "#c8e8b8"] } as const;

function shade(rgb: Rgb, f: number): Rgb {
  return [Math.round(rgb[0] * f), Math.round(rgb[1] * f), Math.round(rgb[2] * f)];
}

function toInt(rgb: Rgb): number {
  return (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
}

function toHex(rgb: Rgb): string {
  return `#${toInt(rgb).toString(16).padStart(6, "0")}`;
}

// #endregion

// #region Plain data

/** The look of a tag */
export type MoveDetailTagKind =
  | "physical"
  | "special"
  | "status"
  | "plain"
  | "effect"
  | "tera"
  | "z"
  | "max"
  | "styleStrong"
  | "styleAgile"
  | "unusable";

/** One tag of the card */
export interface MoveDetailTag {
  /** What the tag says */
  readonly text: string;
  /** Its colour */
  readonly kind: MoveDetailTagKind;
  /** Which tags go first when they do not fit (lower = dropped first) */
  readonly keep: number;
  /** Whether the Tera icon goes before it */
  readonly teraIcon?: boolean;
}

/** One foe's effectiveness sentence */
export interface MoveDetailEffectivenessLine {
  /** The foe's name as shown (an Illusion's disguise) */
  readonly name: string;
  /** The multiplier text ("0.5×") */
  readonly text: string;
  /** The sentence ("효과가 별로인 듯하다") */
  readonly sentence: string;
  /** The Type Hints colour (high contrast when chosen); `undefined` = the window's text colour */
  readonly color: string | undefined;
  /** The multiplier */
  readonly multiplier: number;
}

/** Everything the card shows for one slot */
export interface MoveDetailCardInfo {
  readonly name: string;
  /** The frame of the type in the `types` atlas */
  readonly typeKey: string;
  /** The frame of the category in the `categories` atlas */
  readonly categoryKey: string;
  /** The power shown before the Tera arrow ("---" = none) */
  readonly powerText: string;
  /** The power with the Tera STAB (a Tera command), or `undefined` */
  readonly teraPowerText: string | undefined;
  readonly accuracyText: string;
  /** "+1" / "0" / "-3" */
  readonly priorityText: string;
  /** "12/15" */
  readonly ppText: string;
  readonly ppStyle: TextStyle;
  readonly tags: readonly MoveDetailTag[];
  /** One per foe; empty when Type Hints is off (or a status move that no foe blocks) */
  readonly effectiveness: readonly MoveDetailEffectivenessLine[];
  readonly description: string;
}

/** What the card needs of the fight menu's opening */
export type MoveDetailCardState = Pick<MoveWindowOpenState, "pokemon" | "tera" | "revealEffectiveness">;

/**
 * Whether the card replaces the info key's move info: the display setting "기술 정보 카드" (on both looks of "기술 창",
 * on by default). Local fork (2026-11-27 QA): the setting is the only switch
 */
export function isMoveDetailCardEnabled(): boolean {
  return !!settings.display.moveDetailCard;
}

/**
 * Local fork (2026-11-27 review): the tallest card that leaves every shown foe info box uncovered (holding the info key
 * shows the stat changes there; the card covered the second foe's box in a double battle). Infinite without foes
 */
export function getMoveDetailCardRoom(): number {
  const boxBottom = settings.isLegacyTheme ? FOE_INFO_BOX_BOTTOM.legacy : FOE_INFO_BOX_BOTTOM.normal;
  let room = Number.POSITIVE_INFINITY;
  for (const foe of globalScene.getEnemyField()) {
    const box = foe?.isOnField() ? foe.getBattleInfo() : undefined;
    if (box?.visible) {
      // Local fork (2026-11-27): a triple battle's foe shows a one-row strip (13 px): the card stays below the strip,
      // which stays closed under it (`getExpandingStripSlots`); the strips end at screen y 65, so the card is the
      // compact one (54 px, its top at y 79)
      const stripBottom = box.getTripleStripBottom();
      room = Math.min(room, MOVE_DETAIL_CARD_BOTTOM - (stripBottom ?? box.y + boxBottom));
    }
  }
  return room;
}

const t = (key: string, options?: Record<string, unknown>): string =>
  i18next.t(`fightUiHandler:detailCard.${key}`, options);

/** The locale key of each target range */
const TARGET_KEYS: Readonly<Record<MoveTarget, string>> = Object.freeze({
  [MoveTarget.USER]: "targetUser",
  [MoveTarget.OTHER]: "targetFoe",
  [MoveTarget.ALL_OTHERS]: "targetAllOthers",
  [MoveTarget.NEAR_OTHER]: "targetFoe",
  [MoveTarget.ALL_NEAR_OTHERS]: "targetAllOthers",
  [MoveTarget.NEAR_ENEMY]: "targetFoe",
  [MoveTarget.ALL_NEAR_ENEMIES]: "targetAllFoes",
  [MoveTarget.RANDOM_NEAR_ENEMY]: "targetRandomFoe",
  [MoveTarget.ALL_ENEMIES]: "targetAllFoes",
  [MoveTarget.ATTACKER]: "targetAttacker",
  [MoveTarget.NEAR_ALLY]: "targetAlly",
  [MoveTarget.ALLY]: "targetAlly",
  [MoveTarget.USER_OR_NEAR_ALLY]: "targetUserOrAlly",
  [MoveTarget.USER_AND_ALLIES]: "targetUserAndAllies",
  [MoveTarget.ALL]: "targetField",
  [MoveTarget.USER_SIDE]: "targetUserSide",
  [MoveTarget.ENEMY_SIDE]: "targetFoeSide",
  [MoveTarget.BOTH_SIDES]: "targetBothSides",
  [MoveTarget.PARTY]: "targetParty",
  [MoveTarget.CURSE]: "targetCurse",
});

/** The name of a stat in a tag (the short names; accuracy and evasion have none) */
function statName(stat: Stat): string {
  const key = Stat[stat].toLowerCase();
  return i18next.t(stat <= Stat.SPD ? `pokemonInfo:stat.${key}Shortened` : `pokemonInfo:stat.${key}`);
}

/** The status condition's name ("화상") */
function statusName(effect: StatusEffect): string {
  return i18next.t(`statusEffect:${StatusEffect[effect].toLowerCase()}.name`);
}

/**
 * The side effect of a damaging `move` with a chance (the first one the move data names: a status condition,
 * flinching, confusion or a stat change), as "화상 10%"; `undefined` for a status move or a move with no chance. The
 * chance counts the user's abilities (Serene Grace) and the Rainbow, never the foe's ability (it may be hidden).
 */
export function getMoveSideEffectText(user: Pokemon, move: Move): string | undefined {
  if (move.category === MoveCategory.STATUS || !(move.chance > 0)) {
    return;
  }
  const status = move.getAttrs("StatusEffectAttr")[0];
  const flinch = move.getAttrs("FlinchAttr")[0];
  const confuse = move.getAttrs("ConfuseAttr")[0];
  const statChange = move.getAttrs("StatStageChangeAttr")[0];
  let effect: string | undefined;
  let attr: (typeof status | typeof flinch | typeof confuse | typeof statChange) | undefined;
  if (status != null) {
    effect = statusName(status.effect);
    attr = status;
  } else if (flinch != null) {
    effect = t("flinch");
    attr = flinch;
  } else if (confuse != null) {
    effect = t("confusion");
    attr = confuse;
  } else if (statChange != null && statChange.stats.length > 0) {
    const stages = statChange.stages > 0 ? `+${statChange.stages}` : `${statChange.stages}`;
    const stat = statChange.stats.length > 2 ? t("allStats") : statChange.stats.map(statName).join("·");
    effect = t(statChange.selfTarget ? "selfStatChange" : "statChange", { stat, stages });
    attr = statChange;
  }
  if (effect == null || attr == null) {
    return;
  }
  let chance = move.chance;
  try {
    // `selfEffect` keeps the foe's ability out (Shield Dust must not be revealed)
    chance = attr.getMoveChance(user, user, move, true, false);
  } catch {
    chance = move.chance;
  }
  return t("effectChance", { effect, chance: Math.min(Math.max(Math.round(chance), 0), 100) });
}

/** The Tera STAB of a Tera command: the power it reaches and the tag; `undefined` when Tera does not boost the move */
export interface TeraReservationBoost {
  /** The power with the Tera STAB (the 60 floor counted) */
  readonly power: number;
  /** The tag ("테라 자속 ×1.5", "자속 ×1.5→×2") */
  readonly tag: string;
}

/**
 * The boost Terastallizing this turn gives `view`'s move (`basePower` before Tera): a move of the Tera type gets
 * STAB ×1.5, or ×2 instead of ×1.5 when it is also one of the user's own types (Stellar: once per type, ×1.2 or ×2);
 * a weak non-priority, single-hit move of the Tera type is raised to 60 first, as `Move.calculateBattlePower` does.
 * Abilities that change STAB (Adaptability) are not counted.
 */
export function getTeraReservationBoost(
  user: Pokemon,
  view: MoveView,
  basePower: number,
  type: PokemonType = view.type,
): TeraReservationBoost | undefined {
  const move = view.move;
  if (move == null || user.isTerastallized || move.category === MoveCategory.STATUS || !(basePower > 0)) {
    return;
  }
  const teraType = user.getTeraType();
  const moveType = move.hasAttr("TeraBlastTypeAttr") ? teraType : type;
  if (moveType === PokemonType.STELLAR || moveType === PokemonType.UNKNOWN) {
    return;
  }
  const matches = user.getTypes({ includeTeraType: false }).includes(moveType);
  let boost = teraType === moveType ? 0.5 : 0;
  if (teraType === PokemonType.STELLAR) {
    // Stellar: once per type, ×1.2 for another type, ×2 for an own type
    const stellarBoost = matches ? 0.5 : 0.2;
    boost = user.stellarTypesBoosted?.includes(moveType) ? 0 : stellarBoost;
  }
  if (boost <= 0) {
    return;
  }
  const before = matches ? 1.5 : 1;
  const after = Math.min(before + boost, 2.25);
  let power = basePower;
  if (teraType === moveType && power < 60 && move.priority <= 0 && !move.hasAttr("MultiHitAttr")) {
    power = 60;
  }
  const tag = matches ? t("teraStabUp", { from: before, to: after }) : t("teraStab", { multiplier: after });
  return { power: Math.floor((power * after) / before), tag };
}

/** The sentence of a multiplier ("효과가 굉장하다" ...) */
function effectivenessSentence(multiplier: number): string {
  if (multiplier === 0) {
    return t("effNone");
  }
  if (multiplier < 1) {
    return t("effNotVery");
  }
  if (multiplier > 1) {
    return t("effSuper");
  }
  return t("effNormal");
}

/** The name of a foe for the card (an Illusion shows the disguise) */
function foeName(foe: Pokemon): string {
  try {
    return foe.getNameToRender();
  } catch {
    return foe.name ?? "";
  }
}

/** The priority `view`'s move has for `user` in `style` (the view's own when no style is hovered) */
function priorityFor(user: Pokemon, view: MoveView, style: MoveStyle | undefined): number {
  if (style == null || view.move == null) {
    return view.effectivePriority;
  }
  try {
    return view.move.getPriority(user, true, style);
  } catch {
    return view.effectivePriority;
  }
}

/** The tags of a Z / Max slot: what it is, and the move it came from */
function transformTags(view: MoveView): MoveDetailTag[] {
  switch (view.transformKind) {
    case undefined:
      return [];
    case "max":
    case "gmax": {
      const label = t(view.transformKind === "gmax" ? "gmaxMove" : "maxMove");
      return [{ text: label, kind: "max", keep: 90 }, fromMoveTag(view)];
    }
    case "zMax":
      return [{ text: t("zMaxMove"), kind: "z", keep: 90 }, fromMoveTag(view)];
    default:
      return [{ text: t("zMove"), kind: "z", keep: 90 }, fromMoveTag(view)];
  }
}

function fromMoveTag(view: MoveView): MoveDetailTag {
  // Local fork (2026-11-27 review): kept over contact / target (a Max move is always "비접촉 · 상대 1마리", so those
  // told nothing while the move it came from was the first tag dropped)
  return { text: t("fromMove", { moveName: allMoves[view.baseMoveId]?.name ?? "" }), kind: "plain", keep: 45 };
}

/** The tags of `view`'s move, in the mockup's order (Z / Max first, then category, contact, target, side effect ...) */
function buildTags(
  view: MoveView,
  move: Move,
  user: Pokemon,
  override: MoveDetailOverride,
  tera: TeraReservationBoost | undefined,
): MoveDetailTag[] {
  const tags: MoveDetailTag[] = [...transformTags(view)];
  tags.push({ text: t(view.categoryKey), kind: view.categoryKey as MoveDetailTagKind, keep: 80 });
  if (view.category !== MoveCategory.STATUS) {
    tags.push({ text: t(view.contact ? "contact" : "noContact"), kind: "plain", keep: 30 });
  }
  tags.push({ text: t(TARGET_KEYS[move.moveTarget] ?? "targetFoe"), kind: "plain", keep: 40 });
  const sideEffect = getMoveSideEffectText(user, move);
  if (sideEffect != null) {
    tags.push({ text: sideEffect, kind: "effect", keep: 60 });
  }
  if (override.moveStyle === MoveStyle.STRONG) {
    tags.push({ text: i18next.t("fightUiHandler:moveStyleStrong"), kind: "styleStrong", keep: 85 });
  } else if (override.moveStyle === MoveStyle.AGILE) {
    tags.push({ text: i18next.t("fightUiHandler:moveStyleAgile"), kind: "styleAgile", keep: 85 });
  }
  if (tera != null) {
    tags.push({ text: tera.tag, kind: "tera", keep: 95, teraIcon: true });
  }
  if (!view.usable) {
    tags.push({ text: t(view.outOfPp ? "noPp" : "unusable"), kind: "unusable", keep: 100 });
  }
  return tags;
}

/**
 * Local fork (2026-11-27 review): the view whose effectiveness the card shows. For a Tera command, Tera Blast is rated
 * as the Tera type the card shows: `view` rebuilt as its move will be once the Pokemon terastallizes (same foes; the
 * classic look's views keep the pre-Tera type, the table's views are already built so)
 */
function ratedView(view: MoveView, state: MoveDetailCardState, override: MoveDetailOverride): MoveView {
  // Local fork (2026-11-27 verify): Natural Gift's hovered berry is rated as the type the badge shows
  if (override.type != null && override.type !== view.type) {
    return rateMoveViewWithHeldItem(state.pokemon, view, override.heldItemKey);
  }
  if (!state.tera || !view.move?.hasAttr("TeraBlastTypeAttr")) {
    return view;
  }
  try {
    return buildMoveView(state.pokemon, view.index, {
      teraPreview: true,
      opponents: view.effectiveness.map(e => e.target),
    });
  } catch {
    return view;
  }
}

/** One effectiveness sentence per foe (a status move only tells when it is blocked, as its name colour does) */
function buildEffectivenessLines(view: MoveView, move: Move): MoveDetailEffectivenessLine[] {
  // Local fork (2026-11-27 verify): two foes of one name are told apart as C's columns do (맛보돈♂ / 맛보돈♀, 해피너스1 / 2)
  const names = foeColumnNames(view.effectiveness.map(entry => entry.target));
  return view.effectiveness
    .map((entry, i) => ({ entry, name: names[i] ?? foeName(entry.target) }))
    .filter(({ entry }) => move.category !== MoveCategory.STATUS || entry.multiplier === 0)
    .map(({ entry, name }) => ({
      name,
      text: entry.text,
      sentence: effectivenessSentence(entry.multiplier),
      color: entry.color,
      multiplier: entry.multiplier,
    }));
}

/**
 * What the card shows for `view` (`null` for an empty slot)
 * @param view - The slot under the cursor
 * @param state - The fight menu's opening (the Pokemon, a Tera command, whether effectiveness may show)
 * @param override - A choice over the menu (the hovered 강공 / 속공, the hovered held item's type / power)
 */
export function buildMoveDetailCardInfo(
  view: MoveView,
  state: MoveDetailCardState,
  override: MoveDetailOverride = {},
): MoveDetailCardInfo | null {
  const move = view.move;
  if (!view.hasMove || move == null) {
    return null;
  }
  const user = state.pokemon;
  const type = override.type ?? view.type;
  const basePower = override.power ?? view.power;
  const tera = state.tera ? getTeraReservationBoost(user, view, basePower, type) : undefined;
  const teraType = state.tera && move.hasAttr("TeraBlastTypeAttr") ? user.getTeraType() : type;

  const tags = buildTags(view, move, user, override, tera);
  const effectiveness = state.revealEffectiveness
    ? buildEffectivenessLines(ratedView(view, state, override), move)
    : [];

  const priority = priorityFor(user, view, override.moveStyle);
  return {
    name: view.name,
    typeKey: PokemonType[teraType]?.toLowerCase() ?? view.typeKey,
    categoryKey: view.categoryKey,
    powerText: basePower >= 0 ? `${basePower}` : "---",
    teraPowerText: tera == null ? undefined : `${tera.power}`,
    // Local fork (2026-11-27 QA): 필중 for an attack that never misses (Z / Max moves, Swift), as the table
    accuracyText: view.accuracy < 0 && view.category !== MoveCategory.STATUS ? t("sureHit") : view.accuracyText,
    priorityText: priority > 0 ? `+${priority}` : `${priority}`,
    ppText: `${view.pp}/${view.maxPp}`,
    ppStyle: view.ppStyle,
    tags,
    effectiveness,
    description: view.description,
  };
}

// #endregion

// #region Text measuring (the game font: Hangul 11 / most others 6 / narrow 2-3 units at 96 px)

const NARROW_2 = new Set(["i", "l", "!", "|", "'"]);
const NARROW_3 = new Set([" ", ".", ",", ":", ";"]);

/**
 * The width (game px) of `text` in the game font at `fontPx` canvas px, as the font draws it (the mockups were laid
 * out with the same numbers); used where the real width is not known (tests) and to wrap the description
 */
export function estimateTextWidth(text: string, fontPx: number): number {
  let units = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      (code >= 0xac00 && code <= 0xd7a3)
      || (code >= 0x3130 && code <= 0x318f)
      || (code >= 0x4e00 && code <= 0x9fff)
    ) {
      units += 11;
    } else if (NARROW_2.has(ch)) {
      units += 2;
    } else if (NARROW_3.has(ch)) {
      units += 3;
    } else if (ch === "→") {
      units += 7;
    } else {
      units += 6;
    }
  }
  return (units * fontPx) / 96;
}

/** How a name is fitted into its room: the font size and the horizontal squeeze */
export interface NameFit {
  readonly fontPx: number;
  readonly scaleX: number;
  /** The width it takes (game px) */
  readonly width: number;
}

/**
 * Fit a name into `room`: the window font (96 px), else 72 px, else 64 px squeezed (down to 0.6)
 * @param measure - The width of the name at a font size (game px); the estimate by default
 */
export function fitName(
  name: string,
  room: number,
  measure: (fontPx: number) => number = px => estimateTextWidth(name, px),
): NameFit {
  for (const fontPx of NAME_FONT_SIZES) {
    const width = measure(fontPx);
    if (width <= room) {
      return { fontPx, scaleX: 1, width };
    }
  }
  const fontPx = NAME_FONT_SIZES.at(-1) ?? 64;
  const width = measure(fontPx);
  const scaleX = Math.max(room / width, MIN_NAME_SQUEEZE);
  return { fontPx, scaleX, width: width * scaleX };
}

/** Wrap `text` into lines of at most `room` game px at `fontPx` (by words; a word too long is cut) */
export function wrapText(text: string, fontPx: number, room: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const candidate = line === "" ? word : `${line} ${word}`;
      if (estimateTextWidth(candidate, fontPx) <= room) {
        line = candidate;
        continue;
      }
      if (line !== "") {
        lines.push(line);
      }
      line = "";
      // a word wider than the room is cut by characters
      for (const ch of word) {
        if (estimateTextWidth(line + ch, fontPx) > room && line !== "") {
          lines.push(line);
          line = "";
        }
        line += ch;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** A tag with its place on the tag line */
export interface PlacedTag {
  readonly tag: MoveDetailTag;
  readonly x: number;
  readonly width: number;
}

/** The width of a tag (with the Tera icon in front when it has one) */
function tagWidth(tag: MoveDetailTag): number {
  return estimateTextWidth(tag.text, SMALL_FONT) + 4 + (tag.teraIcon ? 8 : 0);
}

/** Lay `tags` out in one line of `room` px, dropping the least important ones until they fit */
export function layoutTags(tags: readonly MoveDetailTag[], room: number = MOVE_DETAIL_LINE_ROOM): PlacedTag[] {
  const kept = [...tags];
  const total = () => kept.reduce((sum, tag) => sum + tagWidth(tag) + 2, -2);
  while (kept.length > 1 && total() > room) {
    let drop = 0;
    for (let i = 1; i < kept.length; i++) {
      if (kept[i].keep < kept[drop].keep) {
        drop = i;
      }
    }
    kept.splice(drop, 1);
  }
  const placed: PlacedTag[] = [];
  let x = 0;
  for (const tag of kept) {
    const width = tagWidth(tag);
    placed.push({ tag, x, width });
    x += width + 2;
  }
  return placed;
}

// #endregion

// #region Drawing

/** Where the compact card's description starts below its top (under the tags, which it moves up) */
const COMPACT_DESC_TOP = 38.5;

/** A description text masked to its lines */
interface DescriptionBox {
  readonly text: Phaser.GameObjects.Text;
  /** The y of its first line (its top) */
  readonly y: number;
  /** How many lines show at once */
  readonly lines: number;
}

/** A description text at `top` that shows `lines` lines at once (masked; longer texts scroll) */
function makeDescriptionBox(top: number, lines: number): DescriptionBox {
  const text = addTextObject(PAD_X, top, "", TextStyle.MOVE_INFO_CONTENT);
  const mask = globalScene.make.graphics();
  mask.fillStyle(0xff0000);
  mask.fillRect(
    MOVE_DETAIL_CARD_X + PAD_X - 1,
    globalScene.scaledCanvas.height + top,
    MOVE_DETAIL_LINE_ROOM + 2,
    MOVE_DETAIL_LINE_HEIGHT * lines + 1,
  );
  mask.setScale(6);
  addMask(text, mask);
  text.once(Phaser.GameObjects.Events.DESTROY, () => mask.destroy());
  return { text, y: top, lines };
}

/** The card (one per fight menu; made the first time it is needed) */
export class MoveDetailCard {
  /** All of the card (named "move-detail-card") */
  public readonly container: Phaser.GameObjects.Container;
  private readonly bg: Phaser.GameObjects.NineSlice;
  private readonly typeIcon: Phaser.GameObjects.Sprite;
  private readonly categoryIcon: Phaser.GameObjects.Sprite;
  private readonly nameText: Phaser.GameObjects.Text;
  private readonly keyIcon: Phaser.GameObjects.Sprite;
  /** The lines rebuilt on each show (numbers, tags, effectiveness) */
  private readonly lines: Phaser.GameObjects.Container;
  /** The description of the full card (two lines) and of the compact one (one line); one shows at a time */
  private readonly descFull: DescriptionBox;
  private readonly descCompact: DescriptionBox;
  private desc: DescriptionBox;
  private descScroll: Phaser.Tweens.Tween | null = null;

  /** What the card shows now (`null` while hidden); tests and the Dev Bridge read it */
  public info: MoveDetailCardInfo | null = null;
  /** How the name was fitted */
  public nameFit: NameFit | null = null;
  /** The tags drawn, with their places */
  public placedTags: readonly PlacedTag[] = [];
  /** The description's lines (all of them; two show at once, the rest scroll) */
  public descLines: readonly string[] = [];
  /** The card's height now */
  public height = MOVE_DETAIL_CARD_BASE_HEIGHT + MOVE_DETAIL_LINE_HEIGHT;
  /**
   * Local fork (2026-11-27 review): whether the card is the compact one (no effectiveness lines, one line of
   * description), which it is when the full card would cover a foe's info box ({@linkcode getMoveDetailCardRoom})
   */
  public compact = false;

  constructor() {
    this.container = globalScene.add.container(MOVE_DETAIL_CARD_X, 0).setName("move-detail-card").setVisible(false);

    this.bg = addWindow(0, 0, MOVE_DETAIL_CARD_WIDTH, this.height);
    this.typeIcon = globalScene.add.sprite(PAD_X, 0, getLocalizedSpriteKey("types"), "unknown").setOrigin(0, 0);
    this.categoryIcon = globalScene.add.sprite(42, 0, "categories", "physical").setOrigin(0, 0);
    this.nameText = addTextObject(NAME_X, 0, "", TextStyle.WINDOW).setOrigin(0, 0.5);
    this.keyIcon = globalScene.add.sprite(MOVE_DETAIL_CARD_WIDTH - 20, 0, "keyboard", "C.png").setOrigin(0, 0.5);
    this.lines = globalScene.add.container(0, 0);

    // The description is masked to its lines at the bottom of the card (the card grows upwards, so the place of the
    // description never changes and the masks can stay as made): two in the full card, one in the compact one
    this.descFull = makeDescriptionBox(MOVE_DETAIL_CARD_BOTTOM - 27, MOVE_DETAIL_DESC_LINES);
    this.descCompact = makeDescriptionBox(
      MOVE_DETAIL_CARD_BOTTOM - MOVE_DETAIL_CARD_COMPACT_HEIGHT + COMPACT_DESC_TOP,
      MOVE_DETAIL_COMPACT_DESC_LINES,
    );
    this.desc = this.descFull;

    this.container.add([
      this.bg,
      this.typeIcon,
      this.categoryIcon,
      this.nameText,
      this.keyIcon,
      this.lines,
      this.descFull.text,
      this.descCompact.text,
    ]);
  }

  /** The description text shown now (the full card's or the compact one's); tests read it */
  public get descText(): Phaser.GameObjects.Text {
    return this.desc.text;
  }

  /** Whether the card is open */
  public get isVisible(): boolean {
    return this.info != null;
  }

  /**
   * Open (or refresh) the card for `view`
   * @returns Whether it opened (not for an empty slot)
   */
  public show(view: MoveView, state: MoveDetailCardState, override: MoveDetailOverride = {}): boolean {
    const info = buildMoveDetailCardInfo(view, state, override);
    if (info == null) {
      this.hide();
      return false;
    }
    this.info = info;
    this.layout(info, getMoveDetailCardRoom());
    this.container.setVisible(true);
    // Local fork (2026-11-27): the foes' triple battle strips stay closed where the card would cover them
    noteMoveDetailCard(MOVE_DETAIL_CARD_BOTTOM - this.height);
    return true;
  }

  /** Close the card */
  public hide(): void {
    this.info = null;
    this.stopScroll();
    this.container.setVisible(false);
    noteMoveDetailCard(null);
  }

  public destroy(): void {
    this.stopScroll();
    this.container.destroy();
    noteMoveDetailCard(null);
  }

  private stopScroll(): void {
    if (this.descScroll) {
      this.descScroll.remove();
      this.descScroll = null;
    }
    for (const desc of [this.descFull, this.descCompact]) {
      desc.text.setY(desc.y);
    }
  }

  /**
   * Draw `info` (the card's size follows the number of effectiveness lines)
   * @param room - Local fork (2026-11-27 review): the tallest card that covers no foe's info box; a taller full card
   *   is drawn compact instead (no effectiveness lines, one line of description)
   */
  private layout(info: MoveDetailCardInfo, room: number): void {
    const legacy = settings.isLegacyTheme;
    const text = getTextColor(TextStyle.MOVE_INFO_CONTENT, false);
    const textShadow = getTextColor(TextStyle.MOVE_INFO_CONTENT, true);
    const [labelColor, labelShadow] = legacy ? LABEL.legacy : LABEL.normal;

    const fullHeight = MOVE_DETAIL_CARD_BASE_HEIGHT + MOVE_DETAIL_LINE_HEIGHT * info.effectiveness.length;
    this.compact = fullHeight > room;
    this.height = this.compact ? MOVE_DETAIL_CARD_COMPACT_HEIGHT : fullHeight;
    const top = MOVE_DETAIL_CARD_BOTTOM - this.height;
    this.bg.setPosition(0, top);
    this.bg.setSize(MOVE_DETAIL_CARD_WIDTH, this.height);

    // Header: type badge, category icon, name, the info key
    this.typeIcon.setTexture(getLocalizedSpriteKey("types"), info.typeKey).setPosition(PAD_X, top + 6);
    this.categoryIcon.setTexture("categories", info.categoryKey).setPosition(42, top + 7.5);
    this.layoutName(info.name, top + 13);
    this.layoutKeyIcon(top + 13);

    // The lines below are made again each time
    this.lines.removeAll(true);
    // (the compact card moves the numbers and the tags up a little to make room for its line of description)
    const y1 = top + (this.compact ? 24 : 25);
    let x = PAD_X;
    const numbers: [string, string, string?, string?][] = [
      [i18next.t("fightUiHandler:power"), info.powerText],
      [i18next.t("fightUiHandler:accuracy"), info.accuracyText],
      [t("priority"), info.priorityText],
      [
        i18next.t("fightUiHandler:pp"),
        info.ppText,
        getTextColor(info.ppStyle, false),
        getTextColor(info.ppStyle, true),
      ],
    ];
    const gap = this.numbersWidth(numbers, info.teraPowerText) > MOVE_DETAIL_LINE_ROOM ? 3 : 6;
    for (const [index, [label, value, color, shadow]] of numbers.entries()) {
      x += this.addSmall(label, x, y1, labelColor, labelShadow) + 2;
      x += this.addSmall(value, x, y1, color ?? text, shadow ?? textShadow);
      if (index === 0 && info.teraPowerText != null) {
        const [green, greenShadow] = legacy ? GREEN.legacy : GREEN.normal;
        x += this.addSmall(`→${info.teraPowerText}`, x, y1, green, greenShadow);
      }
      x += gap;
    }

    // Tags
    const y2 = top + (this.compact ? 33.5 : 35);
    this.placedTags = layoutTags(info.tags);
    for (const placed of this.placedTags) {
      this.addTag(placed, PAD_X + placed.x, y2);
    }

    // Effectiveness, one line per foe (not in the compact card)
    for (const [i, line] of (this.compact ? [] : info.effectiveness).entries()) {
      const y = top + 45 + MOVE_DETAIL_LINE_HEIGHT * i;
      let ex = PAD_X;
      const color = line.color ?? text;
      ex += this.addSmall(line.name, ex, y, text, textShadow) + 3;
      ex += this.addSmall(line.text, ex, y, color, labelShadow) + 3;
      this.addSmall(line.sentence, ex, y, color, labelShadow);
    }

    // Description: two lines (one in the compact card), the rest scrolls by itself (as the move info overlay)
    this.stopScroll();
    this.desc = this.compact ? this.descCompact : this.descFull;
    this.descFull.text.setVisible(!this.compact);
    this.descCompact.text.setVisible(this.compact);
    this.descLines = wrapText(info.description, SMALL_FONT, MOVE_DETAIL_LINE_ROOM);
    this.descText.setText(this.descLines.join("\n")).setColor(text).setShadowColor(textShadow);
    const extra = this.descLines.length - this.desc.lines;
    if (extra > 0) {
      this.descScroll = globalScene.tweens.add({
        targets: this.descText,
        delay: fixedInt(2000),
        loop: -1,
        hold: fixedInt(2000),
        duration: fixedInt(extra * 2000),
        y: `-=${MOVE_DETAIL_LINE_HEIGHT * extra}`,
      });
    }
  }

  /** The width of the numbers line with gaps of 6 */
  private numbersWidth(numbers: readonly [string, string, string?, string?][], teraPower?: string): number {
    let width = numbers.reduce(
      (sum, [label, value]) =>
        sum + estimateTextWidth(label, SMALL_FONT) + 2 + estimateTextWidth(value, SMALL_FONT) + 6,
      -6,
    );
    if (teraPower != null) {
      width += estimateTextWidth(`→${teraPower}`, SMALL_FONT);
    }
    return width;
  }

  /** Set the name in the window font, smaller or squeezed when it is long */
  private layoutName(name: string, y: number): void {
    const color = getTextColor(TextStyle.WINDOW, false);
    const shadow = getTextColor(TextStyle.WINDOW, true);
    this.nameText.setText(name).setColor(color).setShadowColor(shadow).setY(y);
    const base = 1 / 6;
    this.nameFit = fitName(name, MOVE_DETAIL_NAME_ROOM, px => {
      this.nameText.setFontSize(`${px}px`);
      this.nameText.setScale(base);
      const real = this.nameText.displayWidth;
      return typeof real === "number" && real > 0 ? real : estimateTextWidth(name, px);
    });
    this.nameText.setFontSize(`${this.nameFit.fontPx}px`);
    this.nameText.setScale(base * this.nameFit.scaleX, base);
  }

  /** The icon of the info key (the bound key or pad button; C when unknown), hidden when it cannot be found */
  private layoutKeyIcon(y: number): void {
    let texture = "keyboard";
    let frame: string | undefined = "C.png";
    try {
      const controller = globalScene.inputController;
      const source = controller?.getLastSourceType();
      if (source != null && source !== "touch") {
        texture = source;
        frame = controller.getIconForLatestInputRecorded(SettingKeyboard.BUTTON_STATS) ?? frame;
      }
      const ok = globalScene.textures?.exists?.(texture) !== false;
      this.keyIcon.setTexture(texture, frame).setY(y).setVisible(ok);
    } catch {
      this.keyIcon.setVisible(false);
    }
  }

  /** A line of small text; returns its width */
  private addSmall(content: string, x: number, y: number, color: string, shadow: string): number {
    const obj = addTextObject(x, y, content, TextStyle.MOVE_INFO_CONTENT)
      .setOrigin(0, 0.5)
      .setColor(color)
      .setShadowColor(shadow);
    this.lines.add(obj);
    return estimateTextWidth(content, SMALL_FONT);
  }

  /** A tag: a filled box with a darker edge, its text, and the Tera icon in front for the Tera tag */
  private addTag(placed: PlacedTag, x: number, y: number): void {
    const fill = TAG_FILL[placed.tag.kind] ?? TAG_FILL.plain;
    let bx = x;
    if (placed.tag.teraIcon) {
      const icon = globalScene.add.image(x, y, "icon_tera").setOrigin(0, 0.5).setScale(0.55);
      this.lines.add(icon);
      bx += 8;
    }
    const width = placed.width - (placed.tag.teraIcon ? 8 : 0);
    const edge = globalScene.add
      .rectangle(bx - 0.5, y - TAG_HEIGHT / 2 - 0.5, width + 1, TAG_HEIGHT + 1, toInt(shade(fill, 0.6)))
      .setOrigin(0, 0);
    const box = globalScene.add.rectangle(bx, y - TAG_HEIGHT / 2, width, TAG_HEIGHT, toInt(fill)).setOrigin(0, 0);
    this.lines.add([edge, box]);
    const label = addTextObject(bx + 2, y, placed.tag.text, TextStyle.MOVE_INFO_CONTENT)
      .setOrigin(0, 0.5)
      .setColor(WHITE)
      .setShadowColor(toHex(shade(fill, 0.5)));
    this.lines.add(label);
  }
}

// #endregion
