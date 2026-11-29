// Local fork (2026-11-27): stage C of the Double / Triple Battle challenges (plan docs/더블_트리플_챌린지_계획_20261126.md;
// survey "survey:triple-ui" in docs/더블_트리플_조사_20261126.md, item 9). The party screen of a triple battle: three
// short active slots and the bench beside them (TRIPLE_PARTY_LAYOUT; backgrounds party_bg_triple / _manage made by
// tools/triple_ui/make_party_bg.py), the item manage modes' toggle button below the bench and the cursor moves around
// it; the switches that open the party screen for the third slot (the Pokémon command, U-turn, Baton Pass, a fainted
// Pokémon's replacement, Revival Blessing). Single and double battles keep their layout and moves (checked here).

import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { Button } from "#enums/buttons";
import { Command } from "#enums/command";
import { FieldPosition } from "#enums/field-position";
import { MoveId } from "#enums/move-id";
import { PartyUiMode } from "#enums/party-ui-mode";
import { SpeciesId } from "#enums/species-id";
import { Stat } from "#enums/stat";
import { UiMode } from "#enums/ui-mode";
import type { CommandPhase } from "#phases/command-phase";
import { GameManager } from "#test/framework/game-manager";
import type { CommandUiHandler } from "#ui/command-ui-handler";
import { PartyOption, PartyUiHandler, TRIPLE_PARTY_LAYOUT, tripleItemManageCursor } from "#ui/party-ui-handler";
import fs from "node:fs";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { PLAYER, PLAYER_2, PLAYER_3, ENEMY } = BattlerIndex;

/** Six Pokémon: three on the field in a triple battle, three on the bench */
const SIX = [
  SpeciesId.BULBASAUR,
  SpeciesId.CHARMANDER,
  SpeciesId.SQUIRTLE,
  SpeciesId.PIKACHU,
  SpeciesId.EEVEE,
  SpeciesId.MEW,
] as const;

/** What the party handler keeps private and these tests read */
interface PartyInternals {
  fieldIndex: number;
  partyUiMode: PartyUiMode;
  partySlots: (Phaser.GameObjects.Container & { slotBgKey: string })[];
  partyBg: { setTexture: (key: string) => unknown };
  partyDiscardModeButton: Phaser.GameObjects.Container;
  optionsMode: boolean;
  options: number[];
}

