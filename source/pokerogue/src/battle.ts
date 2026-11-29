import { DAILY_BOSS_LEVEL } from "#app/constants";
import type { GameMode } from "#app/game-mode";
import { globalScene } from "#app/global-scene";
import { settings } from "#app/global-settings-manager";
import {
  applyEndlessEnemyLevelFactor,
  getEndlessEnemyLevelFactor,
  getEndlessLevelBonus,
} from "#balance/endless-level-scaling";
import { ENGINE_MAX_FIELD_SIZE, type FieldSize, wildEnemyCount } from "#data/battle-format"; // Local fork (2026-11-26)
import { isDailyFinalBoss } from "#data/daily-seed-utils";
import { isEndlessRaidWave } from "#data/endless-raid";
import { ArenaTagType } from "#enums/arena-tag-type";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { BiomeId } from "#enums/biome-id";
import { Command } from "#enums/command";
import { MoveId } from "#enums/move-id";
import type { MoveStyle } from "#enums/move-style";
import { MysteryEncounterMode } from "#enums/mystery-encounter-mode";
import type { MysteryEncounterType } from "#enums/mystery-encounter-type";
import type { PokeballType } from "#enums/pokeball";
import { SpeciesFormKey } from "#enums/species-form-key";
import { SpeciesId } from "#enums/species-id";
import { TrainerType } from "#enums/trainer-type";
import { TrainerVariant } from "#enums/trainer-variant";
import type { EnemyPokemon, PlayerPokemon, Pokemon } from "#field/pokemon";
import { Trainer } from "#field/trainer";
import { MoneyMultiplierModifier, type PokemonHeldItemModifier } from "#modifiers/modifier";
import type { CustomModifierSettings } from "#modifiers/modifier-type";
import type { MysteryEncounter } from "#mystery-encounters/mystery-encounter";
import { trainerConfigs } from "#trainers/trainer-config";
import type { NewBattleResolvedProps } from "#types/new-battle-props";
import type { TurnMove } from "#types/turn-move";
import {
  isBetween,
  NumberHolder,
  randInt,
  randomString,
  randSeedFloat,
  randSeedInt,
  randSeedItem,
  shiftCharCodes,
} from "#utils/common";
import { getEnumValues } from "#utils/enums";
import { randSeedUniqueItem } from "#utils/random";
import i18next from "i18next";
import Phaser from "phaser";

export interface TurnCommand {
  command: Command;
  cursor?: number | undefined;
  move?: TurnMove;
  targets?: BattlerIndex[];
  skip?: boolean;
  args?: any[];
  /**
   * Local fork (2026-11-20): S1 move styles. The style the player chose for this FIGHT command's move (강공 / 속공; the
   * user: "기술 선택 후 강공 ... 속공"); `undefined` for 중공. Only the `MovePhase` made from this command uses it
   * (`TurnStartPhase`; `src/data/moves/move-style.ts`).
   */
  moveStyle?: MoveStyle | undefined;
  /**
   * Local fork (2026-11-20): held-item moves (1.2.0 D5). The key of the held item the player chose for this FIGHT
   * command's Trick / Switcheroo (to give), Fling (to throw) or Natural Gift (the berry); the user: "트릭/바꿔치기(주는
   * 템은 선택 ...), 내던지기(도구 선택), 자연의은혜(나무열매 선택 ...)". `undefined` for every other command; the move
   * reads it (`getCommandedHeldItemKey`, src/data/moves/held-item-moves.ts).
   */
  heldItemKey?: string | undefined;
}

export interface FaintLogEntry {
  pokemon: Pokemon;
  turn: number;
}

interface TurnCommands {
  [key: number]: TurnCommand | null;
}

