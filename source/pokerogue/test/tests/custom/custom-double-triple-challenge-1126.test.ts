// Local fork (2026-11-26): stage A of the Double Battle / Triple Battle challenges (plan
// docs/더블_트리플_챌린지_계획_20261126.md). The user: "더블 배틀 챌린지 추가하고, 챌린지 한정 트리플 배틀(트리플 배틀
// 챌린지에서만)도 추가해보죠". Every battle of a challenge run is double (wild, trainers, gym leaders, rival, the fork's
// boss trainers, Mystery Encounter battles, the final boss); a boss wave is one boss and a normal wild Pokémon; the
// Lures leave the rewards; the Triple Battle challenge asked for 3 but ran as a double until stage B (local fork
// (2026-11-27): stage B lifted the engine to three per side, test/tests/battle/triple-battle.test.ts). Runs without the
// challenges behave exactly as before (same seeds, same battles).

import { getGameMode } from "#app/game-mode";
import {
  CHALLENGE_FIELD_SIZES,
  challengeFieldSizeOf,
  decideFieldSize,
  decideMysteryEncounterFieldSize,
  ENGINE_MAX_FIELD_SIZE,
  engineFieldSize,
  type FieldSizeInput,
  fieldSizeOfSavedBattle,
  savedBattleDouble,
  wildEnemyCount,
} from "#data/battle-format";
import { allChallenges, copyChallenge, DoubleBattleChallenge, TripleBattleChallenge } from "#data/challenge";
import { modifierTypes } from "#data/data-lists";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { BiomeId } from "#enums/biome-id";
import { Button } from "#enums/buttons";
import { ChallengeCategory } from "#enums/challenge-category";
import { ChallengeType } from "#enums/challenge-type";
import { Challenges } from "#enums/challenges";
import { Command } from "#enums/command";
import { GameModes } from "#enums/game-modes";
import { ModifierPoolType } from "#enums/modifier-pool-type";
import { ModifierTier } from "#enums/modifier-tier";
import { MoveId } from "#enums/move-id";
import { MysteryEncounterType } from "#enums/mystery-encounter-type";
import { SpeciesId } from "#enums/species-id";
import { TrainerType } from "#enums/trainer-type";
import { TrainerVariant } from "#enums/trainer-variant";
import { UiMode } from "#enums/ui-mode";
import { EnemyPokemon, type Pokemon } from "#field/pokemon";
import { Trainer } from "#field/trainer";
import {
  getPlayerModifierTypeOptions,
  ModifierTypeOption,
  regenerateModifierPoolThresholds,
  WeightedModifierType,
} from "#modifiers/modifier-type";
import * as MysteryEncounters from "#mystery-encounters/mystery-encounter-biomes";
import { EncounterPhase } from "#phases/encounter-phase";
import { PostSummonPhase } from "#phases/post-summon-phase";
import { SelectStarterPhase } from "#phases/select-starter-phase";
import { GameManager } from "#test/framework/game-manager";
import { runMysteryEncounterToEnd } from "#test/utils/encounter-test-utils";
import { generateStarters } from "#test/utils/game-manager-utils";
import type { GameChallengesUiHandler } from "#ui/challenges-select-ui-handler";
import { applyChallenges, getChallengeFieldSize, turnOffExclusiveChallenges } from "#utils/challenge-utils";
import { BooleanHolder } from "#utils/common";
import { getModifierPoolForType } from "#utils/modifier-utils";
import fs from "node:fs";
import path from "node:path";
import Phaser from "phaser";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** A player's field slot in a double battle */
type PlayerSlot = BattlerIndex.PLAYER | BattlerIndex.PLAYER_2;

/** Records every Pokémon a PostSummonPhase runs for (one entry each time it comes out) */
function recordPostSummons(): Pokemon[] {
  const ran: Pokemon[] = [];
  const origStart = PostSummonPhase.prototype.start;
  vi.spyOn(PostSummonPhase.prototype, "start").mockImplementation(function (this: PostSummonPhase) {
    ran.push(this.getPokemon());
    return origStart.call(this);
  });
  return ran;
}

/** A plain non-challenge input for the pure rule */
const BASE: FieldSizeInput = {
  battleType: BattleType.WILD,
  waveIndex: 23,
  challengeFieldSize: 1,
  isRaidWave: false,
  isFinalWave: false,
  isEndlessBoss: false,
};

