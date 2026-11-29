import { applyAbAttrs } from "#abilities/apply-ab-attrs";
import { audioManager } from "#app/global-audio-manager";
import { globalScene } from "#app/global-scene";
import { settings } from "#app/global-settings-manager";
import { getPokemonNameWithAffix } from "#app/messages";
import { fieldPositionFor, trainerSlotOfField } from "#data/battle-format"; // Local fork (2026-11-27)
import { SpeciesFormChangeActiveTrigger } from "#data/form-change-triggers";
import { getPokeballAtlasKey, getPokeballTintColor } from "#data/pokeball";
import { getTitledName } from "#data/pokemon-marks";
import { BattleType } from "#enums/battle-type";
import { MysteryEncounterMode } from "#enums/mystery-encounter-mode";
// Local fork (2026-11-27; 11-28: pickLayoutForFoeSummon)
import { isTripleBattleField, pickLayoutForFoeSummon, sortFieldDepth } from "#field/battle-slot-layout";
import type { Pokemon } from "#field/pokemon";
import { PartyMemberPokemonPhase } from "#phases/party-member-pokemon-phase";
import i18next from "i18next";

export class SummonPhase extends PartyMemberPokemonPhase {
  // The union type is needed to keep typescript happy as these phases extend from SummonPhase
  public readonly phaseName: "SummonPhase" | "SummonMissingPhase" | "SwitchSummonPhase" | "ReturnPhase" = "SummonPhase";
  private readonly loaded: boolean;

  constructor(fieldIndex: number, player = true, loaded = false) {
    super(fieldIndex, player);

    this.loaded = loaded;
  }

  start() {
    super.start();

    applyAbAttrs("PreSummonAbAttr", { pokemon: this.getPokemon() });
    this.preSummon();
  }

  /**
   * Sends out a Pokemon before the battle begins and shows the appropriate messages
   */
  preSummon(): void {
    const partyMember = this.getPokemon();
    // If the Pokemon about to be sent out is fainted, illegal under a challenge, or no longer in the party for some reason, switch to the first non-fainted legal Pokemon
    if (!partyMember.isAllowedInBattle() || (this.player && !this.getParty().some(p => p.id === partyMember.id))) {
      console.warn(
        "The Pokemon about to be sent out is fainted or illegal under a challenge. Attempting to resolve...",
      );

      // First check if they're somehow still in play, if so remove them.
      if (partyMember.isOnField()) {
        partyMember.leaveField();
      }

      const party = this.getParty();

      // Find the first non-fainted Pokemon index above the current one
      // Local fork (2026-11-27), review fix: in a triple battle (the Triple Battle challenge) one that is not on the
      // field too: a survivor in a later field slot (slot 2 while slot 1 is empty) must not be pulled into this slot and
      // sent out again. Single and double battles as before
      const tripleBattle = globalScene.currentBattle.getBattlerCount() >= 3;
      const legalIndex = party.findIndex(
        (p, i) => i > this.partyMemberIndex && p.isAllowedInBattle() && (!tripleBattle || !p.isOnField()),
      );
      if (legalIndex === -1) {
        console.error("Party Details:\n", party);
        console.error("All available Pokemon were fainted or illegal!");
        globalScene.phaseManager.clearPhaseQueue();
        globalScene.phaseManager.unshiftNew("GameOverPhase");
        this.end();
        return;
      }

      // Swaps the fainted Pokemon and the first non-fainted legal Pokemon in the party
      [party[this.partyMemberIndex], party[legalIndex]] = [party[legalIndex], party[this.partyMemberIndex]];
      console.warn(
        "Swapped %s %O with %s %O",
        getPokemonNameWithAffix(partyMember),
        partyMember,
        getPokemonNameWithAffix(party[0]),
        party[0],
      );
    }

    if (this.player) {
      globalScene.ui.showText(
        i18next.t("battle:playerGo", {
          // Local fork (2026-11-17): with the title its mark gives it (pokemon-marks.ts)
          pokemonName: getTitledName(this.getPokemon(), getPokemonNameWithAffix(this.getPokemon())),
        }),
      );
      if (this.player) {
        globalScene.pbTray.hide();
      }
      globalScene.trainer.setTexture(`trainer_${settings.isPlayerFemale ? "f" : "m"}_back_pb`);
      globalScene.time.delayedCall(562, () => {
        globalScene.trainer.setFrame("2");
        globalScene.time.delayedCall(64, () => {
          globalScene.trainer.setFrame("3");
        });
      });
      globalScene.tweens.add({
        targets: globalScene.trainer,
        x: -36,
        duration: 1000,
        onComplete: () => globalScene.trainer.setVisible(false),
      });
      globalScene.time.delayedCall(750, () => this.summon());
    } else if (
      globalScene.currentBattle.battleType === BattleType.TRAINER
      || globalScene.currentBattle.mysteryEncounter?.encounterMode === MysteryEncounterMode.TRAINER_BATTLE
    ) {
      // Local fork (2026-11-27): the slot's trainer, trainer / partner / trainer in a triple battle (trainerSlotOfField)
      const trainerName = globalScene.currentBattle.trainer?.getName(trainerSlotOfField(this.fieldIndex));
      const pokemonName = this.getPokemon().getNameToRender();
      const message = i18next.t("battle:trainerSendOut", {
        trainerName,
        pokemonName,
      });

      globalScene.pbTrayEnemy.hide();
      globalScene.ui.showText(message, null, () => this.summon());
    } else if (globalScene.currentBattle.isBattleMysteryEncounter()) {
      globalScene.pbTrayEnemy.hide();
      this.summonWild();
    }
  }

