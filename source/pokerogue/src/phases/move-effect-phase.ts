import type { PostMoveInteractionAbAttrParams, PostMoveUsedAbAttrParams } from "#abilities/ab-attrs";
import { applyAbAttrs } from "#abilities/apply-ab-attrs";
import { globalScene } from "#app/global-scene";
import { getPokemonNameWithAffix } from "#app/messages";
import { ConditionalProtectTag } from "#data/arena-tag";
import { MoveAnim } from "#data/battle-anims";
import { ProtectedTag, SemiInvulnerableTag, SubstituteTag, TypeBoostTag } from "#data/battler-tags";
import { SpeciesFormChangePostMoveTrigger } from "#data/form-change-triggers";
import type { TypeDamageMultiplier } from "#data/type";
import { ArenaTagSide } from "#enums/arena-tag-side";
import type { BattlerIndex } from "#enums/battler-index";
import { BattlerTagLapseType } from "#enums/battler-tag-lapse-type";
import { BattlerTagType } from "#enums/battler-tag-type";
import { HitCheckResult } from "#enums/hit-check-result";
import { HitResult } from "#enums/hit-result";
import { MoveCategory } from "#enums/move-category";
import { MoveEffectTrigger } from "#enums/move-effect-trigger";
import { MoveFlags } from "#enums/move-flags";
import { MoveId } from "#enums/move-id";
import { MoveResult } from "#enums/move-result";
import { MoveTarget } from "#enums/move-target";
import { isDancerCopiable, isReflected, isVirtual, MoveUseMode } from "#enums/move-use-mode";
import { PokemonType } from "#enums/pokemon-type";
import type { Pokemon } from "#field/pokemon";
// Local fork (2026-11-11): Loaded Dice; Throat Spray
import { holdsLoadedDice, tryThroatSpray } from "#modifiers/battle-held-items";
import { applyChoiceLock, PrismModifier } from "#modifiers/custom-held-items";
import {
  ContactHeldItemTransferChanceModifier,
  DamageMoneyRewardModifier,
  EnemyAttackStatusEffectChanceModifier,
  EnemyEndureChanceModifier,
  FlinchChanceModifier,
  HitHealModifier,
  PokemonMultiHitModifier,
} from "#modifiers/modifier";
import { applyFilteredMoveAttrs, applyMoveAttrs } from "#moves/apply-attrs";
import type { Move, MoveAttr } from "#moves/move";
import { getAnimMoveId, getBaseMoveId } from "#moves/move-transform"; // Local fork (2026-11-16): Z / Max moves
import { isFieldTargeted } from "#moves/move-utils";
import { isZMaxOnlyMove } from "#moves/zmax-data"; // Local fork (2026-11-21): Z / Max effects once under Multi Lens
import { PokemonPhase } from "#phases/pokemon-phase";
import { DamageAchv } from "#system/achv";
import type { nil } from "#types/common";
import type { DamageResult } from "#types/damage-result";
import type { TurnMove } from "#types/turn-move";
import { BooleanHolder, NumberHolder, toDmgValue } from "#utils/common";
import i18next from "i18next";

export type HitCheckEntry = [HitCheckResult, TypeDamageMultiplier];

/**
 * Type representing the resolved status of a move's damage processing.
 */
type MoveDamageTuple = readonly [
  /** The {@linkcode HitResult} of the interaction. */
  result: HitResult,
  /** The final amount of damage that was dealt. */
  damage: number,
  /** Whether the attack was a critical hit. */
  wasCritical: boolean,
];

export class MoveEffectPhase extends PokemonPhase {
  public readonly phaseName = "MoveEffectPhase";
  public move: Move;
  protected targets: BattlerIndex[];
  protected useMode: MoveUseMode;

  /** The result of the hit check against each target */
  private hitChecks: HitCheckEntry[];

  /**
   * Log to be entered into the user's move history once the move result is resolved.

   * Note that `result` logs whether the move was successfully
   * used in the sense of "Does it have an effect on the user?".
   */
  private moveHistoryEntry: TurnMove;

  /** Is this the first strike of a move? */
  private firstHit: boolean;
  /** Is this the last strike of a move? */
  private lastHit: boolean;
  /** Fork: Prism - the damage of the hit just applied by `applyMoveDamage`, splashed by `applyMove` */
  private prismSplashDamage = 0;
  /**
   * Local fork (2026-11-19): Dragon Darts' smart targeting (the user: "e2 구현"). The Pokémon its strikes take turns on
   * (the chosen target, then its ally), or the one Pokémon every strike goes to when the other could not be hit;
   * handed on to the phase of each next strike. `undefined` when the move is aimed normally.
   */
  private smartTargets: BattlerIndex[] | undefined;

  /**
   * @param useMode - The {@linkcode MoveUseMode} corresponding to how this move was used.
   */
  constructor(battlerIndex: BattlerIndex, targets: BattlerIndex[], move: Move, useMode: MoveUseMode) {
    super(battlerIndex);
    this.move = move;
    this.useMode = useMode;

    /**
     * In double battles, if the right Pokemon selects a spread move and the left Pokemon dies
     * with no party members available to switch in, then the right Pokemon takes the index
     * of the left Pokemon and gets hit unless this is checked.
     */
    if (targets.includes(battlerIndex) && this.move.moveTarget === MoveTarget.ALL_NEAR_OTHERS) {
      const i = targets.indexOf(battlerIndex);
      targets.splice(i, i + 1);
    }
    this.targets = targets;

    this.hitChecks = new Array(this.targets.length).fill([HitCheckResult.PENDING, 0]);
  }

