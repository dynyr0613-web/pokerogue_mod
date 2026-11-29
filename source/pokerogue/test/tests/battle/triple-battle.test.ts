// Local fork (2026-11-27): stage B part 1 (core) of the Triple Battle challenge (plan
// docs/더블_트리플_챌린지_계획_20261126.md). BattlerIndex is renumbered to six slots (PLAYER 0-2, ENEMY 3-5), the engine
// runs three Pokémon per side, and sessions saved before the renumbering have their battler indexes moved on load.
// The user's rules checked here: "a player with fewer able Pokémon than 3 fights with what they have"; "when one side is
// down to 1 Pokémon it moves to the centre (like doubles); with 2 left they keep their spots"; triples only in the
// Triple Battle challenge (the tests use the test-only "triple" field size override, and the challenge itself where it
// matters).

import { pokerogueApi } from "#api/api";
import { getSessionDataLocalStorageKey } from "#app/account";
import { saveKey } from "#app/constants";
import { speciesDataRegistry } from "#app/global-species-data-registry";
import { getPokemonNameWithAffix } from "#app/messages";
import { bypassLogin } from "#constants/app-constants";
import { EDITION_VERSION, isNewerEditionVersion } from "#constants/edition-version";
import type { PendingHealTag } from "#data/arena-tag";
import { fieldPositionFor } from "#data/battle-format";
import { SeedTag } from "#data/battler-tags";
import { AbilityId } from "#enums/ability-id";
import { ArenaTagSide } from "#enums/arena-tag-side";
import { ArenaTagType } from "#enums/arena-tag-type";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { BattlerTagType } from "#enums/battler-tag-type";
import { Button } from "#enums/buttons";
import { Challenges } from "#enums/challenges";
import { Command } from "#enums/command";
import { FieldPosition } from "#enums/field-position";
import { MoveId } from "#enums/move-id";
import { MoveResult } from "#enums/move-result";
import { MoveUseMode } from "#enums/move-use-mode";
import { PositionalTagType } from "#enums/positional-tag-type";
import { SpeciesId } from "#enums/species-id";
import { StatusEffect } from "#enums/status-effect";
import { UiMode } from "#enums/ui-mode";
import { WeatherType } from "#enums/weather-type";
import type { CommandPhase } from "#phases/command-phase";
import {
  BATTLER_INDEX_LAYOUT,
  migrateSessionBattlerIndexLayout,
  remapOldBattlerIndex,
} from "#system/battler-index-layout";
import { GameManager } from "#test/framework/game-manager";
import type { SessionSaveData } from "#types/save-data";
import type { CommandUiHandler } from "#ui/command-ui-handler";
import { decrypt, encrypt } from "#utils/data";
import {
  areAllies,
  fieldIndexOf,
  isEnemyBattlerIndex,
  isPlayerBattlerIndex,
  toBattlerIndex,
} from "#utils/pokemon-utils";
import fs from "node:fs";
import { AES, enc } from "crypto-js";
import i18next from "i18next";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const PLAYER_SLOTS = [BattlerIndex.PLAYER, BattlerIndex.PLAYER_2, BattlerIndex.PLAYER_3] as const;
const ENEMY_SLOTS = [BattlerIndex.ENEMY, BattlerIndex.ENEMY_2, BattlerIndex.ENEMY_3] as const;
const TRIPLE_SPOTS = [FieldPosition.TRIPLE_LEFT, FieldPosition.TRIPLE_CENTER, FieldPosition.TRIPLE_RIGHT];

describe("Local fork - BattlerIndex helpers (six slots)", () => {
  it("numbers the player's slots 0-2 and the enemy's 3-5", () => {
    expect([BattlerIndex.ATTACKER, ...PLAYER_SLOTS, ...ENEMY_SLOTS]).toEqual([-1, 0, 1, 2, 3, 4, 5]);
  });

  it("tells side and field index of each slot", () => {
    for (const [i, slot] of PLAYER_SLOTS.entries()) {
      expect(isPlayerBattlerIndex(slot)).toBe(true);
      expect(isEnemyBattlerIndex(slot)).toBe(false);
      expect(fieldIndexOf(slot)).toBe(i);
      expect(toBattlerIndex(true, i)).toBe(slot);
    }
    for (const [i, slot] of ENEMY_SLOTS.entries()) {
      expect(isPlayerBattlerIndex(slot)).toBe(false);
      expect(isEnemyBattlerIndex(slot)).toBe(true);
      expect(fieldIndexOf(slot)).toBe(i);
      expect(toBattlerIndex(false, i)).toBe(slot);
    }
    expect(isPlayerBattlerIndex(BattlerIndex.ATTACKER)).toBe(false);
    expect(fieldIndexOf(BattlerIndex.ATTACKER)).toBe(-1);
    expect(areAllies(BattlerIndex.PLAYER, BattlerIndex.PLAYER_3)).toBe(true);
    expect(areAllies(BattlerIndex.ENEMY, BattlerIndex.ENEMY_3)).toBe(true);
    expect(areAllies(BattlerIndex.PLAYER_3, BattlerIndex.ENEMY)).toBe(false);
    expect(areAllies(BattlerIndex.ATTACKER, BattlerIndex.PLAYER)).toBe(false);
  });

  it("lays the field out as before in single and double battles, three spots in a triple battle", () => {
    expect(fieldPositionFor(0, 1, 3)).toBe(FieldPosition.CENTER);
    expect(fieldPositionFor(0, 2, 2)).toBe(FieldPosition.LEFT);
    expect(fieldPositionFor(1, 2, 2)).toBe(FieldPosition.RIGHT);
    expect(fieldPositionFor(0, 2, 1)).toBe(FieldPosition.CENTER);
    expect([0, 1, 2].map(i => fieldPositionFor(i, 3, 3))).toEqual(TRIPLE_SPOTS);
    expect(fieldPositionFor(1, 3, 2)).toBe(FieldPosition.TRIPLE_CENTER);
    // A lone survivor stands in the centre
    expect(fieldPositionFor(0, 3, 1)).toBe(FieldPosition.CENTER);
  });
});