describe("UI - triple battle menus (party screen)", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .battleType(BattleType.WILD)
      .startingWave(3)
      .startingLevel(100)
      .enemyLevel(5)
      .enemySpecies(SpeciesId.MAGIKARP)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .ability(AbilityId.BALL_FETCH)
      .moveset([MoveId.SPLASH, MoveId.TACKLE]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const party = () => game.scene.ui.handlers[UiMode.PARTY] as PartyUiHandler;
  const internals = () => party() as unknown as PartyInternals;

  /**
   * Open the party screen in `mode` (the Pokémon command's switch for `fieldIndex`, or an item manage mode) and return
   * the background it chose and its slots and toggle button
   */
  async function openParty(mode: PartyUiMode, fieldIndex = 0) {
    await game.scene.ui.setMode(UiMode.MESSAGE);
    const bgSpy = vi.spyOn(internals().partyBg, "setTexture");
    if (mode === PartyUiMode.MODIFIER_TRANSFER || mode === PartyUiMode.DISCARD) {
      await game.scene.ui.setMode(UiMode.PARTY, mode, -1, () => {});
    } else {
      await game.scene.ui.setMode(UiMode.PARTY, mode, fieldIndex, null, PartyUiHandler.FilterNonFainted);
    }
    expect(game.scene.ui.mode).toBe(UiMode.PARTY);
    const handler = internals();
    const button = handler.partyDiscardModeButton;
    return {
      bg: bgSpy.mock.calls.at(-1)?.[0],
      slots: handler.partySlots.map(s => [s.x, s.y]),
      keys: handler.partySlots.map(s => s.slotBgKey),
      button: button.visible ? [button.x, button.y] : null,
    };
  }

  /** Press `button` from `from` on the open party screen; the cursors it went through */
  function walk(from: number, buttons: Button[]): number[] {
    const handler = party();
    handler.setCursor(from);
    return buttons.map(button => {
      handler.processInput(button);
      return handler.getCursor();
    });
  }

  const DOWN = (n: number) => new Array<Button>(n).fill(Button.DOWN);
  const UP = (n: number) => new Array<Button>(n).fill(Button.UP);
  const short = "party_slot_main_short";

  describe("layout", () => {
    it("has the triple backgrounds in both themes (320x180, made by tools/triple_ui/make_party_bg.py)", () => {
      for (const folder of ["assets/images/ui", "assets/images/ui/legacy"]) {
        for (const name of ["party_bg_triple", "party_bg_triple_manage"]) {
          const png = fs.readFileSync(`${folder}/${name}.png`);
          // the PNG header's IHDR chunk: width and height
          expect([png.readUInt32BE(16), png.readUInt32BE(20)], `${folder}/${name}`).toEqual([320, 180]);
        }
      }
    });

    it("triple: three short active slots, the bench beside them, the toggle button below the bench", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(...SIX);
      const L = TRIPLE_PARTY_LAYOUT;

      const sw = await openParty(PartyUiMode.SWITCH);
      expect(sw.bg).toBe("party_bg_triple");
      expect(sw.slots).toEqual([
        [L.activeX, -162],
        [L.activeX, -118],
        [L.activeX, -74],
        [L.benchX, -146],
        [L.benchX, -110],
        [L.benchX, -74],
      ]);
      expect(sw.keys).toEqual([short, short, short, "party_slot", "party_slot", "party_slot"]);
      expect(sw.button).toBeNull();

      const manage = await openParty(PartyUiMode.MODIFIER_TRANSFER);
      expect(manage.bg).toBe("party_bg_triple_manage");
      expect(manage.slots).toEqual([
        [9, -162],
        [9, -118],
        [9, -74],
        [143, -162],
        [143, -126],
        [143, -90],
      ]);
      expect(manage.keys).toEqual(sw.keys);
      expect(manage.button).toEqual([198, -49]);

      // the screen (UI y + 180): active slots 41 high at 18 / 62 / 106, end above the message window (149); the bench
      // (24 high) and the button (25 high, centred) stay clear of each other and of the window
      const screen = (y: number) => y + 180;
      expect(manage.slots.slice(0, 3).map(([, y]) => screen(y))).toEqual([18, 62, 106]);
      expect(screen(-74) + 41).toBeLessThanOrEqual(149);
      expect(screen(-90) + 24).toBeLessThanOrEqual(screen(-49) - 12.5);
      expect(screen(-49) + 12.5).toBeLessThanOrEqual(149);

      const discard = await openParty(PartyUiMode.DISCARD);
      expect(discard.bg).toBe("party_bg_triple_manage");
      expect(discard.button).toEqual([198, -49]);
    });

    it("double: as before", async () => {
      game.override.battleStyle("double");
      await game.classicMode.startBattle(...SIX);
      const sw = await openParty(PartyUiMode.SWITCH);
      expect(sw.bg).toBe("party_bg_double");
      expect(sw.slots).toEqual([
        [9, -156.5],
        [9, -92.5],
        [143, -164],
        [143, -128],
        [143, -92],
        [143, -56],
      ]);
      expect(sw.keys).toEqual([
        "party_slot_main",
        "party_slot_main",
        "party_slot",
        "party_slot",
        "party_slot",
        "party_slot",
      ]);
      const manage = await openParty(PartyUiMode.MODIFIER_TRANSFER);
      expect(manage.bg).toBe("party_bg_double_manage");
      expect(manage.slots.slice(0, 2)).toEqual([
        [9, -168.5],
        [9, -121.5],
      ]);
      expect(manage.slots.slice(2)).toEqual(sw.slots.slice(2));
      expect(manage.keys.slice(0, 2)).toEqual([short, short]);
      expect(manage.button).toEqual([64, -58]);
    });

    it("single: as before", async () => {
      game.override.battleStyle("single");
      await game.classicMode.startBattle(...SIX);
      const sw = await openParty(PartyUiMode.SWITCH);
      expect(sw.bg).toBe("party_bg");
      expect(sw.slots).toEqual([
        [9, -148.5],
        [143, -168],
        [143, -140],
        [143, -112],
        [143, -84],
        [143, -56],
      ]);
      const manage = await openParty(PartyUiMode.MODIFIER_TRANSFER);
      expect(manage.bg).toBe("party_bg");
      expect(manage.slots).toEqual(sw.slots);
      expect(manage.keys[0]).toBe("party_slot_main");
      expect(manage.button).toEqual([60, -73]);
    });
  });

  describe("cursor moves", () => {
    it("triple item manage: down through the party, the toggle button below the bench, cancel, and back", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(...SIX);
      await openParty(PartyUiMode.MODIFIER_TRANSFER);

      expect(walk(0, DOWN(8))).toEqual([1, 2, 3, 4, 5, 7, 6, 0]);
      expect(walk(0, UP(8))).toEqual([6, 7, 5, 4, 3, 2, 1, 0]);
      // across: an active slot and the bench slot chosen last; the button and cancel go left to the active column
      expect(walk(1, [Button.RIGHT, Button.DOWN, Button.LEFT, Button.RIGHT])).toEqual([3, 4, 1, 4]);
      expect(walk(7, [Button.LEFT])).toEqual([1]);
      expect(walk(7, [Button.RIGHT, Button.LEFT])).toEqual([6, 1]);
      expect(walk(5, [Button.RIGHT])).toEqual([5]);
    });

    it("triple item manage with two Pokémon: the toggle button right after the last one", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER);
      await openParty(PartyUiMode.MODIFIER_TRANSFER);
      expect(walk(0, DOWN(4))).toEqual([1, 7, 6, 0]);
      expect(walk(0, UP(4))).toEqual([6, 7, 1, 0]);
      expect(walk(0, [Button.RIGHT, Button.LEFT])).toEqual([7, 0]);
    });

    it("tripleItemManageCursor: the table", () => {
      const R = (cursor: number, button: Button, slotCount = 6, lastLeft = 0, lastRight = 0) =>
        tripleItemManageCursor(cursor, button as Button.UP, slotCount, lastLeft, lastRight);
      // four Pokémon: one on the bench
      expect([0, 1, 2, 3, 7, 6].map(c => R(c, Button.DOWN, 4))).toEqual([1, 2, 3, 7, 6, 0]);
      expect([0, 1, 2, 3, 7, 6].map(c => R(c, Button.UP, 4))).toEqual([6, 0, 1, 2, 3, 7]);
      expect(R(2, Button.RIGHT, 4, 0, 5)).toBe(3); // a remembered bench slot that is gone
      expect(R(2, Button.RIGHT, 6, 0, 5)).toBe(5);
      expect(R(3, Button.LEFT, 6, 2)).toBe(2);
      expect(R(6, Button.LEFT, 6, 2)).toBe(2);
      expect(R(7, Button.LEFT, 2, 2)).toBe(0); // a remembered active slot that is empty
      expect(R(1, Button.LEFT)).toBeNull();
      expect(R(4, Button.RIGHT)).toBeNull();
      expect(R(6, Button.RIGHT)).toBeNull();
    });

    it("triple switch: the usual moves (no toggle button)", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(...SIX);
      await openParty(PartyUiMode.SWITCH, 2);
      expect(walk(0, DOWN(7))).toEqual([1, 2, 3, 4, 5, 6, 0]);
      // right goes to the bench slot left last (5, on the way down), left back to the active slot left last
      expect(walk(2, [Button.RIGHT, Button.DOWN, Button.LEFT, Button.RIGHT])).toEqual([5, 6, 2, 5]);
      expect(walk(4, [Button.LEFT, Button.RIGHT])).toEqual([2, 4]);
      expect(walk(6, [Button.LEFT])).toEqual([2]);
    });

    it("double item manage: as before", async () => {
      game.override.battleStyle("double");
      await game.classicMode.startBattle(...SIX);
      await openParty(PartyUiMode.MODIFIER_TRANSFER);
      expect(walk(0, DOWN(8))).toEqual([1, 7, 2, 3, 4, 5, 6, 0]);
      expect(walk(0, UP(8))).toEqual([6, 5, 4, 3, 2, 7, 1, 0]);
      expect(walk(6, [Button.LEFT])).toEqual([7]);
      expect(walk(7, [Button.RIGHT])).toEqual([6]);
    });

    it("single item manage: as before", async () => {
      game.override.battleStyle("single");
      await game.classicMode.startBattle(...SIX);
      await openParty(PartyUiMode.MODIFIER_TRANSFER);
      expect(walk(0, DOWN(8))).toEqual([7, 1, 2, 3, 4, 5, 6, 0]);
      expect(walk(0, UP(8))).toEqual([6, 5, 4, 3, 2, 1, 7, 0]);
    });
  });

  describe("switches for the third slot", () => {
    beforeEach(() => {
      game.override.battleStyle("triple");
    });

    /** The party screen's state when it opens for a prompt of `phase` */
    function watchParty(phase: "CommandPhase" | "SwitchPhase" | "RevivalBlessingPhase", pick: number) {
      const seen: { mode: PartyUiMode; fieldIndex: number; options: number[] }[] = [];
      game.onNextPrompt(phase, UiMode.PARTY, () => {
        const handler = party();
        handler.setCursor(pick);
        handler.processInput(Button.ACTION);
        seen.push({
          mode: internals().partyUiMode,
          fieldIndex: internals().fieldIndex,
          options: [...internals().options],
        });
        handler.processInput(Button.ACTION);
      });
      return seen;
    }

    it("the Pokémon command: the party opens for the third slot, which only sends out a bench Pokémon", async () => {
      await game.classicMode.startBattle(...SIX);
      const squirtle = game.scene.getPlayerField()[2];
      const pikachu = game.scene.getPlayerParty()[3];

      game.move.select(MoveId.SPLASH, PLAYER);
      game.move.select(MoveId.SPLASH, PLAYER_2);
      const checks: string[] = [];
      game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
        const command = game.scene.ui.getHandler() as CommandUiHandler;
        command.setCursor(Command.POKEMON);
        command.processInput(Button.ACTION);
      });
      game.onNextPrompt("CommandPhase", UiMode.PARTY, () => {
        const handler = party();
        const state = internals();
        checks.push(`fieldIndex ${state.fieldIndex}`);
        // an active slot: no send out
        handler.setCursor(1);
        handler.processInput(Button.ACTION);
        checks.push(`active ${state.options.includes(PartyOption.SEND_OUT)}`);
        handler.processInput(Button.CANCEL);
        // a bench slot: send out first
        handler.setCursor(3);
        handler.processInput(Button.ACTION);
        checks.push(`bench ${state.options[0] === PartyOption.SEND_OUT}`);
        handler.processInput(Button.ACTION);
      });
      await game.phaseInterceptor.to("TurnStartPhase", false);
      expect(checks).toEqual(["fieldIndex 2", "active false", "bench true"]);
      const command = game.scene.currentBattle.turnCommands[PLAYER_3];
      expect(command?.command).toBe(Command.POKEMON);
      expect(command?.cursor).toBe(3);
      await game.toEndOfTurn();

      const players = game.scene.getPlayerField();
      expect(players[2]).toBe(pikachu);
      expect(players[2].fieldPosition).toBe(FieldPosition.TRIPLE_RIGHT);
      expect(squirtle.isOnField()).toBe(false);
    });

    it("cancelling the party screen goes back to the third slot's command menu", async () => {
      await game.classicMode.startBattle(...SIX);
      game.move.select(MoveId.SPLASH, PLAYER);
      game.move.select(MoveId.SPLASH, PLAYER_2);
      let back = -1;
      game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
        const command = game.scene.ui.getHandler() as CommandUiHandler;
        command.setCursor(Command.POKEMON);
        command.processInput(Button.ACTION);
      });
      game.onNextPrompt("CommandPhase", UiMode.PARTY, () => {
        party().processInput(Button.CANCEL);
      });
      game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
        back = (game.scene.phaseManager.getCurrentPhase() as CommandPhase).getFieldIndex();
      });
      game.move.select(MoveId.SPLASH, PLAYER_3);
      await game.phaseInterceptor.to("TurnStartPhase", false);
      expect(back).toBe(2);
      expect(game.scene.currentBattle.turnCommands[PLAYER_3]?.command).toBe(Command.FIGHT);
    });

    it("U-turn from the third slot brings the chosen bench Pokémon into it", async () => {
      game.override.moveset([MoveId.SPLASH, MoveId.U_TURN]);
      await game.classicMode.startBattle(...SIX);
      const pikachu = game.scene.getPlayerParty()[3];

      game.move.select(MoveId.SPLASH, PLAYER);
      game.move.select(MoveId.SPLASH, PLAYER_2);
      game.move.select(MoveId.U_TURN, PLAYER_3, ENEMY);
      const seen = watchParty("SwitchPhase", 3);
      await game.toNextTurn();

      expect(seen).toHaveLength(1);
      expect(seen[0].mode).toBe(PartyUiMode.FAINT_SWITCH);
      expect(seen[0].fieldIndex).toBe(2);
      expect(seen[0].options[0]).toBe(PartyOption.SEND_OUT);
      const players = game.scene.getPlayerField();
      expect(players[2]).toBe(pikachu);
      expect(players[2].getBattlerIndex()).toBe(PLAYER_3);
      expect(players[2].fieldPosition).toBe(FieldPosition.TRIPLE_RIGHT);
      expect(players.every(p => p.isActive(true))).toBe(true);
    });

    it("Baton Pass from the third slot offers Pass Baton and passes the stat stages into it", async () => {
      game.override.moveset([MoveId.SPLASH, MoveId.BATON_PASS]);
      await game.classicMode.startBattle(...SIX);
      const squirtle = game.scene.getPlayerField()[2];
      const pikachu = game.scene.getPlayerParty()[3];
      squirtle.setStatStage(Stat.ATK, 2);

      game.move.select(MoveId.SPLASH, PLAYER);
      game.move.select(MoveId.SPLASH, PLAYER_2);
      game.move.select(MoveId.BATON_PASS, PLAYER_3);
      const seen = watchParty("SwitchPhase", 3);
      await game.toNextTurn();

      expect(seen).toHaveLength(1);
      expect(seen[0].fieldIndex).toBe(2);
      expect(seen[0].options[0]).toBe(PartyOption.PASS_BATON);
      const players = game.scene.getPlayerField();
      expect(players[2]).toBe(pikachu);
      expect(pikachu.getStatStage(Stat.ATK)).toBe(2);
    });

    it("replaces the first and the third slot when both faint in one turn", async () => {
      await game.classicMode.startBattle(
        SpeciesId.BULBASAUR,
        SpeciesId.CHARMANDER,
        SpeciesId.SQUIRTLE,
        SpeciesId.PIKACHU,
        SpeciesId.EEVEE,
      );
      const [bulbasaur, charmander, squirtle] = game.scene.getPlayerField();
      const [, , , pikachu, eevee] = game.scene.getPlayerParty();
      bulbasaur.hp = 1;
      squirtle.hp = 1;

      game.move.select(MoveId.SPLASH, PLAYER);
      game.move.select(MoveId.SPLASH, PLAYER_2);
      game.move.select(MoveId.SPLASH, PLAYER_3);
      await game.move.forceEnemyMove(MoveId.TACKLE, PLAYER);
      await game.move.forceEnemyMove(MoveId.TACKLE, PLAYER_3);
      await game.move.forceEnemyMove(MoveId.SPLASH);
      // the two replacements come in the order the two fainted (the foes are equally fast): the first prompt takes
      // the reserve in party slot 3, the second the one in slot 4 (the first switch put its fainted Pokémon in slot 3)
      const first = watchParty("SwitchPhase", 3);
      const second = watchParty("SwitchPhase", 4);
      await game.toNextTurn();

      expect(bulbasaur).toHaveFainted();
      expect(squirtle).toHaveFainted();
      expect([first[0]?.fieldIndex, second[0]?.fieldIndex].sort()).toEqual([0, 2]);
      expect([first[0]?.mode, second[0]?.mode]).toEqual([PartyUiMode.FAINT_SWITCH, PartyUiMode.FAINT_SWITCH]);
      const players = game.scene.getPlayerField();
      expect(players[first[0].fieldIndex]).toBe(pikachu);
      expect(players[second[0].fieldIndex]).toBe(eevee);
      expect(players[1]).toBe(charmander);
      expect(players.every(p => p.isActive(true))).toBe(true);
      expect(players.map(p => p.fieldPosition)).toEqual([
        FieldPosition.TRIPLE_LEFT,
        FieldPosition.TRIPLE_CENTER,
        FieldPosition.TRIPLE_RIGHT,
      ]);
    });

    it("Revival Blessing from the third slot: the party opens for it, and a revived field Pokémon comes back", async () => {
      game.override.moveset([MoveId.SPLASH, MoveId.REVIVAL_BLESSING]);
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const charmander = game.scene.getPlayerField()[1];
      charmander.hp = 1;
      game.move.select(MoveId.SPLASH, PLAYER);
      game.move.select(MoveId.SPLASH, PLAYER_2);
      game.move.select(MoveId.SPLASH, PLAYER_3);
      await game.move.forceEnemyMove(MoveId.TACKLE, PLAYER_2);
      await game.move.forceEnemyMove(MoveId.SPLASH);
      await game.move.forceEnemyMove(MoveId.SPLASH);
      await game.toNextTurn();
      expect(charmander).toHaveFainted();

      game.move.select(MoveId.SPLASH, PLAYER);
      game.move.select(MoveId.REVIVAL_BLESSING, PLAYER_3);
      const seen = watchParty("RevivalBlessingPhase", 1);
      await game.toNextTurn();

      expect(seen).toHaveLength(1);
      expect(seen[0].mode).toBe(PartyUiMode.REVIVAL_BLESSING);
      expect(seen[0].fieldIndex).toBe(2);
      expect(seen[0].options[0]).toBe(PartyOption.REVIVE);
      expect(charmander.isFainted()).toBe(false);
      expect(charmander.isActive(true)).toBe(true);
      expect(game.scene.getPlayerField()[1]).toBe(charmander);
      expect(charmander.fieldPosition).toBe(FieldPosition.TRIPLE_CENTER);
    });

    it("Revival Blessing from the third slot revives a bench Pokémon without changing the field", async () => {
      game.override.moveset([MoveId.SPLASH, MoveId.REVIVAL_BLESSING]);
      await game.classicMode.startBattle(
        SpeciesId.BULBASAUR,
        SpeciesId.CHARMANDER,
        SpeciesId.SQUIRTLE,
        SpeciesId.PIKACHU,
      );
      const pikachu = game.scene.getPlayerParty()[3];
      pikachu.hp = 0;
      const field = [...game.scene.getPlayerField()];

      game.move.select(MoveId.SPLASH, PLAYER);
      game.move.select(MoveId.SPLASH, PLAYER_2);
      game.move.select(MoveId.REVIVAL_BLESSING, PLAYER_3);
      const seen = watchParty("RevivalBlessingPhase", 3);
      await game.toNextTurn();

      expect(seen.map(s => s.fieldIndex)).toEqual([2]);
      expect(pikachu.isFainted()).toBe(false);
      expect(pikachu.isOnField()).toBe(false);
      expect(game.scene.getPlayerField()).toEqual(field);
    });
  });
});
