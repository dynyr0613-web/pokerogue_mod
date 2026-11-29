// Local fork (2026-11-27): stage B part 3 of the Triple Battle challenge (plan docs/더블_트리플_챌린지_계획_20261126.md):
// every battle type is a triple battle in the challenge. The user's decisions checked here: "every battle is triple
// (wild, random trainers, gyms/rival/evil team/Elite Four/Champion, fork boss trainers 400-410, mystery encounter battles
// with player side 3 and enemy count as scripted, classic final boss 3 vs 1 from phase 1)"; "boss waves = 1 boss + 2
// normal wild"; "single trainers send 3 at once with party padded to >= 3"; pair trainers alternate trainer / partner /
// trainer slots and each slot is refilled from its own trainer's reserves; a saved triple session comes back as the same
// triple battle. Triples only in the Triple Battle challenge: the Double Battle challenge and runs without a challenge
// keep their battles (test/tests/custom/custom-double-triple-challenge-1126.test.ts holds the rest of those checks).

import { getGameMode } from "#app/game-mode";
import { fieldSizeOfSavedBattle, trainerSlotOfField } from "#data/battle-format";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { BiomeId } from "#enums/biome-id";
import { Button } from "#enums/buttons";
import { Challenges } from "#enums/challenges";
import { FieldPosition } from "#enums/field-position";
import { GameModes } from "#enums/game-modes";
import { MoveId } from "#enums/move-id";
import { MysteryEncounterType } from "#enums/mystery-encounter-type";
import { SpeciesId } from "#enums/species-id";
import { TrainerSlot } from "#enums/trainer-slot";
import { TrainerType } from "#enums/trainer-type";
import { TrainerVariant } from "#enums/trainer-variant";
import { UiMode } from "#enums/ui-mode";
import type { EnemyPokemon, Pokemon } from "#field/pokemon";
import * as MysteryEncounters from "#mystery-encounters/mystery-encounter-biomes";
import { EncounterPhase } from "#phases/encounter-phase";
import { MovePhase } from "#phases/move-phase";
import { PostSummonPhase } from "#phases/post-summon-phase";
import { SelectStarterPhase } from "#phases/select-starter-phase";
import { TitlePhase } from "#phases/title-phase";
import { GameManager } from "#test/framework/game-manager";
import { runMysteryEncounterToEnd } from "#test/utils/encounter-test-utils";
import { generateStarters } from "#test/utils/game-manager-utils";
import type { SessionSaveData } from "#types/save-data";
import type { BattleMessageUiHandler } from "#ui/battle-message-ui-handler";
import fs from "node:fs";
import path from "node:path";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const PLAYER_SLOTS = [BattlerIndex.PLAYER, BattlerIndex.PLAYER_2, BattlerIndex.PLAYER_3] as const;
const ENEMY_SLOTS = [BattlerIndex.ENEMY, BattlerIndex.ENEMY_2, BattlerIndex.ENEMY_3] as const;
const TRIPLE_SPOTS = [FieldPosition.TRIPLE_LEFT, FieldPosition.TRIPLE_CENTER, FieldPosition.TRIPLE_RIGHT];
/** A party of four, one more than the field holds */
const PARTY = [SpeciesId.MAGIKARP, SpeciesId.FEEBAS, SpeciesId.BIDOOF, SpeciesId.SHINX] as const;
const ME_PARTY = [SpeciesId.LAPRAS, SpeciesId.GENGAR, SpeciesId.ABRA, SpeciesId.MAGIKARP];