describe("Local fork - Triple Battles (engine)", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .battleStyle("triple")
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

  /** The current CommandPhase */
  function commandPhase(): CommandPhase {
    return game.scene.phaseManager.getCurrentPhase() as CommandPhase;
  }

  function activePlayers() {
    return game.scene.getPlayerField().filter(p => p.isActive(true));
  }

  describe("a 3 vs 3 wild battle", () => {
    it("puts three Pokémon on each side, in battler slots 0-2 and 3-5", async () => {
      await game.classicMode.startBattle(
        SpeciesId.BULBASAUR,
        SpeciesId.CHARMANDER,
        SpeciesId.SQUIRTLE,
        SpeciesId.PIKACHU,
      );
      const battle = game.scene.currentBattle;

      expect(battle.fieldSize).toBe(3);
      expect(battle.double).toBe(true);
      expect(battle.getBattlerCount()).toBe(3);
      expect(battle.enemyParty).toHaveLength(3);

      const field = game.scene.getField();
      expect(field).toHaveLength(6);
      const players = game.scene.getPlayerField();
      const enemies = game.scene.getEnemyField();
      expect(players.map(p => p.species.speciesId)).toEqual([
        SpeciesId.BULBASAUR,
        SpeciesId.CHARMANDER,
        SpeciesId.SQUIRTLE,
      ]);
      expect(enemies).toHaveLength(3);
      for (const [i, p] of players.entries()) {
        expect(p.isActive(true)).toBe(true);
        expect(p.getFieldIndex()).toBe(i);
        expect(p.getBattlerIndex()).toBe(PLAYER_SLOTS[i]);
        expect(field[PLAYER_SLOTS[i]]).toBe(p);
        expect(p.fieldPosition).toBe(TRIPLE_SPOTS[i]);
      }
      for (const [i, e] of enemies.entries()) {
        expect(e.isActive(true)).toBe(true);
        expect(e.getFieldIndex()).toBe(i);
        expect(e.getBattlerIndex()).toBe(ENEMY_SLOTS[i]);
        expect(field[ENEMY_SLOTS[i]]).toBe(e);
        expect(e.fieldPosition).toBe(TRIPLE_SPOTS[i]);
      }
      // The reserve stays in the party
      expect(game.scene.getPlayerParty()[3].isOnField()).toBe(false);
      // Every ally on the same side (getAlly still knows one slot only)
      expect(players[2].getAllies()).toEqual([players[0], players[1]]);
      expect(enemies[0].getAllies()).toEqual([enemies[1], enemies[2]]);
    });

    it("takes a command from each of the three slots and runs them", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);

      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY_3);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_3, BattlerIndex.ENEMY_2);
      await game.phaseInterceptor.to("TurnStartPhase", false);

      const { turnCommands } = game.scene.currentBattle;
      expect(turnCommands[BattlerIndex.PLAYER]?.targets).toEqual([BattlerIndex.ENEMY_3]);
      expect(turnCommands[BattlerIndex.PLAYER_2]?.targets).toEqual([BattlerIndex.ENEMY]);
      expect(turnCommands[BattlerIndex.PLAYER_3]?.targets).toEqual([BattlerIndex.ENEMY_2]);
      // The three enemies chose under their own battler indexes
      for (const slot of ENEMY_SLOTS) {
        expect(turnCommands[slot]?.command).toBe(Command.FIGHT);
      }

      await game.toEndOfTurn();
      const players = game.scene.getPlayerField();
      expect(players[0].getLastXMoves()[0]?.targets).toEqual([BattlerIndex.ENEMY_3]);
      expect(players[1].getLastXMoves()[0]?.targets).toEqual([BattlerIndex.ENEMY]);
      expect(players[2].getLastXMoves()[0]?.targets).toEqual([BattlerIndex.ENEMY_2]);
    });

    it("lets the third slot target an ally and every enemy slot through the target window", async () => {
      // Weak tackles, so every foe stays up for the next turn
      game.override.startingLevel(5).enemyLevel(100);
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_3, BattlerIndex.PLAYER);
      await game.phaseInterceptor.to("TurnStartPhase", false);
      expect(game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER_3]?.targets).toEqual([BattlerIndex.PLAYER]);
      await game.toNextTurn();

      for (const target of ENEMY_SLOTS) {
        game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
        game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
        game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_3, target);
        await game.phaseInterceptor.to("TurnStartPhase", false);
        expect(game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER_3]?.targets).toEqual([target]);
        await game.toNextTurn();
      }
    });

    it("goes back from the third slot's command to the second one", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      let cancelledAt = -1;
      game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
        cancelledAt = commandPhase().getFieldIndex();
        (game.scene.ui.getHandler() as CommandUiHandler).processInput(Button.CANCEL);
      });
      let backTo = -1;
      game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
        backTo = commandPhase().getFieldIndex();
      });
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY_3);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.phaseInterceptor.to("TurnStartPhase", false);

      expect(cancelledAt).toBe(2);
      expect(backTo).toBe(1);
      const { turnCommands } = game.scene.currentBattle;
      expect(turnCommands[BattlerIndex.PLAYER_2]?.targets).toEqual([BattlerIndex.ENEMY_3]);
      expect(turnCommands[BattlerIndex.PLAYER_3]?.command).toBe(Command.FIGHT);
    });

    it("switches the third slot with a reserve from the command menu", async () => {
      await game.classicMode.startBattle(
        SpeciesId.BULBASAUR,
        SpeciesId.CHARMANDER,
        SpeciesId.SQUIRTLE,
        SpeciesId.PIKACHU,
      );
      const squirtle = game.scene.getPlayerField()[2];

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.doSwitchPokemon(3);
      await game.toEndOfTurn();

      const players = game.scene.getPlayerField();
      expect(players[2].species.speciesId).toBe(SpeciesId.PIKACHU);
      expect(players[2].getBattlerIndex()).toBe(BattlerIndex.PLAYER_3);
      expect(players[2].fieldPosition).toBe(FieldPosition.TRIPLE_RIGHT);
      expect(players.every(p => p.isActive(true))).toBe(true);
      expect(squirtle.isOnField()).toBe(false);
      expect(game.scene.getPlayerParty()[3]).toBe(squirtle);
    });

    it("refuses a ball while several wild Pokémon are out", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);

      const phase = commandPhase();
      const queueShowText = vi.spyOn(phase as unknown as { queueShowText: (key: string) => void }, "queueShowText");
      expect(phase.handleCommand(Command.BALL, 0)).toBe(false);
      expect(game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER]).toBeNull();
      // Stage E review fix (2026-11-28): three foes have their own message; a double battle's two keep "2마리"
      expect(queueShowText).toHaveBeenCalledWith("battle:noPokeballMultiTriple");
    });

    it("skips every earlier slot's command when a later slot runs", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const battle = game.scene.currentBattle;
      battle.turnCommands[BattlerIndex.PLAYER] = { command: Command.FIGHT };
      battle.turnCommands[BattlerIndex.PLAYER_2] = { command: Command.FIGHT };

      battle.skipPlayerCommandsBefore(2);
      expect(battle.turnCommands[BattlerIndex.PLAYER]?.skip).toBe(true);
      expect(battle.turnCommands[BattlerIndex.PLAYER_2]?.skip).toBe(true);
      expect(battle.turnCommands[BattlerIndex.PLAYER_3]).toBeNull();

      battle.turnCommands[BattlerIndex.PLAYER] = { command: Command.RUN };
      battle.turnCommands[BattlerIndex.PLAYER_2] = { command: Command.FIGHT, skip: true };
      expect(battle.getEarlierPlayerBallOrRun(2)).toBe(Command.RUN);
      expect(battle.getEarlierPlayerBallOrRun(0)).toBeUndefined();
    });

    // Review fix (2026-11-27): the slot in between had its command set by itself (a locked move), so going back only
    // reached it, it ended at once and the third slot came back: the first slot's choice could not be changed
    it("goes back from the third slot past a slot whose move is locked in, to the first", async () => {
      game.override
        .enemySpecies(SpeciesId.SHUCKLE)
        .enemyLevel(100)
        .moveset([MoveId.SPLASH, MoveId.OUTRAGE, MoveId.TACKLE]);
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const [, charmander] = game.scene.getPlayerField();

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.OUTRAGE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toNextTurn();
      expect(charmander.getMoveQueue()[0]?.move).toBe(MoveId.OUTRAGE);

      const prompts: number[] = [];
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
        prompts.push(commandPhase().getFieldIndex());
        (game.scene.ui.getHandler() as CommandUiHandler).processInput(Button.CANCEL);
      });
      game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
        prompts.push(commandPhase().getFieldIndex());
      });
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY_3);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.phaseInterceptor.to("TurnStartPhase", false);

      expect(prompts).toEqual([2, 0]);
      const { turnCommands } = game.scene.currentBattle;
      expect(turnCommands[BattlerIndex.PLAYER]?.move?.move).toBe(MoveId.TACKLE);
      expect(turnCommands[BattlerIndex.PLAYER]?.targets).toEqual([BattlerIndex.ENEMY_3]);
      // The locked slot keeps its move, the third slot chose again
      expect(turnCommands[BattlerIndex.PLAYER_2]?.move?.move).toBe(MoveId.OUTRAGE);
      expect(turnCommands[BattlerIndex.PLAYER_3]?.move?.move).toBe(MoveId.SPLASH);
    });
  });

  describe("fainting", () => {
    it("brings a reserve into the fainted slot", async () => {
      await game.classicMode.startBattle(
        SpeciesId.BULBASAUR,
        SpeciesId.CHARMANDER,
        SpeciesId.SQUIRTLE,
        SpeciesId.PIKACHU,
      );
      const [, charmander] = game.scene.getPlayerField();
      charmander.hp = 1;

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.move.forceEnemyMove(MoveId.TACKLE, BattlerIndex.PLAYER_2);
      await game.move.forceEnemyMove(MoveId.SPLASH);
      await game.move.forceEnemyMove(MoveId.SPLASH);
      game.doSelectPartyPokemon(3);
      await game.toNextTurn();

      expect(charmander).toHaveFainted();
      const players = game.scene.getPlayerField();
      expect(players.map(p => p.species.speciesId)).toEqual([
        SpeciesId.BULBASAUR,
        SpeciesId.PIKACHU,
        SpeciesId.SQUIRTLE,
      ]);
      expect(players.every(p => p.isActive(true))).toBe(true);
      expect(players[1].getBattlerIndex()).toBe(BattlerIndex.PLAYER_2);
      expect(players[1].fieldPosition).toBe(FieldPosition.TRIPLE_CENTER);
    });

    it("keeps two survivors in their own slots, and goes back past the empty slot", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const [bulbasaur, charmander, squirtle] = game.scene.getPlayerField();
      charmander.hp = 1;

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.move.forceEnemyMove(MoveId.TACKLE, BattlerIndex.PLAYER_2);
      await game.move.forceEnemyMove(MoveId.SPLASH);
      await game.move.forceEnemyMove(MoveId.SPLASH);
      await game.toNextTurn();

      expect(charmander).toHaveFainted();
      expect(game.scene.getPlayerParty().slice(0, 3)).toEqual([bulbasaur, charmander, squirtle]);
      expect(bulbasaur.fieldPosition).toBe(FieldPosition.TRIPLE_LEFT);
      expect(squirtle.fieldPosition).toBe(FieldPosition.TRIPLE_RIGHT);
      expect(squirtle.getBattlerIndex()).toBe(BattlerIndex.PLAYER_3);

      // Only the two survivors choose; the third slot's back goes to the first
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      let backTo = -1;
      game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
        expect(commandPhase().getFieldIndex()).toBe(2);
        (game.scene.ui.getHandler() as CommandUiHandler).processInput(Button.CANCEL);
      });
      game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
        backTo = commandPhase().getFieldIndex();
      });
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_3, BattlerIndex.ENEMY);
      await game.phaseInterceptor.to("TurnStartPhase", false);
      expect(backTo).toBe(0);
      expect(game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER_2]).toBeNull();
      expect(game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER_3]?.targets).toEqual([BattlerIndex.ENEMY]);
    });

    it("moves a lone survivor to the centre and into the first slot", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const [bulbasaur, charmander, squirtle] = game.scene.getPlayerField();
      bulbasaur.hp = 1;
      charmander.hp = 1;

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.move.forceEnemyMove(MoveId.TACKLE, BattlerIndex.PLAYER);
      await game.move.forceEnemyMove(MoveId.TACKLE, BattlerIndex.PLAYER_2);
      await game.move.forceEnemyMove(MoveId.SPLASH);
      await game.toNextTurn();

      expect(bulbasaur).toHaveFainted();
      expect(charmander).toHaveFainted();
      expect(game.scene.getPlayerParty()[0]).toBe(squirtle);
      expect(squirtle.getBattlerIndex()).toBe(BattlerIndex.PLAYER);
      expect(squirtle.fieldPosition).toBe(FieldPosition.CENTER);
      expect(activePlayers()).toEqual([squirtle]);

      // It fights on alone: one command, against the three foes
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY_3);
      await game.toEndOfTurn();
      expect(squirtle.getLastXMoves()[0]?.targets).toEqual([BattlerIndex.ENEMY_3]);
    });

    // Review fix (2026-11-27): the lone survivor moved into slot 0 while the first slot's FaintPhase (which holds the
    // slot, not the Pokémon) was still waiting, so that FaintPhase found the survivor there and the faint was skipped
    it("faints both of two Pokémon that go down at the end of a turn before the survivor moves to the first slot", async () => {
      game.override.weather(WeatherType.SANDSTORM).enemySpecies(SpeciesId.GEODUDE);
      await game.classicMode.startBattle(SpeciesId.SNORLAX, SpeciesId.JOLTEON, SpeciesId.GEODUDE);
      const [snorlax, jolteon, geodude] = game.scene.getPlayerField();
      snorlax.hp = 1;
      jolteon.hp = 1;

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toNextTurn();

      for (const fainted of [jolteon, snorlax]) {
        expect(fainted).toHaveFainted();
        expect(fainted.status?.effect).toBe(StatusEffect.FAINT);
        expect(fainted.isOnField()).toBe(false);
        expect(game).toHaveShownMessage(
          i18next.t("battle:fainted", { pokemonNameWithAffix: getPokemonNameWithAffix(fainted) }),
        );
      }
      expect(game.scene.getPlayerParty()[0]).toBe(geodude);
      expect(geodude.fieldPosition).toBe(FieldPosition.CENTER);
      expect(activePlayers()).toEqual([geodude]);
    });

    it("faints an Explosion user and the ally it took down before the survivor moves to the first slot", async () => {
      game.override.enemySpecies(SpeciesId.GASTLY).moveset([MoveId.SPLASH, MoveId.EXPLOSION]);
      await game.classicMode.startBattle(SpeciesId.SNORLAX, SpeciesId.JOLTEON, SpeciesId.GENGAR);
      const [snorlax, jolteon, gengar] = game.scene.getPlayerField();
      jolteon.hp = 1;

      game.move.select(MoveId.EXPLOSION, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      game.setTurnOrder([...PLAYER_SLOTS, ...ENEMY_SLOTS]);
      await game.toNextTurn();

      for (const fainted of [snorlax, jolteon]) {
        expect(fainted).toHaveFainted();
        expect(fainted.status?.effect).toBe(StatusEffect.FAINT);
        expect(fainted.isOnField()).toBe(false);
      }
      expect(game.scene.getPlayerParty()[0]).toBe(gengar);
      expect(gengar.fieldPosition).toBe(FieldPosition.CENTER);
      expect(activePlayers()).toEqual([gengar]);
    });

    // Stage E review fix (2026-11-28): the survivor moved into slot 0 mid-turn while a slower foe's move (and a pending
    // Wish) still aimed at its old slot, where the fainted Pokémon of slot 0 now stood: the move failed, the Wish was lost
    it("keeps the foes' queued moves and a pending Wish on the survivor after it moves into the first slot", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SNORLAX);
      const [bulbasaur, charmander, snorlax] = game.scene.getPlayerField();
      bulbasaur.hp = 1;
      charmander.hp = 1;
      game.scene.arena.positionalTagManager.addTag({
        tagType: PositionalTagType.WISH,
        turnCount: 3,
        targetIndex: BattlerIndex.PLAYER_3,
        healHp: 1,
        pokemonName: "Snorlax",
      });

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.move.forceEnemyMove(MoveId.TACKLE, BattlerIndex.PLAYER);
      await game.move.forceEnemyMove(MoveId.TACKLE, BattlerIndex.PLAYER_2);
      await game.move.forceEnemyMove(MoveId.TACKLE, BattlerIndex.PLAYER_3);
      game.setTurnOrder([...ENEMY_SLOTS, ...PLAYER_SLOTS]);
      await game.toNextTurn();

      expect(bulbasaur).toHaveFainted();
      expect(charmander).toHaveFainted();
      expect(game.scene.getPlayerParty()[0]).toBe(snorlax);
      expect(snorlax.getBattlerIndex()).toBe(BattlerIndex.PLAYER);
      const thirdFoe = game.scene.getEnemyField()[2];
      expect(thirdFoe.getLastXMoves()[0]?.targets).toEqual([BattlerIndex.PLAYER]);
      expect(thirdFoe.getLastXMoves()[0]?.result).toBe(MoveResult.SUCCESS);
      expect(snorlax.hp).toBeLessThan(snorlax.getMaxHp());
      expect(game.scene.arena.positionalTagManager.tags.map(t => t.targetIndex)).toEqual([BattlerIndex.PLAYER]);
    });
  });

  // Review fix (2026-11-27): the next wild wave of the same biome kept slot 1's fainted Pokémon in the wanted field
  // and pulled the survivor of slot 2 into slot 1 (recalled and sent out again, its entry abilities again)
  describe("a new wave in the same biome after a slot fainted", () => {
    /** Charmander (slot 1) faints on turn 1, the wave is won on turn 2 */
    async function faintSlot1AndWin(): Promise<void> {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const [, charmander] = game.scene.getPlayerField();
      charmander.hp = 1;
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.move.forceEnemyMove(MoveId.TACKLE, BattlerIndex.PLAYER_2);
      await game.move.forceEnemyMove(MoveId.SPLASH);
      await game.move.forceEnemyMove(MoveId.SPLASH);
      await game.toNextTurn();
      expect(charmander).toHaveFainted();

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.doKillOpponents();
      await game.phaseInterceptor.to("BattleEndPhase");
    }

    it("keeps the two survivors in their slots, the middle one empty", async () => {
      await faintSlot1AndWin();
      const [bulbasaur, charmander, squirtle] = game.scene.getPlayerParty();
      const leaveField = vi.spyOn(squirtle, "leaveField");

      game.doSelectModifier();
      await game.toNextWave();

      expect(game.scene.currentBattle.waveIndex).toBe(4);
      expect(leaveField).not.toHaveBeenCalled();
      expect(game.scene.getPlayerParty()).toEqual([bulbasaur, charmander, squirtle]);
      expect(activePlayers()).toEqual([bulbasaur, squirtle]);
      expect(squirtle.getBattlerIndex()).toBe(BattlerIndex.PLAYER_3);
      expect(squirtle.fieldPosition).toBe(FieldPosition.TRIPLE_RIGHT);
    });

    it("fills the middle slot from a new reserve and leaves the third slot's survivor out", async () => {
      await faintSlot1AndWin();
      const [bulbasaur, charmander, squirtle] = game.scene.getPlayerParty();
      const leaveField = vi.spyOn(squirtle, "leaveField");
      // A Pokémon joins the party after the battle (as a catch would)
      const pikachu = game.scene.addPlayerPokemon(speciesDataRegistry.getSpecies(SpeciesId.PIKACHU), 50);
      game.scene.getPlayerParty().push(pikachu);

      game.doSelectModifier();
      await game.toNextWave();

      expect(leaveField).not.toHaveBeenCalled();
      expect(game.scene.getPlayerField()).toEqual([bulbasaur, pikachu, squirtle]);
      expect(activePlayers()).toEqual([bulbasaur, pikachu, squirtle]);
      expect(game.scene.getPlayerParty()[3]).toBe(charmander);
      expect(game.scene.getPlayerField().map(p => p.fieldPosition)).toEqual(TRIPLE_SPOTS);
    });
  });

  describe("with fewer Pokémon than slots", () => {
    it("fights 2 vs 3 with two Pokémon", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER);

      expect(game.scene.currentBattle.getBattlerCount()).toBe(3);
      expect(activePlayers().map(p => p.getBattlerIndex())).toEqual([BattlerIndex.PLAYER, BattlerIndex.PLAYER_2]);
      expect(game.scene.getEnemyField().filter(p => p.isActive(true))).toHaveLength(3);

      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY_2);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY_3);
      await game.toEndOfTurn();
      const [bulbasaur, charmander] = game.scene.getPlayerField();
      expect(bulbasaur.getLastXMoves()[0]?.result).toBe(MoveResult.SUCCESS);
      expect(charmander.getLastXMoves()[0]?.targets).toEqual([BattlerIndex.ENEMY_3]);
    });

    it("fights 1 vs 3 with one Pokémon, in the centre", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR);

      const [bulbasaur] = activePlayers();
      expect(activePlayers()).toHaveLength(1);
      expect(bulbasaur.fieldPosition).toBe(FieldPosition.CENTER);
      expect(game.scene.getEnemyField().filter(p => p.isActive(true))).toHaveLength(3);

      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY_2);
      await game.toEndOfTurn();
      expect(bulbasaur.getLastXMoves()[0]?.targets).toEqual([BattlerIndex.ENEMY_2]);
    });

    it("wins the wave once all three wild Pokémon are down, and goes on 3 vs 3", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const players = game.scene.getPlayerField();

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.doKillOpponents();
      await game.phaseInterceptor.to("BattleEndPhase");
      expect(game.scene.getEnemyParty().every(p => p.isFainted())).toBe(true);

      game.doSelectModifier();
      await game.toNextWave();
      expect(game.scene.currentBattle.waveIndex).toBe(4);
      expect(game.scene.currentBattle.getBattlerCount()).toBe(3);
      expect(game.scene.getPlayerField()).toEqual(players);
      expect(players.map(p => p.fieldPosition)).toEqual(TRIPLE_SPOTS);
      expect(players.every(p => p.isActive(true))).toBe(true);
      expect(game.scene.getEnemyField().filter(p => p.isActive(true))).toHaveLength(3);
    });
  });

  describe("the Triple Battle challenge", () => {
    beforeEach(() => {
      game.override.battleStyle(null);
      game.challengeMode.addChallenge(Challenges.TRIPLE_BATTLE, 1, 0);
    });

    it("makes a wild battle 3 vs 3 and keeps it triple when the session is reloaded", async () => {
      await game.challengeMode.startBattle(SpeciesId.MAGIKARP, SpeciesId.FEEBAS, SpeciesId.BIDOOF, SpeciesId.SHINX);
      expect(game.scene.currentBattle.fieldSize).toBe(3);
      expect(game.scene.currentBattle.challengeFieldSize).toBe(3);
      expect(activePlayers()).toHaveLength(3);
      expect(game.scene.getEnemyField().filter(p => p.isActive(true))).toHaveLength(3);
      const enemyIds = game.scene.getEnemyParty().map(p => p.id);

      await game.reload.reloadSession();

      expect(game.scene.currentBattle.fieldSize).toBe(3);
      expect(game.scene.currentBattle.getBattlerCount()).toBe(3);
      expect(activePlayers()).toHaveLength(3);
      expect(game.scene.getEnemyParty().map(p => p.id)).toEqual(enemyIds);
      expect(game.scene.getEnemyField().map(p => p.getBattlerIndex())).toEqual([...ENEMY_SLOTS]);
    });
  });
});

