import { pokerogueApi } from "#api/api";
import { clientSessionId } from "#app/account";
import { audioManager } from "#app/global-audio-manager";
import { globalScene } from "#app/global-scene";
import { settings } from "#app/global-settings-manager";
import { speciesDataRegistry } from "#app/global-species-data-registry";
import { bypassLogin } from "#constants/app-constants";
import { modifierTypes } from "#data/data-lists";
import { getCharVariantFromDialogue } from "#data/dialogue";
import { awardPartyRibbon } from "#data/pokemon-marks";
import type { PokemonSpecies } from "#data/pokemon-species";
import { runLeavesClearRecords } from "#data/session-editor-flags"; // Local fork (2026-11-22)
import { BattleType } from "#enums/battle-type";
import { ChallengeType } from "#enums/challenge-type";
import { PlayerGender } from "#enums/player-gender";
import { PokemonMark } from "#enums/pokemon-mark";
import { TrainerType } from "#enums/trainer-type";
import { UiMode } from "#enums/ui-mode";
import { Unlockables } from "#enums/unlockables";
import type { Pokemon } from "#field/pokemon";
import { revertHeldItemMoveChanges } from "#moves/held-item-moves"; // Local fork (2026-11-20): held-item moves
import { BattlePhase } from "#phases/battle-phase";
import type { EndCardPhase } from "#phases/end-card-phase";
import { achvs, ChallengeAchv } from "#system/achv";
import { ArenaData } from "#system/arena-data";
import { BATTLER_INDEX_LAYOUT } from "#system/battler-index-layout"; // Local fork (2026-11-27)
import { ChallengeData } from "#system/challenge-data";
import { ModifierData as PersistentModifierData } from "#system/modifier-data";
import { PokemonData } from "#system/pokemon-data";
import type { RibbonFlag } from "#system/ribbon-data";
import { awardRibbonsToSpeciesLine } from "#system/ribbon-methods";
import { TrainerData } from "#system/trainer-data";
import { trainerConfigs } from "#trainers/trainer-config";
import type { SessionSaveData } from "#types/save-data";
import type { ConfirmModeConfig } from "#types/ui-types";
import { applyChallenges, getRibbonsToAward } from "#utils/challenge-utils";
import { fixedInt, isLocalServerConnected } from "#utils/common";
import { queueLoadedPlayerSummons, queuePlayerCheckSwitches } from "#utils/field-summon-utils"; // Local fork (2026-11-27)
import { ValueHolder } from "#utils/value-holder";
import i18next from "i18next";

export class GameOverPhase extends BattlePhase {
  public readonly phaseName = "GameOverPhase";

  private isVictory: boolean;
  private readonly firstRibbons: PokemonSpecies[] = [];

  constructor(isVictory = false) {
    super();

    this.isVictory = isVictory;
  }

