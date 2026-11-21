/*
 * Local fork (2026-11-21): the 17 type plates (주먹플레이트 .. 정령플레이트) are Arceus's "type-adding" items, no longer
 * form-change items. The user: "플레이트는 "타입 추가"아이템으로 해두죠, 플레이트를 지니면 해당 타입의 방어 상성이
 * 적용되도록. / 기존의 타입 체인지는 없애두고, 표시 타입은 노말 그대로이도록. / 데미지 증폭 효과는 넣어둡시다".
 *
 * - No type change: Arceus's plate form changes are gone (generation-04.ts), so Arceus is always its Normal form and
 *   shown as Normal (`getTypes()`); a save of one in a type form loads Normal (`PokemonData`), with its plates.
 * - The plates stay `PokemonFormChangeItemModifier`s (not transferable, switched on and off in the reward screen's party
 *   menu), from the form-change rewards: every plate a party member that is Arceus (or fused with it) does not hold yet
 *   ({@linkcode getOfferableArceusPlates}), the Iron / Draco / Pixie / Earth / Sky Plates in the rare one (로그볼 등급,
 *   {@linkcode ROGUE_TIER_PLATES}), the others in the common one (하이퍼볼 등급). Only Arceus takes one.
 * - Every active plate counts ({@linkcode PLATE_ACTIVE_LIMIT}: no limit since the user's "한번에 여러 개 적용으로
 *   해보죠"): a new one comes active; each is switched on and off on its own in the party menu
 *   ({@linkcode toggleArceusPlate}).
 * - Each active plate, on Arceus only ({@linkcode getActivePlateTypes}):
 *   - adds its type to the holder's types when it is hit, in the type chart only (`Pokemon.getAttackTypeEffectiveness`,
 *     {@linkcode getPlateDefenseTypes}): immunities included (Spooky Plate: Normal / Fighting moves do not affect it;
 *     Sky Plate: Ground moves do not), and the type-chart side of Stealth Rock. Not STAB, weather, status, hazards'
 *     grounding, abilities that read types, nor the shown types. Terastallized to a type other than Stellar, the Tera
 *     type alone defends, so the plate does not count;
 *   - the Sky Plate's Flying type follows a real Flying type's type-chart rules: its Ground immunity goes under
 *     Gravity, Ingrain and Smack Down / Thousand Arrows (which ground the holder and say so; Thousand Arrows hits it
 *     neutrally while it is airborne, `Pokemon.isGroundedAgainstGroundMoves`), and Strong Winds take its Flying
 *     weaknesses away. It is still grounded for everything else (hazards, terrain, Roost, ...);
 *   - powers up its type's moves x{@linkcode PLATE_POWER_MULTIPLIER} by the move's final type, multiplying with the
 *     type-boosting held items as they do (`Move.calculateBattlePower`, {@linkcode applyPlatePower}).
 * - Enemies: a specialty-type trainer's Arceus comes Normal holding that type's plate, active
 *   ({@linkcode getSpecialtyArceusPlate}, `BattleScene.generateEnemyModifiers`); other Arceus come Normal with none.
 */

import { FormChangeItem } from "#enums/form-change-item";
import { PokemonType } from "#enums/pokemon-type";
import { SpeciesId } from "#enums/species-id";
import type { Pokemon } from "#field/pokemon";
import type { PokemonFormChangeItemModifier } from "#modifiers/modifier";
import type { NumberHolder } from "#utils/common";

/**
 * How many plates count on one Pokémon at a time (the newest active ones): no limit since 2026-11-21 (the user: "한번에
 * 여러 개 적용으로 해보죠 / "창조신"이라는 이름값을 하도록"; it was 1 that morning)
 */
export const PLATE_ACTIVE_LIMIT: number = Number.POSITIVE_INFINITY;

/**
 * The power multiplier of an active plate on its type's moves: x1.5 (the user: "방어 상성 적용이면 자속 보정이 없으니
 * 데미지 증가를 1.5배로 해두죠"; the main games' plates give x1.2, the first version here too)
 */
export const PLATE_POWER_MULTIPLIER = 1.5;

/**
 * The plates the rare form-change reward (로그볼 등급) offers; the other 12 come from the common one (하이퍼볼 등급).
 * The user: "그대신 몇개 플레이트는 로그 등급으로 올려두고(강철, 드래곤, 페어리, 땅, 비행)"
 */
