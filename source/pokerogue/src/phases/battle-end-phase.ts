import { applyAbAttrs } from "#abilities/apply-ab-attrs";
import { globalScene } from "#app/global-scene";
import { runLeavesClearRecords } from "#data/session-editor-flags"; // Local fork (2026-11-22)
import { BattlerTagType } from "#enums/battler-tag-type";
import { LapsingPersistentModifier, LapsingPokemonHeldItemModifier } from "#modifiers/modifier";
import { revertHeldItemMoveChanges } from "#moves/held-item-moves"; // Local fork (2026-11-20): held-item moves
import { BattlePhase } from "#phases/battle-phase";
import { isEndlessFinalWave } from "#trainers/endless-final-trainer";
import i18next from "i18next";

export class BattleEndPhase extends BattlePhase {
  public readonly phaseName = "BattleEndPhase";

  /** Whether the player is considered to have won the battle. */
  public isVictory: boolean;

  constructor(isVictory: boolean) {
    super();

    this.isVictory = isVictory;
  }

  public override start(): void {
    super.start();

    const { currentBattle, gameData, gameMode, phaseManager } = globalScene;
    const { enemyFaints, successfulRun, trainer, waveIndex } = currentBattle;
    const { gameStats } = gameData;
    const { isEndless } = gameMode;

    // cull any extra `BattleEnd` phases from the queue.
    this.isVictory ||= phaseManager.hasPhaseOfType("BattleEndPhase", (phase: BattleEndPhase) => phase.isVictory);
    phaseManager.removeAllPhasesOfType("BattleEndPhase");

    // Local fork (2026-11-20): held-item moves (1.2.0 D5; the user: "도구 변경은 전투 후 되돌아옴"). Items Trick /
    // Switcheroo moved and items the player's Pokémon threw with Fling go back to their holders, before the enemies'
    // items are cleared below (held-item-moves.ts)
    if (revertHeldItemMoveChanges()) {
      phaseManager.queueMessage(i18next.t("moveTriggers:heldItemsReturned"));
    }

    gameStats.battles++;
    // Local fork (2026-11-22): not the Endless record of a run the Session Editor saved (session-editor-flags.ts)
    if (isEndless && waveIndex + 1 > gameStats.highestEndlessWave && runLeavesClearRecords()) {
      gameStats.highestEndlessWave = waveIndex + 1;
    }

    if (this.isVictory) {
      currentBattle.addBattleScore();

      if (trainer) {
        gameStats.trainersDefeated++;
      }
    }

    // Endless graceful end
    // Local fork (2026-11-13): the final wave is a trainer battle (endless-final-trainer.ts); its defeat (text, victory
    // line and music, money and voucher rewards: TrainerVictoryPhase) now plays before the run ends. Clearing the queue
    // used to drop the TrainerVictoryPhase that VictoryPhase had queued after this phase.
    if (isEndlessFinalWave(gameMode, waveIndex)) {
      phaseManager.clearPhaseQueue();
      phaseManager.unshiftNew("GameOverPhase", true);
      if (this.isVictory && trainer) {
        phaseManager.unshiftNew("TrainerVictoryPhase");
      }
    }

    /*
    Required for Pickup to function correctly due to `BattleScene#canTransferHeldItemModifier`,
    because that method returns `false` if all of the following is true:
    - the last item in a stack would be taken
    - the item has a pokemon source
    - the item no longer exists in the list of items attached to `BattleScene`

    By setting the `pokemonId` field to `-1`, the id won't resolve to a pokemon,
    making the item no longer have a pokemon source, allowing `canTransferHeldItemModifier` to return `true`.
    */
    // TODO: this probably isn't relevant post-item rework, double check after merging
    for (const item of currentBattle.postBattleLoot) {
      item.pokemonId = -1;
    }

    for (const pokemon of globalScene.getPokemonAllowedInBattle()) {
      applyAbAttrs("PostBattleAbAttr", { pokemon, victory: this.isVictory });
    }

    // Local fork (2026-11-09): a Choice item's move lock ends with the battle, though battler tags of a Pokémon that
    // stays on the field otherwise carry over to the next wave (Gorilla Tactics' lock does)
    for (const pokemon of globalScene.getPlayerParty()) {
      pokemon.removeTag(BattlerTagType.CHOICE_LOCK);
    }

    if (currentBattle.moneyScattered) {
      currentBattle.pickUpScatteredMoney();
    }

    globalScene.clearEnemyHeldItemModifiers();
    for (const p of globalScene.getEnemyParty()) {
      try {
        p.destroy();
      } catch {
        console.warn("Unable to destroy stale pokemon object in BattleEndPhase:", p);
      }
    }

    const lapsingModifiers = globalScene.findModifiers(
      m => m instanceof LapsingPersistentModifier || m instanceof LapsingPokemonHeldItemModifier,
    ) as (LapsingPersistentModifier | LapsingPokemonHeldItemModifier)[];
    for (const m of lapsingModifiers) {
      const args: any[] = [];
      if (m instanceof LapsingPokemonHeldItemModifier) {
        args.push(globalScene.getPokemonById(m.pokemonId));
      }
      if (!m.lapse(...args)) {
        globalScene.removeModifier(m);
      }
    }

    globalScene.updateModifiers();
    if (!this.isVictory && !phaseManager.hasPhaseOfType("SelectModifierPhase") && !successfulRun) {
      if (enemyFaints > 0) {
        phaseManager.unshiftNew("SelectModifierPhase");
      } else {
        phaseManager.unshiftNew("SelectModifierPhase", 0, undefined, { fillRemaining: false, rerollMultiplier: -1 });
      }
    }
    this.end();
  }
}
