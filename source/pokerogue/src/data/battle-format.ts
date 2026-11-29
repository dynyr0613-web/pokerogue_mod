/**
 * Local fork (2026-11-26): the battle format rule, how many Pokémon stand on each side's field (1 single, 2 double,
 * 3 triple), for the Double Battle and Triple Battle challenges (the user: "더블 배틀 챌린지 추가하고, 챌린지 한정 트리플
 * 배틀(트리플 배틀 챌린지에서만)도 추가해보죠"; plan docs/더블_트리플_챌린지_계획_20261126.md).
 *
 * One rule for a new battle and for a reloaded session: `BattleScene.checkIsDouble` decides a new battle with
 * {@linkcode decideFieldSize}, and `BattleScene.getNewBattleProps` reads a saved battle's own double flag with
 * {@linkcode savedBattleDouble} before handing it to the same function, so both agree.
 *
 * Pure on purpose: only enums and numbers, no Phaser and no `globalScene`, so the Session Editor (stage D) can import
 * it and show the format the game will load. The caller passes what the game knows (the wave flags `GameMode` answers,
 * the challenge request, the trainer's flags); nothing here draws a random number except through the caller's
 * {@linkcode FieldSizeInput.rollWildDouble}.
 * @module
 */

import { BattleType } from "#enums/battle-type";
import { Challenges } from "#enums/challenges";
import { FieldPosition } from "#enums/field-position";
import { TrainerSlot } from "#enums/trainer-slot";
import { TrainerVariant } from "#enums/trainer-variant";

/** How many Pokémon stand on each side's field */
export type FieldSize = 1 | 2 | 3;

/**
 * The values of the test override `FIELD_SIZE_OVERRIDE` (`FieldSizeOverride` in overrides.ts). Local fork (2026-11-27):
 * `"triple"` for tests of the triple engine (in the game only the Triple Battle challenge makes triple battles)
 */
export type FieldSizeOverrideValue = "double" | "single" | "even-doubles" | "odd-doubles" | "triple";

/**
 * The largest field the battle engine runs.
 *
 * Local fork (2026-11-27), stage B: 3, the triple engine (six battler slots, BattlerIndex PLAYER 0-2 / ENEMY 3-5), so the
 * Triple Battle challenge's request of 3 gives triple battles. It caps both where a battle's field size is decided
 * ({@linkcode engineFieldSize}) and `Battle.getBattlerCount`.
 */
export const ENGINE_MAX_FIELD_SIZE: FieldSize = 3;

/**
 * The field size a challenge's request runs as, under the engine's cap ({@linkcode ENGINE_MAX_FIELD_SIZE}, which
 * `Battle.getBattlerCount` applies as well; 3 since stage B, so a Triple Battle challenge run gets triple battles).
 * @param requested - The field size the active challenges ask for (1 when none)
 * @returns The field size the battle uses for it
 */
export function engineFieldSize(requested: number): FieldSize {
  if (!(requested >= 2)) {
    return 1;
  }
  return Math.min(Math.floor(requested), ENGINE_MAX_FIELD_SIZE) as FieldSize;
}

/**
 * The field size each battle-format challenge asks for, by challenge id: the Double Battle challenge (100) 2, the
 * Triple Battle challenge (101) 3. The one table for the challenges themselves (`BattleFieldSizeChallenge` in
 * src/data/challenge.ts) and for the Session Editor ({@linkcode challengeFieldSizeOf}), so the two never drift apart.
 */
export const CHALLENGE_FIELD_SIZES: Readonly<Partial<Record<Challenges, FieldSize>>> = {
  [Challenges.DOUBLE_BATTLE]: 2,
  [Challenges.TRIPLE_BATTLE]: 3,
};

/**
 * The field size a run's challenges ask for, from the saved challenge list alone (no `globalScene`): the biggest
 * {@linkcode CHALLENGE_FIELD_SIZES} entry among the challenges that are on (value other than 0), 1 when none is (so a
 * save with both on asks for 3). It is the request, as `getChallengeFieldSize` (challenge-utils.ts) answers in the
 * game; the engine's cap applies where the battle format is decided ({@linkcode engineFieldSize}).
 * @param challenges - The run's challenges (`GameMode.challenges`, or a session's saved `{ id, value }` list)
 */
export function challengeFieldSizeOf(challenges: readonly { readonly id: number; readonly value: number }[]): number {
  let fieldSize = 1;
  for (const { id, value } of challenges) {
    const size = CHALLENGE_FIELD_SIZES[id as Challenges];
    if (value !== 0 && size != null && size > fieldSize) {
      fieldSize = size;
    }
  }
  return fieldSize;
}

