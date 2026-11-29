/**
 * Local fork (2026-11-27): move window styles. "클래식": the fight menu as it was in 1.2.0 (the same objects, positions,
 * texts and colours, moved out of `FightUiHandler` unchanged): the 2x2 move names (Type Hints colours) in the message
 * window, the info box on the right (type, category, PP, power, accuracy), the arrow cursor (the Tera cursor for a
 * Tera command), and the move info overlay (the description) while the info key is held (with the setting "기술 정보
 * 카드" on, the card shows instead: `FightUiHandler`).
 */

import { globalScene } from "#app/global-scene";
import { PokemonType } from "#enums/pokemon-type";
import { TextStyle } from "#enums/text-style";
import { MoveInfoOverlay } from "#ui/move-info-overlay";
import type { MoveView } from "#ui/move-window/move-view";
import type {
  MoveDetailOverride,
  MoveWindowCreateContext,
  MoveWindowOpenState,
  MoveWindowRenderer,
} from "#ui/move-window/move-window-renderer";
import { addTextObject, getTextColor } from "#ui/text";
import { fixedInt, getLocalizedSpriteKey } from "#utils/common";
import i18next from "i18next";

/** The name of the classic window's move list container (tests find the move names in it: `FightUiHandler.MOVES_CONTAINER_NAME`) */
export const FIGHT_MOVES_CONTAINER_NAME = "moves";

export class DefaultMoveWindowRenderer implements MoveWindowRenderer {
  public readonly styleId = "classic" as const;

  /** Where the objects go: the UI root, as in 1.2.0 (the classic look is made with the fight menu, at UI setup) */
  private root: Phaser.GameObjects.Container;
  public movesContainer: Phaser.GameObjects.Container;
  public moveInfoContainer: Phaser.GameObjects.Container;
  public typeIcon: Phaser.GameObjects.Sprite;
  public ppLabel: Phaser.GameObjects.Text;
  public ppText: Phaser.GameObjects.Text;
  public powerLabel: Phaser.GameObjects.Text;
  public powerText: Phaser.GameObjects.Text;
  public accuracyLabel: Phaser.GameObjects.Text;
  public accuracyText: Phaser.GameObjects.Text;
  public cursorObj: Phaser.GameObjects.Image | null = null;
  public moveCategoryIcon: Phaser.GameObjects.Sprite;
  public moveInfoOverlay: MoveInfoOverlay;
  /** Whether the current opening is for a Tera command (the cursor's look) */
  private tera = false;

  /** Set the visibility of the objects in the move info container */
  private setInfoVis(visibility: boolean): void {
    this.moveInfoContainer.iterate((o: Phaser.GameObjects.Components.Visible) => o.setVisible(visibility));
  }

  create(context: MoveWindowCreateContext): void {
    this.root = context.ui;
    const { width } = globalScene.scaledCanvas;

    this.movesContainer = globalScene.add.container(18, -38.7).setName(FIGHT_MOVES_CONTAINER_NAME);
    this.root.add(this.movesContainer);

    this.moveInfoContainer = globalScene.add.container(1, 0).setName("move-info");
    this.root.add(this.moveInfoContainer);

    this.typeIcon = globalScene.add
      .sprite(width - 57, -36, getLocalizedSpriteKey("types"), "unknown")
      .setVisible(false);

    this.moveCategoryIcon = globalScene.add.sprite(width - 25, -36, "categories", "physical").setVisible(false);

    this.ppLabel = addTextObject(width - 70, -26, "PP", TextStyle.MOVE_INFO_CONTENT)
      .setOrigin(0.0, 0.5)
      .setVisible(false)
      .setText(i18next.t("fightUiHandler:pp"));

    this.ppText = addTextObject(width - 12, -26, "--/--", TextStyle.MOVE_INFO_CONTENT)
      .setOrigin(1, 0.5)
      .setVisible(false);

    this.powerLabel = addTextObject(width - 70, -18, "POWER", TextStyle.MOVE_INFO_CONTENT)
      .setOrigin(0.0, 0.5)
      .setVisible(false)
      .setText(i18next.t("fightUiHandler:power"));

    this.powerText = addTextObject(width - 12, -18, "---", TextStyle.MOVE_INFO_CONTENT)
      .setOrigin(1, 0.5)
      .setVisible(false);

    this.accuracyLabel = addTextObject(width - 70, -10, "ACC", TextStyle.MOVE_INFO_CONTENT)
      .setOrigin(0.0, 0.5)
      .setVisible(false)
      .setText(i18next.t("fightUiHandler:accuracy"));

    this.accuracyText = addTextObject(width - 12, -10, "---", TextStyle.MOVE_INFO_CONTENT)
      .setOrigin(1, 0.5)
      .setVisible(false);

    this.moveInfoContainer.add([
      this.typeIcon,
      this.moveCategoryIcon,
      this.ppLabel,
      this.ppText,
      this.powerLabel,
      this.powerText,
      this.accuracyLabel,
      this.accuracyText,
    ]);

    // prepare move overlay
    this.moveInfoOverlay = new MoveInfoOverlay({
      delayVisibility: true,
      onSide: true,
      right: true,
      x: 0,
      y: -MoveInfoOverlay.getHeight(true),
      width: width + 4,
      hideEffectBox: true,
      hideBg: true,
    });
    this.root.add(this.moveInfoOverlay);
    // register the overlay to receive toggle events (the handler registers itself right after, as before)
    globalScene.addInfoToggle(this.moveInfoOverlay);
  }

