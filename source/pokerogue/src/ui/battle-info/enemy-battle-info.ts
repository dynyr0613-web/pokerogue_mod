import { globalScene } from "#app/global-scene";
import { settings } from "#app/global-settings-manager";
import { Stat } from "#enums/stat";
import { TextStyle } from "#enums/text-style";
import { TypeHints } from "#enums/type-hints";
import type { EnemyPokemon } from "#field/pokemon";
import { BattleFlyout } from "#ui/battle-flyout";
import type { AlphaElement, BattleInfoParamList, LayoutElement } from "#ui/battle-info";
import { BattleInfo, TITLE_STALE } from "#ui/battle-info";
import {
  TRIPLE_STRIP_HEIGHT,
  TRIPLE_STRIP_LABEL_END,
  TRIPLE_STRIP_LABEL_TEXTURE,
  TRIPLE_STRIP_LAYOUT,
} from "#ui/battle-info-strips";
import { addTextObject } from "#ui/text";
import { addWindow, WindowVariant } from "#ui/ui-theme";
import { getLocalizedSpriteKey } from "#utils/common";
import i18next from "i18next";
import type { GameObjects } from "phaser";

/** Local fork (2026-11-17): the width of icons that fits left of a status before the HP bar's label, in px */
const MAX_ICONS_WITH_STATUS = 18;

export class EnemyBattleInfo extends BattleInfo {
  protected player: false = false;
  protected championRibbon: Phaser.GameObjects.Sprite;
  protected ownedIcon: Phaser.GameObjects.Sprite;
  protected flyoutMenu: BattleFlyout;

  protected hpBarSegmentDividers: GameObjects.Rectangle[] = [];

  // #region Type effectiveness hint objects

  protected effectivenessContainer: Phaser.GameObjects.Container;
  protected effectivenessWindow: Phaser.GameObjects.NineSlice;
  protected effectivenessText: Phaser.GameObjects.Text;
  protected currentEffectiveness?: string | undefined;
  /**
   * Local fork (2026-11-27): a triple battle's strip shows the hint as a one-line label right of it (the window above
   * is 20 px high and would cover the next strip): the strip's end, cut by the recipe, as a 3-slice
   */
  protected stripEffectiveness: Phaser.GameObjects.Container;
  protected stripEffectivenessWindow: Phaser.GameObjects.NineSlice;
  protected stripEffectivenessText: Phaser.GameObjects.Text;

  // #endregion Type effectiveness hint objects

  override get statOrder(): Stat[] {
    return [Stat.HP, Stat.ATK, Stat.DEF, Stat.SPATK, Stat.SPDEF, Stat.ACC, Stat.EVA, Stat.SPD];
  }

  override getTextureName(): string {
    return this.boss ? "pbinfo_enemy_boss" : "pbinfo_enemy_mini";
  }

  /** Local fork (2026-11-27): the owned icon, the ribbon, the flyout and the hint window move with the box */
  protected override getLayoutElements(): LayoutElement[] {
    return [
      ...super.getLayoutElements(),
      this.ownedIcon,
      this.championRibbon,
      this.flyoutMenu,
      this.effectivenessContainer,
    ];
  }

  /** Local fork (2026-11-27): the strip leaves out the owned icon, the ribbon and the flyout */
  protected override getStripHiddenElements(): AlphaElement[] {
    return [...super.getStripHiddenElements(), this.ownedIcon, this.championRibbon, this.flyoutMenu];
  }

  /** Local fork (2026-11-27): a boss's box has the long bar */
  protected override getNormalHpBarTexture(): string {
    return this.boss ? "overlay_hp_boss" : "overlay_hp";
  }

  /**
   * Local fork (2026-11-27): after a layout change the strip's label goes right of the strip, a boss's segment
   * dividers are drawn on the bar shown now (the strip's 48 px, or the boss box's), and the hint shows in its place
   */
  protected override onLayoutChanged(): void {
    super.onLayoutChanged();
    this.stripEffectiveness.setPosition(TRIPLE_STRIP_LAYOUT.labelX + this.stripDx, 0);
    const pokemon = this.infoPokemon as EnemyPokemon | null;
    if (this.boss && pokemon != null) {
      this.updateBossSegmentDividers(pokemon);
    }
    this.updateEffectiveness(this.currentEffectiveness);
  }

