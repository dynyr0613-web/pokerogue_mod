import { applyAbAttrs } from "#abilities/apply-ab-attrs";
import { PLAYER_PARTY_MAX_SIZE, WEIGHT_INCREMENT_ON_SPAWN_MISS } from "#app/constants";
import { audioManager } from "#app/global-audio-manager";
import { globalScene } from "#app/global-scene";
import { settings } from "#app/global-settings-manager";
import { getPokemonNameWithAffix } from "#app/messages";
import { activeOverrides } from "#app/overrides";
import { handleTutorial, Tutorial } from "#app/tutorial";
import { initEncounterAnims, loadEncounterAnimAssets } from "#data/battle-anims";
import { fieldPositionFor } from "#data/battle-format"; // Local fork (2026-11-27)
import { getCharVariantFromDialogue } from "#data/dialogue";
import { rollTrainerBattleForm, rollWildBattleForm } from "#data/enemy-battle-forms"; // Local fork (2026-11-10)
import { rollTrainerDynamax, rollWildDynamax } from "#data/enemy-dynamax"; // Local fork (2026-11-18)
import { rollTrainerMoveConversions, rollWildMoveConversion } from "#data/enemy-move-conversions"; // Local fork (2026-11-18)
import { getNatureName } from "#data/nature";
import { getTitledName } from "#data/pokemon-marks";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { BiomeId } from "#enums/biome-id";
import { Challenges } from "#enums/challenges";
import { ModifierPoolType } from "#enums/modifier-pool-type";
import { MysteryEncounterMode } from "#enums/mystery-encounter-mode";
import { PlayerGender } from "#enums/player-gender";
import { SpeciesId } from "#enums/species-id";
import { TrainerSlot } from "#enums/trainer-slot";
import { UiMode } from "#enums/ui-mode";
import { EncounterPhaseEvent } from "#events/battle-scene";
import { isTripleBattleField, sortFieldDepth } from "#field/battle-slot-layout"; // Local fork (2026-11-27)
import type { Pokemon } from "#field/pokemon";
import {
  BoostBugSpawnModifier,
  IvScannerModifier,
  overrideHeldItems,
  overrideModifiers,
  TurnHeldItemTransferModifier,
} from "#modifiers/modifier";
import { getPartyLuckValue, regenerateModifierPoolThresholds } from "#modifiers/modifier-type";
import { getEncounterText } from "#mystery-encounters/encounter-dialogue-utils";
import { doTrainerExclamation } from "#mystery-encounters/encounter-phase-utils";
import { getGoldenBugNetSpecies } from "#mystery-encounters/encounter-pokemon-utils";
import { BattlePhase } from "#phases/battle-phase";
import { achvs } from "#system/achv";
import { applyEndlessTrainerBossBars } from "#trainers/endless-boss-bars"; // Local fork (2026-11-13): 08 명세 5번
import { randSeedInt, randSeedItem } from "#utils/common";
// Local fork (2026-11-27): the field summons of any field size
import { queueEnemyFieldSummons, queueNewWavePlayerSummons, queuePlayerCheckSwitches } from "#utils/field-summon-utils";
import i18next from "i18next";
import Phaser from "phaser";

export class EncounterPhase extends BattlePhase {
  // Union type is necessary as this is subclassed, and typescript will otherwise complain
  public readonly phaseName: "EncounterPhase" | "NextEncounterPhase" | "NewBiomeEncounterPhase" = "EncounterPhase";

  private readonly loaded: boolean;

  constructor(loaded = false) {
    super();

    this.loaded = loaded;
  }

