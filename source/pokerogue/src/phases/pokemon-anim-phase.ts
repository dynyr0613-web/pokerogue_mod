import { audioManager } from "#app/global-audio-manager";
import { globalScene } from "#app/global-scene";
import { SubstituteTag } from "#data/battler-tags";
import { PokemonAnimType } from "#enums/pokemon-anim-type";
import { SpeciesId } from "#enums/species-id";
import { placeOverDoll, placeSubstituteDoll, placeUnderInTriple, sortFieldDepth } from "#field/battle-slot-layout";
import type { Pokemon } from "#field/pokemon";
import { BattlePhase } from "#phases/battle-phase";
import Phaser from "phaser";

export class PokemonAnimPhase extends BattlePhase {
  public readonly phaseName = "PokemonAnimPhase";
  /** The type of animation to play in this phase */
  protected key: PokemonAnimType;
  /** The Pokemon to which this animation applies */
  protected pokemon: Pokemon;
  /** Any other field sprites affected by this animation */
  protected fieldAssets: Phaser.GameObjects.Sprite[];

  constructor(key: PokemonAnimType, pokemon: Pokemon, fieldAssets: Phaser.GameObjects.Sprite[] = []) {
    super();

    this.key = key;
    this.pokemon = pokemon;
    this.fieldAssets = fieldAssets;
  }

  start(): void {
    super.start();

    switch (this.key) {
      case PokemonAnimType.SUBSTITUTE_ADD:
        this.doSubstituteAddAnim();
        break;
      case PokemonAnimType.SUBSTITUTE_PRE_MOVE:
        this.doSubstitutePreMoveAnim();
        break;
      case PokemonAnimType.SUBSTITUTE_POST_MOVE:
        this.doSubstitutePostMoveAnim();
        break;
      case PokemonAnimType.SUBSTITUTE_REMOVE:
        this.doSubstituteRemoveAnim();
        break;
      case PokemonAnimType.COMMANDER_APPLY:
        this.doCommanderApplyAnim();
        break;
      case PokemonAnimType.COMMANDER_REMOVE:
        this.doCommanderRemoveAnim();
        break;
      default:
        this.end();
    }
  }

  private doSubstituteAddAnim(): void {
    const substitute = this.pokemon.getTag(SubstituteTag);
    if (substitute == null) {
      this.end();
      return;
    }

    const getSprite = () => {
      const sprite = globalScene.addFieldSprite(
        this.pokemon.x + this.pokemon.getSprite().x,
        this.pokemon.y + this.pokemon.getSprite().y,
        `pkmn${this.pokemon.isPlayer() ? "__back" : ""}__sub`,
      );
      sprite.setOrigin(0.5, 1);
      globalScene.field.add(sprite);
      return sprite;
    };

    const [subSprite, subTintSprite] = [getSprite(), getSprite()];
    // Local fork (2026-11-27 night): at the size its Pokémon is drawn (P5's 0.75 for the player's side; as before elsewhere)
    const subScale = this.pokemon.getFieldSpriteScale() * (this.pokemon.isPlayer() ? 0.5 : 1);

    subSprite //
      .setVisible(false)
      .setScale(subScale);
    subTintSprite //
      .setTint(0xffffff)
      .setTintMode(Phaser.TintModes.FILL)
      .setScale(0.01);

    // Local fork (2026-11-27), QA fix: in a triple battle the doll goes right beside its Pokémon (under the player's,
    // over the enemy's) and the Pokémon keeps its slot's place in the draw order; single and double battles as before
    if (!placeSubstituteDoll(this.pokemon, [subSprite, subTintSprite]) && this.pokemon.isPlayer()) {
      globalScene.field.bringToTop(this.pokemon);
    }

    audioManager.playSound("PRSFX- Transform");

    globalScene.tweens.add({
      targets: this.pokemon,
      duration: 500,
      x: this.pokemon.x + this.pokemon.getSubstituteOffset()[0],
      y: this.pokemon.y + this.pokemon.getSubstituteOffset()[1],
      alpha: 0.5,
      ease: "Sine.easeIn",
    });

    globalScene.tweens.add({
      targets: subTintSprite,
      delay: 250,
      scale: subScale,
      ease: "Cubic.easeInOut",
      duration: 500,
      onComplete: () => {
        subSprite.setVisible(true);
        globalScene.tweens.add({
          targets: subTintSprite,
          delay: 250,
          alpha: 0,
          ease: "Cubic.easeOut",
          duration: 1000,
          onComplete: () => {
            subTintSprite.destroy();
            substitute.sprite = subSprite;
            this.end();
          },
        });
      },
    });
  }