describe("Local fork - the battle format rule (src/data/battle-format.ts)", () => {
  it("keeps the old order and draw without a challenge", () => {
    const roll = vi.fn(() => true);
    expect(decideFieldSize({ ...BASE, rollWildDouble: roll })).toBe(2);
    expect(roll).toHaveBeenCalledTimes(1);

    const noRoll = vi.fn(() => true);
    // The raid wave is always double, the override comes next, then the single-battle exceptions, then the saved flag
    expect(decideFieldSize({ ...BASE, isRaidWave: true, override: "single", rollWildDouble: noRoll })).toBe(2);
    expect(decideFieldSize({ ...BASE, override: "single", rollWildDouble: noRoll })).toBe(1);
    expect(decideFieldSize({ ...BASE, override: "odd-doubles", waveIndex: 23, rollWildDouble: noRoll })).toBe(2);
    expect(decideFieldSize({ ...BASE, override: "even-doubles", waveIndex: 23, rollWildDouble: noRoll })).toBe(1);
    expect(decideFieldSize({ ...BASE, battleType: BattleType.MYSTERY_ENCOUNTER, rollWildDouble: noRoll })).toBe(1);
    expect(decideFieldSize({ ...BASE, isFinalWave: true, forcedDouble: true, rollWildDouble: noRoll })).toBe(1);
    expect(decideFieldSize({ ...BASE, isEndlessBoss: true, rollWildDouble: noRoll })).toBe(1);
    expect(decideFieldSize({ ...BASE, forcedDouble: false, rollWildDouble: noRoll })).toBe(1);
    expect(decideFieldSize({ ...BASE, forcedDouble: true, rollWildDouble: noRoll })).toBe(2);
    expect(noRoll).not.toHaveBeenCalled();

    const trainer = { ...BASE, battleType: BattleType.TRAINER } as const;
    expect(decideFieldSize({ ...trainer, trainerVariant: TrainerVariant.DOUBLE })).toBe(2);
    expect(decideFieldSize({ ...trainer, trainerVariant: TrainerVariant.FEMALE })).toBe(1);
  });

  it("makes every battle but a Mystery Encounter wave double under the challenge, with no draw", () => {
    const roll = vi.fn(() => false);
    const challenge = { ...BASE, challengeFieldSize: 2, rollWildDouble: roll };
    expect(decideFieldSize(challenge)).toBe(2);
    expect(decideFieldSize({ ...challenge, isFinalWave: true })).toBe(2);
    expect(decideFieldSize({ ...challenge, forcedDouble: false })).toBe(2);
    expect(
      decideFieldSize({ ...challenge, battleType: BattleType.TRAINER, trainerVariant: TrainerVariant.DEFAULT }),
    ).toBe(2);
    // A Mystery Encounter wave starts single; its battle takes the challenge's field when it begins
    expect(decideFieldSize({ ...challenge, battleType: BattleType.MYSTERY_ENCOUNTER })).toBe(1);
    expect(roll).not.toHaveBeenCalled();
    // The test override still wins
    expect(decideFieldSize({ ...challenge, override: "single" })).toBe(1);
  });

  // Local fork (2026-11-27), stage B: the engine runs three per side, so the Triple Battle challenge's request is met
  it("meets the Triple Battle challenge's request with the engine's field of 3 (stage B)", () => {
    expect(ENGINE_MAX_FIELD_SIZE).toBe(3);
    expect(engineFieldSize(1)).toBe(1);
    expect(engineFieldSize(2)).toBe(2);
    expect(engineFieldSize(3)).toBe(3);
    expect(engineFieldSize(4)).toBe(3);
    expect(decideFieldSize({ ...BASE, challengeFieldSize: 3 })).toBe(3);
    expect(decideMysteryEncounterFieldSize(3, false)).toBe(3);
    expect(decideFieldSize({ ...BASE, override: "triple" })).toBe(3);
  });

  it("reads a saved battle's own flag as the game always did, then the same rule", () => {
    expect(savedBattleDouble({ battleType: BattleType.WILD, enemyCount: 2 })).toBe(true);
    expect(savedBattleDouble({ battleType: BattleType.WILD, enemyCount: 1 })).toBe(false);
    expect(savedBattleDouble({ battleType: BattleType.MYSTERY_ENCOUNTER, enemyCount: 2 })).toBe(false);
    const trainer = { battleType: BattleType.TRAINER, enemyCount: 3 } as const;
    expect(savedBattleDouble({ ...trainer, trainerDoubleOnly: true })).toBe(true);
    expect(savedBattleDouble({ ...trainer, trainerHasDouble: true, trainerVariant: TrainerVariant.DOUBLE })).toBe(true);
    expect(savedBattleDouble({ ...trainer, trainerHasDouble: false, trainerVariant: TrainerVariant.DOUBLE })).toBe(
      false,
    );
    expect(savedBattleDouble({ ...trainer, trainerHasDouble: true, trainerVariant: TrainerVariant.FEMALE })).toBe(
      false,
    );

    const context = {
      waveIndex: 8,
      challengeFieldSize: 1,
      isRaidWave: false,
      isFinalWave: false,
      isEndlessBoss: false,
    };
    expect(fieldSizeOfSavedBattle({ ...trainer, trainerVariant: TrainerVariant.DEFAULT }, context)).toBe(1);
    expect(
      fieldSizeOfSavedBattle(
        { ...trainer, trainerVariant: TrainerVariant.DEFAULT },
        { ...context, challengeFieldSize: 2 },
      ),
    ).toBe(2);
    // A wild wave saved with one enemy (the challenge's final boss) still loads as a double under the challenge
    expect(
      fieldSizeOfSavedBattle(
        { battleType: BattleType.WILD, enemyCount: 1 },
        { ...context, isFinalWave: true, challengeFieldSize: 2 },
      ),
    ).toBe(2);
  });

  it("brings one wild Pokémon per slot, but one for the raid and the challenge's final boss", () => {
    const base = { fieldSize: 2, isRaidWave: false, isFinalWave: false, challengeFieldSize: 1 } as const;
    expect(wildEnemyCount({ ...base, fieldSize: 1 })).toBe(1);
    expect(wildEnemyCount(base)).toBe(2);
    expect(wildEnemyCount({ ...base, isRaidWave: true })).toBe(1);
    // A test forcing doubles on a final wave keeps its two enemies, as before
    expect(wildEnemyCount({ ...base, isFinalWave: true })).toBe(2);
    expect(wildEnemyCount({ ...base, isFinalWave: true, challengeFieldSize: 2 })).toBe(1);
    expect(decideMysteryEncounterFieldSize(1, true)).toBe(2);
    expect(decideMysteryEncounterFieldSize(1, false)).toBe(1);
    expect(decideMysteryEncounterFieldSize(2, false)).toBe(2);
  });

  it("reads the challenge request from a saved challenge list alone (for the Session Editor)", () => {
    expect(CHALLENGE_FIELD_SIZES).toEqual({ [Challenges.DOUBLE_BATTLE]: 2, [Challenges.TRIPLE_BATTLE]: 3 });
    const on = (id: number, value = 1) => ({ id, value });
    expect(challengeFieldSizeOf([])).toBe(1);
    expect(challengeFieldSizeOf([on(Challenges.HARDCORE), on(Challenges.SINGLE_TYPE, 3)])).toBe(1);
    expect(challengeFieldSizeOf([on(Challenges.DOUBLE_BATTLE)])).toBe(2);
    expect(challengeFieldSizeOf([on(Challenges.DOUBLE_BATTLE, 0)])).toBe(1);
    expect(challengeFieldSizeOf([on(Challenges.TRIPLE_BATTLE)])).toBe(3);
    // A save with both on asks for the bigger field, in either order
    expect(challengeFieldSizeOf([on(Challenges.TRIPLE_BATTLE), on(Challenges.DOUBLE_BATTLE)])).toBe(3);
    expect(challengeFieldSizeOf([on(Challenges.DOUBLE_BATTLE), on(Challenges.TRIPLE_BATTLE)])).toBe(3);
    // An id no challenge has (a newer save) asks for nothing
    expect(challengeFieldSizeOf([on(999)])).toBe(1);
  });
});

