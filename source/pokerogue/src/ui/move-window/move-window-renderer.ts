/**
 * Local fork (2026-11-27): move window styles (the user, 11-27: "지금 기술 ui가 너무 단순 텍스트"). The contract between
 * the fight menu (`FightUiHandler`: input, cursor, the 강공 / 중공 / 속공 and held-item choices, the command) and one look
 * of it. The handler owns the logic; a renderer only draws {@linkcode MoveView}s.
 *
 * Lifecycle (one renderer instance per style, made the first time the fight menu opens in that style, then kept):
 * `create` once → for each opening `open` → `setMoves` → `setCursor` (again on each cursor move) → `setDetail` when a
 * choice over the menu changes the shown type / power → `toggleInfo` while the info key (C / Stats) is held →
 * `close`. When the setting "기술 창" changes, the old renderer is closed (it stays made, hidden) and the next opening
 * uses the new one.
 */

import type { Button } from "#enums/buttons";
import type { Command } from "#enums/command";
import type { MoveStyle } from "#enums/move-style";
import type { PokemonType } from "#enums/pokemon-type";
import type { Pokemon } from "#field/pokemon";
import type { BattleMessageUiHandler } from "#ui/battle-message-ui-handler";
import type { MoveView } from "#ui/move-window/move-view";
import type { MoveWindowStyleId } from "#ui/move-window/move-window-style-ids";
import type { UI } from "#ui/ui";

/** What a renderer gets once, when it is made */
export interface MoveWindowCreateContext {
  /** The UI root container (the classic look adds its objects straight to it, as in 1.2.0) */
  readonly ui: UI;
  /**
   * The fight menu's style layer: a style adds its objects here, hidden. It was made with the fight menu (UI setup),
   * so it sits below the windows opened over the menu (the style / held-item choices) although the style is made later
   */
  readonly layer: Phaser.GameObjects.Container;
  /** The battle message window, whose `movesWindowContainer` is the classic fight menu's two windows */
  readonly messageHandler: BattleMessageUiHandler;
}

/** What a renderer gets each time the fight menu opens */
export interface MoveWindowOpenState {
  /** The Pokemon choosing a move */
  readonly pokemon: Pokemon;
  /**
   * Its field index (0 = left; the second command of a double battle is 1, the third of a triple battle 2; the same
   * number as its BattlerIndex, PLAYER 0-2)
   */
  readonly fieldIndex: number;
  /** The command the menu is for (FIGHT, or TERA when the Pokemon terastallizes this turn) */
  readonly fromCommand: Command;
  /** `fromCommand === Command.TERA` (the classic window uses the Tera cursor then) */
  readonly tera: boolean;
  /** Whether this is a double (or larger) battle */
  readonly double: boolean;
  /** The views of the 4 slots (empty ones have `hasMove: false`) */
  readonly moves: readonly MoveView[];
  /** The slot the cursor starts on */
  readonly cursor: number;
  /** Whether effectiveness may be shown (Type Hints not off); each view's `effectiveness` is filled either way */
  readonly revealEffectiveness: boolean;
  /** The battle message window (to show or hide its `bg` / `movesWindowContainer`) */
  readonly messageHandler: BattleMessageUiHandler;
}

/**
 * A temporary change of the move info while a choice is open over the menu: the hovered 강공 / 중공 / 속공 changes the
 * power; the hovered held item (Natural Gift's berry, Fling's item) the type and power. Leaving a field out keeps the
 * view's own value.
 */
export interface MoveDetailOverride {
  /** The power to show (style and item counted; -1 = none, shown as "---") */
  readonly power?: number | undefined;
  /** The type to show (Natural Gift's berry) */
  readonly type?: PokemonType | undefined;
  /** The hovered style, when the style choice is open */
  readonly moveStyle?: MoveStyle | undefined;
  /** The hovered held item's key (`getHeldItemKey`), when the item choice is open */
  readonly heldItemKey?: string | undefined;
}

/** One look of the fight menu */
export interface MoveWindowRenderer {
  /** The style this renderer draws */
  readonly styleId: MoveWindowStyleId;

  /**
   * Whether the foes' info boxes show the effectiveness flyout ("2×") for the move under the cursor, as the classic
   * window does (Type Hints still decides); default `true`. A style that shows effectiveness itself may say `false`.
   */
  readonly showsFoeEffectivenessFlyout?: boolean;

  /** Make the window's objects (hidden). Called once, the first time the menu opens in this style */
  create(context: MoveWindowCreateContext): void;

  /**
   * The menu opens: show the window (and set the message window's parts as this look needs them). The cursor and the
   * moves follow right after (`setMoves`, `setCursor`).
   */
  open(state: MoveWindowOpenState): void;

  /** Fill the move list (always 4 views; called on each opening) */
  setMoves(moves: readonly MoveView[], state: MoveWindowOpenState): void;

  /**
   * The cursor is on `cursor` (also on opening): move the cursor and show `view`'s details (`view.hasMove === false`
   * for an empty slot)
   */
  setCursor(cursor: number, view: MoveView, state: MoveWindowOpenState): void;

  /**
   * A choice over the menu (style / held item) changes what the details show for `view` (the slot under the cursor);
   * an override with no fields restores the view's own values
   */
  setDetail(view: MoveView, override: MoveDetailOverride): void;

  /**
   * The info key (C / Stats) is held (`visible`) or let go: the classic window hides the move names and the cursor and
   * lets its move info overlay (the description) show; another look may show its own detail instead
   */
  toggleInfo(visible: boolean): void;

  /** The menu closes: hide everything and drop the per-opening objects (the message window is restored by the handler) */
  close(): void;

  /** Destroy all objects (not used by the game today; for tests and a future style reload) */
  destroy(): void;

  /**
   * Optional: where the cursor goes from `cursor` on a direction button (`null` = stay); a 2x2 grid when left out
   * (the classic window's UP / DOWN / LEFT / RIGHT). Returning `cursor` itself means the style used the button in place
   * (e.g. the table's left / right change the row's 강공 / 중공 / 속공): the select sound plays and the cursor redraws.
   */
  navigate?(cursor: number, button: Button, moves: readonly MoveView[]): number | null;

  /**
   * Optional (local fork 2026-11-27, the table "표 목록": "고른 줄에서 ←→로 강공·중공·속공을 바꿈 → 스타일 팝업이 필요
   * 없음"): the 강공 / 중공 / 속공 the window itself already chose for `view`. When it returns a style, the usual style
   * choice is not shown and the move is chosen in that style, exactly as the choice would choose it (after a held-item
   * choice too); `undefined` = the choice opens as usual. Only asked for a usable move that takes a style while the
   * setting "기술 스타일 선택" is on.
   */
  chosenMoveStyle?(view: MoveView, state: MoveWindowOpenState): MoveStyle | undefined;

  /**
   * Optional (local fork 2026-11-27 review): set the style {@linkcode chosenMoveStyle} answers for `view`, as the
   * window's own keys would (the table's left / right), and redraw. The Dev Bridge uses it so that
   * `move <n> --style strong` chooses that style in a look without the style popup.
   * @returns Whether the slot takes a style now (else nothing changed)
   */
  setChosenMoveStyle?(view: MoveView, state: MoveWindowOpenState, style: MoveStyle): boolean;
}

/** One file under `styles/`: a style's id and its renderer */
export interface MoveWindowStyleDefinition {
  /** The style's id (the saved value of "기술 창") */
  readonly id: MoveWindowStyleId;
  /** Makes the style's renderer (called once, the first time the menu opens in this style) */
  readonly createRenderer: () => MoveWindowRenderer;
}