export class Battle {
  protected gameMode: GameMode;
  public waveIndex: number;
  public battleType: BattleType;
  public trainer: Trainer | null;
  public enemyLevels: number[] | undefined;
  public enemyParty: EnemyPokemon[] = [];
  public seenEnemyPartyMemberIds: Set<number> = new Set<number>();
  /**
   * Local fork (2026-11-26): how many Pokémon stand on each side's field: 1 single, 2 double, 3 triple (the Triple Battle
   * challenge; local fork (2026-11-27): the engine runs three per side since stage B, `ENGINE_MAX_FIELD_SIZE` in
   * src/data/battle-format.ts)
   */
  public fieldSize: FieldSize = 1;
  /**
   * Local fork (2026-11-26): the field size the run's challenges asked for at this battle's wave (1 without the Double /
   * Triple Battle challenges)
   */
  public readonly challengeFieldSize: number;
  /**
   * Local fork (2026-11-26): the number of wild Pokémon at the start of this battle's enemy party that are a challenge
   * boss wave's boss; the rest of the field are normal wild Pokémon (the user: "보스 웨이브(10의 배수 야생 보스): 보스 1 +
   * 일반 야생 포켓몬"). `Infinity` (no limit) everywhere else.
   */
  private readonly wildBossLimit: number = Number.POSITIVE_INFINITY;

  /**
   * Whether two or more Pokémon stand on each side's field. Local fork (2026-11-26): kept as `fieldSize >= 2` for every
   * existing double-battle check; setting it `true` keeps a triple field, `false` makes the field single.
   */
  public get double(): boolean {
    return this.fieldSize >= 2;
  }
  public set double(value: boolean) {
    if (!value) {
      this.fieldSize = 1;
    } else if (this.fieldSize < 2) {
      this.fieldSize = 2;
    }
  }
  public started = false;
  public enemySwitchCounter = 0;
  public turn = 0;
  public preTurnCommands: TurnCommands;
  public turnCommands: TurnCommands;
  public playerParticipantIds: Set<number> = new Set<number>();
  public battleScore = 0;
  public postBattleLoot: PokemonHeldItemModifier[] = [];
  public escapeAttempts = 0;
  /**
   * A tracker of the last {@linkcode MoveId} successfully used this battle.
   */
  public lastMove: MoveId = MoveId.NONE;
  /**
   * Local fork (2026-11-18): the Max / G-Max / Z move {@linkcode lastMove}'s slot was used as, when it was converted
   * (move-transform.ts), else `undefined`; read where the move's own effect matters (`SwitchSummonPhase`: a Max move
   * made from U-turn does not switch out)
   */
  public lastMoveUsedAs: MoveId | undefined;
  public battleSeed: string = randomString(16, true);
  private battleSeedState: string | null = null;
  public moneyScattered = 0;
  // TODO: These trackers are only used for Sticky Web + Mirror Armor edge cases
  // and are abhorrently janky.
  /** Primarily for double battles, keeps track of last enemy and player pokemon that triggered its ability or used a move */
  public lastEnemyInvolved: number;
  public lastPlayerInvolved: number;
  public lastUsedPokeball: PokeballType | null = null;
  /**
   * Saves the number of times a Pokemon on the enemy's side has fainted during this battle.
   * This is saved here since we encounter a new enemy every wave.
   * {@linkcode globalScene.arena.playerFaints} is the corresponding faint counter for the player and needs to be save across waves (reset every arena encounter).
   */
  public enemyFaints = 0;
  public playerFaintsHistory: FaintLogEntry[] = [];
  public enemyFaintsHistory: FaintLogEntry[] = [];

  public mysteryEncounterType?: MysteryEncounterType | undefined;
  /** If the current battle is a Mystery Encounter, this will always be defined */
  public mysteryEncounter?: MysteryEncounter | undefined;

  /**
   * Tracker for whether the last run attempt failed.
   * @defaultValue `false`
   */
  public failedRunAway = false;

  public successfulRun = false;

