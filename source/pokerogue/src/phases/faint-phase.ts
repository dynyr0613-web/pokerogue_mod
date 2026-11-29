import { applyAbAttrs } from "#abilities/apply-ab-attrs";
import { audioManager } from "#app/global-audio-manager";
import { globalScene } from "#app/global-scene";
import { getPokemonNameWithAffix } from "#app/messages";
import { FRIENDSHIP_LOSS_FROM_FAINT } from "#balance/starters";
import { classicFinalBossDialogue } from "#data/dialogue";
import { SpeciesFormChangeActiveTrigger } from "#data/form-change-triggers";
import { ArenaTagSide } from "#enums/arena-tag-side";
import { BattleType } from "#enums/battle-type";
import type { BattlerIndex } from "#enums/battler-index";
import { BattlerTagLapseType } from "#enums/battler-tag-lapse-type";
import { BattlerTagType } from "#enums/battler-tag-type";
import { HitResult } from "#enums/hit-result";
import type { MoveId } from "#enums/move-id";
import { StatusEffect } from "#enums/status-effect";
import { SwitchType } from "#enums/switch-type";
import { followFieldInGiantLayout } from "#field/battle-slot-layout"; // Local fork (2026-11-27 evening, 11-28)
import type { EnemyPokemon, PlayerPokemon, Pokemon } from "#field/pokemon";
import { PokemonInstantReviveModifier } from "#modifiers/modifier";
import type { Move } from "#moves/move";
import { getRecordedMove } from "#moves/move-transform"; // Local fork (2026-11-16): Z / Max moves
import { PokemonPhase } from "#phases/pokemon-phase";
import { inSpeedOrder } from "#utils/speed-order-generator";
import i18next from "i18next";

/**
 * Local fork (2026-11-20): how long a fainting Illusion holder's true look stays on screen before it faints, in ms at
 * 1x game speed ({@linkcode FaintPhase.revealIllusion})
 */
const ILLUSION_REVEAL_DELAY = 500;

export class FaintPhase extends PokemonPhase {
  public readonly phaseName = "FaintPhase";
  /**
   * Whether or not instant revive should be prevented
   */
  private readonly preventInstantRevive: boolean;

  /**
   * The source Pokemon that dealt fatal damage; only present for faints triggered by a move.
   */
  // TODO: This should be handled by a move in flight object/similar
  private readonly source?: Pokemon | undefined;

  constructor(battlerIndex: BattlerIndex, preventInstantRevive = false, source?: Pokemon) {
    super(battlerIndex);

    this.preventInstantRevive = preventInstantRevive;
    this.source = source;
  }

  public override start(): void {
    super.start();

    const faintPokemon = this.getPokemon();
    // Failsafe: end early if the Pokemon is somehow not fainted at this point
    // (such as if the original faintee switched out via U-Turn/etc before this Phase had a chance to run).
    // TODO: This effectively bypasses the root phase ordering issue at play, and should be removed once force switching moves are fixed to work properly
    if (faintPokemon.hp > 0) {
      this.end();
      return;
    }
    if (this.source) {
      faintPokemon.getTag(BattlerTagType.DESTINY_BOND)?.lapse(this.source, BattlerTagLapseType.CUSTOM);
      faintPokemon.getTag(BattlerTagType.GRUDGE)?.lapse(faintPokemon, BattlerTagLapseType.CUSTOM, this.source);
    }

    // Local fork (2026-11-20): a disguised Illusion (일루전) holder shows its true look before it faints (the user:
    // "일루전 - 사망 전 잠시 변신 해제"). The summon data reset below drops the illusion but kept the ally's sprite, so
    // "<holder> fainted!" came with the ally's picture after poison, weather, recoil or any other damage
    const illusionRevealed = this.revealIllusion(faintPokemon);

    faintPokemon.resetSummonData();

    if (!this.preventInstantRevive) {
      const instantReviveModifier = globalScene.applyModifier(
        PokemonInstantReviveModifier,
        this.player,
        faintPokemon,
      ) as PokemonInstantReviveModifier;

      if (instantReviveModifier) {
        faintPokemon.loseHeldItem(instantReviveModifier);
        globalScene.updateModifiers(this.player);
        this.end();
        return;
      }
    }

    /**
     * In case the current pokemon was just switched in, make sure it is counted as participating in the combat.
     * For EXP_SHARE purposes, if the current pokemon faints as the combat ends and it was the ONLY player pokemon
     * involved in combat, it needs to be counted as a participant so the other party pokemon can get their EXP,
     * so the fainted pokemon has been included.
     */
    for (const pokemon of globalScene.getPlayerField()) {
      if (pokemon?.isActive() || pokemon?.isFainted()) {
        globalScene.currentBattle.addParticipant(pokemon);
      }
    }

    const faint = (): void => {
      if (globalScene.currentBattle.isClassicFinalBoss && !this.player) {
        this.handleFinalBossFaint();
      } else {
        this.doFaint();
      }
    };
    if (illusionRevealed == null) {
      faint();
    } else {
      illusionRevealed.then(faint);
    }
  }