  start() {
    super.start();

    globalScene.updateGameInfo();

    globalScene.initSession();

    globalScene.eventTarget.dispatchEvent(new EncounterPhaseEvent());

    // Failsafe if players somehow skip floor 200 in classic mode
    if (globalScene.gameMode.isClassic && globalScene.currentBattle.waveIndex > 200) {
      globalScene.phaseManager.unshiftNew("GameOverPhase");
    }

    const loadEnemyAssets: Promise<void>[] = [];

    const battle = globalScene.currentBattle;

    // Generate and Init Mystery Encounter
    if (battle.isBattleMysteryEncounter() && !battle.mysteryEncounter) {
      globalScene.executeWithSeedOffset(() => {
        const currentSessionEncounterType = battle.mysteryEncounterType;
        battle.mysteryEncounter = globalScene.getMysteryEncounter(currentSessionEncounterType);
      }, battle.waveIndex * 16);
    }
    const mysteryEncounter = battle.mysteryEncounter;
    if (mysteryEncounter) {
      // Local fork: the wave-start save keeps the offered-mint list from before onInit (see BattleScene)
      globalScene.forkOfferedMintNaturesAtWaveStart = new Set(globalScene.forkOfferedMintNatures);
      // If ME has an onInit() function, call it
      // Usually used for calculating rand data before initializing anything visual
      // Also prepopulates any dialogue tokens from encounter/option requirements
      globalScene.executeWithSeedOffset(() => {
        if (mysteryEncounter.onInit) {
          mysteryEncounter.onInit();
        }
        mysteryEncounter.populateDialogueTokensFromRequirements();
      }, battle.waveIndex);

      // Add any special encounter animations to load
      if (mysteryEncounter.encounterAnimations && mysteryEncounter.encounterAnimations.length > 0) {
        loadEnemyAssets.push(
          initEncounterAnims(mysteryEncounter.encounterAnimations).then(() => loadEncounterAnimAssets(true)),
        );
      }

      // Add intro visuals for mystery encounter
      mysteryEncounter.initIntroVisuals();
      globalScene.field.add(mysteryEncounter.introVisuals!);
    }

    let totalBst = 0;

    // Local fork (2026-11-10): a trainer's whole party (Endless strong extra included) is made first, then one member
    // may come Mega Evolved / Gigantamaxed / Primal (enemy-battle-forms.ts; the user: "낮은 확률로 적 트레이너가 메가진화 /
    // 다이맥스 / 원시회귀 포켓몬을 들고 나올수있게 하죠" and "적 트레이너가 메가/다이맥스/원시회귀 포켓몬을 쓸 확률도 라운드
    // 진행 시 점점 높여보죠. ... 몇몇 트레이너들은 메가진화/다이맥스/원시회귀 포켓몬이 무엇이 나올 수 있는지 확정해두죠");
    // a signature trainer's roll may put its signature Pokémon in place of a member. Local fork (2026-11-12): past wave
    // 200 a fixed-fusion trainer's signature Pokémon is always there, fused with its fixed tail, in the same call (the
    // user: "합체를 좀 고정해보죠"); the tail's sprites load with the member below. All of it happens before the loop
    // below marks the members seen, sets up the field and loads the sprites, so each member does so once, as it ends
    // up. Each member is made in its own seeded sequence (`genPartyMember`), so making them first changes no draw.
    if (!this.loaded && battle.battleType === BattleType.TRAINER && battle.trainer) {
      const { trainer } = battle;
      battle.enemyLevels?.forEach((_, e) => {
        battle.enemyParty[e] = trainer.genPartyMember(e);
      });
      rollTrainerBattleForm(battle.enemyParty);
      // Local fork (2026-11-13): 08 명세 5번: past battle wave 200 an Endless boss trainer's party gets boss bars by
      // position from the end (ace / the two before it / the rest) and max HP to match (보정 B), on the final party,
      // before it is marked seen or given items (endless-boss-bars.ts); a reloaded wave keeps its saved bars and HP
      applyEndlessTrainerBossBars(battle);
      // Local fork (2026-11-18): then, at a low chance, a member's move slot may already be a Z-Move or a Max Move
      // (enemy-move-conversions.ts; the user: "적의 기술은 그냥 낮은 확률로 적 포켓몬 기술 중 하나가 z기술/다이맥스기술
      // 중 하나로 대체되게"), on the final party and moveset, before the sprites and move animations load below
      rollTrainerMoveConversions(battle.enemyParty);
      // Local fork (2026-11-18): last, one member may come in the Dynamax state, holding Max Mushrooms with max HP x1.5
      // (enemy-dynamax.ts; the user: "적 다이맥스 상태 넣고"), on the final party and HP (boss bars and their HP
      // correction included), before the sprites load and the HP is shown; a reloaded wave keeps it from its saved items
      rollTrainerDynamax(battle.enemyParty);
    }

    battle.enemyLevels?.every((level, e) => {
      if (battle.isBattleMysteryEncounter()) {
        // Skip enemy loading for MEs, those are loaded elsewhere
        return false;
      }
      // Local fork (2026-11-10): a trainer's party was made above, with its battle form
      if (!this.loaded && battle.battleType !== BattleType.TRAINER) {
        // Local fork (2026-11-26): beside a challenge boss wave's boss stands a normal wild Pokémon (the user: "보스 1 +
        // 일반 야생 포켓몬"): drawn from the biome's normal pool and never a boss (Battle.isWildBossSlot); every other
        // wild Pokémon draws exactly as before
        const bossSlot = battle.isWildBossSlot(e);
        let enemySpecies = bossSlot
          ? globalScene.randomSpecies(battle.waveIndex, level, true)
          : globalScene.arena.randomSpecies(
              battle.waveIndex,
              level,
              0,
              getPartyLuckValue(globalScene.getPlayerParty()),
              false,
              true,
            );
        // If player has golden bug net, rolls 10% chance to replace non-boss wave wild species from the golden bug net bug pool
        if (
          globalScene.findModifier(m => m instanceof BoostBugSpawnModifier)
          && !globalScene.gameMode.isBoss(battle.waveIndex)
          && globalScene.arena.biomeId !== BiomeId.END
          && randSeedInt(10) === 0
        ) {
          enemySpecies = getGoldenBugNetSpecies(level);
        }
        battle.enemyParty[e] = globalScene.addEnemyPokemon(
          enemySpecies,
          level,
          TrainerSlot.NONE,
          bossSlot && !!globalScene.getEncounterBossSegments(battle.waveIndex, level, enemySpecies),
          this.isEncounterShinyLocked(),
        );
        if (globalScene.currentBattle.isClassicFinalBoss) {
          battle.enemyParty[e].ivs.fill(31);
        }
        globalScene
          .getPlayerParty()
          .slice(0, battle.getBattlerCount()) // Local fork (2026-11-27): every field slot (three in a triple battle)
          .reverse()
          .forEach(playerPokemon => {
            applyAbAttrs("SyncEncounterNatureAbAttr", { pokemon: playerPokemon, target: battle.enemyParty[e] });
          });
        // Local fork (2026-11-10): from difficulty wave 50 a wild Pokémon may come already Mega Evolved,
        // Gigantamaxed or Primal (enemy-battle-forms.ts; the user: "가끔 이미 메가진화/거다이맥스/원시회귀를 한채로
        // 야생에 등장하는 포켓몬들의 확률도 넣어두도록 하죠"), before the Pokédex, the boss-bar split and the sprite
        rollWildBattleForm(battle.enemyParty[e]);
        // Local fork (2026-11-18): then, at a low chance, one of its move slots may already be a Z-Move or a Max Move
        // (enemy-move-conversions.ts; the user: "적의 기술은 그냥 낮은 확률로 적 포켓몬 기술 중 하나가 z기술/다이맥스기술
        // 중 하나로 대체되게"), on its final moveset, before its sprite and move animations load
        rollWildMoveConversion(battle.enemyParty[e], e);
        // Local fork (2026-11-18): last, it may come in the Dynamax state, holding Max Mushrooms with max HP x1.5
        // (enemy-dynamax.ts; the user: "적 다이맥스 상태 넣고"), before the Pokédex, the boss-bar split and its sprite
        rollWildDynamax(battle.enemyParty[e], e);
      }
      const enemyPokemon = globalScene.getEnemyParty()[e];
      // Local fork (2026-11-27): every field slot (three in a triple battle)
      if (e < battle.getBattlerCount()) {
        enemyPokemon.setX(-66 + enemyPokemon.getFieldPositionOffset()[0]);
        enemyPokemon.fieldSetup(true);
      }

      if (!this.loaded) {
        globalScene.gameData.setPokemonSeen(
          enemyPokemon,
          true,
          battle.battleType === BattleType.TRAINER
            || battle?.mysteryEncounter?.encounterMode === MysteryEncounterMode.TRAINER_BATTLE,
        );
      }

      if (enemyPokemon.species.speciesId === SpeciesId.ETERNATUS) {
        if (battle.isClassicFinalBoss) {
          enemyPokemon.setBoss();
        } else if (!(battle.waveIndex % 1000)) {
          enemyPokemon.formIndex = 1;
          enemyPokemon.updateScale();
        }
      }

      totalBst += enemyPokemon.getSpeciesForm().baseTotal;

      loadEnemyAssets.push(enemyPokemon.loadAssets());

      const stats: string[] = [
        `HP: ${enemyPokemon.stats[0]} (${enemyPokemon.ivs[0]})`,
        ` Atk: ${enemyPokemon.stats[1]} (${enemyPokemon.ivs[1]})`,
        ` Def: ${enemyPokemon.stats[2]} (${enemyPokemon.ivs[2]})`,
        ` Spatk: ${enemyPokemon.stats[3]} (${enemyPokemon.ivs[3]})`,
        ` Spdef: ${enemyPokemon.stats[4]} (${enemyPokemon.ivs[4]})`,
        ` Spd: ${enemyPokemon.stats[5]} (${enemyPokemon.ivs[5]})`,
      ];
      const moveset: string[] = [];
      for (const move of enemyPokemon.getMoveset()) {
        moveset.push(move.getName());
      }

      console.log(
        `Pokemon: ${getPokemonNameWithAffix(enemyPokemon)}`,
        `| Species ID: ${enemyPokemon.species.speciesId}`,
        `| Level: ${enemyPokemon.level}`,
        `| Nature: ${getNatureName(enemyPokemon.nature, true, true, true)}`,
      );
      console.log(`Stats (IVs): ${stats}`);
      console.log(
        `Ability: ${enemyPokemon.getAbility().name}`,
        `| Passive Ability${enemyPokemon.hasPassive() ? "" : " (inactive)"}: ${enemyPokemon.getPassiveAbility().name}`,
        `${enemyPokemon.isBoss() ? `| Boss Bars: ${enemyPokemon.bossSegments}` : ""}`,
      );
      console.log("Moveset:", moveset);
      return true;
    });

    if (globalScene.getPlayerParty().filter(p => p.isShiny()).length === PLAYER_PARTY_MAX_SIZE) {
      globalScene.validateAchv(achvs.SHINY_PARTY);
    }

    if (battle.battleType === BattleType.TRAINER) {
      loadEnemyAssets.push(battle.trainer?.loadAssets().then(() => battle.trainer?.initSprite())!); // TODO: is this bang correct?
    } else if (battle.isBattleMysteryEncounter()) {
      if (battle.mysteryEncounter?.introVisuals) {
        loadEnemyAssets.push(
          battle.mysteryEncounter.introVisuals
            .loadAssets()
            .then(() => battle.mysteryEncounter!.introVisuals!.initSprite()),
        );
      }
      if (battle.mysteryEncounter?.loadAssets && battle.mysteryEncounter.loadAssets.length > 0) {
        loadEnemyAssets.push(...battle.mysteryEncounter.loadAssets);
      }
      // Load Mystery Encounter Exclamation bubble and sfx
      loadEnemyAssets.push(
        new Promise<void>(resolve => {
          globalScene
            .loadSe("GEN8- Exclaim", "battle_anims", "GEN8- Exclaim.wav")
            .loadImage("encounter_exclaim", "mystery-encounters");
          globalScene.load.once(Phaser.Loader.Events.COMPLETE, () => resolve());
          if (!globalScene.load.isLoading()) {
            globalScene.load.start();
          }
        }),
      );
    } else {
      const overridedBossSegments = activeOverrides.ENEMY_HEALTH_SEGMENTS_OVERRIDE > 1;
      // for double battles, reduce the health segments for boss Pokemon unless there is an override
      if (!overridedBossSegments && battle.enemyParty.filter(p => p.isBoss()).length > 1) {
        for (const enemyPokemon of battle.enemyParty) {
          // If the enemy pokemon is a boss and wasn't populated from data source, then update the number of segments
          if (enemyPokemon.isBoss() && !enemyPokemon.isPopulatedFromDataSource) {
            enemyPokemon.setBoss(
              true,
              Math.ceil(enemyPokemon.bossSegments * (enemyPokemon.getSpeciesForm().baseTotal / totalBst)),
            );
            enemyPokemon.initBattleInfo();
          }
        }
      }
    }

    // Local fork (2026-11-20): Illusion (일루전) holders pick the ally they look like for this whole battle, fainted or not
    // (the user: "일루전은 전투 시작할 때 모방할 아군을 지정해서 아군들이 죽어도 모방하도록"), once both parties are made
    // and before the wild lead's entry and the wave-start save, so a reloaded wave keeps the pick. A holder that
    // already has one for this battle keeps it (ab-attrs.ts, `IllusionBattleStartAbAttr`).
    for (const pokemon of [...globalScene.getPlayerParty(), ...globalScene.getEnemyParty()]) {
      applyAbAttrs("IllusionBattleStartAbAttr", { pokemon });
    }

    Promise.all(loadEnemyAssets).then(() => {
      battle.enemyParty.every((enemyPokemon, e) => {
        if (battle.isBattleMysteryEncounter()) {
          return false;
        }
        // Local fork (2026-11-27): every field slot (three in a triple battle)
        if (e < battle.getBattlerCount()) {
          if (battle.battleType === BattleType.WILD) {
            for (const pokemon of globalScene.getField()) {
              applyAbAttrs("PreSummonAbAttr", { pokemon });
            }
            globalScene.field.add(enemyPokemon);
            battle.seenEnemyPartyMemberIds.add(enemyPokemon.id);
            const playerPokemon = globalScene.getPlayerPokemon();
            // Local fork (2026-11-27), stage C: a triple battle sorts the whole field once its spots are set (below)
            if (playerPokemon?.isOnField() && !isTripleBattleField()) {
              globalScene.field.moveBelow(enemyPokemon as Pokemon, playerPokemon);
            }
            enemyPokemon.tint(0, 0.5);
          } else if (battle.battleType === BattleType.TRAINER) {
            enemyPokemon.setVisible(false);
            globalScene.currentBattle.trainer?.tint(0, 0.5);
          }
          // Local fork (2026-11-17): the raid's lone boss stays in the middle of its side (endless-raid.ts).
          // Local fork (2026-11-27): the spots from the shared layout table (left / right in a double battle as before,
          // the triple spots in a triple battle)
          const enemyCount = battle.enemyLevels?.length ?? 0;
          if (battle.double && enemyCount > 1) {
            enemyPokemon.setFieldPosition(fieldPositionFor(e, battle.getBattlerCount(), enemyCount));
          }
        }
        return true;
      });
      // Local fork (2026-11-27), stage C: the triple field's draw order (enemies below players, slot 2 on top)
      sortFieldDepth();

      if (!this.loaded && battle.battleType !== BattleType.MYSTERY_ENCOUNTER) {
        // generate modifiers for MEs, overriding prior ones as applicable
        regenerateModifierPoolThresholds(
          globalScene.getEnemyField(),
          battle.battleType === BattleType.TRAINER ? ModifierPoolType.TRAINER : ModifierPoolType.WILD,
        );
        globalScene.generateEnemyModifiers();
        overrideModifiers(false);

        for (const enemy of globalScene.getEnemyField()) {
          overrideHeldItems(enemy, false);
        }
      }

      if (battle.battleType === BattleType.TRAINER && globalScene.currentBattle.trainer) {
        globalScene.currentBattle.trainer.genAI(globalScene.getEnemyParty());
      }

      globalScene.ui.setMode(UiMode.MESSAGE).then(() => {
        if (this.loaded) {
          globalScene.forkOfferedMintNaturesAtWaveStart = undefined;
          this.doEncounter();
          globalScene.resetSeed();
        } else {
          // Set weather and terrain before session gets saved
          this.trySetWeatherIfNewBiome();
          this.trySetTerrainIfNewBiome();
          // Game syncs to server on waves X1 and X6 (As of 1.2.0)
          globalScene.gameData
            .saveAll(true, battle.waveIndex % 5 === 1 || (globalScene.lastSavePlayTime ?? 0) >= 300)
            .then(success => {
              globalScene.forkOfferedMintNaturesAtWaveStart = undefined;
              globalScene.disableMenu = false;
              if (!success) {
                return globalScene.reset(true);
              }
              this.doEncounter();
              globalScene.resetSeed();
            });
        }
      });
    });
  }