  public override start(): void {
    super.start();

    /** The Pokemon using this phase's invoked move */
    const user = this.getUserPokemon();
    if (!user) {
      super.end();
      return;
    }

    /** If an enemy used this move, set this as last enemy that used move or ability */
    if (user.isPlayer()) {
      globalScene.currentBattle.lastPlayerInvolved = this.fieldIndex;
    } else {
      globalScene.currentBattle.lastEnemyInvolved = this.fieldIndex;
    }

    const move = this.move;

    /**
     * Does an effect from this move override other effects on this turn?
     * e.g. Charging moves (Fly, etc.) on their first turn of use.
     */
    const overridden = new BooleanHolder(false);

    // Apply effects to override a move effect.
    // Assuming single target here works as this is (currently)
    // only used for Future Sight, calling and Pledge moves.
    // TODO: change if any other move effect overrides are introduced
    applyMoveAttrs("OverrideMoveEffectAttr", user, this.getFirstTarget() ?? null, move, overridden, this.useMode);

    // If other effects were overriden, stop this phase before they can be applied
    if (overridden.value) {
      this.end();
      return;
    }

    // Lapse `MOVE_EFFECT` effects (i.e. semi-invulnerability) when applicable
    user.lapseTags(BattlerTagLapseType.MOVE_EFFECT);

    // Local fork (2026-11-19): a new move use (or a called move) starts with no Shell Side Arm category decided; later
    // hits of the same use keep it (`Pokemon.getMoveCategory`)
    if (user.turnData.hitsLeft === -1 || user.turnData.moveUseCategories?.move !== move.id) {
      user.turnData.moveUseCategories = { move: move.id, byTarget: new Map() };
    }

    /**
     * If this phase is for the first hit of the invoked move,
     * resolve the move's total hit count. This block combines the
     * effects of the move itself, Parental Bond, and Multi-Lens to do so.
     */
    if (user.turnData.hitsLeft === -1) {
      const hitCount = new NumberHolder(1);
      // Assume single target for multi hit
      applyMoveAttrs("MultiHitAttr", user, this.getFirstTarget() ?? null, move, hitCount);
      // If Parental Bond is applicable, add another hit
      applyAbAttrs("AddSecondStrikeAbAttr", { pokemon: user, move, hitCount, opponent: this.getFirstTarget() });
      // If Multi-Lens is applicable, add hits equal to the number of held Multi-Lenses
      globalScene.applyModifiers(PokemonMultiHitModifier, user.isPlayer(), user, move.id, hitCount);
      // Set the user's relevant turnData fields to reflect the final hit count
      user.turnData.hitCount = hitCount.value;
      user.turnData.hitsLeft = hitCount.value;
      // Fork: Prism state for this move use
      user.turnData.prismMessageShown = false;
      user.turnData.prismPartners = [];
    }

    // Local fork (2026-11-16): Z / Max moves. History keeps the slot's original move (Encore, Disable, Torment,
    // Choice locks and Copycat stay slot-based), with the Max / Z id of a converted slot next to it
    const baseMoveId = getBaseMoveId(this.move);
    this.moveHistoryEntry = {
      move: baseMoveId,
      targets: this.targets,
      result: MoveResult.PENDING,
      useMode: this.useMode,
      ...(this.move.id === baseMoveId ? {} : { derivedMoveId: this.move.id }),
      ...this.getUsedMoveTypeEntry(user), // Local fork (2026-11-19): for Conversion 2
    };

    const fieldMove = isFieldTargeted(move);

    // Local fork (2026-11-19): Dragon Darts' smart targeting. On the first strike both Pokémon of the pair are checked
    const smartFirstStrike = this.startSmartTargeting(user);
    let targets = this.conductHitChecks(user, fieldMove);
    if (smartFirstStrike) {
      targets = this.settleSmartTargets(targets);
    }

    this.firstHit = user.turnData.hitCount === user.turnData.hitsLeft;
    this.lastHit = user.turnData.hitsLeft === 1 || !targets.some(t => t.isActive(true));

    // Play the animation if the move was successful against any of its targets or it has a POST_TARGET effect (like self destruct)
    if (
      this.moveHistoryEntry.result === MoveResult.SUCCESS
      || move.getAttrs("MoveEffectAttr").some(attr => attr.trigger === MoveEffectTrigger.POST_TARGET)
    ) {
      const moveTargets = this.getTargets();
      const targetsForAnimation = moveTargets.length > 0 ? moveTargets : [user];
      let animationsLeft = targetsForAnimation.length;

      for (const target of targetsForAnimation) {
        new MoveAnim(
          getAnimMoveId(move), // Local fork (2026-11-16): Z / Max moves play the base move's (or their own) animation
          user,
          target.getBattlerIndex(),
          // Some moves used in mystery encounters should be played even on an empty field
          globalScene.currentBattle?.mysteryEncounter?.hasBattleAnimationsWithoutTargets ?? false,
        )
          .withMoveType(user.getMoveType(move)) // Local fork (2026-11-20, items V1 / V2): flame colours of Fire moves
          .play(move.hitsSubstitute(user, target), () => {
            animationsLeft--;
            if (animationsLeft === 0) {
              this.postAnimCallback(user, targets);
            }
          });
      }
      return;
    }
    this.postAnimCallback(user, targets);
  }

  /**
   * Compute targets and the results of hit checks of the invoked move against all targets,
   * organized by battler index.
   *
   * **This is *not* a pure function**; it has the following side effects
   * - `this.hitChecks` - The results of the hit checks against each target
   * - `this.moveHistoryEntry` - Sets success or failure based on the hit check results
   * - user.turnData.hitCount and user.turnData.hitsLeft - Both set to 1 if the
   *   move was unsuccessful against all targets
   *
   * @returns The targets of the invoked move
   * @see {@linkcode hitCheck}
   */
  private conductHitChecks(user: Pokemon, fieldMove: boolean): Pokemon[] {
    /** All Pokemon targeted by this phase's invoked move */
    /** Whether any hit check ended in a success */
    let anySuccess = false;
    /** Whether the attack missed all of its targets */
    let allMiss = true;

    let targets = this.getTargets();

    // For field targeted moves, we only look for the first target that may magic bounce

    for (const [i, target] of targets.entries()) {
      const hitCheck = this.hitCheck(target);
      // If the move bounced and was a field targeted move,
      // then immediately stop processing other targets
      if (fieldMove && hitCheck[0] === HitCheckResult.REFLECTED) {
        targets = [target];
        this.hitChecks = [hitCheck];
        break;
      }
      if (hitCheck[0] === HitCheckResult.HIT) {
        anySuccess = true;
      } else {
        allMiss ||= hitCheck[0] === HitCheckResult.MISS;
      }
      this.hitChecks[i] = hitCheck;
    }

    if (anySuccess) {
      this.moveHistoryEntry.result = MoveResult.SUCCESS;
    } else {
      user.turnData.hitCount = 1;
      user.turnData.hitsLeft = 1;
      this.moveHistoryEntry.result = allMiss ? MoveResult.MISS : MoveResult.FAIL;
    }

    return targets;
  }

  /**
   * Callback to be called after the move animation is played
   */
  private postAnimCallback(user: Pokemon, targets: Pokemon[]) {
    // Add to the move history entry
    if (this.firstHit && this.useMode !== MoveUseMode.DELAYED_ATTACK) {
      user.pushMoveHistory(this.moveHistoryEntry);
      applyAbAttrs("ExecutedMoveAbAttr", { pokemon: user });
      // Local fork (2026-11-09): a Choice item locks the holder into a move it selected (not a called/copied one)
      if (!isVirtual(this.useMode)) {
        applyChoiceLock(user);
      }
      // Fork: Life Orb (생명의구슬) charges HP at turn end only if an attacking move was used
      if (this.move.category !== MoveCategory.STATUS) {
        user.turnData.usedAttackMove = true;
      }
    }

    try {
      this.applyToTargets(user, targets);
    } catch (e) {
      console.warn(e.message || "Unexpected error in move effect phase");
      this.end();
      return;
    }

    const moveType = user.getMoveType(this.move, true);
    if (this.move.category !== MoveCategory.STATUS && !user.stellarTypesBoosted.includes(moveType)) {
      user.stellarTypesBoosted.push(moveType);
    }

    if (this.lastHit) {
      this.triggerMoveEffects(MoveEffectTrigger.POST_TARGET, user, null);
    }

    this.updateSubstitutes();
    this.end();
  }