  override constructTypeIcons(): void {
    this.type1Icon = globalScene.add.sprite(-15, -15.5, "pbinfo_enemy_type1").setName("icon_type_1").setOrigin(0);
    this.type2Icon = globalScene.add.sprite(-15, -2.5, "pbinfo_enemy_type2").setName("icon_type_2").setOrigin(0);
    this.type3Icon = globalScene.add.sprite(0, -15.5, "pbinfo_enemy_type").setName("icon_type_3").setOrigin(0);
    this.add([this.type1Icon, this.type2Icon, this.type3Icon]);
  }

  constructor() {
    const posParams: BattleInfoParamList = {
      nameTextX: -124,
      nameTextY: -11.2,
      levelContainerX: -50,
      levelContainerY: -5,
      hpBarX: -71,
      hpBarY: 4.5,
      statBox: {
        xOffset: 5,
        paddingX: 2,
        statOverflow: 0,
      },
    };

    super(140, -141, false, posParams);

    this.ownedIcon = globalScene.add
      .sprite(0, 0, "icon_owned")
      .setName("icon_owned")
      .setVisible(false)
      .setOrigin(0, 0)
      .setPositionRelative(this.nameText, 0, 11.75);

    this.championRibbon = globalScene.add
      .sprite(0, 0, "champion_ribbon")
      .setName("icon_champion_ribbon")
      .setVisible(false)
      .setOrigin(0, 0)
      .setPositionRelative(this.nameText, 8, 11.75);
    // Ensure these icons are positioned below the stats container
    this.addAt([this.ownedIcon, this.championRibbon], this.getIndex(this.statsContainer));

    this.flyoutMenu = new BattleFlyout(this.player);
    this.add(this.flyoutMenu);

    this.moveBelow<Phaser.GameObjects.GameObject>(this.flyoutMenu, this.box);

    this.effectivenessContainer = globalScene.add
      .container(0, 0)
      .setVisible(false)
      .setPositionRelative(this.type1Icon, 22, 4);
    this.add(this.effectivenessContainer);

    this.effectivenessText = addTextObject(5, 4.5, "", TextStyle.BATTLE_INFO);
    this.effectivenessWindow = addWindow(0, 0, 0, 20, undefined, false, undefined, undefined, WindowVariant.XTHIN);

    this.effectivenessContainer.add([this.effectivenessWindow, this.effectivenessText]);

    // Local fork (2026-11-27): the triple battle strip's label (see the field)
    this.stripEffectivenessWindow = globalScene.add
      .nineslice(
        0,
        0,
        TRIPLE_STRIP_LABEL_TEXTURE,
        undefined,
        TRIPLE_STRIP_LABEL_END * 2,
        TRIPLE_STRIP_HEIGHT,
        TRIPLE_STRIP_LABEL_END,
        TRIPLE_STRIP_LABEL_END,
        0,
        0,
      )
      .setOrigin(0, 0.5);
    this.stripEffectivenessText = addTextObject(
      TRIPLE_STRIP_LAYOUT.labelTextX,
      TRIPLE_STRIP_LAYOUT.nameY,
      "",
      TextStyle.BATTLE_INFO,
    ).setOrigin(0);
    this.stripEffectiveness = globalScene.add
      .container(0, 0)
      .setName("container_strip_effectiveness")
      .setVisible(false);
    this.stripEffectiveness.add([this.stripEffectivenessWindow, this.stripEffectivenessText]);
    this.add(this.stripEffectiveness);
  }