  /**
   * @returns `true` if the current encounter should be shiny locked, `false` otherwise
   */
  private isEncounterShinyLocked(): boolean {
    const endAndIllegalMode =
      globalScene.arena.biomeId === BiomeId.END
      && (globalScene.gameMode.isEndless || globalScene.gameMode.hasChallenge(Challenges.FRESH_START));
    return endAndIllegalMode;
  }

  private incrementMysteryEncounterChance(): void {
    const { battleType, waveIndex } = globalScene.currentBattle;
    if (
      globalScene.isMysteryEncounterValidForWave(battleType, waveIndex)
      && !globalScene.currentBattle.isBattleMysteryEncounter()
    ) {
      // Increment ME spawn chance if an ME could have spawned but did not
      // Only do this AFTER session has been saved to avoid duplicating increments
      globalScene.mysteryEncounterSaveData.encounterSpawnChance += WEIGHT_INCREMENT_ON_SPAWN_MISS;
    }
  }

  protected doEncounter(): void {
    audioManager.playBgm(undefined, true);
    globalScene.updateModifiers(false);
    globalScene.setFieldScale(1);

    for (const pokemon of globalScene.getPlayerParty()) {
      // Currently, a new wave is not considered a new battle if there is no arena reset
      // Therefore, we only reset wave data here
      if (pokemon) {
        pokemon.resetWaveData();
      }
    }

    const enemyField = globalScene.getEnemyField();
    globalScene.tweens.add({
      targets: [
        globalScene.arenaEnemy,
        globalScene.currentBattle.trainer,
        enemyField,
        globalScene.arenaPlayer,
        globalScene.trainer,
      ].flat(),
      x: (_target, _key, value, fieldIndex: number) => (fieldIndex < 2 + enemyField.length ? value + 300 : value - 300),
      duration: 2000,
      onComplete: () => {
        if (globalScene.currentBattle.isClassicFinalBoss) {
          this.displayFinalBossDialogue();
        } else {
          this.doEncounterCommon();
        }
      },
    });

    const encounterIntroVisuals = globalScene.currentBattle?.mysteryEncounter?.introVisuals;
    if (encounterIntroVisuals) {
      const enterFromRight = encounterIntroVisuals.enterFromRight;
      if (enterFromRight) {
        encounterIntroVisuals.x += 500;
      }
      globalScene.tweens.add({
        targets: encounterIntroVisuals,
        x: enterFromRight ? "-=200" : "+=300",
        duration: 2000,
      });
    }
  }