describe("Local fork - Double / Triple Battle challenges", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .ability(AbilityId.BALL_FETCH)
      .enemyAbility(AbilityId.BALL_FETCH)
      .moveset(MoveId.SPLASH)
      .enemyMoveset(MoveId.SPLASH);
  });

  /** Starts a Challenge-structured run (the helper's Classic mode with the given challenges) at the current overrides */
  async function startChallengeBattle(challenge: Challenges = Challenges.DOUBLE_BATTLE): Promise<void> {
    game.challengeMode.addChallenge(challenge, 1, 0);
    await game.challengeMode.startBattle(SpeciesId.MAGIKARP, SpeciesId.FEEBAS, SpeciesId.BIDOOF);
  }

  function expectTwoOnTwo(): void {
    const battle = game.scene.currentBattle;
    expect(battle.double).toBe(true);
    expect(battle.fieldSize).toBe(2);
    expect(battle.getBattlerCount()).toBe(2);
    expect(game.scene.getPlayerField().filter(p => p.isActive(true))).toHaveLength(2);
    expect(game.scene.getEnemyField().filter(p => p.isActive(true))).toHaveLength(2);
  }

  describe("registration", () => {
    it("has the two challenges at 100 / 101, in the Gimmick tab after Hardcore, off or on", () => {
      expect(Challenges.DOUBLE_BATTLE).toBe(100);
      expect(Challenges.TRIPLE_BATTLE).toBe(101);
      const ids = allChallenges.map(c => c.id);
      expect(ids.indexOf(Challenges.DOUBLE_BATTLE)).toBeGreaterThan(ids.indexOf(Challenges.HARDCORE));
      expect(ids.indexOf(Challenges.TRIPLE_BATTLE)).toBe(ids.indexOf(Challenges.DOUBLE_BATTLE) + 1);
      for (const id of [Challenges.DOUBLE_BATTLE, Challenges.TRIPLE_BATTLE]) {
        const challenge = copyChallenge({ id, value: 1, severity: 0 });
        expect(challenge.category).toBe(ChallengeCategory.GIMMICK);
        expect(challenge.maxValue).toBe(1);
        expect(challenge.value).toBe(1);
        expect(challenge.ribbonAwarded).toBe(0n);
      }
      expect(copyChallenge({ id: Challenges.DOUBLE_BATTLE, value: 0, severity: 0 })).toBeInstanceOf(
        DoubleBattleChallenge,
      );
      expect(copyChallenge({ id: Challenges.TRIPLE_BATTLE, value: 0, severity: 0 })).toBeInstanceOf(
        TripleBattleChallenge,
      );
    });

    it("has Korean and English names, values and descriptions", () => {
      for (const lang of ["ko", "en"]) {
        const json = JSON.parse(fs.readFileSync(path.join(process.cwd(), `locales/${lang}/challenges.json`), "utf8"));
        for (const key of ["doubleBattle", "tripleBattle"]) {
          expect(json[key].name, `${lang} ${key}`).toBeTruthy();
          expect(json[key].desc, `${lang} ${key}`).toBeTruthy();
          expect(Object.keys(json[key].value)).toEqual(["0", "1"]);
        }
      }
      const ko = JSON.parse(fs.readFileSync(path.join(process.cwd(), "locales/ko/challenges.json"), "utf8"));
      expect(ko.doubleBattle.name).toBe("더블 배틀");
      expect(ko.tripleBattle.name).toBe("트리플 배틀");
      expect(ko.doubleBattle.value).toEqual({ 0: "해제", 1: "설정" });
    });

    it("asks for the bigger field (a save with both on gets the Triple Battle request)", () => {
      game.scene.gameMode = getGameMode(GameModes.CHALLENGE);
      expect(getChallengeFieldSize(5, BattleType.WILD)).toBe(1);
      game.scene.gameMode.setChallengeValue(Challenges.DOUBLE_BATTLE, 1);
      expect(getChallengeFieldSize(5, BattleType.WILD)).toBe(2);
      game.scene.gameMode.setChallengeValue(Challenges.TRIPLE_BATTLE, 1);
      expect(getChallengeFieldSize(5, BattleType.TRAINER)).toBe(3);
      game.scene.gameMode.setChallengeValue(Challenges.DOUBLE_BATTLE, 0);
      expect(getChallengeFieldSize(5, BattleType.WILD)).toBe(3);
    });

    it("asks for what the pure saved-list rule says, for every combination", () => {
      game.scene.gameMode = getGameMode(GameModes.CHALLENGE);
      for (const double of [0, 1]) {
        for (const triple of [0, 1]) {
          game.scene.gameMode.setChallengeValue(Challenges.DOUBLE_BATTLE, double);
          game.scene.gameMode.setChallengeValue(Challenges.TRIPLE_BATTLE, triple);
          const saved = game.scene.gameMode.challenges.map(c => ({ id: c.id, value: c.value }));
          expect(getChallengeFieldSize(5, BattleType.WILD), `double ${double} triple ${triple}`).toBe(
            challengeFieldSizeOf(saved),
          );
        }
      }
    });

    it("turns the other one off when one is turned on", () => {
      const challenges = [Challenges.DOUBLE_BATTLE, Challenges.TRIPLE_BATTLE, Challenges.HARDCORE].map(id =>
        copyChallenge({ id, value: 1, severity: 0 }),
      );
      const [double, triple, hardcore] = challenges;
      expect(turnOffExclusiveChallenges(challenges, triple)).toEqual([double]);
      expect([double.value, triple.value, hardcore.value]).toEqual([0, 1, 1]);
      double.value = 1;
      expect(turnOffExclusiveChallenges(challenges, double)).toEqual([triple]);
      expect([double.value, triple.value, hardcore.value]).toEqual([1, 0, 1]);
      expect(turnOffExclusiveChallenges(challenges, hardcore)).toEqual([]);
    });

    it("does so in the challenge select screen", async () => {
      await game.runToTitle();
      game.scene.gameMode = getGameMode(GameModes.CHALLENGE);
      // The headless test objects lack parts of the screen's redraw (container `update()`, image `setX`); the redraw
      // is not under test here, only what the arrow key does to the values
      const selectHandler = game.scene.ui.handlers[UiMode.CHALLENGE_SELECT] as GameChallengesUiHandler;
      vi.spyOn(selectHandler as unknown as { updateText: () => void }, "updateText").mockImplementation(() => {});
      await game.scene.ui.setMode(UiMode.CHALLENGE_SELECT);
      const handler = game.scene.ui.getHandler() as GameChallengesUiHandler;
      const shown = () => handler["getFilteredChallenges"]();
      for (let i = 0; i < 4 && shown()[0]?.category !== ChallengeCategory.GIMMICK; i++) {
        handler.processInput(Button.CYCLE_SHINY);
      }
      expect(shown().map(c => c.id)).toContain(Challenges.DOUBLE_BATTLE);
      const valueFor = (id: Challenges) => game.scene.gameMode.challenges.find(c => c.id === id)!.value;
      const turnOn = (id: Challenges) => {
        handler.setCursor(shown().findIndex(c => c.id === id));
        expect(handler.processInput(Button.RIGHT)).toBe(true);
      };

      turnOn(Challenges.DOUBLE_BATTLE);
      expect([valueFor(Challenges.DOUBLE_BATTLE), valueFor(Challenges.TRIPLE_BATTLE)]).toEqual([1, 0]);
      turnOn(Challenges.TRIPLE_BATTLE);
      expect([valueFor(Challenges.DOUBLE_BATTLE), valueFor(Challenges.TRIPLE_BATTLE)]).toEqual([0, 1]);
      turnOn(Challenges.DOUBLE_BATTLE);
      expect([valueFor(Challenges.DOUBLE_BATTLE), valueFor(Challenges.TRIPLE_BATTLE)]).toEqual([1, 0]);
      await game.scene.ui.setMode(UiMode.MESSAGE);
    });
  });

  describe("battles", () => {
    it("makes a wild battle 2 vs 2", async () => {
      game.override.startingWave(3);
      await startChallengeBattle();

      expectTwoOnTwo();
      expect(game.scene.currentBattle.battleType).toBe(BattleType.WILD);
      expect(game.scene.currentBattle.enemyParty).toHaveLength(2);
    });

    // Local fork (2026-11-27), stage B: the Triple Battle challenge gives triple battles
    it("makes a wild battle 3 vs 3 under the Triple Battle challenge (stage B)", async () => {
      game.override.startingWave(3);
      await startChallengeBattle(Challenges.TRIPLE_BATTLE);

      const battle = game.scene.currentBattle;
      expect(battle.double).toBe(true);
      expect(battle.fieldSize).toBe(3);
      expect(battle.getBattlerCount()).toBe(3);
      expect(battle.challengeFieldSize).toBe(3);
      expect(battle.enemyParty).toHaveLength(3);
      expect(game.scene.getPlayerField().filter(p => p.isActive(true))).toHaveLength(3);
      expect(game.scene.getEnemyField().filter(p => p.isActive(true))).toHaveLength(3);
    });

    it("sends a random trainer with a pair variant as the pair", async () => {
      game.override
        .startingWave(6)
        .battleType(BattleType.TRAINER)
        .randomTrainer({ trainerType: TrainerType.ACE_TRAINER });
      await startChallengeBattle();

      expectTwoOnTwo();
      expect(game.scene.currentBattle.trainer?.variant).toBe(TrainerVariant.DOUBLE);
    });

    it("fills a lone trainer's one-member party to two, both sent out at once", async () => {
      game.override.startingWave(6).battleType(BattleType.TRAINER).randomTrainer({ trainerType: TrainerType.VICKY });
      await startChallengeBattle();

      expectTwoOnTwo();
      const battle = game.scene.currentBattle;
      expect(battle.trainer?.variant).not.toBe(TrainerVariant.DOUBLE);
      expect(battle.enemyParty).toHaveLength(2);
    });

    it("leaves that lone trainer's party alone without the challenge", async () => {
      game.override.startingWave(6).battleType(BattleType.TRAINER).randomTrainer({ trainerType: TrainerType.VICKY });
      await game.classicMode.startBattle(SpeciesId.MAGIKARP, SpeciesId.FEEBAS);

      expect(game.scene.currentBattle.double).toBe(false);
      expect(game.scene.currentBattle.enemyParty).toHaveLength(1);
    });

    it.each<{ name: string; trainerType: Exclude<TrainerType, TrainerType.UNKNOWN>; wave: number }>([
      { name: "a gym leader", trainerType: TrainerType.BROCK, wave: 20 },
      { name: "a fork boss trainer (Volo)", trainerType: TrainerType.VOLO, wave: 61 },
    ])("makes $name's battle double", async ({ trainerType, wave }) => {
      game.override.startingWave(wave).battleType(BattleType.TRAINER).randomTrainer({ trainerType });
      await startChallengeBattle();

      expectTwoOnTwo();
      expect(game.scene.currentBattle.trainer?.config.trainerType).toBe(trainerType);
    });

    it("makes the rival's fixed battle double", async () => {
      game.override.startingWave(8);
      await startChallengeBattle();

      expectTwoOnTwo();
      expect(game.scene.currentBattle.trainer?.config.trainerType).toBe(TrainerType.RIVAL);
    });

    it("makes a boss wave one boss and a normal wild Pokémon", async () => {
      game.override.startingWave(10);
      await startChallengeBattle();

      expectTwoOnTwo();
      const [boss, companion] = game.scene.currentBattle.enemyParty;
      expect(boss.isBoss()).toBe(true);
      expect(companion.isBoss()).toBe(false);
      expect(game.scene.currentBattle.isWildBossSlot(0)).toBe(true);
      expect(game.scene.currentBattle.isWildBossSlot(1)).toBe(false);
    });

    it("keeps the double after reloading the session (wild and lone-trainer waves)", async () => {
      game.override.startingWave(8);
      await startChallengeBattle();
      expectTwoOnTwo();
      expect(game.scene.currentBattle.trainer?.variant).not.toBe(TrainerVariant.DOUBLE);

      await game.reload.reloadSession();

      expect(game.scene.currentBattle.waveIndex).toBe(8);
      expectTwoOnTwo();
    });

    it("keeps a wild double after reloading", async () => {
      game.override.startingWave(4);
      await startChallengeBattle();
      const species = game.scene.currentBattle.enemyParty.map(p => p.species.speciesId);

      await game.reload.reloadSession();

      expectTwoOnTwo();
      expect(game.scene.currentBattle.enemyParty.map(p => p.species.speciesId)).toEqual(species);
    });
  });

  describe("the classic final boss", () => {
    /** Runs a real Challenge-mode run with the Double Battle challenge to the wave 200 final boss */
    async function runToChallengeFinalBoss(species: SpeciesId[]): Promise<void> {
      await game.runToTitle();
      game.onNextPrompt("TitlePhase", UiMode.TITLE, () => {
        game.scene.gameMode = getGameMode(GameModes.CHALLENGE);
        game.scene.gameMode.setChallengeValue(Challenges.DOUBLE_BATTLE, 1);
        const starters = generateStarters(game.scene, species);
        const selectStarterPhase = new SelectStarterPhase();
        game.scene.phaseManager.pushPhase(new EncounterPhase(false));
        selectStarterPhase.initBattle(starters);
      });
      vi.spyOn(game.scene.ui, "shouldSkipDialogue").mockReturnValue(true);
      game.removeEnemyHeldItems();
      await game.phaseInterceptor.to("CommandPhase", false);
    }

    beforeEach(() => {
      game.override.startingWave(200).startingBiome(BiomeId.END).criticalHits(false).startingLevel(10000);
    });

    it("is two of the player's against Eternatus from phase 1, and phase 2 still comes", async () => {
      await runToChallengeFinalBoss([SpeciesId.KYUREM, SpeciesId.KYUREM]);

      const battle = game.scene.currentBattle;
      expect(battle.isClassicFinalBoss).toBe(true);
      expect(battle.double).toBe(true);
      expect(game.scene.getPlayerField().filter(p => p.isActive(true))).toHaveLength(2);
      expect(game.scene.getEnemyField()).toHaveLength(1);
      const eternatus = game.field.getEnemyPokemon();
      expect(eternatus.species.speciesId).toBe(SpeciesId.ETERNATUS);
      expect(eternatus.formIndex).toBe(0);

      game.move.use(MoveId.DRAGON_PULSE, BattlerIndex.PLAYER, BattlerIndex.ENEMY);
      game.move.use(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      await game.toNextTurn();

      expect(eternatus.formIndex).toBe(1);
      expect(eternatus).toHaveFullHp();
      expect(game.scene.currentBattle.double).toBe(true);
      expect(game.scene.getPlayerField().filter(p => p.isActive(true))).toHaveLength(2);
      expect(game.scene.getEnemyField()).toHaveLength(1);
    });

    // Review finding 1: phase 2's "summon a second Pokémon" step is for a single phase 1; under the challenge a slot
    // that fainted the same turn already has its own SwitchPhase, and the chosen Pokémon came out twice
    it.each([
      { slot: 2, party: [SpeciesId.KYUREM, SpeciesId.MAGIKARP, SpeciesId.FEEBAS] },
      { slot: 1, party: [SpeciesId.MAGIKARP, SpeciesId.KYUREM, SpeciesId.FEEBAS] },
    ])("sends no one out twice when phase 2 comes in the turn slot $slot fainted", async ({ slot, party }) => {
      await runToChallengeFinalBoss(party);
      const [kyuremSlot, magikarpSlot]: [PlayerSlot, PlayerSlot] =
        slot === 2 ? [BattlerIndex.PLAYER, BattlerIndex.PLAYER_2] : [BattlerIndex.PLAYER_2, BattlerIndex.PLAYER];
      const magikarp = game.scene.getPlayerField()[magikarpSlot];
      expect(magikarp.species.speciesId).toBe(SpeciesId.MAGIKARP);
      magikarp.hp = 1;

      game.move.use(MoveId.DRAGON_PULSE, kyuremSlot, BattlerIndex.ENEMY);
      game.move.use(MoveId.SPLASH, magikarpSlot);
      await game.move.forceEnemyMove(MoveId.TACKLE, magikarpSlot);
      game.setTurnOrder([BattlerIndex.ENEMY, kyuremSlot, magikarpSlot]);
      game.doSelectPartyPokemon(2);
      game.textInterceptor.clearLogs();
      const postSummons = recordPostSummons();
      await game.toNextTurn();

      expect(game.field.getEnemyPokemon().formIndex).toBe(1);
      expect(magikarp.isFainted()).toBe(true);
      const sentOut = (name: string) => game.textInterceptor.logs.filter(l => l.startsWith("Go") && l.includes(name));
      expect(sentOut("Feebas")).toHaveLength(1);
      expect(sentOut("Kyurem")).toHaveLength(0);
      // Feebas's entry is the only one this turn, and its PostSummonPhase ran once
      expect(postSummons.map(p => p.species.speciesId)).toEqual([SpeciesId.FEEBAS]);
      // Feebas takes the fainted slot, Kyurem stays where it was
      const field = game.scene.getPlayerField().map(p => p.species.speciesId);
      expect(field[magikarpSlot]).toBe(SpeciesId.FEEBAS);
      expect(field[kyuremSlot]).toBe(SpeciesId.KYUREM);
      expect(game.scene.getPlayerField().every(p => p.isActive(true))).toBe(true);
    });
  });

  describe("Mystery Encounter battles", () => {
    it("puts the player's two against an encounter's single enemy", async () => {
      game.override.mysteryEncounterChance(100).startingWave(45).startingBiome(BiomeId.CAVE).disableTrainerWaves();
      vi.spyOn(MysteryEncounters, "mysteryEncountersByBiome", "get").mockReturnValue(
        new Map<BiomeId, MysteryEncounterType[]>([[BiomeId.CAVE, [MysteryEncounterType.FIGHT_OR_FLIGHT]]]),
      );
      await game.runToMysteryEncounter(MysteryEncounterType.FIGHT_OR_FLIGHT, [
        SpeciesId.LAPRAS,
        SpeciesId.GENGAR,
        SpeciesId.ABRA,
      ]);
      // The encounter's wave starts single, as always
      expect(game.scene.currentBattle.double).toBe(false);
      game.scene.gameMode.challenges = [copyChallenge({ id: Challenges.DOUBLE_BATTLE, value: 1, severity: 0 })];

      await runMysteryEncounterToEnd(game, 1, undefined, true);

      expect(game).toBeAtPhase("CommandPhase");
      expect(game.scene.currentBattle.double).toBe(true);
      expect(game.scene.getPlayerField().filter(p => p.isActive(true))).toHaveLength(2);
      expect(game.scene.getEnemyField()).toHaveLength(1);
      expect(game.scene.getEnemyField()[0].isActive(true)).toBe(true);
    });
  });

  // Review findings 2 and 3, and a crash found beside them: a lone trainer or a wild encounter relay fights with two on
  // the field from one party under the challenge, so two of its switches can land in one turn
  describe("two enemy switches in one turn", () => {
    const fieldState = () =>
      game.scene.getEnemyField().map(p => ({ id: p.id, fainted: p.isFainted(), onField: p.isOnField() }));

    it("sends two different Shuckles of the 강력한 물질? relay out when both on the field fall at once", async () => {
      game.override
        .mysteryEncounterChance(100)
        .startingWave(45)
        .startingBiome(BiomeId.CAVE)
        .disableTrainerWaves()
        .startingLevel(100)
        .moveset([MoveId.SPLASH, MoveId.TACKLE]);
      await game.runToMysteryEncounter(MysteryEncounterType.DARK_STRONG_STUFF, [
        SpeciesId.LAPRAS,
        SpeciesId.GENGAR,
        SpeciesId.ABRA,
      ]);
      game.scene.gameMode.challenges = [copyChallenge({ id: Challenges.DOUBLE_BATTLE, value: 1, severity: 0 })];
      await runMysteryEncounterToEnd(game, 2, undefined, true);
      // runMysteryEncounterToEnd can leave its option prompt queued, which would hold back move.select's
      (game.promptHandler as unknown as { prompts: unknown[] }).prompts.length = 0;
      const fallen = game.scene.getEnemyField();
      expect(fallen.filter(p => p.isActive(true))).toHaveLength(2);
      const reserves = game.scene
        .getEnemyParty()
        .filter(p => p.isAllowedInBattle() && !p.isOnField())
        .map(p => p.id);
      expect(reserves.length).toBeGreaterThanOrEqual(2);
      for (const shuckle of fallen) {
        shuckle.hp = 1;
      }

      game.move.use(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY);
      game.move.use(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY_2);
      await game.move.forceEnemyMove(MoveId.SPLASH);
      await game.move.forceEnemyMove(MoveId.SPLASH);
      await game.toNextTurn();

      expect(fallen.every(p => p.isFainted() && !p.isOnField())).toBe(true);
      // the first two reserves in party order, alive, both on the field (no fallen Shuckle sent out again)
      expect(fieldState()).toEqual(reserves.slice(0, 2).map(id => ({ id, fainted: false, onField: true })));
    });

    it("sends a lone trainer's last reserve out once and leaves the other slot empty (no crash)", async () => {
      game.override
        .startingWave(61)
        .battleType(BattleType.TRAINER)
        .randomTrainer({ trainerType: TrainerType.VOLO })
        .enemySpecies(SpeciesId.MAGIKARP)
        .startingLevel(100)
        .moveset([MoveId.SPLASH, MoveId.TACKLE]);
      await startChallengeBattle();
      const party = game.scene.getEnemyParty();
      // one reserve left (party index 2)
      for (const p of party.slice(3)) {
        p.hp = 0;
      }
      const lastReserve = party[2];
      const [first, second] = game.scene.getEnemyField();
      first.hp = 1;
      second.hp = 1;

      game.move.use(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY);
      game.move.use(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY_2);
      await game.move.forceEnemyMove(MoveId.SPLASH);
      await game.move.forceEnemyMove(MoveId.SPLASH);
      game.setTurnOrder([BattlerIndex.PLAYER, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY, BattlerIndex.ENEMY_2]);
      await game.toNextTurn();

      expect(first.isFainted() && second.isFainted()).toBe(true);
      const active = game.scene.getEnemyField().filter(p => p.isActive(true));
      expect(active).toEqual([lastReserve]);
      expect(game).toBeAtPhase("CommandPhase");
    });

    it("lets a lone trainer's two Pokémon switch to two different reserves in one turn", async () => {
      game.override.startingWave(61).battleType(BattleType.TRAINER).randomTrainer({ trainerType: TrainerType.VOLO });
      await startChallengeBattle();
      // Both want out: every reserve scores far above the Pokémon on the field, the earlier one higher
      const origScores = Trainer.prototype.getPartyMemberMatchupScores;
      vi.spyOn(Trainer.prototype, "getPartyMemberMatchupScores").mockImplementation(function (this: Trainer, ...args) {
        return origScores.apply(this, args).map(([index]) => [index, 100 - index] as [number, number]);
      });
      vi.spyOn(EnemyPokemon.prototype, "getMatchupScore").mockReturnValue(1);
      const party = game.scene.getEnemyParty();
      const [leftOut, rightOut] = game.scene.getEnemyField();
      const [firstReserve, secondReserve] = [party[2], party[3]];

      game.move.use(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.use(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      await game.phaseInterceptor.to("TurnStartPhase", false);
      const commands = [BattlerIndex.ENEMY, BattlerIndex.ENEMY_2].map(i => game.scene.currentBattle.turnCommands[i]);
      expect(commands.map(c => [c?.command, c?.cursor])).toEqual([
        [Command.POKEMON, 2],
        [Command.POKEMON, 3],
      ]);
      const postSummons = recordPostSummons();
      await game.toNextTurn();

      expect(game.scene.getEnemyField()).toEqual([firstReserve, secondReserve]);
      expect([leftOut, rightOut].every(p => !p.isOnField())).toBe(true);
      // each newcomer came out once
      expect(postSummons.map(p => p.id)).toEqualUnsorted([firstReserve.id, secondReserve.id]);
    });
  });

  describe("the Lures (더블배틀코롱)", () => {
    const lure = () => new ModifierTypeOption(modifierTypes.LURE(), 0);
    const maxLure = () => new ModifierTypeOption(modifierTypes.MAX_LURE(), 0);
    const potion = () => new ModifierTypeOption(modifierTypes.POTION(), 0);
    const revive = () => new ModifierTypeOption(modifierTypes.REVIVE(), 0);

    /** Whether the run's challenges let `option` through the given filter */
    function allowed(type: ChallengeType.SHOP_ITEM | ChallengeType.WAVE_REWARD, option: ModifierTypeOption): boolean {
      const holder = new BooleanHolder(true);
      applyChallenges(type as ChallengeType.SHOP_ITEM, option, holder);
      return holder.value;
    }

    it.each([
      { name: "alone", ids: [Challenges.DOUBLE_BATTLE] },
      { name: "after Hardcore", ids: [Challenges.HARDCORE, Challenges.TRIPLE_BATTLE] },
      { name: "before Hardcore", ids: [Challenges.DOUBLE_BATTLE, Challenges.HARDCORE] },
    ])("are refused by the shop and reward filters ($name)", ({ ids }) => {
      game.scene.gameMode = getGameMode(GameModes.CLASSIC);
      game.scene.gameMode.challenges = ids.map(id => copyChallenge({ id, value: 1, severity: 0 }));
      const hardcore = ids.includes(Challenges.HARDCORE);
      for (const type of [ChallengeType.SHOP_ITEM, ChallengeType.WAVE_REWARD] as const) {
        expect(allowed(type, lure())).toBe(false);
        expect(allowed(type, maxLure())).toBe(false);
        expect(allowed(type, potion())).toBe(true);
        expect(allowed(type, revive())).toBe(!hardcore);
      }
    });

    // Review finding 5: a Mystery Encounter's fixed rewards skip the wave-reward filter (벌레타입 마니아 gives 실버코롱
    // and 골드코롱); under the challenge a fixed Lure becomes another reward of its tier, and nothing else changes
    it("leave a Mystery Encounter's fixed rewards too, for another reward of the same tier", async () => {
      game.override.startingWave(3);
      await startChallengeBattle();
      const party = game.scene.getPlayerParty();
      const fixed = (funcs = [modifierTypes.SUPER_LURE, modifierTypes.MAX_LURE, modifierTypes.REVIVE]) =>
        getPlayerModifierTypeOptions(3, party, undefined, { guaranteedModifierTypeFuncs: funcs });

      const options = fixed();
      expect(options).toHaveLength(3);
      expect(options.filter(o => o.type.group === "lure")).toHaveLength(0);
      // 실버코롱 is a Great item, 골드코롱 an Ultra one (init-modifier-pools.ts), as is what replaces them
      expect(options.map(o => o.type.tier)).toEqual([ModifierTier.GREAT, ModifierTier.ULTRA, ModifierTier.GREAT]);
      // A fixed reward the challenge does not refuse stays as it is
      expect(options[2].type.id).toBe("REVIVE");

      // Without the challenge the Lures stay (and Hardcore alone keeps an encounter's fixed revive)
      const challenges = game.scene.gameMode.challenges;
      try {
        game.scene.gameMode.challenges = [];
        expect(fixed().map(o => o.type.id)).toEqual(["SUPER_LURE", "MAX_LURE", "REVIVE"]);
        game.scene.gameMode.challenges = [copyChallenge({ id: Challenges.HARDCORE, value: 1, severity: 0 })];
        expect(fixed().map(o => o.type.id)).toEqual(["SUPER_LURE", "MAX_LURE", "REVIVE"]);
      } finally {
        game.scene.gameMode.challenges = challenges;
      }
    });

    it("are named, all three, in the challenge descriptions", () => {
      const ko = JSON.parse(fs.readFileSync(path.join(process.cwd(), "locales/ko/challenges.json"), "utf8"));
      const koItems = JSON.parse(fs.readFileSync(path.join(process.cwd(), "locales/ko/modifier-type.json"), "utf8"));
      const lureNames = ["LURE", "SUPER_LURE", "MAX_LURE"].map(key => koItems.ModifierType[key].name);
      expect(lureNames).toEqual(["더블배틀코롱", "실버코롱", "골드코롱"]);
      for (const key of ["doubleBattle", "tripleBattle"]) {
        for (const name of lureNames) {
          expect(ko[key].desc, `${key} ${name}`).toContain(name);
        }
      }
    });

    it("never come up as a wave reward, even when the pool is full of them", async () => {
      game.override.startingWave(3);
      await startChallengeBattle();
      const party = game.scene.getPlayerParty();
      const pool = getModifierPoolForType(ModifierPoolType.PLAYER);
      const heavyLure = new WeightedModifierType(modifierTypes.LURE, 1000);
      heavyLure.setTier(ModifierTier.COMMON);
      pool[ModifierTier.COMMON].push(heavyLure);
      const lureCount = () => {
        regenerateModifierPoolThresholds(party, ModifierPoolType.PLAYER);
        let count = 0;
        for (let i = 0; i < 10; i++) {
          const options = getPlayerModifierTypeOptions(3, party, [
            ModifierTier.COMMON,
            ModifierTier.COMMON,
            ModifierTier.COMMON,
          ]);
          count += options.filter(o => o.type.group === "lure").length;
        }
        return count;
      };
      try {
        expect(lureCount()).toBe(0);
        // The same pool without the challenge offers them, so the check above is not empty
        const challenges = game.scene.gameMode.challenges;
        game.scene.gameMode.challenges = [];
        expect(lureCount()).toBeGreaterThan(0);
        game.scene.gameMode.challenges = challenges;
      } finally {
        pool[ModifierTier.COMMON].splice(pool[ModifierTier.COMMON].indexOf(heavyLure), 1);
        regenerateModifierPoolThresholds(party, ModifierPoolType.PLAYER);
      }
    });
  });
});

describe("Local fork - runs without the Double / Triple Battle challenges", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  // Recorded on 2026-11-26 from the code before the field-size refactor, same seed, overrides and starters: the
  // double decision, the trainer variant and every enemy (species, level, boss bars) must stay exactly the same
  it.each([
    {
      wave: 7,
      trainer: false,
      double: true,
      variant: null,
      enemies: [
        [19, 5, 0],
        [824, 5, 0],
      ],
    },
    {
      wave: 8,
      trainer: false,
      double: false,
      variant: 1,
      enemies: [
        [158, 7, 0],
        [821, 6, 0],
      ],
    },
    { wave: 10, trainer: false, double: false, variant: null, enemies: [[401, 6, 2]] },
    {
      wave: 11,
      trainer: false,
      double: true,
      variant: null,
      enemies: [
        [831, 7, 0],
        [509, 7, 0],
      ],
    },
    { wave: 20, trainer: false, double: false, variant: null, enemies: [[167, 13, 2]] },
    {
      wave: 3,
      trainer: true,
      double: true,
      variant: 2,
      enemies: [
        [261, 3, 0],
        [504, 3, 0],
      ],
    },
    {
      wave: 6,
      trainer: true,
      double: false,
      variant: 1,
      enemies: [
        [13, 5, 0],
        [10, 5, 0],
      ],
    },
  ])(
    "gives wave $wave (trainer override: $trainer) the same battle as before",
    async ({ wave, trainer, double, variant, enemies }) => {
      game = new GameManager(phaserGame);
      game.override.startingWave(wave).seed("double-baseline-a");
      if (trainer) {
        game.override.battleType(BattleType.TRAINER);
      }
      await game.classicMode.startBattle(SpeciesId.MAGIKARP, SpeciesId.FEEBAS, SpeciesId.BIDOOF);

      const battle = game.scene.currentBattle;
      expect(battle.double).toBe(double);
      expect(battle.fieldSize).toBe(double ? 2 : 1);
      expect(battle.challengeFieldSize).toBe(1);
      expect(battle.trainer?.variant ?? null).toBe(variant);
      expect(battle.enemyParty.map(p => [p.species.speciesId, p.level, p.isBoss() ? p.bossSegments : 0])).toEqual(
        enemies,
      );
    },
  );
});