  public override start(): void {
    super.start();

    globalScene.phaseManager.hideAbilityBar();

    // Local fork (2026-11-20): held-item moves (the user: "도구 변경은 전투 후 되돌아옴"). A battle that ends the run (or
    // a lost mystery-encounter battle that does not) also puts the items Trick / Switcheroo / Fling moved back
    revertHeldItemMoveChanges();

    // Failsafe if players somehow skip floor 200 in classic mode
    if (globalScene.gameMode.isClassic && globalScene.currentBattle.waveIndex > 200) {
      this.isVictory = true;
    }

    // Handle Mystery Encounter special Game Over cases
    // Situations such as when player lost a battle, but it isn't treated as full Game Over
    if (
      !this.isVictory
      && globalScene.currentBattle.mysteryEncounter?.onGameOver
      && !globalScene.currentBattle.mysteryEncounter.onGameOver()
    ) {
      // Do not end the game
      this.end();
      return;
    }
    // Otherwise, continue standard Game Over logic

    if (this.isVictory && globalScene.gameMode.isEndless) {
      // Local fork (2026-11-17): the party that clears Endless gets the Endless Master Ribbon (the user: "배틀타워는
      // 엔드리스 클리어 증표처럼 하고 이름을 바꿔보죠")
      // Local fork (2026-11-22), review fix: not in a run the Session Editor saved, like the Classic clear's ribbons
      // (a clear record: session-editor-flags.ts)
      if (runLeavesClearRecords()) {
        awardPartyRibbon(PokemonMark.ENDLESS_MASTER_RIBBON);
      }
      const genderIndex = settings.general.playerGender;
      const genderStr = PlayerGender[genderIndex].toLowerCase();
      globalScene.ui.showDialogue(
        i18next.t("miscDialogue:endingEndless", { context: genderStr }),
        i18next.t("miscDialogue:endingName"),
        0,
        () => this.handleGameOver(),
        0,
        fixedInt(3000),
      );
      return;
    }

    if (this.isVictory || !settings.general.enableRetries) {
      this.handleGameOver();
      return;
    }

    const retryOptions: ConfirmModeConfig = {
      yesHandler: () => {
        globalScene.ui
          .fadeOut(1250)
          .then(() => {
            globalScene.reset();
            globalScene.phaseManager.clearPhaseQueue();
            return globalScene.gameData.loadSession(globalScene.sessionSlotId);
          })
          .then(() => {
            globalScene.phaseManager.pushNew("EncounterPhase", true);

            // Local fork (2026-11-27): every field slot (three in a triple battle), field-summon-utils.ts
            queueLoadedPlayerSummons();
            if (
              globalScene.currentBattle.waveIndex > 1
              && globalScene.currentBattle.battleType !== BattleType.TRAINER
            ) {
              queuePlayerCheckSwitches("retry");
            }

            globalScene.ui.fadeIn(1250);
            this.end();
          });
      },
      noHandler: () => this.handleGameOver(),
      inputDelay: 1000,
    };

    globalScene.ui.showText(i18next.t("battle:retryBattle"), null, () => {
      globalScene.ui.setMode(UiMode.CONFIRM, retryOptions);
    });
  }

  /**
   * Submethod of {@linkcode handleGameOver} that awards ribbons to Pokémon in the player's party
   * based on the current game mode and challenges.
   */
  private awardRibbons(): void {
    const ribbonFlags = getRibbonsToAward();

    // Award ribbons to all Pokémon in the player's party that are considered valid
    // for the current game mode and challenges (as in, they can be used in battle).
    for (const pokemon of globalScene.getPlayerParty()) {
      const species = pokemon.species;
      const challengeAllowed = new ValueHolder(true);
      applyChallenges(ChallengeType.POKEMON_IN_BATTLE, pokemon, challengeAllowed);
      if (challengeAllowed.value) {
        awardRibbonsToSpeciesLine(species.speciesId, ribbonFlags as RibbonFlag);
      }
    }
  }

