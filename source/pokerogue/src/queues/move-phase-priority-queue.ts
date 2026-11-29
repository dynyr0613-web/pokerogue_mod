import { globalScene } from "#app/global-scene";
import type { BattlerIndex } from "#enums/battler-index";
import type { MovePhaseTimingModifier } from "#enums/move-phase-timing-modifier";
import type { MovePriorityInBracket } from "#enums/move-priority-in-bracket";
import type { Pokemon } from "#field/pokemon";
import type { MovePhase } from "#phases/move-phase";
import { DynamicPhasePriorityQueue } from "#queues/pokemon-phase-priority-queue";
import type { PhaseConditionFunc } from "#types/phase-types";

/** A priority queue responsible for the ordering of {@linkcode MovePhase}s */
export class MovePhasePriorityQueue extends DynamicPhasePriorityQueue<MovePhase> {
  private lastTurnOrder: Pokemon[] = [];

  protected override reorder(): void {
    super.reorder();
    this.sortPostSpeed();
  }

  /**
   * Sort queued {@linkcode MovePhase}s after speed order has been applied. \
   * Checks for timing modifiers (Quash/etc), innate move priority and
   * priority modifiers (Quick Claw/etc) in that order.
   */
  private sortPostSpeed(): void {
    this.queue.sort((a, b) => {
      if (b.timingModifier !== a.timingModifier) {
        return b.timingModifier - a.timingModifier;
      }

      const aPriority = getPriorityForMP(a);
      const bPriority = getPriorityForMP(b);
      if (aPriority !== bPriority) {
        return bPriority - aPriority;
      }
      return getPriorityModifiersForMP(b) - getPriorityModifiersForMP(a);
    });
  }

  public cancelMove(condition: PhaseConditionFunc<"MovePhase">): void {
    this.queue.find(condition)?.cancel();
  }

  public setTimingModifier(condition: PhaseConditionFunc<"MovePhase">, modifier: MovePhaseTimingModifier): void {
    const phase = this.queue.find(condition);
    if (phase != null) {
      phase.timingModifier = modifier;
    }
  }

  /**
   * Move the single-target moves the removed Pokémon's opponents still have queued onto another Pokémon of its side.
   * Local fork (2026-11-27): each queued move gets its own target from the one retarget rule
   * ({@linkcode Pokemon.getRetargetFor}): in a double battle that is the removed Pokémon's one ally when active (the
   * `allyPokemon` the callers pass, with no RNG draw), as before; in a triple battle (the Triple Battle challenge) either
   * of the two others that are still active.
   * @param removedPokemon - The Pokémon that fainted or left the field
   * @param _allyPokemon - The removed Pokémon's `getAlly()` (kept for the callers; the retarget rule finds the allies)
   */
  public redirectMoves(removedPokemon: Pokemon, _allyPokemon: Pokemon): void {
    // failsafe: if not a double battle just return
    if (!globalScene.currentBattle.double) {
      return;
    }

    const removedIndex = removedPokemon.getBattlerIndex();
    for (const targetingMovePhase of this.queue) {
      if (
        targetingMovePhase.targets.length !== 1
        || targetingMovePhase.targets[0] !== removedIndex
        || !targetingMovePhase.pokemon.isOpponent(removedPokemon)
      ) {
        continue;
      }
      const newTarget = removedPokemon.getRetargetFor(targetingMovePhase.pokemon);
      if (newTarget != null) {
        targetingMovePhase.targets[0] = newTarget.getBattlerIndex();
      }
    }
  }

  /**
   * Local fork (2026-11-28), stage E review fix: point the queued moves that target battler slot `from` at slot `to`
   * instead (a move that already targets `to` as well is left as it is). The Triple Battle challenge's lone survivor
   * changes battler slots mid-turn (it moves into party slot 0); the moves still queued against its old slot would
   * otherwise aim at the fainted Pokémon now standing there.
   * @param from - The battler slot the moved Pokémon left
   * @param to - The battler slot it now stands in
   */
  public remapTargets(from: BattlerIndex, to: BattlerIndex): void {
    for (const movePhase of this.queue) {
      const targets = movePhase.targets;
      const i = targets.indexOf(from);
      if (i !== -1 && !targets.includes(to)) {
        targets[i] = to;
      }
    }
  }

  public override pop(): MovePhase | undefined {
    this.reorder();
    const phase = this.queue.shift();
    if (phase) {
      this.lastTurnOrder.push(phase.pokemon);
    }
    return phase;
  }

  public getTurnOrder(): Pokemon[] {
    return this.lastTurnOrder;
  }

  public clearTurnOrder(): void {
    this.lastTurnOrder = [];
  }

  public override clear(): void {
    this.lastTurnOrder = [];
    super.clear();
  }
}

/**
 * Helper function to retrieve the priority modifier for a given move phase.
 * @param mp - The `MovePhase` to check
 * @returns The phase's priority modifier
 */
function getPriorityModifiersForMP(mp: MovePhase): MovePriorityInBracket {
  const move = mp.move.getMove();
  return move.getPriorityModifier(mp.pokemon, true);
}

/**
 * Helper function to retrieve the priority for a given move phase.
 * @param mp - The `MovePhase` to check
 * @returns The phase's priority
 */
function getPriorityForMP(mp: MovePhase): number {
  const move = mp.move.getMove();
  // Local fork (2026-11-20): S1 move styles. The queued phase's own style (강공 -1 / 속공 +1), not the one of a move
  // use of the same Pokémon that may be in flight
  return move.getPriority(mp.pokemon, true, mp.moveStyle);
}
