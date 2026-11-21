/*
 * SPDX-FileCopyrightText: 2024-2026 Pagefault Games
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { speciesDataRegistry } from "#app/global-species-data-registry";
import { getPokemonNameWithAffix } from "#app/messages";
import {
  getActivePlateTypes,
  getSpecialtyArceusPlate,
  PLATE_ACTIVE_LIMIT,
  PLATE_POWER_MULTIPLIER,
  ROGUE_TIER_PLATES,
} from "#data/arceus-plates";
import { allMoves, modifierTypes } from "#data/data-lists";
import { SpeciesFormChangeItemTrigger } from "#data/form-change-triggers";
import { AbilityId } from "#enums/ability-id";
import { ArenaTagSide } from "#enums/arena-tag-side";
import { ArenaTagType } from "#enums/arena-tag-type";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { BattlerTagType } from "#enums/battler-tag-type";
import { DexAttr } from "#enums/dex-attr";
import { FormChangeItem } from "#enums/form-change-item";
import { MoveId } from "#enums/move-id";
import { PartyUiMode } from "#enums/party-ui-mode";
import { PokemonType } from "#enums/pokemon-type";
import { SpeciesId } from "#enums/species-id";
import { TrainerType } from "#enums/trainer-type";
import { TrainerVariant } from "#enums/trainer-variant";
import { UiMode } from "#enums/ui-mode";
import { WeatherType } from "#enums/weather-type";
import type { PlayerPokemon, Pokemon } from "#field/pokemon";
import type { PokemonFormChangeItemModifier } from "#modifiers/modifier";
import {
  type FormChangeItemModifierType,
  getFormChangeItemPool,
  getRareFormChangeItemWeight,
} from "#modifiers/modifier-type";
import { generateModifierType } from "#mystery-encounters/encounter-phase-utils";
import { PokemonData } from "#system/pokemon-data";
import { GameManager } from "#test/framework/game-manager";
import { PartyOption, PartyUiHandler } from "#ui/party-ui-handler";
import type { StarterSelectUiHandler } from "#ui/starter-select-ui-handler";
import { getStarterDexAttrPropsFromPreferences } from "#ui/starter-select-ui-utils";
import i18next from "i18next";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** The 17 type plates, Fist Plate .. Pixie Plate */
const PLATES = [
  FormChangeItem.FIST_PLATE,
  FormChangeItem.SKY_PLATE,
  FormChangeItem.TOXIC_PLATE,
  FormChangeItem.EARTH_PLATE,
  FormChangeItem.STONE_PLATE,
  FormChangeItem.INSECT_PLATE,
  FormChangeItem.SPOOKY_PLATE,
  FormChangeItem.IRON_PLATE,
  FormChangeItem.FLAME_PLATE,
  FormChangeItem.SPLASH_PLATE,
  FormChangeItem.MEADOW_PLATE,
  FormChangeItem.ZAP_PLATE,
  FormChangeItem.MIND_PLATE,
  FormChangeItem.ICICLE_PLATE,
  FormChangeItem.DRACO_PLATE,
  FormChangeItem.DREAD_PLATE,
  FormChangeItem.PIXIE_PLATE,
];

/**
 * Local fork (2026-11-21): the plates are Arceus's "type-adding" items (arceus-plates.ts). The user: "플레이트는 "타입
 * 추가"아이템으로 해두죠, 플레이트를 지니면 해당 타입의 방어 상성이 적용되도록. / 기존의 타입 체인지는 없애두고, 표시
 * 타입은 노말 그대로이도록. / 데미지 증폭 효과는 넣어둡시다".
 */
