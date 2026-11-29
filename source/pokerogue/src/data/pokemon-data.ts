import { speciesDataRegistry } from "#app/global-species-data-registry";
import type { BattlerTag } from "#data/battler-tags";
import { loadBattlerTag, SerializableBattlerTag } from "#data/battler-tags";
import type { Gender } from "#data/gender";
import type { PokemonSpeciesForm } from "#data/pokemon-species";
import type { TypeDamageMultiplier } from "#data/type";
import type { AbilityId } from "#enums/ability-id";
import type { BerryType } from "#enums/berry-type";
import type { MoveCategory } from "#enums/move-category";
import type { MoveId } from "#enums/move-id";
import type { MoveStyle } from "#enums/move-style";
import type { Nature } from "#enums/nature";
import type { PokemonType, RegularPokemonType } from "#enums/pokemon-type";
import type { SpeciesId } from "#enums/species-id";
import { StatusEffect } from "#enums/status-effect";
import type { Pokemon } from "#field/pokemon";
import { PokemonMove } from "#moves/pokemon-move";
import type { ObtainStatusEffectPhase } from "#phases/obtain-status-effect-phase";
import type { AttackMoveResult } from "#types/attack-move-result";
import type { IllusionData } from "#types/illusion-data";
import type { SerializedSpeciesForm } from "#types/pokemon-common";
import type { TurnMove } from "#types/turn-move";
import type { CoerceNullPropertiesToUndefined } from "#types/type-helpers";

/**
 * Permanent data that can customize a Pokemon in non-standard ways from its Species.
 * Includes abilities, nature, changed types, etc.
 */
export class CustomPokemonData {
  // TODO: Change the default value for all these from -1 to something a bit more sensible
  /** The scale at which to render this Pokemon's sprite. */
  public spriteScale = -1;
  public ability: AbilityId | -1;
  public passive: AbilityId | -1;
  public nature: Nature | -1;
  public types: (RegularPokemonType | null)[];

  constructor(data?: CustomPokemonData | Partial<CustomPokemonData>) {
    this.spriteScale = data?.spriteScale ?? -1;
    this.ability = data?.ability ?? -1;
    this.passive = data?.passive ?? -1;
    this.nature = data?.nature ?? -1;
    this.types = data?.types ?? [];
  }
}

/**
 * Deserialize a pokemon species form from an object containing `id` and `formIdx` properties.
 * @param value - The value to deserialize
 * @returns The `PokemonSpeciesForm` or `null` if the fields could not be properly discerned
 */
function deserializePokemonSpeciesForm(value: SerializedSpeciesForm | PokemonSpeciesForm): PokemonSpeciesForm | null {
  // assume the input was a `SerializedSpeciesForm` to prevent type errors
  let { id, formIdx } = value as Partial<SerializedSpeciesForm>;

  // handle the case where a `PokemonSpeciesForm` was passed in
  if (id == null || formIdx == null) {
    id = value["speciesId"];
    formIdx = value["_formIndex"];
  }

  // If for some reason either of these fields are `null`/`undefined`, we cannot reconstruct the species form
  if (id == null || formIdx == null) {
    return null;
  }

  return speciesDataRegistry.getPokemonSpeciesForm(id, formIdx);
}

interface SerializedIllusionData extends Omit<IllusionData, "fusionSpecies"> {
  /** The id of the illusioned fusion species, or `undefined` if not a fusion */
  fusionSpecies?: SpeciesId | undefined;
}

interface SerializedPokemonSummonData {
  statStages: number[];
  moveQueue: TurnMove[];
  tags: BattlerTag[];
  abilitySuppressed: boolean;
  abilitiesApplied: AbilityId[];
  speciesForm?: SerializedSpeciesForm | undefined;
  fusionSpeciesForm?: SerializedSpeciesForm | undefined;
  ability?: AbilityId | undefined;
  passiveAbility?: AbilityId | undefined;
  gender?: Gender | undefined;
  fusionGender?: Gender | undefined;
  stats: number[];
  moveset?: PokemonMove[] | undefined;
  types: PokemonType[];
  addedType?: PokemonType | undefined;
  illusion?: SerializedIllusionData | undefined;
  berriesEatenLast: BerryType[];
  moveHistory: TurnMove[];
  /** Local fork (2026-11-11), after review: Throat Spray (목스프레이); missing in older saves */
  throatSprayUsed?: boolean | undefined;
}