  override initInfo(pokemon: EnemyPokemon): void {
    this.flyoutMenu.initInfo(pokemon);
    super.initInfo(pokemon);

    if (this.nameText.visible) {
      this.nameText
        .on("pointerover", () =>
          globalScene.ui.showTooltip(
            "",
            i18next.t("battleInfo:generation", {
              generation: i18next.t(`starterSelectUiHandler:gen${pokemon.species.generation}`),
            }),
          ),
        )
        .on("pointerout", () => globalScene.ui.hideTooltip());
    }

    const dexEntry = globalScene.gameData.dexData[pokemon.species.speciesId];
    this.ownedIcon.setVisible(!!dexEntry.caughtAttr);
    const opponentPokemonDexAttr = pokemon.getDexAttr();
    if (
      globalScene.gameMode.isClassic
      && globalScene.gameData.starterData[pokemon.species.getRootSpeciesId()].classicWinCount > 0
      && globalScene.gameData.starterData[pokemon.species.getRootSpeciesId(true)].classicWinCount > 0
    ) {
      // Local fork (2026-11-17): placed with the rest of the row in layoutIconRow
      this.championRibbon.setVisible(true);
    }

    // Check if Player owns all genders and forms of the Pokemon
    const missingDexAttrs = (dexEntry.caughtAttr & opponentPokemonDexAttr) < opponentPokemonDexAttr;

    const ownedAbilityAttrs = globalScene.gameData.starterData[pokemon.species.getRootSpeciesId()].abilityAttr;

    // Check if the player owns ability for the root form
    const playerOwnsThisAbility = pokemon.checkIfPlayerHasAbilityOfStarter(ownedAbilityAttrs);

    if (missingDexAttrs || !playerOwnsThisAbility) {
      this.ownedIcon.setTint(0x808080);
    }

    if (this.boss) {
      this.updateBossSegmentDividers(pokemon as EnemyPokemon);
    }

    this.layoutIconRow(pokemon);
  }

  /**
   * Show or hide the type effectiveness multiplier window
   * Passing undefined will hide the window
   */
  updateEffectiveness(effectiveness?: string) {
    this.currentEffectiveness = effectiveness;
    // Local fork (2026-11-27): a triple battle's strip has its one-line label instead
    if (this.updateStripEffectiveness(effectiveness)) {
      return;
    }

    if (
      settings.display.typeHintsMode === TypeHints.OFF
      || effectiveness === undefined
      || this.flyoutMenu.flyoutVisible
    ) {
      this.effectivenessContainer.setVisible(false);
      return;
    }

    this.effectivenessText.setText(effectiveness);
    this.effectivenessWindow.width = 10 + this.effectivenessText.displayWidth;
    this.effectivenessContainer.setVisible(true);
  }

  /**
   * Local fork (2026-11-27): the triple battle strip's hint label: shown right of the strip as the window would be
   * (Type Hints on, a hint given, the flyout closed); the window stays hidden while the strip shows
   * @returns Whether the strip shows (then the window is not used)
   */
  private updateStripEffectiveness(effectiveness?: string): boolean {
    const strip = this.isStripLayout();
    const show =
      strip
      && settings.display.typeHintsMode !== TypeHints.OFF
      && effectiveness !== undefined
      && !this.flyoutMenu.flyoutVisible;
    if (show) {
      this.stripEffectivenessText.setText(effectiveness);
      this.stripEffectivenessWindow.width = Math.max(
        TRIPLE_STRIP_LABEL_END * 2,
        TRIPLE_STRIP_LAYOUT.labelTextX * 2 + this.stripEffectivenessText.displayWidth,
      );
    }
    this.stripEffectiveness.setVisible(show);
    if (strip) {
      this.effectivenessContainer.setVisible(false);
    }
    return strip;
  }

  /**
   * Request the flyoutMenu to toggle if available and hides or shows the effectiveness window where necessary
   */
  toggleFlyout(visible: boolean): void {
    // Local fork (2026-11-27): a triple battle's strip opens into the double battle's box for the flyout too
    if (this.tripleSlot !== null) {
      this.flyoutHeld = visible;
      this.updateTripleExpansion();
    }
    this.flyoutMenu.toggleFlyout(visible);

    if (visible) {
      this.effectivenessContainer.setVisible(false);
    } else {
      this.updateEffectiveness(this.currentEffectiveness);
    }
  }

