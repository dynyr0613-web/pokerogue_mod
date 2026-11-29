import { applyAbAttrs } from "#abilities/apply-ab-attrs";
import { audioManager } from "#app/global-audio-manager";
import { globalScene } from "#app/global-scene";
import { getPokemonNameWithAffix } from "#app/messages";
import { trainerSlotOfField } from "#data/battle-format"; // Local fork (2026-11-27): trainer / partner / trainer
import { SubstituteTag } from "#data/battler-tags";
import { allMoves } from "#data/data-lists";
import { SpeciesFormChangeActiveTrigger } from "#data/form-change-triggers";
import { getPokeballTintColor } from "#data/pokeball";
import { getTitledName } from "#data/pokemon-marks";
import { ArenaTagSide } from "#enums/arena-tag-side";
import { Command } from "#enums/command";
import { SwitchType } from "#enums/switch-type";
import type { Pokemon } from "#field/pokemon";
import { SwitchEffectTransferModifier } from "#modifiers/modifier";
import { clearPursuitIntercepts, queuePursuitBeforeSwitch } from "#moves/custom-pursuit"; // Local fork (2026-11-19)
import { SummonPhase } from "#phases/summon-phase";
import type { MoveAttrString } from "#types/move-types";
import { toBattlerIndex } from "#utils/pokemon-utils";
import { inSpeedOrder } from "#utils/speed-order-generator";
import i18next from "i18next";

/**
 * Unique attributes that signal a pokemon has been switched out.
 * Any attribute extending these attributes does not need to be added to this list.
 */
const SELF_SWITCH_MOVE_ATTRS = ["ForceSwitchOutAttr", "PartingShotAttr"] as const satisfies readonly MoveAttrString[];

export class SwitchSummonPhase extends SummonPhase {
  public readonly phaseName: "SwitchSummonPhase" | "ReturnPhase" = "SwitchSummonPhase";
  private readonly switchType: SwitchType;
  /** Local fork (2026-11-26): no longer `readonly`, an enemy's reserve can be picked again (see {@linkcode preSummon}) */
  private slotIndex: number;
  private readonly doReturn: boolean;

  private lastPokemon: Pokemon;

  /**
   * Local fork (2026-11-19): Pursuit (따라가때리기) (the user: "e2 구현"). `"check"` for a switch chosen as the turn
   * command (`TurnStartPhase`), which a foe's waiting Pursuit catches first; `"resume"` for that switch put back in the
   * queue behind the Pursuit; `"none"` for every other switch.
   */
  private readonly pursuitStage: "check" | "resume" | "none";
  /**
   * Local fork (2026-11-20): Pursuit (the user: "따라가때리기 - 본가 그대로"). Set for the switch of a switching move
   * (U-turn, Volt Switch ...) that waited for a foe's Pursuit: the battle's last move is Pursuit by then, so
   * {@linkcode onEnd} is told here that this switch was a move's, for the turn counters
   */
  private readonly moveSwitch: boolean;
  /** Local fork (2026-11-19): set when this phase ends without switching (see {@linkcode start}), to skip {@linkcode onEnd} */
  private switchSkipped = false;

  /**
   * Constructor for creating a new SwitchSummonPhase
   * @param switchType - The type of switch behavior
   * @param fieldIndex - Position on the battle field
   * @param slotIndex - The index of pokemon (in party of 6) to switch into
   * @param doReturn - Whether to render "comeback" dialogue
   * @param player - Whether the switch came from the player or enemy; default `true`
   * @param pursuitStage - Local fork (2026-11-19): see {@linkcode SwitchSummonPhase.pursuitStage}; default `"none"`.
   * Since 2026-11-20 also `"check"` for an enemy trainer's switching move that a waiting Pursuit catches.
   * @param moveSwitch - Local fork (2026-11-20): see {@linkcode SwitchSummonPhase.moveSwitch}; default `false`
   */
  constructor(
    switchType: SwitchType,
    fieldIndex: number,
    slotIndex: number,
    doReturn: boolean,
    player = true,
    pursuitStage: "check" | "resume" | "none" = "none",
    moveSwitch = false,
  ) {
    super(fieldIndex, player);

    this.switchType = switchType;
    this.slotIndex = slotIndex;
    this.doReturn = doReturn;
    this.pursuitStage = pursuitStage;
    this.moveSwitch = moveSwitch;
  }