/**
 * Persistent in-battle data for a {@linkcode Pokemon}.
 * Resets on switch or new battle.
 *
 * @sealed
 */
// TODO: Change these `null`s into `undefined`s to save on storage space (or use custom serialization to skip them entirely)
export class PokemonSummonData {
  /** [Atk, Def, SpAtk, SpDef, Spd, Acc, Eva] */
  public statStages: number[] = [0, 0, 0, 0, 0, 0, 0];
  /**
   * A queue of moves yet to be executed, used by charging, recharging and frenzy moves.
   * @remarks
   * So long as this array is non-empty, this Pokemon's corresponding `CommandPhase`
   * will be skipped over entirely in favor of using the queued move.
   */
  // TODO: Clean up a lot of the code surrounding the move queue.
  public moveQueue: TurnMove[] = [];
  public tags: BattlerTag[] = [];
  public abilitySuppressed = false;
  public abilitiesApplied: Set<AbilityId> = new Set();

  /**
   * Counts the number of hits this Pokemon has taken since switching in
   * @see {@link https://bulbapedia.bulbagarden.net/wiki/Rage_Fist_(move)}
   */
  public hitCount = 0;

  // Overrides for transform and company.
  // TODO: Move these into a separate class & add rage fist hit count
  public speciesForm: PokemonSpeciesForm | null = null;
  public fusionSpeciesForm: PokemonSpeciesForm | null = null;
  public ability: AbilityId | undefined;
  public passiveAbility: AbilityId | undefined;
  public gender: Gender | undefined;
  public fusionGender: Gender | undefined;
  public stats: number[] = [0, 0, 0, 0, 0, 0];
  public moveset: PokemonMove[] | null;

  /**
   * An array containing any temporary {@link https://bulbapedia.bulbagarden.net/wiki/Type_change | typing overrides}
   * the user has been inflicted with, barring any added types from Forest's Curse or Trick-or-Treat.
   */
  // TODO: Review all instances where this is used to ensure that they interact with type-change moves correctly
  public types: PokemonType[] = [];
  /** The "third" type added from Trick-or-Treat or Forest's Curse, if present. */
  public addedType: PokemonType | null = null;

  /** Data pertaining to this pokemon's Illusion, if it has one. */
  public illusion: IllusionData | null = null;
  /** Array containing all berries eaten in the last turn; used by {@linkcode AbilityId.CUD_CHEW} */
  public berriesEatenLast: BerryType[] = [];

  /**
   * An array of all moves this pokemon has used since entering the battle.
   * Used for most moves and abilities that check prior move usage or copy already-used moves.
   */
  // TODO: Rework this into a sort of "global move history" that also allows checking execution order (for Fusion Bolt/Flare)
  public moveHistory: TurnMove[] = [];

  /**
   * Local fork (2026-11-11), after review: whether this Pokémon's Throat Spray (목스프레이) raised its Sp. Atk since it
   * came in. Cleared with the stat stages (switching out, fainting, an arena reset), so a holder that stays on the field
   * cannot add another +1 every wild wave; saved with them (battle-held-items.ts, `tryThroatSpray`).
   */
  public throatSprayUsed = false;

  // Non-serialized fields

  /**
   * The number of turns this pokemon has spent without switching out.
   * @remarks
   * Only currently used for positioning the battle cursor.
   */
  public turnCount = 1;
  /**
   * The number of turns this pokemon has spent in the active position
   * since the start of the wave without switching out.
   * @remarks
   * Used to evaluate "first turn only" condition moves such as Fake Out and First Impression.
   */
  public waveTurnCount = 1;