export const ROGUE_TIER_PLATES: ReadonlySet<FormChangeItem> = new Set([
  FormChangeItem.IRON_PLATE,
  FormChangeItem.DRACO_PLATE,
  FormChangeItem.PIXIE_PLATE,
  FormChangeItem.EARTH_PLATE,
  FormChangeItem.SKY_PLATE,
]);

/** Each plate and its type */
export const ARCEUS_PLATE_TYPES: ReadonlyMap<FormChangeItem, PokemonType> = new Map([
  [FormChangeItem.FIST_PLATE, PokemonType.FIGHTING],
  [FormChangeItem.SKY_PLATE, PokemonType.FLYING],
  [FormChangeItem.TOXIC_PLATE, PokemonType.POISON],
  [FormChangeItem.EARTH_PLATE, PokemonType.GROUND],
  [FormChangeItem.STONE_PLATE, PokemonType.ROCK],
  [FormChangeItem.INSECT_PLATE, PokemonType.BUG],
  [FormChangeItem.SPOOKY_PLATE, PokemonType.GHOST],
  [FormChangeItem.IRON_PLATE, PokemonType.STEEL],
  [FormChangeItem.FLAME_PLATE, PokemonType.FIRE],
  [FormChangeItem.SPLASH_PLATE, PokemonType.WATER],
  [FormChangeItem.MEADOW_PLATE, PokemonType.GRASS],
  [FormChangeItem.ZAP_PLATE, PokemonType.ELECTRIC],
  [FormChangeItem.MIND_PLATE, PokemonType.PSYCHIC],
  [FormChangeItem.ICICLE_PLATE, PokemonType.ICE],
  [FormChangeItem.DRACO_PLATE, PokemonType.DRAGON],
  [FormChangeItem.DREAD_PLATE, PokemonType.DARK],
  [FormChangeItem.PIXIE_PLATE, PokemonType.FAIRY],
]);

/** Whether `item` is one of the 17 type plates (not the unused Blank / Legend Plate) */
export function isArceusPlate(item: FormChangeItem): boolean {
  return ARCEUS_PLATE_TYPES.has(item);
}

/** The type of the plate `item`, `undefined` for any other item */
export function getArceusPlateType(item: FormChangeItem): PokemonType | undefined {
  return ARCEUS_PLATE_TYPES.get(item);
}

/** The plate of `type`, `undefined` for Normal, Stellar or Unknown */
export function getArceusPlateForType(type: PokemonType): FormChangeItem | undefined {
  for (const [item, plateType] of ARCEUS_PLATE_TYPES) {
    if (plateType === type) {
      return item;
    }
  }
  return;
}

/**
 * Whether only the starter-selectable forms of `speciesId` count in the starter select's form cycle: Arceus, whose 17
 * type forms stay for the Pokédex only (no plate reaches them, and no form change is left to tell them apart), though a
 * 1.1.0 save may have them caught (`StarterSelectUiHandler.updateCanCycle`)
 */
export function cyclesStarterSelectableFormsOnly(speciesId: SpeciesId): boolean {
  return speciesId === SpeciesId.ARCEUS;
}

/** Whether `pokemon` is Arceus or a fusion with it (head or tail), the only Pokémon a plate works on */
export function isArceus(pokemon: Pokemon): boolean {
  return pokemon.species.speciesId === SpeciesId.ARCEUS || pokemon.fusionSpecies?.speciesId === SpeciesId.ARCEUS;
}

/** The plates `pokemon` holds, active or not, oldest first */
export function getHeldArceusPlates(pokemon: Pokemon): PokemonFormChangeItemModifier[] {
  return pokemon
    .getHeldItems()
    .filter((m): m is PokemonFormChangeItemModifier => m.is("PokemonFormChangeItemModifier"))
    .filter(m => isArceusPlate(m.formChangeItem));
}

/** Whether `pokemon` holds the plate `item` (active or not) */
export function holdsArceusPlate(pokemon: Pokemon, item: FormChangeItem): boolean {
  return getHeldArceusPlates(pokemon).some(m => m.formChangeItem === item);
}

/**
 * The types of the plates that count on `pokemon`: its active plates', the newest {@linkcode PLATE_ACTIVE_LIMIT}; none
 * when it is not Arceus
 */
export function getActivePlateTypes(pokemon: Pokemon): PokemonType[] {
  if (!isArceus(pokemon)) {
    return [];
  }
  return getHeldArceusPlates(pokemon)
    .filter(m => m.active)
    .slice(-PLATE_ACTIVE_LIMIT)
    .map(m => getArceusPlateType(m.formChangeItem)!);
}