describe("Local fork - Triple Battle challenge: the shared rules (battle-format.ts)", () => {
  it("loads every saved battle of a triple run as triple, the Mystery Encounter wave starting single", () => {
    const context = {
      waveIndex: 30,
      challengeFieldSize: 3,
      isRaidWave: false,
      isFinalWave: false,
      isEndlessBoss: false,
    };
    const wild = { battleType: BattleType.WILD, enemyCount: 3 } as const;
    const trainer = { battleType: BattleType.TRAINER, enemyCount: 6 } as const;
    expect(fieldSizeOfSavedBattle(wild, context)).toBe(3);
    // the classic final boss: one enemy saved, still triple
    expect(fieldSizeOfSavedBattle({ ...wild, enemyCount: 1 }, { ...context, waveIndex: 200, isFinalWave: true })).toBe(
      3,
    );
    expect(fieldSizeOfSavedBattle({ ...trainer, trainerVariant: TrainerVariant.DEFAULT }, context)).toBe(3);
    expect(
      fieldSizeOfSavedBattle({ ...trainer, trainerHasDouble: true, trainerVariant: TrainerVariant.DOUBLE }, context),
    ).toBe(3);
    expect(fieldSizeOfSavedBattle({ ...trainer, trainerDoubleOnly: true }, context)).toBe(3);
    // an encounter wave starts again from its first screen; its battle takes the challenge's field when it begins
    expect(fieldSizeOfSavedBattle({ battleType: BattleType.MYSTERY_ENCOUNTER, enemyCount: 0 }, context)).toBe(1);
  });

  it("gives a pair trainer's slots to trainer, partner, trainer (0 and 1 as always)", () => {
    expect([0, 1, 2].map(trainerSlotOfField)).toEqual([
      TrainerSlot.TRAINER,
      TrainerSlot.TRAINER_PARTNER,
      TrainerSlot.TRAINER,
    ]);
  });
});