  /**
   * Apply the move to each of the resolved targets.
   * @param targets - The resolved set of targets of the move
   * @throws Error if there was an unexpected hit check result
   */
  private applyToTargets(user: Pokemon, targets: Pokemon[]): void {
    let firstHit = true;
    for (const [i, target] of targets.entries()) {
      const [hitCheckResult, effectiveness] = this.hitChecks[i];
      switch (hitCheckResult) {
        case HitCheckResult.HIT:
          this.applyMoveEffects(target, effectiveness, firstHit);
          firstHit = false;
          if (isFieldTargeted(this.move)) {
            // Stop processing other targets if the move is a field move
            return;
          }
          break;
        // biome-ignore lint/suspicious/noFallthroughSwitchClause: The fallthrough is intentional
        case HitCheckResult.NO_EFFECT:
          globalScene.phaseManager.queueMessage(
            i18next.t(this.move.id === MoveId.SHEER_COLD ? "battle:hitResultImmune" : "battle:hitResultNoEffect", {
              pokemonName: getPokemonNameWithAffix(target),
            }),
          );
        case HitCheckResult.NO_EFFECT_NO_MESSAGE:
        case HitCheckResult.PROTECTED:
        case HitCheckResult.TARGET_NOT_ON_FIELD:
          applyMoveAttrs("NoEffectAttr", user, target, this.move);
          break;
        case HitCheckResult.MISS:
          globalScene.phaseManager.queueMessage(
            i18next.t("battle:attackMissed", { pokemonNameWithAffix: getPokemonNameWithAffix(target) }),
          );
          applyMoveAttrs("MissEffectAttr", user, target, this.move);
          break;
        case HitCheckResult.REFLECTED:
          globalScene.phaseManager.unshiftNew("MoveReflectPhase", target, user, this.move);
          break;
        case HitCheckResult.PENDING:
        case HitCheckResult.ERROR:
          throw new Error("Unexpected hit check result");
      }
    }
  }

  /**
   * Conduct the hit check and type effectiveness for this move against the target
   *
   * Checks occur in the following order:
   * 1. if the move is self-target
   * 2. if the target is on the field
   * 3. if the target is hidden by the effects of its commander ability
   * 4. if the target is in an applicable semi-invulnerable state
   * 5. if the target has an applicable protection effect
   * 6. if the move is reflected by magic coat or magic bounce
   * 7. type effectiveness calculation, including immunities from abilities and typing
   * 9. if accuracy is checked, whether the roll passes the accuracy check
   * @param target - The {@linkcode Pokemon} targeted by the invoked move
   * @returns a {@linkcode HitCheckEntry} containing the attack's {@linkcode HitCheckResult}
   *  and {@linkcode TypeDamageMultiplier | effectiveness} against the target.
   */
  public hitCheck(target: Pokemon): HitCheckEntry {
    const user = this.getUserPokemon();
    const move = this.move;

    // Moves targeting the user bypass all checks
    if (move.moveTarget === MoveTarget.USER) {
      return [HitCheckResult.HIT, 1];
    }

    const fieldTargeted = isFieldTargeted(move);

    if (!target.isActive(true) && !fieldTargeted) {
      return [HitCheckResult.TARGET_NOT_ON_FIELD, 0];
    }

    // Commander causes moves used against the target to miss
    // Local fork (2026-11-27): a Dondozo in any ally slot (`Pokemon.isCommanding`)
    if (!fieldTargeted && globalScene.currentBattle.double && target.isCommanding()) {
      return [HitCheckResult.MISS, 0];
    }

    /** Whether both accuracy and invulnerability checks can be skipped */
    const bypassAccAndInvuln = fieldTargeted || this.checkBypassAccAndInvuln(target);
    const semiInvulnerableTag = target.getTag(SemiInvulnerableTag);

    if (semiInvulnerableTag && !bypassAccAndInvuln && !this.checkBypassSemiInvuln(semiInvulnerableTag)) {
      return [HitCheckResult.MISS, 0];
    }

    if (!fieldTargeted && this.protectedCheck(user, target)) {
      return [HitCheckResult.PROTECTED, 0];
    }

    // Reflected moves cannot be reflected again
    if (isMoveReflectableBy(this.move, target, this.useMode)) {
      return [HitCheckResult.REFLECTED, 0];
    }

    // After the magic bounce check, field targeted moves are always successful
    if (fieldTargeted) {
      return [HitCheckResult.HIT, 1];
    }

    const cancelNoEffectMessage = new BooleanHolder(false);

    /**
     * The effectiveness of the move against the given target.
     * Accounts for type and move immunities from defensive typing, abilities, and other effects.
     */
    const effectiveness = target.getMoveEffectiveness(user, move, false, false, cancelNoEffectMessage);
    if (effectiveness === 0) {
      return [
        cancelNoEffectMessage.value ? HitCheckResult.NO_EFFECT_NO_MESSAGE : HitCheckResult.NO_EFFECT,
        effectiveness,
      ];
    }

    const moveAccuracy = move.calculateBattleAccuracy(user, target);

    // Strikes after the first in a multi-strike move are guaranteed to hit,
    // unless the move is flagged to check all hits and the user does not have Skill Link.
    // Local fork (2026-11-11): or Loaded Dice (속임수주사위): Triple Kick / Triple Axel / Population Bomb check accuracy
    // once, as in the main series
    if (
      user.turnData.hitsLeft < user.turnData.hitCount
      && (!move.hasFlag(MoveFlags.CHECK_ALL_HITS)
        || user.hasAbilityWithAttr("MaxMultiHitAbAttr")
        || holdsLoadedDice(user))
    ) {
      return [HitCheckResult.HIT, effectiveness];
    }

    const bypassAccuracy =
      bypassAccAndInvuln
      || target.getTag(BattlerTagType.ALWAYS_GET_HIT)
      || (target.getTag(BattlerTagType.TELEKINESIS) && !this.move.hasAttr("OneHitKOAttr"));

    if (moveAccuracy === -1 || bypassAccuracy) {
      return [HitCheckResult.HIT, effectiveness];
    }

    const accuracyMultiplier = user.getAccuracyMultiplier(target, this.move);
    const rand = user.randBattleSeedInt(100);

    if (rand < moveAccuracy * accuracyMultiplier) {
      return [HitCheckResult.HIT, effectiveness];
    }

    return [HitCheckResult.MISS, 0];
  }

  /**
   * Check whether the move should bypass *both* the accuracy *and* semi-invulnerable states.
   * @param target - The {@linkcode Pokemon} targeted by the invoked move
   * @returns `true` if the move should bypass accuracy and semi-invulnerability
   *
   * Accuracy and semi-invulnerability can be bypassed by:
   * - An ability like {@linkcode AbilityId.NO_GUARD | No Guard}
   * - A poison type using {@linkcode MoveId.TOXIC | Toxic}
   * - A move like {@linkcode MoveId.LOCK_ON | Lock-On} or {@linkcode MoveId.MIND_READER | Mind Reader}.
   * - A field-targeted move like spikes
   *
   * Does *not* check against effects {@linkcode MoveId.GLAIVE_RUSH | Glaive Rush} status (which
   * should not bypass semi-invulnerability), or interactions like Earthquake hitting against Dig,
   * (which should not bypass the accuracy check).
   *
   * @see {@linkcode hitCheck}
   */
  public checkBypassAccAndInvuln(target: Pokemon) {
    const user = this.getUserPokemon();
    if (user.hasAbilityWithAttr("AlwaysHitAbAttr") || target.hasAbilityWithAttr("AlwaysHitAbAttr")) {
      return true;
    }
    if (this.move.hasAttr("ToxicAccuracyAttr") && user.isOfType(PokemonType.POISON)) {
      return true;
    }
    // TODO: Fix lock on / mind reader check to belong to the battler tag - this is really ugly
    if (
      user.getTag(BattlerTagType.IGNORE_ACCURACY)
      && user
        .getLastXMoves(-1)
        .find(m => m.move === MoveId.LOCK_ON || m.move === MoveId.MIND_READER)
        ?.targets?.includes(target.getBattlerIndex())
    ) {
      return true;
    }
    if (isFieldTargeted(this.move)) {
      return true;
    }
  }