describe("Local fork - double battles keep their slots under the new numbers", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .battleStyle("double")
      .battleType(BattleType.WILD)
      .enemySpecies(SpeciesId.MAGIKARP)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .ability(AbilityId.BALL_FETCH)
      .moveset([MoveId.SPLASH, MoveId.TACKLE]);
  });

  it("fills slots 0, 1, 3 and 4 and leaves the third slots empty", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
    const field = game.scene.getField();
    expect(field).toHaveLength(6);
    expect(field[BattlerIndex.PLAYER_3]).toBeNull();
    expect(field[BattlerIndex.ENEMY_3]).toBeNull();
    expect(game.scene.getField(true).map(p => p.getBattlerIndex())).toEqual([
      BattlerIndex.PLAYER,
      BattlerIndex.PLAYER_2,
      BattlerIndex.ENEMY,
      BattlerIndex.ENEMY_2,
    ]);
    expect(game.scene.getPlayerField().map(p => p.fieldPosition)).toEqual([FieldPosition.LEFT, FieldPosition.RIGHT]);
    expect(game.scene.getEnemyField().map(p => p.fieldPosition)).toEqual([FieldPosition.LEFT, FieldPosition.RIGHT]);

    game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY_2);
    game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY);
    await game.toEndOfTurn();
    const [bulbasaur, charmander] = game.scene.getPlayerField();
    expect(bulbasaur.getLastXMoves()[0]?.targets).toEqual([BattlerIndex.ENEMY_2]);
    expect(charmander.getLastXMoves()[0]?.targets).toEqual([BattlerIndex.ENEMY]);
  });
});