describe("Local fork - Triple Battle challenge: every battle type", () => {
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
      .moveset([MoveId.SPLASH, MoveId.TACKLE])
      .enemyMoveset(MoveId.SPLASH);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Starts a Challenge run with the Triple Battle challenge at the current overrides */
  async function startTriple(): Promise<void> {
    game.challengeMode.addChallenge(Challenges.TRIPLE_BATTLE, 1, 0);
    await game.challengeMode.startBattle(...PARTY);
  }

  const activePlayers = (): Pokemon[] => game.scene.getPlayerField().filter(p => p.isActive(true));
  const activeEnemies = (): EnemyPokemon[] => game.scene.getEnemyField().filter(p => p.isActive(true));

  /** Three of the player's against `enemies` active enemies, in the six battler slots */
  function expectTriple(enemies = 3): void {
    const battle = game.scene.currentBattle;
    expect(battle.fieldSize).toBe(3);
    expect(battle.getBattlerCount()).toBe(3);
    expect(battle.challengeFieldSize).toBe(3);
    expect(activePlayers().map(p => p.getBattlerIndex())).toEqual([...PLAYER_SLOTS]);
    expect(activeEnemies().map(p => p.getBattlerIndex())).toEqual(ENEMY_SLOTS.slice(0, enemies));
  }

  /** Runs one turn in which the three player slots use Splash */
  async function splashTurn(): Promise<void> {
    for (const slot of PLAYER_SLOTS) {
      game.move.select(MoveId.SPLASH, slot);
    }
    await game.toNextTurn();
  }

  describe("wild battles", () => {
    it("are 3 vs 3, and every wild Pokémon pays EXP to the three on the field", async () => {
      game.override.startingWave(3);
      await startTriple();
      expectTriple();
      expect(game.scene.currentBattle.enemyLevels).toHaveLength(3);
      const field = game.scene.getPlayerField();
      const expBefore = field.map(p => p.exp);

      for (const slot of PLAYER_SLOTS) {
        game.move.select(MoveId.SPLASH, slot);
      }
      await game.doKillOpponents();
      await game.phaseInterceptor.to("BattleEndPhase");

      expect(game.scene.getEnemyParty().every(p => p.isFainted())).toBe(true);
      field.forEach((p, i) => expect(p.exp, `slot ${i}`).toBeGreaterThan(expBefore[i]));
    });

    it("make a boss wave one boss and two normal wild Pokémon, at the normal level", async () => {
      game.override.startingWave(30).seed("triple-boss-wave");
      await startTriple();
      expectTriple();

      const battle = game.scene.currentBattle;
      const [boss, ...normals] = battle.enemyParty;
      expect(battle.battleType).toBe(BattleType.WILD);
      expect(battle.enemyParty).toHaveLength(3);
      expect(boss.isBoss()).toBe(true);
      expect(normals.every(p => !p.isBoss())).toBe(true);
      expect([0, 1, 2].map(i => battle.isWildBossSlot(i))).toEqual([true, false, false]);
      expect(battle.enemyLevels).toEqual(battle.enemyParty.map(p => p.level));
      expect(boss.level).toBeGreaterThan(Math.max(...normals.map(p => p.level)));

      await splashTurn();
      expect(activeEnemies()).toHaveLength(3);
    });
  });

  describe("trainer battles", () => {
    it("fill a lone trainer's one-member party to three and send all three out at once", async () => {
      game.override.startingWave(6).battleType(BattleType.TRAINER).randomTrainer({ trainerType: TrainerType.VICKY });
      await startTriple();
      expectTriple();

      const battle = game.scene.currentBattle;
      expect(battle.trainer?.isDouble()).toBe(false);
      expect(battle.enemyParty).toHaveLength(3);
      expect(battle.enemyLevels).toHaveLength(3);
      expect(battle.enemyParty.every(p => p.trainerSlot === TrainerSlot.TRAINER)).toBe(true);
      expect(activeEnemies().map(p => p.fieldPosition)).toEqual(TRIPLE_SPOTS);
      await splashTurn();
      expect(activeEnemies()).toHaveLength(3);
    });

    it("send a pair trainer's Pokémon as trainer, partner, trainer", async () => {
      game.override
        .startingWave(6)
        .battleType(BattleType.TRAINER)
        .randomTrainer({ trainerType: TrainerType.ACE_TRAINER });
      await startTriple();
      expectTriple();

      expect(game.scene.currentBattle.trainer?.variant).toBe(TrainerVariant.DOUBLE);
      expect(activeEnemies().map(p => p.trainerSlot)).toEqual([0, 1, 2].map(trainerSlotOfField));
    });

    describe("a pair's reserves (Tate & Liza)", () => {
      beforeEach(() => {
        game.override
          .startingWave(40)
          .battleType(BattleType.TRAINER)
          .randomTrainer({ trainerType: TrainerType.TATE })
          .enemySpecies(SpeciesId.MAGIKARP)
          .startingLevel(100);
      });

      it("refill the trainer's second slot (slot 3) from the trainer's own reserves", async () => {
        await startTriple();
        const party = game.scene.getEnemyParty();
        expect(party.map(p => p.trainerSlot)).toEqual([0, 1, 2, 3, 4, 5].map(trainerSlotOfField));
        const trainerReserve = party[4];
        const [, partnerMon, fallen] = game.scene.getEnemyField();
        fallen.hp = 1;

        game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY_3);
        game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
        game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
        await game.toNextTurn();

        expect(fallen.isFainted()).toBe(true);
        const field = game.scene.getEnemyField();
        expect(field[2]).toBe(trainerReserve);
        expect(field[2].trainerSlot).toBe(TrainerSlot.TRAINER);
        expect(field[1]).toBe(partnerMon);
        expect(field.every(p => p.isActive(true))).toBe(true);
      });

      it("send the trainer's last reserve out once when both its slots fall, never the partner's", async () => {
        await startTriple();
        const party = game.scene.getEnemyParty();
        const [trainerReserve, partnerReserves] = [party[4], [party[3], party[5]]];
        const [left, partnerMon, right] = game.scene.getEnemyField();
        left.hp = 1;
        right.hp = 1;

        game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY);
        game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY_3);
        game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
        await game.toNextTurn();

        expect(left.isFainted() && right.isFainted()).toBe(true);
        const active = activeEnemies();
        expect(active).toContain(trainerReserve);
        expect(active).toContain(partnerMon);
        expect(active).toHaveLength(2);
        expect(partnerReserves.every(p => !p.isOnField())).toBe(true);
        expect(game).toBeAtPhase("CommandPhase");
      });
    });

    describe("a pair whose members share one seed (Twins)", () => {
      /** The Twins' party of the triple test, for the double test after it */
      let triple: { species: SpeciesId; id: number }[] = [];
      const twinsParty = () => game.scene.getEnemyParty().map(p => ({ species: p.species.speciesId, id: p.id }));

      beforeEach(() => {
        game.override
          .startingWave(6)
          .battleType(BattleType.TRAINER)
          .randomTrainer({ trainerType: TrainerType.TWINS })
          .seed("triple-twins");
      });

      it("give the third member, the trainer's second, its own roll", async () => {
        await startTriple();
        expectTriple();
        triple = twinsParty();
        // with the shared seed it repeated the first member's species and id; the first two still share the seed (and
        // the id) as they always did
        expect(triple).toHaveLength(3);
        expect([triple[0].id, triple[1].id]).not.toContain(triple[2].id);
        expect(game.scene.getEnemyParty()[2].trainerSlot).toBe(TrainerSlot.TRAINER);
      });

      it("keep the first two exactly as the Double Battle challenge makes them", async () => {
        expect(triple).toHaveLength(3);
        game.challengeMode.addChallenge(Challenges.DOUBLE_BATTLE, 1, 0);
        await game.challengeMode.startBattle(...PARTY);
        expect(twinsParty()).toEqual(triple.slice(0, 2));
      });

      it("and as a run without a challenge makes them", async () => {
        expect(triple).toHaveLength(3);
        await game.classicMode.startBattle(...PARTY);
        expect(game.scene.currentBattle.fieldSize).toBe(2);
        expect(twinsParty()).toEqual(triple.slice(0, 2));
      });
    });

    it.each([
      { name: "the rival", wave: 8, trainerType: TrainerType.RIVAL },
      { name: "an evil team grunt", wave: 35 },
      { name: "an evil team admin", wave: 66 },
      { name: "the evil team boss", wave: 115 },
      { name: "an Elite Four member", wave: 182 },
      { name: "the Champion", wave: 190 },
    ])("make $name's fixed battle (wave $wave) 3 vs 3", async ({ wave, trainerType }) => {
      game.override.startingWave(wave);
      await startTriple();
      expectTriple();

      const battle = game.scene.currentBattle;
      expect(battle.battleType).toBe(BattleType.TRAINER);
      expect(game.scene.gameMode.isFixedBattle(wave)).toBe(true);
      if (trainerType != null) {
        expect(battle.trainer?.config.trainerType).toBe(trainerType);
      }
      expect(battle.enemyParty.length).toBeGreaterThanOrEqual(3);
      await splashTurn();
      expect(activeEnemies()).toHaveLength(3);
    });

    it.each<{ name: string; trainerType: Exclude<TrainerType, TrainerType.UNKNOWN>; wave: number }>([
      { name: "a gym leader (Brock)", trainerType: TrainerType.BROCK, wave: 20 },
      { name: "Volo", trainerType: TrainerType.VOLO, wave: 121 },
      { name: "Irida", trainerType: TrainerType.IRIDA, wave: 121 },
      { name: "Adaman", trainerType: TrainerType.ADAMAN, wave: 121 },
      { name: "Kamado", trainerType: TrainerType.KAMADO, wave: 121 },
      { name: "Sonia", trainerType: TrainerType.SONIA, wave: 121 },
      { name: "Hop", trainerType: TrainerType.HOP, wave: 121 },
      { name: "Peony", trainerType: TrainerType.PEONY, wave: 121 },
      { name: "Sada", trainerType: TrainerType.SADA, wave: 121 },
      { name: "Turo", trainerType: TrainerType.TURO, wave: 121 },
      { name: "Carmine", trainerType: TrainerType.CARMINE, wave: 121 },
      { name: "Briar", trainerType: TrainerType.BRIAR, wave: 121 },
    ])("make $name's battle 3 vs 3", async ({ trainerType, wave }) => {
      game.override.startingWave(wave).battleType(BattleType.TRAINER).randomTrainer({ trainerType });
      await startTriple();
      expectTriple();
      expect(game.scene.currentBattle.trainer?.config.trainerType).toBe(trainerType);
      expect(game.scene.getEnemyParty().length).toBeGreaterThanOrEqual(3);
    });
  });

  describe("the classic final boss", () => {
    /** Runs a real Challenge run with the Triple Battle challenge to the wave 200 final boss */
    async function runToFinalBoss(
      species: SpeciesId[] = [SpeciesId.KYUREM, SpeciesId.KYUREM, SpeciesId.KYUREM, SpeciesId.MAGIKARP],
    ): Promise<void> {
      game.override.startingWave(200).startingBiome(BiomeId.END).criticalHits(false).startingLevel(10000);
      await game.runToTitle();
      game.onNextPrompt("TitlePhase", UiMode.TITLE, () => {
        game.scene.gameMode = getGameMode(GameModes.CHALLENGE);
        game.scene.gameMode.setChallengeValue(Challenges.TRIPLE_BATTLE, 1);
        const starters = generateStarters(game.scene, species);
        const selectStarterPhase = new SelectStarterPhase();
        game.scene.phaseManager.pushPhase(new EncounterPhase(false));
        selectStarterPhase.initBattle(starters);
      });
      vi.spyOn(game.scene.ui, "shouldSkipDialogue").mockReturnValue(true);
      game.removeEnemyHeldItems();
      await game.phaseInterceptor.to("CommandPhase", false);
    }

    function expectThreeOnEternatus(formIndex: number): void {
      const battle = game.scene.currentBattle;
      expect(battle.isClassicFinalBoss).toBe(true);
      expect(battle.fieldSize).toBe(3);
      expect(activePlayers()).toHaveLength(3);
      expect(game.scene.getEnemyField()).toHaveLength(1);
      const eternatus = game.field.getEnemyPokemon();
      expect(eternatus.species.speciesId).toBe(SpeciesId.ETERNATUS);
      expect(eternatus.formIndex).toBe(formIndex);
      expect(eternatus.fieldPosition).toBe(FieldPosition.CENTER);
    }

    it("is three of the player's against Eternatus from phase 1, and phase 2 still comes", async () => {
      await runToFinalBoss();
      expectThreeOnEternatus(0);
      expect(activePlayers().map(p => p.fieldPosition)).toEqual(TRIPLE_SPOTS);

      game.move.use(MoveId.DRAGON_PULSE, BattlerIndex.PLAYER, BattlerIndex.ENEMY);
      game.move.use(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.use(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toNextTurn();

      expectThreeOnEternatus(1);
      expect(game.field.getEnemyPokemon()).toHaveFullHp();
    });

    // phase 2's "summon a second Pokémon" step is for a single phase 1 (stage A's review finding 1, here with three)
    it("sends no one out twice when phase 2 comes in the turn the third slot fainted", async () => {
      await runToFinalBoss([SpeciesId.KYUREM, SpeciesId.KYUREM, SpeciesId.MAGIKARP, SpeciesId.FEEBAS]);
      const [kyurem1, kyurem2, magikarp] = game.scene.getPlayerField();
      expect(magikarp.species.speciesId).toBe(SpeciesId.MAGIKARP);
      magikarp.hp = 1;

      game.move.use(MoveId.DRAGON_PULSE, BattlerIndex.PLAYER, BattlerIndex.ENEMY);
      game.move.use(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.use(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.move.forceEnemyMove(MoveId.TACKLE, BattlerIndex.PLAYER_3);
      game.setTurnOrder([BattlerIndex.ENEMY, BattlerIndex.PLAYER, BattlerIndex.PLAYER_2, BattlerIndex.PLAYER_3]);
      game.doSelectPartyPokemon(3);
      const postSummons: Pokemon[] = [];
      const origStart = PostSummonPhase.prototype.start;
      vi.spyOn(PostSummonPhase.prototype, "start").mockImplementation(function (this: PostSummonPhase) {
        postSummons.push(this.getPokemon());
        return origStart.call(this);
      });
      await game.toNextTurn();

      expect(magikarp.isFainted()).toBe(true);
      expectThreeOnEternatus(1);
      // Feebas takes the fallen third slot and is the only one that came out this turn
      expect(game.scene.getPlayerField().map(p => p.species.speciesId)).toEqual([
        SpeciesId.KYUREM,
        SpeciesId.KYUREM,
        SpeciesId.FEEBAS,
      ]);
      expect(game.scene.getPlayerField().slice(0, 2)).toEqual([kyurem1, kyurem2]);
      expect(postSummons.map(p => p.species.speciesId)).toEqual([SpeciesId.FEEBAS]);
    });

    it("comes back 3 vs 1 after reloading the session", async () => {
      await runToFinalBoss();

      await game.reload.reloadSession();

      expectThreeOnEternatus(0);
      expect(game.scene.currentBattle.enemyParty).toHaveLength(1);
    });
  });

  describe("Mystery Encounter battles", () => {
    /** Runs a Challenge run with the Triple Battle challenge to the encounter's option screen */
    async function runToEncounter(type: MysteryEncounterType, biome: BiomeId, wave: number): Promise<void> {
      game.override
        .mysteryEncounterChance(100)
        .mysteryEncounter(type)
        .startingWave(wave)
        .startingBiome(biome)
        .disableTrainerWaves()
        .startingLevel(100);
      vi.spyOn(MysteryEncounters, "mysteryEncountersByBiome", "get").mockReturnValue(
        new Map<BiomeId, MysteryEncounterType[]>([[biome, [type]]]),
      );
      await game.runToTitle();
      game.onNextPrompt(
        "TitlePhase",
        UiMode.TITLE,
        () => {
          game.scene.gameMode = getGameMode(GameModes.CHALLENGE);
          game.scene.gameMode.setChallengeValue(Challenges.TRIPLE_BATTLE, 1);
          const starters = generateStarters(game.scene, ME_PARTY);
          const selectStarterPhase = new SelectStarterPhase();
          game.scene.phaseManager.pushPhase(new EncounterPhase(false));
          selectStarterPhase.initBattle(starters);
        },
        () => game.isCurrentPhase("EncounterPhase"),
      );
      skipEncounterIntro();
      await game.phaseInterceptor.to("MysteryEncounterPhase", false);
      expect(game.scene.currentBattle.mysteryEncounter?.encounterType).toBe(type);
      // the encounter's wave starts single, as always
      expect(game.scene.currentBattle.fieldSize).toBe(1);
    }

    /** Clicks through the "What's this?" line that opens an encounter wave */
    function skipEncounterIntro(): void {
      game.onNextPrompt(
        "EncounterPhase",
        UiMode.MESSAGE,
        () => game.scene.ui.getHandler<BattleMessageUiHandler>().processInput(Button.ACTION),
        () => game.isCurrentPhase("MysteryEncounterPhase"),
        true,
      );
    }

    /** Picks the encounter's battle option and runs to the battle's first command */
    async function fight(option: number): Promise<void> {
      await runMysteryEncounterToEnd(game, option, undefined, true);
      // runMysteryEncounterToEnd can leave its option prompt queued, which would hold back move.select's
      (game.promptHandler as unknown as { prompts: unknown[] }).prompts.length = 0;
      expect(game).toBeAtPhase("CommandPhase");
    }

    it("put the player's three against an encounter's single enemy, in the centre", async () => {
      await runToEncounter(MysteryEncounterType.FIGHT_OR_FLIGHT, BiomeId.CAVE, 45);
      await fight(1);

      expectTriple(1);
      expect(game.scene.getEnemyField()).toHaveLength(1);
      expect(game.field.getEnemyPokemon().fieldPosition).toBe(FieldPosition.CENTER);
      expect(activePlayers().map(p => p.fieldPosition)).toEqual(TRIPLE_SPOTS);
      await splashTurn();
      expectTriple(1);
    });

    it("put the player's three against an encounter's two enemies, with its scripted opening moves", async () => {
      await runToEncounter(MysteryEncounterType.FIERY_FALLOUT, BiomeId.VOLCANO, 56);
      const pushed = vi.spyOn(game.scene.phaseManager, "pushPhase");
      await fight(1);

      expectTriple(2);
      const enemies = game.scene.getEnemyField();
      expect(enemies.map(p => p.species.speciesId)).toEqual([SpeciesId.VOLCARONA, SpeciesId.VOLCARONA]);
      // Fire Spin from each Volcarona, the second one's at the player's second slot (BattlerIndex.ENEMY_2 / PLAYER_2)
      const fireSpins = pushed.mock.calls
        .map(([phase]) => phase)
        .filter((p): p is MovePhase => p instanceof MovePhase && p.move.moveId === MoveId.FIRE_SPIN);
      expect(fireSpins.map(p => [p.pokemon, p.targets])).toEqual([
        [enemies[0], [BattlerIndex.PLAYER]],
        [enemies[1], [BattlerIndex.PLAYER_2]],
      ]);
      await splashTurn();
      expectTriple(2);
    });

    it("send a relay's reserves (강력한 물질?) into the free slots, two at once, the slot between kept", async () => {
      await runToEncounter(MysteryEncounterType.DARK_STRONG_STUFF, BiomeId.CAVE, 45);
      await fight(2);

      // the shining lead fell before turn 1 and its first friend took its slot: three on the field, two waiting
      const [left, middle, right] = game.scene.getEnemyField();
      expect([left, middle, right].every(p => p.isActive(true))).toBe(true);
      const reserves = game.scene
        .getEnemyParty()
        .filter(p => p.isAllowedInBattle() && !p.isOnField())
        .map(p => p.id);
      expect(reserves).toHaveLength(2);
      left.hp = 1;
      right.hp = 1;

      game.move.use(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY);
      game.move.use(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.use(MoveId.TACKLE, BattlerIndex.PLAYER_3, BattlerIndex.ENEMY_3);
      for (let i = 0; i < 3; i++) {
        await game.move.forceEnemyMove(MoveId.SPLASH);
      }
      await game.toNextTurn();

      expect([left, right].every(p => p.isFainted() && !p.isOnField())).toBe(true);
      // both reserves, alive, in the two fallen slots; the middle one stays where it was
      const field = game.scene.getEnemyField();
      expect(field[1]).toBe(middle);
      expect([field[0].id, field[2].id]).toEqualUnsorted(reserves);
      expect(field.every(p => p.isActive(true))).toBe(true);
      expect(field.map(p => p.getBattlerIndex())).toEqual([...ENEMY_SLOTS]);
    });

    it("let an encounter's trainer send three at once", async () => {
      await runToEncounter(MysteryEncounterType.MYSTERIOUS_CHALLENGERS, BiomeId.CAVE, 45);
      await fight(1);

      expectTriple(3);
      expect(game.scene.currentBattle.trainer).toBeTruthy();
      await splashTurn();
      expectTriple(3);
    });

    it("start the battle of a reloaded encounter wave as triple", async () => {
      await runToEncounter(MysteryEncounterType.FIGHT_OR_FLIGHT, BiomeId.CAVE, 45);
      const sessionData = (game.reload as unknown as { sessionData: SessionSaveData }).sessionData;
      expect(sessionData.battleType).toBe(BattleType.MYSTERY_ENCOUNTER);

      // the reload of ReloadHelper.reloadSession, up to the encounter's option screen instead of a command
      const titlePhase = new TitlePhase();
      game.scene.phaseManager.clearPhaseQueue();
      vi.spyOn(game.scene.gameData, "getSession").mockReturnValue(Promise.resolve(sessionData));
      game.scene.phaseManager.unshiftPhase(titlePhase);
      game.endPhase();
      game.scene.modifiers = [];
      skipEncounterIntro();
      await titlePhase["loadSaveSlot"](0);
      await game.phaseInterceptor.to("MysteryEncounterPhase", false);
      expect(game.scene.currentBattle.mysteryEncounter?.encounterType).toBe(MysteryEncounterType.FIGHT_OR_FLIGHT);
      expect(game.scene.gameMode.challenges.find(c => c.id === Challenges.TRIPLE_BATTLE)?.value).toBe(1);

      await fight(1);

      expectTriple(1);
    });
  });

  describe("reloading the session", () => {
    it("keeps a lone trainer's battle 3 vs 3", async () => {
      game.override.startingWave(6).battleType(BattleType.TRAINER).randomTrainer({ trainerType: TrainerType.VICKY });
      await startTriple();
      const enemyIds = game.scene.getEnemyParty().map(p => p.id);

      await game.reload.reloadSession();

      expectTriple();
      expect(game.scene.getEnemyParty().map(p => p.id)).toEqual(enemyIds);
      expect(game.scene.getEnemyParty().every(p => p.trainerSlot === TrainerSlot.TRAINER)).toBe(true);
    });

    it("keeps a pair trainer's trainer, partner, trainer slots", async () => {
      game.override
        .startingWave(40)
        .battleType(BattleType.TRAINER)
        .randomTrainer({ trainerType: TrainerType.TATE })
        .enemySpecies(SpeciesId.MAGIKARP);
      await startTriple();
      const enemyIds = game.scene.getEnemyParty().map(p => p.id);

      await game.reload.reloadSession();

      expectTriple();
      const party = game.scene.getEnemyParty();
      expect(party.map(p => p.id)).toEqual(enemyIds);
      expect(party.map(p => p.trainerSlot)).toEqual(party.map((_, i) => trainerSlotOfField(i)));
      expect(game.scene.currentBattle.trainer?.variant).toBe(TrainerVariant.DOUBLE);
    });

    it("keeps a boss wave's boss and its two normal wild Pokémon", async () => {
      game.override.startingWave(30).seed("triple-boss-wave");
      await startTriple();
      const before = game.scene.getEnemyParty().map(p => [p.id, p.level, p.isBoss()]);

      await game.reload.reloadSession();

      expectTriple();
      expect(game.scene.getEnemyParty().map(p => [p.id, p.level, p.isBoss()])).toEqual(before);
    });
  });
});

describe("Local fork - Triple Battle challenge: double battles keep their pair trainers", () => {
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
      .moveset([MoveId.SPLASH, MoveId.TACKLE])
      .enemyMoveset(MoveId.SPLASH)
      .startingWave(40)
      .startingLevel(100)
      .battleType(BattleType.TRAINER)
      .randomTrainer({ trainerType: TrainerType.TATE, trainerVariant: TrainerVariant.DOUBLE })
      .enemySpecies(SpeciesId.MAGIKARP);
  });

  /** The partner's slot falls: its own reserve comes out, as always */
  async function expectPartnerRefill(): Promise<void> {
    const battle = game.scene.currentBattle;
    expect(battle.fieldSize).toBe(2);
    const party = game.scene.getEnemyParty();
    const field = game.scene.getEnemyField();
    expect(field.map(p => [p.getBattlerIndex(), p.trainerSlot])).toEqual([
      [BattlerIndex.ENEMY, TrainerSlot.TRAINER],
      [BattlerIndex.ENEMY_2, TrainerSlot.TRAINER_PARTNER],
    ]);
    const partnerReserves = party.slice(2).filter(p => p.trainerSlot === TrainerSlot.TRAINER_PARTNER);
    field[1].hp = 1;

    game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY_2);
    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
    await game.toNextTurn();

    const after = game.scene.getEnemyField();
    expect(after[0]).toBe(field[0]);
    expect(partnerReserves).toContain(after[1]);
    expect(after.every(p => p.isActive(true))).toBe(true);
  }

  it("under the Double Battle challenge", async () => {
    game.challengeMode.addChallenge(Challenges.DOUBLE_BATTLE, 1, 0);
    await game.challengeMode.startBattle(...PARTY);
    await expectPartnerRefill();
  });

  it("without a challenge", async () => {
    await game.classicMode.startBattle(...PARTY);
    await expectPartnerRefill();
  });
});

describe("Local fork - Triple Battle challenge: its description", () => {
  it("says what the battles are, the final boss's three against one included", () => {
    const desc = (lang: string) =>
      JSON.parse(fs.readFileSync(path.join(process.cwd(), `locales/${lang}/challenges.json`), "utf8")).tripleBattle
        .desc as string;
    expect(desc("ko")).toContain("트리플 배틀");
    expect(desc("ko")).toContain("최종 보스(3대1)");
    expect(desc("ko")).not.toContain("3대3");
    expect(desc("en")).toContain("the final boss (three against one)");
    expect(desc("en")).not.toContain("3-on-3");
  });
});