  /**
   * Check whether the move is able to ignore the given `semiInvulnerableTag`
   * @param semiInvulnerableTag - The semiInvulnerable tag to check against
   * @returns `true` if the move can ignore the semi-invulnerable state
   */
  public checkBypassSemiInvuln(semiInvulnerableTag: SemiInvulnerableTag | nil): boolean {
    if (!semiInvulnerableTag) {
      return false;
    }
    const move = this.move;
    // Local fork (2026-11-19): a Pokémon carried by Sky Drop is up in the air like a Fly user (Thunder, Hurricane ...)
    const tagType =
      semiInvulnerableTag.tagType === BattlerTagType.SKY_DROP ? BattlerTagType.FLYING : semiInvulnerableTag.tagType;
    return move.getAttrs("HitsTagAttr").some(hta => hta.tagType === tagType);
  }

  /**
   * Check whether the target is protected by protect or a relevant conditional protection.
   * @param user - The {@linkcode Pokemon} using this phase's invoked move
   * @param target - The target {@linkcode Pokemon} to check for protection
   * @returns Whether the target was protected
   */
  private protectedCheck(user: Pokemon, target: Pokemon): boolean {
    /** Local fork (2026-11-16): Z / Max moves. Whether the move can be stopped at all (not a side / field move) */
    const canBeProtected = ![MoveTarget.ENEMY_SIDE, MoveTarget.BOTH_SIDES].includes(this.move.moveTarget);
    const isStatusMove = this.move.category === MoveCategory.STATUS;
    // Local fork (2026-11-16): Z / Max moves. A Max / G-Max / Z move (ProtectPierceAttr) goes through every protection
    // without setting it off (no message, no Spiky Shield / King's Shield effect, Quick Guard / Wide Guard / Mat Block
    // skipped; the damage is cut in `Pokemon.getAttackDamage`); only Max Guard stops it, unless it also pierces Max
    // Guard (Z다이 moves, G-Max One Blow / Rapid Flow)
    const pierce = this.move.getAttrs("ProtectPierceAttr")[0];
    if (pierce) {
      return (
        canBeProtected
        && !pierce.ignoresMaxGuard
        && target
          .findTags((t): t is ProtectedTag => t instanceof ProtectedTag)
          .some(t => t.blocksProtectBypass && target.lapseTag(t.tagType))
      );
    }

    /** The {@linkcode ArenaTagSide} to which the target belongs */
    const targetSide = target.isPlayer() ? ArenaTagSide.PLAYER : ArenaTagSide.ENEMY;
    /** Has the invoked move been cancelled by conditional protection (e.g Quick Guard)? */
    const hasConditionalProtectApplied = new BooleanHolder(false);
    /** Does the applied conditional protection bypass Protect-ignoring effects? */
    const bypassIgnoreProtect = new BooleanHolder(false);
    /** If the move is not targeting a Pokemon on the user's side, try to apply conditional protection effects */
    if (!this.move.isAllyTarget()) {
      globalScene.arena.applyTagsForSide(
        ConditionalProtectTag,
        targetSide,
        false,
        hasConditionalProtectApplied,
        user,
        target,
        this.move.id,
        bypassIgnoreProtect,
      );
    }

    const protectionTags = target.findTags((t): t is ProtectedTag => t instanceof ProtectedTag);

    // Local fork (2026-11-16): Z / Max moves. Max Guard also stops the moves that get through other protection
    // (Feint, Unseen Fist, the Master Punching Glove, Phantom Force …)
    const ignoresProtect =
      !bypassIgnoreProtect.value && this.move.doesFlagEffectApply({ flag: MoveFlags.IGNORE_PROTECT, user, target });
    if (ignoresProtect) {
      // Local fork (2026-11-16): Z / Max moves. Only a foe's move is stopped: a partner's Decorate / Life Dew / Perish
      // Song (and the user's own move) still reach a Max-Guarded Pokemon, as they reach one behind Protect
      if (!user.isOpponent(target)) {
        return false;
      }
      return (
        canBeProtected
        && protectionTags.some(
          t => t.blocksProtectBypass && (!isStatusMove || t.blockStatus) && target.lapseTag(t.tagType),
        )
      );
    }

    // TODO: Break up this chunky boolean to make it more palatable
    return (
      canBeProtected
      && (hasConditionalProtectApplied.value
        || protectionTags.some(t => (!isStatusMove || t.blockStatus) && target.lapseTag(t.tagType)))
    );
  }

  /**
   * Triggers move effects of the given move effect trigger.
   * @param triggerType The {@linkcode MoveEffectTrigger} being applied
   * @param user The {@linkcode Pokemon} using the move
   * @param target The {@linkcode Pokemon} targeted by the move
   * @param firstTarget Whether the target is the first to be hit by the current strike
   * @param selfTarget If defined, limits the effects triggered to either self-targeted
   *  effects (if set to `true`) or targeted effects (if set to `false`).
   */
  protected triggerMoveEffects(
    triggerType: MoveEffectTrigger,
    user: Pokemon,
    target: Pokemon | null,
    firstTarget?: boolean | null,
    selfTarget?: boolean,
  ): void {
    const zMaxOnce = isZMaxOnlyMove(this.move.id);
    applyFilteredMoveAttrs(
      (attr: MoveAttr) =>
        attr.is("MoveEffectAttr")
        && attr.trigger === triggerType
        && (selfTarget == null || attr.selfTarget === selfTarget)
        // Local fork (2026-11-21): a Z / Max / G-Max attack struck more than once by Multi Lens keeps its effects (Max
        // Knuckle's Attack, a G-Max field, Clangorous Soulblaze's stats ...) to one use, after the last strike or the
        // target's faint; a single strike is its last hit, as before. Only the pre-damage effects run on every strike.
        // A first-hit-only effect of such a move (G-Max Gold Rush's coins) is that one use too (review fix)
        && (!attr.firstHitOnly || this.firstHit || (zMaxOnce && this.lastHit))
        && (!attr.lastHitOnly || this.lastHit)
        && (!attr.firstTargetOnly || (firstTarget ?? true))
        && (!zMaxOnce || triggerType === MoveEffectTrigger.PRE_APPLY || this.lastHit),
      user,
      target,
      this.move,
    );
  }