  getEncounterMessage(): string {
    const enemyField = globalScene.getEnemyField();

    if (globalScene.currentBattle.isClassicFinalBoss) {
      return i18next.t("battle:bossAppeared", {
        bossName: getPokemonNameWithAffix(enemyField[0]),
      });
    }

    if (globalScene.currentBattle.battleType === BattleType.TRAINER) {
      if (globalScene.currentBattle.double) {
        return i18next.t("battle:trainerAppearedDouble", {
          trainerName: globalScene.currentBattle.trainer?.getName(TrainerSlot.NONE, true),
        });
      }
      return i18next.t("battle:trainerAppeared", {
        trainerName: globalScene.currentBattle.trainer?.getName(TrainerSlot.NONE, true),
      });
    }

    // Local fork (2026-11-27): three wild Pokémon in a triple battle (the Triple Battle challenge)
    if (enemyField.length >= 3) {
      return i18next.t("battle:tripleWildAppeared", {
        pokemonName1: getTitledName(enemyField[0], enemyField[0].getNameToRender()),
        pokemonName2: getTitledName(enemyField[1], enemyField[1].getNameToRender()),
        pokemonName3: getTitledName(enemyField[2], enemyField[2].getNameToRender()),
      });
    }
    return enemyField.length === 1
      ? i18next.t("battle:singleWildAppeared", {
          // Local fork (2026-11-17): with the title its mark gives it (pokemon-marks.ts), here and below
          pokemonName: getTitledName(enemyField[0], enemyField[0].getNameToRender()),
        })
      : i18next.t("battle:multiWildAppeared", {
          pokemonName1: getTitledName(enemyField[0], enemyField[0].getNameToRender()),
          pokemonName2: getTitledName(enemyField[1], enemyField[1].getNameToRender()),
        });
  }

