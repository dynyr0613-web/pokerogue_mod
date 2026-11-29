import { audioManager } from "#app/global-audio-manager";
import { globalScene } from "#app/global-scene";
import { encounterSlideDistance, showParkedArena } from "#field/battle-slot-layout"; // Local fork (2026-11-27 evening)
import { EncounterPhase } from "#phases/encounter-phase";

/**
 * The phase between defeating an encounter and starting another wild wave.
 * Handles generating, loading and preparing for it.
 */
export class NextEncounterPhase extends EncounterPhase {
  public readonly phaseName = "NextEncounterPhase";

  protected override doEncounter(): void {
    audioManager.playBgm(undefined, true);

    // Reset all player transient wave data/intel before starting a new wild encounter.
    // We exclusively reset wave data here as wild waves are considered one continuous "battle"
    // for lack of an arena transition.
    for (const pokemon of globalScene.getPlayerParty()) {
      if (pokemon) {
        pokemon.resetWaveData();
      }
    }

    globalScene.arenaNextEnemy.setBiome(globalScene.arena.biomeId);
    globalScene.arenaNextEnemy.setVisible(true);

    const enemyField = globalScene.getEnemyField();
    const moveTargets: any[] = [
      globalScene.arenaEnemy,
      globalScene.arenaNextEnemy,
      globalScene.currentBattle.trainer,
      enemyField,
      globalScene.lastEnemyTrainer,
    ];
    const lastEncounterVisuals = globalScene.lastMysteryEncounter?.introVisuals;
    if (lastEncounterVisuals) {
      moveTargets.push(lastEncounterVisuals);
    }
    const nextEncounterVisuals = globalScene.currentBattle.mysteryEncounter?.introVisuals;
    if (nextEncounterVisuals) {
      const enterFromRight = nextEncounterVisuals.enterFromRight;
      if (enterFromRight) {
        nextEncounterVisuals.x += 500;
        globalScene.tweens.add({
          targets: nextEncounterVisuals,
          x: "-=200",
          duration: 2000,
        });
      } else {
        moveTargets.push(nextEncounterVisuals);
      }
    }

    // Local fork (2026-11-27 evening), D3 QA fix: in a triple battle's wide layout (a player's big sprite stays on the
    // field) the new foes, their platform and a new trainer start further left and everything slides further, so they
    // come in from off screen as at zoom 1 (the 300 px were 180 on screen at 0.6: the foes appeared at x 0 / 56 / 112);
    // anywhere else the usual 300 px from the usual places
    showParkedArena();
    const incoming: ({ x: number } | null | undefined)[] = [
      globalScene.arenaNextEnemy,
      globalScene.currentBattle.trainer,
      ...enemyField,
    ];
    if (nextEncounterVisuals && !nextEncounterVisuals.enterFromRight) {
      incoming.push(nextEncounterVisuals);
    }
    const slide = encounterSlideDistance(incoming);

    globalScene.tweens.add({
      targets: moveTargets.flat(),
      x: `+=${slide}`,
      duration: 2000,
      onComplete: () => {
        globalScene.arenaEnemy.setBiome(globalScene.arena.biomeId);
        globalScene.arenaEnemy.setX(globalScene.arenaNextEnemy.x);
        globalScene.arenaEnemy.setAlpha(1);
        globalScene.arenaNextEnemy.setX(globalScene.arenaNextEnemy.x - 300);
        globalScene.arenaNextEnemy.setVisible(false);
        if (globalScene.lastEnemyTrainer) {
          globalScene.lastEnemyTrainer.destroy();
        }
        if (lastEncounterVisuals) {
          globalScene.field.remove(lastEncounterVisuals, true);
          globalScene.lastMysteryEncounter!.introVisuals = undefined;
        }

        if (globalScene.currentBattle.isClassicFinalBoss) {
          this.displayFinalBossDialogue();
        } else {
          this.doEncounterCommon();
        }
      },
    });
  }

  /** Do nothing (since this is simply the next wave in the same biome). */
  protected override trySetWeatherIfNewBiome(): void {}

  /** Do nothing (since this is simply the next wave in the same biome). */
  protected override trySetTerrainIfNewBiome(): void {}
}
