import { globalScene } from "#app/global-scene";
import { Phase } from "#app/phase";
import { TrainerSlot } from "#enums/trainer-slot";
// Local fork (2026-11-28), review fix: the trainer shown in a triple battle's D3 layout
import {
  placeTrainerForWideShow,
  restoreTrainerAfterWideShow,
  wideTrainerSlideFactor,
} from "#field/battle-slot-layout";

export abstract class BattlePhase extends Phase {
  showEnemyTrainer(trainerSlot: TrainerSlot = TrainerSlot.NONE): void {
    if (!globalScene.currentBattle.trainer) {
      console.warn("Enemy trainer is missing!");
      return;
    }
    const sprites = globalScene.currentBattle.trainer.getSprites();
    const tintSprites = globalScene.currentBattle.trainer.getTintSprites();
    for (let i = 0; i < sprites.length; i++) {
      const visible = !trainerSlot || !i === (trainerSlot === TrainerSlot.TRAINER) || sprites.length < 2;
      [sprites[i], tintSprites[i]].forEach(sprite => {
        if (visible) {
          sprite.x = trainerSlot || sprites.length < 2 ? 0 : i ? 16 : -16;
        }
        sprite.setVisible(visible);
        sprite.clearTint();
      });
    }
    // Local fork (2026-11-28), review fix: in a triple battle's D3 layout the trainer comes in where it does on a plain
    // triple field on screen (its slide that much longer through the 0.6 zoom), drawn 0.6x like the field (the user's
    // pick, 11-28); 1 anywhere else
    const slide = 16 * placeTrainerForWideShow(globalScene.currentBattle.trainer);
    globalScene.tweens.add({
      targets: globalScene.currentBattle.trainer,
      x: `-=${slide}`,
      y: `+=${slide}`,
      alpha: 1,
      ease: "Sine.easeInOut",
      duration: 750,
    });
  }

  hideEnemyTrainer(): void {
    // Local fork (2026-11-28), review fix: a trainer shown on the D3 field slides back as far on screen and then goes
    // back to its own hidden pose and size (QA fix: also one shown in a triple battle's other layouts, its slide changed
    // with the zoom if the field zoomed while it was out); single and double battles as before
    const trainer = globalScene.currentBattle.trainer;
    const slide = 16 * wideTrainerSlideFactor(trainer);
    globalScene.tweens.add({
      targets: trainer,
      x: `+=${slide}`,
      y: `-=${slide}`,
      alpha: 0,
      ease: "Sine.easeInOut",
      duration: 750,
      onComplete: () => restoreTrainerAfterWideShow(trainer),
    });
  }
}
