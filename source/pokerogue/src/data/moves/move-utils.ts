import { globalScene } from "#app/global-scene";
import { allMoves } from "#data/data-lists";
import { BattlerIndex } from "#enums/battler-index";
import { MoveCategory, type MoveDamageCategory } from "#enums/move-category";
import type { MoveId } from "#enums/move-id";
import { MoveTarget } from "#enums/move-target";
import { PokemonType } from "#enums/pokemon-type";
import type { WeatherType } from "#enums/weather-type";
import type { Pokemon } from "#field/pokemon";
import { applyMoveAttrs } from "#moves/apply-attrs";
import type { Move } from "#moves/move";
import type { AttackMoveResult } from "#types/attack-move-result";
import type { MoveTargetSet } from "#types/move-target-set";
import { areAllies } from "#utils/pokemon-utils";
import { ValueHolder } from "#utils/value-holder";

/**
 * Return whether the move targets the field
 *
 * Examples include
 * - Hazard moves like spikes
 * - Weather moves like rain dance
 * - User side moves like reflect and safeguard
 */
export function isFieldTargeted(move: Move): boolean {
  switch (move.moveTarget) {
    case MoveTarget.BOTH_SIDES:
    case MoveTarget.USER_SIDE:
    case MoveTarget.ENEMY_SIDE:
      return true;
  }
  return false;
}

/**
 * Determine whether a move is a spread move.
 *
 * @param move - The {@linkcode Move} to check
 * @returns Whether {@linkcode move} is spread-targeted.
 * @remarks
 * Examples include:
 * - Moves targeting all adjacent Pokemon (like Surf)
 * - Moves targeting all adjacent enemies (like Air Cutter)
 */

export function isSpreadMove(move: Move): boolean {
  switch (move.moveTarget) {
    case MoveTarget.ALL_ENEMIES:
    case MoveTarget.ALL_NEAR_ENEMIES:
    case MoveTarget.ALL_OTHERS:
    case MoveTarget.ALL_NEAR_OTHERS:
      return true;
  }
  return false;
}

/**
 * Get the targets `user` can choose for a move.
 * @param user - The Pokémon using the move
 * @param move - The move, by id (its `allMoves` entry) or as a {@linkcode Move} object. Local fork (2026-11-16): a
 *   converted move slot's derived move (`PokemonMove.getMove()`, move-transform.ts) is passed as the object, since its
 *   target is not the base move's (Earthquake becomes the single-target Max Quake, Taunt becomes Max Guard on the user)
 * @param replaceTarget - A target that replaces the move's own
 */
export function getMoveTargets(user: Pokemon, move: MoveId | Move, replaceTarget?: MoveTarget): MoveTargetSet {
  // Local fork (2026-11-16): Z / Max moves. Accept the Move object as well as its id
  const moveObj = typeof move === "number" ? allMoves[move] : move;
  const variableTarget = new ValueHolder(replaceTarget ?? moveObj.moveTarget);
  user.getOpponents(false).forEach(p => applyMoveAttrs("VariableTargetAttr", user, p, moveObj, variableTarget));

  const moveTarget: MoveTarget = variableTarget.value;
  const opponents = user.getOpponents(false);

  let set: Pokemon[] = [];
  let multiple = false;
  // Local fork (2026-11-27): every ally, not one (the Triple Battle challenge; the user: "NO adjacency rules at all:
  // anyone can target anyone, NEAR_* behaves like non-near, spread moves hit everyone they hit today"). In single and
  // double battles this is `[getAlly()]` or none, so the targets (and their order: opponents, then allies) are as before.
  const allies: Pokemon[] = user.getFieldAllies();
  switch (moveTarget) {
    case MoveTarget.USER:
    case MoveTarget.PARTY:
      set = [user];
      break;

    // biome-ignore lint/suspicious/noFallthroughSwitchClause: intentional
    case MoveTarget.CURSE:
      // Non ghost-type Curse targets exclusively the user; ghost-type Curse targets any enemy
      // TODO: check if the user is about to Terastallize to/from Ghost type
      if (!user.isOfType(PokemonType.GHOST, { returnOriginalTypesIfStellar: true })) {
        set = [user];
        break;
      }
    case MoveTarget.NEAR_OTHER:
    case MoveTarget.OTHER:
    case MoveTarget.ALL_NEAR_OTHERS:
    case MoveTarget.ALL_OTHERS:
      set = opponents.concat(allies);
      multiple = moveTarget === MoveTarget.ALL_NEAR_OTHERS || moveTarget === MoveTarget.ALL_OTHERS;
      break;
    case MoveTarget.NEAR_ENEMY:
    case MoveTarget.ALL_NEAR_ENEMIES:
    case MoveTarget.ALL_ENEMIES:
    case MoveTarget.ENEMY_SIDE:
      set = opponents;
      multiple = moveTarget !== MoveTarget.NEAR_ENEMY;
      break;
    case MoveTarget.RANDOM_NEAR_ENEMY:
      // Any of the opponents (all three in a triple battle: no adjacency)
      set = [opponents[user.randBattleSeedInt(opponents.length)]];
      break;
    case MoveTarget.ATTACKER:
      // TODO: Remove MoveTarget.ATTACKER and BattlerIndex.ATTACKER
      return { targets: [BattlerIndex.ATTACKER], multiple: false };
    case MoveTarget.NEAR_ALLY:
    case MoveTarget.ALLY:
      set = allies;
      break;
    case MoveTarget.USER_OR_NEAR_ALLY:
    case MoveTarget.USER_AND_ALLIES:
    case MoveTarget.USER_SIDE:
      set = [user, ...allies];
      multiple = moveTarget !== MoveTarget.USER_OR_NEAR_ALLY;
      break;
    case MoveTarget.ALL:
    case MoveTarget.BOTH_SIDES:
      set = [user, ...allies].concat(opponents);
      multiple = true;
      break;
  }

  return {
    targets: set
      .filter(p => p?.isActive(true))
      .map(p => p.getBattlerIndex())
      .filter(t => t !== undefined),
    multiple,
  };
}

