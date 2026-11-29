import { audioManager } from "#app/global-audio-manager";
import { globalScene } from "#app/global-scene";
import { settings } from "#app/global-settings-manager";
import { getPokemonNameWithAffix } from "#app/messages";
import { allMoves } from "#data/data-lists";
import { awardProgressRibbons } from "#data/pokemon-marks";
import { runLeavesClearRecords } from "#data/session-editor-flags"; // Local fork (2026-11-22)
import { ExpNotification } from "#enums/exp-notification";
import { LearnableMoveSource } from "#enums/learnable-move-source";
import { getBaseLearnableMoveSource } from "#field/learnsets";
import type { PlayerPokemon } from "#field/pokemon";
import { PlayerPartyMemberPokemonPhase } from "#phases/player-party-member-pokemon-phase";
import { LevelAchv } from "#system/achv";
import { NumberHolder } from "#utils/common";
import i18next from "i18next";

export class LevelUpPhase extends PlayerPartyMemberPokemonPhase {
  public readonly phaseName = "LevelUpPhase";
  protected lastLevel: number;
  protected level: number;
  protected pokemon: PlayerPokemon = this.getPlayerPokemon();

  constructor(partyMemberIndex: number, lastLevel: number, level: number) {
    super(partyMemberIndex);

    this.lastLevel = lastLevel;
    this.level = level;
  }

  public override start(): void {
    super.start();

    // Local fork (2026-11-22), review fix: nor a level of a run the Session Editor saved (session-editor-flags.ts)
    if (this.level > globalScene.gameData.gameStats.highestLevel && runLeavesClearRecords()) {
      globalScene.gameData.gameStats.highestLevel = this.level;
    }

    globalScene.validateAchvs(LevelAchv, new NumberHolder(this.level));
    // Local fork (2026-11-17): the footprint ribbons, for reaching level 200 and level 100,000 (pokemon-marks.ts)
    awardProgressRibbons();

    const prevStats = this.pokemon.stats.slice(0);

    this.pokemon.calculateStats();
    this.pokemon.updateInfo();

    switch (settings.general.partyExpNotificationMode) {
      case ExpNotification.DEFAULT:
        this.showLevelUpMessages(prevStats).then(() => this.end());
        return;
      case ExpNotification.ONLY_LEVEL_UP:
        // we still want to display the stats if activated
        globalScene.ui
          .getMessageHandler()
          .promptLevelUpStats(this.partyMemberIndex, prevStats, false)
          .then(() => this.end());
        return;
      case ExpNotification.SKIP:
        this.end();
        return;
    }
  }

  private async showLevelUpMessages(prevStats: number[]): Promise<void> {
    audioManager.playSound("se/level_up_fanfare");

    const { promise, resolve } = Promise.withResolvers<void>();

    globalScene.ui.showText(
      i18next.t("battle:levelUp", {
        pokemonName: getPokemonNameWithAffix(this.pokemon),
        level: this.level,
      }),
      null,
      () =>
        globalScene.ui
          .getMessageHandler()
          .promptLevelUpStats(this.partyMemberIndex, prevStats, false)
          .then(() => resolve()),
      null,
      true,
    );

    return promise;
  }

  public override end(): void {
    // this if check feels like an unnecessary optimization
    if (this.lastLevel < 100) {
      const levelMoves = this.getPokemon().getLevelMoves({
        startingLevel: this.lastLevel + 1,
        includePrevolutionMoves: true,
      });
      const prevoMoves = levelMoves.filter(
        ([, , source]) => getBaseLearnableMoveSource(source) === LearnableMoveSource.PREVO,
      );
      const newMoves = levelMoves.filter(
        ([, , source]) => getBaseLearnableMoveSource(source) !== LearnableMoveSource.PREVO,
      );

      for (const [, moveId] of newMoves) {
        globalScene.phaseManager.unshiftNew("LearnMovePhase", this.partyMemberIndex, moveId);
      }
      for (const [, moveId] of prevoMoves) {
        globalScene.phaseManager.queueMessage(
          i18next.t("battle:prevoMovePrompt", {
            pokemonName: getPokemonNameWithAffix(this.pokemon),
            moveName: allMoves[moveId].name,
          }),
          null,
          true,
        );
      }
    }
    if (!this.pokemon.pauseEvolutions) {
      const evolution = this.pokemon.getEvolution();
      if (evolution) {
        this.pokemon.breakIllusion();
        globalScene.phaseManager.unshiftNew("EvolutionPhase", this.pokemon, evolution, this.lastLevel);
      }
    }
    super.end();
    return;
  }
}
