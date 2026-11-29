/**
 * Local fork (2026-11-27): move window styles (the user, 11-27: "지금 기술 ui가 너무 단순 텍스트"). What the fight menu
 * may show about each move slot, built once when the menu opens, so that both looks (`styles/*.ts`) draw from the
 * same facts the game uses: the name of a converted (Z / Max) slot, the type after Tera Blast / -ate abilities etc.
 * (`Pokemon.getMoveType`), PP, whether the move can be chosen (`Pokemon.trySelectMove`: PP, Disable, Taunt, Encore,
 * Torment, Choice lock, vests, challenges ...), and the type effectiveness against each foe with the Type Hints rule.
 *
 * Plain data (no game objects): a renderer reads it, never changes the battle through it.
 */

import { globalScene } from "#app/global-scene";
import { settings } from "#app/global-settings-manager";
import { getTypeDamageMultiplierColor, type TypeDamageMultiplier } from "#data/type";
import { Command } from "#enums/command";
import { MoveCategory } from "#enums/move-category";
import { MoveStyle } from "#enums/move-style";
import { MoveUseMode } from "#enums/move-use-mode";
import { PokemonType } from "#enums/pokemon-type";
import { TextStyle } from "#enums/text-style";
import { TypeHints } from "#enums/type-hints";
import type { Pokemon } from "#field/pokemon";
import { getHeldItemMoveKind, type HeldItemMoveKind } from "#moves/held-item-moves";
import type { Move } from "#moves/move";
import { isMoveStyleOffered } from "#moves/move-style";
import type { MoveTransformKind } from "#moves/move-transform";
import type { PokemonMove } from "#moves/pokemon-move";
import { padInt } from "#utils/common";
import i18next from "i18next";

/** The number of move slots the fight menu always lays out (empty ones show "-") */
export const MOVE_WINDOW_SLOTS = 4;

/** One foe's effectiveness for a move (Type Hints) */
export interface MoveTargetEffectiveness {
  /** The foe */
  readonly target: Pokemon;
  /** The foe's battler index (`Pokemon.getBattlerIndex`) */
  readonly battlerIndex: number;
  /** The foe's field index (0 left, 1 right ...) */
  readonly fieldIndex: number;
  /**
   * The multiplier, as the game computes it for the hint: the foe's ability only counts once revealed
   * (`waveData.abilityRevealed`), and an Illusion shows the disguise's types
   */
  readonly multiplier: TypeDamageMultiplier;
  /**
   * The text the foe's info box shows for it (`0×` / `1×` for a status move, else `{{effectiveness}}×`), as before
   * 2026-11-27 (fight-ui-handler.json `effectiveness000` / `effectiveness100` / `effectivenessMultiplier`)
   */
  readonly text: string;
  /**
   * The Type Hints colour of the multiplier (high contrast when that setting is chosen); `undefined` for a status move
   * that is not blocked (a status move only shows the immune colour) and when Type Hints is off
   */
  readonly color: string | undefined;
}