  constructor(source?: PokemonSummonData | SerializedPokemonSummonData) {
    if (source == null) {
      return;
    }

    // TODO: Rework this into an actual generic function for use elsewhere
    for (const [key, value] of Object.entries(source)) {
      if (value == null && Object.hasOwn(this, key)) {
        continue;
      }

      if (key === "speciesForm" || key === "fusionSpeciesForm") {
        this[key] = deserializePokemonSpeciesForm(value);
        continue;
      }

      if (key === "illusion" && typeof value === "object") {
        // Make a copy so as not to mutate provided value
        const illusionData = {
          ...value,
        };
        if (illusionData.fusionSpecies != null) {
          switch (typeof illusionData.fusionSpecies) {
            case "object":
              illusionData.fusionSpecies = speciesDataRegistry.getSpecies(illusionData.fusionSpecies.speciesId);
              break;
            case "number":
              illusionData.fusionSpecies = speciesDataRegistry.getSpecies(illusionData.fusionSpecies);
              break;
            default:
              illusionData.fusionSpecies = undefined;
          }
        }
        this[key] = illusionData as IllusionData;
        continue;
      }

      if (key === "moveset") {
        this.moveset = value?.map((m: any) => PokemonMove.loadMove(m));
        continue;
      }

      if (key === "tags" && Array.isArray(value)) {
        // load battler tags, discarding any that are not serializable
        this.tags = value
          .map((t: SerializableBattlerTag) => loadBattlerTag(t))
          .filter((t): t is SerializableBattlerTag => t instanceof SerializableBattlerTag);
        continue;
      }

      if (key === "abilitiesApplied") {
        for (const a of value) {
          this.abilitiesApplied.add(a);
        }
        continue;
      }

      this[key] = value;
    }
  }

  /**
   * Serialize this PokemonSummonData to JSON, converting {@linkcode PokemonSpeciesForm} and {@linkcode IllusionData.fusionSpecies}
   * into simpler types instead of serializing all of their fields.
   *
   * @remarks
   * - `IllusionData.fusionSpecies` is serialized as just the species ID
   * - `PokemonSpeciesForm` and `PokemonSpeciesForm.fusionSpeciesForm` are converted into {@linkcode SerializedSpeciesForm} objects
   */
  public toJSON(): SerializedPokemonSummonData {
    // Pokemon species forms are never saved, only the species ID.
    const illusion = this.illusion;
    const speciesForm = this.speciesForm;
    const fusionSpeciesForm = this.fusionSpeciesForm;
    const illusionSpeciesForm = illusion?.fusionSpecies;
    const t = {
      // the "as omit" is required to avoid TS resolving the overwritten properties to "never"
      // We coerce null to undefined in the type, as the for loop below replaces `null` with `undefined`
      ...(this as Omit<
        CoerceNullPropertiesToUndefined<PokemonSummonData>,
        "speciesForm" | "fusionSpeciesForm" | "illusion"
      >),
      speciesForm: speciesForm == null ? undefined : { id: speciesForm.speciesId, formIdx: speciesForm.formIndex },
      fusionSpeciesForm:
        fusionSpeciesForm == null
          ? undefined
          : { id: fusionSpeciesForm.speciesId, formIdx: fusionSpeciesForm.formIndex },
      illusion:
        illusion == null
          ? undefined
          : {
              ...(this.illusion as Omit<typeof illusion, "fusionSpecies">),
              fusionSpecies: illusionSpeciesForm?.speciesId,
            },
      abilitiesApplied: [...this.abilitiesApplied.values()],
      turnCount: undefined,
      waveTurnCount: undefined,
    };
    // Replace `null` with `undefined`, as `undefined` never gets serialized
    for (const [key, value] of Object.entries<unknown>(t)) {
      if (value === null) {
        t[key] = undefined;
      }
    }
    return t;
  }
}

/**
 * Persistent data for a {@linkcode Pokemon}.
 *
 * Resets at the start of a new battle (but not on switch).
 */
export class PokemonBattleData {
  /**
   * Whether this Pokemon has eaten a berry this battle
   * @see {@link https://bulbapedia.bulbagarden.net/wiki/Belch_(move)}
   */
  public hasEatenBerry = false;
  /**
   * Array containing all berries eaten and not yet recovered during this current battle
   * @see {@link https://bulbapedia.bulbagarden.net/wiki/Harvest_(Ability)}
   */
  public berriesEaten: BerryType[] = [];
  /**
   * Local fork (2026-11-19): whether this Pokémon's Illusion (일루전) was spent this battle by a hit; it then enters
   * with its own look until the battle ends or it faints, as Mimikyu's busted Disguise stays busted (C10, the user:
   * "c10 일루전의 효과를 탈 + 랜덤 아군 변신으로 해두기"). Saved with the rest, like the busted Disguise form.
   */
  public illusionUsed = false;
  /**
   * Local fork (2026-11-20): the {@linkcode Pokemon.id | id} of the ally this Pokémon's Illusion picked at the start of
   * this battle; every entry takes that ally's look, even after it faints (the user: "일루전은 전투 시작할 때 모방할
   * 아군을 지정해서 아군들이 죽어도 모방하도록"). `null` before the pick. An id, not the Pokémon or its party slot: slots
   * change with every switch, and the number is saved with the rest, so a reloaded wave keeps the same pick (an older
   * save without it just picks again).
   */
  public illusionAllyId: number | null = null;

