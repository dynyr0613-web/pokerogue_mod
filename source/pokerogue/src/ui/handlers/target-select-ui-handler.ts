import { globalScene } from "#app/global-scene";
import { SubstituteTag } from "#data/battler-tags";
import { BattlerIndex } from "#enums/battler-index";
import { Button } from "#enums/buttons";
import type { MoveId } from "#enums/move-id";
// Local fork (2026-11-27 evening): the target columns of the giant layouts
import { emptySlotColumn, type TripleSlot, targetColumnOf } from "#field/battle-slot-layout";
import type { Pokemon } from "#field/pokemon";
import type { ModifierBar } from "#modifiers/modifier";
import { getSlotMove } from "#moves/move-transform"; // Local fork (2026-11-16): Z / Max moves
import { getMoveTargets } from "#moves/move-utils";
import type { TargetSelectCallback } from "#types/ui-types";
import { UiHandler } from "#ui/ui-handler";
import { fixedInt } from "#utils/common";
import { fieldIndexOf, isEnemyBattlerIndex, isPlayerBattlerIndex } from "#utils/pokemon-utils";

/**
 * Local fork (2026-11-27): whether the battle runs three Pokémon per side (the Triple Battle challenge); the target
 * cursor's up / down only change there, single and double battles keep their moves
 */
function isTripleTargetField(): boolean {
  return globalScene.currentBattle?.getBattlerCount() === 3;
}

/**
 * Local fork (2026-11-27): the column of a battler slot for the triple battle's up / down: in the plain triple the x
 * offset of the Pokémon's spot (`Pokemon.getFieldPositionOffset`, so a lone Pokémon moved to the centre counts as the
 * middle), or for an empty slot the spot of its field index (left, centre, right). In a giant layout (P5 / D3, 11-27
 * night) the slot itself: the feet tables and G-Max corrections move the two sides' spots apart unevenly, so by x up
 * from P2 went to E1 and E3 could not be reached (battle-slot-layout.ts `targetColumnOf`).
 * @param index - The battler slot
 */
export function getTargetColumnX(index: BattlerIndex | number): number {
  const pokemon = globalScene.getField()[index];
  if (pokemon != null) {
    return targetColumnOf(pokemon);
  }
  return emptySlotColumn(fieldIndexOf(index) as TripleSlot, isPlayerBattlerIndex(index));
}

export class TargetSelectUiHandler extends UiHandler {
  private fieldIndex: number;
  private move: MoveId;
  private targetSelectCallback: TargetSelectCallback;
  /**
   * The target each of the player's field slots chose last (index = field index). Local fork (2026-11-27): one per slot,
   * three in a triple battle (it was `cursor0` / `cursor1` for `PLAYER` / `PLAYER_2`).
   */
  private readonly lastCursors: (number | undefined)[] = [];

  private isMultipleTargets = false;
  private targets: BattlerIndex[];
  private targetsHighlighted: Pokemon[];
  private targetFlashTween: Phaser.Tweens.Tween | null;
  private enemyModifiers: ModifierBar;
  private targetBattleInfoMoveTween: Phaser.Tweens.Tween[] = [];

  constructor() {
    super();

    this.cursor = -1;
  }

  setup(): void {}

  show(
    args: [fieldIndex: number, moveId: MoveId, callback: TargetSelectCallback, defaultTargets?: BattlerIndex[]],
  ): boolean {
    if (args.length < 3) {
      return false;
    }

    super.show(args);

    [this.fieldIndex, this.move, this.targetSelectCallback] = args;
    const user = globalScene.getPlayerField()[this.fieldIndex];

    // Local fork (2026-11-16): Z / Max moves. `this.move` is the slot's original id; a converted slot targets as its
    // derived move does (Earthquake made Max Quake picks one target)
    const moveTargets = getMoveTargets(user, getSlotMove(user, this.move));
    this.targets = moveTargets.targets;
    this.isMultipleTargets = moveTargets.multiple;

    if (this.targets.length === 0) {
      return false;
    }

    this.enemyModifiers = globalScene.getModifierBar(true);

    // If default targets are specified, use them instead
    // TODO: This logic should emphatically _not_ be done inside a UI handler
    const defaultTargets = args[3];
    if (defaultTargets && defaultTargets.length > 0 && this.targets.includes(defaultTargets[0])) {
      this.setCursor(defaultTargets[0]);
      return true;
    }

    // Local fork (2026-11-27): any of the player's field slots (three in a triple battle)
    if (isPlayerBattlerIndex(this.fieldIndex)) {
      this.resetCursor(this.lastCursors[this.fieldIndex] as number, user);
    }
    return true;
  }

