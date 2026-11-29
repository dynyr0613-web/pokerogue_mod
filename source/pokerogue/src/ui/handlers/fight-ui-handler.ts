import type { InfoToggle } from "#app/battle-scene";
import { globalScene } from "#app/global-scene";
import { settings } from "#app/global-settings-manager";
import { BattleType } from "#enums/battle-type";
import { Button } from "#enums/buttons";
import { Command } from "#enums/command";
import type { MoveId } from "#enums/move-id";
import { MoveStyle } from "#enums/move-style";
import { MoveUseMode } from "#enums/move-use-mode";
import type { PokemonType } from "#enums/pokemon-type";
import { UiMode } from "#enums/ui-mode";
import type { EnemyPokemon, Pokemon } from "#field/pokemon";
import type { PokemonHeldItemModifier } from "#modifiers/modifier";
// Local fork (2026-11-20): held-item moves (1.2.0 D5)
import {
  getFlingEntry,
  getHeldItemChoiceLabel,
  getHeldItemChoicePower,
  getHeldItemKey,
  getHeldItemMoveKind,
  getHeldItemMoveOptions,
  getNaturalGiftEntry,
  type HeldItemMoveKind,
} from "#moves/held-item-moves";
// Local fork (2026-11-20): S1 move styles
import {
  getMoveStylePowerMultiplier,
  isMoveStyleOffered,
  MOVE_STYLE_DEFAULT,
  MOVE_STYLE_MENU_ORDER,
} from "#moves/move-style";
import { getMoveTargets } from "#moves/move-utils";
import type { PokemonMove } from "#moves/pokemon-move";
import type { CommandPhase } from "#phases/command-phase";
import type { OptionSelectItem } from "#types/ui-types";
import { MoveInfoOverlay } from "#ui/move-info-overlay";
// Local fork (2026-11-27): move window styles (the look is drawn by the style chosen in "기술 창": 표 목록 / 클래식)
import { type DefaultMoveWindowRenderer, FIGHT_MOVES_CONTAINER_NAME } from "#ui/move-window/default-move-window";
// Local fork (2026-11-27): 기술 정보 카드 (candidate D, for both looks)
import { isMoveDetailCardEnabled, MoveDetailCard } from "#ui/move-window/move-detail-card";
import {
  buildMoveView,
  buildMoveViews,
  getMoveHintColor,
  isEffectivenessRevealed,
  isTeraCommand,
  type MoveView,
  type MoveViewOptions,
} from "#ui/move-window/move-view";
import type { MoveDetailOverride, MoveWindowOpenState, MoveWindowRenderer } from "#ui/move-window/move-window-renderer";
import { type MoveWindowStyleId, resolveMoveWindowStyleId } from "#ui/move-window/move-window-style-ids";
import { MOVE_WINDOW_STYLES } from "#ui/move-window/styles/index";
import { UiHandler } from "#ui/ui-handler";
import i18next from "i18next";

/** Local fork (2026-11-20): S1 move styles. The label of each style in the style choice (fight-ui-handler.json) */
const MOVE_STYLE_LABEL_KEYS: Readonly<Record<MoveStyle, string>> = Object.freeze({
  [MoveStyle.STRONG]: "fightUiHandler:moveStyleStrong",
  [MoveStyle.NORMAL]: "fightUiHandler:moveStyleNormal",
  [MoveStyle.AGILE]: "fightUiHandler:moveStyleAgile",
});

/**
 * Local fork (2026-11-27): move window styles. The classic window's cursor moves on its 2x2 grid (as in 1.2.0): up /
 * down between the rows, left / right between the columns; `null` = it stays
 */
export function moveWindowGridNavigate(cursor: number, button: Button): number | null {
  switch (button) {
    case Button.UP:
      return cursor >= 2 ? cursor - 2 : null;
    case Button.DOWN:
      return cursor < 2 ? cursor + 2 : null;
    case Button.LEFT:
      return cursor % 2 === 1 ? cursor - 1 : null;
    case Button.RIGHT:
      return cursor % 2 === 0 ? cursor + 1 : null;
    default:
      return null;
  }
}

/**
 * The fight menu: input, cursor, the 강공 / 중공 / 속공 and held-item choices, and the command.
 *
 * Local fork (2026-11-27): move window styles (the user, 11-27: "지금 기술 ui가 너무 단순 텍스트"; decision: "C+D에
 * 2.0.0 포켓로그:오버클럭"). The look is drawn by a {@linkcode MoveWindowRenderer} of the style chosen in the display
 * setting "기술 창" (`styles/index.ts`), from {@linkcode MoveView}s built when the menu opens: the table ("표 목록", the
 * standard look) or the 1.2.0 window ("클래식"). Holding the info key opens the move info card while the setting "기술
 * 정보 카드" is on (the default), on both looks.
 */
