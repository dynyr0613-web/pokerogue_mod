// Local fork (2026-11-27): stage C of the Double / Triple Battle challenges (plan docs/더블_트리플_챌린지_계획_20261126.md;
// survey "survey:triple-ui" in docs/더블_트리플_조사_20261126.md, items 7 and 8). The target window's cursor on the
// triple field (left / right one step along a side past the slots that are not targets; up / down to the other side's
// target nearest to the cursor's column; one remembered target per player slot, reset for an ally or on the first
// turn), and the command menu's remembered command per player slot (three) with the Terastallizations planned by every
// earlier slot. Single and double battles must move exactly as before (the tables at the end).

import { modifierTypes } from "#data/data-lists";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { Button } from "#enums/buttons";
import { Command } from "#enums/command";
import { FieldPosition } from "#enums/field-position";
import { MoveId } from "#enums/move-id";
import { SpeciesId } from "#enums/species-id";
import { UiMode } from "#enums/ui-mode";
import { GameManager } from "#test/framework/game-manager";
import type { CommandUiHandler } from "#ui/command-ui-handler";
import { getTargetColumnX, type TargetSelectUiHandler } from "#ui/target-select-ui-handler";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { PLAYER, PLAYER_2, PLAYER_3, ENEMY, ENEMY_2, ENEMY_3 } = BattlerIndex;

/** One row of a cursor table: the user's slot, where the cursor starts, the button, where it must end */
type Step = [user: number, from: BattlerIndex, button: Button, to: BattlerIndex];

const B = Button;