  doEncounterCommon(showEncounterMessage = true) {
    this.incrementMysteryEncounterChance();

    const enemyField = globalScene.getEnemyField();

    if (globalScene.currentBattle.battleType === BattleType.WILD) {
      for (const enemyPokemon of enemyField) {
        enemyPokemon.untint(100, "Sine.easeOut");
        enemyPokemon.cry();
        enemyPokemon.showInfo();
        if (enemyPokemon.isShiny()) {
          globalScene.validateAchv(achvs.SEE_SHINY);
        }
      }
      globalScene.updateFieldScale();
      if (showEncounterMessage) {
        globalScene.ui.showText(this.getEncounterMessage(), null, () => this.end(), 1500);
      } else {
        this.end();
      }
    } else if (globalScene.currentBattle.battleType === BattleType.TRAINER) {
      const trainer = globalScene.currentBattle.trainer;
      trainer?.untint(100, "Sine.easeOut");
      trainer?.playAnim();

      const doSummon = () => {
        globalScene.currentBattle.started = true;
        audioManager.playBgm(undefined);
        globalScene.pbTray.showPbTray(globalScene.getPlayerParty());
        globalScene.pbTrayEnemy.showPbTray(globalScene.getEnemyParty());
        const doTrainerSummon = () => {
          this.hideEnemyTrainer();
          // Local fork (2026-11-27): one summon per field slot (three in a triple battle), field-summon-utils.ts
          queueEnemyFieldSummons();
          this.end();
        };
        if (showEncounterMessage) {
          globalScene.ui.showText(this.getEncounterMessage(), null, doTrainerSummon, 1500, true);
        } else {
          doTrainerSummon();
        }
      };

      const encounterMessages = trainer?.getEncounterMessages() ?? [];

      if (encounterMessages.length === 0) {
        doSummon();
      } else {
        let message = "";
        globalScene.executeWithSeedOffset(
          () => (message = randSeedItem(encounterMessages)),
          globalScene.currentBattle.waveIndex,
        );
        const showDialogueAndSummon = () => {
          globalScene.ui.showDialogue(message, trainer?.getName(TrainerSlot.NONE, true), null, () => {
            globalScene.charSprite.hide().then(() => globalScene.hideFieldOverlay(250).then(() => doSummon()));
          });
        };
        if (trainer?.config.hasCharSprite && !globalScene.ui.shouldSkipDialogue(message)) {
          globalScene
            .showFieldOverlay(500)
            .then(() =>
              globalScene.charSprite
                .showCharacter(trainer.getKey()!, getCharVariantFromDialogue(encounterMessages[0]))
                .then(() => showDialogueAndSummon()),
            ); // TODO: is this bang correct?
        } else {
          showDialogueAndSummon();
        }
      }
    } else if (globalScene.currentBattle.isBattleMysteryEncounter() && globalScene.currentBattle.mysteryEncounter) {
      const encounter = globalScene.currentBattle.mysteryEncounter;
      const introVisuals = encounter.introVisuals;
      introVisuals?.playAnim();

      if (encounter.onVisualsStart) {
        encounter.onVisualsStart();
      } else if (encounter.spriteConfigs && introVisuals) {
        // If the encounter doesn't have any special visual intro, show sparkle for shiny Pokemon
        introVisuals.playShinySparkles();
      }

      const doEncounter = () => {
        const doShowEncounterOptions = () => {
          globalScene.ui.clearText();
          globalScene.ui.getMessageHandler().hideNameText();

          globalScene.phaseManager.unshiftNew("MysteryEncounterPhase");
          this.end();
        };

        const introDialogue = encounter.dialogue.intro;
        if (showEncounterMessage && introDialogue) {
          const FIRST_DIALOGUE_PROMPT_DELAY = 750;
          let i = 0;
          const showNextDialogue = () => {
            const nextAction = i === introDialogue.length - 1 ? doShowEncounterOptions : showNextDialogue;
            const dialogue = introDialogue[i];
            const title = getEncounterText(dialogue?.speaker);
            const text = getEncounterText(dialogue.text)!;
            i++;
            if (title) {
              globalScene.ui.showDialogue(text, title, null, nextAction, 0, i === 1 ? FIRST_DIALOGUE_PROMPT_DELAY : 0);
            } else {
              globalScene.ui.showText(text, null, nextAction, i === 1 ? FIRST_DIALOGUE_PROMPT_DELAY : 0, true);
            }
          };

          if (introDialogue.length > 0) {
            showNextDialogue();
          }
        } else {
          doShowEncounterOptions();
        }
      };

      const encounterMessage = i18next.t("battle:mysteryEncounterAppeared");

      if (encounterMessage) {
        doTrainerExclamation();
        globalScene.ui.showDialogue(encounterMessage, "???", null, () => {
          globalScene.charSprite.hide().then(() => globalScene.hideFieldOverlay(250).then(() => doEncounter()));
        });
      } else {
        doEncounter();
      }
    }
  }