  /**
   * Enemy trainer or player trainer will do animations to throw Pokeball and summon a Pokemon to the field.
   */
  summon(): void {
    const pokemon = this.getPokemon();

    const pokeball = globalScene.addFieldSprite(
      this.player ? 36 : 248,
      this.player ? 80 : 44,
      "pb",
      getPokeballAtlasKey(pokemon.getPokeball(true)),
    );
    pokeball.setVisible(false);
    pokeball.setOrigin(0.5, 0.625);
    globalScene.field.add(pokeball);

    // Local fork (2026-11-27): the shared layout table (fieldPositionFor): the same spots as before in single and double
    // battles, the triple spots in a triple battle
    const availablePartyMembers = this.getParty().filter(p => p.isAllowedInBattle()).length;
    pokemon.setFieldPosition(
      fieldPositionFor(this.fieldIndex, globalScene.currentBattle.getBattlerCount(), availablePartyMembers),
    );
    // Local fork (2026-11-28), review fix: a triple battle's foe picks the layout as the ball is thrown, so a zoom into
    // or out of D3 is done before it comes out (the ball flies 650 ms, a zoom takes up to 480): the zoom running while it
    // grew drew a trainer's first foe 0.5x -> 0.96x -> 0.6x. The ball flies to its spot in that layout. Nothing for the
    // player's side, single and double battles.
    if (!this.player) {
      pickLayoutForFoeSummon(pokemon);
    }

    const fpOffset = pokemon.getFieldPositionOffset();

    pokeball.setVisible(true);

    globalScene.tweens.add({
      targets: pokeball,
      duration: 650,
      x: (this.player ? 100 : 236) + fpOffset[0],
    });

    globalScene.tweens.add({
      targets: pokeball,
      duration: 150,
      ease: "Cubic.easeOut",
      y: (this.player ? 70 : 34) + fpOffset[1],
      onComplete: () => {
        globalScene.tweens.add({
          targets: pokeball,
          duration: 500,
          ease: "Cubic.easeIn",
          angle: 1440,
          y: (this.player ? 132 : 86) + fpOffset[1],
          onComplete: () => {
            audioManager.playSound("se/pb_rel");
            pokeball.destroy();
            globalScene.add.existing(pokemon);
            globalScene.field.add(pokemon);
            // Local fork (2026-11-27), stage C: a triple battle sorts the whole field (enemies below players, slot 2 on
            // top within a side); single and double battles keep the one moveBelow
            if (isTripleBattleField()) {
              sortFieldDepth();
            }
            if (!this.player) {
              const playerPokemon = globalScene.getPlayerPokemon() as Pokemon;
              if (playerPokemon?.isOnField() && !isTripleBattleField()) {
                globalScene.field.moveBelow(pokemon, playerPokemon);
              }
              globalScene.currentBattle.seenEnemyPartyMemberIds.add(pokemon.id);
            }
            globalScene.animations.addPokeballOpenParticles(pokemon.x, pokemon.y - 16, pokemon.getPokeball(true));
            globalScene.updateModifiers(this.player);
            globalScene.updateFieldScale();
            pokemon.showInfo();
            pokemon.playAnim();
            pokemon.setVisible(true);
            pokemon.getSprite().setVisible(true);
            // Local fork (2026-11-27 night): times the side's drawn size (P5's 0.75 for the player's side of a triple
            // battle with only player giants; 1 everywhere else, so 0.5 and the sprite scale as before)
            pokemon.setScale(0.5 * pokemon.getFieldDisplayScale());
            pokemon.tint(getPokeballTintColor(pokemon.getPokeball(true)));
            pokemon.untint(250, "Sine.easeIn");
            globalScene.updateFieldScale();
            globalScene.tweens.add({
              targets: pokemon,
              duration: 250,
              ease: "Sine.easeIn",
              scale: pokemon.getFieldSpriteScale(),
              onComplete: () => {
                pokemon.cry(pokemon.getHpRatio() > 0.25 ? undefined : { rate: 0.85 });
                pokemon.getSprite().clearTint();
                pokemon.fieldSetup();
                // necessary to stay transformed during wild waves
                if (pokemon.summonData.speciesForm) {
                  pokemon.loadAssets(false);
                }
                globalScene.time.delayedCall(1000, () => this.end());
              },
            });
          },
        });
      },
    });
  }