describe("UI - triple battle menus (target and command cursors)", () => {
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
      // (the target window also takes moves outside the moveset: Acupressure)
      .moveset([MoveId.SPLASH, MoveId.TACKLE, MoveId.HELPING_HAND, MoveId.EARTHQUAKE]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Open the target window for the player slot `user` and `move`, as SelectTargetPhase does (no default target) */
  async function openTargets(user: number, move: MoveId) {
    const picks: BattlerIndex[][] = [];
    // the UI shows a mode again only when it comes from another one
    await game.scene.ui.setMode(UiMode.MESSAGE);
    await game.scene.ui.setMode(UiMode.TARGET_SELECT, user, move, (targets: BattlerIndex[]) => {
      picks.push(targets);
    });
    const handler = game.scene.ui.getHandler() as TargetSelectUiHandler;
    expect(game.scene.ui.mode).toBe(UiMode.TARGET_SELECT);
    return { handler, picks };
  }

  /** Run every row of a cursor table with `move`; returns the rows that ended elsewhere (empty when all pass) */
  async function runTable(move: MoveId, steps: Step[]): Promise<string[]> {
    const wrong: string[] = [];
    for (const [user, from, button, to] of steps) {
      const { handler } = await openTargets(user, move);
      handler.setCursor(from);
      const moved = handler.processInput(button);
      const got = handler.getCursor();
      if (got !== to || moved !== (from !== to)) {
        wrong.push(
          `user ${user}: ${BattlerIndex[from]} ${Button[button]} -> ${BattlerIndex[got]} (moved ${moved}), expected ${BattlerIndex[to]}`,
        );
      }
    }
    return wrong;
  }

  /**
   * Forget the targets the target window remembers: its handler lives as long as the game, so earlier tests leave
   * theirs (as earlier battles do in play)
   */
  function forgetTargets(): void {
    (game.scene.ui.handlers[UiMode.TARGET_SELECT] as unknown as { lastCursors: unknown[] }).lastCursors.length = 0;
  }

  /** Every player slot chooses Splash (the third one too) and the turn ends */
  async function splashTurn(): Promise<void> {
    for (const slot of [PLAYER, PLAYER_2, PLAYER_3] as const) {
      if (game.scene.getPlayerField()[slot]?.isActive(true)) {
        game.move.select(MoveId.SPLASH, slot);
      }
    }
    await game.toNextTurn();
  }

  describe("the target window in a triple battle", () => {
    beforeEach(() => {
      game.override.battleStyle("triple");
    });

    it("steps left / right along a side, and up / down to the target facing the cursor's column", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      expect(game.scene.currentBattle.getBattlerCount()).toBe(3);
      // left to right on both sides: field index order is screen order
      const columns = [PLAYER, PLAYER_2, PLAYER_3, ENEMY, ENEMY_2, ENEMY_3].map(i => getTargetColumnX(i));
      expect(columns[0]).toBeLessThan(columns[1]);
      expect(columns[1]).toBeLessThan(columns[2]);
      expect(columns[3]).toBeLessThan(columns[4]);
      expect(columns[4]).toBeLessThan(columns[5]);

      // Tackle: every other Pokémon (no adjacency); the window opens on the first foe
      for (const user of [0, 1, 2]) {
        const { handler } = await openTargets(user, MoveId.TACKLE);
        expect(handler.getCursor(), `user ${user}`).toBe(ENEMY);
      }

      const steps: Step[] = [
        // the enemy side, left to right and back; it stops at the ends; up does nothing there
        [0, ENEMY, B.RIGHT, ENEMY_2],
        [0, ENEMY_2, B.RIGHT, ENEMY_3],
        [0, ENEMY_3, B.RIGHT, ENEMY_3],
        [0, ENEMY_3, B.LEFT, ENEMY_2],
        [0, ENEMY_2, B.LEFT, ENEMY],
        [0, ENEMY, B.LEFT, ENEMY],
        [0, ENEMY, B.UP, ENEMY],
        // down: the ally nearest to the foe's column (slot 0 is the user, not a target)
        [0, ENEMY, B.DOWN, PLAYER_2],
        [0, ENEMY_2, B.DOWN, PLAYER_2],
        [0, ENEMY_3, B.DOWN, PLAYER_3],
        // up: the foe in the same column
        [0, PLAYER_2, B.UP, ENEMY_2],
        [0, PLAYER_3, B.UP, ENEMY_3],
        // the player side: past the user (not a target); down does nothing there
        [0, PLAYER_2, B.LEFT, PLAYER_2],
        [0, PLAYER_2, B.RIGHT, PLAYER_3],
        [0, PLAYER_3, B.LEFT, PLAYER_2],
        [0, PLAYER_2, B.DOWN, PLAYER_2],

        // the centre user: down from the middle foe goes to the lower of its two equally near allies
        [1, ENEMY, B.DOWN, PLAYER],
        [1, ENEMY_2, B.DOWN, PLAYER],
        [1, ENEMY_3, B.DOWN, PLAYER_3],
        [1, PLAYER, B.UP, ENEMY],
        [1, PLAYER_3, B.UP, ENEMY_3],
        [1, PLAYER, B.RIGHT, PLAYER_3],
        [1, PLAYER_3, B.LEFT, PLAYER],
        [1, ENEMY_2, B.RIGHT, ENEMY_3],

        // the third slot (the right one)
        [2, ENEMY, B.DOWN, PLAYER],
        [2, ENEMY_2, B.DOWN, PLAYER_2],
        [2, ENEMY_3, B.DOWN, PLAYER_2],
        [2, PLAYER, B.UP, ENEMY],
        [2, PLAYER_2, B.UP, ENEMY_2],
        [2, PLAYER, B.RIGHT, PLAYER_2],
        [2, PLAYER_2, B.RIGHT, PLAYER_2],
        [2, PLAYER_2, B.LEFT, PLAYER],
        [2, ENEMY_3, B.LEFT, ENEMY_2],
      ];
      expect(await runTable(MoveId.TACKLE, steps)).toEqual([]);
    });

    it("lets an ally-target move choose between both allies, and the user-or-ally move all three", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);

      // Helping Hand from the centre: the two allies only
      const helping = await openTargets(1, MoveId.HELPING_HAND);
      expect(helping.handler.getCursor()).toBe(PLAYER);
      expect(
        await runTable(MoveId.HELPING_HAND, [
          [1, PLAYER, B.RIGHT, PLAYER_3],
          [1, PLAYER_3, B.LEFT, PLAYER],
          [1, PLAYER, B.UP, PLAYER],
          [1, PLAYER_3, B.DOWN, PLAYER_3],
          [2, PLAYER, B.RIGHT, PLAYER_2],
          [0, PLAYER_3, B.LEFT, PLAYER_2],
        ]),
      ).toEqual([]);

      // Acupressure from the third slot: itself or either ally
      const acupressure = await openTargets(2, MoveId.ACUPRESSURE);
      expect(acupressure.handler.getCursor()).toBe(PLAYER_3);
      expect(
        await runTable(MoveId.ACUPRESSURE, [
          [2, PLAYER_3, B.LEFT, PLAYER_2],
          [2, PLAYER_2, B.LEFT, PLAYER],
          [2, PLAYER, B.RIGHT, PLAYER_2],
          [2, PLAYER, B.UP, PLAYER],
        ]),
      ).toEqual([]);
    });

    it("keeps a spread move's window still and confirms all five targets", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);

      const { handler, picks } = await openTargets(2, MoveId.EARTHQUAKE);
      const start = handler.getCursor();
      for (const button of [B.UP, B.DOWN, B.LEFT, B.RIGHT]) {
        expect(handler.processInput(button), Button[button]).toBe(false);
        expect(handler.getCursor()).toBe(start);
      }
      handler.processInput(B.ACTION);
      expect(picks).toEqual([[ENEMY, ENEMY_2, ENEMY_3, PLAYER, PLAYER_2]]);
    });

    it("skips a fainted foe's slot", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      // the middle foe goes down; the wild side has no reserve, so its slot stays empty
      game.move.select(MoveId.TACKLE, PLAYER, ENEMY_2);
      game.move.select(MoveId.SPLASH, PLAYER_2);
      game.move.select(MoveId.SPLASH, PLAYER_3);
      await game.toNextTurn();
      const foes = game.scene.getEnemyField();
      expect(foes[1]).toHaveFainted();
      expect(foes[0].isActive(true) && foes[2].isActive(true)).toBe(true);

      expect(
        await runTable(MoveId.TACKLE, [
          [0, ENEMY, B.RIGHT, ENEMY_3],
          [0, ENEMY_3, B.LEFT, ENEMY],
          [0, ENEMY, B.DOWN, PLAYER_2],
          [0, ENEMY_3, B.DOWN, PLAYER_3],
          [0, PLAYER_3, B.UP, ENEMY_3],
          [2, PLAYER, B.UP, ENEMY],
          [2, ENEMY_3, B.DOWN, PLAYER_2],
        ]),
      ).toEqual([]);
    });

    it("skips the player's empty middle slot", async () => {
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
      const players = game.scene.getPlayerField();
      expect(players[0].fieldPosition).toBe(FieldPosition.TRIPLE_LEFT);
      expect(players[2].fieldPosition).toBe(FieldPosition.TRIPLE_RIGHT);

      expect(
        await runTable(MoveId.TACKLE, [
          [0, ENEMY, B.DOWN, PLAYER_3],
          [0, ENEMY_2, B.DOWN, PLAYER_3],
          [0, PLAYER_3, B.LEFT, PLAYER_3],
          [0, PLAYER_3, B.UP, ENEMY_3],
          [2, ENEMY_3, B.DOWN, PLAYER],
          [2, PLAYER, B.RIGHT, PLAYER],
          [2, PLAYER, B.UP, ENEMY],
        ]),
      ).toEqual([]);
    });

    it("breaks an exact tie of columns toward the lower field index, and otherwise takes the nearer column", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const [left, , right] = game.scene.getEnemyField();
      const centre = game.scene.getPlayerField()[1];
      vi.spyOn(centre, "getFieldPositionOffset").mockReturnValue([0, 0]);
      const leftSpy = vi.spyOn(left, "getFieldPositionOffset").mockReturnValue([-40, 0]);
      vi.spyOn(right, "getFieldPositionOffset").mockReturnValue([40, 0]);
      game.scene.getEnemyField()[1].hp = 0; // the middle foe is out

      expect(await runTable(MoveId.TACKLE, [[0, PLAYER_2, B.UP, ENEMY]])).toEqual([]);
      leftSpy.mockReturnValue([-41, 0]);
      expect(await runTable(MoveId.TACKLE, [[0, PLAYER_2, B.UP, ENEMY_3]])).toEqual([]);
    });

    it("remembers each of the three slots' target, and forgets an ally or on the first turn", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      await splashTurn();
      const players = game.scene.getPlayerField();
      expect(players.every(p => p.summonData.waveTurnCount > 1)).toBe(true);
      forgetTargets();

      const choose = async (user: number, presses: Button[]) => {
        const { handler, picks } = await openTargets(user, MoveId.TACKLE);
        for (const button of presses) {
          handler.processInput(button);
        }
        handler.processInput(B.ACTION);
        return picks[0];
      };
      expect(await choose(2, [B.RIGHT, B.RIGHT])).toEqual([ENEMY_3]);
      expect(await choose(0, [B.RIGHT])).toEqual([ENEMY_2]);
      expect(await choose(1, [B.DOWN])).toEqual([PLAYER]);

      const opensOn = async (user: number) => (await openTargets(user, MoveId.TACKLE)).handler.getCursor();
      expect(await opensOn(2)).toBe(ENEMY_3);
      expect(await opensOn(0)).toBe(ENEMY_2);
      // an ally chosen last time is not kept
      expect(await opensOn(1)).toBe(ENEMY);

      // a Pokémon's first turn on the field starts on the first foe again (the third slot too)
      players[2].summonData.waveTurnCount = 1;
      expect(await opensOn(2)).toBe(ENEMY);
      players[2].summonData.waveTurnCount = 2;
      expect(await opensOn(2)).toBe(ENEMY_3);
    });
  });

  describe("the target window in single and double battles (unchanged)", () => {
    it("double: left / right between the two slots, up / down to the other side's first target", async () => {
      game.override.battleStyle("double");
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER);
      expect(game.scene.currentBattle.getBattlerCount()).toBe(2);
      // the facing foe of the right slot is ENEMY_2, but a double battle still goes to the first foe
      expect(
        await runTable(MoveId.TACKLE, [
          [0, ENEMY, B.RIGHT, ENEMY_2],
          [0, ENEMY_2, B.RIGHT, ENEMY_2],
          [0, ENEMY_2, B.LEFT, ENEMY],
          [0, ENEMY, B.UP, ENEMY],
          [0, ENEMY, B.DOWN, PLAYER_2],
          [0, ENEMY_2, B.DOWN, PLAYER_2],
          [0, PLAYER_2, B.UP, ENEMY],
          [0, PLAYER_2, B.LEFT, PLAYER_2],
          [0, PLAYER_2, B.RIGHT, PLAYER_2],
          [0, PLAYER_2, B.DOWN, PLAYER_2],
          [1, ENEMY_2, B.DOWN, PLAYER],
          [1, PLAYER, B.UP, ENEMY],
          [1, PLAYER, B.RIGHT, PLAYER],
          [1, ENEMY, B.RIGHT, ENEMY_2],
        ]),
      ).toEqual([]);
      for (const user of [0, 1]) {
        expect((await openTargets(user, MoveId.TACKLE)).handler.getCursor(), `user ${user}`).toBe(ENEMY);
      }
      // Helping Hand: the one ally, nothing to move to
      const helping = await openTargets(0, MoveId.HELPING_HAND);
      expect(helping.handler.getCursor()).toBe(PLAYER_2);
      for (const button of [B.UP, B.DOWN, B.LEFT, B.RIGHT]) {
        expect(helping.handler.processInput(button)).toBe(false);
      }
    });

    it("double: remembers each slot's target as before", async () => {
      game.override.battleStyle("double");
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER);
      game.move.select(MoveId.SPLASH, PLAYER);
      game.move.select(MoveId.SPLASH, PLAYER_2);
      await game.toNextTurn();
      forgetTargets();
      for (const [user, presses, target] of [
        [0, [B.RIGHT], ENEMY_2],
        [1, [B.DOWN], PLAYER],
      ] as const) {
        const { handler, picks } = await openTargets(user, MoveId.TACKLE);
        for (const button of presses) {
          handler.processInput(button);
        }
        handler.processInput(B.ACTION);
        expect(picks).toEqual([[target]]);
      }
      expect((await openTargets(0, MoveId.TACKLE)).handler.getCursor()).toBe(ENEMY_2);
      expect((await openTargets(1, MoveId.TACKLE)).handler.getCursor()).toBe(ENEMY);
    });

    it("single: the one foe, no moves", async () => {
      game.override.battleStyle("single");
      await game.classicMode.startBattle(SpeciesId.BULBASAUR);
      const { handler } = await openTargets(0, MoveId.TACKLE);
      expect(handler.getCursor()).toBe(ENEMY);
      for (const button of [B.UP, B.DOWN, B.LEFT, B.RIGHT]) {
        expect(handler.processInput(button)).toBe(false);
        expect(handler.getCursor()).toBe(ENEMY);
      }
    });
  });

  describe("the command menu", () => {
    const show = async (fieldIndex: number) => {
      // the UI shows a mode again only when it comes from another one
      await game.scene.ui.setMode(UiMode.MESSAGE);
      await game.scene.ui.setMode(UiMode.COMMAND, fieldIndex);
      return game.scene.ui.getHandler() as CommandUiHandler;
    };

    it("remembers a command for each of the three slots", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);

      (await show(0)).setCursor(Command.RUN);
      (await show(1)).setCursor(Command.BALL);
      // the third slot has its own (it shared the second slot's)
      const third = await show(2);
      expect(third.getCursor()).toBe(Command.FIGHT);
      third.setCursor(Command.RUN);
      expect((await show(1)).getCursor()).toBe(Command.BALL);
      expect((await show(0)).getCursor()).toBe(Command.RUN);
      expect((await show(2)).getCursor()).toBe(Command.RUN);

      // moving the cursor with the buttons keeps to the open slot
      const second = await show(1);
      second.processInput(B.LEFT);
      expect(second.getCursor()).toBe(Command.FIGHT);
      expect((await show(2)).getCursor()).toBe(Command.RUN);
      expect((await show(0)).getCursor()).toBe(Command.RUN);

      // the Pokémon command is not kept, per slot
      (await show(2)).setCursor(Command.POKEMON);
      expect((await show(2)).getCursor()).toBe(Command.FIGHT);
      expect((await show(0)).getCursor()).toBe(Command.RUN);
    });

    it("counts a Terastallization planned by either earlier slot", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      game.scene.addModifier(modifierTypes.TERA_ORB().newModifier()!);
      const { preTurnCommands } = game.scene.currentBattle;

      const canTera = async (fieldIndex: number) => (await show(fieldIndex)).canTera();
      expect([await canTera(0), await canTera(1), await canTera(2)]).toEqual([true, true, true]);

      preTurnCommands[PLAYER_2] = { command: Command.TERA };
      expect([await canTera(0), await canTera(1), await canTera(2)]).toEqual([true, true, false]);

      preTurnCommands[PLAYER_2] = { command: Command.FIGHT };
      preTurnCommands[PLAYER] = { command: Command.TERA };
      expect([await canTera(1), await canTera(2)]).toEqual([false, false]);
    });

    it("double: two remembered commands as before", async () => {
      game.override.battleStyle("double");
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER);
      (await show(0)).setCursor(Command.RUN);
      (await show(1)).setCursor(Command.BALL);
      expect((await show(0)).getCursor()).toBe(Command.RUN);
      expect((await show(1)).getCursor()).toBe(Command.BALL);

      game.scene.addModifier(modifierTypes.TERA_ORB().newModifier()!);
      const { preTurnCommands } = game.scene.currentBattle;
      expect((await show(1)).canTera()).toBe(true);
      preTurnCommands[PLAYER] = { command: Command.TERA };
      expect((await show(1)).canTera()).toBe(false);
      expect((await show(0)).canTera()).toBe(true);
    });
  });
});