// Review fix (2026-11-27): SwitchSummonPhase's turn count compensation reads `turnCommands[fieldIndex]` in single and
// double battles as before (for an enemy's switch that is the player's command in the same slot, an upstream quirk
// that decides Fake Out and the AI's scoring of every enemy switch-in in Classic, Endless and Daily); a triple battle
// reads the switching side's own command
describe("Local fork - the turn count of an enemy trainer's switch-in", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .battleType(BattleType.TRAINER)
      .startingWave(25)
      .startingLevel(100)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .ability(AbilityId.BALL_FETCH)
      .moveset([MoveId.SPLASH]);
  });

  it.each([
    { style: "single", party: [SpeciesId.SNORLAX] },
    { style: "double", party: [SpeciesId.SNORLAX, SpeciesId.MAGIKARP] },
  ] as const)(
    "is not made up for in a $style battle while the player's slot fights (as before)",
    async ({ style, party }) => {
      game.override.battleStyle(style);
      await game.classicMode.startBattle(...party);
      const leadId = game.scene.getEnemyField()[0].id;

      game.forceEnemyToSwitch();
      for (const [i] of party.entries()) {
        game.move.select(MoveId.SPLASH, i as BattlerIndex.PLAYER | BattlerIndex.PLAYER_2);
      }
      await game.toNextTurn();

      const switchedIn = game.scene.getEnemyField()[0];
      expect(switchedIn.id).not.toBe(leadId);
      expect(switchedIn.summonData.turnCount).toBe(2);
      expect(switchedIn.summonData.waveTurnCount).toBe(2);
    },
  );

  it("is made up for in a triple battle (the enemy's own switch command)", async () => {
    game.override.battleStyle("triple").startingWave(145);
    await game.classicMode.startBattle(SpeciesId.SNORLAX, SpeciesId.MAGIKARP, SpeciesId.FEEBAS);
    const leadId = game.scene.getEnemyField()[0].id;

    game.forceEnemyToSwitch();
    for (const slot of [BattlerIndex.PLAYER, BattlerIndex.PLAYER_2, BattlerIndex.PLAYER_3] as const) {
      game.move.select(MoveId.SPLASH, slot);
    }
    await game.toNextTurn();

    const switchedIn = game.scene.getEnemyField()[0];
    expect(switchedIn.id).not.toBe(leadId);
    expect(switchedIn.summonData.turnCount).toBe(1);
    expect(switchedIn.summonData.waveTurnCount).toBe(1);
  });
});