export class FightUiHandler extends UiHandler implements InfoToggle {
  public static readonly MOVES_CONTAINER_NAME = FIGHT_MOVES_CONTAINER_NAME;

  protected fieldIndex = 0;
  protected fromCommand: Command = Command.FIGHT;
  protected cursor2 = 0;
  /**
   * Local fork (2026-11-27, 2.0.0 merge): the third field slot's remembered cursor (a triple battle; it shared
   * {@linkcode cursor2} with the second slot, so the second Pokemon's last move opened for the third)
   */
  protected cursor3 = 0;
  /**
   * Local fork (2026-11-20): held-item moves. Which small choice over the fight menu is open: the held item (Trick,
   * Switcheroo, Fling, Natural Gift) or the S1 style; `null` when none (the Dev Bridge reads it)
   */
  public openChoice: "heldItem" | "moveStyle" | null = null;
  /** Local fork (2026-11-20): held-item moves. The keys of the items the last item choice listed, in order */
  public heldItemChoiceKeys: readonly string[] = [];

  /** Local fork (2026-11-27): move window styles. The layer the table and the card draw in (made with the menu) */
  private styleLayer: Phaser.GameObjects.Container;
  /** Local fork (2026-11-27): move window styles. The renderers made so far, by style (each made once, then kept) */
  private readonly renderers = new Map<MoveWindowStyleId, MoveWindowRenderer>();
  /** Local fork (2026-11-27): move window styles. The renderer of the current (or last) opening */
  private activeRenderer: MoveWindowRenderer;
  /** Local fork (2026-11-27): move window styles. What the current opening shows (`null` while closed) */
  private openState: MoveWindowOpenState | null = null;
  /** Local fork (2026-11-27): 기술 정보 카드. The card (made the first time it is needed, in the style layer) */
  private detailCard: MoveDetailCard | null = null;
  /** Local fork (2026-11-27): 기술 정보 카드. The last choice's type / power over the menu (the card shows it too) */
  private detailOverride: MoveDetailOverride = {};
  /** Local fork (2026-11-27): 기술 정보 카드. Whether the info key is held with the card on (an empty slot hides it) */
  private detailCardHeld = false;

  setup() {
    const ui = this.getUi();

    // Local fork (2026-11-27): move window styles. The classic look is made now, as in 1.2.0 (same objects, same order
    // in the UI); the layer for the table and the card comes right after it
    this.activeRenderer = this.makeRenderer("classic");
    this.styleLayer = globalScene.add.container(0, 0).setName("move-window-styles");
    ui.add(this.styleLayer);

    // register the handler to receive toggle events (the classic look's move info overlay registered itself first)
    globalScene.addInfoToggle(this);
  }

  /** Local fork (2026-11-27): move window styles. Make (once) and return the renderer of `styleId` */
  private makeRenderer(styleId: MoveWindowStyleId): MoveWindowRenderer {
    let renderer = this.renderers.get(styleId);
    if (renderer == null) {
      renderer = MOVE_WINDOW_STYLES[styleId].createRenderer();
      renderer.create({
        ui: this.getUi(),
        layer: this.styleLayer ?? this.getUi(),
        messageHandler: this.getUi().getMessageHandler(),
      });
      this.renderers.set(styleId, renderer);
    }
    return renderer;
  }

  /**
   * Local fork (2026-11-27): move window styles. The renderer drawing the menu now (the classic one before the first
   * opening); tests and the Dev Bridge read the look's objects through it
   */
  public get renderer(): MoveWindowRenderer {
    return this.activeRenderer;
  }

  /** Local fork (2026-11-27): move window styles. The style of the current (or last) opening */
  public get styleId(): MoveWindowStyleId {
    return this.activeRenderer.styleId;
  }

  /** Local fork (2026-11-27): move window styles. The views of the current opening (empty while closed) */
  public get moveViews(): readonly MoveView[] {
    return this.openState?.moves ?? [];
  }