  constructor(
    gameMode: GameMode,
    {
      waveIndex,
      battleType,
      trainer,
      mysteryEncounterType,
      double = false,
      fieldSize,
      challengeFieldSize = 1,
    }: NewBattleResolvedProps,
  ) {
    this.gameMode = gameMode;
    this.waveIndex = waveIndex;
    this.battleType = battleType;
    this.trainer = trainer ?? null;
    this.mysteryEncounterType = mysteryEncounterType;
    // Local fork (2026-11-26): the field size `BattleScene.checkIsDouble` decided, else 1 or 2 from `double`
    this.fieldSize = fieldSize ?? (double ? 2 : 1);
    this.challengeFieldSize = challengeFieldSize;

    // Local fork (2026-11-08): a standard Endless / Spliced Endless trainer battle (new or reloaded, not a Mystery
    // Encounter's trainer) fills the trainer's party up to the wave's minimum size (endless-trainer-party.ts)
    if (trainer && battleType === BattleType.TRAINER && gameMode.isEndless) {
      trainer.forkEndlessFillWave = waveIndex;
    }

    // Local fork (2026-11-26): under the Double / Triple Battle challenge a lone trainer sends out a full field at once,
    // so its party has at least one member per field slot (the user: "혼자인 트레이너는 2·3마리를 동시에 내보내고 파티를
    // 최소 2·3마리로 채운다"); a pair trainer already has two
    if (trainer && battleType === BattleType.TRAINER && challengeFieldSize > 1) {
      trainer.challengeMinPartySize = this.fieldSize;
    }

    // Local fork (2026-11-17): the raid is two against one: a double battle with a single boss (endless-raid.ts).
    // Local fork (2026-11-26): one wild Pokémon per field slot (wildEnemyCount, src/data/battle-format.ts), and under a
    // challenge the final boss stays alone against the player's full field (the user: "최종 보스: 1페이즈부터 2대1·3대1")
    const wildCount = wildEnemyCount({
      fieldSize: this.fieldSize,
      isRaidWave: isEndlessRaidWave(gameMode, waveIndex),
      isFinalWave: gameMode.isWaveFinal(waveIndex),
      challengeFieldSize,
    });
    // Local fork (2026-11-26): a boss wave under the challenge is one boss and normal wild Pokémon (the user: "보스
    // 웨이브(10의 배수 야생 보스): 보스 1 + 일반 야생 포켓몬"), who take the wave's normal wild level
    if (battleType === BattleType.WILD && challengeFieldSize > 1 && gameMode.isBoss(waveIndex) && wildCount > 1) {
      this.wildBossLimit = 1;
    }

    this.enemyLevels =
      battleType === BattleType.TRAINER
        ? trainer?.getPartyLevels(this.waveIndex)
        : // TODO: Remove array.fill.map
          new Array(wildCount).fill(null).map((_, e) => this.getLevelForWave(!this.isWildBossSlot(e)));
  }

  /**
   * Local fork (2026-11-26): whether the wild Pokémon at `index` of a new wild battle may be the wave's boss: every one
   * of them, except the normal wild Pokémon beside a challenge boss wave's boss ({@linkcode wildBossLimit})
   * @param index - The index in the enemy party
   */
  public isWildBossSlot(index: number): boolean {
    return index < this.wildBossLimit;
  }

  public get isClassicFinalBoss(): boolean {
    return this.gameMode.isClassic && this.gameMode.isWaveFinal(this.waveIndex);
  }

  /**
   * @param asNormalWild - Local fork (2026-11-26): the level of a normal wild Pokémon of this wave even on a boss wave
   * (the normal wild Pokémon beside a challenge boss wave's boss); `false` (the default) as before
   */
  public getLevelForWave(asNormalWild = false): number {
    if (isDailyFinalBoss(this.waveIndex)) {
      return DAILY_BOSS_LEVEL;
    }
    const levelWaveIndex = this.gameMode.getWaveForDifficulty(this.waveIndex);
    const baseLevel = 1 + levelWaveIndex / 2 + Math.pow(levelWaveIndex / 25, 2);
    const bossMultiplier = 1.2;
    // Local fork (2026-11-13): 08 명세 4번, past Endless wave 500 the Candy Jar term S(w) is added to the final level,
    // after the boss x1.2 (endless-level-scaling.ts); 0 in every other case
    const endlessLevelBonus = getEndlessLevelBonus(this.gameMode, levelWaveIndex);
    // Local fork (2026-11-13): from Endless battle wave 4000 the final level is multiplied by f = max(1, P / C) ^ 0.5
    // (09 명세 1번 square-root damping), P the player's highest party level, C the wave's EXP level cap
    // (endless-level-scaling.ts; the user: "4000웨이브 정도부턴
    // 레벨 스케일링을 플레이어에게 맞춰보죠, 적의 에이스 포켓몬이 플레이어의 가장 높은 레벨의 포켓몬의 레벨에 비례하도록");
    // exactly 1 (no change) in every other case. It draws no random number.
    // Local fork (2026-11-18): from battle wave 1000 and two-sided: max(0.8, 0.9637 x (P / C) ^ 0.6) for every P, under 1
    // below about 1.064 x C (option 다; the user: "초보에게는 조금더 낮고, 고수에게는 좀더 높은 레벨의 상대가 나오도록")
    const playerFollowFactor = getEndlessEnemyLevelFactor(this.gameMode, this.waveIndex);

    if (this.gameMode.isBoss(this.waveIndex) && !asNormalWild) {
      // Local fork (2026-11-13): + S(w) before the 250-wave rounding, so those bosses stay on a multiple of 25
      const ret = Math.floor(baseLevel * bossMultiplier) + endlessLevelBonus;
      if (this.isClassicFinalBoss || !(this.waveIndex % 250)) {
        // Local fork (2026-11-13): x f before the rounding too, so they still land on a multiple of 25
        return Math.ceil(applyEndlessEnemyLevelFactor(ret, playerFollowFactor) / 25) * 25;
      }
      let levelOffset = 0;
      if (!this.gameMode.isWaveFinal(this.waveIndex)) {
        levelOffset = Math.round(Phaser.Math.RND.realInRange(-1, 1) * Math.floor(levelWaveIndex / 10));
      }
      return applyEndlessEnemyLevelFactor(ret + levelOffset, playerFollowFactor); // Local fork (2026-11-13): x f
    }

    let levelOffset = 0;

    const deviation = 10 / levelWaveIndex;
    levelOffset = Math.abs(this.randSeedGaussForLevel(deviation));

    // Local fork (2026-11-13): + S(w), then x f
    return applyEndlessEnemyLevelFactor(
      Math.max(Math.round(baseLevel + levelOffset), 1) + endlessLevelBonus,
      playerFollowFactor,
    );
  }