  start(): void {
    // Local fork (2026-11-19): Pursuit (따라가때리기). A foe that chose Pursuit this turn and has not moved yet hits the
    // Pokémon before it leaves (custom-pursuit.ts): its move goes first and this switch comes back right after it
    if (this.pursuitStage === "check" && queuePursuitBeforeSwitch(this.getPokemon())) {
      globalScene.phaseManager.unshiftNew(
        "SwitchSummonPhase",
        this.switchType,
        this.fieldIndex,
        this.slotIndex,
        this.doReturn,
        this.player,
        "resume",
        this.moveSwitch,
      );
      this.switchSkipped = true;
      this.end();
      return;
    }
    if (this.pursuitStage === "resume") {
      clearPursuitIntercepts();
      // Knocked out by the Pursuit: it does not switch, and is replaced like any fainted Pokémon (FaintPhase)
      if (!this.getPokemon()?.isActive(true)) {
        this.switchSkipped = true;
        this.end();
        return;
      }
    }
    super.start();
  }

  preSummon(): void {
    if (!this.player) {
      if (this.slotIndex === -1) {
        // Local fork (2026-11-27): the slot's own trainer (trainerSlotOfField), so a pair trainer's slot 2 in a triple
        // battle is refilled from the trainer's reserves, not the partner's; slot 0 / 1 as before
        //@ts-expect-error
        this.slotIndex = globalScene.currentBattle.trainer?.getNextSummonIndex(trainerSlotOfField(this.fieldIndex)); // TODO: what would be the default trainer-slot fallback?
      }
      // Local fork (2026-11-26): the Double / Triple Battle challenge makes a lone trainer and a wild encounter relay
      // (강력한 물질?) fight with two on the field, so two of their switches can land in one turn: a reserve picked
      // earlier (the faint-time pick of a relay, an AI switch) may by now be the fainted Pokémon the other switch put in
      // its place, or the one it sent out; and the last reserve leaves the second switch nothing (it used to crash).
      // Such a switch picks again now, and with no reserve left the slot stays empty. Never happens without the
      // challenge: every other switch's pick is still a reserve here (a switch with itself is left as it was).
      if (!this.ensureEnemyReserve()) {
        this.switchSkipped = true;
        this.end();
        return;
      }
      // Local fork (2026-11-08): a wild encounter reserve (no trainer) comes out without a trainer or ball tray
      if (this.slotIndex > -1 && globalScene.currentBattle.trainer) {
        this.showEnemyTrainer(trainerSlotOfField(this.fieldIndex));
        globalScene.pbTrayEnemy.showPbTray(globalScene.getEnemyParty());
      }
    }

    if (
      !this.doReturn
      || (this.slotIndex !== -1
        && !(this.player ? globalScene.getPlayerParty() : globalScene.getEnemyParty())[this.slotIndex])
    ) {
      if (this.player) {
        this.switchAndSummon();
        return;
      }
      globalScene.time.delayedCall(750, () => this.switchAndSummon());
      return;
    }

    const pokemon = this.getPokemon();
    for (const enemyPokemon of inSpeedOrder(this.player ? ArenaTagSide.ENEMY : ArenaTagSide.PLAYER)) {
      enemyPokemon.removeTagsBySourceId(pokemon.id);
    }

    if (this.switchType === SwitchType.SWITCH || this.switchType === SwitchType.INITIAL_SWITCH) {
      const substitute = pokemon.getTag(SubstituteTag);
      if (substitute) {
        globalScene.tweens.add({
          targets: substitute.sprite,
          duration: 250,
          scale: substitute.sprite.scale * 0.5,
          ease: "Sine.easeIn",
          onComplete: () => substitute.sprite.destroy(),
        });
      }
    }

    globalScene.ui.showText(
      this.player
        ? i18next.t("battle:playerComeBack", {
            pokemonName: getPokemonNameWithAffix(pokemon),
          })
        : i18next.t("battle:trainerComeBack", {
            trainerName: globalScene.currentBattle.trainer?.getName(trainerSlotOfField(this.fieldIndex)),
            pokemonName: pokemon.getNameToRender(),
          }),
    );
    audioManager.playSound("se/pb_rel");
    pokemon.hideInfo();
    pokemon.tint(getPokeballTintColor(pokemon.getPokeball(true)), 1, 250, "Sine.easeIn");
    globalScene.tweens.add({
      targets: pokemon,
      duration: 250,
      ease: "Sine.easeIn",
      // Local fork (2026-11-27 night): times the side's drawn size (P5's 0.75; 1 everywhere else, so 0.5 as before)
      scale: 0.5 * pokemon.getFieldDisplayScale(),
      onComplete: () => {
        globalScene.time.delayedCall(750, () => this.switchAndSummon());
        pokemon.leaveField(this.switchType === SwitchType.SWITCH, false);
      },
    });
  }