  // Local fork (2026-11-27): move window styles. The classic look's objects, as they were read before the split (the
  // Dev Bridge's look and older tests); `undefined` for a style that has no such object
  get movesContainer(): Phaser.GameObjects.Container | undefined {
    return this.legacyObjects().movesContainer;
  }
  get typeIcon(): Phaser.GameObjects.Sprite | undefined {
    return this.legacyObjects().typeIcon;
  }
  get moveCategoryIcon(): Phaser.GameObjects.Sprite | undefined {
    return this.legacyObjects().moveCategoryIcon;
  }
  get ppText(): Phaser.GameObjects.Text | undefined {
    return this.legacyObjects().ppText;
  }
  get powerText(): Phaser.GameObjects.Text | undefined {
    return this.legacyObjects().powerText;
  }
  get accuracyText(): Phaser.GameObjects.Text | undefined {
    return this.legacyObjects().accuracyText;
  }
  get moveInfoOverlay(): DefaultMoveWindowRenderer["moveInfoOverlay"] | undefined {
    return this.legacyObjects().moveInfoOverlay;
  }
  get cursorObj(): Phaser.GameObjects.Image | null | undefined {
    return this.legacyObjects().cursorObj;
  }

  /** The current renderer's objects named like the classic look's (the table exposes some of the same names) */
  private legacyObjects(): Partial<DefaultMoveWindowRenderer> {
    return (this.activeRenderer ?? {}) as Partial<DefaultMoveWindowRenderer>;
  }

  override show(args: [number?, Command?]): boolean {
    super.show(args);

    this.fieldIndex = args[0] ?? 0;
    this.fromCommand = args[1] ?? Command.FIGHT;

    const messageHandler = this.getUi().getMessageHandler();
    messageHandler.bg.setVisible(false);
    messageHandler.commandWindow.setVisible(false);
    const pokemon = (globalScene.phaseManager.getCurrentPhase() as CommandPhase).getPokemon();

    // Local fork (2026-11-27): move window styles. The style chosen in "기술 창" (any saved value but "classic" is the
    // table); a change of the setting shows from the next opening
    const styleId = resolveMoveWindowStyleId(settings.display.moveWindowStyle);
    if (this.activeRenderer.styleId !== styleId) {
      this.activeRenderer.close();
      try {
        this.activeRenderer = this.makeRenderer(styleId);
      } catch (e) {
        // A style that cannot be made must not lock the battle: the classic look takes over
        console.error(`Move window style ${styleId} failed to load; using the classic look`, e);
        this.activeRenderer = this.makeRenderer("classic");
      }
    }
    const moves = buildMoveViews(pokemon, this.getMoveViewOptions());
    let cursor = pokemon.summonData.turnCount <= 1 ? 0 : this.getCursor();
    // Local fork (2026-11-27 review): a remembered cursor on a slot that is empty now (the moveset shrank, e.g. Transform
    // into a Pokemon with two moves) goes to the last move, so the table (whose cursor skips empty rows) never starts on
    // one; the classic look keeps 1.2.0's behaviour (its 2x2 grid always gets off an empty slot)
    if (this.activeRenderer.styleId !== "classic" && moves[cursor]?.hasMove === false) {
      let last = 0;
      moves.forEach((v, i) => {
        if (v.hasMove) {
          last = i;
        }
      });
      cursor = last;
    }
    this.openState = {
      pokemon,
      fieldIndex: this.fieldIndex,
      fromCommand: this.fromCommand,
      tera: isTeraCommand(this.fromCommand),
      double: !!globalScene.currentBattle?.double,
      moves,
      cursor,
      revealEffectiveness: isEffectivenessRevealed(),
      messageHandler,
    };
    this.activeRenderer.open(this.openState);
    this.activeRenderer.setMoves(this.openState.moves, this.openState);
    this.setCursor(cursor);
    this.toggleInfo(false); // in case cancel was pressed while info toggle is active
    this.active = true;
    return true;
  }

