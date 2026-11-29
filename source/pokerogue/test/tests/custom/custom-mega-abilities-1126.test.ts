// Local fork (2026-11-26): the Mega abilities revealed for Pokémon Champions Regulation M-D (announced 2026-11-24/25,
// starts 2026-12-02; the user: "이번에 포켓로그에 새로 미공개 메진 특성 공개됐다는거 적용해주세요").
// - Mega Heatran: Water Compaction (was upstream's placeholder Flash Fire); the hidden slot keeps the fork's D12 extra
//   ability, Desolate Land (custom-extra-abilities-d12.test.ts)
// - Mega Tatsugiri (all three forms): the new Top Grade (특상; Japanese 「とくじょう」, placeholder names), Sp. Atk +1 on
//   every entry with no once-per-battle limit (was upstream's placeholder Storm Drain)

import { speciesDataRegistry } from "#app/global-species-data-registry";
import { allAbilities } from "#data/data-lists";
import type { PokemonForm } from "#data/pokemon-species";
import { AbilityId } from "#enums/ability-id";
import { MoveId } from "#enums/move-id";
import { SpeciesFormKey } from "#enums/species-form-key";
import { SpeciesId } from "#enums/species-id";
import { Stat } from "#enums/stat";
import { GameManager } from "#test/framework/game-manager";
import { toCamelCase } from "#utils/strings";
import { readFileSync } from "node:fs";
import Phaser from "phaser";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

function megaForm(speciesId: SpeciesId, formKey: string): { form: PokemonForm; formIndex: number } {
  const forms = speciesDataRegistry.getSpecies(speciesId).forms;
  const formIndex = forms.findIndex(f => f.formKey === formKey);
  expect(formIndex, `${SpeciesId[speciesId]} ${formKey}`).toBeGreaterThan(-1);
  return { form: forms[formIndex], formIndex };
}

/** [ability 1, ability 2, hidden] of the form's data (ability 2 NONE reads as ability 1) */
function slotsOf(form: PokemonForm): AbilityId[] {
  return [form.ability1, form.ability2, form.abilityHidden];
}

const TATSUGIRI_MEGAS = [SpeciesFormKey.MEGA_CURLY, SpeciesFormKey.MEGA_DROOPY, SpeciesFormKey.MEGA_STRETCHY] as const;

