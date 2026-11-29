/**
 * Local fork (2026-11-27): the summons that bring each side's field Pokémon out, for any field size (the Triple Battle
 * challenge's three per side; plan docs/더블_트리플_챌린지_계획_20261126.md, stage B). The same blocks used to be copied
 * for two slots in EncounterPhase, TitlePhase, GameOverPhase, MysteryEncounterBattlePhase and the classic final boss's
 * second phase; these helpers queue exactly the phases those blocks queued in single and double battles, and one more
 * slot in a triple battle. A player with fewer able Pokémon than slots fights with what they have (the user: "a player
 * with fewer able Pokémon than 3 fights with what they have").
 * @module
 */

import { globalScene } from "#app/global-scene";

/** How {@linkcode queuePlayerCheckSwitches} decides which slots are asked "switch?" */
export type CheckSwitchRule =
  /** Every slot, only when more Pokémon can fight than the field holds (a new wave, continuing a run) */
  | "spare"
  /** Slot 0 always, a later slot when that many can fight (retrying a wave after a game over) */
  | "retry";

/**
 * Queues (push) the `SummonPhase`s that send out a reloaded session's field Pokémon (`SummonPhase(i, true, true)`):
 * slot 0, and each later slot of the field the party has an able Pokémon for. Used when continuing a run (TitlePhase)
 * and retrying a wave (GameOverPhase).
 */
export function queueLoadedPlayerSummons(): void {
  const { phaseManager, currentBattle } = globalScene;
  const availableCount = globalScene.getPokemonAllowedInBattle().length;
  const fieldSize = currentBattle.getBattlerCount();
  for (let i = 0; i < fieldSize; i++) {
    if (i === 0 || (currentBattle.double && availableCount > i)) {
      phaseManager.pushNew("SummonPhase", i, true, true);
    }
  }
}

/**
 * Queues (push) the summons of a new wave's player field: slot 0 when it is not out yet; in a double / triple battle
 * the position step (`ToggleDoublePositionPhase(true)`) and each later slot the party has an able Pokémon for; in a
 * single battle the return of a second Pokémon still out from a double battle and the step to the centre.
 * @param beforeReturn - Run right before the second Pokémon's return is queued (a Mystery Encounter ends Commander)
 */
export function queueNewWavePlayerSummons(beforeReturn?: () => void): void {
  const { phaseManager, currentBattle } = globalScene;
  const availablePartyMembers = globalScene.getPokemonAllowedInBattle();

  if (!availablePartyMembers[0].isOnField()) {
    phaseManager.pushNew("SummonPhase", 0);
  }

  if (currentBattle.double) {
    if (availablePartyMembers.length > 1) {
      phaseManager.pushNew("ToggleDoublePositionPhase", true);
      const fieldSize = currentBattle.getBattlerCount();
      for (let i = 1; i < fieldSize && i < availablePartyMembers.length; i++) {
        if (!availablePartyMembers[i].isOnField()) {
          phaseManager.pushNew("SummonPhase", i);
        }
      }
    }
  } else {
    if (availablePartyMembers.length > 1 && availablePartyMembers[1].isOnField()) {
      beforeReturn?.();
      phaseManager.pushNew("ReturnPhase", 1);
    }
    phaseManager.pushNew("ToggleDoublePositionPhase", false);
  }
}

/**
 * Queues (push) the "switch?" prompts (`CheckSwitchPhase`) of the player's field slots.
 * @param rule - See {@linkcode CheckSwitchRule}
 */
export function queuePlayerCheckSwitches(rule: CheckSwitchRule): void {
  const { phaseManager, currentBattle } = globalScene;
  const availableCount = globalScene.getPokemonAllowedInBattle().length;
  const fieldSize = currentBattle.getBattlerCount();
  const double = currentBattle.double;

  if (rule === "spare") {
    if (availableCount > fieldSize) {
      for (let i = 0; i < fieldSize; i++) {
        phaseManager.pushNew("CheckSwitchPhase", i, double);
      }
    }
    return;
  }

  phaseManager.pushNew("CheckSwitchPhase", 0, double);
  for (let i = 1; i < fieldSize; i++) {
    if (double && availableCount > i) {
      phaseManager.pushNew("CheckSwitchPhase", i, double);
    }
  }
}

/**
 * Queues (unshift, in slot order) the `SummonPhase`s that send out the enemy's field (a trainer's, or a Mystery
 * Encounter's wild Pokémon): slot 0, and each later slot the enemy party has a Pokémon that has not fainted for.
 */
export function queueEnemyFieldSummons(): void {
  const { phaseManager, currentBattle } = globalScene;
  const availableCount = globalScene.getEnemyParty().filter(p => !p.isFainted()).length;
  const fieldSize = currentBattle.getBattlerCount();
  phaseManager.unshiftNew("SummonPhase", 0, false);
  for (let i = 1; i < fieldSize; i++) {
    if (currentBattle.double && availableCount > i) {
      phaseManager.unshiftNew("SummonPhase", i, false);
    }
  }
}