  constructor(source?: PokemonBattleData | Partial<PokemonBattleData>) {
    if (source != null) {
      this.hasEatenBerry = source.hasEatenBerry ?? false;
      this.berriesEaten = source.berriesEaten ?? [];
      this.illusionUsed = source.illusionUsed ?? false;
      this.illusionAllyId = typeof source.illusionAllyId === "number" ? source.illusionAllyId : null;
    }
  }
}

/**
 * Temporary data for a {@linkcode Pokemon}.
 *
 * Resets on new wave/battle start (but not on switch).
 */
export class PokemonWaveData {
  /** Whether the pokemon has endured due to an Endure Token */
  public endured = false;
  /**
   * A set of all the abilities this {@linkcode Pokemon} has used in this wave.
   *
   * Used to track once per battle conditions, as well as (hopefully) by the updated AI for move effectiveness.
   */
  public abilitiesApplied: Set<AbilityId> = new Set<AbilityId>();
  /** Whether the pokemon's ability has been revealed or not */
  // TODO: this doesn't account for passives
  public abilityRevealed = false;
  /**
   * Local fork (2026-11-11): how many charging turns this Pokémon's Power Herbs (파워풀허브) skipped this wave; they can
   * skip as many per battle as it holds (the user: "전투당 개수만큼 발동할 수 있고, 최대 2개까지"), battle-held-items.ts
   */
  public powerHerbUses = 0;
  /**
   * Local fork (2026-11-11): whether this Pokémon's Throat Spray (목스프레이) raised its Sp. Atk this wave; it works once
   * per battle (the user: "전투당 한번, 소리 기술 사용 시 특수공격 +1"), battle-held-items.ts. Not saved, like the herb uses.
   * After review, {@linkcode PokemonSummonData.throatSprayUsed} also holds it back while its +1 can still be there.
   */
  public throatSprayUsed = false;
  /**
   * Local fork (2026-11-11), after review: the move history (`summonData.moveHistory`) when this wave began, and
   * {@linkcode moveHistoryLengthAtStart} its length then (`Pokemon.resetWaveData`). Metronome (메트로놈) counts only the
   * moves used since, so a streak starts over every battle like the Power Herb uses (battle-held-items.ts); a history
   * replaced since (switching out clears it) counts in full.
   */
  public moveHistoryAtStart: readonly TurnMove[] | undefined;
  /** Local fork (2026-11-11), after review: the length of {@linkcode moveHistoryAtStart} when this wave began */
  public moveHistoryLengthAtStart = 0;
}

/**
 * Temporary data for a {@linkcode Pokemon}.
 *
 * Resets at the start of a new turn, as well as on switch.
 */
export class PokemonTurnData {
  // #region Move usage-related properties

  // All of these properties can likely go inside a "move-in-flight" object later