  switchAndSummon() {
    const party = this.player ? this.getParty() : globalScene.getEnemyParty();
    const switchedInPokemon: Pokemon | undefined = party[this.slotIndex];
    this.lastPokemon = this.getPokemon();

    // Defensive programming: Overcome the bug where the summon data has somehow not been reset
    // prior to switching in a new Pokemon.
    // Force the switch to occur and load the assets for the new pokemon, ignoring override.
    switchedInPokemon.resetSummonData();
    switchedInPokemon.loadAssets(true);

    // Even more defensive programming: Some callers will or will not make their users leave the field
    // before this phase starts.
    // To account for this (and avoid crashes by leaving the field during move processing),
    // forcibly ensure the the victim is off of the field if they have not already done so.
    // TODO: This means the switch out will occur immediately from U-turn's effect if the U-Turn user faints
    // (instead of happening at end of turn from an empty slot).
    // That being said, this blemish becomes completely irrelevant
    // once #6611 burns the entire system to the ground.
    if (this.lastPokemon.isOnField()) {
      this.lastPokemon.leaveField(this.switchType === SwitchType.SWITCH);
    }

    applyAbAttrs("PreSummonAbAttr", { pokemon: switchedInPokemon });
    applyAbAttrs("PreSwitchOutAbAttr", { pokemon: this.lastPokemon });
    if (!switchedInPokemon) {
      this.end();
      return;
    }

    if (this.switchType === SwitchType.BATON_PASS) {
      // If switching via baton pass, update opposing tags coming from the prior pokemon
      (this.player ? globalScene.getEnemyField() : globalScene.getPlayerField()).forEach((enemyPokemon: Pokemon) =>
        enemyPokemon.transferTagsBySourceId(this.lastPokemon.id, switchedInPokemon.id),
      );

      // If the recipient pokemon lacks a baton, give our baton to it during the swap
      if (
        !globalScene.findModifier(
          m =>
            m instanceof SwitchEffectTransferModifier
            && (m as SwitchEffectTransferModifier).pokemonId === switchedInPokemon.id,
        )
      ) {
        const batonPassModifier = globalScene.findModifier(
          m =>
            m instanceof SwitchEffectTransferModifier
            && (m as SwitchEffectTransferModifier).pokemonId === this.lastPokemon.id,
        ) as SwitchEffectTransferModifier;

        if (batonPassModifier) {
          globalScene.tryTransferHeldItemModifier(
            batonPassModifier,
            switchedInPokemon,
            false,
            undefined,
            undefined,
            undefined,
            false,
          );
        }
      }
    }

    party[this.slotIndex] = this.lastPokemon;
    party[this.fieldIndex] = switchedInPokemon;
    const showTextAndSummon = () => {
      globalScene.ui.showText(this.getSendOutText(switchedInPokemon));
      /**
       * If this switch is passing a Substitute, make the switched Pokemon matches the returned Pokemon's state as it left.
       * Otherwise, clear any persisting tags on the returned Pokemon.
       */
      if (this.switchType === SwitchType.BATON_PASS || this.switchType === SwitchType.SHED_TAIL) {
        const substitute = this.lastPokemon.getTag(SubstituteTag);
        if (substitute) {
          switchedInPokemon.x += this.lastPokemon.getSubstituteOffset()[0];
          switchedInPokemon.y += this.lastPokemon.getSubstituteOffset()[1];
          switchedInPokemon.setAlpha(0.5);
        }
      } else {
        // Local fork (2026-11-19): keep the Illusion set on entry (`PreSummonAbAttr` above) through this reset; it used
        // to be wiped right after the send-out text named the copied ally (C10)
        const { illusion } = switchedInPokemon.summonData;
        switchedInPokemon.fieldSetup(true);
        if (illusion) {
          switchedInPokemon.summonData.illusion = illusion;
          switchedInPokemon.updateInfo();
        }
      }
      // Local fork (2026-11-08): a wild encounter reserve eases in like a wild Pokémon (no trainer throws a ball)
      if (this.isWildReserve()) {
        this.summonWild();
      } else {
        this.summon();
      }
    };

    if (this.player) {
      showTextAndSummon();
    } else {
      globalScene.time.delayedCall(1500, () => {
        if (!this.isWildReserve()) {
          this.hideEnemyTrainer();
        }
        globalScene.pbTrayEnemy.hide();
        showTextAndSummon();
      });
    }
  }