describe("Local fork - Arceus's plates add a type (2026-11-21)", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .battleStyle("single")
      .battleType(BattleType.WILD)
      .criticalHits(false)
      .startingLevel(100)
      .enemyLevel(50)
      .enemySpecies(SpeciesId.SNORLAX)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .ability(AbilityId.BALL_FETCH)
      .moveset([MoveId.SPLASH, MoveId.FLAMETHROWER, MoveId.SURF, MoveId.WEATHER_BALL]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** A plate for `pokemon` as the reward screen makes it (the common form-change reward), active */
  function plateItem(pokemon: Pokemon, item: FormChangeItem): PokemonFormChangeItemModifier {
    const type = generateModifierType(modifierTypes.FORM_CHANGE_ITEM, [item]) as FormChangeItemModifierType;
    expect(type.formChangeItem).toBe(item);
    return type.newModifier(pokemon) as PokemonFormChangeItemModifier;
  }

  /** Give `pokemon` the plate `item` (as the reward screen does) and return it */
  function give(pokemon: Pokemon, item: FormChangeItem): PokemonFormChangeItemModifier {
    const modifier = plateItem(pokemon, item);
    game.scene.addModifier(modifier);
    return modifier;
  }

  /** `pokemon`'s plates as [item, active] */
  function platesOf(pokemon: Pokemon): [FormChangeItem, boolean][] {
    return pokemon
      .getHeldItems()
      .filter((m): m is PokemonFormChangeItemModifier => m.is("PokemonFormChangeItemModifier"))
      .filter(m => PLATES.includes(m.formChangeItem))
      .map(m => [m.formChangeItem, m.active]);
  }

  it("has no plate form changes: receiving or switching a plate leaves Arceus Normal (form 0, shown Normal)", async () => {
    expect(speciesDataRegistry.hasFormChanges(SpeciesId.ARCEUS)).toBe(false);
    // the type forms stay for the Pokédex
    expect(speciesDataRegistry.getSpecies(SpeciesId.ARCEUS).forms).toHaveLength(18);

    await game.classicMode.startBattle(SpeciesId.ARCEUS);
    const arceus = game.field.getPlayerPokemon();
    expect(arceus.formIndex).toBe(0);

    const flame = give(arceus, FormChangeItem.FLAME_PLATE);
    expect(flame.active).toBe(true);
    expect(arceus.formIndex).toBe(0);
    expect(arceus.getTypes()).toEqual([PokemonType.NORMAL]);
    expect(arceus.isOfType(PokemonType.FIRE)).toBe(false);

    game.move.select(MoveId.SPLASH);
    await game.toNextTurn();
    expect(game.phaseInterceptor.phaseLog).not.toContain("FormChangePhase");
    expect(game.phaseInterceptor.phaseLog).not.toContain("QuietFormChangePhase");
    expect(arceus.formIndex).toBe(0);
    expect(arceus.getTypes()).toEqual([PokemonType.NORMAL]);

    // switched off and on (the trigger the party menu also runs): still no form change
    flame.active = false;
    expect(game.scene.triggerPokemonFormChange(arceus, SpeciesFormChangeItemTrigger)).toBe(false);
    flame.active = true;
    expect(game.scene.triggerPokemonFormChange(arceus, SpeciesFormChangeItemTrigger)).toBe(false);
    expect(arceus.formIndex).toBe(0);
  });

  it("Flame Plate: Water x2, Grass x0.5 against Normal Arceus, in the type chart and the fight menu's hints", async () => {
    await game.classicMode.startBattle(SpeciesId.ARCEUS);
    const arceus = game.field.getPlayerPokemon();
    const enemy = game.field.getEnemyPokemon();
    expect(arceus.getAttackTypeEffectiveness(PokemonType.WATER)).toBe(1);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.GRASS)).toBe(1);

    give(arceus, FormChangeItem.FLAME_PLATE);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.WATER)).toBe(2);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.GRASS)).toBe(0.5);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.FIGHTING)).toBe(2);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.ICE)).toBe(0.5);
    expect(arceus.getMoveEffectiveness(enemy, allMoves[MoveId.SURF])).toBe(2);
    // the fight menu asks this way (fight-ui-handler.ts)
    expect(arceus.getMoveEffectiveness(enemy, allMoves[MoveId.ENERGY_BALL], true, undefined, undefined, true)).toBe(
      0.5,
    );
    // shown types, STAB and the rest stay Normal
    expect(arceus.getTypes()).toEqual([PokemonType.NORMAL]);
    expect(arceus.isOfType(PokemonType.FIRE)).toBe(false);
  });

  it("Spooky Plate: Normal and Fighting moves do not affect it", async () => {
    game.override.enemyMoveset(MoveId.TACKLE);
    await game.classicMode.startBattle(SpeciesId.ARCEUS);
    const arceus = game.field.getPlayerPokemon();
    give(arceus, FormChangeItem.SPOOKY_PLATE);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.NORMAL)).toBe(0);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.FIGHTING)).toBe(0);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.DARK)).toBe(2);

    game.move.select(MoveId.SPLASH);
    await game.toNextTurn();
    expect(arceus.hp).toBe(arceus.getMaxHp());
  });

  it("Sky Plate: Ground moves do not affect it, but it stays grounded (Spikes still hit)", async () => {
    game.override.enemyMoveset(MoveId.EARTHQUAKE);
    game.scene.arena.addTag(ArenaTagType.SPIKES, 0, undefined, 0, ArenaTagSide.PLAYER);
    await game.classicMode.startBattle(SpeciesId.MAGIKARP, SpeciesId.ARCEUS);
    const arceus = game.scene.getPlayerParty()[1];
    give(arceus, FormChangeItem.SKY_PLATE);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.GROUND)).toBe(0);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.ELECTRIC)).toBe(2);
    expect(arceus.isGrounded()).toBe(true);
    expect(arceus.isOfType(PokemonType.FLYING)).toBe(false);

    game.doSwitchPokemon(1);
    await game.toNextTurn();
    expect(game.field.getPlayerPokemon()).toBe(arceus);
    // 1/8 from one layer of Spikes, nothing from Earthquake
    expect(arceus.hp).toBe(arceus.getMaxHp() - Math.floor(arceus.getMaxHp() / 8));
  });

  it("Sky Plate: Smack Down grounds it and says so, and then Ground moves hit; it stays grounded for the rest", async () => {
    await game.classicMode.startBattle(SpeciesId.ARCEUS);
    const arceus = game.field.getPlayerPokemon();
    const enemy = game.field.getEnemyPokemon();
    give(arceus, FormChangeItem.SKY_PLATE);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.GROUND, { source: enemy })).toBe(0);
    // airborne for the Ground-immunity rules only
    expect(arceus.isGroundedAgainstGroundMoves()).toBe(false);
    expect(arceus.isGrounded()).toBe(true);
    expect(arceus.isGrounded(true)).toBe(true);

    game.move.use(MoveId.SPLASH);
    await game.move.forceEnemyMove(MoveId.SMACK_DOWN);
    await game.toNextTurn();
    expect(arceus).toHaveBattlerTag(BattlerTagType.IGNORE_FLYING);
    expect(game).toHaveShownMessage(
      i18next.t("moveTriggers:fallDown", { targetPokemonName: getPokemonNameWithAffix(arceus) }),
    );
    expect(arceus.isGroundedAgainstGroundMoves()).toBe(true);
    expect(arceus.isGrounded()).toBe(true);
    // Normal against Ground now, the plate's Flying immunity lifted
    expect(arceus.getAttackTypeEffectiveness(PokemonType.GROUND, { source: enemy })).toBe(1);
    // its other Flying matchups stay
    expect(arceus.getAttackTypeEffectiveness(PokemonType.ELECTRIC, { source: enemy })).toBe(2);

    const hpBefore = arceus.hp;
    game.move.use(MoveId.SPLASH);
    await game.move.forceEnemyMove(MoveId.EARTHQUAKE);
    await game.toNextTurn();
    expect(arceus.hp).toBeLessThan(hpBefore);
  });

  it("Smack Down does not ground Arceus without an active Sky Plate (already grounded), nor a Terastallized one", async () => {
    await game.classicMode.startBattle(SpeciesId.ARCEUS);
    const arceus = game.field.getPlayerPokemon();
    const sky = give(arceus, FormChangeItem.SKY_PLATE);
    sky.active = false;
    expect(arceus.isGroundedAgainstGroundMoves()).toBe(true);

    game.move.use(MoveId.SPLASH);
    await game.move.forceEnemyMove(MoveId.SMACK_DOWN);
    await game.toNextTurn();
    expect(arceus).not.toHaveBattlerTag(BattlerTagType.IGNORE_FLYING);

    // on, but Terastallized to Water: the Tera type alone defends, so it is not airborne either
    sky.active = true;
    arceus.teraType = PokemonType.WATER;
    arceus.isTerastallized = true;
    expect(arceus.isGroundedAgainstGroundMoves()).toBe(true);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.GROUND)).toBe(1);
  });

  it("Sky Plate: Thousand Arrows hits it neutrally and grounds it", async () => {
    await game.classicMode.startBattle(SpeciesId.ARCEUS);
    const arceus = game.field.getPlayerPokemon();
    const enemy = game.field.getEnemyPokemon();
    give(arceus, FormChangeItem.SKY_PLATE);
    const arrows = allMoves[MoveId.THOUSAND_ARROWS];
    expect(arceus.getAttackTypeEffectiveness(arrows.type, { source: enemy, move: arrows })).toBe(1);
    expect(arceus.getMoveEffectiveness(enemy, arrows)).toBe(1);
    expect(arceus.getMoveEffectiveness(enemy, allMoves[MoveId.EARTHQUAKE])).toBe(0);

    const hitSpy = vi.spyOn(arceus, "getAttackTypeEffectiveness");
    game.move.use(MoveId.SPLASH);
    game.setTurnOrder([BattlerIndex.ENEMY, BattlerIndex.PLAYER]);
    await game.move.forceEnemyMove(MoveId.THOUSAND_ARROWS);
    await game.phaseInterceptor.to("MoveEndPhase");
    expect(hitSpy).toHaveLastReturnedWith(1);
    expect(arceus).not.toHaveFullHp();
    expect(arceus).toHaveBattlerTag(BattlerTagType.IGNORE_FLYING);
    expect(game).toHaveShownMessage(
      i18next.t("moveTriggers:fallDown", { targetPokemonName: getPokemonNameWithAffix(arceus) }),
    );
    await game.toNextTurn();

    // grounded now: Normal against Ground, Thousand Arrows included
    expect(arceus.getAttackTypeEffectiveness(arrows.type, { source: enemy, move: arrows })).toBe(1);
    expect(arceus.getMoveEffectiveness(enemy, allMoves[MoveId.EARTHQUAKE])).toBe(1);
  });

  it("Sky Plate: Gravity lifts its Ground immunity too", async () => {
    await game.classicMode.startBattle(SpeciesId.ARCEUS);
    const arceus = game.field.getPlayerPokemon();
    const enemy = game.field.getEnemyPokemon();
    give(arceus, FormChangeItem.SKY_PLATE);
    expect(arceus.getMoveEffectiveness(enemy, allMoves[MoveId.EARTHQUAKE])).toBe(0);

    game.move.use(MoveId.SPLASH);
    game.setTurnOrder([BattlerIndex.ENEMY, BattlerIndex.PLAYER]);
    await game.move.forceEnemyMove(MoveId.GRAVITY);
    await game.toNextTurn();
    expect(game.scene.arena.hasTag(ArenaTagType.GRAVITY)).toBe(true);
    expect(arceus.isGroundedAgainstGroundMoves()).toBe(true);
    expect(arceus.getMoveEffectiveness(enemy, allMoves[MoveId.EARTHQUAKE])).toBe(1);

    game.move.use(MoveId.SPLASH);
    await game.move.forceEnemyMove(MoveId.EARTHQUAKE);
    await game.toNextTurn();
    expect(arceus).not.toHaveFullHp();
  });

  it("Sky Plate: Ingrain used by the holder lifts its Ground immunity", async () => {
    await game.classicMode.startBattle(SpeciesId.ARCEUS);
    const arceus = game.field.getPlayerPokemon();
    const enemy = game.field.getEnemyPokemon();
    give(arceus, FormChangeItem.SKY_PLATE);

    game.move.use(MoveId.INGRAIN);
    await game.toNextTurn();
    expect(arceus).toHaveBattlerTag(BattlerTagType.INGRAIN);
    expect(arceus).toHaveBattlerTag(BattlerTagType.IGNORE_FLYING);
    expect(arceus.getMoveEffectiveness(enemy, allMoves[MoveId.EARTHQUAKE])).toBe(1);

    // checked right after the hit, before Ingrain's heal at the end of the turn
    game.move.use(MoveId.SPLASH);
    game.setTurnOrder([BattlerIndex.ENEMY, BattlerIndex.PLAYER]);
    await game.move.forceEnemyMove(MoveId.EARTHQUAKE);
    await game.phaseInterceptor.to("MoveEndPhase");
    expect(arceus).not.toHaveFullHp();
  });

  it("Sky Plate: Strong Winds take its Flying weaknesses away as a real Flying type's", async () => {
    game.override.weather(WeatherType.STRONG_WINDS).enemyAbility(AbilityId.DELTA_STREAM);
    await game.classicMode.startBattle(SpeciesId.ARCEUS);
    const arceus = game.field.getPlayerPokemon();
    const enemy = game.field.getEnemyPokemon();
    expect(game.scene.arena.weatherType).toBe(WeatherType.STRONG_WINDS);
    // no plate: Normal is weak to none of them
    expect(arceus.getAttackTypeEffectiveness(PokemonType.ELECTRIC, { source: enemy })).toBe(1);

    const sky = give(arceus, FormChangeItem.SKY_PLATE);
    for (const type of [PokemonType.ELECTRIC, PokemonType.ICE, PokemonType.ROCK]) {
      expect(arceus.getAttackTypeEffectiveness(type, { source: enemy })).toBe(1);
      expect(arceus.getAttackTypeEffectiveness(type, { source: enemy, ignoreStrongWinds: true })).toBe(2);
    }
    // the rest of the chart as it is
    expect(arceus.getAttackTypeEffectiveness(PokemonType.GROUND, { source: enemy })).toBe(0);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.FIGHTING, { source: enemy })).toBe(1);

    // a real hit: neutral, with the weather's message
    const hitSpy = vi.spyOn(arceus, "getAttackTypeEffectiveness");
    game.move.use(MoveId.SPLASH);
    game.setTurnOrder([BattlerIndex.ENEMY, BattlerIndex.PLAYER]);
    await game.move.forceEnemyMove(MoveId.THUNDERBOLT);
    await game.phaseInterceptor.to("MoveEndPhase");
    expect(hitSpy).toHaveLastReturnedWith(1);
    expect(arceus).not.toHaveFullHp();
    expect(game).toHaveShownMessage(i18next.t("weather:strongWindsEffectMessage"));
    await game.toNextTurn();

    // another plate's weaknesses are left alone
    sky.active = false;
    give(arceus, FormChangeItem.FLAME_PLATE);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.WATER, { source: enemy })).toBe(2);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.ROCK, { source: enemy })).toBe(2);
  });

  it("Terastallized to a type other than Stellar, the Tera type alone defends; Stellar keeps the plate", async () => {
    await game.classicMode.startBattle(SpeciesId.ARCEUS);
    const arceus = game.field.getPlayerPokemon();
    give(arceus, FormChangeItem.FLAME_PLATE);

    arceus.teraType = PokemonType.WATER;
    arceus.isTerastallized = true;
    expect(arceus.getAttackTypeEffectiveness(PokemonType.GRASS)).toBe(2);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.WATER)).toBe(0.5);

    arceus.teraType = PokemonType.STELLAR;
    expect(arceus.getAttackTypeEffectiveness(PokemonType.WATER)).toBe(2);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.GRASS)).toBe(0.5);
  });

  // Local fork (2026-11-21, later): x1.5 (the user: "방어 상성 적용이면 자속 보정이 없으니 데미지 증가를 1.5배로 해두죠")
  it("powers up its type's moves x1.5 only, by the final type, multiplying with a type-boosting item", async () => {
    game.override.weather(WeatherType.RAIN);
    await game.classicMode.startBattle(SpeciesId.ARCEUS);
    const arceus = game.field.getPlayerPokemon();
    const enemy = game.field.getEnemyPokemon();
    const power = (move: MoveId) => allMoves[move].calculateBattlePower(arceus, enemy);
    expect([power(MoveId.FLAMETHROWER), power(MoveId.SURF)]).toEqual([90, 90]);

    const flame = give(arceus, FormChangeItem.FLAME_PLATE);
    expect(PLATE_POWER_MULTIPLIER).toBe(1.5);
    expect([power(MoveId.FLAMETHROWER), power(MoveId.SURF)]).toEqual([135, 90]);
    // Weather Ball in the rain: a Water move of 100 by its final type, so not the Flame Plate's
    expect(power(MoveId.WEATHER_BALL)).toBe(100);

    // with Charcoal: x1.5 and x1.2, rounded down each time as the type-boosting items do
    const charcoal = generateModifierType(modifierTypes.ATTACK_TYPE_BOOSTER, [PokemonType.FIRE])!;
    game.scene.addModifier(charcoal.newModifier(arceus)!);
    expect(power(MoveId.FLAMETHROWER)).toBe(162);

    flame.active = false;
    expect(power(MoveId.FLAMETHROWER)).toBe(108);

    give(arceus, FormChangeItem.SPLASH_PLATE);
    expect(power(MoveId.WEATHER_BALL)).toBe(150);
    expect(power(MoveId.SURF)).toBe(135);
  });

  // Local fork (2026-11-21, later): every active plate counts (the user: "한번에 여러 개 적용으로 해보죠 / "창조신"이라는
  // 이름값을 하도록"); that morning it was one at a time
  it("every active plate counts, and each is switched on and off on its own in the party menu", async () => {
    expect(PLATE_ACTIVE_LIMIT).toBe(Number.POSITIVE_INFINITY);
    game.override.enemySpecies(SpeciesId.MAGIKARP);
    await game.classicMode.startBattle(SpeciesId.ARCEUS);
    const arceus = game.field.getPlayerPokemon() as PlayerPokemon;
    give(arceus, FormChangeItem.FLAME_PLATE);
    give(arceus, FormChangeItem.SPLASH_PLATE);
    expect(platesOf(arceus)).toEqual([
      [FormChangeItem.FLAME_PLATE, true],
      [FormChangeItem.SPLASH_PLATE, true],
    ]);
    expect(getActivePlateTypes(arceus)).toEqual([PokemonType.FIRE, PokemonType.WATER]);
    // Normal + Fire + Water: Grass x0.5 x2, Ground x2 x1, Electric x1 x2, Ice x0.5 x0.5
    expect(arceus.getAttackTypeEffectiveness(PokemonType.GRASS)).toBe(1);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.GROUND)).toBe(2);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.ELECTRIC)).toBe(2);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.ICE)).toBe(0.25);
    // and with the Spooky Plate too: Normal and Fighting moves do not affect it
    give(arceus, FormChangeItem.SPOOKY_PLATE);
    expect(arceus.getAttackTypeEffectiveness(PokemonType.FIGHTING)).toBe(0);
    expect(arceus.getTypes()).toEqual([PokemonType.NORMAL]);
    const power = (move: MoveId) => allMoves[move].calculateBattlePower(arceus, game.field.getEnemyPokemon());
    expect([power(MoveId.FLAMETHROWER), power(MoveId.SURF), power(MoveId.SHADOW_BALL)]).toEqual([135, 135, 120]);

    game.move.select(MoveId.SPLASH);
    await game.doKillOpponents();
    await game.phaseInterceptor.to("SelectModifierPhase");

    await game.scene.ui.setModeWithoutClear(UiMode.PARTY, PartyUiMode.CHECK);
    const partyHandler = game.scene.ui.getHandler() as PartyUiHandler;
    partyHandler.setCursor(0);
    const showText = vi.spyOn(partyHandler, "showText");
    expect(partyHandler.getFormChangeItemsModifiers(arceus).map(m => m.formChangeItem)).toEqual([
      FormChangeItem.FLAME_PLATE,
      FormChangeItem.SPLASH_PLATE,
      FormChangeItem.SPOOKY_PLATE,
    ]);
    const name = getPokemonNameWithAffix(arceus, false);
    const plateName = (item: FormChangeItem) => i18next.t(`modifierType:FormChangeItem.${FormChangeItem[item]}`);

    // the Flame Plate off: the others stay on
    expect(partyHandler["processActionButtonForOptions"](PartyOption.FORM_CHANGE_ITEM)).toBe(true);
    expect(platesOf(arceus)).toEqual([
      [FormChangeItem.FLAME_PLATE, false],
      [FormChangeItem.SPLASH_PLATE, true],
      [FormChangeItem.SPOOKY_PLATE, true],
    ]);
    expect(showText.mock.calls.at(-1)?.[0]).toBe(
      i18next.t("partyUiHandler:plateDeactivated", {
        pokemonName: name,
        plateName: plateName(FormChangeItem.FLAME_PLATE),
      }),
    );
    expect(getActivePlateTypes(arceus)).toEqual([PokemonType.WATER, PokemonType.GHOST]);

    // on again: all three count
    expect(partyHandler["processActionButtonForOptions"](PartyOption.FORM_CHANGE_ITEM)).toBe(true);
    expect(platesOf(arceus).map(([, active]) => active)).toEqual([true, true, true]);
    expect(showText.mock.calls.at(-1)?.[0]).toBe(
      i18next.t("partyUiHandler:plateActivated", {
        pokemonName: name,
        plateName: plateName(FormChangeItem.FLAME_PLATE),
      }),
    );
    expect(arceus.formIndex).toBe(0);
    expect(arceus.getTypes()).toEqual([PokemonType.NORMAL]);
    expect(game.phaseInterceptor.phaseLog).not.toContain("FormChangePhase");
  });

  // Local fork (2026-11-21, later): the Iron / Draco / Pixie / Earth / Sky Plates come from the rare reward (로그볼
  // 등급; the user: "몇개 플레이트는 로그 등급으로 올려두고(강철, 드래곤, 페어리, 땅, 비행)"), the other 12 from the
  // common one (하이퍼볼 등급)
  it("the form-change rewards offer the plates only with Arceus in the party, never one it holds, 5 of them as 로그볼 등급", async () => {
    await game.classicMode.startBattle(SpeciesId.ARCEUS, SpeciesId.MILOTIC);
    const party = game.scene.getPlayerParty();
    const [arceus, milotic] = party;
    const rogue = [
      FormChangeItem.IRON_PLATE,
      FormChangeItem.DRACO_PLATE,
      FormChangeItem.PIXIE_PLATE,
      FormChangeItem.EARTH_PLATE,
      FormChangeItem.SKY_PLATE,
    ];
    const common = PLATES.filter(p => !rogue.includes(p));
    expect([...ROGUE_TIER_PLATES].sort()).toEqual([...rogue].sort());
    expect(common).toHaveLength(12);

    expect(
      getFormChangeItemPool(party, false)
        .filter(i => PLATES.includes(i))
        .sort(),
    ).toEqual([...common].sort());
    expect(
      getFormChangeItemPool(party, true)
        .filter(i => PLATES.includes(i))
        .sort(),
    ).toEqual([...rogue].sort());
    expect(getFormChangeItemPool([milotic], false).some(i => PLATES.includes(i))).toBe(false);
    expect(getFormChangeItemPool([milotic], true).some(i => PLATES.includes(i))).toBe(false);
    // the rare slot has a weight with Arceus in the party (its plates alone fill it)
    expect(getRareFormChangeItemWeight([arceus])).toBeGreaterThan(0);
    const rareOffered = modifierTypes.RARE_FORM_CHANGE_ITEM().generateType([arceus]) as FormChangeItemModifierType;
    expect(rogue).toContain(rareOffered.formChangeItem);

    give(arceus, FormChangeItem.FLAME_PLATE);
    give(arceus, FormChangeItem.IRON_PLATE);
    const pool = getFormChangeItemPool(party, false);
    expect(pool).not.toContain(FormChangeItem.FLAME_PLATE);
    expect(pool.filter(i => PLATES.includes(i))).toHaveLength(common.length - 1);
    expect(getFormChangeItemPool(party, true)).not.toContain(FormChangeItem.IRON_PLATE);
    // the reward's generator draws one of them
    const offered = modifierTypes.FORM_CHANGE_ITEM().generateType(party) as FormChangeItemModifierType;
    expect(PLATES).toContain(offered.formChangeItem);
    expect(offered.formChangeItem).not.toBe(FormChangeItem.FLAME_PLATE);

    // only Arceus takes one, and not one it holds
    expect(arceus.isFormChangeItemCompatible(FormChangeItem.SPLASH_PLATE)).toBe(true);
    expect(arceus.isFormChangeItemCompatible(FormChangeItem.FLAME_PLATE)).toBe(false);
    expect(milotic.isFormChangeItemCompatible(FormChangeItem.SPLASH_PLATE)).toBe(false);
    const splash = generateModifierType(modifierTypes.FORM_CHANGE_ITEM, [
      FormChangeItem.SPLASH_PLATE,
    ]) as FormChangeItemModifierType;
    expect(splash.selectFilter?.(arceus as PlayerPokemon)).toBeNull();
    expect(splash.selectFilter?.(milotic as PlayerPokemon)).toBe(PartyUiHandler.NoEffectMessage);

    // a fusion with Arceus (head or tail) is offered them too
    milotic.fusionSpecies = speciesDataRegistry.getSpecies(SpeciesId.ARCEUS);
    milotic.fusionFormIndex = 0;
    expect(getFormChangeItemPool([milotic], false)).toEqual(expect.arrayContaining(common));
    expect(milotic.isFormChangeItemCompatible(FormChangeItem.SPLASH_PLATE)).toBe(true);

    // the text says what a plate does now
    const description = splash.getDescription();
    expect(description).toBe(
      i18next.t("modifierType:ModifierType.FormChangeItemModifierType.plateDescription", {
        typeName: i18next.t("pokemonInfo:type.water"),
        multiplier: PLATE_POWER_MULTIPLIER,
      }),
    );
    expect(description).not.toBe(i18next.t("modifierType:ModifierType.FormChangeItemModifierType.description"));
  });

  it("loads an Arceus saved in a type form (or a fusion with one) in its Normal form, keeping its plate", async () => {
    await game.classicMode.startBattle(SpeciesId.ARCEUS);
    const arceus = game.field.getPlayerPokemon();
    give(arceus, FormChangeItem.FLAME_PLATE);

    const { gameData } = game.scene;
    const raw = JSON.parse(
      JSON.stringify(gameData.getSessionSaveData(), (_, v) => (typeof v === "bigint" ? v.toString() : v)),
    );
    // a save from before: Arceus in its Fire form
    raw.party[0].formIndex = PokemonType.FIRE;
    game.reload["sessionData"] = gameData.parseSessionData(JSON.stringify(raw));
    await game.reload.reloadSession();

    const loaded = game.field.getPlayerPokemon();
    expect(loaded).not.toBe(arceus);
    expect(loaded.species.speciesId).toBe(SpeciesId.ARCEUS);
    expect(loaded.formIndex).toBe(0);
    expect(loaded.getTypes()).toEqual([PokemonType.NORMAL]);
    expect(platesOf(loaded)).toEqual([[FormChangeItem.FLAME_PLATE, true]]);
    expect(loaded.getAttackTypeEffectiveness(PokemonType.WATER)).toBe(2);

    // a fusion whose tail is Arceus in a type form
    const fusion = new PokemonData({
      ...raw.party[0],
      species: SpeciesId.MILOTIC,
      formIndex: 0,
      fusionSpecies: SpeciesId.ARCEUS,
      fusionFormIndex: PokemonType.DRAGON,
    });
    expect(fusion.fusionFormIndex).toBe(0);
    expect(new PokemonData({ ...raw.party[0], formIndex: PokemonType.DRAGON }).formIndex).toBe(0);
  });

  it("gives a specialty-type trainer's Arceus that type's plate, active and not transferable, in its Normal form", async () => {
    game.override
      .battleType(BattleType.TRAINER)
      .randomTrainer({ trainerType: TrainerType.BLAINE, trainerVariant: TrainerVariant.DEFAULT })
      .enemySpecies(SpeciesId.ARCEUS);
    game.override.removeEnemyStartingItems = false;
    await game.classicMode.startBattle(SpeciesId.MILOTIC);
    const player = game.field.getPlayerPokemon();

    const party = game.scene.getEnemyParty();
    expect(party.length).toBeGreaterThan(0);
    for (const enemy of party) {
      expect(enemy.species.speciesId).toBe(SpeciesId.ARCEUS);
      expect(enemy.formIndex).toBe(0);
      const plates = enemy
        .getHeldItems()
        .filter((m): m is PokemonFormChangeItemModifier => m.is("PokemonFormChangeItemModifier"))
        .filter(m => PLATES.includes(m.formChangeItem));
      expect(plates.map(m => [m.formChangeItem, m.active, m.isTransferable])).toEqual([
        [FormChangeItem.FLAME_PLATE, true, false],
      ]);
      if (!enemy.isTerastallized) {
        expect(enemy.getTypes()).toEqual([PokemonType.NORMAL]);
        expect(enemy.getAttackTypeEffectiveness(PokemonType.WATER)).toBe(2);
        // the player's fight menu hint
        expect(enemy.getMoveEffectiveness(player, allMoves[MoveId.SURF], true, undefined, undefined, true)).toBe(2);
      }
    }
    expect(game.scene.getSpeciesFormIndex(speciesDataRegistry.getSpecies(SpeciesId.ARCEUS))).toBe(0);
    // none for no specialty type or a Normal one
    expect(getSpecialtyArceusPlate(party[0], undefined)).toBeNull();
    expect(getSpecialtyArceusPlate(party[0], PokemonType.NORMAL)).toBeNull();
    // already held
    expect(getSpecialtyArceusPlate(party[0], PokemonType.FIRE)).toBeNull();
  });

  it("starter select: a save with Arceus type forms caught shows no form cycle, and the starter stays Normal", async () => {
    await game.runToTitle();
    const { gameData } = game.scene;
    const formAttr = (formIndex: number) => gameData.getFormAttr(formIndex);
    const base = DexAttr.NON_SHINY | DexAttr.MALE | DexAttr.DEFAULT_VARIANT;
    // as a 1.1.0 save may hold: Normal, Fire and Water Arceus caught
    gameData.dexData[SpeciesId.ARCEUS].caughtAttr =
      base | formAttr(0) | formAttr(PokemonType.FIRE) | formAttr(PokemonType.WATER);
    // a species with several caught forms and no form changes still cycles (Unown A and B)
    gameData.dexData[SpeciesId.UNOWN].caughtAttr = base | formAttr(0) | formAttr(1);

    const handler = game.scene.ui.handlers[UiMode.STARTER_SELECT] as StarterSelectUiHandler;
    handler["updateCanCycle"](SpeciesId.ARCEUS, 0);
    expect(handler["canCycle"].form).toBe(false);
    handler["updateCanCycle"](SpeciesId.UNOWN, 0);
    expect(handler["canCycle"].form).toBe(true);

    // the cursor's form: Normal by default, and a saved type-form choice is dropped
    expect(getStarterDexAttrPropsFromPreferences(SpeciesId.ARCEUS).formIndex).toBe(0);
    const preferences = { [SpeciesId.ARCEUS]: { formIndex: PokemonType.FIRE } };
    expect(handler["initStarterPrefs"](SpeciesId.ARCEUS, preferences).formIndex).toBeUndefined();
    expect(getStarterDexAttrPropsFromPreferences(SpeciesId.ARCEUS, preferences[SpeciesId.ARCEUS]).formIndex).toBe(0);
  });

  it("other Arceus come Normal with no plate", async () => {
    game.override.enemySpecies(SpeciesId.ARCEUS);
    game.override.removeEnemyStartingItems = false;
    await game.classicMode.startBattle(SpeciesId.MILOTIC);
    const enemy = game.field.getEnemyPokemon();
    expect(enemy.formIndex).toBe(0);
    expect(platesOf(enemy)).toEqual([]);
    expect(enemy.getAttackTypeEffectiveness(PokemonType.WATER)).toBe(1);
  });
});
