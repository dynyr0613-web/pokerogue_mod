/**
 * The index of a given Pokemon on-field. \
 * Used as an index into `globalScene.getField`, as well as for most target-specifying effects.
 *
 * Local fork (2026-11-27): renumbered for the Triple Battle challenge (plan docs/더블_트리플_챌린지_계획_20261126.md,
 * "BattlerIndex 번호를 PLAYER 0, PLAYER_2 1, PLAYER_3 2, ENEMY 3, ENEMY_2 4, ENEMY_3 5로 다시 매기고"): three slots per
 * side, the player's first. The two rules the engine relies on still hold: a player Pokémon's BattlerIndex is its field
 * index, an enemy's is `ENEMY + fieldIndex` (helpers in src/utils/pokemon-utils.ts: `isPlayerBattlerIndex`,
 * `fieldIndexOf`, `toBattlerIndex`). Singles and doubles use the same slots as before, so their field order and random
 * draws are unchanged; only the numbers of the enemy slots moved (2 -> 3, 3 -> 4), and sessions saved before carry the
 * old numbers until `migrateSessionBattlerIndexLayout` (src/system/battler-index-layout.ts) moves them on load.
 */
export enum BattlerIndex {
  ATTACKER = -1,
  PLAYER,
  PLAYER_2,
  PLAYER_3,
  ENEMY,
  ENEMY_2,
  ENEMY_3,
}
