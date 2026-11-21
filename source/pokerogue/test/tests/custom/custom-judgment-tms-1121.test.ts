// Local fork (2026-11-21): 심판의뭉치(<type>), the typed Judgments (src/data/moves/judgment-type-moves.ts). The user:
// "심판의뭉치는 타입별 기술머신을 따로 만들어서 파티에 아르세우스가 있을때 드롭되고 아르세우스만 배울 수 있게 해두고".
// 17 moves (every type but Normal) with Judgment's numbers and a fixed type, 하이퍼볼 등급 TMs that only Arceus learns,
// so the TM reward generator deals them only while Arceus (or a fusion with it) is in the party; no other way to learn
// them (level-up, egg moves, Sketch; the Master TM and the Memory Mushroom for anyone but Arceus); Judgment's animation;
// Z / Max powers. The original Judgment is Normal (plates no longer change Arceus's type: that part is the plate change's
// own test).
// Local fork (2026-11-21), review fixes: they stay with Arceus (unsplicing, the Weird Dream, a save load take them off a
// Pokémon that is no longer Arceus, and anyone else's fails); the Moveset Randomizer's lists are as before them; the
// Master TM offers them to Arceus (or a fusion with it).
import { __INTERNAL_TEST_EXPORTS, generateMoveset } from "#app/ai/ai-moveset-gen";
import type { BattleScene } from "#app/battle-scene";
import { speciesDataRegistry } from "#app/global-species-data-registry";
import { speciesEggMoves } from "#balance/egg-moves";
import { ULTRA_TIER_TM_LEVEL_REQUIREMENT, ULTRA_TM_MOVESET_WEIGHT } from "#balance/moves/moveset-generation";
import { getTmNumber, tmPoolTiers } from "#balance/tm-pool-tiers";
import { getMoveAnimFileName } from "#data/battle-anims";
import { MovesetRandomizerChallenge } from "#data/challenge";
import { allMoves, modifierTypes } from "#data/data-lists";
import { AbilityId } from "#enums/ability-id";
import { BattlerIndex } from "#enums/battler-index";
import { BiomeId } from "#enums/biome-id";
import { Challenges } from "#enums/challenges";
import { ModifierTier } from "#enums/modifier-tier";
import { MoveCategory } from "#enums/move-category";
import { MoveFlags } from "#enums/move-flags";
import { MoveId } from "#enums/move-id";
import { MoveResult } from "#enums/move-result";
import { MysteryEncounterType } from "#enums/mystery-encounter-type";
import { PokemonType } from "#enums/pokemon-type";
import { SpeciesId } from "#enums/species-id";
import { TrainerSlot } from "#enums/trainer-slot";
import { EnemyPokemon, type PlayerPokemon, type Pokemon } from "#field/pokemon";
import {
  getMasterTmMoves,
  getMasterTmMovesByType,
  hasMasterTmMove,
  isMasterTmMove,
  MASTER_TM_EXCLUDED_MOVES,
  MasterTmModifier,
} from "#modifiers/custom-consumables";
import { type ModifierTypeGenerator, TmModifierType } from "#modifiers/modifier-type";
import { invalidMetronomeMoves, invalidSketchMoves } from "#moves/invalid-moves";
import {
  canLearnJudgmentTypeMoves,
  canUseJudgmentTypeMove,
  getJudgmentAnimSourceId,
  isJudgmentTypeMove,
  JUDGMENT_TYPE_MOVE_IDS,
  JUDGMENT_TYPE_MOVES,
} from "#moves/judgment-type-moves";
import { getStrayJudgmentFallbackMove, removeStrayJudgmentTypeMoves } from "#moves/judgment-type-moveset";
import { PokemonMove } from "#moves/pokemon-move";
import { getMaxMovePower, getZMovePower, isZMaxOnlyMove } from "#moves/zmax-data";
import * as EncounterTransformationSequence from "#mystery-encounters/encounter-transformation-sequence";
import * as MysteryEncounters from "#mystery-encounters/mystery-encounter-biomes";
import { PokemonData } from "#system/pokemon-data";
import { GameManager } from "#test/framework/game-manager";
import { runMysteryEncounterToEnd } from "#test/utils/encounter-test-utils";
import { getEnumValues } from "#utils/enums";
import { toCamelCase, toKebabCase } from "#utils/strings";
import { existsSync, readFileSync } from "node:fs";
import i18next from "i18next";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

/** Every type but Normal, in `PokemonType` order */
const TYPES = Array.from({ length: 17 }, (_, i) => (i + 1) as PokemonType);

/** The number of a move's TM (`getTmNumber` pads it) */
function tmNumber(move: MoveId): number {
  return Number(getTmNumber(move));
}