  /**
   * Applies all move effects that trigger in the event of a successful hit:
   *
   * - {@linkcode MoveEffectTrigger.PRE_APPLY | PRE_APPLY} effects
   * - Applying damage to the target
   * - {@linkcode MoveEffectTrigger.POST_APPLY | POST_APPLY} effects
   * - Invoking {@linkcode applyOnTargetEffects} if the move does not hit a substitute
   * - Triggering form changes and emergency exit / wimp out if this is the last hit
   *
   * @param target - the {@linkcode Pokemon} hit by this phase's move.
   * @param effectiveness - The effectiveness of the move (as previously evaluated in {@linkcode hitCheck})
   * @param firstTarget - Whether this is the first target successfully struck by the move
   */
  protected applyMoveEffects(target: Pokemon, effectiveness: TypeDamageMultiplier, firstTarget: boolean): void {
    const user = this.getUserPokemon();

    this.triggerMoveEffects(MoveEffectTrigger.PRE_APPLY, user, target);

    const result = this.applyMove(user, target, effectiveness);

    // Apply effects to the user (always) and the target (if not blocked by substitute).
    this.triggerMoveEffects(MoveEffectTrigger.POST_APPLY, user, target, firstTarget, true);
    if (!this.move.hitsSubstitute(user, target)) {
      this.applyOnTargetEffects(user, target, firstTarget, result);
    }
    if (this.lastHit) {
      globalScene.triggerPokemonFormChange(user, SpeciesFormChangePostMoveTrigger);

      // Multi-hit check for Wimp Out/Emergency Exit
      if (user.turnData.hitCount > 1) {
        // TODO: Investigate why 0 is being passed for damage amount here
        // and then determing if refactoring `applyMove` to return the damage dealt is appropriate.
        applyAbAttrs("PostDamageAbAttr", { pokemon: target, damage: 0, source: user });
        // Fork: the partner splashed by Prism gets the same end-of-move check
        // Local fork (2026-11-27): every partner of the last splash (two in a triple battle)
        for (const prismPartner of user.turnData.prismPartners) {
          if (prismPartner.isActive(true)) {
            applyAbAttrs("PostDamageAbAttr", { pokemon: prismPartner, damage: 0, source: user });
          }
        }
      }
      user.turnData.prismPartners = [];
    }
  }

  /**
   * Apply the result of this phase's move to the given target.
   * @param user - The {@linkcode Pokemon} using this phase's invoked move
   * @param target - The {@linkcode Pokemon} struck by the move
   * @param effectiveness - The effectiveness of the move against the target
   * @returns A {@linkcode MoveDamageTuple} containing the results of damage application.
   */
  protected applyMove(user: Pokemon, target: Pokemon, effectiveness: TypeDamageMultiplier): MoveDamageTuple {
    const moveCategory = user.getMoveCategory(target, this.move);

    if (moveCategory === MoveCategory.STATUS) {
      return [HitResult.STATUS, 0, false];
    }

    const result = this.applyMoveDamage(user, target, effectiveness);

    // Local fork (2026-11-19): Dragon Darts' strikes that take turns on two Pokémon each show their own effectiveness
    if (user.turnData.hitsLeft === 1 || target.isFainted() || (this.smartTargets?.length ?? 0) > 1) {
      this.queueHitResultMessage(result[0]);
    }

    if (target.isFainted()) {
      this.onFaintTarget(user, target);
    }

    // Fork: Prism (프리즘) splash, after the target's own hit messages
    if (this.prismSplashDamage > 0) {
      const splash = this.prismSplashDamage;
      this.prismSplashDamage = 0;
      this.applyPrismSplash(user, target, splash);
    }

    return result;
  }

  /**
   * Sub-method of {@linkcode applyMove} that applies damage to the target.
   * @param user - The {@linkcode Pokemon} using this phase's invoked move
   * @param target - The {@linkcode Pokemon} targeted by the move
   * @param effectiveness - The type effectiveness of the move against the target
   * @returns A {@linkcode MoveDamageTuple} containing the results of damage application.
   */
  protected applyMoveDamage(user: Pokemon, target: Pokemon, effectiveness: TypeDamageMultiplier): MoveDamageTuple {
    // TODO: make sure this doesn't break anything, possibly find better solution
    // Local fork (2026-11-27): either field ally (two in a triple battle)
    if (this.move.hasAttr("HealOnAllyAttr") && user.isFieldAlly(target)) {
      return [HitCheckResult.HIT, 0, false];
    }

    const isCritical = target.getCriticalHitResult(user, this.move);

    /*
     * Apply stat changes from {@linkcode move} and gives it to {@linkcode source}
     * before damage calculation
     */
    applyMoveAttrs("StatChangeBeforeDmgCalcAttr", user, target, this.move);

    const { result, damage: initialDmg } = target.getAttackDamage({
      source: user,
      move: this.move,
      ignoreAbility: false,
      ignoreSourceAbility: false,
      ignoreAllyAbility: false,
      ignoreSourceAllyAbility: false,
      simulated: false,
      effectiveness,
      isCritical,
    });

    // TODO: Verify if flash fire/charge are consumed if damage is prevented
    const typeBoost = user.findTag(
      (t): t is TypeBoostTag => t instanceof TypeBoostTag && t.boostedType === user.getMoveType(this.move),
    );
    if (typeBoost?.oneUse) {
      user.removeTag(typeBoost.tagType);
    }

    if (initialDmg <= 0) {
      return [result, 0, false];
    }

    const isOneHitKo = result === HitResult.ONE_HIT_KO;
    target.lapseTags(BattlerTagLapseType.HIT);

    const substitute = target.getTag(SubstituteTag);
    const isBlockedBySubstitute = !!substitute && this.move.hitsSubstitute(user, target);
    if (isBlockedBySubstitute) {
      user.turnData.totalDamageDealt += Math.min(initialDmg, substitute.hp);
      substitute.hp -= initialDmg;
    } else if (!target.isPlayer() && initialDmg >= target.hp) {
      globalScene.applyModifiers(EnemyEndureChanceModifier, false, target);
    }

    const finalDmg = isBlockedBySubstitute
      ? 0
      : target.damageAndUpdate(initialDmg, {
          // Type assertion is OK as all non-damaging HitResults will have returned by now
          result: result as DamageResult,
          ignoreFaintPhase: true,
          ignoreSegments: isOneHitKo,
          isCritical,
          source: user,
        });

    if (isCritical) {
      globalScene.phaseManager.queueMessage(i18next.t("battle:hitResultCriticalHit"));
    }

    if (finalDmg <= 0) {
      return [result, 0, isCritical];
    }

    // Fork: Prism (프리즘) sends 50/75/100% of this hit's damage to the target's partner (applied by `applyMove`)
    this.prismSplashDamage = initialDmg;

    if (user.isPlayer()) {
      globalScene.validateAchvs(DamageAchv, new NumberHolder(finalDmg));

      if (finalDmg > globalScene.gameData.gameStats.highestDamage) {
        globalScene.gameData.gameStats.highestDamage = finalDmg;
      }
    }

    user.turnData.totalDamageDealt += finalDmg;
    user.turnData.singleHitDamageDealt = finalDmg;
    target.summonData.hitCount++;
    target.turnData.damageTaken += finalDmg;

    // Local fork (2026-11-16): Z / Max moves record the slot's original move, and the move as used in `derivedMoveId`
    const receivedBaseMoveId = getBaseMoveId(this.move);
    target.turnData.attacksReceived.unshift({
      move: receivedBaseMoveId,
      ...(this.move.id === receivedBaseMoveId ? {} : { derivedMoveId: this.move.id }),
      result: result as DamageResult,
      damage: finalDmg,
      critical: isCritical,
      sourceId: user.id,
      sourceBattlerIndex: user.getBattlerIndex(),
    });
    // Local fork (2026-11-20): Bide (참기; the user: "구현: 참기") stores the damage its holder takes from attacks
    target.getTag(BattlerTagType.BIDE)?.storeDamage(finalDmg, user, target);

    if (user.isPlayer() && target.isEnemy()) {
      globalScene.applyModifiers(DamageMoneyRewardModifier, true, user, new NumberHolder(finalDmg));
    }

    return [result, finalDmg, isCritical];
  }

