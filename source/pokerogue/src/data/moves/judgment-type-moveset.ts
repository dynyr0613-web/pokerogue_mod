/*
 * SPDX-FileCopyrightText: 2024-2026 Pagefault Games
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * Local fork (2026-11-21), review fix: the typed Judgments (심판의뭉치(<type>), judgment-type-moves.ts) stay with
 * Arceus (the user: "아르세우스만 배울 수 있게"). A Pokémon whose species and fusion species are both something else
 * loses the ones it still knows: the other half of an unspliced fusion with Arceus (`PlayerPokemon.clearFusionSpecies`),
 * a Pokémon the Weird Dream turned into another species with Arceus's moves (weird-dream-encounter.ts), and, as a
 * safety net, any player Pokémon loaded from a save (`PokemonData.toPokemon`).
 *
 * Apart from judgment-type-moves.ts because it makes `PokemonMove`s: that module imports only enums, so the ban lists
 * and challenge.ts can read it while modules load.
 */

import { allMoves } from "#data/data-lists";
import { MoveId } from "#enums/move-id";
import type { Pokemon } from "#field/pokemon";
import { canLearnJudgmentTypeMoves, isJudgmentTypeMove } from "#moves/judgment-type-moves";
import { PokemonMove } from "#moves/pokemon-move";
import { isZMaxOnlyMove } from "#moves/zmax-data";

/**
 * Local fork (2026-11-21), review fix: the move a Pokémon left with no move gets: its first level-up move (from level 1
 * up to its level, its fusion's included, in level order) that the game implements, else Tackle
 * @param pokemon - The Pokémon that lost its last move
 */
export function getStrayJudgmentFallbackMove(pokemon: Pokemon): MoveId {
  const first = pokemon.getLevelMoves({ startingLevel: 1 }).find(([, id]) => {
    const move = allMoves[id];
    return !!move && id !== MoveId.NONE && !move.isUnimplemented && !isZMaxOnlyMove(id) && !isJudgmentTypeMove(id);
  });
  return first?.[1] ?? MoveId.TACKLE;
}

/**
 * Local fork (2026-11-21), review fix: removes the typed Judgments from `pokemon`'s moveset unless it is Arceus or fused
 * with Arceus ({@linkcode canLearnJudgmentTypeMoves}); the other moves keep their order, PP and PP Ups. A Pokémon left
 * with no move gets {@linkcode getStrayJudgmentFallbackMove}. The used TMs stay recorded (the Memory Mushroom offers
 * them only to Arceus). A Transform's copied moveset (`summonData.moveset`) is not touched.
 * @param pokemon - The Pokémon to check
 * @returns The typed Judgments removed, in moveset order (empty when nothing changed)
 */
export function removeStrayJudgmentTypeMoves(pokemon: Pokemon): MoveId[] {
  if (canLearnJudgmentTypeMoves(pokemon)) {
    return [];
  }
  const removed = pokemon.moveset.filter(m => m != null && isJudgmentTypeMove(m.moveId)).map(m => m.moveId);
  if (removed.length === 0) {
    return [];
  }
  pokemon.moveset = pokemon.moveset.filter(m => m == null || !isJudgmentTypeMove(m.moveId));
  if (!pokemon.moveset.some(m => m != null)) {
    pokemon.moveset = [new PokemonMove(getStrayJudgmentFallbackMove(pokemon))];
  }
  return removed;
}