  randSeedGaussForLevel(value: number): number {
    let rand = 0;
    for (let i = value; i > 0; i--) {
      rand += randSeedFloat();
    }
    return rand / value;
  }

  getBattlerCount(): number {
    // Local fork (2026-11-26): the field size, under the same engine cap that decides it (ENGINE_MAX_FIELD_SIZE,
    // src/data/battle-format.ts: 3 since stage B, 2026-11-27)
    return Math.min(this.fieldSize, ENGINE_MAX_FIELD_SIZE);
  }

  incrementTurn(): void {
    this.turn++;
    this.turnCommands = Object.fromEntries(getEnumValues(BattlerIndex).map(bt => [bt, null]));
    this.preTurnCommands = Object.fromEntries(getEnumValues(BattlerIndex).map(bt => [bt, null]));
    this.battleSeedState = null;
  }

  /**
   * Local fork (2026-11-27): marks the turn commands of the player's field slots before `fieldIndex` as skipped, as a
   * ball throw or running away does for the Pokémon that chose before it (one slot in a double battle, two in a triple
   * battle). A slot with no command this turn (not on the field) is left alone.
   * @param fieldIndex - The field index of the Pokémon that threw the ball or ran
   */
  skipPlayerCommandsBefore(fieldIndex: number): void {
    for (let i = BattlerIndex.PLAYER; i < fieldIndex; i++) {
      const command = this.turnCommands[i];
      if (command) {
        command.skip = true;
      }
    }
  }

  /**
   * Local fork (2026-11-27): the BALL or RUN command one of the player's field slots before `fieldIndex` chose this
   * turn (the whole turn ends with it, so the later slots choose nothing), `undefined` when none did
   * @param fieldIndex - The field index of the Pokémon choosing now
   */
  getEarlierPlayerBallOrRun(fieldIndex: number): Command.BALL | Command.RUN | undefined {
    for (let i = fieldIndex - 1; i >= BattlerIndex.PLAYER; i--) {
      const command = this.turnCommands[i]?.command;
      if (command === Command.BALL || command === Command.RUN) {
        return command;
      }
    }
    return;
  }

  addParticipant(playerPokemon: PlayerPokemon): void {
    this.playerParticipantIds.add(playerPokemon.id);
  }

  removeFaintedParticipant(playerPokemon: PlayerPokemon): void {
    this.playerParticipantIds.delete(playerPokemon.id);
  }

  addPostBattleLoot(enemyPokemon: EnemyPokemon): void {
    this.postBattleLoot.push(
      ...(globalScene.findModifiers(
        m => m.is("PokemonHeldItemModifier") && m.pokemonId === enemyPokemon.id && m.isTransferable,
        false,
      ) as PokemonHeldItemModifier[]),
    );
  }