  /**
   * Fork: Prism (프리즘). If `user` holds one and this is a single-target move, the target's partner on the field
   * takes a flat share of the hit's damage (before the target's HP cap, so overkill still splashes).
   * Protect, semi-invulnerability, a Substitute and Commander (hidden in Dondozo) keep the partner out of it.
   * Moves that only become spread moves in battle (Expanding Force in Psychic Terrain, Tera Starstorm) count as
   * spread moves through their resolved targets.
   * @param user - The attacker
   * @param target - The Pokémon hit by the move
   * @param damage - The damage of this hit on `target`
   */
  protected applyPrismSplash(user: Pokemon, target: Pokemon, damage: number): void {
    if (damage <= 0 || this.move.isMultiTarget() || this.targets.length > 1) {
      return;
    }
    const prism = user.getHeldItems().find(m => m instanceof PrismModifier);
    if (!prism) {
      return;
    }
    // Local fork (2026-11-27): every field ally of the target takes the share, like Flame Burst's splash (two in a
    // triple battle, the Triple Battle challenge; a double battle's one partner, as before). The message still shows
    // once per move use, naming the first partner splashed.
    const splashed: Pokemon[] = [];
    for (const partner of target.getFieldAllies()) {
      if (
        partner === user
        || partner.isPlayer() === user.isPlayer()
        || !partner.isActive(true)
        || partner.findTags(t => t instanceof ProtectedTag).length > 0
        || partner.getTag(SemiInvulnerableTag)
        || partner.getTag(SubstituteTag)
        || target.getTag(BattlerTagType.COMMANDED)?.getSourcePokemon() === partner
      ) {
        continue;
      }
      const dealt = partner.damageAndUpdate(toDmgValue(damage * prism.getSplashRatio()), {
        result: HitResult.EFFECTIVE,
        source: user,
      });
      // Counted like a hit, so Wimp Out / Emergency Exit see the splash total after a multi-hit
      partner.turnData.damageTaken += dealt;
      splashed.push(partner);
      if (!user.turnData.prismMessageShown) {
        user.turnData.prismMessageShown = true;
        globalScene.phaseManager.queueMessage(
          i18next.t("modifier:prismApply", {
            pokemonNameWithAffix: getPokemonNameWithAffix(partner),
            typeName: prism.type.name,
          }),
        );
      }
    }
    if (splashed.length > 0) {
      user.turnData.prismPartners = splashed;
    }
  }

  /**
   * Sub-method of {@linkcode applyMove} that queues the hit-result message
   * on the final strike of the move against a target
   * @param result - The {@linkcode HitResult} of the move
   */
  protected queueHitResultMessage(result: HitResult) {
    let msg: string | undefined;
    switch (result) {
      case HitResult.EXTREMELY_EFFECTIVE:
        msg = i18next.t("battle:hitResultExtremelyEffective");
        break;
      case HitResult.SUPER_EFFECTIVE:
        msg = i18next.t("battle:hitResultSuperEffective");
        break;
      case HitResult.NOT_VERY_EFFECTIVE:
        msg = i18next.t("battle:hitResultNotVeryEffective");
        break;
      case HitResult.MOSTLY_INEFFECTIVE:
        msg = i18next.t("battle:hitResultMostlyIneffective");
        break;
      case HitResult.ONE_HIT_KO:
        msg = i18next.t("battle:hitResultOneHitKo");
        break;
    }
    if (msg) {
      globalScene.phaseManager.queueMessage(msg);
    }
  }

  /**
   * Sub-method of {@linkcode applyMove} that handles the event of a target fainting.
   * @param user - The {@linkcode Pokemon} using this phase's invoked move
   * @param target - The {@linkcode Pokemon} that fainted
   */
  protected onFaintTarget(user: Pokemon, target: Pokemon): void {
    globalScene.phaseManager.queueFaintPhase(target.getBattlerIndex(), false, user);

    target.destroySubstitute();
    target.lapseTag(BattlerTagType.COMMANDED);

    // Force `lastHit` to be true if this is a multi hit move with hits left
    // `hitsLeft` must be left as-is in order for the message displaying the number of hits
    // to display the proper number.
    // Local fork (2026-11-19): not when Dragon Darts' smart targeting still has the other Pokémon to strike
    if (!this.lastHit && user.turnData.hitsLeft > 1 && !this.hasOtherSmartTarget(target)) {
      this.lastHit = true;
    }
  }

  /**
   * Sub-method of {@linkcode applyMoveEffects} that applies all effects aimed at the move's target.
   * To be used when the target is successfully and directly hit by the move.
   * @param user - The {@linkcode Pokemon} using the move
   * @param target - The {@linkcode Pokemon} targeted by the move
   * @param firstTarget - `true` if the target is the first Pokemon hit by the attack
   * @param dmgTuple - A {@linkcode MoveDamageTuple} containing the results of damage application
   */
  protected applyOnTargetEffects(
    user: Pokemon,
    target: Pokemon,
    firstTarget: boolean,
    dmgTuple: MoveDamageTuple,
  ): void {
    const [hitResult, damage] = dmgTuple;
    /** Does {@linkcode hitResult} indicate that damage was dealt to the target? */
    const dealsDamage = [
      HitResult.EFFECTIVE,
      HitResult.EXTREMELY_EFFECTIVE,
      HitResult.SUPER_EFFECTIVE,
      HitResult.NOT_VERY_EFFECTIVE,
      HitResult.MOSTLY_INEFFECTIVE,
      HitResult.ONE_HIT_KO,
    ].includes(hitResult);

    this.triggerMoveEffects(MoveEffectTrigger.POST_APPLY, user, target, firstTarget, false);
    this.applyHeldItemFlinchCheck(user, target, dealsDamage);
    this.applyOnGetHitAbEffects(user, target, dmgTuple);
    applyAbAttrs("PostAttackAbAttr", { pokemon: user, opponent: target, move: this.move, hitResult, damage });

    // We assume only enemy Pokemon are able to have the EnemyAttackStatusEffectChanceModifier from tokens
    if (!user.isPlayer() && this.move.is("AttackMove")) {
      globalScene.applyShuffledModifiers(EnemyAttackStatusEffectChanceModifier, false, target);
    }

    // Apply Grip Claw's chance to steal an item from the target
    if (this.move.is("AttackMove")) {
      globalScene.applyModifiers(ContactHeldItemTransferChanceModifier, this.player, user, target);
    }
  }