/** Old four-slot numbers of the enemy slots (what a session written before the renumbering holds) */
const OLD_ENEMY = 2;
const OLD_ENEMY_2 = 3;

describe("Local fork - the battler index layout migration of sessions", () => {
  it("remaps the old enemy slots only", () => {
    expect([-1, 0, 1, 2, 3].map(remapOldBattlerIndex)).toEqual([-1, 0, 1, 3, 4]);
    expect(remapOldBattlerIndex("2")).toBe("2");
  });

  it("moves an old session's targets, Leech Seed source, pending heals and positional tags once", () => {
    const session: Record<string, any> = {
      party: [
        {
          summonData: {
            moveQueue: [{ move: MoveId.TACKLE, targets: [OLD_ENEMY_2], useMode: MoveUseMode.NORMAL }],
            moveHistory: [
              { move: MoveId.TACKLE, targets: [OLD_ENEMY], useMode: MoveUseMode.NORMAL },
              { move: MoveId.EARTHQUAKE, targets: [1, OLD_ENEMY, OLD_ENEMY_2], useMode: MoveUseMode.NORMAL },
              { move: MoveId.COUNTER, targets: [-1], useMode: MoveUseMode.NORMAL },
            ],
            tags: [{ tagType: BattlerTagType.SEEDED, sourceIndex: OLD_ENEMY_2 }, { tagType: BattlerTagType.CONFUSED }],
          },
        },
      ],
      enemyParty: [
        { summonData: { moveHistory: [{ move: MoveId.TACKLE, targets: [0], useMode: MoveUseMode.NORMAL }] } },
        { summonData: { moveQueue: [], moveHistory: [], tags: [] } },
        {},
      ],
      arena: {
        tags: [
          { tagType: ArenaTagType.PENDING_HEAL, pendingHeals: { 0: ["p"], [OLD_ENEMY]: ["e"], [OLD_ENEMY_2]: ["e2"] } },
          { tagType: ArenaTagType.SPIKES, layers: 1 },
        ],
        positionalTags: [
          { tagType: PositionalTagType.WISH, targetIndex: OLD_ENEMY, turnCount: 2 },
          { tagType: PositionalTagType.DELAYED_ATTACK, targetIndex: 1, turnCount: 1 },
        ],
      },
    };

    expect(migrateSessionBattlerIndexLayout(session)).toBe(true);
    expect(session.battlerIndexLayout).toBe(BATTLER_INDEX_LAYOUT);
    const summon = session.party[0].summonData;
    expect(summon.moveQueue[0].targets).toEqual([BattlerIndex.ENEMY_2]);
    expect(summon.moveHistory.map((m: { targets: number[] }) => m.targets)).toEqual([
      [BattlerIndex.ENEMY],
      [BattlerIndex.PLAYER_2, BattlerIndex.ENEMY, BattlerIndex.ENEMY_2],
      [BattlerIndex.ATTACKER],
    ]);
    expect(summon.tags[0].sourceIndex).toBe(BattlerIndex.ENEMY_2);
    expect(session.enemyParty[0].summonData.moveHistory[0].targets).toEqual([BattlerIndex.PLAYER]);
    expect(session.arena.tags[0].pendingHeals).toEqual({
      [BattlerIndex.PLAYER]: ["p"],
      [BattlerIndex.ENEMY]: ["e"],
      [BattlerIndex.ENEMY_2]: ["e2"],
    });
    expect(session.arena.positionalTags.map((t: { targetIndex: number }) => t.targetIndex)).toEqual([
      BattlerIndex.ENEMY,
      BattlerIndex.PLAYER_2,
    ]);

    // Idempotent: a second load changes nothing
    const once = JSON.stringify(session);
    expect(migrateSessionBattlerIndexLayout(session)).toBe(false);
    expect(JSON.stringify(session)).toBe(once);
  });

  it("leaves a session already in the current layout untouched", () => {
    const session: Record<string, any> = {
      battlerIndexLayout: BATTLER_INDEX_LAYOUT,
      party: [{ summonData: { moveHistory: [{ targets: [BattlerIndex.ENEMY] }] } }],
      enemyParty: [],
      arena: { tags: [], positionalTags: [{ targetIndex: BattlerIndex.ENEMY_2 }] },
    };
    const before = JSON.stringify(session);
    expect(migrateSessionBattlerIndexLayout(session)).toBe(false);
    expect(JSON.stringify(session)).toBe(before);
  });
});