describe("Mega abilities revealed 2026-11-24/25 (Champions Regulation M-D)", () => {
  describe("species data", () => {
    it("gives Mega Heatran Water Compaction, the D12 Desolate Land staying in the hidden slot", () => {
      const { form } = megaForm(SpeciesId.HEATRAN, SpeciesFormKey.MEGA);
      expect(form.ability1).toBe(AbilityId.WATER_COMPACTION);
      expect(form.ability2).toBe(AbilityId.WATER_COMPACTION); // NONE in the data: the same as ability 1
      expect(form.abilityHidden).toBe(AbilityId.DESOLATE_LAND);
      expect(slotsOf(form)).not.toContain(AbilityId.FLASH_FIRE);
      // the base form is untouched
      const base = speciesDataRegistry.getSpecies(SpeciesId.HEATRAN).forms[0];
      expect(slotsOf(base)).toEqual([AbilityId.FLASH_FIRE, AbilityId.FLASH_FIRE, AbilityId.FLAME_BODY]);
    });

    it.each(TATSUGIRI_MEGAS)("gives Tatsugiri's %s form Top Grade in every slot", formKey => {
      const { form } = megaForm(SpeciesId.TATSUGIRI, formKey);
      expect(slotsOf(form)).toEqual([AbilityId.TOP_GRADE, AbilityId.TOP_GRADE, AbilityId.TOP_GRADE]);
      expect(slotsOf(form)).not.toContain(AbilityId.STORM_DRAIN);
    });

    it("leaves Tatsugiri's base forms with Commander / Storm Drain", () => {
      const forms = speciesDataRegistry.getSpecies(SpeciesId.TATSUGIRI).forms;
      for (const formKey of ["curly", "droopy", "stretchy"]) {
        const form = forms.find(f => f.formKey === formKey)!;
        expect(slotsOf(form), formKey).toEqual([AbilityId.COMMANDER, AbilityId.COMMANDER, AbilityId.STORM_DRAIN]);
      }
    });
  });

  describe("Top Grade registration", () => {
    it("is the last ability, registered at its id", () => {
      expect(AbilityId.TOP_GRADE).toBe(AbilityId.GRIT + 1);
      expect(AbilityId[AbilityId.TOP_GRADE + 1]).toBeUndefined();
      expect(allAbilities.length).toBe(AbilityId.TOP_GRADE + 1);
      expect(allAbilities[AbilityId.TOP_GRADE].id).toBe(AbilityId.TOP_GRADE);
    });

    it("has the placeholder names and mainline-style descriptions in ko and en", () => {
      const read = (lang: string) => JSON.parse(readFileSync(`locales/${lang}/ability.json`, "utf-8"));
      const key = toCamelCase(AbilityId[AbilityId.TOP_GRADE]);
      expect(key).toBe("topGrade");
      expect(read("ko")[key]).toEqual({ name: "특상", description: "등장할 때마다 특수공격이 올라간다." });
      expect(read("en")[key]).toEqual({
        name: "Top Grade",
        description: "Boosts the Pokémon’s Sp. Atk stat every time the Pokémon enters a battle.",
      });
      // tests load the en locale
      expect(allAbilities[AbilityId.TOP_GRADE].name).toBe("Top Grade");
    });
  });

  describe("in battle", () => {
    let phaserGame: Phaser.Game;
    let game: GameManager;

    beforeAll(() => {
      phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
    });

    beforeEach(() => {
      game = new GameManager(phaserGame);
      game.override
        .criticalHits(false)
        .battleStyle("single")
        .startingLevel(100)
        .enemyLevel(50)
        .enemySpecies(SpeciesId.SNORLAX)
        .enemyAbility(AbilityId.BALL_FETCH)
        .enemyMoveset(MoveId.SPLASH)
        .hasPassiveAbility(false)
        .enemyHasPassiveAbility(false)
        .moveset([MoveId.SPLASH]);
    });

    it("Mega Heatran's Water Compaction raises its Defense by 2 when a Water move hits it", async () => {
      const { formIndex } = megaForm(SpeciesId.HEATRAN, SpeciesFormKey.MEGA);
      game.override.starterForms({ [SpeciesId.HEATRAN]: formIndex }).enemyMoveset(MoveId.WATER_GUN);
      await game.classicMode.startBattle(SpeciesId.HEATRAN);
      const heatran = game.field.getPlayerPokemon();
      heatran.abilityIndex = 0;

      expect(heatran.getFormKey()).toBe(SpeciesFormKey.MEGA);
      expect(heatran.getAbility().id).toBe(AbilityId.WATER_COMPACTION);
      expect(heatran).toHaveStatStage(Stat.DEF, 0);

      game.move.select(MoveId.SPLASH);
      await game.toNextTurn();

      expect(heatran).toHaveAbilityApplied(AbilityId.WATER_COMPACTION);
      expect(heatran).toHaveStatStage(Stat.DEF, 2);
    });

    it.each(TATSUGIRI_MEGAS)(
      "Mega Tatsugiri (%s) gets +1 Sp. Atk on entering, and again after switching out and back in",
      async formKey => {
        const { formIndex } = megaForm(SpeciesId.TATSUGIRI, formKey);
        game.override.starterForms({ [SpeciesId.TATSUGIRI]: formIndex });
        await game.classicMode.startBattle(SpeciesId.TATSUGIRI, SpeciesId.MAGIKARP);
        const [tatsugiri, magikarp] = game.scene.getPlayerParty();

        expect(tatsugiri.getFormKey()).toBe(formKey);
        expect(tatsugiri.getAbility().id).toBe(AbilityId.TOP_GRADE);
        expect(tatsugiri).toHaveAbilityApplied(AbilityId.TOP_GRADE);
        expect(tatsugiri).toHaveStatStage(Stat.SPATK, 1);
        expect(tatsugiri).toHaveStatStage(Stat.ATK, 0);
        expect(tatsugiri).toHaveStatStage(Stat.DEF, 0);
        expect(tatsugiri).toHaveStatStage(Stat.SPDEF, 0);
        expect(tatsugiri).toHaveStatStage(Stat.SPD, 0);

        game.doSwitchPokemon(1);
        await game.toNextTurn();
        expect(game.field.getPlayerPokemon()).toBe(magikarp);
        expect(magikarp).toHaveStatStage(Stat.SPATK, 0);

        // Stat stages are cleared on switching out, so +1 again means it triggered again (no once-per-battle limit)
        game.doSwitchPokemon(1);
        await game.toNextTurn();
        expect(game.field.getPlayerPokemon()).toBe(tatsugiri);
        expect(tatsugiri).toHaveAbilityApplied(AbilityId.TOP_GRADE);
        expect(tatsugiri).toHaveStatStage(Stat.SPATK, 1);
      },
    );

    it("a mid-battle quiet form change into Mega Tatsugiri triggers Top Grade (the engine's on-entry rule)", async () => {
      game.override.starterForms({ [SpeciesId.TATSUGIRI]: 0 });
      await game.classicMode.startBattle(SpeciesId.TATSUGIRI);
      const tatsugiri = game.field.getPlayerPokemon();
      expect(tatsugiri.getFormKey()).toBe("curly");
      expect(tatsugiri).toHaveStatStage(Stat.SPATK, 0);

      const toMega = speciesDataRegistry
        .getSpeciesData(SpeciesId.TATSUGIRI)
        .formChanges!.find(fc => fc.preFormKey === "curly" && fc.formKey === SpeciesFormKey.MEGA_CURLY)!;
      // What `QuietFormChangePhase` does for a form change in battle (an enemy's, or a quiet one): on-entry abilities
      // of the new form trigger through `applyPostFormChangeAbAttrs`
      game.scene.phaseManager.unshiftNew("QuietFormChangePhase", tatsugiri, toMega);
      game.move.select(MoveId.SPLASH);
      await game.toNextTurn();

      expect(game.phaseInterceptor.phaseLog).toContain("QuietFormChangePhase");
      expect(tatsugiri.getFormKey()).toBe(SpeciesFormKey.MEGA_CURLY);
      expect(tatsugiri).toHaveAbilityApplied(AbilityId.TOP_GRADE);
      expect(tatsugiri).toHaveStatStage(Stat.SPATK, 1);
    });
  });
});