/**
 * Determine the target for the `user`'s counter-attack move
 * @param user - The pokemon using the counter-like move
 * @param damageCategory - The category of move to counter (physical or special), or `undefined` to counter both
 * @returns - The battler index of the most recent, non-ally attacker using a move that matches the specified category, or `null` if no such attacker exists
 */
export function getCounterAttackTarget(user: Pokemon, damageCategory?: MoveDamageCategory): BattlerIndex | null {
  for (const attackRecord of user.turnData.attacksReceived) {
    // check if the attacker was an ally
    // Local fork (2026-11-16): Z / Max moves. The category of the move as used (an exclusive Z move has its own)
    const moveCategory = getReceivedAttackCategory(attackRecord);
    const sourceBattlerIndex = attackRecord.sourceBattlerIndex;
    if (
      moveCategory !== MoveCategory.STATUS
      && !areAllies(sourceBattlerIndex, user.getBattlerIndex())
      && (damageCategory === undefined || moveCategory === damageCategory)
    ) {
      return sourceBattlerIndex;
    }
  }
  return null;
}

/**
 * Local fork (2026-11-16): Z-Moves and Max Moves. The category of a received attack as it was used.
 * `attacksReceived[].move` is the attacker's slot id; when that slot was used converted (`derivedMoveId`), the
 * attacker's converted slot move decides (Thunderbolt made Catastropika is physical). The registry entry of
 * `derivedMoveId` is not read: Max / G-Max entries carry a placeholder category and take the base move's.
 * Inlined here (not `getRecordedMove` from move-transform.ts) to keep move.ts free of a move-transform import cycle.
 * @param attackRecord - The attack record to read
 * @returns The record's damage category, or {@linkcode MoveCategory.STATUS}
 */
export function getReceivedAttackCategory(attackRecord: AttackMoveResult): MoveCategory {
  const baseMove = allMoves[attackRecord.move];
  if (attackRecord.derivedMoveId === undefined || attackRecord.derivedMoveId === attackRecord.move) {
    return baseMove.category;
  }
  const usedMove = globalScene
    .getPokemonById(attackRecord.sourceId)
    ?.getMoveset()
    .find(m => m.moveId === attackRecord.move && m.transform?.moveId === attackRecord.derivedMoveId)
    ?.getMove();
  return (usedMove ?? baseMove).category;
}

/**
 * Determine whether the move's {@linkcode Move#moveTarget | target} can target an opponent
 * @param move - The move to check
 * @returns Whether the move can target an opponent
 */
export function mayTargetOpponent(move: Move): boolean {
  switch (move.moveTarget) {
    case MoveTarget.NEAR_ENEMY:
    case MoveTarget.ALL_NEAR_ENEMIES:
    case MoveTarget.ALL_ENEMIES:
    case MoveTarget.ENEMY_SIDE:
    case MoveTarget.RANDOM_NEAR_ENEMY:
    case MoveTarget.ATTACKER:
      return true;
  }
  return false;
}

/**
 * @returns Whether the move is instantly charged by the given weather
 * @param move - The move to check
 * @param weather - The weather to check
 */
export function isWeatherInstantCharge(move: Move, weather: WeatherType): boolean {
  return !!move.findAttr(attr => attr.is("WeatherInstantChargeAttr") && attr.weatherTypes.includes(weather));
}