/** Everything a move window may show about one slot */
export interface MoveView {
  /** The slot (0-3) */
  readonly index: number;
  /** Whether the slot holds a move (empty slots show "-"); every other field is a placeholder when `false` */
  readonly hasMove: boolean;
  /** The slot itself (`undefined` when empty) */
  readonly slot: PokemonMove | undefined;
  /** The move used: the slot's converted Z / Max move when it has one (`PokemonMove.getMove`) */
  readonly move: Move | undefined;
  /** The slot's own move id (`PokemonMove.moveId`, before any conversion); 0 when empty */
  readonly baseMoveId: number;
  /** The id of {@linkcode move}; 0 when empty */
  readonly moveId: number;
  /** The display name (a converted slot's Z / Max name); "-" when empty */
  readonly name: string;
  /** The Z / Max conversion of the slot (다이사탕 / Z 크리스탈), or `undefined` */
  readonly transformKind: MoveTransformKind | undefined;
  /** The type the move has for this Pokemon (Tera Blast, Weather Ball, -ate abilities ...: `Pokemon.getMoveType`) */
  readonly type: PokemonType;
  /** The frame of {@linkcode type} in the `types` / `type_bgs` atlases (lower case, e.g. "fire") */
  readonly typeKey: string;
  /** The move's category */
  readonly category: MoveCategory;
  /** The frame of {@linkcode category} in the `categories` atlas ("physical" / "special" / "status") */
  readonly categoryKey: string;
  /** The power the move info box shows (the move's own; -1 = none) */
  readonly power: number;
  /** {@linkcode power} as the info box writes it ("---" when none) */
  readonly powerText: string;
  /** The accuracy the move info box shows (-1 = never misses) */
  readonly accuracy: number;
  /** {@linkcode accuracy} as the info box writes it ("---" when none) */
  readonly accuracyText: string;
  /** PP left */
  readonly pp: number;
  /** Maximum PP (PP Ups counted; a converted slot keeps the original move's PP) */
  readonly maxPp: number;
  /** PP as the info box writes it ("{left}/{max}", each padded to 2) */
  readonly ppText: string;
  /** PP left / max (0-1) */
  readonly ppRatio: number;
  /** The text style of the PP (full / half / near empty / empty colours, as the info box) */
  readonly ppStyle: TextStyle;
  /** The move's own priority */
  readonly priority: number;
  /**
   * The priority with the user's abilities and the move's own changes (Prankster, Gale Wings, Grassy Glide ...),
   * without a style (`Move.getPriority`, simulated); {@linkcode priority} if that fails
   */
  readonly effectivePriority: number;
  /** Whether the move makes contact (its flag; Shell Side Arm counts as not) */
  readonly contact: boolean;
  /** The move's description (`Move.effect`, as the move info overlay shows it) */
  readonly description: string;
  /** Whether the move can be chosen now (`Pokemon.trySelectMove`: PP, Disable, Taunt, Encore, Choice lock ...) */
  readonly usable: boolean;
  /** Why it cannot be chosen (the game's message), or "" */
  readonly unusableReason: string;
  /** Whether the slot is out of PP */
  readonly outOfPp: boolean;
  /** Whether the move takes a style (강공 / 중공 / 속공) when chosen (`isMoveStyleOffered`; the setting not counted) */
  readonly styleOffered: boolean;
  /** Whether a held item is chosen first (Trick, Switcheroo, Fling, Natural Gift) */
  readonly heldItemKind: HeldItemMoveKind | undefined;
  /** The effectiveness against each foe on the field (in field order); computed even with Type Hints off */
  readonly effectiveness: readonly MoveTargetEffectiveness[];
  /**
   * The colour the classic window gives the move's name: the best effectiveness's Type Hints colour against the foes
   * (`undefined` = the window's own text colour; always `undefined` with Type Hints off)
   */
  readonly hintColor: string | undefined;
}

/** What {@linkcode buildMoveViews} needs besides the Pokemon */
export interface MoveViewOptions {
  /** The command the fight menu was opened for (TERA = the Pokemon terastallizes this turn) */
  readonly fromCommand?: Command;
  /** The foes to rate the moves against; the Pokemon's opponents on the field by default */
  readonly opponents?: readonly Pokemon[];
  /**
   * Local fork (2026-11-27 review): for a Tera command, rate the moves whose type follows the Tera type (Tera Blast,
   * Tera Starstorm) as they will be once the Pokemon terastallizes this turn: their type, effectiveness and hint colour
   * together (the classic look leaves it off: 1.2.0 showed the pre-Tera type)
   */
  readonly teraPreview?: boolean;
}

/** Local fork (2026-11-27 review): whether `move`'s type follows the user's Tera type */
function followsTeraType(move: Move): boolean {
  return move.hasAttr("TeraBlastTypeAttr") || move.hasAttr("TeraStarstormTypeAttr");
}

/**
 * Local fork (2026-11-27 review): run `fn` as if `user` had terastallized (only reads: the flag is put back at once),
 * so that `getMoveType` / `getMoveEffectiveness` give the Tera type's values (Stellar included)
 */
function withTeraPreview<T>(user: Pokemon, preview: boolean, fn: () => T): T {
  if (!preview || user.isTerastallized) {
    return fn();
  }
  user.isTerastallized = true;
  try {
    return fn();
  } finally {
    user.isTerastallized = false;
  }
}

/** Whether effectiveness may be shown at all (the display setting "상성 힌트" is not off) */
export function isEffectivenessRevealed(): boolean {
  return settings.display.typeHintsMode !== TypeHints.OFF;
}