  /**
   * Process the player inputting the selected {@linkcode Button}.
   * @param button - The {@linkcode Button} being pressed
   * @returns Whether the input was successful (ie did anything).
   */
  processInput(button: Button): boolean {
    const ui = this.getUi();
    let success = false;
    const cursor = this.getCursor();

    switch (button) {
      case Button.ACTION:
        // Local fork (2026-11-20): held-item moves. Trick / Switcheroo / Fling / Natural Gift ask for the held item
        // first (then the style, for Fling and Natural Gift)
        if (this.tryShowHeldItemChoice(cursor)) {
          success = true;
          break;
        }
        // Local fork (2026-11-20): S1 move styles. A damaging move asks 강공 / 중공 / 속공 before it is chosen
        if (this.tryShowMoveStyleChoice(cursor)) {
          success = true;
          break;
        }
        if (
          (globalScene.phaseManager.getCurrentPhase() as CommandPhase).handleCommand(
            this.fromCommand,
            cursor,
            MoveUseMode.NORMAL,
          )
        ) {
          success = true;
        } else {
          ui.playError();
        }
        break;
      case Button.CANCEL: {
        // Cannot back out of fight menu if skipToFightInput is enabled
        const { battleType, mysteryEncounter } = globalScene.currentBattle;
        if (battleType !== BattleType.MYSTERY_ENCOUNTER || !mysteryEncounter?.skipToFightInput) {
          ui.setMode(UiMode.COMMAND, this.fieldIndex);
          success = true;
        }
        break;
      }
      case Button.UP:
      case Button.DOWN:
      case Button.LEFT:
      case Button.RIGHT:
        success = this.moveCursor(cursor, button);
        break;
    }

    if (success) {
      ui.playSelect();
    }

    return success;
  }

  /**
   * Local fork (2026-11-27): move window styles. Move the cursor from `cursor` for a direction button: on the classic
   * 2x2 grid, or as the style lays the moves out (the table: one column)
   * @returns Whether the cursor moved
   */
  private moveCursor(cursor: number, button: Button): boolean {
    const next = this.activeRenderer.navigate
      ? this.activeRenderer.navigate(cursor, button, this.moveViews)
      : moveWindowGridNavigate(cursor, button);
    // Local fork (2026-11-27): the table. The same cursor back = the style used the button in place (its left / right
    // change the row's 강공 / 중공 / 속공): it redraws and counts as done (the select sound)
    return next != null && (this.setCursor(next) || next === cursor);
  }

  /**
   * Local fork (2026-11-20): S1 move styles (the user: "기술 선택 후 강공(위력 1.5배 ... 선공기일 경우 우선도 -1에 위력
   * 2배), 중공(그대로), 속공(위력 0.8배, 우선도 +1)"). For a usable move that takes a style (`isMoveStyleOffered`), and
   * while the setting "기술 스타일 선택" is on, show the small choice 강공 / 중공 / 속공 / 취소 over the fight menu, the
   * cursor on 중공. The highlighted style's power shows in the move info; a style chooses the move in it, 취소 (or
   * cancel) goes back to the move list.
   * @param cursor - The chosen move slot
   * @param heldItemKey - Local fork (2026-11-20): held-item moves. The held item already chosen for this move (Fling,
   *   Natural Gift): it goes into the command with the style, its power shows, and cancel goes back to the item choice
   * @returns Whether the choice was shown (else the move is chosen as before)
   */
  private tryShowMoveStyleChoice(cursor: number, heldItemKey?: string): boolean {
    if (!settings.general.moveStyleChoice) {
      return false;
    }
    const phase = globalScene.phaseManager.getCurrentPhase() as CommandPhase;
    const pokemon = phase.getPokemon();
    const slot = pokemon.getMoveset()[cursor];
    // An unusable move goes the usual way (its message, or Struggle)
    if (slot == null || !pokemon.trySelectMove(cursor)[0] || !isMoveStyleOffered(pokemon, slot)) {
      return false;
    }
    // Local fork (2026-11-20): held-item moves. Fling / Natural Gift have the chosen item's power
    const basePower = heldItemKey == null ? undefined : getHeldItemChoicePower(pokemon, slot.moveId, heldItemKey);
    // Local fork (2026-11-27 review): and Natural Gift the chosen berry's type, kept while the style is chosen (left out,
    // the table's row, its effectiveness and the card went back to the type of the berry the rule would pick)
    const itemType = heldItemKey == null ? undefined : getHeldItemChoiceType(pokemon, slot.moveId, heldItemKey);

    const ui = this.getUi();
    const fromCommand = this.fromCommand;
    // Local fork (2026-11-27): the table "표 목록" ("고른 줄에서 ←→로 강공·중공·속공을 바꿈 → 스타일 팝업이 필요 없음").
    // A look that chose the style on the window itself skips the choice: the move is chosen as the choice would
    const view = this.moveViews[cursor];
    const chosen =
      view == null || this.openState == null ? undefined : this.activeRenderer.chosenMoveStyle?.(view, this.openState);
    if (chosen != null) {
      this.openChoice = null;
      if (!phase.handleCommand(fromCommand, cursor, MoveUseMode.NORMAL, undefined, chosen, heldItemKey)) {
        ui.playError();
      }
      return true;
    }
    const options: OptionSelectItem[] = MOVE_STYLE_MENU_ORDER.map(style => ({
      label: i18next.t(MOVE_STYLE_LABEL_KEYS[style]),
      handler: () => {
        this.openChoice = null;
        ui.revertMode();
        if (!phase.handleCommand(fromCommand, cursor, MoveUseMode.NORMAL, undefined, style, heldItemKey)) {
          ui.playError();
        }
        return true;
      },
      onHover: () => this.showMoveStylePower(slot, style, basePower, heldItemKey, itemType),
    }));
    options.push({
      label: i18next.t("menu:cancel"),
      // Local fork (2026-11-20): held-item moves. After an item choice, cancel goes back to it (one step back); the
      // menu stays open for that, since this handler opens it again itself
      keepOpen: heldItemKey != null,
      handler: () => {
        this.openChoice = null;
        ui.revertMode();
        if (heldItemKey == null || !this.tryShowHeldItemChoice(cursor, heldItemKey)) {
          // Local fork (2026-11-27 verify): back to the move's own numbers (no style kept: the table's ← → chose nothing
          // more after a 중공 left here; the classic look shows the same power as before)
          this.showDetail(slot, {});
        }
        return true;
      },
      onHover: () => this.showMoveStylePower(slot, MoveStyle.NORMAL, basePower, heldItemKey, itemType),
    });

    this.openChoice = "moveStyle";
    ui.setOverlayMode(UiMode.OPTION_SELECT, {
      options,
      initialCursor: MOVE_STYLE_MENU_ORDER.indexOf(MOVE_STYLE_DEFAULT),
      // The option menus' usual 48 plus 2 px (the user, 11-20: "Hp는 가려도 괜찮고 ... 원래 위치에서 한두픽셀만 올리죠")
      yOffset: 50,
    });
    return true;
  }