  /**
   * Determines what value to assign the main cursor based on the previous turn's target or the user's status
   * @param cursorN the cursor associated with the user's field index
   * @param user the Pokemon using the move
   */
  resetCursor(cursorN: number, user: Pokemon): void {
    if (
      cursorN != null
      // Local fork (2026-11-27): any of the player's slots is an ally (three in a triple battle)
      && (isPlayerBattlerIndex(cursorN) || user.summonData.waveTurnCount === 1)
    ) {
      // Reset cursor on the first turn of a fight or if an ally was targeted last turn
      cursorN = -1;
    }
    this.setCursor(this.targets.includes(cursorN) ? cursorN : this.targets[0]);
  }

  processInput(button: Button): boolean {
    const ui = this.getUi();

    let success = false;

    if (button === Button.ACTION || button === Button.CANCEL) {
      const targetIndexes: BattlerIndex[] = this.isMultipleTargets ? this.targets : [this.cursor];
      this.targetSelectCallback(button === Button.ACTION ? targetIndexes : []);
      success = true;
      // Local fork (2026-11-27): remembered per field slot (three in a triple battle)
      if (isPlayerBattlerIndex(this.fieldIndex)) {
        this.lastCursors[this.fieldIndex] = this.cursor;
      }
    } else if (this.isMultipleTargets) {
      success = false;
    } else {
      switch (button) {
        // Local fork (2026-11-27): in a triple battle up / down go to the target on the other side that stands nearest
        // to the cursor's column (getFacingTarget); single and double battles keep the first target of that side
        case Button.UP:
          if (isTripleTargetField()) {
            const next = this.cursor < BattlerIndex.ENEMY ? this.getFacingTarget(true) : undefined;
            if (next != null) {
              success = this.setCursor(next);
            }
            break;
          }
          if (this.cursor < BattlerIndex.ENEMY && this.targets.findIndex(t => t >= BattlerIndex.ENEMY) > -1) {
            success = this.setCursor(this.targets.find(t => t >= BattlerIndex.ENEMY)!); // TODO: is the bang correct here?
          }
          break;
        case Button.DOWN:
          if (isTripleTargetField()) {
            const next = this.cursor >= BattlerIndex.ENEMY ? this.getFacingTarget(false) : undefined;
            if (next != null) {
              success = this.setCursor(next);
            }
            break;
          }
          if (this.cursor >= BattlerIndex.ENEMY && this.targets.findIndex(t => t < BattlerIndex.ENEMY) > -1) {
            success = this.setCursor(this.targets.find(t => t < BattlerIndex.ENEMY)!); // TODO: is the bang correct here?
          }
          break;
        // Local fork (2026-11-27): the nearest target on the same side with a lower / higher field index (BattlerIndex
        // was renumbered: ENEMY = 3, so `% 2` no longer tells the slot); in a double battle that is the other slot, as
        // before; in a triple battle one step left / right on that side, past a slot that is not a target (field index
        // order is the screen's left-to-right order on both sides)
        case Button.LEFT: {
          const next = this.getSideNeighbour(-1);
          if (next != null) {
            success = this.setCursor(next);
          }
          break;
        }
        case Button.RIGHT: {
          const next = this.getSideNeighbour(1);
          if (next != null) {
            success = this.setCursor(next);
          }
          break;
        }
      }
    }

    if (success) {
      ui.playSelect();
    }

    return success;
  }

  /**
   * Local fork (2026-11-27): the target on the cursor's side whose field index is the nearest one below (`step` -1) or
   * above (`step` 1) the cursor's, `undefined` when there is none
   */
  private getSideNeighbour(step: -1 | 1): BattlerIndex | undefined {
    const onEnemySide = isEnemyBattlerIndex(this.cursor);
    const cursorField = fieldIndexOf(this.cursor);
    let best: BattlerIndex | undefined;
    for (const t of this.targets) {
      if (isEnemyBattlerIndex(t) !== onEnemySide) {
        continue;
      }
      const distance = (fieldIndexOf(t) - cursorField) * step;
      if (distance > 0 && (best == null || distance < (fieldIndexOf(best) - cursorField) * step)) {
        best = t;
      }
    }
    return best;
  }