/** The text style for the share of PP left (the info box's PP colours) */
export function ppRatioToTextStyle(ppRatio: number): TextStyle {
  if (ppRatio > 0.25 && ppRatio <= 0.5) {
    return TextStyle.MOVE_PP_HALF_FULL;
  }
  if (ppRatio > 0 && ppRatio <= 0.25) {
    return TextStyle.MOVE_PP_NEAR_EMPTY;
  }
  if (ppRatio === 0) {
    return TextStyle.MOVE_PP_EMPTY;
  }
  return TextStyle.MOVE_PP_FULL; // default to full if ppRatio is invalid
}

/**
 * The effectiveness multiplier of `move` used by `user` against `opponent` for the hints: the foe's ability only counts
 * once revealed, and an Illusion shows the disguise (as before 2026-11-27)
 */
export function getHintEffectiveness(user: Pokemon, opponent: Pokemon, move: Move): TypeDamageMultiplier {
  return opponent.getMoveEffectiveness(user, move, !opponent.waveData.abilityRevealed, undefined, undefined, true);
}

/** The foe info box's text for a multiplier (`0×` / `1×` for a status move) */
export function getEffectivenessText(move: Move, effectiveness: TypeDamageMultiplier): string {
  if (move.category === MoveCategory.STATUS) {
    if (effectiveness === 0) {
      return i18next.t("fightUiHandler:effectiveness000");
    }
    return i18next.t("fightUiHandler:effectiveness100");
  }
  return i18next.t("fightUiHandler:effectivenessMultiplier", { effectiveness });
}

/**
 * The Type Hints colour of one multiplier; `undefined` for a status move that is not blocked, and with Type Hints off
 */
export function getEffectivenessColor(move: Move, effectiveness: TypeDamageMultiplier): string | undefined {
  if (!isEffectivenessRevealed()) {
    return;
  }
  if (move.category === MoveCategory.STATUS && effectiveness !== 0) {
    return;
  }
  return getTypeDamageMultiplierColor(
    effectiveness ?? 0,
    "offense",
    settings.display.typeHintsMode === TypeHints.HIGH_CONTRAST,
  );
}

/**
 * The colour of a move's name: the colour of its best effectiveness against the foes; `undefined` for the default
 * colour (Type Hints off, no foes, or a status move that is not blocked by the best one)
 */
export function getMoveHintColor(
  user: Pokemon,
  slot: PokemonMove,
  opponents: readonly Pokemon[] = user.getOpponents(),
): string | undefined {
  if (!isEffectivenessRevealed() || opponents.length <= 0) {
    return;
  }
  const move = slot.getMove();
  const best = opponents.map(opponent => getHintEffectiveness(user, opponent, move)).sort((a, b) => b - a)[0];
  return getEffectivenessColor(move, best);
}

/** The view of an empty slot */
function emptyView(index: number): MoveView {
  return {
    index,
    hasMove: false,
    slot: undefined,
    move: undefined,
    baseMoveId: 0,
    moveId: 0,
    name: "-",
    transformKind: undefined,
    type: PokemonType.UNKNOWN,
    typeKey: "unknown",
    category: MoveCategory.STATUS,
    categoryKey: "status",
    power: -1,
    powerText: "---",
    accuracy: -1,
    accuracyText: "---",
    pp: 0,
    maxPp: 0,
    ppText: "--/--",
    ppRatio: 0,
    ppStyle: TextStyle.MOVE_PP_EMPTY,
    priority: 0,
    effectivePriority: 0,
    contact: false,
    description: "",
    usable: false,
    unusableReason: "",
    outOfPp: false,
    styleOffered: false,
    heldItemKind: undefined,
    effectiveness: [],
    hintColor: undefined,
  };
}

/** `user`'s priority for `move` with abilities, without a style; the move's own when that throws */
function getEffectivePriority(user: Pokemon, move: Move): number {
  try {
    return move.getPriority(user, true, MoveStyle.NORMAL);
  } catch {
    return move.priority;
  }
}

/**
 * The view of `user`'s move slot `index`
 * @param user - The Pokemon choosing a move
 * @param index - The slot (0-3); a slot past the moveset is empty
 * @param options - See {@linkcode MoveViewOptions}
 */