  pickUpScatteredMoney(): void {
    const moneyAmount = new NumberHolder(globalScene.currentBattle.moneyScattered);
    globalScene.applyModifiers(MoneyMultiplierModifier, true, moneyAmount);

    if (globalScene.arena.getTag(ArenaTagType.HAPPY_HOUR)) {
      moneyAmount.value *= 2;
    }

    globalScene.addMoney(moneyAmount.value);

    const userLocale = navigator.language || "en-US";
    const formattedMoneyAmount = moneyAmount.value.toLocaleString(userLocale);
    const message = i18next.t("battle:moneyPickedUp", {
      moneyAmount: formattedMoneyAmount,
    });
    globalScene.phaseManager.queueMessage(message, undefined, true);

    globalScene.currentBattle.moneyScattered = 0;
  }

  addBattleScore(): void {
    let partyMemberTurnMultiplier = globalScene.getEnemyParty().length / 2 + 0.5;
    if (this.double) {
      partyMemberTurnMultiplier /= 1.5;
    }
    for (const p of globalScene.getEnemyParty()) {
      if (p.isBoss()) {
        partyMemberTurnMultiplier *= p.bossSegments / 1.5 / globalScene.getEnemyParty().length;
      }
    }
    const turnMultiplier = Phaser.Tweens.Builders.GetEaseFunction("Sine.easeIn")(
      1 - Math.min(this.turn - 2, 10 * partyMemberTurnMultiplier) / (10 * partyMemberTurnMultiplier),
    );
    const finalBattleScore = Math.ceil(this.battleScore * turnMultiplier);
    globalScene.score += finalBattleScore;
    console.log(
      `Battle Score: ${finalBattleScore} (${this.turn - 1} Turns x${Math.floor(turnMultiplier * 100) / 100})`,
    );
    console.log(`Total Score: ${globalScene.score}`);
    globalScene.updateScoreText();
  }