  /**
   * Local fork (2026-11-20): S1 move styles. Show `slot`'s power in `style` in the move info
   * @param basePower - Local fork (2026-11-20): held-item moves. The power before the style (Fling / Natural Gift with
   *   the chosen item); the move's own power when left out
   * @param heldItemKey - Local fork (2026-11-27): move window styles. The chosen held item (for the style's detail)
   * @param type - Local fork (2026-11-27 review): the type with the chosen item (Natural Gift's berry); the move's own
   *   when left out
   */
  private showMoveStylePower(
    slot: PokemonMove,
    style: MoveStyle,
    basePower?: number,
    heldItemKey?: string,
    type?: PokemonType,
  ): void {
    const move = slot.getMove();
    const power = basePower ?? move.power;
    // Local fork (2026-11-27): move window styles. The look shows it (classic: the info box's power)
    this.showDetail(slot, {
      power: power >= 0 ? Math.floor(power * getMoveStylePowerMultiplier(style, move)) : -1,
      type,
      moveStyle: style,
      heldItemKey,
    });
  }

  /**
   * Local fork (2026-11-20): held-item moves (1.2.0 D5; the user: "자연의은혜(나무열매 선택, 위력과 타입 표시 ...),
   * 트릭/바꿔치기(주는 템은 선택 ...), 내던지기(도구 선택)"). For a usable Trick / Switcheroo / Fling / Natural Gift
   * slot whose user holds an item it can use, list those items over the fight menu (with their icons; Fling lines show
   * the power, Natural Gift lines the type and power, which the move info also shows for the highlighted line), then
   * 취소. An item goes on to the S1 style choice when the move takes one (Fling, Natural Gift), else chooses the move;
   * 취소 (or cancel) goes back to the move list. Trick with nothing to give is chosen at once (it only takes).
   * @param cursor - The chosen move slot
   * @param initialKey - The item the cursor starts on (coming back from the style choice)
   * @returns Whether the choice was shown
   */
  private tryShowHeldItemChoice(cursor: number, initialKey?: string): boolean {
    const phase = globalScene.phaseManager.getCurrentPhase() as CommandPhase;
    const pokemon = phase.getPokemon();
    const slot = pokemon.getMoveset()[cursor];
    const kind = slot == null ? undefined : getHeldItemMoveKind(slot.moveId);
    // An unusable move goes the usual way (its message, or Struggle); a Z / Max slot has no item to choose
    if (slot == null || kind == null || slot.transform != null || !pokemon.trySelectMove(cursor)[0]) {
      return false;
    }
    // In a single battle the target is known, so Trick lists only what it can take
    const targets = getMoveTargets(pokemon, slot.getMove()).targets;
    const target = targets.length === 1 ? globalScene.getField()[targets[0]] : undefined;
    const items = getHeldItemMoveOptions(pokemon, slot.moveId, target?.isActive(true) ? target : undefined);
    if (items.length === 0) {
      return false;
    }

    const ui = this.getUi();
    const fromCommand = this.fromCommand;
    const options: OptionSelectItem[] = items.map(item => {
      const key = getHeldItemKey(item);
      return {
        label: getHeldItemChoiceLabel(item, kind),
        iconsConfig: [{ name: "items", frame: item.getIconFrame(), scale: 0.5 }],
        // The handler may open the style choice in this same menu, so the menu must not close itself afterwards
        keepOpen: true,
        handler: () => {
          this.openChoice = null;
          ui.revertMode();
          if (!this.tryShowMoveStyleChoice(cursor, key)) {
            this.showHeldItemMoveInfo(slot, kind);
            if (!phase.handleCommand(fromCommand, cursor, MoveUseMode.NORMAL, undefined, undefined, key)) {
              ui.playError();
            }
          }
          return true;
        },
        onHover: () => this.showHeldItemMoveInfo(slot, kind, item),
      };
    });
    options.push({
      label: i18next.t("menu:cancel"),
      handler: () => {
        this.openChoice = null;
        ui.revertMode();
        this.showHeldItemMoveInfo(slot, kind);
        return true;
      },
      onHover: () => this.showHeldItemMoveInfo(slot, kind),
    });

    const initial = initialKey == null ? 0 : items.findIndex(i => getHeldItemKey(i) === initialKey);
    this.openChoice = "heldItem";
    this.heldItemChoiceKeys = items.map(i => getHeldItemKey(i));
    ui.setOverlayMode(UiMode.OPTION_SELECT, {
      options,
      initialCursor: Math.max(initial, 0),
      maxOptions: 6,
      yOffset: 50, // where the S1 style choice opens
    });
    return true;
  }

