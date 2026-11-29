// Local fork (2026-11-22): the marks the Session Editor leaves in what it saves (session-editor-flags.ts). The user:
// "세이브 에디터를 거친 세이브는 표시가 남아서 증표 수집같은게 안되도록 해보죠", then "세션 에디팅으로 얻은 포켓몬, 볼을
// 던져 잡은건 등록되지만, 세션 에디팅으로 만든 포켓몬에는 표식이 붙어 증표/업적/도감 수집 관련이 안되도록", choosing
// "업적" and "클리어 기록·해금".

import { getGameMode } from "#app/game-mode";
import { speciesDataRegistry } from "#app/global-species-data-registry";
import type { SpeciesFormChange } from "#data/pokemon-forms";
import { awardEndlessMilestoneRibbon, awardPartyRibbon } from "#data/pokemon-marks";
import { isSessionEditedBySessionEditor, runLeavesClearRecords } from "#data/session-editor-flags";
import { AbilityId } from "#enums/ability-id";
import { BiomeId } from "#enums/biome-id";
import { GameModes } from "#enums/game-modes";
import { MoveId } from "#enums/move-id";
import { MysteryEncounterType } from "#enums/mystery-encounter-type";
import { PokeballType } from "#enums/pokeball";
import { PokemonMark } from "#enums/pokemon-mark";
import { SpeciesFormKey } from "#enums/species-form-key";
import { SpeciesId } from "#enums/species-id";
import { Unlockables } from "#enums/unlockables";
import type { EnemyPokemon } from "#field/pokemon";
import * as MysteryEncounters from "#mystery-encounters/mystery-encounter-biomes";
import { CIVILIZATION_ENCOUNTER_BIOMES } from "#mystery-encounters/mystery-encounter-biomes";
import { GameOverPhase } from "#phases/game-over-phase";
import { LevelUpPhase } from "#phases/level-up-phase";
import { achvs } from "#system/achv";
import { PokemonData } from "#system/pokemon-data";
import { RibbonData } from "#system/ribbon-data";
import { GameManager } from "#test/framework/game-manager";
import { runMysteryEncounterToEnd } from "#test/utils/encounter-test-utils";
import i18next from "i18next";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