  /**
   * Local fork (2026-11-20): end a fainting Illusion (일루전) holder's illusion so that its true sprite, name and battle
   * info show for a moment before the faint cry and the "<holder> fainted!" message (the user: "일루전 - 사망 전 잠시
   * 변신 해제"). The illusion is not spent: the post-faint reset gives it back for a later entry this battle, as before.
   * @param pokemon - The fainting Pokémon
   * @returns A promise resolved once its true look has loaded and stayed on screen briefly; `undefined` without an
   * illusion up (nothing to wait for)
   */
  private revealIllusion(pokemon: Pokemon): Promise<void> | undefined {
    if (pokemon.summonData.illusion == null) {
      return;
    }
    pokemon.breakIllusion();
    const showBriefly = () =>
      new Promise<void>(resolve => globalScene.time.delayedCall(ILLUSION_REVEAL_DELAY, () => resolve()));
    // The faint goes on even if a sprite failed to load
    return pokemon.loadAssets(false).then(showBriefly, showBriefly);
  }

  private doFaint(): void {
    const pokemon = this.getPokemon();

    // Track total times pokemon have been KO'd for Last Respects/Supreme Overlord
    if (pokemon.isPlayer()) {
      globalScene.arena.playerFaints += 1;
      globalScene.currentBattle.playerFaintsHistory.push({
        pokemon,
        turn: globalScene.currentBattle.turn,
      });
    } else {
      globalScene.currentBattle.enemyFaints += 1;
      globalScene.currentBattle.enemyFaintsHistory.push({
        pokemon,
        turn: globalScene.currentBattle.turn,
      });
    }

    globalScene.phaseManager.queueMessage(
      i18next.t("battle:fainted", {
        pokemonNameWithAffix: getPokemonNameWithAffix(pokemon),
      }),
      null,
      true,
    );
    globalScene.triggerPokemonFormChange(pokemon, SpeciesFormChangeActiveTrigger, true);

    pokemon.resetTera();

    // TODO: this can be simplified by just checking whether lastAttack is defined
    if (pokemon.turnData.attacksReceived?.length > 0) {
      const lastAttack = pokemon.turnData.attacksReceived[0];
      applyAbAttrs("PostFaintAbAttr", {
        pokemon,
        // TODO: We should refactor lastAttack's sourceId to forbid null and just use undefined
        attacker: globalScene.getPokemonById(lastAttack.sourceId) ?? undefined,
        // TODO: improve the way that we provide the move that knocked out the pokemon...
        // Local fork (2026-11-16): Z / Max moves. The move as used (a contact attack made a Max move makes no contact,
        // so Aftermath does not trigger)
        move: getReceivedAttackMove(lastAttack.sourceId, lastAttack.move, lastAttack.derivedMoveId),
      }); // TODO: is this bang correct?
    } else {
      //If killed by indirect damage, apply post-faint abilities without providing a last move
      applyAbAttrs("PostFaintAbAttr", { pokemon });
    }

    for (const p of inSpeedOrder(ArenaTagSide.BOTH)) {
      applyAbAttrs("PostKnockOutAbAttr", { pokemon: p, victim: pokemon });
    }
    if (pokemon.turnData.attacksReceived?.length > 0) {
      const defeatSource = this.source;

      if (defeatSource?.isOnField()) {
        applyAbAttrs("PostVictoryAbAttr", { pokemon: defeatSource });
        // Local fork (2026-11-16): Z / Max moves. The move as used (Fell Stinger made Max Flutterby does not boost)
        const lastAttack = pokemon.turnData.attacksReceived[0];
        const pvmove = getReceivedAttackMove(lastAttack.sourceId, lastAttack.move, lastAttack.derivedMoveId);
        const pvattrs = pvmove.getAttrs("PostVictoryStatStageChangeAttr");
        if (pvattrs.length > 0) {
          for (const pvattr of pvattrs) {
            pvattr.applyPostVictory(defeatSource, defeatSource, pvmove);
          }
        }
      }
    }

    if (this.player) {
      /** The total number of Pokemon in the player's party that can legally fight */
      const legalPlayerPokemon = globalScene.getPokemonAllowedInBattle();
      /** The total number of legal player Pokemon that aren't currently on the field */
      const legalPlayerPartyPokemon = legalPlayerPokemon.filter(p => !p.isActive(true));
      if (legalPlayerPokemon.length === 0) {
        /** If the player doesn't have any legal Pokemon, end the game */
        globalScene.phaseManager.unshiftNew("GameOverPhase");
      } else if (
        globalScene.currentBattle.double
        && legalPlayerPokemon.length === 1
        && legalPlayerPartyPokemon.length === 0
      ) {
        /**
         * If the player has exactly one Pokemon in total at this point in a double battle, and that Pokemon
         * is already on the field, unshift a phase that moves that Pokemon to center position.
         * Local fork (2026-11-27): a triple battle the same way (the lone survivor to the centre and slot 0); with two
         * left and none in reserve nothing happens, so they keep their slots (the user: "2마리 남으면 자리 유지")
         */
        globalScene.phaseManager.unshiftNew("ToggleDoublePositionPhase", true);
      } else if (legalPlayerPartyPokemon.length > 0) {
        /**
         * If previous conditions weren't met, and the player has at least 1 legal Pokemon off the field,
         * push a phase that prompts the player to summon a Pokemon from their party.
         */
        globalScene.phaseManager.pushNew("SwitchPhase", SwitchType.SWITCH, this.fieldIndex, true, false);
      }
    } else {
      globalScene.phaseManager.unshiftNew("VictoryPhase", this.battlerIndex);
      if ([BattleType.TRAINER, BattleType.MYSTERY_ENCOUNTER].includes(globalScene.currentBattle.battleType)) {
        const reserveIndex = globalScene
          .getEnemyParty()
          .findIndex(p => p.isActive() && !p.isOnField() && p.trainerSlot === (pokemon as EnemyPokemon).trainerSlot);
        if (reserveIndex > -1) {
          // Local fork (2026-11-08): a wild encounter relay (강력한 물질?) has no trainer to pick who comes next
          // (SwitchSummonPhase's -1 asks the trainer), so its first reserve in party order comes out.
          // Local fork (2026-11-26): two can faint in one turn under the Double / Triple Battle challenge and pick the
          // same reserve here; SwitchSummonPhase then picks again for the second (`ensureEnemyReserve`)
          const slotIndex = globalScene.currentBattle.trainer ? -1 : reserveIndex;
          globalScene.phaseManager.pushNew(
            "SwitchSummonPhase",
            SwitchType.SWITCH,
            this.fieldIndex,
            slotIndex,
            false,
            false,
          );
        }
      }
    }

    // in double battles redirect potential moves off fainted pokemon
    const allyPokemon = pokemon.getAlly();
    if (globalScene.currentBattle.double && allyPokemon != null) {
      globalScene.redirectPokemonMoves(pokemon, allyPokemon);
    }

    pokemon.faintCry(() => {
      if (pokemon.isPlayer()) {
        pokemon.addFriendship(-FRIENDSHIP_LOSS_FROM_FAINT);
      }
      pokemon.hideInfo();
      audioManager.playSound("se/faint");
      globalScene.tweens.add({
        targets: pokemon,
        duration: 500,
        y: pokemon.y + 150,
        ease: "Sine.easeIn",
        onComplete: () => {
          pokemon.lapseTags(BattlerTagLapseType.FAINT);

          pokemon.y -= 150;
          pokemon.doSetStatus(StatusEffect.FAINT);
          if (pokemon.isPlayer()) {
            globalScene.currentBattle.removeFaintedParticipant(pokemon as PlayerPokemon);
          } else {
            globalScene.addFaintedEnemyScore(pokemon as EnemyPokemon);
            globalScene.currentBattle.addPostBattleLoot(pokemon as EnemyPokemon);
          }
          pokemon.leaveField();
          // Local fork (2026-11-27 evening), D3 QA fix: in a triple battle's giant layout (P5 / D3) the layout follows a
          // faint at once (a giant gone: D3 to P5 or the plain triple, P5 to plain; any faint: the neighbours' spots by
          // the giants left), not after the rewards and the next wave's slide; single and double battles and a plain
          // triple keep their zoom until the next summon, as before. 11-28 review fix: the plain triple at zoom 1 once
          // nobody is left on the field (both sides down in the same turn; followFieldInGiantLayout)
          followFieldInGiantLayout();
          this.end();
        },
      });
    });
  }

  private handleFinalBossFaint(): void {
    const { phaseManager, ui } = globalScene;
    const enemy = this.getPokemon();

    if (enemy.formIndex > 0) {
      ui.showDialogue(classicFinalBossDialogue.secondStageWin, enemy.species.name, null, () => this.doFaint());
      return;
    }

    // Final boss' HP threshold has been bypassed; cancel faint and force check for 2nd phase
    enemy.hp++;
    phaseManager.unshiftNew("DamageAnimPhase", enemy.getBattlerIndex(), 0, HitResult.INDIRECT);
    this.end();
  }
}

/**
 * Local fork (2026-11-16): Z / Max moves. The move of a received attack as its user used it: the attack record keeps
 * the slot's original move (`attacksReceived[].move`) and the converted move it was used as (`derivedMoveId`).
 * @param sourceId - The attacker's id
 * @param moveId - The recorded (original) move
 * @param derivedMoveId - The recorded Max / Z move, if the slot was converted
 */
function getReceivedAttackMove(sourceId: number, moveId: MoveId, derivedMoveId: MoveId | undefined): Move {
  const attacker = globalScene.getPokemonById(sourceId) ?? undefined;
  return getRecordedMove(attacker, moveId, derivedMoveId);
}