  /**
   * Sub-method of {@linkcode applyOnTargetEffects} that applies reactive effects that occur when a Pokémon is hit.
   * (i.e. Effect Spore, Disguise, Liquid Ooze, Beak Blast)
   * @param user - The {@linkcode Pokemon} using this phase's invoked move
   * @param target - {@linkcode Pokemon} the current target of this phase's invoked move
   * @param hitResult - The {@linkcode HitResult} of the attempted move
   * @param damage - The amount of damage dealt by the attack
   * @param wasCritical - `true` if the move was a critical hit
   */
  protected applyOnGetHitAbEffects(
    user: Pokemon,
    target: Pokemon,
    [hitResult, damage, wasCritical]: MoveDamageTuple,
  ): void {
    const { move } = this;
    const params: PostMoveInteractionAbAttrParams = {
      pokemon: target,
      opponent: user,
      move,
      hitResult,
      damage,
    };
    applyAbAttrs("PostDefendAbAttr", params);

    if (wasCritical) {
      applyAbAttrs("PostReceiveCritStatStageChangeAbAttr", params);
    }
    target.lapseTags(BattlerTagLapseType.AFTER_HIT);
  }

  /**
   * Sub-method of {@linkcode applyOnTargetEffects} that handles checking for and applying flinches.
   * @param user - The {@linkcode Pokemon} using this phase's invoked move
   * @param target - {@linkcode Pokemon} the current target of this phase's invoked move
   * @param dealsDamage - `true` if the attempted move successfully dealt damage
   */
  protected applyHeldItemFlinchCheck(user: Pokemon, target: Pokemon, dealsDamage: boolean): void {
    if (this.move.hasAttr("FlinchAttr")) {
      return;
    }

    if (
      dealsDamage
      && !target.hasAbilityWithAttr("IgnoreMoveEffectsAbAttr")
      && !this.move.hitsSubstitute(user, target)
    ) {
      const flinched = new BooleanHolder(false);
      globalScene.applyModifiers(FlinchChanceModifier, user.isPlayer(), user, flinched);
      if (flinched.value) {
        target.addTag(BattlerTagType.FLINCHED, undefined, this.move.id, user.id);
      }
    }
  }

  public override end(): void {
    const user = this.getUserPokemon();

    /**
     * If this phase isn't for the invoked move's last strike (and we still have something to hit),
     * unshift another MoveEffectPhase for the next strike before ending this phase.
     */
    if (--user.turnData.hitsLeft >= 1) {
      // Local fork (2026-11-19): Dragon Darts' smart targeting picks the next strike's target itself
      const nextTargets = this.getNextStrikeTargets(user);
      if (nextTargets) {
        this.addNextHitPhase(nextTargets);
        super.end();
        return;
      }
    }

    /**
     * All hits of the move have resolved by now.
     * Queue message for multi-strike moves before applying Shell Bell heals.
     */
    const hitsTotal = user.turnData.hitCount - Math.max(user.turnData.hitsLeft, 0);
    if (hitsTotal > 1 || user.turnData.hitsLeft > 0) {
      // Queue message if multiple hits occurred or were slated to occur (such as a Triple Axel miss)
      globalScene.phaseManager.queueMessage(i18next.t("battle:attackHitsCount", { count: hitsTotal }));
    }

    globalScene.applyModifiers(HitHealModifier, this.player, user);
    // Local fork (2026-11-19): Dragon Darts' smart targeting checked (Tera Shell ...) Pokémon this strike was not aimed at
    (this.smartTargets ? globalScene.getField(true) : this.getTargets()).forEach(target => {
      target.turnData.moveEffectiveness = null;
    });

    // Local fork (2026-11-11): Throat Spray (목스프레이; the user: "전투당 한번, 소리 기술 사용 시 특수공격 +1"), once the
    // move is done and it hit or took effect on some target
    if (this.hitChecks.some(([hr]) => hr === HitCheckResult.HIT)) {
      tryThroatSpray(user, this.move);
    }

    this.queueDancerResponses();
    super.end();
  }

  private queueDancerResponses(): void {
    const { hitChecks, move, targets, useMode } = this;
    // NB: Protected targets _do_ prematurely remove themselves from the `targets` array, but this is benign as
    // spread moves will have their target set re-computed anyways (and single target moves will fail and thus be ineligible for copying)
    if (!isDancerCopiable(useMode) || targets.length === 0 || !hitChecks.some(([hr]) => hr === HitCheckResult.HIT)) {
      return;
    }

    const user = this.getUserPokemon();
    const params: Omit<PostMoveUsedAbAttrParams, "pokemon"> = {
      hitChecks,
      move,
      source: user,
      targets,
    };
    for (const pokemon of globalScene.getField(true)) {
      if (pokemon === user) {
        continue;
      }

      // Avoid creating unneeded phases if the ability in question cannot apply.
      // This does duplicate the relevant checks slightly, but the overhead is likely minimal
      const newParams: PostMoveUsedAbAttrParams = { ...params, pokemon };
      const attrs = pokemon.getAbilityAttrs("PostMoveUsedAbAttr");
      if (attrs.length === 0 || !attrs.some(attr => attr.canApply(newParams))) {
        continue;
      }
      globalScene.phaseManager.unshiftNew("DancerPhase", newParams);
    }
  }

  // #region Helpers

  /**
   * @returns The {@linkcode Pokemon} using this phase's invoked move.
   *
   * @remarks
   * The returned Pokémon is guaranteed to be defined during move execution itself, as the `start` method
   * ends this phase immediately if a source is missing.
   */
  // TODO: Delete in favor of using `getPokemon` from the inherited `PokemonPhase` class
  public getUserPokemon(): Pokemon {
    return super.getPokemon();
  }

  /**
   * @returns An array of {@linkcode Pokemon} that are:
   * - On-field and active
   * - Non-fainted
   * - Targeted by this phase's invoked move
   */
  public getTargets(): Pokemon[] {
    return globalScene.getField(true).filter(p => this.targets.indexOf(p.getBattlerIndex()) > -1);
  }

  /** @returns The first active, non-fainted target of this phase's invoked move. */
  public getFirstTarget(): Pokemon | undefined {
    return this.getTargets()[0];
  }

  /**
   * Remove the given {@linkcode Pokemon} from this phase's target list
   * @param target - The Pokémon to be removed
   */
  protected removeTarget(target: Pokemon): void {
    const targetIndex = this.targets.indexOf(target.getBattlerIndex());
    if (targetIndex !== -1) {
      this.targets.splice(targetIndex, 1);
    }
  }

  /**
   * Prevents subsequent strikes of this phase's invoked move from occurring
   * @param target - If defined, only stop subsequent strikes against this {@linkcode Pokemon}
   */
  public stopMultiHit(target?: Pokemon): void {
    // If given a specific target, remove the target from subsequent strikes
    if (target) {
      this.removeTarget(target);
    }
    const user = this.getUserPokemon();
    // If no target specified, or the specified target was the last of this move's
    // targets, completely cancel all subsequent strikes.
    if (!target || this.targets.length === 0) {
      user.turnData.hitCount = 1;
      user.turnData.hitsLeft = 1;
    }
  }