  private doSubstitutePreMoveAnim(): void {
    if (this.fieldAssets.length !== 1) {
      this.end();
      return;
    }

    const subSprite = this.fieldAssets[0];
    if (subSprite === undefined) {
      this.end();
      return;
    }

    globalScene.tweens.add({
      targets: subSprite,
      alpha: 0,
      ease: "Sine.easeInOut",
      duration: 500,
    });

    globalScene.tweens.add({
      targets: this.pokemon,
      x: subSprite.x,
      y: subSprite.y,
      alpha: 1,
      ease: "Sine.easeInOut",
      delay: 250,
      duration: 500,
      onComplete: () => this.end(),
    });
  }

  private doSubstitutePostMoveAnim(): void {
    if (this.fieldAssets.length !== 1) {
      this.end();
      return;
    }

    const subSprite = this.fieldAssets[0];
    if (subSprite === undefined) {
      this.end();
      return;
    }

    globalScene.tweens.add({
      targets: this.pokemon,
      x: subSprite.x + this.pokemon.getSubstituteOffset()[0],
      y: subSprite.y + this.pokemon.getSubstituteOffset()[1],
      alpha: 0.5,
      ease: "Sine.easeInOut",
      duration: 500,
    });

    globalScene.tweens.add({
      targets: subSprite,
      alpha: 1,
      ease: "Sine.easeInOut",
      delay: 250,
      duration: 500,
      onComplete: () => this.end(),
    });
  }

  private doSubstituteRemoveAnim(): void {
    if (this.fieldAssets.length !== 1) {
      this.end();
      return;
    }

    const subSprite = this.fieldAssets[0];
    if (subSprite === undefined) {
      this.end();
      return;
    }

    const getSprite = () => {
      const sprite = globalScene.addFieldSprite(
        subSprite.x,
        subSprite.y,
        `pkmn${this.pokemon.isPlayer() ? "__back" : ""}__sub`,
      );
      sprite.setOrigin(0.5, 1);
      globalScene.field.add(sprite);
      return sprite;
    };

    const subTintSprite = getSprite();
    // Local fork (2026-11-27), QA fix: a triple battle's flash goes right above the doll, not over the whole field
    placeOverDoll(subSprite, [subTintSprite]);
    const subScale = this.pokemon.getFieldSpriteScale() * (this.pokemon.isPlayer() ? 0.5 : 1); // Local fork (11-27 night)
    subTintSprite //
      .setAlpha(0)
      .setTint(0xffffff)
      .setTintMode(Phaser.TintModes.FILL)
      .setScale(subScale);

    globalScene.tweens.add({
      targets: subTintSprite,
      alpha: 1,
      ease: "Sine.easeInOut",
      duration: 500,
      onComplete: () => {
        subSprite.destroy();
        const flashTimer = globalScene.time.addEvent({
          delay: 100,
          repeat: 7,
          startAt: 200,
          callback: () => {
            audioManager.playSound("PRSFX- Substitute2.wav");

            subTintSprite.setVisible(flashTimer.repeatCount % 2 === 0);
            if (!flashTimer.repeatCount) {
              globalScene.tweens.add({
                targets: subTintSprite,
                scale: 0.01,
                ease: "Sine.cubicEaseIn",
                duration: 500,
              });

              globalScene.tweens.add({
                targets: this.pokemon,
                x: this.pokemon.x - this.pokemon.getSubstituteOffset()[0],
                y: this.pokemon.y - this.pokemon.getSubstituteOffset()[1],
                alpha: 1,
                ease: "Sine.easeInOut",
                delay: 250,
                duration: 500,
                onComplete: () => {
                  subTintSprite.destroy();
                  this.end();
                },
              });
            }
          },
        });
      },
    });
  }

