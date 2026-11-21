/*
 * SPDX-FileCopyrightText: 2024-2026 Pagefault Games
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * Local fork (2026-11-21): 심판의뭉치(<type>), the typed Judgments. The user: "심판의뭉치는 타입별 기술머신을 따로
 * 만들어서 파티에 아르세우스가 있을때 드롭되고 아르세우스만 배울 수 있게 해두고". Plates no longer turn Arceus (and so
 * Judgment) into another type ("기존의 타입 체인지는 없애두고, 표시 타입은 노말 그대로이도록"), so each other type gets a
 * Judgment of its own:
 * - one move per type but Normal, in `PokemonType` order (`MoveId.JUDGMENT_FIGHTING` .. `MoveId.JUDGMENT_FAIRY`, ids
 *   959-975): Judgment's numbers (special 100 / 100 / PP 10, priority 0, no contact, one adjacent target) with a fixed
 *   type, without Judgment's `FormChangeItemTypeAttr` (move.ts);
 * - learned only by TM, and only Arceus has them (its `tms` in generation-04.ts; 하이퍼볼 등급 in tm-pool-tiers.ts),
 *   so the TM reward generator (`TmModifierTypeGenerator`, by `getCompatibleTms`) only deals them while Arceus, or a
 *   fusion with Arceus, is in the party;
 * - kept out of every other way to learn them: no level-up or egg move entry, Sketch (`invalidSketchMoves`), and the
 *   Master TM and the Memory Mushroom's relearn list unless the Pokémon is (fused with) Arceus;
 *   Metronome does not call them either (`invalidMetronomeMoves`: they would make Judgment 18 times as likely);
 * - they play Judgment's animation (`assets/battle-anims/judgment.json`, read by `initMoveAnim` through
 *   {@linkcode getJudgmentAnimSourceId}; no copied files).
 *
 * Local fork (2026-11-21), review fix: and they stay with Arceus. A Pokémon that stops being Arceus (an unspliced
 * fusion's other half, a Pokémon the Weird Dream turned into another species, a save made before) loses them
 * (`removeStrayJudgmentTypeMoves`, judgment-type-moveset.ts), and one that still has one fails to use it
 * ({@linkcode canUseJudgmentTypeMove}, the moves' condition in move.ts). The Moveset Randomizer challenge deals none
 * (challenge.ts), and the Master TM offers them to Arceus only (custom-consumables.ts).
 *
 * This module imports only enums (and a type), so the species data, the TM tiers, the ban lists, challenge.ts and
 * move.ts can all read it while modules load.
 */

import { MoveId } from "#enums/move-id";
import { PokemonType } from "#enums/pokemon-type";
import { SpeciesId } from "#enums/species-id";
import type { Pokemon } from "#field/pokemon";

/** Local fork (2026-11-21): `[type, move]` for each typed Judgment, in `PokemonType` order (every type but Normal) */
export const JUDGMENT_TYPE_MOVES: readonly (readonly [PokemonType, MoveId])[] = Object.freeze([
  [PokemonType.FIGHTING, MoveId.JUDGMENT_FIGHTING],
  [PokemonType.FLYING, MoveId.JUDGMENT_FLYING],
  [PokemonType.POISON, MoveId.JUDGMENT_POISON],
  [PokemonType.GROUND, MoveId.JUDGMENT_GROUND],
  [PokemonType.ROCK, MoveId.JUDGMENT_ROCK],
  [PokemonType.BUG, MoveId.JUDGMENT_BUG],
  [PokemonType.GHOST, MoveId.JUDGMENT_GHOST],
  [PokemonType.STEEL, MoveId.JUDGMENT_STEEL],
  [PokemonType.FIRE, MoveId.JUDGMENT_FIRE],
  [PokemonType.WATER, MoveId.JUDGMENT_WATER],
  [PokemonType.GRASS, MoveId.JUDGMENT_GRASS],
  [PokemonType.ELECTRIC, MoveId.JUDGMENT_ELECTRIC],
  [PokemonType.PSYCHIC, MoveId.JUDGMENT_PSYCHIC],
  [PokemonType.ICE, MoveId.JUDGMENT_ICE],
  [PokemonType.DRAGON, MoveId.JUDGMENT_DRAGON],
  [PokemonType.DARK, MoveId.JUDGMENT_DARK],
  [PokemonType.FAIRY, MoveId.JUDGMENT_FAIRY],
] as const);

/** Local fork (2026-11-21): the 17 typed Judgments, in id order */
export const JUDGMENT_TYPE_MOVE_IDS: readonly MoveId[] = Object.freeze(JUDGMENT_TYPE_MOVES.map(([, id]) => id));

const JUDGMENT_TYPE_MOVE_SET: ReadonlySet<MoveId> = new Set(JUDGMENT_TYPE_MOVE_IDS);

/**
 * Local fork (2026-11-21): whether `id` is one of the typed Judgments (심판의뭉치(<type>))
 * @param id - The move to check
 */
export function isJudgmentTypeMove(id: MoveId): boolean {
  return JUDGMENT_TYPE_MOVE_SET.has(id);
}

/**
 * Local fork (2026-11-21): the move whose animation file `id` plays: Judgment's for a typed Judgment (they share
 * `judgment.json`, there is no `judgment-fire.json` ...), else `id` itself
 * @param id - The move being animated
 */
export function getJudgmentAnimSourceId(id: MoveId): MoveId {
  return isJudgmentTypeMove(id) ? MoveId.JUDGMENT : id;
}

/**
 * Local fork (2026-11-21), review fix: whether `pokemon` may learn and keep the typed Judgments: its own species or its
 * fusion's is Arceus ("아르세우스만 배울 수 있게"; a Transform does not count, the moveset is its own)
 * @param pokemon - The Pokémon to check
 */
export function canLearnJudgmentTypeMoves(pokemon: Pokemon): boolean {
  return pokemon.hasSpecies(SpeciesId.ARCEUS);
}

/**
 * Local fork (2026-11-21), review fix: whether `user` can use a typed Judgment: it is Arceus or fused with it, or it is
 * transformed into Arceus (it copied the moves with the looks, as with the species-specific moves of the main games).
 * Anyone else's typed Judgment fails ("But it failed!"), checked with the species-specific moves (sequence 3).
 * @param user - The Pokémon using the move
 */
export function canUseJudgmentTypeMove(user: Pokemon): boolean {
  return (
    canLearnJudgmentTypeMoves(user)
    || user.getSpeciesForm().speciesId === SpeciesId.ARCEUS
    // `undefined` when not fused (the signature does not say so)
    || user.getFusionSpeciesForm()?.speciesId === SpeciesId.ARCEUS
  );
}