describe("Local fork - the Session Editor's marks (편집됨)", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  describe("in a run", () => {
    beforeEach(() => {
      game = new GameManager(phaserGame);
      game.override
        .battleStyle("single")
        .enemySpecies(SpeciesId.MAGIKARP)
        .enemyAbility(AbilityId.BALL_FETCH)
        .enemyMoveset(MoveId.SPLASH)
        .moveset([MoveId.SPLASH])
        .startingLevel(50)
        .enemyLevel(5);
    });

    it("the Pokémon's mark is saved only when set, survives JSON and goes to the Pokémon made from it", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER);
      const [edited, plain] = game.scene.getPlayerParty();
      expect(edited.sessionEditorEdited).toBe(false);
      edited.sessionEditorEdited = true;

      const editedData = new PokemonData(edited);
      expect(editedData.sessionEditorEdited).toBe(true);
      // Other Pokémon's saves are unchanged: no key at all
      expect(JSON.stringify(new PokemonData(plain))).not.toContain("sessionEditorEdited");

      const reread = new PokemonData(JSON.parse(JSON.stringify(editedData)));
      expect(reread.sessionEditorEdited).toBe(true);
      const rebuilt = reread.toPokemon();
      expect(rebuilt.sessionEditorEdited).toBe(true);
      rebuilt.destroy();
      // Only a real `true` counts
      expect(
        new PokemonData({ ...JSON.parse(JSON.stringify(editedData)), sessionEditorEdited: "yes" }).sessionEditorEdited,
      ).toBeUndefined();
    });

    it("the run's mark and the Pokémon's survive a save and a reload, and every later save keeps them", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER);
      const { gameData } = game.scene;
      expect(game.scene.editedBySessionEditor).toBe(false);
      // A run the editor never saved writes no mark
      expect(JSON.stringify(gameData.getSessionSaveData())).not.toContain("editedBySessionEditor");

      game.scene.editedBySessionEditor = true;
      game.scene.getPlayerParty()[0].sessionEditorEdited = true;
      const saved = gameData.parseSessionData(JSON.stringify(gameData.getSessionSaveData()));
      expect(saved.editedBySessionEditor).toBe(true);
      expect(saved.party.map(p => p.sessionEditorEdited)).toEqual([true, undefined]);

      // A fresh page knows nothing of the run: everything comes from the session
      game.scene.editedBySessionEditor = false;
      (game.reload as unknown as { sessionData: unknown }).sessionData = saved;
      await game.reload.reloadSession();

      expect(game.scene.editedBySessionEditor).toBe(true);
      expect(game.scene.getPlayerParty().map(p => p.sessionEditorEdited)).toEqual([true, false]);
      const next = gameData.getSessionSaveData();
      expect(next.editedBySessionEditor).toBe(true);
      expect(next.party[0].sessionEditorEdited).toBe(true);
      // The run-history entry and the slot list read the same marks
      expect(isSessionEditedBySessionEditor(next)).toBe(true);
    });

    it("a session holding a Pokémon the editor made is an edited run even without the run's own mark", async () => {
      expect(isSessionEditedBySessionEditor(null)).toBe(false);
      expect(isSessionEditedBySessionEditor({ party: [{}, {}] })).toBe(false);
      expect(isSessionEditedBySessionEditor({ editedBySessionEditor: true, party: [] })).toBe(true);
      expect(isSessionEditedBySessionEditor({ party: [{}, { sessionEditorEdited: true }] })).toBe(true);

      await game.classicMode.startBattle(SpeciesId.BULBASAUR);
      const { gameData } = game.scene;
      game.scene.getPlayerParty()[0].sessionEditorEdited = true;
      const saved = gameData.parseSessionData(JSON.stringify(gameData.getSessionSaveData()));
      expect(saved.editedBySessionEditor).toBeUndefined();

      (game.reload as unknown as { sessionData: unknown }).sessionData = saved;
      await game.reload.reloadSession();
      expect(game.scene.editedBySessionEditor).toBe(true);
      expect(runLeavesClearRecords()).toBe(false);
    });

    it("no achievement unlocks during an edited run; the next run is ordinary again", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR);
      const { gameData } = game.scene;
      delete gameData.achvUnlocks[achvs.SPLICE.id];

      game.scene.editedBySessionEditor = true;
      expect(game.scene.validateAchv(achvs.SPLICE)).toBe(false);
      expect(gameData.achvUnlocks[achvs.SPLICE.id]).toBeUndefined();

      // The run ends (save & quit, game over): the next one starts unedited
      game.scene.reset();
      expect(game.scene.editedBySessionEditor).toBe(false);
      expect(runLeavesClearRecords()).toBe(true);
      expect(game.scene.validateAchv(achvs.SPLICE)).toBe(true);
      expect(gameData.achvUnlocks[achvs.SPLICE.id]).toBeDefined();
    });

    it("an edited Pokémon's marks join no collection and it records nothing in the Pokédex", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER);
      const { gameData } = game.scene;
      game.scene.editedBySessionEditor = true;
      const [edited, plain] = game.scene.getPlayerParty();
      edited.sessionEditorEdited = true;
      // a ribbon the party still gets in an edited run (the clear ribbons are not given at all: see below)
      const ribbon = PokemonMark.MASTER_RANK_RIBBON;
      const countBefore = gameData.markCounts[ribbon] ?? 0;

      // Both carry the ribbon; only the plain one's line collects it
      expect(awardPartyRibbon(ribbon)).toBe(true);
      expect(edited.hasMark(ribbon)).toBe(true);
      expect(plain.hasMark(ribbon)).toBe(true);
      expect(gameData.markCounts[ribbon]).toBe(countBefore + 1);
      expect(gameData.starterData[SpeciesId.BULBASAUR].marks ?? []).not.toContain(ribbon);
      expect(gameData.starterData[SpeciesId.CHARMANDER].marks).toContain(ribbon);
      gameData.registerMarks([PokemonMark.DUSK_MARK], edited);
      expect(gameData.markCounts[PokemonMark.DUSK_MARK] ?? 0).toBe(0);

      // No Pokédex entry: seen, caught, shiny, form, nature, ability
      const entry = gameData.dexData[SpeciesId.BULBASAUR];
      const before = {
        seenAttr: entry.seenAttr,
        caughtAttr: entry.caughtAttr,
        seenCount: entry.seenCount,
        caughtCount: entry.caughtCount,
        natureAttr: entry.natureAttr,
        abilityAttr: gameData.starterData[SpeciesId.BULBASAUR].abilityAttr,
        candy: gameData.starterData[SpeciesId.BULBASAUR].candyCount,
      };
      edited.shiny = true;
      edited.variant = 2;
      edited.abilityIndex = 2;
      gameData.setPokemonSeen(edited, true);
      expect(await gameData.setPokemonCaught(edited, true, false, false)).toBe(false);
      expect(await gameData.setPokemonCaught(edited, false)).toBe(false);
      expect({
        seenAttr: entry.seenAttr,
        caughtAttr: entry.caughtAttr,
        seenCount: entry.seenCount,
        caughtCount: entry.caughtCount,
        natureAttr: entry.natureAttr,
        abilityAttr: gameData.starterData[SpeciesId.BULBASAUR].abilityAttr,
        candy: gameData.starterData[SpeciesId.BULBASAUR].candyCount,
      }).toEqual(before);
      // Not even the shiny mark a catch would give
      expect(edited.hasMark(PokemonMark.EPIC_SHINY_MARK)).toBe(false);
    });

    it("an edited Pokémon reaching full friendship leaves no Pokédex ribbon; a plain one does", async () => {
      await game.classicMode.startBattle(SpeciesId.MEWTWO, SpeciesId.MEW);
      const { gameData } = game.scene;
      game.scene.editedBySessionEditor = true;
      const [mewtwo, mew] = game.scene.getPlayerParty();
      mewtwo.sessionEditorEdited = true;
      for (const pokemon of [mewtwo, mew]) {
        pokemon.friendship = 250;
        pokemon.addFriendship(10);
        expect(pokemon.friendship).toBe(255);
      }
      expect(gameData.dexData[SpeciesId.MEWTWO].ribbons.has(RibbonData.FRIENDSHIP)).toBe(false);
      expect(gameData.dexData[SpeciesId.MEW].ribbons.has(RibbonData.FRIENDSHIP)).toBe(true);
    });

    it("an edited run records no Endless milestone ribbon and no best money from a load", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR);
      const { gameData } = game.scene;
      game.scene.gameMode = getGameMode(GameModes.ENDLESS);
      const [pokemon] = game.scene.getPlayerParty();

      game.scene.editedBySessionEditor = true;
      expect(awardEndlessMilestoneRibbon(500)).toBeNull();
      expect(pokemon.hasMark(PokemonMark.ABILITY_RIBBON)).toBe(false);
      game.scene.editedBySessionEditor = false;
      expect(awardEndlessMilestoneRibbon(500)).toBe(PokemonMark.ABILITY_RIBBON);

      // the money a session holds is the best money only in a run the editor did not save
      for (const edited of [true, false]) {
        game.scene.editedBySessionEditor = edited;
        game.scene.money = 9_000_000;
        const saved = gameData.parseSessionData(JSON.stringify(gameData.getSessionSaveData()));
        gameData.gameStats.highestMoney = 0;
        (game.reload as unknown as { sessionData: unknown }).sessionData = saved;
        await game.reload.reloadSession();
        expect(gameData.gameStats.highestMoney, `edited: ${edited}`).toBe(edited ? 0 : 9_000_000);
      }
    });

    it("an edited run's Endless clear gives no Endless Master Ribbon and its levels set no best level", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER);
      const { gameData } = game.scene;
      game.scene.gameMode = getGameMode(GameModes.ENDLESS);
      const party = game.scene.getPlayerParty();
      // the ending's dialogue is not played here (its callback runs the rest of the game over)
      vi.spyOn(game.scene.ui, "showDialogue").mockImplementation(() => {});
      const ribbon = PokemonMark.ENDLESS_MASTER_RIBBON;

      for (const edited of [true, false]) {
        game.scene.editedBySessionEditor = edited;
        const countBefore = gameData.markCounts[ribbon] ?? 0;
        new GameOverPhase(true).start();
        expect(
          party.every(p => p.hasMark(ribbon)),
          `edited: ${edited}`,
        ).toBe(!edited);
        expect(gameData.markCounts[ribbon] ?? 0, `edited: ${edited}`).toBe(countBefore + (edited ? 0 : party.length));

        gameData.gameStats.highestLevel = 0;
        const levelUp = new LevelUpPhase(0, 50, 9000);
        vi.spyOn(levelUp, "end").mockImplementation(() => {});
        levelUp.start();
        expect(gameData.gameStats.highestLevel, `edited: ${edited}`).toBe(edited ? 0 : 9000);
      }
    });

    it("a Pokémon caught with a ball in the same edited run records as usual", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR);
      const { gameData } = game.scene;
      game.scene.editedBySessionEditor = true;
      game.scene.getPlayerParty()[0].sessionEditorEdited = true;

      const wild = game.field.getEnemyPokemon();
      wild.addMark(PokemonMark.DUSK_MARK);
      const caughtBefore = gameData.dexData[SpeciesId.MAGIKARP].caughtCount;
      const duskBefore = gameData.markCounts[PokemonMark.DUSK_MARK] ?? 0;

      game.scene.pokeballCounts[PokeballType.MASTER_BALL] = 1;
      game.doThrowPokeball(PokeballType.MASTER_BALL);
      await game.toEndOfTurn();

      const caught = game.scene.getPlayerParty().at(-1)!;
      expect(caught.species.speciesId).toBe(SpeciesId.MAGIKARP);
      expect(caught.sessionEditorEdited).toBe(false);
      expect(gameData.dexData[SpeciesId.MAGIKARP].caughtCount).toBe(caughtBefore + 1);
      expect(gameData.dexData[SpeciesId.MAGIKARP].caughtAttr).not.toBe(0n);
      expect(gameData.markCounts[PokemonMark.DUSK_MARK]).toBe(duskBefore + 1);
      expect(gameData.starterData[SpeciesId.MAGIKARP].marks).toContain(PokemonMark.DUSK_MARK);
      // The run stays edited (no achievements), and the editor's Pokémon still records nothing
      expect(game.scene.editedBySessionEditor).toBe(true);
    });

    it("evolution and form changes keep the mark and record nothing; a fusion with an edited Pokémon is one", async () => {
      await game.classicMode.startBattle(
        SpeciesId.CHARMANDER,
        SpeciesId.SQUIRTLE,
        SpeciesId.CHARIZARD,
        SpeciesId.BULBASAUR,
      );
      const { gameData } = game.scene;
      game.scene.editedBySessionEditor = true;
      const [charmander, squirtle, charizard, bulbasaur] = game.scene.getPlayerParty();
      charmander.sessionEditorEdited = true;
      charizard.sessionEditorEdited = true;
      gameData.dexData[SpeciesId.CHARMANDER].caughtAttr ||= charmander.getDexAttr();
      gameData.dexData[SpeciesId.SQUIRTLE].caughtAttr ||= squirtle.getDexAttr();
      gameData.dexData[SpeciesId.CHARMELEON].caughtAttr = 0n;
      gameData.dexData[SpeciesId.WARTORTLE].caughtAttr = 0n;
      gameData.dexData[SpeciesId.CHARMANDER].ivs = [0, 0, 0, 0, 0, 0];
      gameData.dexData[SpeciesId.CHARMELEON].ivs = [0, 0, 0, 0, 0, 0];
      charmander.ivs = [31, 31, 31, 31, 31, 31];

      await charmander.evolve(speciesDataRegistry.getEvolutions(SpeciesId.CHARMANDER)[0], charmander.getSpeciesForm());
      expect(charmander.species.speciesId).toBe(SpeciesId.CHARMELEON);
      expect(charmander.sessionEditorEdited).toBe(true);
      expect(gameData.dexData[SpeciesId.CHARMELEON].caughtAttr).toBe(0n);
      expect(gameData.dexData[SpeciesId.CHARMELEON].ivs).toEqual([0, 0, 0, 0, 0, 0]);
      expect(gameData.dexData[SpeciesId.CHARMANDER].ivs).toEqual([0, 0, 0, 0, 0, 0]);

      // The plain one in the same run evolves into a Pokédex entry as usual
      await squirtle.evolve(speciesDataRegistry.getEvolutions(SpeciesId.SQUIRTLE)[0], squirtle.getSpeciesForm());
      expect(squirtle.species.speciesId).toBe(SpeciesId.WARTORTLE);
      expect(gameData.dexData[SpeciesId.WARTORTLE].caughtAttr).not.toBe(0n);

      const charizardDex = gameData.dexData[SpeciesId.CHARIZARD].caughtAttr;
      await charizard.changeForm({ formKey: SpeciesFormKey.MEGA_X } as SpeciesFormChange);
      expect(charizard.getFormKey()).toBe(SpeciesFormKey.MEGA_X);
      expect(charizard.sessionEditorEdited).toBe(true);
      expect(gameData.dexData[SpeciesId.CHARIZARD].caughtAttr).toBe(charizardDex);

      // A fusion with an edited Pokémon is one, and stays one when unfused
      expect(bulbasaur.sessionEditorEdited).toBe(false);
      bulbasaur.fuse(charizard);
      expect(bulbasaur.sessionEditorEdited).toBe(true);
      expect(new PokemonData(bulbasaur).sessionEditorEdited).toBe(true);
      await bulbasaur.unfuse();
      expect(bulbasaur.sessionEditorEdited).toBe(true);
    });

    it.each([
      { edited: false, recorded: true },
      { edited: true, recorded: false },
    ])(
      "an Endless run's best wave is recorded unless the editor saved the run (edited: $edited)",
      async ({ edited, recorded }) => {
        game.override.startingWave(7);
        await game.classicMode.startBattle(SpeciesId.BULBASAUR);
        game.scene.gameMode = getGameMode(GameModes.ENDLESS);
        game.scene.editedBySessionEditor = edited;
        const { gameStats } = game.scene.gameData;
        gameStats.highestEndlessWave = 0;

        game.move.select(MoveId.SPLASH);
        await game.doKillOpponents();
        await game.phaseInterceptor.to("BattleEndPhase");
        expect(gameStats.highestEndlessWave).toBe(recorded ? 8 : 0);
      },
    );

    it("the edited marks have their texts in both languages", () => {
      for (const lang of ["ko", "en"]) {
        const t = i18next.getFixedT(lang);
        expect(t("saveSlotSelectUiHandler:sessionEditorEdited")).not.toBe("sessionEditorEdited");
        expect(t("pokemonSummary:sessionEditorEdited")).not.toBe("sessionEditorEdited");
        expect(t("pokemonSummary:sessionEditorEditedTooltip")).not.toBe("sessionEditorEditedTooltip");
      }
    });
  });

  describe("trading at the GTS and the Hyper GTS", () => {
    const useEncounter = (type: MysteryEncounterType) => {
      const biomeMap = new Map<BiomeId, MysteryEncounterType[]>();
      CIVILIZATION_ENCOUNTER_BIOMES.forEach(biome => {
        biomeMap.set(biome, [type]);
      });
      vi.spyOn(MysteryEncounters, "mysteryEncountersByBiome", "get").mockReturnValue(biomeMap);
    };

    beforeEach(() => {
      game = new GameManager(phaserGame);
      game.override.mysteryEncounterChance(100).startingWave(45).startingBiome(BiomeId.CAVE).disableTrainerWaves();
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it.each([
      { type: MysteryEncounterType.GLOBAL_TRADE_SYSTEM, name: "GTS" },
      { type: MysteryEncounterType.HYPER_GLOBAL_TRADE_SYSTEM, name: "Hyper GTS" },
    ])("what an edited Pokémon is traded for is edited too and records nothing ($name)", async ({ type }) => {
      useEncounter(type);
      await game.runToMysteryEncounter(type, [SpeciesId.LAPRAS, SpeciesId.MEWTWO, SpeciesId.ABRA]);
      const { gameData } = game.scene;
      game.scene.editedBySessionEditor = true;
      const member = game.scene.getPlayerParty()[1];
      member.sessionEditorEdited = true;
      const offer = (
        game.scene.currentBattle.mysteryEncounter!.misc.tradeOptionsMap as Map<number, EnemyPokemon[]>
      ).get(member.id)![0];
      // no Pokédex IVs either (addPokemonDataToDexAndValidateAchievements records them into the root's entry)
      const root = offer.species.getRootSpeciesId(true);
      gameData.dexData[root].ivs = [0, 0, 0, 0, 0, 0];
      const dexBefore = {
        caughtAttr: gameData.dexData[offer.species.speciesId].caughtAttr,
        caughtCount: gameData.dexData[offer.species.speciesId].caughtCount,
        rootIvs: [0, 0, 0, 0, 0, 0],
      };

      await runMysteryEncounterToEnd(game, 1, { pokemonNo: 2, optionNo: 1 });

      const received = game.scene.getPlayerParty().at(-1)!;
      expect(received.species).toBe(offer.species);
      expect(received.sessionEditorEdited).toBe(true);
      expect(received.ivs.some(iv => iv > 0)).toBe(true); // so IVs it recorded would show
      expect({
        caughtAttr: gameData.dexData[offer.species.speciesId].caughtAttr,
        caughtCount: gameData.dexData[offer.species.speciesId].caughtCount,
        rootIvs: gameData.dexData[root].ivs,
      }).toEqual(dexBefore);
    });
  });

  describe("at the end of a Classic run", () => {
    beforeEach(() => {
      game = new GameManager(phaserGame);
      game.override
        .moveset([MoveId.ICE_BEAM, MoveId.SPLASH])
        .ability(AbilityId.BALL_FETCH)
        .battleStyle("single")
        .criticalHits(false)
        .enemyAbility(AbilityId.BALL_FETCH)
        .enemyMoveset(MoveId.SPLASH)
        .startingWave(200)
        .startingBiome(BiomeId.END)
        .startingLevel(10000);
    });

    it("an edited run's win leaves no records or unlocks, but the clear's voucher still comes", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR);
      const { gameData } = game.scene;
      game.scene.editedBySessionEditor = true;
      gameData.unlocks[Unlockables.ENDLESS_MODE] = false;
      const sessionsWon = gameData.gameStats.sessionsWon;
      const winCount = gameData.starterData[SpeciesId.BULBASAUR].classicWinCount;
      vi.spyOn(game.scene, "validateAchv");

      // Final boss phase 1, then phase 2 (as in game-over-phase.test.ts)
      game.move.select(MoveId.ICE_BEAM);
      await game.toNextTurn();
      game.move.select(MoveId.ICE_BEAM);
      await game.phaseInterceptor.to("PostGameOverPhase", false);

      const log = game.phaseInterceptor.phaseLog;
      expect(log).toContain("GameOverPhase");
      expect(log).not.toContain("UnlockPhase");
      expect(log).not.toContain("RibbonModifierRewardPhase");
      expect(log).toContain("GameOverModifierRewardPhase");
      expect(gameData.unlocks[Unlockables.ENDLESS_MODE]).toBe(false);
      expect(game.scene.validateAchv).toHaveBeenCalledWith(achvs.CLASSIC_VICTORY);
      expect(gameData.achvUnlocks[achvs.CLASSIC_VICTORY.id]).toBeFalsy();
      expect(gameData.gameStats.sessionsWon).toBe(sessionsWon);
      expect(gameData.starterData[SpeciesId.BULBASAUR].classicWinCount).toBe(winCount);
    });
  });
});