  private doCommanderApplyAnim(): void {
    if (!globalScene.currentBattle?.double) {
      this.end();
      return;
    }
    // Local fork (2026-11-27): the Dondozo this Tatsugiri commands, in any ally slot (its COMMANDED tag is added right
    // after this phase is queued); a free Dondozo ally otherwise. A double battle's one ally, as before
    const dondozo =
      this.pokemon.getCommandedDondozo()
      ?? this.pokemon.getFieldAllies().find(p => p.species?.speciesId === SpeciesId.DONDOZO);

    if (dondozo?.species?.speciesId !== SpeciesId.DONDOZO) {
      this.end();
      return;
    }

    const tatsugiriX = this.pokemon.x + this.pokemon.getSprite().x;
    const tatsugiriY = this.pokemon.y + this.pokemon.getSprite().y;

    const getSourceSprite = () => {
      const sprite = globalScene.addPokemonSprite(
        this.pokemon,
        tatsugiriX,
        tatsugiriY,
        this.pokemon.getSprite().texture,
        this.pokemon.getSprite()!.frame.name,
        true,
      );
      ["spriteColors", "fusionSpriteColors"].forEach(k =>
        sprite.setRenderNodeData(
          globalScene.spriteSubmitter,
          k,
          // Local fork (2026-11-28), review fix: the source sprite's render data (`renderNodeData`, as battle-anims.ts reads
          // it); `setRenderNodeData[...]` read a property of the setter function, which threw and stopped the battle
          this.pokemon.getSprite().renderNodeData[globalScene.spriteSubmitter.name][k],
        ),
      );
      sprite
        .setRenderNodeData(globalScene.spriteSubmitter, "spriteKey", this.pokemon.getBattleSpriteKey())
        .setRenderNodeData(globalScene.spriteSubmitter, "shiny", this.pokemon.shiny)
        .setRenderNodeData(globalScene.spriteSubmitter, "variant", this.pokemon.variant)
        .setRenderNodeData(globalScene.spriteSubmitter, "ignoreFieldPos", true)
        .setOrigin(0.5, 1);
      this.pokemon.getSprite().on("animationupdate", (_anim, frame) => sprite.setFrame(frame.textureFrame));
      globalScene.field.add(sprite);
      return sprite;
    };

    const sourceSprite = getSourceSprite();
    // Local fork (2026-11-27 night): the Commander sprites at their side's drawn size (P5's 0.75 for the player's side
    // of a triple battle with only player giants; 1 everywhere else, so the sizes are as before)
    const tatsugiriSize = this.pokemon.getFieldDisplayScale();
    sourceSprite.setScale(tatsugiriSize);

    this.pokemon.setVisible(false);

    const sourceFpOffset = this.pokemon.getFieldPositionOffset();
    const dondozoFpOffset = dondozo.getFieldPositionOffset();

    audioManager.playSound("se/pb_throw");

    globalScene.tweens.add({
      targets: sourceSprite,
      duration: 375,
      scale: 0.5 * tatsugiriSize,
      x: {
        value: tatsugiriX + (dondozoFpOffset[0] - sourceFpOffset[0]) / 2,
        ease: "Linear",
      },
      y: {
        value: (this.pokemon.isPlayer() ? 100 : 65) + sourceFpOffset[1],
        ease: "Sine.easeOut",
      },
      onComplete: () => {
        // Local fork (2026-11-27 evening), D3 QA fix: in a triple battle the Tatsugiri goes under its Dondozo instead of
        // the Dondozo going over everyone (which broke the slot order and put an enemy Dondozo over the player's side)
        if (!placeUnderInTriple(dondozo, [sourceSprite])) {
          globalScene.field.bringToTop(dondozo);
        }
        globalScene.tweens.add({
          targets: sourceSprite,
          duration: 375,
          scale: 0.01,
          x: { value: dondozo.x, ease: "Linear" },
          y: { value: dondozo.y + dondozo.height / 2, ease: "Sine.easeIn" },
          onComplete: () => {
            sourceSprite.destroy();
            audioManager.playSound("battle_anims/PRSFX- Liquidation1.wav");
            globalScene.tweens.add({
              targets: dondozo,
              duration: 250,
              ease: "Sine.easeInOut",
              scale: 0.85 * dondozo.getFieldDisplayScale(),
              yoyo: true,
              onComplete: () => {
                sortFieldDepth(); // Local fork (2026-11-27 evening): the triple field's slot order (nothing elsewhere)
                this.end();
              },
            });
          },
        });
      },
    });
  }

