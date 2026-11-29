// Local fork (2026-11-27 verify): the independent verifiers' findings on the move window candidates, kept for the
// looks that stayed in 2.0.0 (the table = C, the card = D, the 1.2.0 window "클래식"). One test (or more) per fixed
// finding:
// 1. After the style popup's 취소 (touch), the table's ← → chose a style the window and the card did not show (the
//    popup's 중공 stayed over the window as a choice)
// 2. Natural Gift's hovered berry changed the table's type tag and the card's badge, but not the effectiveness beside
//    them
// 3. The card listed two foes of one name the same ("맛보돈 1× 보통" twice)

import { settings } from "#app/global-settings-manager";
import { AbilityId } from "#enums/ability-id";
import { BattlerIndex } from "#enums/battler-index";
import { BerryType } from "#enums/berry-type";
import { Button } from "#enums/buttons";
import { Command } from "#enums/command";
import { MoveId } from "#enums/move-id";
import { MoveStyle } from "#enums/move-style";
import { SpeciesId } from "#enums/species-id";
import { TypeHints } from "#enums/type-hints";
import { UiMode } from "#enums/ui-mode";
import { BerryModifier } from "#modifiers/modifier";
import { GameManager } from "#test/framework/game-manager";
import type { FightUiHandler } from "#ui/fight-ui-handler";
import type { MoveDetailCard } from "#ui/move-window/move-detail-card";
import { TableMoveWindowRenderer } from "#ui/move-window/style-c/table-move-window";
import type { OptionSelectUiHandler } from "#ui/option-select-ui-handler";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