  onEnd(): void {
    // Local fork (2026-11-19): Pursuit. Nothing was switched (see start), so there is nothing to wrap up
    if (this.switchSkipped) {
      return;
    }
    super.onEnd();

    const pokemon = this.getPokemon();

    // Local fork (2026-11-18): a converted slot counts as the move it was used as (a Max move made from U-turn or
    // Parting Shot does not switch out, so it does not make up for a turn here)
    const moveId = globalScene.currentBattle.lastMoveUsedAs ?? globalScene.currentBattle.lastMove;
    const lastUsedMove = moveId ? allMoves[moveId] : undefined;

    // Local fork (2026-11-27), review fix: turn commands are keyed by battler index. Single and double battles read
    // `turnCommands[fieldIndex]` exactly as before (an enemy's switch reads the player's command in the same slot, an
    // upstream quirk kept because it decides the turn count of every enemy AI switch-in in Classic, Endless and Daily,
    // and so Fake Out and the AI's move scoring); a triple battle (the Triple Battle challenge only) reads the
    // switching side's own command
    const commandIndex =
      globalScene.currentBattle.getBattlerCount() >= 3 ? toBattlerIndex(this.player, this.fieldIndex) : this.fieldIndex;
    const currentCommand =
      this.fieldIndex < 0 ? undefined : globalScene.currentBattle.turnCommands[commandIndex]?.command;
    // Local fork (2026-11-20): or a switching move's switch that waited for a Pursuit (`moveSwitch`)
    const lastPokemonIsForceSwitchedAndNotFainted =
      (this.moveSwitch || SELF_SWITCH_MOVE_ATTRS.some(attr => lastUsedMove?.hasAttr(attr)))
      && !this.lastPokemon.isFainted();
    const lastPokemonHasForceSwitchAbAttr =
      this.lastPokemon.hasAbilityWithAttr("PostDamageForceSwitchAbAttr") && !this.lastPokemon.isFainted();

    // Compensate for turn spent summoning/forced switch if switched out pokemon is not fainted.
    // Needed as we increment turn counters in `TurnEndPhase`.
    if (
      currentCommand === Command.POKEMON
      || lastPokemonIsForceSwitchedAndNotFainted
      || lastPokemonHasForceSwitchAbAttr
    ) {
      pokemon.summonData.turnCount--;
      pokemon.summonData.waveTurnCount--;
    }

    if (this.switchType === SwitchType.BATON_PASS && pokemon) {
      pokemon.transferSummon(this.lastPokemon);
    } else if (this.switchType === SwitchType.SHED_TAIL && pokemon) {
      const subTag = this.lastPokemon.getTag(SubstituteTag);
      if (subTag) {
        pokemon.summonData.tags.push(subTag);
      }
    }

    // Reset turn data if not initial switch (since it gets initialized to an empty object on turn start)
    if (this.switchType !== SwitchType.INITIAL_SWITCH) {
      pokemon.resetTurnData();
      pokemon.turnData.switchedInThisTurn = true;
    }

    this.lastPokemon.resetSummonData();

    globalScene.triggerPokemonFormChange(pokemon, SpeciesFormChangeActiveTrigger, true);
    // Reverts to weather-based forms when weather suppressors (Cloud Nine/Air Lock) are switched out
    globalScene.arena.triggerWeatherBasedFormChanges(pokemon);
  }