/** What {@linkcode decideFieldSize} reads */
export interface FieldSizeInput {
  /** The type of the battle (a Mystery Encounter wave starts single, see {@linkcode decideMysteryEncounterFieldSize}) */
  readonly battleType: BattleType;
  /** The wave number */
  readonly waveIndex: number;
  /**
   * The field size the active challenges ask for at this wave (1 when none): `getChallengeFieldSize` in
   * challenge-utils.ts, or {@linkcode challengeFieldSizeOf} from a saved challenge list; capped here by
   * {@linkcode engineFieldSize}
   */
  readonly challengeFieldSize: number;
  /** Whether this is the Endless raid wave (`isEndlessRaidWave`): two of the player's against one boss */
  readonly isRaidWave: boolean;
  /** `GameMode.isWaveFinal`: Classic / Challenge 200, Daily 50, every 250th Endless wave */
  readonly isFinalWave: boolean;
  /** `GameMode.isEndlessBoss`: every 50th Endless wave */
  readonly isEndlessBoss: boolean;
  /** The test override `FIELD_SIZE_OVERRIDE` (`null` in the game) */
  readonly override?: FieldSizeOverrideValue | null | undefined;
  /**
   * A fixed battle's double flag, or a saved battle's ({@linkcode savedBattleDouble}); `undefined` when neither
   * decides
   */
  readonly forcedDouble?: boolean | undefined;
  /** The trainer's variant, for a trainer battle */
  readonly trainerVariant?: TrainerVariant | undefined;
  /**
   * Draws the standard wild double chance. Called only for a new wild battle that nothing above decides, so the draw
   * happens exactly where it always did (and never in a challenge run that asks for a bigger field).
   */
  readonly rollWildDouble?: (() => boolean) | undefined;
}

/** The field size the test override forces at this wave, `undefined` when it is off */
function overrideFieldSize(
  override: FieldSizeOverrideValue | null | undefined,
  waveIndex: number,
): FieldSize | undefined {
  switch (override) {
    case "double":
      return 2;
    case "single":
      return 1;
    case "even-doubles":
      return waveIndex % 2 === 0 ? 2 : 1;
    case "odd-doubles":
      return waveIndex % 2 === 1 ? 2 : 1;
    case "triple":
      return 3;
    default:
      return;
  }
}

/**
 * The field size of a battle, in the order the game always used (`BattleScene.checkIsDouble`), with the challenge's
 * request added:
 * 1. the Endless raid wave (wild) is always double;
 * 2. the test override;
 * 3. a Mystery Encounter wave starts single (its battle takes the challenge's size when it begins);
 * 4. the Double / Triple Battle challenge: every other battle, the classic final boss and fixed battles included
 *    (the user: "관장·라이벌·사천왕·챔피언 ... 최종 보스(무한다이노)까지 모두 더블/트리플");
 * 5. final waves and Endless boss waves are single;
 * 6. a fixed or saved battle's own flag;
 * 7. a new wild battle draws the double chance, a trainer battle follows the trainer's variant.
 *
 * Without a challenge the result and the draw are exactly what the game did before.
 */
export function decideFieldSize(input: FieldSizeInput): FieldSize {
  if (input.isRaidWave && input.battleType === BattleType.WILD) {
    return 2;
  }

  const overridden = overrideFieldSize(input.override, input.waveIndex);
  if (overridden != null) {
    return overridden;
  }

  if (input.battleType === BattleType.MYSTERY_ENCOUNTER) {
    return 1;
  }

  const challengeSize = engineFieldSize(input.challengeFieldSize);
  if (challengeSize > 1) {
    return challengeSize;
  }

  if (input.isFinalWave || input.isEndlessBoss) {
    return 1;
  }

  if (input.forcedDouble != null) {
    return input.forcedDouble ? 2 : 1;
  }

  if (input.battleType === BattleType.WILD) {
    return input.rollWildDouble?.() ? 2 : 1;
  }
  return input.trainerVariant === TrainerVariant.DOUBLE ? 2 : 1;
}

/** What a saved session says about its battle, for {@linkcode savedBattleDouble} */
export interface SavedBattleShape {
  readonly battleType: BattleType;
  /** How many enemies the session saved */
  readonly enemyCount: number;
  /** The trainer's config `doubleOnly` (a pair that is never alone) */
  readonly trainerDoubleOnly?: boolean | undefined;
  /** The trainer's config `hasDouble` (has a pair variant) */
  readonly trainerHasDouble?: boolean | undefined;
  /** The saved trainer variant */
  readonly trainerVariant?: TrainerVariant | undefined;
}

/**
 * The double flag a saved battle carries (`BattleScene.getNewBattleProps`): a wild battle with more than one saved
 * enemy, a pair trainer, never a Mystery Encounter (it starts again from its first screen).
 * @returns The flag, `undefined` for a battle type that has none
 */