describe("UI - Move window candidates: verify fixes (2026-11-27)", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .ability(AbilityId.BALL_FETCH)
      .battleStyle("single")
      .startingLevel(50)
      .enemySpecies(SpeciesId.BLISSEY)
      .enemyLevel(50)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .moveset([MoveId.DRAGON_CLAW, MoveId.EARTHQUAKE, MoveId.SWORDS_DANCE, MoveId.SWIFT]);
    game.settings.typeHints(TypeHints.ON);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    settings.update("display", "moveWindowStyle", "classic");
    settings.update("display", "moveDetailCard", false);
    settings.update("general", "moveStyleChoice", false);
  });

  const fight = () => game.scene.ui.handlers[UiMode.FIGHT] as FightUiHandler;

  async function open(style: string, fieldIndex = 0, command: Command = Command.FIGHT): Promise<FightUiHandler> {
    settings.update("display", "moveWindowStyle", style);
    await game.scene.ui.setMode(UiMode.FIGHT, fieldIndex, command);
    expect(game.scene.ui.mode).toBe(UiMode.FIGHT);
    return fight();
  }

  /** Hold (or let go of) the info key as the input does: every active info toggle in order */
  function pressInfo(pressed: boolean): void {
    for (const toggle of game.scene.getInfoToggles(true)) {
      toggle.toggleInfo(pressed);
    }
  }

  function getCard(handler: FightUiHandler): MoveDetailCard {
    const card = handler.moveDetailCard;
    expect(card).not.toBeNull();
    return card!;
  }

  /** Open the style popup on `cursor` with touch input, then 취소 (cancel), and go back to the keyboard */
  async function cancelTouchStylePopup(h: FightUiHandler, cursor: number): Promise<void> {
    const input = game.scene.inputMethod;
    game.scene.inputMethod = "touch";
    try {
      h.setCursor(cursor);
      expect(h.processInput(Button.ACTION)).toBe(true);
      expect(game.scene.ui.mode).toBe(UiMode.OPTION_SELECT);
      expect(h.openChoice).toBe("moveStyle");
      game.scene.ui.getHandler<OptionSelectUiHandler>().processInput(Button.CANCEL);
      await vi.waitUntil(() => game.scene.ui.mode === UiMode.FIGHT);
    } finally {
      game.scene.inputMethod = input === "touch" ? "keyboard" : input;
    }
  }

  describe("1. after the style popup's 취소, the window's own style keys show what they choose", () => {
    it("the table: → after 취소 shows 속공 and its power in the row and on the card, and A chooses 속공", async () => {
      settings.update("general", "moveStyleChoice", true);
      settings.update("display", "moveDetailCard", true);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const h = await open("table");
      const r = h.renderer as TableMoveWindowRenderer;
      expect(r).toBeInstanceOf(TableMoveWindowRenderer);
      await cancelTouchStylePopup(h, 1); // 지진, 100
      expect(r.rowCells[1].moveStyle).toBe(MoveStyle.NORMAL);
      expect(r.rowCells[1].power).toBe("100");

      expect(h.processInput(Button.RIGHT)).toBe(true);
      expect(r.getChosenStyle(1)).toBe(MoveStyle.AGILE);
      expect(r.rowCells[1].moveStyle).toBe(MoveStyle.AGILE);
      expect(r.rowCells[1].power).toBe("80");
      pressInfo(true);
      expect(getCard(h).info?.powerText).toBe("80");
      expect(getCard(h).info?.priorityText).toBe("+1");
      pressInfo(false);

      expect(h.processInput(Button.ACTION)).toBe(true);
      expect(game.scene.ui.mode).not.toBe(UiMode.OPTION_SELECT);
      await game.phaseInterceptor.to("TurnStartPhase", false);
      const command = game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER];
      expect(command?.move?.move).toBe(MoveId.EARTHQUAKE);
      expect(command?.moveStyle).toBe(MoveStyle.AGILE);
    });

    it("the classic look shows the move's own power after 취소, as 1.2.0 did", async () => {
      settings.update("general", "moveStyleChoice", true);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const h = await open("classic");
      h.setCursor(1);
      h.processInput(Button.ACTION);
      expect(game.scene.ui.mode).toBe(UiMode.OPTION_SELECT);
      const options = game.scene.ui.getHandler<OptionSelectUiHandler>();
      options.setCursor(0); // 강공 hovered: 150
      expect(h.powerText?.text).toBe("150");
      options.processInput(Button.CANCEL);
      await vi.waitUntil(() => game.scene.ui.mode === UiMode.FIGHT);
      expect(h.powerText?.text).toBe("100");
    });
  });

  describe("2. Natural Gift: the hovered berry's effectiveness", () => {
    beforeEach(() => {
      game.override
        .enemySpecies(SpeciesId.UMBREON)
        .moveset([MoveId.NATURAL_GIFT, MoveId.PSYCHIC, MoveId.CLOSE_COMBAT])
        .startingHeldItems([
          { name: "BERRY", type: BerryType.SITRUS, count: 1 }, // 에스퍼 80: 0× against 블래키
          { name: "BERRY", type: BerryType.SALAC, count: 1 }, // 격투 100: 2× (the rule's pick)
        ]);
    });

    function hoverBerry(h: FightUiHandler, berry: BerryType): void {
      const player = game.field.getPlayerPokemon();
      const item = player.getHeldItems().find(i => i instanceof BerryModifier && i.berryType === berry);
      expect(item).toBeDefined();
      (h as any).showHeldItemMoveInfo(player.getMoveset()[0], "berry", item);
    }

    it("the table: the row's multiplier follows the hovered berry's type; the turn command is left as it was", async () => {
      await game.classicMode.startBattle(SpeciesId.LUCARIO);
      const h = await open("table");
      const r = h.renderer as TableMoveWindowRenderer;
      h.setCursor(0);
      const psychic = r.rowCells[1].effectiveness[0];
      const fighting = r.rowCells[2].effectiveness[0];
      expect(psychic).not.toBe(fighting);
      expect(r.rowCells[0].effectiveness[0]).toBe(fighting);

      hoverBerry(h, BerryType.SITRUS);
      expect(r.rowCells[0].typeFrame).toBe(r.rowCells[1].typeFrame);
      expect(r.rowCells[0].effectiveness[0]).toBe(psychic);
      expect(game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER]).toBeNull();

      hoverBerry(h, BerryType.SALAC);
      expect(r.rowCells[0].effectiveness[0]).toBe(fighting);
    });

    // Local fork (2026-11-27 review): after a berry was chosen, the style popup's 강공 / 중공 / 속공 kept its power but
    // not its type: the table's row and the card went back to the berry the rule picks (격투, 2×), while the command
    // went out with the chosen one (에스퍼, 0×)
    async function chooseBerryThenStyle(style: "table" | "classic"): Promise<void> {
      settings.update("general", "moveStyleChoice", true);
      settings.update("display", "moveDetailCard", true);
      await game.classicMode.startBattle(SpeciesId.LUCARIO);
      const h = await open(style);
      const input = game.scene.inputMethod;
      // the table asks with the style popup for touch input (the keyboard chooses on the row)
      game.scene.inputMethod = style === "table" ? "touch" : "keyboard";
      try {
        h.setCursor(0);
        expect(h.processInput(Button.ACTION)).toBe(true);
        expect(h.openChoice).toBe("heldItem");
        const items = game.scene.ui.getHandler<OptionSelectUiHandler>();
        items.setCursor(0); // 자뭉열매 (에스퍼 80)
        items.processInput(Button.ACTION);
        await vi.waitUntil(() => game.scene.ui.mode === UiMode.OPTION_SELECT && h.openChoice === "moveStyle");
        const styles = game.scene.ui.getHandler<OptionSelectUiHandler>();
        pressInfo(true);
        for (const [cursor, power] of [
          [0, "120"], // 강공
          [1, "80"], // 중공
          [2, "64"], // 속공
          [3, "80"], // 취소
        ] as const) {
          styles.setCursor(cursor);
          const card = getCard(h).info;
          expect(card?.typeKey, `${cursor}`).toBe("psychic");
          expect(card?.powerText, `${cursor}`).toBe(power);
          expect(
            card?.effectiveness.map(e => e.multiplier),
            `${cursor}`,
          ).toEqual([0]);
          if (h.renderer instanceof TableMoveWindowRenderer) {
            const r = h.renderer;
            expect(r.rowCells[0].typeFrame, `${cursor}`).toBe(r.rowCells[1].typeFrame); // 사이코키네시스: 에스퍼
            expect(r.rowCells[0].effectiveness[0], `${cursor}`).toBe(r.rowCells[1].effectiveness[0]);
            expect(r.rowCells[0].power, `${cursor}`).toBe(power);
          }
        }
        pressInfo(false);
        styles.setCursor(0);
        styles.processInput(Button.ACTION); // 강공
      } finally {
        game.scene.inputMethod = input;
      }
      await game.phaseInterceptor.to("TurnStartPhase", false);
      expect(game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER]).toMatchObject({
        command: Command.FIGHT,
        move: { move: MoveId.NATURAL_GIFT },
        heldItemKey: "BERRY:SITRUS",
        moveStyle: MoveStyle.STRONG,
      });
    }

    it("after the berry is chosen, the style popup keeps its type: the table (touch input)", async () => {
      await chooseBerryThenStyle("table");
    });

    it("after the berry is chosen, the style popup keeps its type: the classic look's card", async () => {
      await chooseBerryThenStyle("classic");
    });

    it("the card: the effectiveness line follows the hovered berry's type", async () => {
      settings.update("display", "moveDetailCard", true);
      await game.classicMode.startBattle(SpeciesId.LUCARIO);
      const h = await open("table");
      h.setCursor(0);
      pressInfo(true);
      const card = getCard(h);
      expect(card.info?.effectiveness.map(e => e.multiplier)).toEqual([2]);
      hoverBerry(h, BerryType.SITRUS);
      expect(card.info?.typeKey).toBe("psychic");
      expect(card.info?.effectiveness.map(e => e.multiplier)).toEqual([0]);
      pressInfo(false);
    });
  });

  describe("3. the card tells two foes of one name apart", () => {
    it("two 해피너스 get two different names on the card (as the table's columns)", async () => {
      settings.update("display", "moveDetailCard", true);
      game.override.battleStyle("double");
      await game.classicMode.startBattle(SpeciesId.GARCHOMP, SpeciesId.PIKACHU);
      const h = await open("classic");
      h.setCursor(0);
      pressInfo(true);
      const names = getCard(h).info?.effectiveness.map(e => e.name) ?? [];
      pressInfo(false);
      expect(names).toHaveLength(2);
      expect(names[0]).not.toBe(names[1]);
      const base = game.scene.getEnemyField()[0].getNameToRender();
      expect(names.every(n => n.startsWith(base))).toBe(true);
    });
  });
});