  end() {
    const enemyField = globalScene.getEnemyField();

    enemyField.forEach((enemyPokemon, e) => {
      if (enemyPokemon.isShiny(true)) {
        globalScene.phaseManager.unshiftNew("ShinySparklePhase", BattlerIndex.ENEMY + e);
      }
      /** This sets Eternatus' held item to be untransferrable, preventing it from being stolen */
      if (
        enemyPokemon.species.speciesId === SpeciesId.ETERNATUS
        && (globalScene.gameMode.isBattleClassicFinalBoss(globalScene.currentBattle.waveIndex)
          || globalScene.gameMode.isEndlessMajorBoss(globalScene.currentBattle.waveIndex))
      ) {
        const enemyMBH = globalScene.findModifier(
          m => m instanceof TurnHeldItemTransferModifier,
          false,
        ) as TurnHeldItemTransferModifier;
        if (enemyMBH) {
          globalScene.removeModifier(enemyMBH, true);
          enemyMBH.setTransferrableFalse();
          globalScene.addEnemyModifier(enemyMBH);
        }
      }
    });

    if (![BattleType.TRAINER, BattleType.MYSTERY_ENCOUNTER].includes(globalScene.currentBattle.battleType)) {
      const ivScannerModifier = globalScene.findModifier(m => m instanceof IvScannerModifier);
      if (ivScannerModifier) {
        enemyField.map(p => globalScene.phaseManager.pushNew("ScanIvsPhase", p.getBattlerIndex()));
      }
    }

    if (!this.loaded) {
      // Local fork (2026-11-27): the summons and "switch?" prompts of every field slot (three in a triple battle) from
      // the shared helpers (field-summon-utils.ts), the same phases as before in single and double battles
      queueNewWavePlayerSummons();

      if (
        globalScene.currentBattle.battleType !== BattleType.TRAINER
        && (globalScene.currentBattle.waveIndex > 1 || !globalScene.gameMode.isDaily)
      ) {
        queuePlayerCheckSwitches("spare");
      }
    }
    handleTutorial(Tutorial.ACCESS_MENU).then(() => super.end());

    globalScene.phaseManager.pushNew("InitEncounterPhase");
  }