  getBgmOverride(): string | null {
    if (this.isBattleMysteryEncounter() && this.mysteryEncounter?.encounterMode === MysteryEncounterMode.DEFAULT) {
      // Music is overridden for MEs during ME onInit()
      // Should not use any BGM overrides before swapping from DEFAULT mode
      return null;
    }
    if (
      this.battleType === BattleType.TRAINER
      || this.mysteryEncounter?.encounterMode === MysteryEncounterMode.TRAINER_BATTLE
    ) {
      if (!this.started && this.trainer?.config.encounterBgm && this.trainer.getEncounterMessages().length > 0) {
        return `encounter_${this.trainer.getEncounterBgm()}`;
      }
      if (!settings.musicPreferenceAllGens) {
        return this.trainer?.getBattleBgm() ?? null;
      }
      return this.trainer?.getMixedBattleBgm() ?? null;
    }
    if (this.gameMode.isClassic) {
      if (isBetween(this.waveIndex, 191, 194)) {
        return "end";
      }
      if (isBetween(this.waveIndex, 196, 199)) {
        return "end_summit";
      }
    }
    const wildOpponents = globalScene.getEnemyParty();
    for (const pokemon of wildOpponents) {
      if (this.isClassicFinalBoss) {
        if (pokemon.species.getFormSpriteKey(pokemon.formIndex) === SpeciesFormKey.ETERNAMAX) {
          return "battle_final";
        }
        return "battle_final_encounter";
      }
      if (
        pokemon.species.legendary
        || pokemon.species.subLegendary
        || pokemon.species.mythical
        || (pokemon.species.category.startsWith("Paradox") && globalScene.arena.biomeId !== BiomeId.END)
      ) {
        if (!settings.musicPreferenceAllGens) {
          switch (pokemon.species.speciesId) {
            case SpeciesId.ARTICUNO:
            case SpeciesId.ZAPDOS:
            case SpeciesId.MOLTRES:
            case SpeciesId.MEWTWO:
            case SpeciesId.MEW:
              return "battle_legendary_mew";
            case SpeciesId.REGIROCK:
            case SpeciesId.REGICE:
            case SpeciesId.REGISTEEL:
            case SpeciesId.REGIGIGAS:
            case SpeciesId.REGIDRAGO:
            case SpeciesId.REGIELEKI:
              return "battle_legendary_regis_g5";
            case SpeciesId.KYUREM:
              return "battle_legendary_kyurem";
            default:
              if (pokemon.species.legendary) {
                return "battle_legendary_res_zek";
              }
              return "battle_legendary_unova";
          }
        }
        if (settings.musicPreferenceAllGens) {
          switch (pokemon.species.speciesId) {
            case SpeciesId.ARTICUNO:
            case SpeciesId.ZAPDOS:
            case SpeciesId.MOLTRES:
            case SpeciesId.MEWTWO:
            case SpeciesId.MEW:
              return "battle_legendary_kanto";
            case SpeciesId.RAIKOU:
              return "battle_legendary_raikou";
            case SpeciesId.ENTEI:
              return "battle_legendary_entei";
            case SpeciesId.SUICUNE:
              return "battle_legendary_suicune";
            case SpeciesId.LUGIA:
              return "battle_legendary_lugia";
            case SpeciesId.HO_OH:
              return "battle_legendary_ho_oh";
            case SpeciesId.REGIROCK:
            case SpeciesId.REGICE:
            case SpeciesId.REGISTEEL:
            case SpeciesId.REGIGIGAS:
            case SpeciesId.REGIDRAGO:
            case SpeciesId.REGIELEKI:
              return "battle_legendary_regis_g6";
            case SpeciesId.GROUDON:
            case SpeciesId.KYOGRE:
              if (pokemon.getFormKey() === SpeciesFormKey.PRIMAL) {
                return "battle_legendary_gro_kyo";
              }
              return "battle_legendary_rayquaza";
            case SpeciesId.RAYQUAZA:
              return "battle_legendary_rayquaza";
            case SpeciesId.DEOXYS:
              return "battle_legendary_deoxys";
            case SpeciesId.UXIE:
            case SpeciesId.MESPRIT:
            case SpeciesId.AZELF:
              return "battle_legendary_lake_trio";
            case SpeciesId.HEATRAN:
            case SpeciesId.CRESSELIA:
            case SpeciesId.DARKRAI:
            case SpeciesId.SHAYMIN:
              return "battle_legendary_sinnoh";
            case SpeciesId.DIALGA:
            case SpeciesId.PALKIA:
              if (pokemon.getFormKey() === SpeciesFormKey.ORIGIN) {
                return "battle_legendary_origin_forme";
              }
              return "battle_legendary_dia_pal";
            case SpeciesId.GIRATINA:
              return "battle_legendary_giratina";
            case SpeciesId.ARCEUS:
              return "battle_legendary_arceus";
            case SpeciesId.COBALION:
            case SpeciesId.TERRAKION:
            case SpeciesId.VIRIZION:
            case SpeciesId.KELDEO:
            case SpeciesId.TORNADUS:
            case SpeciesId.LANDORUS:
            case SpeciesId.THUNDURUS:
            case SpeciesId.MELOETTA:
            case SpeciesId.GENESECT:
              return "battle_legendary_unova";
            case SpeciesId.KYUREM:
              return "battle_legendary_kyurem";
            case SpeciesId.XERNEAS:
            case SpeciesId.YVELTAL:
            case SpeciesId.ZYGARDE:
              return "battle_legendary_xern_yvel";
            case SpeciesId.TAPU_KOKO:
            case SpeciesId.TAPU_LELE:
            case SpeciesId.TAPU_BULU:
            case SpeciesId.TAPU_FINI:
              return "battle_legendary_tapu";
            case SpeciesId.COSMOG:
            case SpeciesId.COSMOEM:
            case SpeciesId.SOLGALEO:
            case SpeciesId.LUNALA:
              return "battle_legendary_sol_lun";
            case SpeciesId.NECROZMA:
              switch (pokemon.getFormKey()) {
                case "dusk-mane":
                case "dawn-wings":
                  return "battle_legendary_dusk_dawn";
                case "ultra":
                  return "battle_legendary_ultra_nec";
                default:
                  return "battle_legendary_sol_lun";
              }
            case SpeciesId.NIHILEGO:
            case SpeciesId.PHEROMOSA:
            case SpeciesId.BUZZWOLE:
            case SpeciesId.XURKITREE:
            case SpeciesId.CELESTEELA:
            case SpeciesId.KARTANA:
            case SpeciesId.GUZZLORD:
            case SpeciesId.POIPOLE:
            case SpeciesId.NAGANADEL:
            case SpeciesId.STAKATAKA:
            case SpeciesId.BLACEPHALON:
              return "battle_legendary_ub";
            case SpeciesId.ZACIAN:
            case SpeciesId.ZAMAZENTA:
              return "battle_legendary_zac_zam";
            case SpeciesId.ETERNATUS:
              if (pokemon.getFormKey() === "eternamax") {
                return "battle_legendary_eternatus_p2";
              }
              return "battle_legendary_eternatus_p1";
            case SpeciesId.GLASTRIER:
            case SpeciesId.SPECTRIER:
              return "battle_legendary_glas_spec";
            case SpeciesId.CALYREX:
              if (pokemon.getFormKey() === "ice" || pokemon.getFormKey() === "shadow") {
                return "battle_legendary_riders";
              }
              return "battle_legendary_calyrex";
            case SpeciesId.GALAR_ARTICUNO:
            case SpeciesId.GALAR_ZAPDOS:
            case SpeciesId.GALAR_MOLTRES:
              return "battle_legendary_birds_galar";
            case SpeciesId.WO_CHIEN:
            case SpeciesId.CHIEN_PAO:
            case SpeciesId.TING_LU:
            case SpeciesId.CHI_YU:
              return "battle_legendary_ruinous";
            case SpeciesId.GREAT_TUSK:
            case SpeciesId.SCREAM_TAIL:
            case SpeciesId.BRUTE_BONNET:
            case SpeciesId.FLUTTER_MANE:
            case SpeciesId.SLITHER_WING:
            case SpeciesId.SANDY_SHOCKS:
            case SpeciesId.IRON_TREADS:
            case SpeciesId.IRON_BUNDLE:
            case SpeciesId.IRON_HANDS:
            case SpeciesId.IRON_JUGULIS:
            case SpeciesId.IRON_MOTH:
            case SpeciesId.IRON_THORNS:
            case SpeciesId.ROARING_MOON:
            case SpeciesId.IRON_VALIANT:
            case SpeciesId.WALKING_WAKE:
            case SpeciesId.IRON_LEAVES:
            case SpeciesId.GOUGING_FIRE:
            case SpeciesId.RAGING_BOLT:
            case SpeciesId.IRON_BOULDER:
            case SpeciesId.IRON_CROWN:
            case SpeciesId.KORAIDON:
            case SpeciesId.MIRAIDON:
              return "battle_legendary_kor_mir";
            case SpeciesId.OKIDOGI:
            case SpeciesId.MUNKIDORI:
            case SpeciesId.FEZANDIPITI:
              return "battle_legendary_loyal_three";
            case SpeciesId.OGERPON:
              return "battle_legendary_ogerpon";
            case SpeciesId.TERAPAGOS:
              return "battle_legendary_terapagos";
            case SpeciesId.PECHARUNT:
              return "battle_legendary_pecharunt";
            default:
              if (pokemon.species.legendary) {
                return "battle_legendary_res_zek";
              }
              return "battle_legendary_unova";
          }
        }
      }
    }

    if (globalScene.gameMode.isClassic && this.waveIndex <= 4) {
      return "battle_wild";
    }

    return null;
  }