  /**
   * Local fork (2026-11-20): held-item moves. Show in the move info the type and power `slot`'s move has with `item`
   * (Natural Gift: the berry's type and power; Fling: the item's power); the move's own without an item
   */
  private showHeldItemMoveInfo(slot: PokemonMove, kind: HeldItemMoveKind, item?: PokemonHeldItemModifier): void {
    const move = slot.getMove();
    const pokemon = (globalScene.phaseManager.getCurrentPhase() as CommandPhase).getPokemon();
    let type = pokemon.getMoveType(move);
    let power = move.power;
    if (item != null && kind === "berry") {
      const entry = getNaturalGiftEntry(item);
      type = entry?.type ?? type;
      power = entry?.power ?? power;
    } else if (item != null && kind === "throw") {
      power = getFlingEntry(item).power;
    }
    // Local fork (2026-11-27): move window styles. The look shows it (classic: the info box's type and power)
    this.showDetail(slot, { type, power, heldItemKey: item == null ? undefined : getHeldItemKey(item) });
  }

  /**
   * Local fork (2026-11-27): move window styles. Hand a choice's type / power for `slot` to the look (the view of the
   * slot under the cursor; rebuilt when the menu is not open, e.g. a test calling this directly)
   */
  private showDetail(slot: PokemonMove, override: MoveDetailOverride): void {
    let view = this.moveViews.find(v => v.slot === slot);
    if (view == null) {
      const pokemon = (globalScene.phaseManager.getCurrentPhase() as CommandPhase).getPokemon();
      const index = pokemon.getMoveset().indexOf(slot);
      view = buildMoveView(pokemon, index >= 0 ? index : this.getCursor(), { fromCommand: this.fromCommand });
    }
    this.activeRenderer.setDetail(view, override);
    // Local fork (2026-11-27): 기술 정보 카드. The card shows the hovered choice too (e.g. 강공's power)
    this.detailOverride = override;
    if (this.detailCardHeld) {
      this.showDetailCard();
    }
  }

  /**
   * Adjust the visibility of move names and the cursor icon when the info overlay is toggled
   * @param visible - The visibility of the info overlay; the move names and cursor's visibility will be set to the opposite
   */
  toggleInfo(visible: boolean): void {
    // Local fork (2026-11-27): 기술 정보 카드 (the user, 11-27: "C를 누르면 설명이 기술 이름을 덮습니다"). With the card
    // on (the setting "기술 정보 카드", on by default), holding the info key opens the card above the menu and the names
    // stay; letting go closes it. With it off, the look does it itself (classic: the description box, as in 1.2.0)
    this.detailCardHeld = visible && this.openState != null && isMoveDetailCardEnabled();
    if (this.detailCardHeld) {
      this.showDetailCard();
      return;
    }
    this.detailCard?.hide();
    // Local fork (2026-11-27): move window styles. The look does it (classic: as in 1.2.0)
    this.activeRenderer.toggleInfo(visible);
  }

