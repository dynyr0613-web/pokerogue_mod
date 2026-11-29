import { audioManager } from "#app/global-audio-manager";
import { globalScene } from "#app/global-scene";
import { getPokemonNameWithAffix } from "#app/messages";
import { fieldPositionFor } from "#data/battle-format"; // Local fork (2026-11-27)
import { getPokeballTintColor } from "#data/pokeball";
import { FieldPosition } from "#enums/field-position";
import { sortFieldDepth, withGiantLayoutHeld } from "#field/battle-slot-layout"; // Local fork (2026-11-27, 11-28)
import type { Pokemon } from "#field/pokemon";
import { BattlePhase } from "#phases/battle-phase";
import { playTween } from "#utils/anim-utils";
import i18next from "i18next";

const REPOSITION_SLIDE_DURATION = 500;

/**
 * If the player reorders Pokémon in the party during the reward select phase,
 * the Pokémon on the field will not correspond to the first one or two Pokémon
 * in the party. This phase recalls and sends out Pokémon, or moves them in a
 * different position on the field, to account for the new order.
 *
 * Reordering is only necessary when the arena state carries over into the next battle
 * (i.e. a wild battle in the same biome). If that is not the case, all Pokémon on the field
 * are recalled, and the phase ends.
 */
export class PartyReorderSwitchPhase extends BattlePhase {
  public readonly phaseName = "PartyReorderSwitchPhase";
  /** Whether every Pokémon on the field should be recalled, rather than reordered */
  private readonly recallAll: boolean;

  /**
   * @param recallAll - Whether every Pokémon on the field should be recalled, rather than reordered.
   * Should be `true` whenever the arena state is reset for the new battle (trainer battles,
   * Mystery Encounters, new biomes, etc.)
   */
  constructor(recallAll: boolean) {
    super();
    this.recallAll = recallAll;
  }

  public override async start(): Promise<void> {
    super.start();

    const party = globalScene.getPlayerParty();
    const isDouble = globalScene.currentBattle.double;
    const battlerCount = globalScene.currentBattle.getBattlerCount();
    // Only fill the second slot if there is a second Pokémon able to battle; otherwise,
    // SummonPhase would fail to find a replacement for it and trigger a game over
    const availableCount = globalScene.getPokemonAllowedInBattle().length;
    // Local fork (2026-11-27), review fix: a triple battle (the Triple Battle challenge) wants its three field slots as
    // they are, an empty (fainted) slot included: a survivor in slot 2 must not be recalled because slot 1 fainted (the
    // user: "with 2 left they keep their spots"); see queueTripleSlotSummons. Single and double battles as before.
    let desiredCount = isDouble && availableCount > 1 ? 2 : 1;
    if (battlerCount >= 3) {
      desiredCount = battlerCount;
    }
    const desiredField = party.slice(0, desiredCount);

    if (desiredField.length === 0) {
      this.end();
      return;
    }

    // No Pokemon on the field; EncounterPhase will queue the initial SummonPhase(s).
    if (!party.some(pokemon => pokemon.isOnField())) {
      // Local fork (2026-11-28), review fix: a triple battle's giant layout left on with nobody of the player's on the
      // field (every one of them down in the last turn) does not outlive a new trainer, biome or encounter either: the
      // plain triple at zoom 1 before the next trainer speaks, as after a recall (below). Nothing in the plain layout.
      if (this.recallAll && globalScene.tripleFieldLayout.mode !== "plain") {
        await globalScene.leaveTripleWideField([]);
      }
      this.end();
      return;
    }

    if (this.recallAll) {
      const displacedPokemon = party.filter(pokemon => pokemon.isOnField());
      // Local fork (2026-11-27 evening), D3 QA fix: a triple battle's giant layout (P5 / D3) does not outlive the recall:
      // the empty field goes back to the plain triple at once (zoom 1, the player's size and platform as normal; 11-27
      // night: not the recalled giant's old 0.75 / 0.7, which drew the next trainer small and off its spot while it
      // spoke), so the new trainer and the new biome's foes come in exactly as in a plain triple; the layout comes back
      // when a giant is sent out. Nothing happens in the plain layout, as in every single and double battle.
      // 11-28 review fix: the layout held through the recall (nobody grows back to the plain size just to be recalled)
      await withGiantLayoutHeld(() => this.recallPokemon(displacedPokemon));
      if (globalScene.tripleFieldLayout.mode !== "plain") {
        await globalScene.leaveTripleWideField([]);
      }
      this.end();
      return;
    }

    const leavingPokemon = party.filter(pokemon => pokemon.isOnField() && !desiredField.includes(pokemon));

    if (leavingPokemon.length > 0) {
      await this.recallPokemon(leavingPokemon);
    }

    await this.repositionStayingPokemon(desiredField, isDouble);

    if (battlerCount >= 3) {
      this.queueTripleSlotSummons(desiredField, battlerCount);
    } else {
      desiredField.forEach((pokemon, index) => {
        if (!pokemon.isOnField()) {
          globalScene.phaseManager.unshiftNew("SummonPhase", index);
        }
      });
    }

    this.end();
  }