  /**
   * Generates a random number using the current battle's seed. Calls {@linkcode randSeedInt}
   * @param range How large of a range of random numbers to choose from. If {@linkcode range} <= 1, returns {@linkcode min}
   * @param min The minimum integer to pick, default `0`
   * @returns A random integer between {@linkcode min} and ({@linkcode min} + {@linkcode range} - 1)
   */
  randSeedInt(range: number, min = 0): number {
    if (range <= 1) {
      return min;
    }
    const tempSeedOverride = globalScene.rngSeedOverride;
    const state = Phaser.Math.RND.state();
    if (this.battleSeedState) {
      Phaser.Math.RND.state(this.battleSeedState);
    } else {
      Phaser.Math.RND.sow([shiftCharCodes(this.battleSeed, this.turn << 6)]);
      console.log("Battle Seed:", this.battleSeed);
    }
    globalScene.rngSeedOverride = this.battleSeed;
    const ret = randSeedInt(range, min);
    this.battleSeedState = Phaser.Math.RND.state();
    Phaser.Math.RND.state(state);
    globalScene.rngSeedOverride = tempSeedOverride;
    return ret;
  }

  /**
   * Returns if the battle is of type {@linkcode BattleType.MYSTERY_ENCOUNTER}
   */
  isBattleMysteryEncounter(): boolean {
    return this.battleType === BattleType.MYSTERY_ENCOUNTER;
  }
}