  /**
   * Unshifts a new `MoveEffectPhase` with the same properties as this phase.
   * Used to queue the next hit of multi-strike moves.
   */
  protected addNextHitPhase(targets: BattlerIndex[] = this.targets): void {
    // Local fork (2026-11-19): the next strike gets its target from Dragon Darts' smart targeting, which it carries on
    const nextPhase = globalScene.phaseManager.create(
      "MoveEffectPhase",
      this.battlerIndex,
      targets,
      this.move,
      this.useMode,
    );
    nextPhase.smartTargets = this.smartTargets;
    globalScene.phaseManager.unshiftPhase(nextPhase);
  }

  /**
   * Local fork (2026-11-19): the type this move is used as, for the move history when it differs from the move's own
   * (Weather Ball in rain, Normalize, Electrify ...; Conversion 2 reads it, the user: "e2 구현")
   */
  private getUsedMoveTypeEntry(user: Pokemon): Pick<TurnMove, "moveType"> {
    const usedType = user.getMoveType(this.move);
    return usedType === this.move.type ? {} : { moveType: usedType };
  }

  // #region Smart targeting

  /**
   * Local fork (2026-11-19): Dragon Darts' smart targeting, set up on its first strike: when it has a pair to strike
   * ({@linkcode getSmartTargetPair}), this strike checks both of them.
   * @returns Whether this is such a first strike
   */
  private startSmartTargeting(user: Pokemon): boolean {
    const smartPair = this.getSmartTargetPair(user);
    if (!smartPair) {
      return false;
    }
    this.smartTargets = smartPair;
    this.targets = [...smartPair];
    this.hitChecks = new Array(smartPair.length).fill([HitCheckResult.PENDING, 0]);
    return true;
  }

  /**
   * Local fork (2026-11-19): Dragon Darts (드래곤애로) is no longer partial (the user: "e2 구현"). In a double battle,
   * aimed at an opponent whose ally is on the field, it strikes both of them: the pair is the chosen target, then its
   * ally. Not for later strikes, a move aimed at the user's own ally (that is struck twice) or a lone opponent.
   * @param user - The Pokémon using the move
   * @returns The pair's battler indices, or `undefined` when the move is aimed normally
   */
  private getSmartTargetPair(user: Pokemon): BattlerIndex[] | undefined {
    if (
      this.smartTargets
      || !this.move.hasAttr("SmartTargetAttr")
      || !globalScene.currentBattle.double
      || user.turnData.hitsLeft !== user.turnData.hitCount
      || this.targets.length !== 1
    ) {
      return;
    }
    const chosen = this.getFirstTarget();
    // Local fork (2026-11-27): in a triple battle (the Triple Battle challenge) the second target is the chosen target's
    // nearest active ally (`Pokemon.getNearestAlly`: the middle one for a side target, the left one first for the
    // middle target); a double battle's one ally, as before
    const partner = chosen?.getNearestAlly();
    if (!chosen || !partner?.isActive(true) || partner === user || !user.isOpponent(chosen)) {
      return;
    }
    return [chosen.getBattlerIndex(), partner.getBattlerIndex()];
  }

  /**
   * Local fork (2026-11-19): Dragon Darts' first strike, once both Pokémon of the pair were checked. If both can be hit,
   * this strike goes to the chosen target and the next to its ally (taking turns if Multi-Lens adds strikes). If one of
   * them cannot be hit (it is protected, immune, semi-invulnerable, or the move missed it), its message shows and every
   * strike goes to the other, as in the main series. If neither can be hit, the move fails as usual.
   * @param targets - The pair, as {@linkcode conductHitChecks} returned it (field order, matching `hitChecks`)
   * @returns The Pokémon this strike is applied to (with their hit checks, still matching `hitChecks`)
   */
  private settleSmartTargets(targets: Pokemon[]): Pokemon[] {
    const hit = targets.filter((_t, i) => this.hitChecks[i]?.[0] === HitCheckResult.HIT);
    if (hit.length === 1) {
      this.smartTargets = [hit[0].getBattlerIndex()];
      return targets;
    }
    if (hit.length === 0) {
      this.smartTargets = undefined;
      return targets;
    }
    const chosenIndex = this.smartTargets?.[0];
    const keep = Math.max(
      0,
      targets.findIndex(t => t.getBattlerIndex() === chosenIndex),
    );
    this.hitChecks = [this.hitChecks[keep]];
    this.targets = [targets[keep].getBattlerIndex()];
    return [targets[keep]];
  }

  /**
   * Local fork (2026-11-19): the target of the next strike of this move use, once `hitsLeft` counts it.
   * @returns The next strike's targets, or `undefined` when nothing is left to strike
   */
  private getNextStrikeTargets(user: Pokemon): BattlerIndex[] | undefined {
    if (!this.smartTargets) {
      return this.getFirstTarget() ? this.targets : undefined;
    }
    const onField = globalScene.getField(true).map(p => p.getBattlerIndex());
    const active = this.smartTargets.filter(i => onField.includes(i));
    if (active.length === 0) {
      return;
    }
    const strike = user.turnData.hitCount - user.turnData.hitsLeft;
    const preferred = this.smartTargets[strike % this.smartTargets.length];
    return [active.includes(preferred) ? preferred : active[0]];
  }

  /** @returns Whether Dragon Darts' smart targeting still has a Pokémon on the field other than `target` to strike */
  private hasOtherSmartTarget(target: Pokemon): boolean {
    return !!this.smartTargets?.some(
      i => i !== target.getBattlerIndex() && globalScene.getField(true).some(p => p.getBattlerIndex() === i),
    );
  }

  // #endregion Smart targeting

  /** Remove all substitutes that were broken by this phase's invoked move. */
  protected updateSubstitutes(): void {
    const targets = this.getTargets();
    for (const target of targets) {
      const substitute = target.getTag(SubstituteTag);
      if (!substitute || substitute.hp > 0) {
        continue;
      }
      target.removeTag(BattlerTagType.SUBSTITUTE);
    }
  }

  // #endregion Helpers
}

/**
 * Check whether a given Move is able to be reflected.
 * @see {@link https://bulbapedia.bulbagarden.net/wiki/Magic_Bounce_(Ability)}
 * @see {@link https://bulbapedia.bulbagarden.net/wiki/Magic_Coat_(move)}
 * @param move - The {@linkcode Move} being used
 * @param target - The targeted {@linkcode Pokemon} attempting to reflect the move
 * @param useMode - The {@linkcode MoveUseMode} dictating how the move was used
 * @returns Whether `target` can reflect `move`.
 * @remarks
 * To be reflectable, this requires that:
 * 1. `move` is both reflectable and was not just reflected
 * 2. `target` is not semi invulnerable
 * 3. `target` has a valid reflection effect active
 */
function isMoveReflectableBy(move: Move, target: Pokemon, useMode: MoveUseMode): boolean {
  return (
    !isReflected(useMode)
    && !target.getTag(SemiInvulnerableTag)
    && move.hasFlag(MoveFlags.REFLECTABLE)
    && (!!target.getTag(BattlerTagType.MAGIC_COAT) || target.hasAbilityWithAttr("ReflectStatusMoveAbAttr"))
  );
}
