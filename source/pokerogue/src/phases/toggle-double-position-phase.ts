import { globalScene } from "#app/global-scene";
import { fieldPositionFor } from "#data/battle-format";
import type { BattlerIndex } from "#enums/battler-index";
import { FieldPosition } from "#enums/field-position";
import type { PlayerPokemon } from "#field/pokemon";
import { BattlePhase } from "#phases/battle-phase";

/**
 * Moves the player's Pokémon on the field to the spots of the battle's field size.
 *
 * Local fork (2026-11-27): also the compaction step of a triple battle (the Triple Battle challenge): the user's rule
 * "한쪽이 1마리만 남으면 가운데로 모음(더블과 같은 방식). 2마리 남으면 자리 유지". In a triple battle the lone survivor
 * of the player's side (no other Pokémon able to fight) moves to the centre and into party slot 0, as a double battle
 * does; otherwise each Pokémon on the field stands at its slot's triple spot (two left keep their slots). Single and
 * double battles run exactly the code they always did.
 */
export class ToggleDoublePositionPhase extends BattlePhase {
  public readonly phaseName = "ToggleDoublePositionPhase";
  private double: boolean;

  constructor(double: boolean) {
    super();

    this.double = double;
  }

  start() {
    super.start();

    if (this.double && globalScene.currentBattle.getBattlerCount() >= 3) {
      this.compactTripleField();
      return;
    }

    const playerPokemon = globalScene.getPlayerField().find(p => p.isActive(true));
    if (playerPokemon) {
      playerPokemon
        .setFieldPosition(
          this.double && globalScene.getPokemonAllowedInBattle().length > 1 ? FieldPosition.LEFT : FieldPosition.CENTER,
          500,
        )
        .then(() => {
          if (playerPokemon.getFieldIndex() === 1) {
            const party = globalScene.getPlayerParty();
            party[1] = party[0];
            party[0] = playerPokemon;
          }
          this.end();
        });
    } else {
      this.end();
    }
  }

  /**
   * Local fork (2026-11-27): the triple battle's step. A lone survivor (the only Pokémon of the player's able to fight)
   * slides to the centre and swaps party slots with slot 0, so it fights as the "first" Pokémon like a double battle's
   * lone survivor; with two or three able, each one on the field slides to its own slot's spot.
   */
  private compactTripleField(): void {
    const active = globalScene.getPlayerField().filter(p => p.isActive(true));
    const availableCount = globalScene.getPokemonAllowedInBattle().length;
    if (active.length === 0) {
      this.end();
      return;
    }

    if (active.length === 1 && availableCount <= 1) {
      const survivor = active[0];
      // Local fork (2026-11-27), review fix: another of the player's Pokémon that fainted this turn may still be on the
      // field with its FaintPhase waiting (two faint in one turn: a FaintPhase unshifts this step before the other's
      // FaintPhase runs). FaintPhase holds a battler slot, not a Pokémon, so moving the survivor into slot 0 now would
      // make that FaintPhase find the survivor there and skip the whole faint. Nothing moves yet: the waiting
      // FaintPhase queues this step again once that Pokémon is down (the same "one legal, none in reserve" check).
      if (globalScene.getPlayerField().some(p => p !== survivor && p.isOnField() && p.isFainted())) {
        this.end();
        return;
      }
      survivor.setFieldPosition(FieldPosition.CENTER, 500).then(() => {
        swapIntoFirstSlot(survivor);
        this.end();
      });
      return;
    }

    const fieldSize = globalScene.currentBattle.getBattlerCount();
    Promise.all(
      active.map(p => p.setFieldPosition(fieldPositionFor(p.getFieldIndex(), fieldSize, availableCount), 500)),
    ).then(() => this.end());
  }
}

/**
 * Local fork (2026-11-27): swaps a player Pokémon on the field into party slot 0 (and the Pokémon there into its slot),
 * as a double battle's lone survivor does; nothing when it already is in slot 0
 */
function swapIntoFirstSlot(pokemon: PlayerPokemon): void {
  const fieldIndex = pokemon.getFieldIndex();
  if (fieldIndex <= 0) {
    return;
  }
  const oldIndex = pokemon.getBattlerIndex();
  const party = globalScene.getPlayerParty();
  party[fieldIndex] = party[0];
  party[0] = pokemon;
  followSlotSwap(oldIndex, pokemon.getBattlerIndex());
}

/**
 * Local fork (2026-11-28), stage E review fix: what still aims at battler slots this turn follows the lone survivor's
 * swap into party slot 0 (the fainted Pokémon of slot 0 is now in its old slot). The moves still queued (and the moves
 * queued for later turns, a charging or rampaging foe's) that target its old slot target its new one; a move aimed at
 * slot 0 stays there, now on the survivor, as a move aimed at a fainted Pokémon is redirected anyway. Pending Wish /
 * Future Sight tags follow the two Pokémon. Only a triple battle's step calls this; a double battle's lone survivor
 * swaps as it always did.
 * @param from - The survivor's battler slot before the swap
 * @param to - Its battler slot after the swap
 */
function followSlotSwap(from: BattlerIndex, to: BattlerIndex): void {
  if (from === to) {
    return;
  }
  globalScene.phaseManager.dynamicQueueManager.remapMoveTargets(from, to);
  for (const pokemon of globalScene.getField(true)) {
    for (const queued of pokemon.getMoveQueue()) {
      const i = queued.targets.indexOf(from);
      if (i !== -1 && !queued.targets.includes(to)) {
        queued.targets[i] = to;
      }
    }
  }
  globalScene.arena.positionalTagManager.swapTargets(from, to);
}
