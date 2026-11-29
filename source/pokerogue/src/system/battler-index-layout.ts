/**
 * Local fork (2026-11-27): the session save migration for the BattlerIndex renumbering of the Triple Battle challenge
 * (plan docs/더블_트리플_챌린지_계획_20261126.md: "예전 세이브의 BattlerIndex 값(2→3, 3→4)을 불러올 때 옮긴다").
 *
 * Sessions written before stage B store battler indexes in the old four-slot layout (PLAYER 0, PLAYER_2 1, ENEMY 2,
 * ENEMY_2 3); the engine now has six slots (PLAYER 0-2, ENEMY 3-5). A session carries the layout it was written in as
 * {@linkcode SessionSaveData.battlerIndexLayout}: every save writes {@linkcode BATTLER_INDEX_LAYOUT}
 * (`GameData.getSessionSaveData`, and the run history entry of `GameOverPhase.getRunHistoryEntry`), and a session
 * without it is the old layout, remapped once (2 -> 3, 3 -> 4) and marked. The marker is explicit rather than read
 * from `editionVersion`, because development builds keep the same edition version and would remap again.
 *
 * Going back to an older app is not covered: the 1.2.0 app ignores the marker and saves the session again without it,
 * keeping any new-layout index it carried through unchanged (an on-field Pokémon's move history targets, a Leech Seed
 * source, a pending Wish / Future Sight target, pending heals), so this app remaps those a second time (3 -> 4) when
 * the session comes back. The release notes are to tell players not to reopen here a session saved by this version and
 * then played in 1.2.0 (review note, 2026-11-27).
 *
 * What holds battler indexes in a session (it is saved at the start of a wave, so these are left over from the wave
 * before, or set by the wave's own start):
 * - `party[]` / `enemyParty[]` `.summonData.moveQueue[].targets` and `.moveHistory[].targets`;
 * - `.summonData.tags[].sourceIndex` (Leech Seed's `SeedTag`, the only battler tag that keeps one);
 * - `arena.tags[].pendingHeals` keys (Healing Wish / Lunar Dance's `PendingHealTag`);
 * - `arena.positionalTags[].targetIndex` (Wish, Future Sight / Doom Desire).
 * The fork's own session fields keep no battler indexes (the battle log and the held-item move ledger are not saved;
 * Z / Max conversions and marks are per Pokémon, Illusion's pick is a Pokémon id).
 *
 * Pure (no `globalScene`): it runs on the raw JSON in `GameData.parseSessionData`, the one path every load takes
 * (Continue, a slot restored by the Session Editor's backups, an imported .prsv, run history), and is idempotent.
 * Tests: test/tests/battle/triple-battle.test.ts.
 * @module
 */

/** The battler index layout this edition writes: six slots, PLAYER 0-2 and ENEMY 3-5 (layout 1, unmarked, had four) */
export const BATTLER_INDEX_LAYOUT = 2;

/** The old four-slot layout's enemy slots and where they are now (ENEMY 2 -> 3, ENEMY_2 3 -> 4) */
const OLD_TO_NEW_BATTLER_INDEX: Readonly<Record<number, number>> = { 2: 3, 3: 4 };

/**
 * A battler index of the old four-slot layout in the new six-slot layout (2 -> 3, 3 -> 4; -1, 0, 1 and anything that is
 * not a number unchanged)
 */
export function remapOldBattlerIndex<T>(value: T): T {
  if (typeof value === "number" && Object.hasOwn(OLD_TO_NEW_BATTLER_INDEX, value)) {
    return OLD_TO_NEW_BATTLER_INDEX[value] as T;
  }
  return value;
}

/** Whether a session (raw JSON) is already in the current layout (or a newer one) */
export function hasCurrentBattlerIndexLayout(data: Record<string, unknown>): boolean {
  const layout = data.battlerIndexLayout;
  return typeof layout === "number" && layout >= BATTLER_INDEX_LAYOUT;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

/** Remaps the `targets` of each turn move in a move queue / move history */
function remapTurnMoves(moves: unknown): void {
  if (!Array.isArray(moves)) {
    return;
  }
  for (const move of moves) {
    if (isObject(move) && Array.isArray(move.targets)) {
      move.targets = move.targets.map(t => remapOldBattlerIndex(t));
    }
  }
}

/** Remaps one saved Pokémon's summon data (move queue, move history, battler tags' source index) */
function remapPokemon(pokemon: unknown): void {
  if (!isObject(pokemon) || !isObject(pokemon.summonData)) {
    return;
  }
  const summonData = pokemon.summonData;
  remapTurnMoves(summonData.moveQueue);
  remapTurnMoves(summonData.moveHistory);
  if (Array.isArray(summonData.tags)) {
    for (const tag of summonData.tags) {
      if (isObject(tag) && typeof tag.sourceIndex === "number") {
        tag.sourceIndex = remapOldBattlerIndex(tag.sourceIndex);
      }
    }
  }
}

/** Remaps the arena's pending heals (keyed by battler index) and positional tags (target index) */
function remapArena(arena: unknown): void {
  if (!isObject(arena)) {
    return;
  }
  if (Array.isArray(arena.tags)) {
    for (const tag of arena.tags) {
      if (isObject(tag) && isObject(tag.pendingHeals)) {
        const remapped: Record<string, unknown> = {};
        for (const [key, heals] of Object.entries(tag.pendingHeals)) {
          remapped[String(remapOldBattlerIndex(Number(key)))] = heals;
        }
        tag.pendingHeals = remapped;
      }
    }
  }
  if (Array.isArray(arena.positionalTags)) {
    for (const tag of arena.positionalTags) {
      if (isObject(tag) && typeof tag.targetIndex === "number") {
        tag.targetIndex = remapOldBattlerIndex(tag.targetIndex);
      }
    }
  }
}

/**
 * Moves a session's battler indexes from the old four-slot layout to the current one, once: a session already marked
 * with {@linkcode BATTLER_INDEX_LAYOUT} (or a newer layout) is left as it is; any other is remapped (see the module
 * comment for what) and marked, so loading it again changes nothing.
 * @param data - The session's raw JSON (`JSON.parse` of the saved text), changed in place
 * @returns Whether the session was remapped
 */
export function migrateSessionBattlerIndexLayout(data: Record<string, unknown>): boolean {
  if (!isObject(data) || hasCurrentBattlerIndexLayout(data)) {
    return false;
  }
  for (const key of ["party", "enemyParty"] as const) {
    const party = data[key];
    if (Array.isArray(party)) {
      for (const pokemon of party) {
        remapPokemon(pokemon);
      }
    }
  }
  remapArena(data.arena);
  data.battlerIndexLayout = BATTLER_INDEX_LAYOUT;
  return true;
}
