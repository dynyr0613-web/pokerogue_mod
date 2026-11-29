import { globalScene } from "#app/global-scene";
import { BattlerIndex } from "#enums/battler-index";
import { Command } from "#enums/command";
import { UiMode } from "#enums/ui-mode";
import { getSlotMove } from "#moves/move-transform"; // Local fork (2026-11-16): Z / Max moves
import { PokemonPhase } from "#phases/pokemon-phase";

export class SelectTargetPhase extends PokemonPhase {
  public readonly phaseName = "SelectTargetPhase";

  constructor(fieldIndex: number) {
    super(fieldIndex);
  }

  start() {
    super.start();

    const turnCommand = globalScene.currentBattle.turnCommands[this.fieldIndex];
    const moveId = turnCommand?.move?.move;
    if (!moveId) {
      this.end();
      return;
    }

    // TODO: Move the logic for computing default targets here instead of `target-select-ui-handler`
    const fieldSide = globalScene.getField();

    const user = fieldSide[this.fieldIndex];
    // Local fork (2026-11-16): Z / Max moves. The user's slot's derived move (a converted slot's target is its own);
    // the UI handler is still given the slot's original id and resolves it the same way
    const move = getSlotMove(user, moveId);
    // Local fork (2026-11-27): the first field ally that has not fainted (a triple battle has two; a double battle's one
    // ally, as before)
    const ally = user.getFieldAllies().find(p => !p.isFainted());
    const shouldDefaultToAlly =
      globalScene.currentBattle.double // formatting
      && move.allyTargetDefault
      && ally != null;
    const defaultTargets = shouldDefaultToAlly ? [ally.getBattlerIndex()] : undefined;

    globalScene.ui.setMode(
      UiMode.TARGET_SELECT,
      this.fieldIndex,
      moveId,
      (targets: BattlerIndex[]) => {
        globalScene.ui.setMode(UiMode.MESSAGE);
        // Find any tags blocking this target from being selected
        // TODO: Denest and make less jank

        // TODO: when would this occur?
        // Local fork (2026-11-27), review fix: in a triple battle (the Triple Battle challenge only) any chosen target,
        // `BattlerIndex.PLAYER` (0) included. Single and double battles keep `if (targets[0])`, which skips the check
        // for a move aimed at slot 0 (an upstream quirk: Pollen Puff from slot 1 at a heal-blocked slot 0 is accepted)
        if (
          targets.length > 0
          && (targets[0] !== BattlerIndex.PLAYER || globalScene.currentBattle.getBattlerCount() >= 3)
        ) {
          const restrictingTag = user.getTargetRestrictingTag(moveId, fieldSide[targets[0]]);
          if (restrictingTag) {
            globalScene.phaseManager.queueMessage(restrictingTag.selectionDeniedText(user, moveId));
            targets = [];
          }
        }

        if (targets.length === 0) {
          globalScene.currentBattle.turnCommands[this.fieldIndex] = null;
          globalScene.phaseManager.unshiftNew("CommandPhase", this.fieldIndex);
        } else {
          turnCommand.targets = targets;
        }
        // Local fork (2026-11-27): every earlier slot of the player's field (two in a triple battle)
        if (turnCommand.command === Command.BALL) {
          globalScene.currentBattle.skipPlayerCommandsBefore(this.fieldIndex);
        }
        this.end();
      },
      defaultTargets,
    );
  }
}