/**
 * The plate types added to `pokemon`'s types when it is hit (the type chart only): none while it is Terastallized to a
 * type other than Stellar (the Tera type alone defends) or, when the caller asks with `useIllusion`, while it wears an
 * illusion (the attacker sees another Pokémon)
 * @param pokemon - The Pokémon being hit
 * @param useIllusion - Whether the caller considers an active illusion (`getAttackTypeEffectiveness`'s param)
 */
export function getPlateDefenseTypes(pokemon: Pokemon, useIllusion = false): PokemonType[] {
  if (pokemon.isTerastallized && pokemon.getTeraType() !== PokemonType.STELLAR) {
    return [];
  }
  if (useIllusion && pokemon.summonData?.illusion) {
    return [];
  }
  return getActivePlateTypes(pokemon);
}

/**
 * Multiplies `power` by {@linkcode PLATE_POWER_MULTIPLIER} when `moveType` is the type of a plate that counts on
 * `pokemon`, rounded down as the type-boosting items (`AttackTypeBoosterModifier`) do
 * @param pokemon - The move's user
 * @param moveType - The move's final type (`Pokemon.getMoveType`)
 * @param power - The move's power so far
 */
export function applyPlatePower(pokemon: Pokemon, moveType: PokemonType, power: NumberHolder): void {
  if (power.value < 1 || !getActivePlateTypes(pokemon).includes(moveType)) {
    return;
  }
  power.value = Math.floor(power.value * PLATE_POWER_MULTIPLIER);
}

/**
 * Makes `plate` one of `pokemon`'s active plates; past {@linkcode PLATE_ACTIVE_LIMIT}, its other active plates go off,
 * the oldest first. Run when a plate is added active (`PokemonFormChangeItemModifier.apply`) and when one is switched on
 * in the party menu. No form changes.
 */
export function activateArceusPlate(pokemon: Pokemon, plate: PokemonFormChangeItemModifier): void {
  plate.active = true;
  const others = getHeldArceusPlates(pokemon).filter(m => m !== plate && m.active);
  const excess = others.length + 1 - PLATE_ACTIVE_LIMIT;
  for (let i = 0; i < excess; i++) {
    others[i].active = false;
  }
}

/**
 * Switches `plate` on (it becomes the active one, {@linkcode activateArceusPlate}) or off (no other plate comes on), as
 * the reward screen's party menu does
 * @returns Whether `plate` is active now
 */
export function toggleArceusPlate(pokemon: Pokemon, plate: PokemonFormChangeItemModifier): boolean {
  if (plate.active) {
    plate.active = false;
    return false;
  }
  activateArceusPlate(pokemon, plate);
  return true;
}

/**
 * The plates a form-change reward may offer `party`: for each of the player's Pokémon that is Arceus (or fused with it),
 * every plate it does not hold yet, of that reward's tier ({@linkcode ROGUE_TIER_PLATES} in the rare one, 로그볼 등급;
 * the rest in the common one, 하이퍼볼 등급)
 * @param party - The player's party
 * @param isRareFormChangeItem - Whether this is the rare form-change reward
 */
export function getOfferableArceusPlates(party: readonly Pokemon[], isRareFormChangeItem = false): FormChangeItem[] {
  const plates = new Set<FormChangeItem>();
  for (const pokemon of party) {
    if (!pokemon.isPlayer() || !isArceus(pokemon)) {
      continue;
    }
    for (const item of ARCEUS_PLATE_TYPES.keys()) {
      if (ROGUE_TIER_PLATES.has(item) === isRareFormChangeItem && !holdsArceusPlate(pokemon, item)) {
        plates.add(item);
      }
    }
  }
  return [...plates];
}

/**
 * The plate an enemy `pokemon` should come holding: for Arceus (or a fusion with it) on a trainer with a specialty type,
 * that type's plate (none for Normal), unless it holds it already; `null` otherwise
 * @param pokemon - The enemy
 * @param specialtyType - Its trainer's specialty type, `undefined` when it has none or this is no trainer battle
 */
export function getSpecialtyArceusPlate(
  pokemon: Pokemon,
  specialtyType: PokemonType | undefined,
): FormChangeItem | null {
  if (specialtyType == null || !isArceus(pokemon)) {
    return null;
  }
  const item = getArceusPlateForType(specialtyType);
  if (item == null || holdsArceusPlate(pokemon, item)) {
    return null;
  }
  return item;
}