describe("Local fork (2026-11-21) - 심판의뭉치(<type>): typed Judgment TMs for Arceus only", () => {
  describe("the moves", () => {
    it("appends 17 moves after 다이검무 (ids 959-975), one per type but Normal, in type order", () => {
      expect(JUDGMENT_TYPE_MOVES.map(([type]) => type)).toEqual(TYPES);
      expect(JUDGMENT_TYPE_MOVE_IDS).toHaveLength(17);
      JUDGMENT_TYPE_MOVE_IDS.forEach((id, index) => {
        expect(id, MoveId[id]).toBe(MoveId.MAX_SWORDS_DANCE + 1 + index);
        expect(MoveId[id]).toBe(`JUDGMENT_${PokemonType[TYPES[index]]}`);
      });
      expect(MoveId.JUDGMENT_FIGHTING).toBe(959);
      expect(MoveId.JUDGMENT_FAIRY).toBe(975);
      // the end of the enum
      expect(MoveId[MoveId.JUDGMENT_FAIRY + 1]).toBeUndefined();
      expect(allMoves.length).toBe(MoveId.JUDGMENT_FAIRY + 1);
      expect(allMoves.every((move, index) => move.id === index)).toBe(true);
    });

    it("has Judgment's numbers with a fixed type and no form-following type", () => {
      const judgment = allMoves[MoveId.JUDGMENT];
      expect(judgment.hasAttr("FormChangeItemTypeAttr")).toBe(true);
      for (const [type, id] of JUDGMENT_TYPE_MOVES) {
        const move = allMoves[id];
        expect(move.is("AttackMove"), MoveId[id]).toBe(true);
        expect(move.type, MoveId[id]).toBe(type);
        expect(move.category, MoveId[id]).toBe(MoveCategory.SPECIAL);
        expect(move.power, MoveId[id]).toBe(100);
        expect(move.accuracy, MoveId[id]).toBe(100);
        expect(move.pp, MoveId[id]).toBe(10);
        expect(move.priority, MoveId[id]).toBe(0);
        expect(move.chance, MoveId[id]).toBe(-1);
        expect(move.moveTarget, MoveId[id]).toBe(judgment.moveTarget);
        expect(move.hasFlag(MoveFlags.MAKES_CONTACT), MoveId[id]).toBe(false);
        expect(move.isUnimplemented, MoveId[id]).toBe(false);
        expect(move.hasAttr("FormChangeItemTypeAttr"), MoveId[id]).toBe(false);
        expect(move.hasAttr("VariableMoveTypeAttr"), MoveId[id]).toBe(false);
        expect(isZMaxOnlyMove(id), MoveId[id]).toBe(false);
        expect(isJudgmentTypeMove(id), MoveId[id]).toBe(true);
      }
      // only the Fire one thaws a frozen target (every Fire attack does, from the `AttackMove` constructor)
      for (const id of JUDGMENT_TYPE_MOVE_IDS) {
        expect(allMoves[id].hasAttr("HealStatusEffectAttr"), MoveId[id]).toBe(id === MoveId.JUDGMENT_FIRE);
      }
      expect(isJudgmentTypeMove(MoveId.JUDGMENT)).toBe(false);
    });

    it("has the same flags as Judgment", () => {
      const flagsOf = (id: MoveId): number => (allMoves[id] as unknown as { flags: number }).flags;
      for (const id of JUDGMENT_TYPE_MOVE_IDS) {
        expect(flagsOf(id), MoveId[id]).toBe(flagsOf(MoveId.JUDGMENT));
      }
    });

    it("is named 심판의뭉치(<type>) in Korean with the in-game type names, Judgment (<Type>) in English", () => {
      const koMoves = readJson<Record<string, { name: string; effect: string }>>("locales/ko/move.json");
      const enMoves = readJson<Record<string, { name: string; effect: string }>>("locales/en/move.json");
      const koTypes = readJson<{ type: Record<string, string> }>("locales/ko/pokemon-info.json").type;
      const enTypes = readJson<{ type: Record<string, string> }>("locales/en/pokemon-info.json").type;
      for (const [type, id] of JUDGMENT_TYPE_MOVES) {
        const key = toCamelCase(MoveId[id]);
        const typeKey = toCamelCase(PokemonType[type]);
        expect(koMoves[key]?.name, key).toBe(`심판의뭉치(${koTypes[typeKey]})`);
        expect(koMoves[key]?.effect, key).toContain(`${koTypes[typeKey]}타입`);
        expect(koMoves[key]?.effect, key).toContain("아르세우스");
        expect(enMoves[key]?.name, key).toBe(`Judgment (${enTypes[typeKey]})`);
        expect(enMoves[key]?.effect, key).toContain(`${enTypes[typeKey]}-type`);
        // tests run in English
        expect(allMoves[id].name, key).toBe(`Judgment (${enTypes[typeKey]})`);
      }
      expect(koMoves.judgmentFire.name).toBe("심판의뭉치(불꽃)");
      expect(koMoves.judgmentPsychic.name).toBe("심판의뭉치(에스퍼)");
      expect(koMoves.judgmentDark.name).toBe("심판의뭉치(악)");
      // the original Judgment no longer says its type follows the held Plate (or a Memory)
      expect(koMoves.judgment.name).toBe("심판의뭉치");
      expect(koMoves.judgment.effect).not.toContain("메모리");
      expect(koMoves.judgment.effect).toContain("노말");
      expect(enMoves.judgment.effect).not.toContain("Memory");
      expect(enMoves.judgment.effect).toContain("Normal type");
    });

    it("has Judgment's Z power and the default Max power of its type", () => {
      expect(getZMovePower(MoveId.JUDGMENT)).toBe(180);
      expect(getMaxMovePower(MoveId.JUDGMENT)).toBe(130);
      for (const [type, id] of JUDGMENT_TYPE_MOVES) {
        expect(getZMovePower(id), MoveId[id]).toBe(180);
        const low = type === PokemonType.FIGHTING || type === PokemonType.POISON;
        expect(getMaxMovePower(id), MoveId[id]).toBe(low ? 90 : 130);
      }
    });

    it("plays Judgment's animation file, with no copies on disk", () => {
      expect(existsSync("assets/battle-anims/judgment.json")).toBe(true);
      expect(getMoveAnimFileName(MoveId.JUDGMENT)).toBe("judgment");
      for (const id of JUDGMENT_TYPE_MOVE_IDS) {
        expect(getJudgmentAnimSourceId(id), MoveId[id]).toBe(MoveId.JUDGMENT);
        expect(getMoveAnimFileName(id), MoveId[id]).toBe("judgment");
        expect(existsSync(`assets/battle-anims/${toKebabCase(MoveId[id])}.json`), MoveId[id]).toBe(false);
      }
      // every other move keeps its own file name
      expect(getMoveAnimFileName(MoveId.FLAMETHROWER)).toBe("flamethrower");
      expect(getMoveAnimFileName(MoveId.MAX_SWORDS_DANCE)).toBe("max-swords-dance");
      expect(getJudgmentAnimSourceId(MoveId.TACKLE)).toBe(MoveId.TACKLE);
    });
  });

  describe("learnsets (아르세우스만 배울 수 있게)", () => {
    it("only Arceus has them as TMs (every form), and no species learns them any other way", () => {
      const tmLearners = new Set<SpeciesId>();
      for (const species of speciesDataRegistry.getAllSpecies()) {
        const data = speciesDataRegistry.getSpeciesData(species.speciesId);
        const tmLists = [data.tms, ...Object.values(data.formTms ?? {})];
        if (tmLists.some(list => list.some(isJudgmentTypeMove))) {
          tmLearners.add(species.speciesId);
        }
        const levelLists = [data.levelMoves, ...Object.values(data.formLevelMoves ?? {})];
        for (const list of levelLists) {
          for (const [, move] of list) {
            expect(isJudgmentTypeMove(move), `${SpeciesId[species.speciesId]} ${MoveId[move]}`).toBe(false);
          }
        }
      }
      expect([...tmLearners]).toEqual([SpeciesId.ARCEUS]);

      const arceus = speciesDataRegistry.getSpecies(SpeciesId.ARCEUS);
      expect(arceus.forms.length).toBeGreaterThan(1);
      for (const form of [undefined, ...arceus.forms.map(f => f.formKey)]) {
        expect(arceus.getTms(form), String(form)).toEqual(expect.arrayContaining([...JUDGMENT_TYPE_MOVE_IDS]));
      }
    });

    it("no egg move list (rare egg moves included) has one", () => {
      for (const [species, eggMoves] of Object.entries(speciesEggMoves)) {
        for (const move of eggMoves as readonly MoveId[]) {
          expect(isJudgmentTypeMove(move), `${species} ${MoveId[move]}`).toBe(false);
        }
      }
    });

    it("are 하이퍼볼 등급 TMs with the last TM numbers (every other TM keeps its number)", () => {
      const others = Object.keys(tmPoolTiers)
        .map(Number)
        .filter(id => !isJudgmentTypeMove(id));
      const lastOther = Math.max(...others.map(tmNumber));
      expect(lastOther).toBe(others.length);
      JUDGMENT_TYPE_MOVE_IDS.forEach((id, index) => {
        expect(tmPoolTiers[id], MoveId[id]).toBe(ModifierTier.ULTRA);
        expect(tmNumber(id), MoveId[id]).toBe(lastOther + 1 + index);
      });
    });

    it("are banned from Sketch and Metronome, and Master TM moves only for a given Arceus (see 'in a run')", () => {
      for (const id of JUDGMENT_TYPE_MOVE_IDS) {
        // review fix: not in the Master TM's ban list any more, but no Master TM move without a Pokémon to check
        expect(MASTER_TM_EXCLUDED_MOVES.has(id), MoveId[id]).toBe(false);
        expect(isMasterTmMove(id), MoveId[id]).toBe(false);
        expect(invalidSketchMoves.has(id), MoveId[id]).toBe(true);
        expect(invalidMetronomeMoves.has(id), MoveId[id]).toBe(true);
      }
      expect(MASTER_TM_EXCLUDED_MOVES).toEqual(new Set([MoveId.NONE, MoveId.STRUGGLE]));
      // the original Judgment stays a Sketch / Metronome move (and a Master TM one: see "in a run")
      expect(invalidSketchMoves.has(MoveId.JUDGMENT)).toBe(false);
      expect(invalidMetronomeMoves.has(MoveId.JUDGMENT)).toBe(false);
    });
  });

  describe("in a run", () => {
    let phaserGame: Phaser.Game;
    let game: GameManager;
    let scene: BattleScene;

    beforeAll(() => {
      phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
    });

    beforeEach(() => {
      game = new GameManager(phaserGame);
      scene = game.scene;
      game.override
        .battleStyle("single")
        .criticalHits(false)
        .startingLevel(50)
        .enemyLevel(100)
        .enemySpecies(SpeciesId.TANGELA)
        .enemyAbility(AbilityId.BALL_FETCH)
        .enemyMoveset(MoveId.SPLASH);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    /** Every TM `tier`'s generator can deal to `party`: each index its random pick can take, one after the other */
    function dealtTms(tier: "TM_COMMON" | "TM_GREAT" | "TM_ULTRA", party: Pokemon[]): Set<MoveId> {
      const generator = modifierTypes[tier]() as ModifierTypeGenerator;
      const dealt = new Set<MoveId>();
      let index = 0;
      let size = 1;
      const pick = vi.spyOn(Phaser.Math.RND, "integerInRange").mockImplementation((min: number, max: number) => {
        size = max - min + 1;
        return min + index;
      });
      try {
        for (index = 0; index < size; index++) {
          const type = generator.generateType(party);
          if (!type) {
            break;
          }
          dealt.add((type as TmModifierType).moveId);
        }
      } finally {
        pick.mockRestore();
      }
      return dealt;
    }

    it("the TM reward deals them only with Arceus, or a fusion with Arceus, in the party", async () => {
      await game.classicMode.startBattle(SpeciesId.ARCEUS, SpeciesId.MEW);
      const [arceus, mew] = scene.getPlayerParty();

      const withArceus = dealtTms("TM_ULTRA", [arceus, mew]);
      expect([...withArceus]).toEqual(expect.arrayContaining([...JUDGMENT_TYPE_MOVE_IDS]));
      expect(dealtTms("TM_ULTRA", [arceus])).toEqual(
        new Set(arceus.getCompatibleTms(true, true, true).filter(tm => tmPoolTiers[tm] === ModifierTier.ULTRA)),
      );
      for (const tier of ["TM_COMMON", "TM_GREAT"] as const) {
        expect([...dealtTms(tier, [arceus, mew])].some(isJudgmentTypeMove), tier).toBe(false);
      }

      // Mew learns nearly every TM, but none of these
      const withoutArceus = dealtTms("TM_ULTRA", [mew]);
      expect(withoutArceus.size).toBeGreaterThan(0);
      expect([...withoutArceus].some(isJudgmentTypeMove)).toBe(false);
      expect(mew.getCompatibleTms().some(isJudgmentTypeMove)).toBe(false);

      // Mew fused with Arceus counts
      mew.fusionSpecies = speciesDataRegistry.getSpecies(SpeciesId.ARCEUS);
      mew.fusionFormIndex = 0;
      expect([...dealtTms("TM_ULTRA", [mew])]).toEqual(expect.arrayContaining([...JUDGMENT_TYPE_MOVE_IDS]));
      mew.fusionSpecies = null;

      // a known one is not dealt again
      game.move.changeMoveset(arceus, [MoveId.JUDGMENT_FIRE, MoveId.JUDGMENT]);
      const known = dealtTms("TM_ULTRA", [arceus]);
      expect(known.has(MoveId.JUDGMENT_FIRE)).toBe(false);
      expect(known.has(MoveId.JUDGMENT_WATER)).toBe(true);
    });

    it("the TM is usable on Arceus only", async () => {
      await game.classicMode.startBattle(SpeciesId.ARCEUS, SpeciesId.MEW);
      const [arceus, mew] = scene.getPlayerParty() as PlayerPokemon[];
      const tm = new TmModifierType(MoveId.JUDGMENT_FIRE);
      expect(tm.selectFilter!(arceus)).toBeNull();
      expect(tm.selectFilter!(mew)).not.toBeNull();
      expect(tm.name).toContain("Judgment (Fire)");
    });

    // Local fork (2026-11-21), review fix: they were banned from the Master TM for everyone, Arceus included
    it("the Master TM offers them to Arceus and to a fusion with Arceus, to no one else", async () => {
      await game.classicMode.startBattle(SpeciesId.ARCEUS, SpeciesId.MEW);
      const [arceus, mew] = scene.getPlayerParty() as PlayerPokemon[];
      game.move.changeMoveset(arceus, [MoveId.JUDGMENT, MoveId.JUDGMENT_WATER]);
      game.move.changeMoveset(mew, [MoveId.PSYCHIC]);

      const arceusMoves = getMasterTmMoves(arceus);
      expect(arceusMoves).toContain(MoveId.FLAMETHROWER);
      expect(arceusMoves.filter(isJudgmentTypeMove)).toEqual(
        JUDGMENT_TYPE_MOVE_IDS.filter(id => id !== MoveId.JUDGMENT_WATER), // the known one is not offered again
      );
      expect(getMasterTmMovesByType(arceus).get(PokemonType.FIRE)).toContain(MoveId.JUDGMENT_FIRE);
      for (const id of JUDGMENT_TYPE_MOVE_IDS) {
        expect(isMasterTmMove(id, arceus), MoveId[id]).toBe(true);
        expect(isMasterTmMove(id, mew), MoveId[id]).toBe(false);
        expect(isMasterTmMove(id), MoveId[id]).toBe(false);
      }

      const mewMoves = getMasterTmMoves(mew);
      expect(mewMoves.length).toBeGreaterThan(0);
      expect(mewMoves.some(isJudgmentTypeMove)).toBe(false);
      expect(mewMoves).toContain(MoveId.JUDGMENT);
      // Arceus's list is Mew's (with Psychic, which Mew knows, and without Judgment, which Arceus knows) plus 16
      expect(arceusMoves.length).toBe(mewMoves.length + 16);

      // the item itself: taught to Arceus, not to Mew (the move picker never lists it, this is the last check)
      const masterTm = modifierTypes.MASTER_TM();
      expect(new MasterTmModifier(masterTm, arceus.id, MoveId.JUDGMENT_FIRE).shouldApply(arceus)).toBe(true);
      expect(new MasterTmModifier(masterTm, mew.id, MoveId.JUDGMENT_FIRE).shouldApply(mew)).toBe(false);
      expect(new MasterTmModifier(masterTm, mew.id, MoveId.FLAMETHROWER).shouldApply(mew)).toBe(true);

      // a Pokémon that knows every other Master TM move: Arceus still has the typed Judgments to learn, Mew nothing
      const knowsAllButJudgments = allMoves
        .filter(m => isMasterTmMove(m.id) && !isJudgmentTypeMove(m.id))
        .map(m => new PokemonMove(m.id));
      vi.spyOn(arceus, "getMoveset").mockReturnValue(knowsAllButJudgments);
      vi.spyOn(mew, "getMoveset").mockReturnValue(knowsAllButJudgments);
      expect(hasMasterTmMove(arceus)).toBe(true);
      expect(getMasterTmMoves(arceus).every(isJudgmentTypeMove)).toBe(true);
      expect(hasMasterTmMove(mew)).toBe(false);

      // Mew fused with Arceus counts
      mew.fusionSpecies = speciesDataRegistry.getSpecies(SpeciesId.ARCEUS);
      mew.fusionFormIndex = 0;
      expect(hasMasterTmMove(mew)).toBe(true);
      expect(isMasterTmMove(MoveId.JUDGMENT_FIRE, mew)).toBe(true);
      expect(new MasterTmModifier(masterTm, mew.id, MoveId.JUDGMENT_FIRE).shouldApply(mew)).toBe(true);
      mew.fusionSpecies = null;
    });

    it("the Memory Mushroom gives a used one back to Arceus, not to a Pokémon that is no longer fused with it", async () => {
      await game.classicMode.startBattle(SpeciesId.ARCEUS, SpeciesId.MEW);
      const [arceus, mew] = scene.getPlayerParty();
      game.move.changeMoveset(arceus, [MoveId.JUDGMENT]);
      game.move.changeMoveset(mew, [MoveId.PSYCHIC]);
      arceus.usedTMs = [MoveId.JUDGMENT_FIRE];
      mew.usedTMs = [MoveId.JUDGMENT_FIRE, MoveId.FLAMETHROWER];

      expect(arceus.getLearnableLevelMoves().map(([, move]) => move)).toContain(MoveId.JUDGMENT_FIRE);
      const mewMoves = mew.getLearnableLevelMoves().map(([, move]) => move);
      expect(mewMoves).not.toContain(MoveId.JUDGMENT_FIRE);
      expect(mewMoves).toContain(MoveId.FLAMETHROWER);

      mew.fusionSpecies = speciesDataRegistry.getSpecies(SpeciesId.ARCEUS);
      mew.fusionFormIndex = 0;
      expect(mew.getLearnableLevelMoves().map(([, move]) => move)).toContain(MoveId.JUDGMENT_FIRE);
      mew.fusionSpecies = null;
    });

    it("심판의뭉치(불꽃) hits a Grass foe as a Fire move: super effective, the forecast damage", async () => {
      await game.classicMode.startBattle(SpeciesId.ARCEUS);
      const arceus = game.field.getPlayerPokemon();
      const enemy = game.field.getEnemyPokemon();
      game.move.changeMoveset(arceus, [MoveId.JUDGMENT_FIRE, MoveId.JUDGMENT]);
      const move = allMoves[MoveId.JUDGMENT_FIRE];
      expect(arceus.getMoveType(move)).toBe(PokemonType.FIRE);
      expect(enemy.getAttackTypeEffectiveness(arceus.getMoveType(move), { source: arceus, move })).toBe(2);
      const expected = enemy.getAttackDamage({ source: arceus, move, simulated: true }).damage;
      expect(expected).toBeGreaterThan(0);
      expect(expected).toBeLessThan(enemy.hp);

      game.move.select(MoveId.JUDGMENT_FIRE);
      game.setTurnOrder([BattlerIndex.PLAYER, BattlerIndex.ENEMY]);
      await game.toEndOfTurn();

      expect(game).toHaveShownMessage(i18next.t("battle:hitResultSuperEffective"));
      expect(enemy.getInverseHp()).toBe(expected);
      expect(arceus.getLastXMoves(1)[0].move).toBe(MoveId.JUDGMENT_FIRE);
    });

    it("the original Judgment stays Normal: neutral on a Grass foe", async () => {
      await game.classicMode.startBattle(SpeciesId.ARCEUS);
      const arceus = game.field.getPlayerPokemon();
      const enemy = game.field.getEnemyPokemon();
      game.move.changeMoveset(arceus, [MoveId.JUDGMENT, MoveId.JUDGMENT_FIRE]);
      const move = allMoves[MoveId.JUDGMENT];
      expect(arceus.getMoveType(move)).toBe(PokemonType.NORMAL);
      const expected = enemy.getAttackDamage({ source: arceus, move, simulated: true }).damage;

      game.move.select(MoveId.JUDGMENT);
      game.setTurnOrder([BattlerIndex.PLAYER, BattlerIndex.ENEMY]);
      await game.toEndOfTurn();

      expect(game).not.toHaveShownMessage(i18next.t("battle:hitResultSuperEffective"));
      expect(game).not.toHaveShownMessage(i18next.t("battle:hitResultNotVeryEffective"));
      expect(enemy.getInverseHp()).toBe(expected);
    });

    it("an enemy trainer's Arceus can get them through its moveset generation without breaking it", async () => {
      await game.classicMode.startBattle(SpeciesId.MEW);
      const { getTmPoolForSpecies } = __INTERNAL_TEST_EXPORTS;
      const tmPool = new Map<MoveId, number>();
      getTmPoolForSpecies(SpeciesId.ARCEUS, ULTRA_TIER_TM_LEVEL_REQUIREMENT, "normal", new Map(), new Map(), tmPool, [
        true,
        true,
        true,
      ]);
      for (const id of JUDGMENT_TYPE_MOVE_IDS) {
        expect(tmPool.get(id), MoveId[id]).toBe(ULTRA_TM_MOVESET_WEIGHT);
      }

      for (let i = 0; i < 10; i++) {
        const enemyArceus = new EnemyPokemon(
          speciesDataRegistry.getSpecies(SpeciesId.ARCEUS),
          100,
          TrainerSlot.TRAINER,
          false,
        );
        try {
          expect(() => generateMoveset(enemyArceus)).not.toThrow();
          expect(enemyArceus.moveset).toHaveLength(4);
          for (const slot of enemyArceus.moveset) {
            const generated = allMoves[slot.moveId];
            expect(generated.isUnimplemented, MoveId[slot.moveId]).toBe(false);
            expect(isZMaxOnlyMove(slot.moveId), MoveId[slot.moveId]).toBe(false);
          }
        } finally {
          enemyArceus.destroy();
        }
      }
    });

    // #region Review fixes (2026-11-21)

    it("review fix: removeStrayJudgmentTypeMoves takes them off a Pokémon that is not (fused with) Arceus, and only them", async () => {
      await game.classicMode.startBattle(SpeciesId.ARCEUS, SpeciesId.MEW);
      const [arceus, mew] = scene.getPlayerParty();
      const arceusSpecies = speciesDataRegistry.getSpecies(SpeciesId.ARCEUS);

      // Arceus, and a fusion with Arceus, keep them
      game.move.changeMoveset(arceus, [MoveId.JUDGMENT_FIRE, MoveId.JUDGMENT]);
      expect(removeStrayJudgmentTypeMoves(arceus)).toEqual([]);
      expect(arceus.moveset.map(m => m.moveId)).toEqual([MoveId.JUDGMENT_FIRE, MoveId.JUDGMENT]);
      game.move.changeMoveset(mew, [MoveId.JUDGMENT_FIRE, MoveId.PSYCHIC]);
      mew.fusionSpecies = arceusSpecies;
      mew.fusionFormIndex = 0;
      expect(canLearnJudgmentTypeMoves(mew)).toBe(true);
      expect(removeStrayJudgmentTypeMoves(mew)).toEqual([]);
      expect(mew.moveset).toHaveLength(2);
      mew.fusionSpecies = null;

      // anyone else loses them; the other moves keep their order, PP used and PP Ups
      expect(canLearnJudgmentTypeMoves(mew)).toBe(false);
      game.move.changeMoveset(mew, [MoveId.JUDGMENT_FIRE, MoveId.PSYCHIC, MoveId.JUDGMENT_WATER, MoveId.SWIFT]);
      mew.moveset[1].ppUp = 3;
      mew.moveset[1].ppUsed = 4;
      mew.usedTMs = [MoveId.JUDGMENT_FIRE];
      expect(removeStrayJudgmentTypeMoves(mew)).toEqual([MoveId.JUDGMENT_FIRE, MoveId.JUDGMENT_WATER]);
      expect(mew.moveset.map(m => m.moveId)).toEqual([MoveId.PSYCHIC, MoveId.SWIFT]);
      expect(mew.moveset[0].ppUp).toBe(3);
      expect(mew.moveset[0].ppUsed).toBe(4);
      // the used TM stays recorded (the Memory Mushroom offers it to Arceus only)
      expect(mew.usedTMs).toEqual([MoveId.JUDGMENT_FIRE]);
      // nothing more to do
      expect(removeStrayJudgmentTypeMoves(mew)).toEqual([]);
      expect(mew.moveset).toHaveLength(2);

      // one left with no move gets its first level-up move (Mew: Pound at level 1), or Tackle with none
      game.move.changeMoveset(mew, [MoveId.JUDGMENT_FIRE, MoveId.JUDGMENT_DARK]);
      expect(getStrayJudgmentFallbackMove(mew)).toBe(MoveId.POUND);
      expect(removeStrayJudgmentTypeMoves(mew)).toEqual([MoveId.JUDGMENT_FIRE, MoveId.JUDGMENT_DARK]);
      expect(mew.moveset.map(m => m.moveId)).toEqual([MoveId.POUND]);
      expect(mew.moveset[0].ppUsed).toBe(0);
      vi.spyOn(mew, "getLevelMoves").mockReturnValue([]);
      expect(getStrayJudgmentFallbackMove(mew)).toBe(MoveId.TACKLE);
      game.move.changeMoveset(mew, [MoveId.JUDGMENT_ICE]);
      removeStrayJudgmentTypeMoves(mew);
      expect(mew.moveset.map(m => m.moveId)).toEqual([MoveId.TACKLE]);
    });

    it("review fix: unsplicing a fusion with Arceus takes them off the other half; Arceus as the head keeps them", async () => {
      await game.classicMode.startBattle(SpeciesId.ARCEUS, SpeciesId.MEW);
      const [arceus, mew] = scene.getPlayerParty() as PlayerPokemon[];
      const arceusSpecies = speciesDataRegistry.getSpecies(SpeciesId.ARCEUS);

      // Mew (head) + Arceus (tail): unspliced, Mew is Mew alone
      mew.fusionSpecies = arceusSpecies;
      mew.fusionFormIndex = 0;
      game.move.changeMoveset(mew, [MoveId.JUDGMENT_FIRE, MoveId.PSYCHIC, MoveId.JUDGMENT_WATER]);
      mew.moveset[1].ppUp = 2;
      await mew.unfuse();
      expect(mew.isFusion()).toBe(false);
      expect(mew.moveset.map(m => m.moveId)).toEqual([MoveId.PSYCHIC]);
      expect(mew.moveset[0].ppUp).toBe(2);
      expect(mew.getMoveset().some(m => isJudgmentTypeMove(m.moveId))).toBe(false);

      // only typed Judgments: Mew's first level-up move instead
      mew.fusionSpecies = arceusSpecies;
      mew.fusionFormIndex = 0;
      game.move.changeMoveset(mew, [MoveId.JUDGMENT_FIRE]);
      await mew.unfuse();
      expect(mew.moveset.map(m => m.moveId)).toEqual([MoveId.POUND]);

      // Arceus (head) + Mew (tail): unspliced, Arceus keeps them
      arceus.fusionSpecies = speciesDataRegistry.getSpecies(SpeciesId.MEW);
      arceus.fusionFormIndex = 0;
      game.move.changeMoveset(arceus, [MoveId.JUDGMENT_FIRE, MoveId.PSYCHIC]);
      await arceus.unfuse();
      expect(arceus.isFusion()).toBe(false);
      expect(arceus.moveset.map(m => m.moveId)).toEqual([MoveId.JUDGMENT_FIRE, MoveId.PSYCHIC]);
    });

    it("review fix: a save loads a player Pokémon that is not (fused with) Arceus without them", async () => {
      await game.classicMode.startBattle(SpeciesId.ARCEUS, SpeciesId.MEW);
      const [arceus, mew] = scene.getPlayerParty();
      game.move.changeMoveset(arceus, [MoveId.JUDGMENT_FIRE, MoveId.JUDGMENT]);
      game.move.changeMoveset(mew, [MoveId.JUDGMENT_FIRE, MoveId.PSYCHIC]);

      const loaded: Pokemon[] = [];
      try {
        const loadedArceus = new PokemonData(arceus).toPokemon();
        loaded.push(loadedArceus);
        expect(loadedArceus.moveset.map(m => m.moveId)).toEqual([MoveId.JUDGMENT_FIRE, MoveId.JUDGMENT]);

        const loadedMew = new PokemonData(mew).toPokemon();
        loaded.push(loadedMew);
        expect(loadedMew.moveset.map(m => m.moveId)).toEqual([MoveId.PSYCHIC]);

        // saved as a fusion with Arceus: kept
        mew.fusionSpecies = speciesDataRegistry.getSpecies(SpeciesId.ARCEUS);
        mew.fusionFormIndex = 0;
        const loadedFusion = new PokemonData(mew).toPokemon();
        loaded.push(loadedFusion);
        expect(loadedFusion.moveset.map(m => m.moveId)).toEqual([MoveId.JUDGMENT_FIRE, MoveId.PSYCHIC]);
        mew.fusionSpecies = null;

        // the saved data itself is not changed (only the loaded Pokémon), and an enemy loads as saved
        const enemyData = new PokemonData(mew);
        expect(enemyData.moveset.map(m => m.moveId)).toEqual([MoveId.JUDGMENT_FIRE, MoveId.PSYCHIC]);
        enemyData.player = false;
        const loadedEnemy = enemyData.toPokemon();
        loaded.push(loadedEnemy);
        expect(loadedEnemy.moveset.map(m => m.moveId)).toEqual([MoveId.JUDGMENT_FIRE, MoveId.PSYCHIC]);
      } finally {
        for (const pokemon of loaded) {
          pokemon.destroy();
        }
      }
    });

    it("review fix: they fail for a user that is not Arceus, fused with it or transformed into it", async () => {
      await game.classicMode.startBattle(SpeciesId.MEW);
      const mew = game.field.getPlayerPokemon();
      const enemy = game.field.getEnemyPokemon();
      const arceusSpecies = speciesDataRegistry.getSpecies(SpeciesId.ARCEUS);
      for (const id of JUDGMENT_TYPE_MOVE_IDS) {
        expect(allMoves[id].applyConditions(mew, enemy, 3), MoveId[id]).toBe(false);
      }
      expect(allMoves[MoveId.JUDGMENT].applyConditions(mew, enemy, 3)).toBe(true);

      // a Pokémon transformed into Arceus may use the moves it copied
      expect(canUseJudgmentTypeMove(mew)).toBe(false);
      mew.summonData.speciesForm = arceusSpecies;
      expect(canUseJudgmentTypeMove(mew)).toBe(true);
      expect(canLearnJudgmentTypeMoves(mew)).toBe(false); // ... but does not keep them
      mew.summonData.speciesForm = null;
      expect(canUseJudgmentTypeMove(mew)).toBe(false);

      // Mew uses one: "But it failed!", no damage
      game.move.changeMoveset(mew, [MoveId.JUDGMENT_FIRE, MoveId.SPLASH]);
      game.move.select(MoveId.JUDGMENT_FIRE);
      game.setTurnOrder([BattlerIndex.PLAYER, BattlerIndex.ENEMY]);
      await game.toEndOfTurn();
      expect(game).toHaveShownMessage(i18next.t("battle:attackFailed"));
      expect(enemy.hp).toBe(enemy.getMaxHp());
      const [last] = mew.getLastXMoves(1);
      expect(last.move).toBe(MoveId.JUDGMENT_FIRE);
      expect(last.result).toBe(MoveResult.FAIL);

      // fused with Arceus: it hits
      mew.fusionSpecies = arceusSpecies;
      mew.fusionFormIndex = 0;
      expect(canUseJudgmentTypeMove(mew)).toBe(true);
      game.move.select(MoveId.JUDGMENT_FIRE);
      game.setTurnOrder([BattlerIndex.PLAYER, BattlerIndex.ENEMY]);
      await game.toEndOfTurn();
      expect(enemy.hp).toBeLessThan(enemy.getMaxHp());
      expect(mew.getLastXMoves(1)[0].result).toBe(MoveResult.SUCCESS);
    });

    it("review fix: the Moveset Randomizer deals none, with its move and TM lists as before them", async () => {
      game.challengeMode.addChallenge(Challenges.MOVESET_RANDOMIZER, 1, 1);
      await game.challengeMode.startBattle(SpeciesId.ARCEUS);
      const arceus = game.field.getPlayerPokemon();
      const challenge = scene.gameMode.challenges.find(c => c.id === Challenges.MOVESET_RANDOMIZER)!;
      expect(challenge).toBeInstanceOf(MovesetRandomizerChallenge);
      const lists = challenge as unknown as { validMoveIds: MoveId[]; globalTmList: MoveId[] };

      // the lists from before the typed Judgments: ids up to 다이검무 only, the same filters
      const disallowed = [MoveId.NONE, MoveId.SPLASH, MoveId.HOLD_HANDS, MoveId.STRUGGLE];
      const validBefore = getEnumValues(MoveId).filter(
        m =>
          m <= MoveId.MAX_SWORDS_DANCE && !disallowed.includes(m) && !allMoves[m].isUnimplemented && !isZMaxOnlyMove(m),
      );
      expect(lists.validMoveIds).toEqual(validBefore);
      const tmsBefore = Object.keys(tmPoolTiers)
        .map(Number)
        .filter(m => m <= MoveId.MAX_SWORDS_DANCE);
      expect(lists.globalTmList).toEqual(tmsBefore);
      expect(lists.globalTmList).toHaveLength(Object.keys(tmPoolTiers).length - JUDGMENT_TYPE_MOVE_IDS.length);

      // Arceus gets as many random TMs as before (its 17 typed Judgment TMs not counted), none of them typed
      const arceusTms = arceus.species.getTms(arceus.getFormKey());
      const randomTms = arceus.getCompatibleTms();
      expect(randomTms).toHaveLength(arceusTms.filter(tm => !isJudgmentTypeMove(tm)).length);
      expect(randomTms.some(isJudgmentTypeMove)).toBe(false);
      const enemyTms = [...arceusTms];
      challenge.applyEnemyTMCompatibility(arceus.species, enemyTms);
      expect(enemyTms).toHaveLength(randomTms.length);
      expect(enemyTms.some(isJudgmentTypeMove)).toBe(false);

      // its randomized moves and level-up moves have none either
      expect(arceus.moveset.some(m => isJudgmentTypeMove(m.moveId))).toBe(false);
      expect(arceus.getLevelMoves({ startingLevel: 1 }).some(([, move]) => isJudgmentTypeMove(move))).toBe(false);
    });

    // #endregion Review fixes (2026-11-21)
  });

  // Local fork (2026-11-21), review fix: the Weird Dream gave the new species the old moveset, typed Judgments included
  describe("the Weird Dream (review fix)", () => {
    let phaserGame: Phaser.Game;
    let game: GameManager;
    let scene: BattleScene;

    beforeAll(() => {
      phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
    });

    beforeEach(() => {
      game = new GameManager(phaserGame);
      scene = game.scene;
      game.override.mysteryEncounterChance(100).startingWave(45).startingBiome(BiomeId.CAVE).disableTrainerWaves();
      vi.spyOn(EncounterTransformationSequence, "doPokemonTransformationSequence").mockImplementation(() =>
        Promise.resolve(),
      );
      vi.spyOn(MysteryEncounters, "mysteryEncountersByBiome", "get").mockReturnValue(
        new Map<BiomeId, MysteryEncounterType[]>([[BiomeId.CAVE, [MysteryEncounterType.WEIRD_DREAM]]]),
      );
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    const ONLY_JUDGMENTS = [MoveId.JUDGMENT_FIRE, MoveId.JUDGMENT_WATER, MoveId.JUDGMENT_GRASS, MoveId.JUDGMENT_ICE];

    it("an Arceus turned into another species does not keep them (the new moves fill the slots)", async () => {
      await game.runToMysteryEncounter(MysteryEncounterType.WEIRD_DREAM, [
        SpeciesId.ARCEUS,
        SpeciesId.MAGBY,
        SpeciesId.ABRA,
      ]);
      game.move.changeMoveset(scene.getPlayerParty()[0], ONLY_JUDGMENTS);

      await runMysteryEncounterToEnd(game, 1);
      await game.phaseInterceptor.to("SelectModifierPhase");

      const party = scene.getPlayerParty();
      expect(party.some(p => p.hasSpecies(SpeciesId.ARCEUS))).toBe(false);
      for (const pokemon of party) {
        const moves = pokemon.moveset.map(m => m.moveId);
        expect(moves.length, pokemon.name).toBeGreaterThan(0);
        expect(moves.some(isJudgmentTypeMove), `${pokemon.name}: ${moves.map(m => MoveId[m])}`).toBe(false);
        expect(moves, pokemon.name).not.toContain(MoveId.NONE);
      }
    });

    it("the 'future self' team made from an Arceus has none either", async () => {
      await game.runToMysteryEncounter(MysteryEncounterType.WEIRD_DREAM, [
        SpeciesId.ARCEUS,
        SpeciesId.MAGBY,
        SpeciesId.ABRA,
      ]);
      const arceus = scene.getPlayerParty()[0];
      game.move.changeMoveset(arceus, ONLY_JUDGMENTS);

      await runMysteryEncounterToEnd(game, 2, undefined, true);
      expect(game).toBeAtPhase("CommandPhase");

      // the player's Arceus keeps them
      expect(arceus.moveset.map(m => m.moveId)).toEqual(ONLY_JUDGMENTS);
      const enemies = scene.getEnemyParty();
      expect(enemies).toHaveLength(3);
      for (const enemy of enemies) {
        const moves = enemy.moveset.map(m => m.moveId);
        expect(moves.length, enemy.name).toBeGreaterThan(0);
        expect(moves.some(isJudgmentTypeMove), `${enemy.name}: ${moves.map(m => MoveId[m])}`).toBe(false);
      }
    });
  });
});
