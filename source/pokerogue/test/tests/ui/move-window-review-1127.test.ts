// Local fork (2026-11-27 review): the reviewers' findings on the move window candidates, kept for the looks that stayed
// in 2.0.0 (the table "표 목록" = C, the move info card = D, the 1.2.0 window "클래식"; the user, 11-27: "C+D에 2.0.0
// 포켓로그:오버클럭"). One test (or more) per fixed finding:
// 1. The table's cursor got stuck on a row left empty (Transform into a Pokemon with fewer moves)
// 2/5. The info card showed 중공's power / priority while the table had chosen 강공 / 속공 on the window
// 3. For a Tera command, Tera Blast showed the Tera type beside the pre-Tera effectiveness (the table, the card)
// 4. The Dev Bridge's `move --style` was ignored by the table (no style popup there)
// 6. The table's header divider crossed the description like a strike-through
// 9. The table's foe headers could read "맛보돈 | 맛보돈"
// 11. The table's Tera header in a dark type colour on the dark window
// 13. The card dropped "원래 <기술>" first on a Max move

import { devBridgeApi } from "#app/dev-bridge/dev-bridge";
import { settings } from "#app/global-settings-manager";
import { allMoves } from "#data/data-lists";
import { Gender } from "#data/gender";
import { getTypeRgb } from "#data/type";
import { AbilityId } from "#enums/ability-id";
import { BattlerIndex } from "#enums/battler-index";
import { Button } from "#enums/buttons";
import { Command } from "#enums/command";
import { MoveId } from "#enums/move-id";
import { MoveStyle } from "#enums/move-style";
import { PokemonType } from "#enums/pokemon-type";
import { SpeciesId } from "#enums/species-id";
import { TypeHints } from "#enums/type-hints";
import { UiMode } from "#enums/ui-mode";
import { PokemonMove } from "#moves/pokemon-move";
import { GameManager } from "#test/framework/game-manager";
import type { FightUiHandler } from "#ui/fight-ui-handler";
import type { MoveDetailCard } from "#ui/move-window/move-detail-card";
import type { MoveView } from "#ui/move-window/move-view";
import { foeColumnNames } from "#ui/move-window/style-c/table-layout";
import { TableMoveWindowRenderer, teraHeaderColors } from "#ui/move-window/style-c/table-move-window";
import i18next from "i18next";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

