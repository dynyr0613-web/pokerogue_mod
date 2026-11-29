import { globalScene } from "#app/global-scene";
import { PartyUiMode } from "#enums/party-ui-mode";
import { SwitchType } from "#enums/switch-type";
import { UiMode } from "#enums/ui-mode";
import type { PlayerPokemon, Pokemon } from "#field/pokemon";
import { BattlePhase } from "#phases/battle-phase";
import type { PartyOption } from "#ui/party-ui-handler";
import { PartyUiHandler } from "#ui/party-ui-handler";
import { toDmgValue } from "#utils/common";
import i18next from "i18next";

/**
 * Sets the Party UI and handles the effect of Revival Blessing
 * when used by one of the player's Pokemon.
 */
export class RevivalBlessingPhase extends BattlePhase {
  public readonly phaseName = "RevivalBlessingPhase";
  constructor(protected user: PlayerPokemon) {
    super();
  }

  public override start(): void {
    globalScene.ui.setMode(
      UiMode.PARTY,
      PartyUiMode.REVIVAL_BLESSING,
      this.user.getFieldIndex(),
      (slotIndex: number, _option: PartyOption) => {
        if (slotIndex >= 0 && slotIndex < 6) {
          const pokemon = globalScene.getPlayerParty()[slotIndex];
          if (!pokemon || !pokemon.isFainted()) {
            return this.end();
          }

          pokemon.resetTurnData();
          pokemon.resetStatus(true, false, false, false);
          pokemon.heal(Math.min(toDmgValue(0.5 * pokemon.getMaxHp()), pokemon.getMaxHp()));
          globalScene.phaseManager.queueMessage(
            i18next.t("moveTriggers:revivalBlessing", {
              pokemonName: pokemon.name,
            }),
            0,
            true,
          );

          const allyPokemon = this.user.getAlly();
          // Local fork (2026-11-27): a field slot is any slot below the field size (three in a triple battle)
          const fieldSize = globalScene.currentBattle.getBattlerCount();
          if (globalScene.currentBattle.double && globalScene.getPlayerParty().length > 1 && allyPokemon != null) {
            // In a triple battle the revived party Pokémon fills the first fainted field slot beside the user
            let faintedAlly: Pokemon | undefined = allyPokemon.isFainted() ? allyPokemon : undefined;
            if (fieldSize >= 3) {
              faintedAlly = globalScene.getPlayerField().find(p => p !== this.user && p.isFainted());
            }
            if (slotIndex < fieldSize) {
              // Revived ally pokemon
              globalScene.phaseManager.unshiftNew(
                "SwitchSummonPhase",
                SwitchType.SWITCH,
                pokemon.getFieldIndex(),
                slotIndex,
                false,
                true,
              );
              globalScene.phaseManager.unshiftNew("ToggleDoublePositionPhase", true);
            } else if (faintedAlly != null) {
              // Revived party pokemon, and ally pokemon is fainted
              globalScene.phaseManager.unshiftNew(
                "SwitchSummonPhase",
                SwitchType.SWITCH,
                faintedAlly.getFieldIndex(),
                slotIndex,
                false,
                true,
              );
              globalScene.phaseManager.unshiftNew("ToggleDoublePositionPhase", true);
            }
          }
        }
        globalScene.ui.setMode(UiMode.MESSAGE).then(() => this.end());
      },
      PartyUiHandler.FilterFainted,
    );
  }
}