  /**
   * Local fork (2026-11-27): the Tatsugiri that comes out of this Dondozo (its COMMANDED tag is already gone). In a
   * double battle the one ally, as before; in a triple battle (the Triple Battle challenge) the hidden ally with
   * Commander, else any active ally with Commander.
   */
  private getCommanderRemoveTatsugiri(): Pokemon | undefined {
    const allies = this.pokemon.getFieldAllies();
    if (allies.length <= 1) {
      return allies[0];
    }
    const commanders = allies.filter(p => p.isActive(true) && p.hasAbilityWithAttr("CommanderAbAttr"));
    return commanders.find(p => !p.visible) ?? commanders[0];
  }

  private doCommanderRemoveAnim(): void {
    // Note: unlike the other Commander animation, this is played through the
    // Dondozo instead of the Tatsugiri.
    const tatsugiri = this.getCommanderRemoveTatsugiri();
    if (tatsugiri == null) {
      console.warn("Aborting COMMANDER_REMOVE anim: Tatsugiri is undefined");
      this.end();
      return;
    }

    const tatsuSprite = globalScene.addPokemonSprite(
      tatsugiri,
      this.pokemon.x + this.pokemon.getSprite().x,
      this.pokemon.y + this.pokemon.getSprite().y + this.pokemon.height / 2,
      tatsugiri.getSprite().texture,
      tatsugiri.getSprite().frame.name,
      true,
    );
    ["spriteColors", "fusionSpriteColors"].forEach(
      k =>
        (tatsuSprite.renderNodeData[globalScene.spriteSubmitter.name][k] =
          tatsugiri.getSprite().renderNodeData[globalScene.spriteSubmitter.name][k]),
    );
    tatsuSprite
      .setRenderNodeData(globalScene.spriteSubmitter, "spriteKey", tatsugiri.getBattleSpriteKey())
      .setRenderNodeData(globalScene.spriteSubmitter, "shiny", tatsugiri.shiny)
      .setRenderNodeData(globalScene.spriteSubmitter, "variant", tatsugiri.variant)
      .setRenderNodeData(globalScene.spriteSubmitter, "ignoreFieldPos", true);
    this.pokemon.getSprite().on("animationupdate", (_anim, frame) => tatsuSprite.setFrame(frame.textureFrame));

    tatsuSprite.setOrigin(0.5, 1);
    tatsuSprite.setScale(0.01);

    globalScene.field.add(tatsuSprite);
    // Local fork (2026-11-27 evening), D3 QA fix: in a triple battle the Tatsugiri comes out from under its Dondozo, which
    // keeps its slot's place in the draw order (single and double battles bring the Dondozo to the top, as before)
    if (!placeUnderInTriple(this.pokemon, [tatsuSprite])) {
      globalScene.field.bringToTop(this.pokemon);
    }
    tatsuSprite.setVisible(true);

    globalScene.tweens.add({
      targets: this.pokemon,
      duration: 250,
      ease: "Sine.easeInOut",
      scale: 1.15 * this.pokemon.getFieldDisplayScale(), // Local fork (2026-11-27 night): P5's 0.75 (1 elsewhere)
      yoyo: true,
      onComplete: () => {
        audioManager.playSound("battle_anims/PRSFX- Liquidation4.wav");
        globalScene.tweens.add({
          targets: tatsuSprite,
          duration: 500,
          scale: tatsugiri.getFieldDisplayScale(), // Local fork (2026-11-27 night): P5's 0.75 (1 elsewhere)
          x: { value: tatsugiri.x + tatsugiri.getSprite().x, ease: "Linear" },
          y: {
            value: tatsugiri.y + tatsugiri.getSprite().y,
            ease: "Sine.easeIn",
          },
          onComplete: () => {
            tatsugiri.setVisible(true);
            tatsuSprite.destroy();
            sortFieldDepth(); // Local fork (2026-11-27 evening): the triple field's slot order (nothing elsewhere)
            this.end();
          },
        });
      },
    });
  }
}