describe("UI - Move window candidates: review fixes (2026-11-27)", () => {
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

  describe("1. the table: a cursor on a row that is empty now", () => {
    it("up / down go to the nearest row with a move (not only the next one)", () => {
      const r = new TableMoveWindowRenderer();
      const views = [true, false, true, false].map(hasMove => ({ hasMove }) as MoveView);
      expect(r.navigate(3, Button.UP, views)).toBe(2);
      expect(r.navigate(2, Button.UP, views)).toBe(0);
      expect(r.navigate(0, Button.DOWN, views)).toBe(2);
      expect(r.navigate(2, Button.DOWN, views)).toBeNull();
      const two = [true, true, false, false].map(hasMove => ({ hasMove }) as MoveView);
      expect(r.navigate(3, Button.UP, two)).toBe(1);
      expect(r.navigate(0, Button.UP, two)).toBeNull();
    });

    it("after the moveset shrank (Transform), the table reopens on the last move and can move and choose", async () => {
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const player = game.field.getPlayerPokemon();
      let h = await open("table");
      h.setCursor(3);
      await game.scene.ui.setMode(UiMode.COMMAND, 0);

      // the next turn, with two moves left (as after Transform into a Pokemon that has two)
      player.summonData.turnCount = 2;
      game.move.changeMoveset(player, [MoveId.DRAGON_CLAW, MoveId.EARTHQUAKE]);
      h = await open("table");
      expect(h.getCursor()).toBe(1);
      expect(h.processInput(Button.UP)).toBe(true);
      expect(h.getCursor()).toBe(0);
      expect(h.processInput(Button.DOWN)).toBe(true);
      expect(h.getCursor()).toBe(1);
      expect(h.processInput(Button.DOWN)).toBe(false);
      expect(h.processInput(Button.ACTION)).toBe(true);
      expect(game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER]?.move?.move).toBe(MoveId.EARTHQUAKE);
    });

    it("the classic look keeps 1.2.0's cursor (its grid gets off an empty slot itself)", async () => {
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const player = game.field.getPlayerPokemon();
      let h = await open("classic");
      h.setCursor(3);
      await game.scene.ui.setMode(UiMode.COMMAND, 0);
      player.summonData.turnCount = 2;
      game.move.changeMoveset(player, [MoveId.DRAGON_CLAW, MoveId.EARTHQUAKE]);
      h = await open("classic");
      expect(h.getCursor()).toBe(3);
      expect(h.processInput(Button.UP)).toBe(true);
      expect(h.getCursor()).toBe(1);
    });
  });

  describe("2/5. the info card shows the style the table chose on the window", () => {
    it("← (강공) on the row shows 120 / -1 on the card; another row keeps its own", async () => {
      settings.update("general", "moveStyleChoice", true);
      settings.update("display", "moveDetailCard", true);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const h = await open("table");
      h.setCursor(0);
      pressInfo(true);
      expect(h.processInput(Button.LEFT)).toBe(true);
      const card = getCard(h);
      expect((h.renderer as TableMoveWindowRenderer).getChosenStyle(0)).toBe(MoveStyle.STRONG);
      expect(card.info?.powerText).toBe("120");
      expect(card.info?.priorityText).toBe("-1");
      h.setCursor(1);
      expect(card.info?.powerText).toBe("100");
      expect(card.info?.priorityText).toBe("0");
      pressInfo(false);
    });

    it("the classic look's popup still drives the card (no window style there)", async () => {
      settings.update("general", "moveStyleChoice", true);
      settings.update("display", "moveDetailCard", true);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const h = await open("classic");
      h.setCursor(0);
      pressInfo(true);
      expect(getCard(h).info?.powerText).toBe("80");
      pressInfo(false);
    });
  });

  describe("3. a Tera command rates Tera Blast as its Tera type", () => {
    beforeEach(() => {
      game.override
        .enemySpecies(SpeciesId.GENGAR)
        .moveset([MoveId.TERA_BLAST, MoveId.EARTHQUAKE, MoveId.SWORDS_DANCE, MoveId.SWIFT]);
    });

    it("the table: the row's type and its 1× against Gengar agree (it was fire beside 0×)", async () => {
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const player = game.field.getPlayerPokemon();
      player.teraType = PokemonType.FIRE;
      const h = await open("table", 0, Command.TERA);
      const view = h.moveViews[0];
      expect(view.type).toBe(PokemonType.FIRE);
      expect(view.typeKey).toBe("fire");
      expect(view.effectiveness.map(e => e.multiplier)).toEqual([1]);
      const r = h.renderer as TableMoveWindowRenderer;
      expect(r.rowCells[0].typeFrame).toBe("fire");
      expect(r.rowCells[0].effectiveness).toEqual([view.effectiveness[0].text]);
      // only read: the Pokemon is not terastallized by the look
      expect(player.isTerastallized).toBe(false);
      // a Fight command keeps the pre-Tera type
      await game.scene.ui.setMode(UiMode.COMMAND, 0);
      const fightCommand = await open("table");
      expect(fightCommand.moveViews[0].type).toBe(PokemonType.NORMAL);
      expect(fightCommand.moveViews[0].effectiveness.map(e => e.multiplier)).toEqual([0]);
    });

    it("the card follows; the classic look keeps 1.2.0's pre-Tera view", async () => {
      settings.update("display", "moveDetailCard", true);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      game.field.getPlayerPokemon().teraType = PokemonType.FIRE;

      const t = await open("table", 0, Command.TERA);
      expect(t.moveViews[0].typeKey).toBe("fire");
      t.setCursor(0);
      pressInfo(true);
      expect(getCard(t).info?.typeKey).toBe("fire");
      expect(getCard(t).info?.effectiveness.map(e => e.multiplier)).toEqual([1]);
      pressInfo(false);
      await game.scene.ui.setMode(UiMode.COMMAND, 0);

      const d = await open("classic", 0, Command.TERA);
      expect(d.moveViews[0].type).toBe(PokemonType.NORMAL);
      expect(d.moveViews[0].effectiveness.map(e => e.multiplier)).toEqual([0]);
      d.setCursor(0);
      pressInfo(true);
      const card = getCard(d);
      expect(card.info?.typeKey).toBe("fire");
      expect(card.info?.effectiveness.map(e => e.multiplier)).toEqual([1]);
      pressInfo(false);
    });
  });

  describe("4. the Dev Bridge's move --style in the table", () => {
    it("--style agile is chosen without the popup; a style chosen on the window is replaced by the asked one", async () => {
      settings.update("general", "moveStyleChoice", true);
      settings.update("display", "moveWindowStyle", "table");
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      await devBridgeApi.useMove(1, undefined, "agile");
      await game.phaseInterceptor.to("TurnStartPhase", false);
      const command = game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER];
      expect(command?.move?.move).toBe(MoveId.EARTHQUAKE);
      expect(command?.moveStyle).toBe(MoveStyle.AGILE);
      await game.toNextTurn();

      // 강공 chosen on the row with ←, then the bridge asks for the default (중공): no style is recorded, as the popup's 중공
      const h = await open("table");
      h.setCursor(0);
      expect(h.processInput(Button.LEFT)).toBe(true);
      await game.scene.ui.setMode(UiMode.COMMAND, 0);
      await devBridgeApi.useMove(0);
      await game.phaseInterceptor.to("TurnStartPhase", false);
      expect(game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER]?.move?.move).toBe(MoveId.DRAGON_CLAW);
      expect(game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER]?.moveStyle).toBeUndefined();
    });
  });

  describe("6. the table: the divider stops before the description (card off)", () => {
    it("is cut to the type / name columns while the info key is held, whole again after", async () => {
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const h = await open("table");
      const r = h.renderer as TableMoveWindowRenderer;
      expect(r.dividerScale).toBe(1);
      pressInfo(true);
      expect(r.dividerScale).toBeGreaterThan(0.3);
      expect(r.dividerScale).toBeLessThan(0.5);
      pressInfo(false);
      expect(r.dividerScale).toBe(1);
    });
  });

  describe("9. the table: foes of one name are told apart in the headers", () => {
    const foe = (name: string, gender: Gender, form = name) => ({
      getNameToRender: (o?: { prependFormName?: boolean }) => (o?.prependFormName ? form : name),
      getGender: () => gender,
    });

    it("by form, else gender, else position; other names unchanged", () => {
      expect(foeColumnNames([foe("맛보돈", Gender.FEMALE), foe("해피너스", Gender.FEMALE)])).toEqual([
        "맛보돈",
        "해피너스",
      ]);
      expect(foeColumnNames([foe("맛보돈", Gender.FEMALE), foe("맛보돈", Gender.MALE)])).toEqual([
        "맛보돈♀",
        "맛보돈♂",
      ]);
      expect(foeColumnNames([foe("맛보돈", Gender.MALE), foe("맛보돈", Gender.MALE)])).toEqual(["맛보돈1", "맛보돈2"]);
      expect(
        foeColumnNames([
          foe("로토무", Gender.GENDERLESS, "히트로토무"),
          foe("로토무", Gender.GENDERLESS, "워시로토무"),
        ]),
      ).toEqual(["히트로토무", "워시로토무"]);
    });

    it("in a double battle of two of one species the headers differ", async () => {
      game.override.battleStyle("double").enemySpecies(SpeciesId.LECHONK);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP, SpeciesId.PIKACHU);
      const [a, b] = game.scene.getEnemyField();
      a.gender = Gender.FEMALE;
      b.gender = Gender.MALE;
      const h = await open("table");
      const headers = (h.renderer as TableMoveWindowRenderer).foeHeaders;
      expect(headers).toHaveLength(2);
      expect(headers[0]).not.toBe(headers[1]);
    });
  });

  describe("11. the table: the Tera header reads on the dark window", () => {
    it("a dark type's colour is mixed toward white (with a dark outline)", () => {
      const ghost = getTypeRgb(PokemonType.GHOST);
      const dark = getTypeRgb(PokemonType.DARK);
      for (const rgb of [ghost, dark]) {
        const [color] = teraHeaderColors(rgb, false);
        const value = Number.parseInt(color.slice(1), 16);
        const channels = [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
        channels.forEach((c, i) => expect(c).toBeGreaterThanOrEqual(Math.round(rgb[i] + (255 - rgb[i]) * 0.5) - 1));
        expect(Math.min(...channels)).toBeGreaterThan(120);
      }
    });

    it("the header shows the Tera type in that colour", async () => {
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      game.field.getPlayerPokemon().teraType = PokemonType.DARK;
      const h = await open("table", 0, Command.TERA);
      const r = h.renderer as TableMoveWindowRenderer;
      expect(r.teraHeaderColor).toBe(teraHeaderColors(getTypeRgb(PokemonType.DARK), false)[0]);
    });
  });

  describe("13. the card keeps the Max move's original move over contact / target", () => {
    it("a Max slot's tags keep 원래 <기술> when the line is full", async () => {
      settings.update("display", "moveDetailCard", true);
      await game.classicMode.startBattle(SpeciesId.MEW);
      const player = game.field.getPlayerPokemon();
      game.move.changeMoveset(player, [MoveId.FLAMETHROWER, MoveId.EARTHQUAKE]);
      player.moveset[0] = new PokemonMove(MoveId.FLAMETHROWER, 3, 0, undefined, {
        kind: "max",
        moveId: MoveId.MAX_FLARE,
      });
      const h = await open("table");
      h.setCursor(0);
      pressInfo(true);
      const card = getCard(h);
      const fromMove = i18next.t("fightUiHandler:detailCard.fromMove", {
        moveName: allMoves[MoveId.FLAMETHROWER].name,
      });
      const allTags = card.info?.tags.map(t => t.text) ?? [];
      const placed = card.placedTags.map(p => p.tag.text);
      expect(allTags).toContain(fromMove);
      expect(placed).toContain(fromMove);
      pressInfo(false);
    });
  });
});