  /**
   * Handles tweening and battle setup for a wild Pokemon that appears outside of the normal screen transition.
   * Wild Pokemon will ease and fade in onto the field, then perform standard summon behavior.
   * Currently only used by Mystery Encounters, as all other battle types pre-summon wild pokemon before screen transitions.
   */
  summonWild(): void {
    const pokemon = this.getPokemon();

    // Local fork (2026-11-27): the shared layout table, as in `summon`
    const availablePartyMembers = this.getParty().filter(p => !p.isFainted()).length;
    pokemon.setFieldPosition(
      fieldPositionFor(this.fieldIndex, globalScene.currentBattle.getBattlerCount(), availablePartyMembers),
    );

    globalScene.add.existing(pokemon);
    globalScene.field.add(pokemon);
    // Local fork (2026-11-27), stage C: the triple battle's field order, as in `summon`
    if (isTripleBattleField()) {
      sortFieldDepth();
    }
    if (!this.player) {
      const playerPokemon = globalScene.getPlayerPokemon() as Pokemon;
      if (playerPokemon?.isOnField() && !isTripleBattleField()) {
        globalScene.field.moveBelow(pokemon, playerPokemon);
      }
      globalScene.currentBattle.seenEnemyPartyMemberIds.add(pokemon.id);
    }
    globalScene.updateModifiers(this.player);
    globalScene.updateFieldScale();
    pokemon.showInfo();
    pokemon.playAnim();
    pokemon.setVisible(true);
    pokemon.getSprite().setVisible(true);
    pokemon.setScale(0.75 * pokemon.getFieldDisplayScale()); // Local fork (2026-11-27 night): as in `summon`
    pokemon.tint(getPokeballTintColor(pokemon.pokeball));
    pokemon.untint(250, "Sine.easeIn");
    globalScene.updateFieldScale();
    pokemon.x += 16;
    pokemon.y -= 20;
    pokemon.alpha = 0;

    // Ease pokemon in
    globalScene.tweens.add({
      targets: pokemon,
      x: "-=16",
      y: "+=16",
      alpha: 1,
      duration: 1000,
      ease: "Sine.easeIn",
      scale: pokemon.getFieldSpriteScale(),
      onComplete: () => {
        pokemon.cry(pokemon.getHpRatio() > 0.25 ? undefined : { rate: 0.85 });
        pokemon.getSprite().clearTint();
        pokemon.fieldSetup();
        globalScene.updateFieldScale();
        globalScene.time.delayedCall(1000, () => this.end());
      },
    });
  }

  onEnd(): void {
    // Ensures that the second player Pokémon is always on top, even after
    // a new Pokémon is sent out in the first slot.
    // Local fork (2026-11-27), stage C: in a triple battle the whole field is sorted again instead (slot 2 on top)
    if (isTripleBattleField()) {
      sortFieldDepth();
    } else if (this.player) {
      const playerPokemonOnField = globalScene.getPlayerParty().filter(pkmn => pkmn.isOnField());
      if (playerPokemonOnField.length === 2) {
        globalScene.field.bringToTop(playerPokemonOnField[1]);
      }
    }

    const pokemon = this.getPokemon();

    if (pokemon.isShiny(true)) {
      globalScene.phaseManager.unshiftNew("ShinySparklePhase", pokemon.getBattlerIndex());
    }

    pokemon.resetTurnData();

    if (
      !this.loaded
      || [BattleType.TRAINER, BattleType.MYSTERY_ENCOUNTER].includes(globalScene.currentBattle.battleType)
      || globalScene.currentBattle.waveIndex % 10 === 1
    ) {
      globalScene.triggerPokemonFormChange(pokemon, SpeciesFormChangeActiveTrigger, true);
      this.queuePostSummon();
    }
  }

  queuePostSummon(): void {
    this.getPokemon().turnData.summonedThisTurn = true;
  }

  end() {
    this.onEnd();

    super.end();
  }

  public getFieldIndex(): number {
    return this.fieldIndex;
  }
}