export class FixedBattle extends Battle {
  constructor(waveIndex: number, config: FixedBattleConfig) {
    super(globalScene.gameMode, {
      waveIndex,
      battleType: config.battleType,
      trainer: config.battleType === BattleType.TRAINER ? config.getTrainer() : undefined,
      double: config.double,
    });
    if (config.getEnemyParty) {
      this.enemyParty = config.getEnemyParty();
    }
  }
}

type GetTrainerFunc = () => Trainer;
type GetEnemyPartyFunc = () => EnemyPokemon[];

export class FixedBattleConfig {
  // TODO: All fixed battles are currently trainer battles
  public battleType: Exclude<BattleType, BattleType.CLEAR>;
  public double: boolean;
  public getTrainer: GetTrainerFunc;
  public getEnemyParty: GetEnemyPartyFunc;
  public seedOffsetWaveIndex: number;
  public customModifierRewardSettings?: CustomModifierSettings;

  setBattleType(battleType: Exclude<BattleType, BattleType.CLEAR>): FixedBattleConfig {
    this.battleType = battleType;
    return this;
  }

  setDouble(double: boolean): FixedBattleConfig {
    this.double = double;
    return this;
  }

  setGetTrainerFunc(getTrainerFunc: GetTrainerFunc): FixedBattleConfig {
    this.getTrainer = getTrainerFunc;
    return this;
  }

  setGetEnemyPartyFunc(getEnemyPartyFunc: GetEnemyPartyFunc): FixedBattleConfig {
    this.getEnemyParty = getEnemyPartyFunc;
    return this;
  }

  setSeedOffsetWave(seedOffsetWaveIndex: number): FixedBattleConfig {
    this.seedOffsetWaveIndex = seedOffsetWaveIndex;
    return this;
  }

  setCustomModifierRewards(customModifierRewardSettings: CustomModifierSettings) {
    this.customModifierRewardSettings = customModifierRewardSettings;
    return this;
  }
}
/**
 * Helper function to generate a random trainer for evil team trainers and the elite 4/champion
 * @param trainerPool - The TrainerType or list of TrainerTypes that can possibly be generated
 * @param randomGender - (default `false`); Whether or not to randomly (50%) generate a female trainer (for use with evil team grunts)
 * @param seedOffset - (default `0`); A seed offset indicating the invocation count of the function to attempt to choose a random, but unique, trainer from the pool
 * @returns A function to generate a random trainer
 */
export function getRandomTrainerFunc(
  trainerPool: readonly (TrainerType | readonly TrainerType[])[],
  randomGender = false,
  seedOffset = 0,
): GetTrainerFunc {
  return () => {
    /** The chosen entry in the pool */
    let choice = randSeedItem(trainerPool);

    if (typeof choice !== "number") {
      choice = seedOffset === 0 ? randSeedItem(choice) : randSeedUniqueItem(choice, seedOffset);
    }

    let trainerGender = TrainerVariant.DEFAULT;
    if (randomGender) {
      trainerGender = randInt(2) === 0 ? TrainerVariant.FEMALE : TrainerVariant.DEFAULT;
    }

    /* 1/3 chance for evil team grunts to be double battles */
    const evilTeamGrunts = [
      TrainerType.ROCKET_GRUNT,
      TrainerType.MAGMA_GRUNT,
      TrainerType.AQUA_GRUNT,
      TrainerType.GALACTIC_GRUNT,
      TrainerType.PLASMA_GRUNT,
      TrainerType.FLARE_GRUNT,
      TrainerType.AETHER_GRUNT,
      TrainerType.SKULL_GRUNT,
      TrainerType.MACRO_GRUNT,
      TrainerType.STAR_GRUNT,
    ];
    const isEvilTeamGrunt = evilTeamGrunts.includes(choice);

    if (trainerConfigs[choice].hasDouble && isEvilTeamGrunt) {
      return new Trainer(choice, randInt(3) === 0 ? TrainerVariant.DOUBLE : trainerGender);
    }

    return new Trainer(choice, trainerGender);
  };
}