  /**
   * Local fork (2026-11-27): triple battles (the Triple Battle challenge; plan docs/더블_트리플_챌린지_계획_20261126.md,
   * survey "survey:triple-ui": "UP/DOWN goes to the other side's target with the nearest screen x"). The target on the
   * enemy side (`toEnemySide`) or the player side whose column is nearest to the cursor's, `undefined` when that side
   * has no target. The column is the spot's x offset from its side's centre (`getTargetColumnX`): the two sides stand
   * apart on screen (every player Pokémon left of every enemy), so the raw screen x would always pick the same
   * Pokémon; by column, left faces left, centre centre and right right, and a lone Pokémon moved to the centre faces
   * the middle. A tie goes to the lower field index.
   * @param toEnemySide - Whether to look on the enemy side (up) or the player side (down)
   */
  private getFacingTarget(toEnemySide: boolean): BattlerIndex | undefined {
    const fromX = getTargetColumnX(this.cursor);
    let best: BattlerIndex | undefined;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const t of this.targets) {
      if (isEnemyBattlerIndex(t) !== toEnemySide) {
        continue;
      }
      const distance = Math.abs(getTargetColumnX(t) - fromX);
      if (
        distance < bestDistance
        || (distance === bestDistance && best != null && fieldIndexOf(t) < fieldIndexOf(best))
      ) {
        best = t;
        bestDistance = distance;
      }
    }
    return best;
  }

  setCursor(cursor: number): boolean {
    const singleTarget = globalScene.getField()[cursor];
    const multipleTargets = this.targets.map(index => globalScene.getField()[index]);

    this.targetsHighlighted = this.isMultipleTargets ? multipleTargets : [singleTarget];

    const ret = super.setCursor(cursor);

    if (this.targetFlashTween) {
      this.targetFlashTween.stop();
      for (const pokemon of multipleTargets) {
        pokemon.setAlpha(pokemon.getTag(SubstituteTag) ? 0.5 : 1);
        this.highlightItems(pokemon.id, 1);
      }
    }

    this.targetFlashTween = globalScene.tweens.add({
      targets: this.targetsHighlighted,
      key: { start: 1, to: 0.25 },
      loop: -1,
      loopDelay: 150,
      duration: fixedInt(450),
      ease: "Sine.easeInOut",
      yoyo: true,
      onUpdate: t => {
        for (const target of this.targetsHighlighted) {
          target.setAlpha(t.getValue() ?? 1);
          this.highlightItems(target.id, t.getValue() ?? 1);
        }
      },
    });

    if (this.targetBattleInfoMoveTween.length > 0) {
      this.targetBattleInfoMoveTween.filter(t => t !== undefined).forEach(tween => tween.stop());
      for (const pokemon of multipleTargets) {
        pokemon.getBattleInfo().resetY();
      }
    }

    const targetsBattleInfo = this.targetsHighlighted.map(target => target.getBattleInfo());

    targetsBattleInfo.map(info => {
      // Local fork (2026-11-27), review fix: a triple battle's strip changes its y and base y while it bobs (the stats
      // key opens and closes it), so its bob reads the base y on every frame instead of the one it started from
      if (info.getTripleSlot() != null) {
        this.targetBattleInfoMoveTween.push(
          globalScene.tweens.addCounter({
            from: 0,
            to: 1,
            loop: -1,
            duration: fixedInt(250),
            ease: "Linear",
            yoyo: true,
            onUpdate: t => {
              info.y = info.getBaseY() + (t.getValue() ?? 0);
            },
          }),
        );
        return;
      }
      this.targetBattleInfoMoveTween.push(
        globalScene.tweens.add({
          targets: [info],
          y: { start: info.getBaseY(), to: info.getBaseY() + 1 },
          loop: -1,
          duration: fixedInt(250),
          ease: "Linear",
          yoyo: true,
        }),
      );
    });
    return ret;
  }

  eraseCursor() {
    if (this.targetFlashTween) {
      this.targetFlashTween.stop();
      this.targetFlashTween = null;
    }

    for (const pokemon of this.targetsHighlighted) {
      pokemon.setAlpha(pokemon.getTag(SubstituteTag) ? 0.5 : 1);
      this.highlightItems(pokemon.id, 1);
    }

    if (this.targetBattleInfoMoveTween.length > 0) {
      this.targetBattleInfoMoveTween.filter(t => t !== undefined).forEach(tween => tween.stop());
      this.targetBattleInfoMoveTween = [];
    }
    for (const pokemon of this.targetsHighlighted) {
      pokemon.getBattleInfo().resetY();
    }
  }

  private highlightItems(targetId: number, val: number): void {
    const targetItems = this.enemyModifiers.getAll("name", targetId.toString());
    for (const item of targetItems as Phaser.GameObjects.Container[]) {
      item.setAlpha(val);
    }
  }

  clear() {
    super.clear();
    this.eraseCursor();
  }
}