describe("Local fork - loading sessions saved before the renumbering", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .battleStyle("double")
      .battleType(BattleType.WILD)
      .startingWave(3)
      .enemySpecies(SpeciesId.MAGIKARP)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .ability(AbilityId.BALL_FETCH)
      .moveset([MoveId.SPLASH, MoveId.TACKLE]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const sessionReplacer = (_k: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);

  /**
   * A double battle's session as this edition saves it, with a target on each enemy slot, Leech Seed from the second
   * enemy, a pending Healing Wish and a Wish on enemy slots
   */
  async function savedSessionWithSlots(): Promise<Record<string, any>> {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
    const [bulbasaur, charmander] = game.scene.getPlayerField();
    const [, magikarp2] = game.scene.getEnemyField();
    bulbasaur.pushMoveHistory({ move: MoveId.TACKLE, targets: [BattlerIndex.ENEMY], useMode: MoveUseMode.NORMAL });
    charmander.pushMoveQueue({ move: MoveId.TACKLE, targets: [BattlerIndex.ENEMY_2], useMode: MoveUseMode.NORMAL });
    const seed = new SeedTag(magikarp2.id);
    (seed as { sourceIndex: BattlerIndex }).sourceIndex = magikarp2.getBattlerIndex();
    bulbasaur.summonData.tags.push(seed);
    game.scene.arena.addTag(ArenaTagType.PENDING_HEAL, 0, undefined, magikarp2.id, ArenaTagSide.BOTH, true);
    const pending = game.scene.arena.getTag(ArenaTagType.PENDING_HEAL) as PendingHealTag;
    pending.queueHeal(BattlerIndex.ENEMY, {
      sourceId: magikarp2.id,
      moveId: MoveId.HEALING_WISH,
      restorePP: false,
      healMessage: "",
    });
    game.scene.arena.positionalTagManager.addTag({
      tagType: PositionalTagType.WISH,
      turnCount: 2,
      targetIndex: BattlerIndex.ENEMY_2,
      healHp: 10,
      pokemonName: "Magikarp",
    });
    return JSON.parse(JSON.stringify(game.scene.gameData.getSessionSaveData(), sessionReplacer));
  }

  /** The same session as an edition before the renumbering wrote it: no marker, the old enemy numbers */
  function asOldLayout(session: Record<string, any>): Record<string, any> {
    const old = structuredClone(session);
    delete old.battlerIndexLayout;
    const oldNumbers: Record<number, number> = { [BattlerIndex.ENEMY]: OLD_ENEMY, [BattlerIndex.ENEMY_2]: OLD_ENEMY_2 };
    const back = (t: number) => oldNumbers[t] ?? t;
    for (const p of [...old.party, ...old.enemyParty]) {
      for (const key of ["moveQueue", "moveHistory"]) {
        for (const m of p.summonData?.[key] ?? []) {
          m.targets = m.targets.map(back);
        }
      }
      for (const tag of p.summonData?.tags ?? []) {
        if (typeof tag.sourceIndex === "number") {
          tag.sourceIndex = back(tag.sourceIndex);
        }
      }
    }
    for (const tag of old.arena.tags) {
      if (tag.pendingHeals) {
        tag.pendingHeals = Object.fromEntries(
          Object.entries(tag.pendingHeals).map(([k, v]) => [String(back(Number(k))), v]),
        );
      }
    }
    for (const tag of old.arena.positionalTags) {
      tag.targetIndex = back(tag.targetIndex);
    }
    return old;
  }

  it("writes the layout marker on every save", async () => {
    const session = await savedSessionWithSlots();
    expect(session.battlerIndexLayout).toBe(BATTLER_INDEX_LAYOUT);
  });

  it("remaps an old session on load (GameData.parseSessionData) and leaves a new one as it is", async () => {
    const current = await savedSessionWithSlots();
    const old = asOldLayout(current);
    expect(old.party[0].summonData.moveHistory.at(-1).targets).toEqual([OLD_ENEMY]);

    const { gameData } = game.scene;
    const loaded = gameData.parseSessionData(JSON.stringify(old));
    expect(loaded.battlerIndexLayout).toBe(BATTLER_INDEX_LAYOUT);
    expect(loaded.party[0].summonData.moveHistory.at(-1)?.targets).toEqual([BattlerIndex.ENEMY]);
    expect(loaded.party[1].summonData.moveQueue.at(-1)?.targets).toEqual([BattlerIndex.ENEMY_2]);
    const seed = loaded.party[0].summonData.tags.find(t => t.tagType === BattlerTagType.SEEDED) as SeedTag;
    expect(seed.sourceIndex).toBe(BattlerIndex.ENEMY_2);
    const pending = loaded.arena.tags.find(t => t.tagType === ArenaTagType.PENDING_HEAL) as PendingHealTag;
    expect(Object.keys(pending.pendingHeals)).toEqual([String(BattlerIndex.ENEMY)]);
    expect(loaded.arena.positionalTags.map(t => t.targetIndex)).toEqual([BattlerIndex.ENEMY_2]);

    // The session saved by this edition comes back exactly as it was saved
    const again = gameData.parseSessionData(JSON.stringify(current));
    expect(JSON.parse(JSON.stringify(again, sessionReplacer))).toEqual(
      JSON.parse(JSON.stringify(gameData.parseSessionData(JSON.stringify(current)), sessionReplacer)),
    );
    expect(again.party[0].summonData.moveHistory.at(-1)?.targets).toEqual([BattlerIndex.ENEMY]);
    expect(again.arena.positionalTags.map(t => t.targetIndex)).toEqual([BattlerIndex.ENEMY_2]);
  });

  // Stage E review fix (2026-11-28): the load list naming an unnamed slot (renameSession) and Save and Quit on the first
  // wave of a continued run wrote a moved session back with its old editionVersion, so the 1.2.0 app opened it in the
  // new numbers (and saved it without the marker, moved again when it came back here)
  it("stamps a moved session with this edition, also when renaming writes it back", async () => {
    const current = await savedSessionWithSlots();
    const old = { ...asOldLayout(current), editionVersion: "1.2.0" };
    const { gameData } = game.scene;

    expect(gameData.parseSessionData(JSON.stringify(old)).editionVersion).toBe(EDITION_VERSION);
    // A session already in the new layout keeps the edition that wrote it
    const marked = { ...current, editionVersion: "1.2.0" };
    expect(gameData.parseSessionData(JSON.stringify(marked)).editionVersion).toBe("1.2.0");

    vi.spyOn(pokerogueApi.savedata.session, "update").mockResolvedValue("");
    vi.spyOn(pokerogueApi.account, "getInfo").mockResolvedValue([
      { username: "Guest", lastSessionSlot: 0, discordId: "", googleId: "", hasAdminRole: false },
      200,
    ]);
    const key = getSessionDataLocalStorageKey(0);
    localStorage.setItem(key, encrypt(JSON.stringify(old), bypassLogin));
    try {
      expect(await gameData.renameSession(0, "Endless")).toBe(true);
      const written = JSON.parse(decrypt(localStorage.getItem(key)!, bypassLogin));
      expect(written.name).toBe("Endless");
      expect(written.battlerIndexLayout).toBe(BATTLER_INDEX_LAYOUT);
      expect(written.editionVersion).toBe(EDITION_VERSION);
      // ... which the 1.2.0 app refuses (A3)
      expect(isNewerEditionVersion(written.editionVersion, "1.2.0")).toBe(true);
    } finally {
      localStorage.removeItem(key);
    }
  });

  // Review fix (2026-11-27): the run history entry had no marker, so the run history / run info screens remapped its
  // (already new) indexes a second time on parseSessionData
  it("marks a run history entry, so its targets come back as they were", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER);
    const [bulbasaur, charmander] = game.scene.getPlayerField();
    bulbasaur.pushMoveHistory({ move: MoveId.TACKLE, targets: [BattlerIndex.ENEMY], useMode: MoveUseMode.NORMAL });
    charmander.pushMoveHistory({ move: MoveId.TACKLE, targets: [BattlerIndex.ENEMY_2], useMode: MoveUseMode.NORMAL });

    const gameOver = game.scene.phaseManager.create("GameOverPhase");
    const entry: SessionSaveData = await (
      gameOver as unknown as { getRunHistoryEntry(): Promise<SessionSaveData> }
    ).getRunHistoryEntry();
    expect(entry.battlerIndexLayout).toBe(BATTLER_INDEX_LAYOUT);

    // What the run history screen does with it
    const shown = game.scene.gameData.parseSessionData(JSON.stringify(entry, sessionReplacer));
    expect(shown.party[0].summonData.moveHistory.at(-1)?.targets).toEqual([BattlerIndex.ENEMY]);
    expect(shown.party[1].summonData.moveHistory.at(-1)?.targets).toEqual([BattlerIndex.ENEMY_2]);
  });

  it("continues an old Endless session (the fork's 1.1.0 / 1.2.0 format) with its slots moved", async () => {
    await game.classicMode.startBattle(SpeciesId.FEEBAS);
    vi.spyOn(game.scene.ui, "shouldSkipDialogue").mockReturnValue(true);
    const raw = JSON.parse(
      AES.decrypt(fs.readFileSync("./test/utils/saves/fork-1.1.0-session.prsv", "utf8"), saveKey).toString(enc.Utf8),
    ) as Record<string, any>;
    expect(raw.battlerIndexLayout).toBeUndefined();

    // What a wave of the old edition leaves behind: Charizard's last target and Leech Seed from the enemy's slot 2,
    // a Wish on the enemy's first slot
    const [charizard] = raw.party;
    const enemyLead = raw.enemyParty[0];
    charizard.summonData ??= {};
    charizard.summonData.moveHistory = [
      { move: MoveId.FLAMETHROWER, targets: [OLD_ENEMY], useMode: MoveUseMode.NORMAL, result: MoveResult.SUCCESS },
    ];
    charizard.summonData.tags = [
      JSON.parse(JSON.stringify(Object.assign(new SeedTag(enemyLead.id), { sourceIndex: OLD_ENEMY }))),
    ];
    raw.arena.positionalTags = [
      { tagType: PositionalTagType.WISH, turnCount: 2, targetIndex: OLD_ENEMY, healHp: 10, pokemonName: "x" },
    ];

    const session: SessionSaveData = game.scene.gameData.parseSessionData(JSON.stringify(raw));
    expect(session.battlerIndexLayout).toBe(BATTLER_INDEX_LAYOUT);
    expect(session.party[0].summonData.moveHistory[0].targets).toEqual([BattlerIndex.ENEMY]);
    expect((session.party[0].summonData.tags[0] as SeedTag).sourceIndex).toBe(BattlerIndex.ENEMY);
    expect(session.arena.positionalTags[0].targetIndex).toBe(BattlerIndex.ENEMY);

    game.reload["sessionData"] = session;
    await game.reload.reloadSession();
    expect(game.scene.currentBattle.waveIndex).toBe(1234);
    expect(game.scene.arena.positionalTagManager.tags.map(t => t.targetIndex)).toEqual([BattlerIndex.ENEMY]);
    // Saved again, it carries the marker and the new numbers
    const resaved = game.scene.gameData.getSessionSaveData();
    expect(resaved.battlerIndexLayout).toBe(BATTLER_INDEX_LAYOUT);
    expect(resaved.arena.positionalTags.map(t => t.targetIndex)).toEqual([BattlerIndex.ENEMY]);
  });
});