  open(state: MoveWindowOpenState): void {
    this.tera = state.tera;
    state.messageHandler.movesWindowContainer.setVisible(true);
  }

  setMoves(moves: readonly MoveView[]): void {
    for (const view of moves) {
      const moveIndex = view.index;
      const moveText = addTextObject(
        moveIndex % 2 === 0 ? 0 : 114,
        moveIndex < 2 ? 0 : 16,
        "-",
        TextStyle.WINDOW,
      ).setName("text-empty-move");

      if (view.hasMove) {
        moveText
          .setText(view.name)
          .setName(view.name)
          .setColor(view.hintColor ?? moveText.style.color);
      }

      this.movesContainer.add(moveText);
    }
  }

  setCursor(cursor: number, view: MoveView): void {
    this.moveInfoOverlay.clear();
    this.setMoveInfo(view);

    if (!this.cursorObj) {
      this.cursorObj = globalScene.add.image(0, 0, this.tera ? "cursor_tera" : "cursor");
      this.cursorObj.setScale(this.tera ? 0.7 : 1);
      this.root.add(this.cursorObj);
    }

    this.cursorObj.setPosition(13 + (cursor % 2 === 1 ? 114 : 0), -31 + (cursor >= 2 ? 15 : 0));
  }

  /** Populate the info box and the move info overlay with `view`'s move (hidden for an empty slot) */
  private setMoveInfo(view: MoveView): void {
    this.setInfoVis(view.hasMove);
    if (!view.hasMove || view.move == null) {
      return;
    }

    this.typeIcon.setTexture(getLocalizedSpriteKey("types"), view.typeKey).setScale(0.8);
    this.moveCategoryIcon.setTexture("categories", view.categoryKey).setScale(1.0);

    this.ppText.setText(view.ppText);
    this.powerText.setText(view.powerText);
    this.accuracyText.setText(view.accuracyText);

    // Changes the text color and shadow according to the share of PP left
    this.ppText.setColor(getTextColor(view.ppStyle, false)).setShadowColor(getTextColor(view.ppStyle, true));
    this.moveInfoOverlay.show(view.move);
  }

  setDetail(view: MoveView, override: MoveDetailOverride): void {
    if (override.type != null) {
      this.typeIcon.setTexture(getLocalizedSpriteKey("types"), PokemonType[override.type].toLowerCase());
    }
    const power = override.power ?? view.power;
    this.powerText.setText(power >= 0 ? `${power}` : "---");
  }

  /**
   * Adjust the visibility of move names and the cursor icon when the info overlay is toggled
   * @param visible - The visibility of the info overlay; the move names and cursor's visibility will be set to the opposite
   */
  toggleInfo(visible: boolean): void {
    // The info overlay will already fade in, so we should hide the move name text and cursor immediately
    // rather than adjusting alpha via a tween.
    if (visible) {
      this.movesContainer.setVisible(false).setAlpha(0);
      this.cursorObj?.setVisible(false).setAlpha(0);
      return;
    }
    globalScene.tweens.add({
      targets: [this.movesContainer, this.cursorObj],
      duration: fixedInt(125),
      ease: "Sine.easeInOut",
      alpha: 1,
    });
    this.movesContainer.setVisible(true);
    this.cursorObj?.setVisible(true);
  }

  close(): void {
    this.movesContainer.removeAll(true);
    this.setInfoVis(false);
    this.moveInfoOverlay.clear();
    this.eraseCursor();
  }

  destroy(): void {
    this.eraseCursor();
    this.movesContainer?.destroy();
    this.moveInfoContainer?.destroy();
    this.moveInfoOverlay?.destroy();
  }

  private eraseCursor(): void {
    if (this.cursorObj) {
      this.cursorObj.destroy();
    }
    this.cursorObj = null;
  }
}