  handleGameOver(): void {
    const doGameOver = (newClear: boolean) => {
      globalScene.disableMenu = true;
      globalScene.time.delayedCall(1000, () => {
        let firstClear = false;
        // Local fork (2026-11-22): a run the Session Editor saved leaves no clear records (session-editor-flags.ts; the
        // user chose "클리어 기록·해금"): no win counted, no Classic win per species (its first-win vouchers) and no
        // ribbons. Its achievements are already blocked; the clear's voucher below still comes.
        const leavesRecords = runLeavesClearRecords();
        if (this.isVictory) {
          if (globalScene.gameMode.isClassic) {
            firstClear = globalScene.validateAchv(achvs.CLASSIC_VICTORY);
            globalScene.validateAchv(achvs.UNEVOLVED_CLASSIC_VICTORY);
            if (leavesRecords) {
              globalScene.gameData.gameStats.sessionsWon++;
              for (const pokemon of globalScene.getPlayerParty()) {
                this.awardFirstClassicCompletion(pokemon);
                if (pokemon.species.getRootSpeciesId() !== pokemon.species.getRootSpeciesId(true)) {
                  this.awardFirstClassicCompletion(pokemon, true);
                }
              }
              this.awardRibbons();
            }
          } else if (globalScene.gameMode.isDaily && newClear) {
            if (leavesRecords) {
              globalScene.gameData.gameStats.dailyRunSessionsWon++;
            }
            globalScene.validateAchv(achvs.DAILY_VICTORY);
          }
        }

        const fadeDuration = this.isVictory ? 10000 : 5000;
        audioManager.fadeOutBgm(fadeDuration);
        const activeBattlers = globalScene.getField().filter(p => p?.isActive(true));
        activeBattlers.map(p => p.hideInfo());
        globalScene.ui.fadeOut(fadeDuration).then(() => {
          activeBattlers.map(a => a.setVisible(false));
          globalScene.setFieldScale(1, true);
          globalScene.phaseManager.clearPhaseQueue();
          globalScene.ui.clearText();

          if (this.isVictory && globalScene.gameMode.isChallenge) {
            globalScene.gameMode.challenges.forEach(c => globalScene.validateAchvs(ChallengeAchv, c));
          }

          const clear = (endCardPhase?: EndCardPhase) => {
            if (this.isVictory && newClear) {
              this.handleUnlocks();

              for (const species of this.firstRibbons) {
                globalScene.phaseManager.unshiftNew("RibbonModifierRewardPhase", modifierTypes.VOUCHER_PLUS, species);
              }
              if (!firstClear) {
                globalScene.phaseManager.unshiftNew("GameOverModifierRewardPhase", modifierTypes.VOUCHER_PREMIUM);
              }
            }
            this.getRunHistoryEntry().then(runHistoryEntry => {
              globalScene.gameData.saveRunHistory(runHistoryEntry, this.isVictory);
              globalScene.phaseManager.pushNew("PostGameOverPhase", globalScene.sessionSlotId, endCardPhase);
              this.end();
            });
          };

          if (this.isVictory && globalScene.gameMode.isClassic) {
            const dialogueKey = "miscDialogue:ending";

            if (globalScene.ui.shouldSkipDialogue(dialogueKey)) {
              const endCardPhase = globalScene.phaseManager.create("EndCardPhase");
              globalScene.phaseManager.unshiftPhase(endCardPhase);
              clear(endCardPhase);
            } else {
              globalScene.ui.fadeIn(500).then(() => {
                const genderIndex = settings.general.playerGender;
                const genderStr = PlayerGender[genderIndex].toLowerCase();
                // Dialogue has to be retrieved so that the rival's expressions can be loaded and shown via getCharVariantFromDialogue
                const dialogue = i18next.t(dialogueKey, { context: genderStr });
                globalScene.charSprite
                  .showCharacter(`rival_${settings.isPlayerFemale ? "m" : "f"}`, getCharVariantFromDialogue(dialogue))
                  .then(() => {
                    globalScene.ui.showDialogue(
                      dialogueKey,
                      settings.isPlayerFemale
                        ? trainerConfigs[TrainerType.RIVAL].name
                        : trainerConfigs[TrainerType.RIVAL].nameFemale,
                      null,
                      () => {
                        globalScene.ui.fadeOut(500).then(() => {
                          globalScene.charSprite.hide().then(() => {
                            const endCardPhase = globalScene.phaseManager.create("EndCardPhase");
                            globalScene.phaseManager.unshiftPhase(endCardPhase);
                            clear(endCardPhase);
                          });
                        });
                      },
                    );
                  });
              });
            }
          } else {
            clear();
          }
        });
      });
    };

    // If Online, execute apiFetch as intended
    // If Offline, execute offlineNewClear() only for victory, a localStorage implementation of newClear daily run checks
    if (!bypassLogin || isLocalServerConnected) {
      pokerogueApi.savedata.session
        .newclear({
          slot: globalScene.sessionSlotId,
          isVictory: this.isVictory,
          clientSessionId,
        })
        .then(success => doGameOver(!globalScene.gameMode.isDaily || !!success))
        .catch(_err => {
          globalScene.phaseManager.clearPhaseQueue();
          globalScene.phaseManager.unshiftNew("MessagePhase", i18next.t("menu:serverCommunicationFailed"), 2500);
          // force the game to reload after 2 seconds.
          setTimeout(() => {
            window.location.reload();
          }, 2000);
          this.end();
        });
    } else if (this.isVictory) {
      globalScene.gameData.offlineNewClear().then(result => {
        doGameOver(result);
      });
    } else {
      doGameOver(false);
    }
  }