  updateBossSegments(pokemon: EnemyPokemon): void {
    const boss = !!pokemon.bossSegments;
    // Local fork (2026-11-27): the code below changes the double battle's box; a triple battle's strip is laid over it
    if (boss !== this.boss && this.tripleSlot !== null) {
      this.withNormalLayout(() => this.updateBossSegments(pokemon));
      return;
    }

    if (boss !== this.boss) {
      this.boss = boss;

      [
        this.nameText,
        this.genderText,
        this.teraIcon,
        this.splicedIcon,
        this.shinyIcon,
        this.ownedIcon,
        this.championRibbon,
        // Local fork (2026-11-17): the mark icons and the title move with the name too; left behind they covered the
        // boss HP label
        ...this.markIcons,
        this.titleText,
        this.statusIndicator,
        this.statValuesContainer,
      ].map(e => (e.x += 48 * (boss ? -1 : 1)));
      // Local fork (2026-11-17): and so does the left end of the row, which the name and the icons are placed from
      this.nameTextBaseX += 48 * (boss ? -1 : 1);
      // The boss box has more room for the name and the title, so they are worked out again at the next update
      this.lastTitle = TITLE_STALE;
      this.hpBar.x += 38 * (boss ? -1 : 1);
      this.hpBar.y += 2 * (this.boss ? -1 : 1);
      this.hpBar.setTexture(`overlay_hp${boss ? "_boss" : ""}`);
      this.hpLabel.x += 38 * (boss ? -1 : 1);
      this.hpLabel.y += 1 * (this.boss ? -1 : 1);
      this.hpLabel.setTexture(getLocalizedSpriteKey(`overlay_hp_label${boss ? "_boss" : ""}`));
      this.levelContainer.x += 2 * (boss ? -1 : 1);
      this.box.setTexture(this.getTextureName());
      this.statsBox.setTexture(`${this.getTextureName()}_stats`);
    }

    this.bossSegments = boss ? pokemon.bossSegments : 0;
    this.updateBossSegmentDividers(pokemon);
  }

  updateBossSegmentDividers(pokemon: EnemyPokemon): void {
    while (this.hpBarSegmentDividers.length > 0) {
      this.hpBarSegmentDividers.pop()?.destroy();
    }

    if (this.boss && this.bossSegments > 1) {
      const isLegacyUiTheme = settings.isLegacyTheme;
      // Local fork (2026-11-27): a triple battle's strip keeps the 48-px bar (two rows): its dividers cross both
      const strip = this.isStripLayout();
      const maxHp = pokemon.getMaxHp();
      for (let s = 1; s < this.bossSegments; s++) {
        const dividerX = (Math.round((maxHp / this.bossSegments) * s) / maxHp) * this.hpBar.width;
        const divider = globalScene.add.rectangle(
          0,
          0,
          1,
          strip ? this.hpBar.height : this.hpBar.height - (isLegacyUiTheme ? 0 : 1),
          pokemon.bossSegmentIndex >= s ? 0xffffff : 0x404040,
        );
        divider.setOrigin(0.5, 0).setName("hpBar_divider_" + s.toString());
        this.add(divider);
        this.moveBelow(divider as Phaser.GameObjects.GameObject, this.statsContainer);

        divider.setPositionRelative(this.hpBar, dividerX, strip || isLegacyUiTheme ? 0 : 1);
        this.hpBarSegmentDividers.push(divider);
      }
    }
  }

  /**
   * Local fork (2026-11-17): place the row under the name from its left end: the mark icons, the owned icon, the
   * classic-win ribbon, then the status. With a status there is room for 18 px of icons before the HP bar's label; if
   * they need more, the marks give way while the status shows (they used to cover its letters).
   * @returns Where the status goes, from the left end of the row
   */
  private layoutIconRow(pokemon: EnemyPokemon): number {
    const otherWidth = (this.ownedIcon.visible ? 8 : 0) + (this.championRibbon.visible ? 8 : 0);
    this.updateMarkIcons(pokemon);
    if (pokemon.status?.effect && this.getMarkIconsWidth() + otherWidth > MAX_ICONS_WITH_STATUS) {
      this.updateMarkIcons(pokemon, false);
    }
    const x = this.nameTextBaseX + this.getMarkIconsWidth();
    const y = this.nameText.y + 11.75;
    this.ownedIcon.setPosition(x, y);
    this.championRibbon.setPosition(x + (this.ownedIcon.visible ? 8 : 0), y);
    return this.getMarkIconsWidth() + otherWidth;
  }

  override updateStatusIcon(pokemon: EnemyPokemon): void {
    super.updateStatusIcon(pokemon, this.layoutIconRow(pokemon));
  }

  protected override updatePokemonHp(
    pokemon: EnemyPokemon,
    resolve: (r: void | PromiseLike<void>) => void,
    instant?: boolean,
  ): void {
    super.updatePokemonHp(pokemon, resolve, instant);
    this.lastHp = pokemon.hp;
  }
}