  queuePostSummon(): void {
    globalScene.phaseManager.unshiftNew("PostSummonPhase", this.getPokemon().getBattlerIndex());
  }

  /**
   * Local fork (2026-11-08): whether this brings in the next Pokémon of a wild encounter relay (an enemy with no
   * trainer: 강력한 물질?'s Shuckles, sent by {@linkcode FaintPhase}).
   */
  private isWildReserve(): boolean {
    return !this.player && !globalScene.currentBattle.trainer;
  }

  /**
   * Local fork (2026-11-26): whether the enemy party member at `slotIndex` can come out for this switch: it exists,
   * can fight and is not on the field, or it is the very Pokémon this switch takes out (a switch with itself, left as
   * it always was)
   * @param slotIndex - An index in the enemy party
   */
  private isEnemyReserve(slotIndex: number | undefined): boolean {
    const pokemon = slotIndex == null || slotIndex < 0 ? undefined : globalScene.getEnemyParty()[slotIndex];
    if (!pokemon?.isAllowedInBattle()) {
      return false;
    }
    return !pokemon.isOnField() || pokemon === this.getPokemon();
  }

  /**
   * Local fork (2026-11-26): keeps the enemy's pick when it can still come out, else picks again (see
   * {@linkcode preSummon})
   * @returns Whether this switch has a Pokémon to send out
   */
  private ensureEnemyReserve(): boolean {
    if (this.isEnemyReserve(this.slotIndex)) {
      return true;
    }
    this.slotIndex = this.pickEnemyReserve();
    return this.isEnemyReserve(this.slotIndex);
  }

  /**
   * Local fork (2026-11-26): picks the enemy's reserve again when the one picked earlier is gone (see
   * {@linkcode preSummon}): the trainer chooses as for any switch, a wild encounter relay sends its first reserve in
   * party order
   * @returns The index of the reserve in the enemy party, `-1` when there is none
   */
  private pickEnemyReserve(): number {
    const { trainer } = globalScene.currentBattle;
    if (trainer) {
      // `getNextSummonIndex` gives `undefined` when the trainer has no reserve left
      const index: number | undefined = trainer.getNextSummonIndex(trainerSlotOfField(this.fieldIndex));
      return index ?? -1;
    }
    const battlerCount = globalScene.currentBattle.getBattlerCount();
    return globalScene
      .getEnemyParty()
      .findIndex((p, i) => i >= battlerCount && p.isAllowedInBattle() && !p.isOnField());
  }

  /**
   * Get the text to be displayed when a pokemon is forced to switch and leave the field.
   * @param switchedInPokemon - The Pokemon having newly been sent in.
   * @returns The text to display.
   */
  private getSendOutText(switchedInPokemon: Pokemon): string {
    if (this.switchType === SwitchType.FORCE_SWITCH) {
      // "XYZ was dragged out!"
      return i18next.t("battle:pokemonDraggedOut", {
        pokemonName: getPokemonNameWithAffix(switchedInPokemon),
      });
    }
    if (this.player) {
      // "Go! XYZ!"
      return i18next.t("battle:playerGo", {
        // Local fork (2026-11-17): with the title its mark gives it (pokemon-marks.ts)
        pokemonName: getTitledName(switchedInPokemon, getPokemonNameWithAffix(switchedInPokemon)),
      });
    }
    // Local fork (2026-11-08): "A wild XYZ appeared!" for a wild encounter reserve
    if (this.isWildReserve()) {
      return i18next.t("battle:singleWildAppeared", {
        pokemonName: getTitledName(this.getPokemon(), this.getPokemon().getNameToRender()),
      });
    }

    // "Trainer sent out XYZ!"
    return i18next.t("battle:trainerGo", {
      trainerName: globalScene.currentBattle.trainer?.getName(trainerSlotOfField(this.fieldIndex)),
      pokemonName: this.getPokemon().getNameToRender(),
    });
  }
}