  protected displayFinalBossDialogue(): void {
    const { gameData, ui } = globalScene;
    const enemy = globalScene.getEnemyPokemon();

    ui.showText(
      this.getEncounterMessage(),
      null,
      () => {
        const localizationKey = "battleSpecDialogue:encounter";
        if (ui.shouldSkipDialogue(localizationKey)) {
          // Logging mirrors logging found in dialogue-ui-handler
          console.log(`Dialogue ${localizationKey} skipped`);
          this.doEncounterCommon(false);
        } else {
          const count = 5643853 + gameData.gameStats.classicSessionsPlayed;
          // The line below checks if an English ordinal is necessary or not based on whether an entry for encounterLocalizationKey exists in the language or not.
          const ordinalUsed =
            !i18next.exists(localizationKey, { fallbackLng: [] }) || i18next.resolvedLanguage === "en"
              ? i18next.t("battleSpecDialogue:key", {
                  count,
                  ordinal: true,
                })
              : "";
          const cycleCount = count.toLocaleString() + ordinalUsed;
          const cycleCountNoOrdinal = count.toLocaleString();
          const genderIndex = settings.general.playerGender;
          const genderStr = PlayerGender[genderIndex].toLowerCase();
          const encounterDialogue = i18next.t(localizationKey, {
            context: genderStr,
            cycleCount,
            cycleCountNoOrdinal,
          });
          if (!gameData.getSeenDialogues()[localizationKey]) {
            gameData.saveSeenDialogue(localizationKey);
          }
          ui.showDialogue(encounterDialogue, enemy?.species.name, null, () => {
            this.doEncounterCommon(false);
          });
        }
      },
      1500,
      true,
    );
  }

  /**
   * Set biome weather if and only if this encounter is the start of a new biome.
   * @remarks
   * By using function overrides, this should happen if and only if this phase
   * is exactly a `NewBiomeEncounterPhase` or an `EncounterPhase` (to account for
   * Wave 1 of a Daily Run), but NOT `NextEncounterPhase` (which starts the next
   * wave in the same biome).
   */
  protected trySetWeatherIfNewBiome(): void {
    globalScene.arena.setBiomeWeather();
  }

  /**
   * Set biome terrain if and only if this encounter is the start of a new biome.
   * @remarks
   * By using function overrides, this should happen if and only if this phase
   * is exactly a `NewBiomeEncounterPhase` or an `EncounterPhase` (to account for
   * Wave 1 of a Daily Run), but NOT `NextEncounterPhase` (which starts the next
   * wave in the same biome).
   */
  protected trySetTerrainIfNewBiome(): void {
    globalScene.arena.setBiomeTerrain();
  }
}