  handleUnlocks(): void {
    // Local fork (2026-11-22): nothing unlocks at the end of a run the Session Editor saved: not Endless and the other
    // modes, nor the fork's content that opens with them (fork-unlock.ts), Mini Black Hole or Eviolite
    // (session-editor-flags.ts)
    if (!runLeavesClearRecords()) {
      return;
    }
    if (this.isVictory && globalScene.gameMode.isClassic) {
      if (!globalScene.gameData.unlocks[Unlockables.ENDLESS_MODE]) {
        globalScene.phaseManager.unshiftNew("UnlockPhase", Unlockables.ENDLESS_MODE);
      }
      if (
        globalScene.getPlayerParty().filter(p => p.fusionSpecies).length > 0
        && !globalScene.gameData.unlocks[Unlockables.SPLICED_ENDLESS_MODE]
      ) {
        globalScene.phaseManager.unshiftNew("UnlockPhase", Unlockables.SPLICED_ENDLESS_MODE);
      }
      if (!globalScene.gameData.unlocks[Unlockables.MINI_BLACK_HOLE]) {
        globalScene.phaseManager.unshiftNew("UnlockPhase", Unlockables.MINI_BLACK_HOLE);
      }
      if (
        !globalScene.gameData.unlocks[Unlockables.EVIOLITE]
        && globalScene.getPlayerParty().some(p => speciesDataRegistry.hasEvolutions(p.getSpeciesForm(true).speciesId))
      ) {
        globalScene.phaseManager.unshiftNew("UnlockPhase", Unlockables.EVIOLITE);
      }
    }
  }

  awardFirstClassicCompletion(pokemon: Pokemon, forStarter = false): void {
    const speciesId = speciesDataRegistry.getSpecies(pokemon.species.speciesId);
    const speciesRibbonCount = globalScene.gameData.incrementRibbonCount(speciesId, forStarter);
    // first time classic win, award voucher
    if (speciesRibbonCount === 1) {
      this.firstRibbons.push(speciesDataRegistry.getSpecies(pokemon.species.getRootSpeciesId(forStarter)));
    }
  }

  // TODO: Make function use existing getSessionSaveData() function and then modify the values from there.
  /**
   * Slightly modified version of {@linkcode GameData.getSessionSaveData}.
   * @returns A promise containing the {@linkcode SessionSaveData}
   */
  private async getRunHistoryEntry(): Promise<SessionSaveData> {
    const preWaveSessionData = await globalScene.gameData.getSession(globalScene.sessionSlotId);
    return {
      seed: globalScene.seed,
      playTime: globalScene.sessionPlayTime,
      gameMode: globalScene.gameMode.modeId,
      party: globalScene.getPlayerParty().map(p => new PokemonData(p)),
      enemyParty: globalScene.getEnemyParty().map(p => new PokemonData(p)),
      modifiers: preWaveSessionData
        ? preWaveSessionData.modifiers
        : globalScene.findModifiers(() => true).map(m => new PersistentModifierData(m, true)),
      enemyModifiers: preWaveSessionData
        ? preWaveSessionData.enemyModifiers
        : globalScene.findModifiers(() => true, false).map(m => new PersistentModifierData(m, false)),
      arena: new ArenaData(globalScene.arena),
      pokeballCounts: globalScene.pokeballCounts,
      money: Math.floor(globalScene.money),
      score: globalScene.score,
      waveIndex: globalScene.currentBattle.waveIndex,
      battleType: globalScene.currentBattle.battleType,
      trainer: globalScene.currentBattle.trainer ? new TrainerData(globalScene.currentBattle.trainer) : null,
      gameVersion: globalScene.game.config.gameVersion,
      timestamp: Date.now(),
      challenges: globalScene.gameMode.challenges.map(c => new ChallengeData(c)),
      mysteryEncounterType: globalScene.currentBattle.mysteryEncounter?.encounterType ?? -1,
      mysteryEncounterSaveData: globalScene.mysteryEncounterSaveData,
      playerFaints: globalScene.arena.playerFaints,
      // Local fork (2026-11-22): the run's info page says "편집됨" for a run the Session Editor saved
      editedBySessionEditor: globalScene.editedBySessionEditor || undefined,
      // Local fork (2026-11-27), review fix: the battler index layout its indexes are in, as getSessionSaveData writes
      // it, so the run history / run info screens' parseSessionData does not remap this entry a second time
      battlerIndexLayout: BATTLER_INDEX_LAYOUT,
    } as SessionSaveData;
  }
}