export function buildMoveView(user: Pokemon, index: number, options: MoveViewOptions = {}): MoveView {
  const slot = user.getMoveset()[index];
  if (slot == null) {
    return emptyView(index);
  }
  const move = slot.getMove();
  const opponents = options.opponents ?? user.getOpponents();
  const maxPp = slot.getMovePp();
  const pp = maxPp - slot.ppUsed;
  const ppRatio = pp / maxPp;
  const [usable, unusableReason] = user.trySelectMove(index);

  // Local fork (2026-11-27 review): Tera Blast rated as its Tera type for a Tera command (see `teraPreview`)
  const preview = !!options.teraPreview && followsTeraType(move);
  const { type, effectiveness, hintColor } = withTeraPreview(user, preview, () => ({
    type: user.getMoveType(move),
    effectiveness: opponents.map((target): MoveTargetEffectiveness => {
      const multiplier = getHintEffectiveness(user, target, move);
      return {
        target,
        battlerIndex: target.getBattlerIndex(),
        fieldIndex: target.getFieldIndex(),
        multiplier,
        text: getEffectivenessText(move, multiplier),
        color: getEffectivenessColor(move, multiplier),
      };
    }),
    hintColor: getMoveHintColor(user, slot, opponents),
  }));

  return {
    index,
    hasMove: true,
    slot,
    move,
    baseMoveId: slot.moveId,
    moveId: move.id,
    name: slot.getName(),
    transformKind: slot.transform?.kind,
    type,
    typeKey: PokemonType[type].toLowerCase(),
    category: move.category,
    categoryKey: MoveCategory[move.category].toLowerCase(),
    power: move.power,
    powerText: `${move.power >= 0 ? move.power : "---"}`,
    accuracy: move.accuracy,
    accuracyText: `${move.accuracy >= 0 ? move.accuracy : "---"}`,
    pp,
    maxPp,
    ppText: `${padInt(pp, 2, "  ")}/${padInt(maxPp, 2, "  ")}`,
    ppRatio,
    ppStyle: ppRatioToTextStyle(ppRatio),
    priority: move.priority,
    effectivePriority: getEffectivePriority(user, move),
    contact: move.hasContactFlag(),
    description: move.effect ?? "",
    usable,
    unusableReason,
    outOfPp: slot.isOutOfPp(),
    styleOffered: isMoveStyleOffered(user, slot),
    heldItemKind: getHeldItemMoveKind(slot.moveId),
    effectiveness,
    hintColor,
  };
}

/**
 * The views of all {@linkcode MOVE_WINDOW_SLOTS} slots of `user` (empty ones past the moveset)
 * @param user - The Pokemon choosing a move
 * @param options - See {@linkcode MoveViewOptions}
 */
export function buildMoveViews(user: Pokemon, options: MoveViewOptions = {}): MoveView[] {
  const opponents = options.opponents ?? user.getOpponents();
  return Array.from({ length: MOVE_WINDOW_SLOTS }, (_, i) => buildMoveView(user, i, { ...options, opponents }));
}

/**
 * Local fork (2026-11-27 verify): `view` rated as if the player had chosen the held item `heldItemKey` for it: Natural
 * Gift's hovered berry changes the move's type, so its effectiveness changes too (C's row and the card showed the
 * hovered berry's type beside the effectiveness of the berry the rule picks). `view` itself for another move, no item,
 * or when nothing can be rated. Only reads: the turn command is set for the rating and put back at once.
 */
export function rateMoveViewWithHeldItem(user: Pokemon, view: MoveView, heldItemKey: string | undefined): MoveView {
  const commands = globalScene.currentBattle?.turnCommands;
  if (heldItemKey == null || view.heldItemKind !== "berry" || !view.hasMove || commands == null) {
    return view;
  }
  const index = user.getBattlerIndex();
  const saved = commands[index];
  commands[index] = {
    command: Command.FIGHT,
    move: { move: view.baseMoveId, targets: [], useMode: MoveUseMode.NORMAL },
    heldItemKey,
  };
  try {
    return buildMoveView(user, view.index, { opponents: view.effectiveness.map(e => e.target) });
  } catch {
    return view;
  } finally {
    commands[index] = saved;
  }
}

/** Whether the fight menu was opened for a Tera command (the Pokemon terastallizes this turn) */
export function isTeraCommand(fromCommand: Command | undefined): boolean {
  return fromCommand === Command.TERA;
}