  /**
   * Local fork (2026-11-27), review fix: the summons of a triple battle's field slots (the Triple Battle challenge). A
   * slot whose Pokémon can fight but is off the field sends it out; a slot whose Pokémon fainted is filled from the
   * reserves (party slots after the field) while any are left, else it stays empty, so the survivors keep their spots
   * (the user: "with 2 left they keep their spots"). SummonPhase replaces a fainted Pokémon with the first one after it
   * that can fight and is off the field, so each queued empty slot takes one reserve in the end.
   * @param desiredField - The party's field slots (`party.slice(0, battlerCount)`)
   * @param battlerCount - The field size (3)
   */
  private queueTripleSlotSummons(desiredField: Pokemon[], battlerCount: number): void {
    // Every Pokémon after the field slots is off the field by now (the ones the reorder moved there were recalled)
    let reservesLeft = globalScene
      .getPlayerParty()
      .filter((pokemon, index) => index >= battlerCount && pokemon.isAllowedInBattle()).length;
    desiredField.forEach((pokemon, index) => {
      if (pokemon.isOnField()) {
        return;
      }
      if (!pokemon.isAllowedInBattle()) {
        if (reservesLeft === 0) {
          return;
        }
        reservesLeft--;
      }
      globalScene.phaseManager.unshiftNew("SummonPhase", index);
    });
  }

  /**
   * Slide every lead that is already on the field but in the wrong slot over to
   * its target field position.
   * @param desiredField - The pokemon that should be on the field, ordered by slot
   * @param isDouble - Whether the current battle is a double battle
   * @returns The slide tween promises that were started
   */
  private async repositionStayingPokemon(desiredField: Pokemon[], isDouble: boolean): Promise<void> {
    const availablePartyMembers = globalScene.getPlayerParty().filter(pokemon => pokemon.isAllowedInBattle()).length;
    const slides: Promise<void>[] = [];

    desiredField.forEach((pokemon, index) => {
      if (!pokemon.isOnField()) {
        return;
      }

      // Local fork (2026-11-27): the spots from the shared layout table (the triple spots in a triple battle)
      let targetPosition: FieldPosition = FieldPosition.CENTER;
      if (isDouble && availablePartyMembers > 1) {
        targetPosition = fieldPositionFor(index, globalScene.currentBattle.getBattlerCount(), availablePartyMembers);
      }

      if (pokemon.fieldPosition !== targetPosition) {
        slides.push(pokemon.setFieldPosition(targetPosition, REPOSITION_SLIDE_DURATION));
        // Ensure that the Pokémon on the right is displayed on top
        if (targetPosition === FieldPosition.RIGHT) {
          globalScene.field.bringToTop(pokemon);
        }
      }
    });
    // Local fork (2026-11-27), stage C: a triple battle sorts the whole field by the new spots (slot 2 on top), which
    // `setFieldPosition` does for each move as well; nothing outside a triple battle
    sortFieldDepth();

    if (slides.length > 0) {
      await Promise.all(slides);
    }
  }

  /**
   * Play the "come back" recall animation for the given pokemon,
   * removing them from the field once the animation completes.
   * @param leavingPokemon - The pokemon to recall
   */
  private async recallPokemon(leavingPokemon: Pokemon[]): Promise<void> {
    for (const pokemon of leavingPokemon) {
      globalScene.ui.showText(i18next.t("battle:playerComeBack", { pokemonName: getPokemonNameWithAffix(pokemon) }));
      audioManager.playSound("se/pb_rel");

      pokemon.hideInfo();
      pokemon.tint(getPokeballTintColor(pokemon.getPokeball(true)), 1, 250, "Sine.easeIn");

      await playTween({ targets: pokemon, duration: 250, ease: "Sine.easeIn", scale: 0.1 });
      pokemon.leaveField(true, false);
      // TODO: replace with generic wait utility function
      await new Promise<void>(resolve => globalScene.time.delayedCall(750, () => resolve()));
    }
  }
}