  /** Local fork (2026-11-27): 기술 정보 카드. The card (`null` until first needed); tests and the Dev Bridge read it */
  public get moveDetailCard(): MoveDetailCard | null {
    return this.detailCard;
  }

  /**
   * Local fork (2026-11-27): 기술 정보 카드. Open (or refresh) the card for the slot under the cursor, with the choice
   * hovered over the menu (강공 / 속공, a held item); an empty slot closes it
   */
  private showDetailCard(): void {
    const state = this.openState;
    const view = state?.moves[this.getCursor()];
    if (state == null || view == null) {
      this.detailCard?.hide();
      return;
    }
    if (this.detailCard == null) {
      this.detailCard = new MoveDetailCard();
      this.styleLayer.add(this.detailCard.container);
    }
    // Above the table (which may be made later than the card)
    this.styleLayer.bringToTop(this.detailCard.container);
    this.muteMoveInfoOverlays();
    this.detailCard.show(view, state, this.getDetailCardOverride(view, state));
  }

  /**
   * Local fork (2026-11-27 review): what the card shows over the move's own numbers: the choice hovered over the menu
   * (강공 / 속공 in the style popup, a held item), or else the style the look itself chose for the slot (the table's
   * left / right: it chooses without the popup, and the card showed 중공's power and priority beside the window's 강공
   * ones), applied to the hovered item's power when there is one
   */
  private getDetailCardOverride(view: MoveView, state: MoveWindowOpenState): MoveDetailOverride {
    const override = this.detailOverride;
    if (override.moveStyle != null || view.move == null || !view.styleOffered || !settings.general.moveStyleChoice) {
      return override;
    }
    const style = this.activeRenderer.chosenMoveStyle?.(view, state);
    if (style == null) {
      return override;
    }
    const basePower = override.power ?? view.power;
    return {
      ...override,
      moveStyle: style,
      power: basePower >= 0 ? Math.floor(basePower * getMoveStylePowerMultiplier(style, view.move)) : basePower,
    };
  }

  /**
   * Local fork (2026-11-27): 기술 정보 카드. With the card on, the look's move info overlay (the description box that
   * covers the names) must not answer the info key: it is an info toggle of its own, active once it shows a move, so it
   * is made inactive (it becomes active again the next time the look shows a move with the card off). Only the
   * overlays of the fight menu are touched: the classic look's and the table's (made in the style layer)
   */
  private muteMoveInfoOverlays(): void {
    const overlays = new Set<MoveInfoOverlay>();
    if (this.moveInfoOverlay instanceof MoveInfoOverlay) {
      overlays.add(this.moveInfoOverlay);
    }
    for (const toggle of globalScene.getInfoToggles(true)) {
      if (toggle instanceof MoveInfoOverlay && this.isInStyleLayer(toggle)) {
        overlays.add(toggle);
      }
    }
    for (const overlay of overlays) {
      overlay.active = false;
      overlay.setVisible(false);
    }
  }

  /** Local fork (2026-11-27): 기술 정보 카드. Whether `obj` is drawn in the style layer (the table's object) */
  private isInStyleLayer(obj: Phaser.GameObjects.GameObject): boolean {
    for (let parent = obj.parentContainer; parent != null; parent = parent.parentContainer) {
      if (parent === this.styleLayer) {
        return true;
      }
    }
    return false;
  }

  isActive(): boolean {
    return this.active;
  }

  getCursor(): number {
    // Local fork (2026-11-27, 2.0.0 merge): one remembered cursor per player field slot (three in a triple battle)
    if (!this.fieldIndex) {
      return this.cursor;
    }
    return this.fieldIndex === 1 ? this.cursor2 : this.cursor3;
  }