export function savedBattleDouble(saved: SavedBattleShape): boolean | undefined {
  switch (saved.battleType) {
    case BattleType.WILD:
      return saved.enemyCount > 1;
    case BattleType.TRAINER:
      return !!saved.trainerDoubleOnly || (!!saved.trainerHasDouble && saved.trainerVariant === TrainerVariant.DOUBLE);
    case BattleType.MYSTERY_ENCOUNTER:
      return false;
    default:
      return;
  }
}

/**
 * The field size a saved session loads with: {@linkcode decideFieldSize} fed with {@linkcode savedBattleDouble}, as
 * the game does on load (for the Session Editor, stage D).
 */
export function fieldSizeOfSavedBattle(
  saved: SavedBattleShape,
  context: Omit<FieldSizeInput, "battleType" | "forcedDouble" | "trainerVariant" | "rollWildDouble">,
): FieldSize {
  return decideFieldSize({
    ...context,
    battleType: saved.battleType,
    forcedDouble: savedBattleDouble(saved),
    trainerVariant: saved.trainerVariant,
  });
}

/**
 * The field size of a Mystery Encounter's battle: the challenge's size on the player's side, else what the encounter
 * asks for (the user: "미스터리 인카운터: 내 쪽 필드는 2·3칸. 적 수는 인카운터가 정한 대로").
 * @param challengeFieldSize - The field size the active challenges ask for (1 when none)
 * @param encounterDouble - Whether the encounter itself makes the battle double
 */
export function decideMysteryEncounterFieldSize(challengeFieldSize: number, encounterDouble: boolean): FieldSize {
  return Math.max(engineFieldSize(challengeFieldSize), encounterDouble ? 2 : 1) as FieldSize;
}

/**
 * How many wild Pokémon a new wild battle brings: one per field slot, except the Endless raid's lone boss and, under a
 * challenge, the final boss, who stays alone against the player's full field (the user: "최종 보스: 1페이즈부터
 * 2대1·3대1").
 */
export function wildEnemyCount(input: {
  readonly fieldSize: FieldSize;
  readonly isRaidWave: boolean;
  readonly isFinalWave: boolean;
  readonly challengeFieldSize: number;
}): number {
  if (input.fieldSize < 2 || input.isRaidWave) {
    return 1;
  }
  if (input.isFinalWave && engineFieldSize(input.challengeFieldSize) > 1) {
    return 1;
  }
  return input.fieldSize;
}

/**
 * Local fork (2026-11-27): where a Pokémon in field slot `fieldIndex` stands (`Pokemon.setFieldPosition`), the one
 * layout table for summons, switches and the field's compaction:
 * - single field, or the only Pokémon of its side able to fight: the centre;
 * - double field: slot 0 left, slot 1 right (as always);
 * - triple field: slot 0 / 1 / 2 at the triple left / centre / right spots (provisional offsets, stage C tunes them);
 *   a lone survivor stands in the centre (the user: "한쪽이 1마리만 남으면 가운데로 모음(더블과 같은 방식)").
 * @param fieldIndex - The Pokémon's field index
 * @param fieldSize - The battle's field size (`Battle.getBattlerCount`)
 * @param availableCount - How many Pokémon of that side can still fight (party members allowed in battle)
 */
export function fieldPositionFor(fieldIndex: number, fieldSize: number, availableCount: number): FieldPosition {
  if (fieldSize < 3) {
    if (fieldIndex === 1) {
      return FieldPosition.RIGHT;
    }
    return fieldSize < 2 || availableCount === 1 ? FieldPosition.CENTER : FieldPosition.LEFT;
  }
  if (availableCount === 1) {
    return FieldPosition.CENTER;
  }
  return TRIPLE_FIELD_POSITIONS[fieldIndex] ?? FieldPosition.CENTER;
}

/** Local fork (2026-11-27): the triple field's spots by field index */
export const TRIPLE_FIELD_POSITIONS: readonly FieldPosition[] = [
  FieldPosition.TRIPLE_LEFT,
  FieldPosition.TRIPLE_CENTER,
  FieldPosition.TRIPLE_RIGHT,
];

/**
 * Local fork (2026-11-27): which trainer of an enemy trainer battle sends out the Pokémon of field slot `fieldIndex`
 * (the name in "X sent out Y", whose reserve replaces it): a pair trainer's slots alternate trainer / partner / trainer,
 * as its party does (`Trainer.genPartyMember`, `PokemonData.toPokemon`: even indexes the trainer's, odd ones the
 * partner's), so in a triple battle the trainer holds slots 0 and 2 (the user: "pair trainers alternate
 * trainer/partner/trainer slots and reserves are chosen per trainer slot"). Slot 0 the trainer and slot 1 the partner
 * as always; a lone trainer has one name for both, and `Trainer.getNextSummonIndex` ignores the slot for it.
 * @param fieldIndex - The field index of the enemy's slot
 */
export function trainerSlotOfField(fieldIndex: number): TrainerSlot {
  return fieldIndex % 2 ? TrainerSlot.TRAINER_PARTNER : TrainerSlot.TRAINER;
}