  /** How many times the current move should hit the target(s) */
  public hitCount = 0;
  /**
   * - `-1`: Calculate how many hits are left
   * - `0`: Move is finished
   * - `>0`: Move is in process of hitting targets
   * @defaultValue `-1`
   */
  public hitsLeft = -1;
  public totalDamageDealt = 0;
  public singleHitDamageDealt = 0;
  public damageTaken = 0;
  /** An array containing data about attacks received this turn, in FIFO order. */
  public attacksReceived: AttackMoveResult[] = [];
  public statStagesIncreased = false;
  public statStagesDecreased = false;
  public moveEffectiveness: TypeDamageMultiplier | null = null;
  public combiningPledge?: MoveId;
  public failedRunAway = false;
  public joinedRound = false;
  /** Fork: whether this Pokemon executed an attacking move this turn, hit or miss (Life Orb checks it at turn end) */
  public usedAttackMove = false;
  /** Fork: Prism - whether this move use already showed the splash message */
  public prismMessageShown = false;
  /**
   * Fork: Prism - the partner splashed during this move use, for Wimp Out / Emergency Exit after a multi-hit.
   * Local fork (2026-11-27): the partners of the last splash (two in a triple battle)
   */
  public prismPartners: Pokemon[] = [];
  /**
   * Local fork (2026-11-11), after review: the two-turn move that charged instantly this turn (Power Herb / 파워풀허브,
   * Solar Beam in sun ...), set by `MoveChargePhase.end` and read (then cleared) by the `MovePhase` of its attack half,
   * which then skips the status checks the charge already ran (`MovePhase.instantChargeRelease`)
   */
  public instantChargeMove: MoveId | undefined;
  /**
   * Local fork (2026-11-14): passive rebalance. The category the last real (not simulated) damage calculation against
   * this Pokémon used (`Pokemon.getAttackDamage`), with the attacker's id and the move. Toughness (맷집) reads it after
   * the hit, so Photon Geyser / Shell Side Arm / Tera Blast are not worked out again (Shell Side Arm's exact-tie roll
   * would otherwise run once more and could disagree with the damage step).
   */
  public lastHitCategory: { sourceId: number; move: MoveId; category: MoveCategory } | undefined;
  /**
   * Local fork (2026-11-19): the category Shell Side Arm was given in this Pokémon's current move use, by target id.
   * `MoveEffectPhase` opens it when a use starts (kept for every hit of that use); `Pokemon.getMoveCategory` fills and
   * reads it, so an exact physical/special tie is rolled once and the damage step, Tough Claws and every contact check
   * (Rough Skin, Iron Barbs, protection moves, Aftermath …) agree on whether the move made contact.
   */
  public moveUseCategories: { move: MoveId; byTarget: Map<number, MoveCategory> } | undefined;
  /**
   * Local fork (2026-11-20): S1 move styles (강공 / 속공; the user: "기술 선택 후 강공 ... 속공"). The style of this
   * Pokémon's move use in flight, set by its `MovePhase` and cleared by its `MoveEndPhase`; `undefined` for 중공 or when
   * nothing is in flight. `Move.getPriority` and `Move.calculateBattlePower` read it (`src/data/moves/move-style.ts`).
   */
  public moveStyleUse: { move: MoveId; style: MoveStyle } | undefined;
  /**
   * Local fork (2026-11-20): Me First (선취; the user: "구현: ... 선취"). The move Me First made this Pokémon use this
   * turn (`MeFirstAttr`); `Move.calculateBattlePower` gives it x1.5 until the turn ends (Showdown's 1-turn volatile)
   */
  public meFirstMove: MoveId | undefined;

  // #endregion Move usage-related properties

  public acted = false;
  public order: number;
  /** Whether the Pokemon was brought in this turn by a switch action (not an intial encounter/summon) */
  public switchedInThisTurn = false;
  public summonedThisTurn = false;

  // TODO: This effectively only exists for castform/cherrim and is really ugly; revisit after form change rework
  /**
   * Tracker for what abilities have been applied due to form changes during this turn. \
   * Used to prevent infinite loops from form change abilities triggering their own transformation conditions.
   */
  public formChangeAbilitiesApplied = new Set<AbilityId>();

  /**
   * Tracker for a pending status effect.
   *
   * @remarks
   * Set whenever {@linkcode Pokemon.trySetStatus} succeeds in order to prevent subsequent status effects
   * from being applied. \
   * Necessary because the status is not actually set until the {@linkcode ObtainStatusEffectPhase} runs,
   * which may not happen before another status effect is attempted to be applied.
   * @defaultValue `StatusEffect.NONE`
   */
  public pendingStatus: StatusEffect = StatusEffect.NONE;
  /**
   * All berries eaten by this pokemon in this turn.
   * Saved into {@linkcode PokemonSummonData} by Cud Chew on turn end.
   * @see {@linkcode PokemonSummonData.berriesEatenLast}
   */
  public berriesEaten: BerryType[] = [];
}