  setCursor(cursor: number): boolean {
    const changed = this.getCursor() !== cursor;
    if (changed) {
      if (!this.fieldIndex) {
        this.cursor = cursor;
      } else if (this.fieldIndex === 1) {
        this.cursor2 = cursor;
      } else {
        this.cursor3 = cursor;
      }
    }

    // Local fork (2026-11-27): move window styles. The look moves its cursor and shows the move's details; the foes'
    // info boxes show the effectiveness (Type Hints) as before
    const state = this.getOpenState();
    const view = state.moves[cursor] ?? buildMoveViews(state.pokemon)[cursor];
    if (view == null) {
      return changed;
    }
    this.activeRenderer.setCursor(cursor, view, state);
    // Local fork (2026-11-27): 기술 정보 카드. A cursor move drops the last choice's power / type; the card (while the
    // info key is held) follows the cursor, and the look's description box stays out of the info key
    this.detailOverride = {};
    if (isMoveDetailCardEnabled()) {
      this.muteMoveInfoOverlays();
      if (this.detailCardHeld) {
        this.showDetailCard();
      }
    }
    if (view.hasMove && this.activeRenderer.showsFoeEffectivenessFlyout !== false) {
      for (const { target, text } of view.effectiveness) {
        (target as EnemyPokemon).updateEffectiveness(text);
      }
    }

    return changed;
  }

  /**
   * Local fork (2026-11-27 review): how the views are built. For a Tera command, the table rates Tera Blast as the
   * Tera type it will have (type and effectiveness together: the table and the card showed the Tera type beside the old
   * type's 0×); the classic look keeps 1.2.0's pre-Tera view
   */
  private getMoveViewOptions(): MoveViewOptions {
    return {
      fromCommand: this.fromCommand,
      teraPreview: isTeraCommand(this.fromCommand) && this.activeRenderer.styleId !== "classic",
    };
  }

  /**
   * Local fork (2026-11-27): move window styles. The current opening's state; built from the phase's Pokemon when the
   * cursor is set before the menu opened (as `setCursor` could be before)
   */
  private getOpenState(): MoveWindowOpenState {
    if (this.openState != null) {
      return this.openState;
    }
    const pokemon = (globalScene.phaseManager.getCurrentPhase() as CommandPhase).getPokemon();
    return {
      pokemon,
      fieldIndex: this.fieldIndex,
      fromCommand: this.fromCommand,
      tera: isTeraCommand(this.fromCommand),
      double: !!globalScene.currentBattle?.double,
      moves: buildMoveViews(pokemon, this.getMoveViewOptions()),
      cursor: this.getCursor(),
      revealEffectiveness: isEffectivenessRevealed(),
      messageHandler: this.getUi().getMessageHandler(),
    };
  }

  /**
   * Returns a specific move's color based on its type effectiveness against opponents
   * If there are multiple opponents, the highest effectiveness' color is returned
   * (Local fork (2026-11-27): the rule now lives in `move-view.ts`; the touch controls call this)
   * @returns A color or undefined if the default color should be used
   */
  public getMoveColor(pokemon: Pokemon, pokemonMove: PokemonMove): string | undefined {
    return getMoveHintColor(pokemon, pokemonMove);
  }

  clear() {
    super.clear();
    const messageHandler = this.getUi().getMessageHandler();
    // Local fork (2026-11-27): move window styles. The look hides itself; the foes' effectiveness boxes as before. The
    // foes are the ones of the Pokemon the menu was opened for: a menu left open when the phase moved on (e.g. to the
    // title) closes without asking the new phase for a Pokemon it does not have
    this.activeRenderer.close();
    // Local fork (2026-11-27): 기술 정보 카드. The card closes with the menu (e.g. on to the target choice)
    this.detailCard?.hide();
    this.detailOverride = {};
    this.detailCardHeld = false;
    const phase = globalScene.phaseManager.getCurrentPhase();
    const pokemon = this.openState?.pokemon ?? (phase?.is("CommandPhase") ? phase.getPokemon() : undefined);
    this.openState = null;
    for (const opponent of pokemon?.getOpponents() ?? []) {
      (opponent as EnemyPokemon).updateEffectiveness();
    }
    messageHandler.bg.setVisible(true);
    this.active = false;
  }
}

/**
 * Local fork (2026-11-27 review): the type `moveId` has with the held item of `key` among `pokemon`'s items: Natural
 * Gift's berry type (the type it is used with), else `undefined` (Fling keeps its own type, a berry thrown too)
 */
function getHeldItemChoiceType(pokemon: Pokemon, moveId: MoveId, key: string): PokemonType | undefined {
  if (getHeldItemMoveKind(moveId) !== "berry") {
    return;
  }
  const item = pokemon.getHeldItems().find(i => getHeldItemKey(i) === key);
  return item == null ? undefined : getNaturalGiftEntry(item)?.type;
}
