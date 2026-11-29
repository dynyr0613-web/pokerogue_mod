import { globalScene } from "#app/global-scene";
import { settings } from "#app/global-settings-manager";
import { ALPHA_MAX_BOOST } from "#data/alpha-pokemon";
import { Gender, getGenderColor, getGenderSymbol } from "#data/gender";
import { getMarkKey, getPokemonTitle, MARKS_ATLAS_KEY, WILD_MARKS } from "#data/pokemon-marks";
import { getTypeRgb } from "#data/type";
import { PokemonMark } from "#enums/pokemon-mark";
import { PokemonType } from "#enums/pokemon-type";
import { Stat } from "#enums/stat";
import { StatusEffect } from "#enums/status-effect";
import { TextStyle } from "#enums/text-style";
import type { Pokemon } from "#field/pokemon";
import { getVariantTint } from "#sprites/variant";
import {
  BOSS_SHOW_SHIFT,
  getExpandingStripSlots,
  getMoveDetailCardTop,
  getTripleStripRect,
  type StripSide,
  setMoveDetailCardTop,
  TRIPLE_EXPANDED_POSITIONS,
  TRIPLE_STRIP_LAYOUT,
  TRIPLE_STRIP_POSITIONS,
  TRIPLE_STRIP_TEXTURES,
  type TripleSlot,
} from "#ui/battle-info-strips";
import { addTextObject } from "#ui/text";
import { fixedInt, getLocalizedSpriteKey, getShinyDescriptor } from "#utils/common";
import { getPokemonTypeLocaleKey } from "#utils/i18n";
import i18next from "i18next";
import Phaser from "phaser";

/**
 * Parameters influencing the position of elements within the battle info container
 */
export type BattleInfoParamList = {
  /** X offset for the name text*/
  nameTextX: number;
  /** Y offset for the name text */
  nameTextY: number;
  /** X offset for the level container */
  levelContainerX: number;
  /** Y offset for the level container */
  levelContainerY: number;
  /** X offset for the hp bar */
  hpBarX: number;
  /** Y offset for the hp bar */
  hpBarY: number;
  /** Parameters for the stat box container */
  statBox: {
    /** The starting offset from the left of the label for the entries in the stat box */
    xOffset: number;
    /** The X padding between each number column */
    paddingX: number;
    /** The index of the stat entries at which paddingX is used instead of startingX */
    statOverflow: number;
  };
};

/** Local fork (2026-11-27): a part of the info a layout places (the triple battle's strips) */
export type LayoutElement = { x: number; y: number; setPosition(x?: number, y?: number): unknown };
/** Local fork (2026-11-27): a part of the info the strip may leave out (made transparent) */
export type AlphaElement = { setAlpha(value?: number): unknown };

/** Local fork (2026-11-27): how the double battle's box was laid out, to come back to it from the triple battle's strip */
interface NormalLayout {
  /** Each of `getLayoutElements()`'s x and y, in that order */
  readonly positions: (readonly [number, number])[];
  readonly nameTextBaseX: number;
  readonly baseLvContainerX: number;
}

/**
 * Local fork (2026-11-27): the move detail card opened (its top, field UI y) or closed (`null`): the foes' triple
 * battle strips stay closed where their opened boxes would reach under it (`getExpandingStripSlots`)
 * @param top - The card's top, `null` when it closes
 */
export function noteMoveDetailCard(top: number | null): void {
  setMoveDetailCardTop(top);
  if (!globalScene) {
    return;
  }
  for (const pokemon of globalScene.getEnemyField()) {
    pokemon?.getBattleInfo()?.updateTripleExpansion();
  }
}

/** Local fork (2026-11-17): the mark icons are 40 px; 0.2 makes them 8 px, one px apart */
const MARK_ICON_SCALE = 0.2;
const MARK_ICON_PITCH = 9;

/** Local fork (2026-11-17): a `lastTitle` no Pokémon has, to have the name and the title worked out again */
export const TITLE_STALE = "\u0000";

/** Local fork (2026-11-17): the gap between the title and the name, in px */
export const TITLE_GAP = 1.5;

/**
 * Local fork (2026-11-18): "Lv" (8 px wide) is drawn up to 5.5 px right of the level container, so it starts 2.5 px
 * left of it; the name, the gender symbol and the icons after it keep {@linkcode LV_GAP} px clear of it
 */
const LV_LABEL_LEFT = 2.5;
const LV_GAP = 1.5;
/**
 * Local fork (2026-11-18): the room the name's trailing parts are given in {@linkcode BattleInfo.getNameWidthLimit},
 * in px, each with the 1 px before it: the gender symbol (4.5 px), the fusion and shiny icons, and the alpha badge
 * (its number, at most two digits of 3.75 px, then the crown, whose drawing ends 7.25 px after the number)
 */
const GENDER_ROOM = 6;
const ICON_ROOM = 8;
export const ALPHA_BADGE_ROOM = 16;
/**
 * Local fork (2026-11-18): the alpha badge's number in 10 px digits on the name's baseline (the name's 12 px letters
 * stand on it 9 px down, these 7.5 px down), and the crown after it: its drawing starts 5 of its 40 px in (1.125 px
 * at 0.225), and stands half a pixel after the number
 */
const ALPHA_NUMBER_DY = 1.5;
const ALPHA_ICON_SCALE = 0.225;
const ALPHA_ICON_INSET = 5 * ALPHA_ICON_SCALE;
const ALPHA_ICON_GAP = 0.5;

/**
 * Local fork (2026-11-18): how the worn mark's title and the name share the room before the gender symbol and "Lv".
 * The title is never cut into a fragment (it used to become "1000." or push the name down to "지그제구."): it is shown
 * whole with the whole name, or not at all, and then the name is shortened as the game always did. Messages still say
 * the title in full (getTitledName).
 * @param title - The worn mark's title, `""` for none
 * @param name - The name as the game shows it
 * @param allowance - The width the title, the gap after it and the name may take ({@linkcode BattleInfo.getNameWidthLimit})
 * @param measureTitle - The drawn width of a title
 * @param measureName - The drawn width of a name
 * @returns The title to show (`""` for none) and the name, with their widths; the title's includes the gap after it
 */
export function fitTitleAndName(
  title: string,
  name: string,
  allowance: number,
  measureTitle: (text: string) => number,
  measureName: (text: string) => number,
): { title: string; name: string; titleWidth: number; nameWidth: number } {
  let nameWidth = measureName(name);
  if (title) {
    const titleWidth = measureTitle(title) + TITLE_GAP;
    if (titleWidth + nameWidth <= allowance) {
      return { title, name, titleWidth, nameWidth };
    }
  }
  // No title: the name as the game shortens it. The length guard stops the loop at "." if a huge level ever leaves no
  // room at all (it would never end otherwise)
  let displayName = name;
  while (displayName.length > 1 && nameWidth > allowance) {
    displayName = `${displayName.slice(0, displayName.endsWith(".") ? -2 : -1).trimEnd()}.`;
    nameWidth = measureName(displayName);
  }
  return { title: "", name: displayName, titleWidth: 0, nameWidth };
}

export abstract class BattleInfo extends Phaser.GameObjects.Container {
  public static readonly EXP_GAINS_DURATION_BASE = 1650;

  protected baseY: number;
  protected baseLvContainerX: number;

  protected player: boolean;
  protected mini: boolean;
  protected boss: boolean;
  protected bossSegments: number;
  protected offset: boolean;
  protected lastName: string | null;
  protected lastTeraType: PokemonType;
  protected lastStatus: StatusEffect;
  protected lastHp: number;
  protected lastMaxHp: number;
  protected lastHpFrame: string | null;
  protected lastStats: string;

  // Local fork (2026-11-27): the Triple Battle challenge's one-row strips (see `setTripleSlot`)
  /** Where the constructor put the container: the double battle's layouts are worked out from it */
  private readonly homeX: number;
  private readonly homeY: number;
  /** The triple field slot whose strip this shows, `null` for the single / double boxes */
  protected tripleSlot: TripleSlot | null = null;
  /** Whether the strip shows opened into the double battle's box */
  protected stripExpanded = false;
  /** Whether the stats key is held (`toggleStats`), and the enemy's flyout key (`toggleFlyout`) */
  protected statsHeld = false;
  protected flyoutHeld = false;
  /** How the double battle's box was laid out when the strip was entered, `null` outside a triple slot */
  private normalLayout: NormalLayout | null = null;
  /** `setMini` / `setOffset` asked for while the strip shows, done when it is left */
  private pendingMini: boolean | null = null;
  private pendingOffset: boolean | null = null;
  /** How far right of their places in the double battle's box the strip's parts stand */
  protected stripDx = 0;
  /** The Pokémon this info was last set for (a layout change fits its name again) */
  protected infoPokemon: Pokemon | null = null;

  protected box: Phaser.GameObjects.Sprite;
  protected nameText: Phaser.GameObjects.Text;
  protected genderText: Phaser.GameObjects.Text;
  protected teraIcon: Phaser.GameObjects.Sprite;
  protected shinyIcon: Phaser.GameObjects.Sprite;
  protected fusionShinyIcon: Phaser.GameObjects.Sprite;
  protected splicedIcon: Phaser.GameObjects.Sprite;
  /**
   * Local fork (2026-11-17): an alpha's badge after the other icons next to the name, for the player's and the enemy's
   * Pokémon alike: its mark (golden at the full boost) with the stat boost in percent as a number on it
   * (alpha-pokemon.ts; the user: "야생 우두머리는 전투 중에도 증가율이 보이게 해보죠" and "아군이 전투에서 표시될때도
   * 아이콘과 증가율 표시가 있게 해보죠, 이름 옆에 우두머리 아이콘에 숫자를 추가한 아이콘이 있게 해서")
   */
  protected alphaIcon: Phaser.GameObjects.Image;
  protected alphaBoostText: Phaser.GameObjects.Text;
  /**
   * Local fork (2026-11-17): the title of the Pokémon's mark in small letters left of its name; the name and
   * everything placed after it move right by its width (the user: "이름은 왼쪽에 칭호를 표시하고 다른 요소들을 더 밀면
   * 될 것 같네요"). See `getPokemonTitle`.
   */
  protected titleText: Phaser.GameObjects.Text;
  protected lastTitle = "";
  /** Local fork (2026-11-18): the name's room it was last fitted to (a level digit more or less changes it) */
  protected lastNameLimit = -1;
  /** Where the name starts without a title: the left end of the row under it too */
  protected nameTextBaseX = 0;
  /**
   * Local fork (2026-11-17): the Pokémon's mark icons, for the player's and the enemy's Pokémon alike, from the far
   * left of the row under the name (the user: "증표 아이콘은 아군 적 둘다 흰부분 맨 왼쪽부터 붙어있게"): the mark it
   * wears, then its wild mark and the Mini Mark, two at most. The other icons of the row and the status come after.
   */
  protected markIcons: Phaser.GameObjects.Image[] = [];
  /** How many of them the Pokémon has marks for, and the width they take */
  protected shownMarkCount = 0;
  protected statusIndicator: Phaser.GameObjects.Sprite;
  protected levelContainer: Phaser.GameObjects.Container;
  protected hpLabel: Phaser.GameObjects.Image;
  protected hpBar: Phaser.GameObjects.Image;
  protected levelNumbersContainer: Phaser.GameObjects.Container;
  /**
   * Local fork (2026-11-28): where the level digits' container stands in the boxes (as made), for when a triple
   * battle's strip (which draws the digits at 5/6) is left
   */
  private readonly levelNumbersHome: readonly [number, number] = [9.5, -0.5];
  /** Local fork (2026-11-28): the scale the level digits are drawn at (5/6 in a triple battle's strip; for tests) */
  protected levelDigitScale = 1;
  protected type1Icon: Phaser.GameObjects.Sprite;
  protected type2Icon: Phaser.GameObjects.Sprite;
  protected type3Icon: Phaser.GameObjects.Sprite;
  protected expBar: Phaser.GameObjects.Image;

  protected statsContainer: Phaser.GameObjects.Container;
  protected statsBox: Phaser.GameObjects.Sprite;
  protected statValuesContainer: Phaser.GameObjects.Container;
  protected statNumbers: Phaser.GameObjects.Sprite[];

  get statOrder(): Stat[] {
    return [];
  }

  /** Helper method used by the constructor to create the tera and shiny icons next to the name */
  private constructIcons() {
    const hitArea = new Phaser.Geom.Rectangle(0, 0, 12, 15);
    const hitCallback = Phaser.Geom.Rectangle.Contains;

    this.teraIcon = globalScene.add
      .sprite(0, 0, "icon_tera")
      .setName("icon_tera")
      .setVisible(false)
      .setOrigin(0)
      .setScale(0.5)
      .setInteractive(hitArea, hitCallback)
      .setPositionRelative(this.nameText, 0, 2);

    this.shinyIcon = globalScene.add
      .sprite(0, 0, "shiny_star")
      .setName("icon_shiny")
      .setVisible(false)
      .setOrigin(0)
      .setScale(0.5)
      .setInteractive(hitArea, hitCallback)
      .setPositionRelative(this.nameText, 0, 2);

    this.fusionShinyIcon = globalScene.add
      .sprite(0, 0, "shiny_star_2")
      .setName("icon_fusion_shiny")
      .setVisible(false)
      .setOrigin(0)
      .setScale(0.5)
      .copyPosition(this.shinyIcon);

    this.splicedIcon = globalScene.add
      .sprite(0, 0, "icon_spliced")
      .setName("icon_spliced")
      .setVisible(false)
      .setOrigin(0)
      .setScale(0.5)
      .setInteractive(hitArea, hitCallback)
      .setPositionRelative(this.nameText, 0, 2);

    this.add([this.teraIcon, this.shinyIcon, this.fusionShinyIcon, this.splicedIcon]);

    // Local fork (2026-11-17): the alpha badge, see the fields. The mark icons are 40 px; 0.225 makes them 9 px.
    // 2026-11-18: the number no longer overlaps the icon, so it has no dark outline any more
    this.alphaIcon = globalScene.add
      .image(0, 0, MARKS_ATLAS_KEY, getMarkKey(PokemonMark.ALPHA_MARK))
      .setName("icon_alpha")
      .setVisible(false)
      .setOrigin(0)
      .setScale(ALPHA_ICON_SCALE);
    this.alphaBoostText = addTextObject(0, 0, "", TextStyle.BATTLE_INFO, { fontSize: "60px" })
      .setName("text_alpha_boost")
      .setVisible(false)
      .setOrigin(0);
    this.add([this.alphaIcon, this.alphaBoostText]);

    // Local fork (2026-11-17): the mark icons, see the field; below the stats container like the enemy's other icons
    for (let i = 0; i < 2; i++) {
      this.markIcons.push(
        globalScene.add
          .image(0, 0, MARKS_ATLAS_KEY, getMarkKey(PokemonMark.RARE_MARK))
          .setName(`icon_mark_${i}`)
          .setVisible(false)
          .setOrigin(0, 0)
          .setScale(MARK_ICON_SCALE),
      );
    }
    this.addAt(this.markIcons, this.getIndex(this.statsContainer));
  }

  /**
   * Local fork (2026-11-17): show or hide the alpha badge for the Pokémon and put it after the last icon next to the
   * name. Call it after the other icons have been placed.
   * @param pokemon - The Pokémon this info is for
   */
  protected updateAlphaBadge(pokemon: Pokemon): void {
    const isAlpha = pokemon.isAlpha();
    this.alphaIcon.setVisible(isAlpha);
    this.alphaBoostText.setVisible(isAlpha);
    if (!isAlpha) {
      return;
    }

    const x =
      this.nameText.displayWidth
      + this.genderText.displayWidth
      + 1
      + (this.teraIcon.visible ? this.teraIcon.displayWidth + 1 : 0)
      + (this.splicedIcon.visible ? this.splicedIcon.displayWidth + 1 : 0)
      + (this.shinyIcon.visible ? this.shinyIcon.displayWidth + 1 : 0);
    const golden = pokemon.alphaBoost >= ALPHA_MAX_BOOST;
    // Local fork (2026-11-18): the number on the name's line, then the crown after it. It used to sit lower than the
    // name and cover the crown's lower left (the user's first sketch)
    this.alphaBoostText.setText(`${pokemon.alphaBoost}`).setPositionRelative(this.nameText, x, ALPHA_NUMBER_DY);
    this.alphaIcon
      .setFrame(getMarkKey(golden ? PokemonMark.GOLDEN_ALPHA_MARK : PokemonMark.ALPHA_MARK))
      .setPositionRelative(
        this.nameText,
        x + this.alphaBoostText.displayWidth + ALPHA_ICON_GAP - ALPHA_ICON_INSET,
        0.5,
      );
  }

  /**
   * Submethod of the constructor that creates and adds the stats container to the battle info
   */
  protected constructStatContainer({ xOffset, paddingX, statOverflow }: BattleInfoParamList["statBox"]): void {
    this.statsContainer = globalScene.add.container(0, 0).setName("container_stats").setAlpha(0);
    this.add(this.statsContainer);

    this.statsBox = globalScene.add
      .sprite(0, 0, `${this.getTextureName()}_stats`)
      .setName("box_stats")
      .setOrigin(1, 0.5);
    this.statsContainer.add(this.statsBox);

    const statLabels: Phaser.GameObjects.Sprite[] = [];
    this.statNumbers = [];

    this.statValuesContainer = globalScene.add.container();
    this.statsContainer.add(this.statValuesContainer);

    const startingX = -this.statsBox.width + xOffset;

    // this gives us a different starting location from the left of the label and padding between stats for a player vs enemy
    // since the player won't have HP to show, it doesn't need to change from the current version

    for (const [i, s] of this.statOrder.entries()) {
      const isHp = s === Stat.HP;
      // we do a check for i > statOverflow to see when the stat labels go onto the next column
      // For enemies, we have HP (i=0) by itself then a new column, so we check for i > 0
      // For players, we don't have HP, so we start with i = 0 and i = 1 for our first column, and so need to check for i > 1
      const statX =
        i > statOverflow
          ? this.statNumbers[Math.max(i - 2, 0)].x + this.statNumbers[Math.max(i - 2, 0)].width + paddingX
          : startingX; // we have the Math.max(i - 2, 0) in there so for i===1 to not return a negative number; since this is now based on anything >0 instead of >1, we need to allow for i-2 < 0

      let statY = -this.statsBox.height / 2 + 4; // this is the baseline for the y-axis
      if (isHp || s === Stat.SPD) {
        statY += 5;
      } else if (this.player === !!(i % 2)) {
        // we compare i % 2 against this.player to tell us where to place the label
        // because this.battleStatOrder for enemies has HP, this.battleStatOrder[1]=ATK, but for players
        // this.battleStatOrder[0]=ATK, so this comparing i % 2 to this.player fixes this issue for us
        statY += 10;
      }

      const statLabel = globalScene.add
        .sprite(statX, statY, getLocalizedSpriteKey("pbinfo_stat"), Stat[s])
        .setName("icon_stat_label_" + i.toString())
        .setOrigin(0);
      statLabels.push(statLabel);
      this.statValuesContainer.add(statLabel);

      const statNumber = globalScene.add
        .sprite(statX + statLabel.width, statY, "pbinfo_stat_numbers", isHp ? "empty" : "3")
        .setName("icon_stat_number_" + i.toString())
        .setOrigin(0);
      this.statNumbers.push(statNumber);
      this.statValuesContainer.add(statNumber);

      if (isHp) {
        statLabel.setVisible(false);
        statNumber.setVisible(false);
      }
    }
  }

  /**
   * Submethod of the constructor that creates and adds the pokemon type icons to the battle info
   */
  protected abstract constructTypeIcons(): void;

  /**
   * @param x - The x position of the battle info container
   * @param y - The y position of the battle info container
   * @param player - Whether this battle info belongs to a player or an enemy
   * @param posParams - The parameters influencing the position of elements within the battle info container
   */
  constructor(x: number, y: number, player: boolean, posParams: BattleInfoParamList) {
    super(globalScene, x, y);
    this.homeX = x;
    this.homeY = y;
    this.baseY = y;
    this.player = player;
    this.mini = !player;
    this.boss = false;
    this.offset = false;
    this.lastName = null;
    this.lastTeraType = PokemonType.UNKNOWN;
    this.lastStatus = StatusEffect.NONE;
    this.lastHp = -1;
    this.lastMaxHp = -1;
    this.lastHpFrame = null;
    this.baseLvContainerX = posParams.levelContainerX;

    // Initially invisible and shown via Pokemon.showInfo
    this.setVisible(false);

    this.box = globalScene.add.sprite(0, 0, this.getTextureName()).setName("box").setOrigin(1, 0.5);
    this.add(this.box);

    this.nameText = addTextObject(posParams.nameTextX, posParams.nameTextY, "", TextStyle.BATTLE_INFO)
      .setName("text_name")
      .setOrigin(0);
    this.add(this.nameText);

    this.nameTextBaseX = posParams.nameTextX;
    this.titleText = addTextObject(posParams.nameTextX, posParams.nameTextY + 2.5, "", TextStyle.BATTLE_INFO, {
      fontSize: "52px",
    })
      .setName("text_title")
      .setOrigin(0);
    this.add(this.titleText);

    this.genderText = addTextObject(0, 0, "", TextStyle.BATTLE_INFO)
      .setName("text_gender")
      .setOrigin(0)
      .setPositionRelative(this.nameText, 0, 2);
    this.add(this.genderText);

    this.constructIcons();

    this.statusIndicator = globalScene.add
      .sprite(0, 0, getLocalizedSpriteKey("statuses"))
      .setName("icon_status")
      .setVisible(false)
      .setOrigin(0)
      .setPositionRelative(this.nameText, 0, 11.5);
    this.add(this.statusIndicator);

    this.levelContainer = globalScene.add
      .container(posParams.levelContainerX, posParams.levelContainerY)
      .setName("container_level");
    this.add(this.levelContainer);

    const levelOverlay = globalScene.add.image(5.5, 0, getLocalizedSpriteKey("overlay_lv")).setOrigin(1, 0.5);
    this.levelContainer.add(levelOverlay);

    this.hpBar = globalScene.add.image(posParams.hpBarX, posParams.hpBarY, "overlay_hp").setName("hp_bar").setOrigin(0);
    this.add(this.hpBar);

    this.hpLabel = globalScene.add
      .image(posParams.hpBarX - 1, posParams.hpBarY - 3, getLocalizedSpriteKey("overlay_hp_label"))
      .setOrigin(1, 0);
    this.add(this.hpLabel);

    this.levelNumbersContainer = globalScene.add
      .container(9.5, settings.isLegacyTheme ? 0 : -0.5)
      .setName("container_level");
    this.levelNumbersHome = [this.levelNumbersContainer.x, this.levelNumbersContainer.y];
    this.levelContainer.add(this.levelNumbersContainer);

    this.constructStatContainer(posParams.statBox);

    this.constructTypeIcons();
  }

  getStatsValueContainer(): Phaser.GameObjects.Container {
    return this.statValuesContainer;
  }

  // #region Initialization methods

  initSplicedIcon(pokemon: Pokemon, baseWidth: number) {
    this.splicedIcon.setPositionRelative(
      this.nameText,
      baseWidth + this.genderText.displayWidth + 1 + (this.teraIcon.visible ? this.teraIcon.displayWidth + 1 : 0),
      2.5,
    );
    this.splicedIcon.setVisible(pokemon.isFusion(true));
    this.splicedIcon
      .on("pointerover", () =>
        globalScene.ui.showTooltip(
          "",
          `${pokemon.species.getName(pokemon.formIndex)}/${pokemon.fusionSpecies?.getName(pokemon.fusionFormIndex)}`,
        ),
      )
      .on("pointerout", () => globalScene.ui.hideTooltip());
  }

  /**
   * Called by {@linkcode initInfo} to initialize the shiny icon
   * @param pokemon - The pokemon object attached to this battle info
   * @param baseXOffset - The x offset to use for the shiny icon
   * @param doubleShiny - Whether the pokemon is shiny and its fusion species is also shiny
   */
  protected initShinyIcon(pokemon: Pokemon, xOffset: number, doubleShiny: boolean) {
    const baseVariant = doubleShiny ? pokemon.variant : pokemon.getVariant(true);

    this.shinyIcon.setPositionRelative(
      this.nameText,
      xOffset
        + this.genderText.displayWidth
        + 1
        + (this.teraIcon.visible ? this.teraIcon.displayWidth + 1 : 0)
        + (this.splicedIcon.visible ? this.splicedIcon.displayWidth + 1 : 0),
      2.5,
    );
    this.shinyIcon
      .setTexture(`shiny_star${doubleShiny ? "_1" : ""}`)
      .setVisible(pokemon.isShiny())
      .setTint(getVariantTint(baseVariant));

    this.shinyIcon
      .on("pointerover", () => globalScene.ui.showTooltip("", i18next.t("common:shinyOnHover") + shinyDescriptor))
      .on("pointerout", () => globalScene.ui.hideTooltip());

    if (!this.shinyIcon.visible) {
      return;
    }

    let shinyDescriptor = "";
    if (doubleShiny || baseVariant) {
      shinyDescriptor = " (" + getShinyDescriptor(baseVariant);
      if (doubleShiny) {
        shinyDescriptor += "/" + getShinyDescriptor(pokemon.fusionVariant);
      }
      shinyDescriptor += ")";
    }
  }

  /**
   * Local fork (2026-11-17): set the mark icons for the Pokémon, from the left end of the row under the name.
   * @param pokemon - The Pokémon this info is for
   * @param visible - Whether to show them; the enemy's give way when there is no room next to a status
   */
  protected updateMarkIcons(pokemon: Pokemon, visible = true): void {
    const shownMarks = [
      ...new Set([
        ...(pokemon.equippedMark !== null && pokemon.marks.includes(pokemon.equippedMark)
          ? [pokemon.equippedMark]
          : []),
        ...pokemon.marks.filter(m => WILD_MARKS.includes(m) || m === PokemonMark.MINI_MARK),
      ]),
    ];
    this.shownMarkCount = Math.min(shownMarks.length, this.markIcons.length);
    this.markIcons.forEach((icon, i) => {
      const mark = shownMarks[i];
      icon.setVisible(mark !== undefined && visible);
      if (mark !== undefined) {
        icon.setFrame(getMarkKey(mark)).setPosition(this.nameTextBaseX + i * MARK_ICON_PITCH, this.nameText.y + 11.75);
      }
    });
  }

  /** The width the shown mark icons take in the row under the name */
  protected getMarkIconsWidth(): number {
    return this.markIcons.filter(icon => icon.visible).length * MARK_ICON_PITCH;
  }

  initInfo(pokemon: Pokemon) {
    this.infoPokemon = pokemon;
    this.updateNameText(pokemon);
    this.updateMarkIcons(pokemon);
    const nameTextWidth = this.nameText.displayWidth;

    this.name = pokemon.getNameToRender({ prependFormName: false });
    this.box.name = pokemon.getNameToRender({ prependFormName: false });

    this.genderText
      .setText(getGenderSymbol(pokemon.gender))
      .setColor(getGenderColor(pokemon.gender))
      .setPositionRelative(this.nameText, nameTextWidth, 0);

    this.lastTeraType = pokemon.getTeraType();

    this.teraIcon
      .setVisible(pokemon.isTerastallized)
      .on("pointerover", () => {
        if (pokemon.isTerastallized) {
          globalScene.ui.showTooltip(
            "",
            i18next.t("fightUiHandler:teraHover", {
              type: i18next.t(getPokemonTypeLocaleKey(this.lastTeraType)),
            }),
          );
        }
      })
      .on("pointerout", () => globalScene.ui.hideTooltip())
      .setPositionRelative(this.nameText, nameTextWidth + this.genderText.displayWidth + 1, 2);

    const isFusion = pokemon.isFusion(true);
    this.initSplicedIcon(pokemon, nameTextWidth);

    const doubleShiny = isFusion && pokemon.shiny && pokemon.fusionShiny;
    this.initShinyIcon(pokemon, nameTextWidth, doubleShiny);

    this.fusionShinyIcon.setVisible(doubleShiny).copyPosition(this.shinyIcon);
    if (isFusion) {
      this.fusionShinyIcon.setTint(getVariantTint(pokemon.fusionVariant));
    }
    // Local fork (2026-11-17): the alpha badge comes last
    this.updateAlphaBadge(pokemon);

    this.hpBar.setScale(pokemon.getHpRatio(true), 1);
    this.lastHpFrame = this.hpBar.scaleX > 0.5 ? "high" : this.hpBar.scaleX > 0.25 ? "medium" : "low";
    this.hpBar.setFrame(this.lastHpFrame);
    this.lastHp = pokemon.hp;
    this.lastMaxHp = pokemon.getMaxHp();

    this.setLevelDisplay(pokemon.level);

    this.shinyIcon.setVisible(pokemon.isShiny());

    this.setTypes(pokemon.getTypes({ useIllusion: true }));

    const stats = this.statOrder.map(() => 0);

    this.lastStats = stats.join("");
    this.updateStats(stats);
    // Local fork (2026-11-27): a triple battle's strip shows the icons that fit
    this.fitStripRow();
  }

  // #endregion Initialization methods

  /**
   * Return the texture name of the battle info box
   */
  abstract getTextureName(): string;

  setMini(_mini: boolean): void {}

  // #region Local fork (2026-11-27): the Triple Battle challenge's one-row info strips

  /**
   * Local fork (2026-11-27): show this info as the Triple Battle challenge's one-row strip of field slot `slot`
   * (battle-info-strips.ts), or with `null` as the single and double battles' boxes again, exactly as `setMini` /
   * `setOffset` / `updateBossSegments` left them (their code is not changed: the strip is laid over it).
   *
   * The strip moves this container's y and its parts' x; the container's x stays where the double battle's box has it,
   * since `Pokemon.showInfo` / `hideInfo` slide it from there. `setMini` / `setOffset` called while the strip shows are
   * kept for when it is left; a player's box is made the mini one while it shows (the one the stats key opens).
   * @param slot - The field slot (0 / 1 / 2), `null` for the single / double layouts
   */
  public setTripleSlot(slot: TripleSlot | null): void {
    if (slot === this.tripleSlot) {
      return;
    }
    if (slot === null) {
      this.restoreNormalLayout();
      // What the field asked for while the strip showed
      const offset = this.pendingOffset;
      const mini = this.pendingMini;
      this.pendingOffset = null;
      this.pendingMini = null;
      if (offset !== null) {
        this.setOffset(offset);
      }
      if (mini !== null) {
        this.setMini(mini);
      }
      return;
    }
    if (this.tripleSlot === null) {
      if (this.player && !this.mini) {
        this.pendingMini ??= false;
        this.setMini(true);
      }
      this.normalLayout = this.takeNormalLayout();
    }
    this.tripleSlot = slot;
    this.applyTripleLayout();
  }

  /** Local fork (2026-11-27): `setMini` while the strip shows: done when it is left */
  protected pendingTripleMini(mini: boolean): void {
    this.pendingMini = mini;
  }

  /** Local fork (2026-11-27): the triple field slot whose strip this shows, `null` for the single / double boxes */
  public getTripleSlot(): TripleSlot | null {
    return this.tripleSlot;
  }

  /** Local fork (2026-11-27): whether the strip shows opened into the double battle's box (the stats key held) */
  public isTripleStripExpanded(): boolean {
    return this.tripleSlot !== null && this.stripExpanded;
  }

  /** Local fork (2026-11-27): whether the one-row strip itself is drawn (a triple slot, not opened) */
  protected isStripLayout(): boolean {
    return this.tripleSlot !== null && !this.stripExpanded;
  }

  /**
   * Local fork (2026-11-27): where the strip's bottom is (field UI y), whether it shows opened or not, or `undefined`
   * outside a triple slot; the move detail card stays above it (`getMoveDetailCardRoom`)
   */
  public getTripleStripBottom(): number | undefined {
    if (this.tripleSlot === null) {
      return;
    }
    return getTripleStripRect(this.getStripSide(), this.tripleSlot).bottom;
  }

  protected getStripSide(): StripSide {
    return this.player ? "player" : "enemy";
  }

  /** Local fork (2026-11-27): the double battle box's x for the current `offset` (`setOffset` moves it 10 px) */
  protected getNormalX(): number {
    if (!this.offset) {
      return this.homeX;
    }
    return this.homeX + (this.player ? 10 : -10);
  }

  /** Local fork (2026-11-27): the double battle box's y (`setMini` moves the player's 12 px up, `setOffset` 27 down) */
  protected getNormalY(): number {
    return this.homeY + (this.player && this.mini ? -12 : 0) + (this.offset ? 27 : 0);
  }

  /** Local fork (2026-11-27): the parts the layouts place (each layout puts every one of them somewhere) */
  protected getLayoutElements(): LayoutElement[] {
    return [
      this.box,
      this.nameText,
      this.titleText,
      this.genderText,
      this.teraIcon,
      this.shinyIcon,
      this.fusionShinyIcon,
      this.splicedIcon,
      this.alphaIcon,
      this.alphaBoostText,
      ...this.markIcons,
      this.statusIndicator,
      this.levelContainer,
      this.hpBar,
      this.hpLabel,
      this.statsContainer,
      this.type1Icon,
      this.type2Icon,
      this.type3Icon,
    ];
  }

  /**
   * Local fork (2026-11-27): the parts the strip leaves out (made transparent, so the code that shows and hides them
   * can go on as before): the title, the mark icons, the types and the HP label; the subclasses add theirs
   */
  protected getStripHiddenElements(): AlphaElement[] {
    return [this.titleText, ...this.markIcons, this.type1Icon, this.type2Icon, this.type3Icon, this.hpLabel];
  }

  /** Local fork (2026-11-27): the parts the strip shows only when the name leaves room, in the order they come */
  protected getStripOptionalElements(): AlphaElement[] {
    return [
      this.teraIcon,
      this.splicedIcon,
      this.shinyIcon,
      this.fusionShinyIcon,
      this.alphaBoostText,
      this.alphaIcon,
      this.levelContainer,
    ];
  }

  private takeNormalLayout(): NormalLayout {
    return {
      positions: this.getLayoutElements().map(e => [e.x, e.y] as const),
      nameTextBaseX: this.nameTextBaseX,
      baseLvContainerX: this.baseLvContainerX,
    };
  }

  /** The double battle's box again, as it was when the strip was entered */
  private restoreNormalLayout(): void {
    const normal = this.normalLayout;
    this.tripleSlot = null;
    this.stripExpanded = false;
    this.normalLayout = null;
    if (normal == null) {
      return;
    }
    this.placeNormalLayout(normal, 0);
    this.y = this.getNormalY();
    this.baseY = this.y;
    this.statsContainer.setAlpha(this.statsHeld ? 1 : 0);
    this.onLayoutChanged();
  }

  /**
   * Local fork (2026-11-27): run code that changes the double battle's box (`updateBossSegments`) on that box: the
   * strip is taken off, the code runs, and the strip (or the opened box) is laid over the changed box again
   * @param action - The code
   */
  protected withNormalLayout(action: () => void): void {
    const slot = this.tripleSlot;
    if (slot === null) {
      action();
      return;
    }
    const expanded = this.stripExpanded;
    this.restoreNormalLayout();
    action();
    this.normalLayout = this.takeNormalLayout();
    this.tripleSlot = slot;
    this.stripExpanded = expanded;
    this.applyTripleLayout();
  }

  /** The double battle's box (its parts as `normal` holds them, `dx` px right) */
  private placeNormalLayout(normal: NormalLayout, dx: number): void {
    this.getLayoutElements().forEach((e, i) => {
      const [x, y] = normal.positions[i];
      e.setPosition(x + dx, y);
    });
    this.nameTextBaseX = normal.nameTextBaseX + dx;
    this.baseLvContainerX = normal.baseLvContainerX + dx;
    this.layoutLevelDigits();
    this.placeLevelContainer();
    this.box.setTexture(this.getTextureName());
    this.setHpBarTexture(this.getNormalHpBarTexture());
    for (const e of [...this.getStripHiddenElements(), ...this.getStripOptionalElements()]) {
      e.setAlpha(1);
    }
  }

  /** Local fork (2026-11-27): the HP bar's texture in the double battle's box */
  protected getNormalHpBarTexture(): string {
    return "overlay_hp";
  }

  /** Local fork (2026-11-27): change the HP bar's texture, keeping its frame (high / medium / low) */
  protected setHpBarTexture(key: string): void {
    this.hpBar.setTexture(key, this.lastHpFrame ?? "high");
  }

  /**
   * The level container's x for the shown level (`setLevelDisplay` moves it a digit's pitch left per digit past the
   * third: 8 px, 6.67 in a triple battle's strip)
   */
  private placeLevelContainer(): void {
    const digits = this.levelNumbersContainer.list.length;
    this.levelContainer.setX(this.baseLvContainerX - this.getLevelDigitPitch() * Math.max(digits - 3, 0));
  }

  /**
   * Local fork (2026-11-28): the level digits' pitch: 8 px in the boxes, {@linkcode TRIPLE_STRIP_LAYOUT}'s 5/6 of it in
   * a triple battle's strip (the digits drawn at 5/6)
   */
  protected getLevelDigitPitch(): number {
    return this.isStripLayout() ? TRIPLE_STRIP_LAYOUT.levelDigitPitch : 8;
  }

  /**
   * Local fork (2026-11-28): place the level digits for the layout shown (the user, 11-27 evening: "레벨에서
   * 숫자텍스트 살짝만 줄여보죠, 픽셀 자체를 줄이진말고 배율을 좀 쳐서"). In a triple battle's strip they are drawn at 5/6
   * (the same art, every art pixel 5 canvas pixels), left-aligned after "Lv" and on its bottom line; in the boxes
   * (single, double, a strip opened) as the game draws them: full size, centred 8 px apart from where the container
   * was made.
   */
  protected layoutLevelDigits(): void {
    const digits = this.levelNumbersContainer.list as Phaser.GameObjects.Image[];
    if (this.isStripLayout()) {
      const L = TRIPLE_STRIP_LAYOUT;
      this.levelDigitScale = L.levelDigitScale;
      this.levelNumbersContainer.setPosition(L.levelDigitsX, L.levelDigitsBottom);
      digits.forEach((digit, i) => {
        digit
          .setOrigin(0, 1)
          .setScale(L.levelDigitScale)
          .setPosition(i * L.levelDigitPitch, 0);
      });
      return;
    }
    const [x, y] = this.levelNumbersHome;
    this.levelDigitScale = 1;
    this.levelNumbersContainer.setPosition(x, y);
    digits.forEach((digit, i) => {
      digit
        .setOrigin(0.5, 0.5)
        .setScale(1)
        .setPosition(i * 8, 0);
    });
  }

  /** Lay out the strip, or the opened box, of the current slot */
  private applyTripleLayout(): void {
    const normal = this.normalLayout;
    const slot = this.tripleSlot;
    if (normal == null || slot === null) {
      return;
    }
    const side = this.getStripSide();
    const legacy = settings.isLegacyTheme;
    if (this.stripExpanded) {
      const [x, y] = TRIPLE_EXPANDED_POSITIONS[legacy ? "legacy" : "normal"][side][slot];
      // A boss's box stands BOSS_SHOW_SHIFT px right of its place while shown, as the double battle's does
      this.stripDx = x - this.getNormalX();
      this.placeNormalLayout(normal, this.stripDx);
      this.y = y;
    } else {
      const [x, y] = TRIPLE_STRIP_POSITIONS[side][slot];
      this.stripDx = x - this.getNormalX() - (this.boss ? BOSS_SHOW_SHIFT : 0);
      const dx = this.stripDx;
      // Everything first follows the box (what the strip does not place itself, e.g. the flyout), then the strip's parts
      this.getLayoutElements().forEach((e, i) => {
        const [ex, ey] = normal.positions[i];
        e.setPosition(ex + dx, ey);
      });
      const L = TRIPLE_STRIP_LAYOUT;
      this.box.setPosition(dx, 0).setTexture(TRIPLE_STRIP_TEXTURES[side]);
      this.nameText.setPosition(L.nameX + dx, L.nameY);
      this.titleText.setPosition(L.nameX + dx, L.nameY + 2.5);
      this.nameTextBaseX = L.nameX + dx;
      this.baseLvContainerX = L.levelX + dx;
      this.levelContainer.setY(L.levelY);
      this.layoutLevelDigits();
      this.placeLevelContainer();
      this.statusIndicator.setPosition(L.statusX + dx, L.statusY);
      this.hpBar.setPosition(L.hpBarX + dx, L.hpBarY);
      this.setHpBarTexture("overlay_hp");
      for (const e of this.getStripHiddenElements()) {
        e.setAlpha(0);
      }
      globalScene.tweens.killTweensOf(this.statsContainer);
      this.statsContainer.setAlpha(0);
      this.y = y;
    }
    this.baseY = this.y;
    this.onLayoutChanged();
  }

  /** Local fork (2026-11-27): after a layout change; the name row is fitted again to its new room */
  protected onLayoutChanged(): void {
    this.refreshNameRow();
  }

  /**
   * Local fork (2026-11-27): fit the name again and place everything after it and in the row under it (a layout change
   * gives them other room); nothing before the Pokémon's info was first set
   */
  protected refreshNameRow(): void {
    const pokemon = this.infoPokemon;
    if (pokemon == null || !globalScene) {
      return;
    }
    this.lastTitle = TITLE_STALE;
    this.updateName(pokemon);
    this.updateIconDisplay(pokemon.isFusion(true));
    this.fusionShinyIcon.setPosition(this.shinyIcon.x, this.shinyIcon.y);
    this.updateAlphaBadge(pokemon);
    this.updateMarkIcons(pokemon);
    this.updateStatusIcon(pokemon);
    this.fitStripRow();
  }

  /**
   * Local fork (2026-11-27): in the strip, the icons after the name (Tera, fusion, shiny, the alpha badge) show while
   * they fit before "Lv" (the first that does not, and all after it, are left out), and a status takes the level's
   * place. Outside the strip everything shows as the code sets it.
   */
  protected fitStripRow(): void {
    if (!this.isStripLayout()) {
      return;
    }
    const extraLevelDigits = Math.max(this.levelNumbersContainer.list.length - 3, 0);
    const limit = this.baseLvContainerX - this.getLevelDigitPitch() * extraLevelDigits - LV_LABEL_LEFT - LV_GAP;
    let right = this.nameText.x + this.nameText.displayWidth + this.genderText.displayWidth;
    let fits = true;
    const groups: [AlphaElement[], number, boolean][] = [
      [[this.teraIcon], this.teraIcon.displayWidth, this.teraIcon.visible],
      [[this.splicedIcon], this.splicedIcon.displayWidth, this.splicedIcon.visible],
      [[this.shinyIcon, this.fusionShinyIcon], this.shinyIcon.displayWidth, this.shinyIcon.visible],
      [
        [this.alphaBoostText, this.alphaIcon],
        this.alphaBoostText.displayWidth + ALPHA_ICON_GAP + this.alphaIcon.displayWidth - ALPHA_ICON_INSET,
        this.alphaIcon.visible,
      ],
    ];
    for (const [elements, width, shown] of groups) {
      if (!shown) {
        continue;
      }
      fits &&= right + 1 + width <= limit;
      if (fits) {
        right += 1 + width;
      }
      for (const e of elements) {
        e.setAlpha(fits ? 1 : 0);
      }
    }
    this.levelContainer.setAlpha(this.lastStatus === StatusEffect.NONE ? 1 : 0);
  }

  /**
   * Local fork (2026-11-27): open or close the strip into the double battle's box for the stats key (and the enemy's
   * flyout key), as `getExpandingStripSlots` allows; the stat changes fade in as `toggleStats` does
   */
  public updateTripleExpansion(): void {
    if (this.tripleSlot === null) {
      return;
    }
    const expand = (this.statsHeld || this.flyoutHeld) && this.mayExpand();
    if (expand !== this.stripExpanded) {
      this.stripExpanded = expand;
      this.applyTripleLayout();
    }
    globalScene.tweens.killTweensOf(this.statsContainer);
    if (this.stripExpanded && this.statsHeld) {
      globalScene.tweens.add({
        targets: this.statsContainer,
        duration: fixedInt(125),
        ease: "Sine.easeInOut",
        alpha: 1,
      });
    } else {
      this.statsContainer.setAlpha(0);
    }
  }

  /** Whether this strip may open now (`getExpandingStripSlots` over the side's shown strips) */
  private mayExpand(): boolean {
    const slot = this.tripleSlot;
    if (slot === null) {
      return false;
    }
    const field: Pokemon[] = this.player ? globalScene.getPlayerField() : globalScene.getEnemyField();
    const slots: TripleSlot[] = [slot];
    for (const pokemon of field) {
      const info = pokemon?.getBattleInfo();
      const other = info?.getTripleSlot();
      if (info != null && info !== this && other != null && info.visible) {
        slots.push(other);
      }
    }
    const cardTop = this.player ? null : getMoveDetailCardTop();
    return getExpandingStripSlots(this.getStripSide(), slots, cardTop, settings.isLegacyTheme).includes(slot);
  }

  /**
   * Local fork (2026-11-27): a hidden info (`hideInfo`: fainted, switched out) forgets the held keys, so a triple
   * battle's strip does not come back opened (the key's release only reaches the Pokémon on the field)
   */
  public override setVisible(value: boolean): this {
    if (!value && this.tripleSlot != null && (this.statsHeld || this.flyoutHeld)) {
      this.statsHeld = false;
      this.flyoutHeld = false;
      this.updateTripleExpansion();
    }
    return super.setVisible(value);
  }

  // #endregion

  toggleStats(visible: boolean): void {
    // Local fork (2026-11-27): a triple battle's strip opens into the double battle's box instead
    if (this.tripleSlot !== null) {
      this.statsHeld = visible;
      this.updateTripleExpansion();
      return;
    }
    this.statsHeld = visible;
    globalScene.tweens.add({
      targets: this.statsContainer,
      duration: fixedInt(125),
      ease: "Sine.easeInOut",
      alpha: visible ? 1 : 0,
    });
  }

  setOffset(offset: boolean): void {
    // Local fork (2026-11-27): kept for when a triple battle's strip is left (`setTripleSlot`)
    if (this.tripleSlot !== null) {
      this.pendingOffset = offset;
      return;
    }
    if (this.offset === offset) {
      return;
    }

    this.offset = offset;

    this.x += 10 * (this.offset === this.player ? 1 : -1);
    this.y += 27 * (this.offset ? 1 : -1);
    this.baseY = this.y;
  }

  // #region Update methods and helpers

  /**
   * Update the status icon to match the pokemon's current status
   * @param pokemon - The pokemon object attached to this battle info
   * @param xOffset - The offset from the name text
   */
  updateStatusIcon(pokemon: Pokemon, xOffset = this.getMarkIconsWidth()) {
    if (this.lastStatus !== (pokemon.status?.effect || StatusEffect.NONE)) {
      this.lastStatus = pokemon.status?.effect || StatusEffect.NONE;

      if (this.lastStatus !== StatusEffect.NONE) {
        this.statusIndicator.setFrame(StatusEffect[this.lastStatus].toLowerCase());
      }

      this.statusIndicator.setVisible(!!this.lastStatus);
    }
    // Local fork (2026-11-27): a triple battle's strip has the status in the level's place
    if (this.isStripLayout()) {
      this.statusIndicator.setPosition(TRIPLE_STRIP_LAYOUT.statusX + this.stripDx, TRIPLE_STRIP_LAYOUT.statusY);
      this.levelContainer.setAlpha(this.lastStatus === StatusEffect.NONE ? 1 : 0);
      return;
    }
    // Local fork (2026-11-17): from the left end of the row, after the mark icons (and the enemy's other icons), not
    // from the name, which a title moves right; placed every time, since the marks can change without the status
    this.statusIndicator.setPosition(this.nameTextBaseX + xOffset, this.nameText.y + 11.5);
  }

  /** Update the pokemon name inside the container */
  protected updateName(pokemon: Pokemon): boolean {
    const name = pokemon.getNameToRender({ prependFormName: false });
    // Local fork (2026-11-18): and fitted again when its room changes (a level digit, a shiny or alpha icon)
    if (
      this.lastName === name
      && this.lastTitle === this.getShownTitle(pokemon)
      && this.lastNameLimit === this.getNameWidthLimit(pokemon)
    ) {
      return false;
    }

    this.updateNameText(pokemon);
    this.genderText.setPositionRelative(this.nameText, this.nameText.displayWidth, 0);

    return true;
  }

  protected updateTeraType(ty: PokemonType): boolean {
    if (this.lastTeraType === ty) {
      return false;
    }

    this.teraIcon
      .setVisible(ty !== PokemonType.UNKNOWN)
      .setTint(Phaser.Display.Color.GetColor(...getTypeRgb(ty)))
      .setTintMode(Phaser.TintModes.FILL)
      .setPositionRelative(this.nameText, this.nameText.displayWidth + this.genderText.displayWidth + 1, 2);
    this.lastTeraType = ty;

    return true;
  }

  /**
   * Update the type icons to match the pokemon's types
   */
  setTypes(types: PokemonType[]): void {
    this.type1Icon
      .setTexture(`pbinfo_${this.player ? "player" : "enemy"}_type${types.length > 1 ? "1" : ""}`)
      .setFrame(PokemonType[types[0]].toLowerCase());
    this.type2Icon.setVisible(types.length > 1);
    this.type3Icon.setVisible(types.length > 2);
    if (types.length > 1) {
      this.type2Icon.setFrame(PokemonType[types[1]].toLowerCase());
    }
    if (types.length > 2) {
      this.type3Icon.setFrame(PokemonType[types[2]].toLowerCase());
    }
  }

  /**
   * Called by {@linkcode updateInfo} to update the position of the tera, spliced, and shiny icons
   * @param isFusion - Whether the pokemon is a fusion or not
   */
  protected updateIconDisplay(isFusion: boolean): void {
    this.teraIcon.setPositionRelative(this.nameText, this.nameText.displayWidth + this.genderText.displayWidth + 1, 2);
    this.splicedIcon
      .setVisible(isFusion)
      .setPositionRelative(
        this.nameText,
        this.nameText.displayWidth
          + this.genderText.displayWidth
          + 1
          + (this.teraIcon.visible ? this.teraIcon.displayWidth + 1 : 0),
        1.5,
      );
    this.shinyIcon.setPositionRelative(
      this.nameText,
      this.nameText.displayWidth
        + this.genderText.displayWidth
        + 1
        + (this.teraIcon.visible ? this.teraIcon.displayWidth + 1 : 0)
        + (this.splicedIcon.visible ? this.splicedIcon.displayWidth + 1 : 0),
      2.5,
    );
  }

  // #region HP Bar Display handling

  /**
   * Called every time the hp frame is updated by the tween
   * @param pokemon - The pokemon object attached to this battle info
   */
  protected updateHpFrame(): void {
    const hpFrame = this.hpBar.scaleX > 0.5 ? "high" : this.hpBar.scaleX > 0.25 ? "medium" : "low";
    if (hpFrame !== this.lastHpFrame) {
      this.hpBar.setFrame(hpFrame);
      this.lastHpFrame = hpFrame;
    }
  }

  /**
   * Called by every frame in the hp animation tween created in {@linkcode updatePokemonHp}
   * @param _pokemon - The pokemon the battle-info bar belongs to
   */
  protected onHpTweenUpdate(_pokemon: Pokemon): void {
    this.updateHpFrame();
  }

  /** Update the pokemonHp bar */
  protected updatePokemonHp(pokemon: Pokemon, resolve: (r: void | PromiseLike<void>) => void, instant?: boolean): void {
    let duration = instant ? 0 : Phaser.Math.Clamp(Math.abs(this.lastHp - pokemon.hp) * 5, 250, 5000);
    const speed = settings.general.hpBarSpeed;
    if (speed) {
      duration = speed >= 3 ? 0 : duration / Math.pow(2, speed);
    }
    globalScene.tweens.add({
      targets: this.hpBar,
      ease: "Sine.easeOut",
      scaleX: pokemon.getHpRatio(true),
      duration,
      onUpdate: () => {
        this.onHpTweenUpdate(pokemon);
      },
      onComplete: () => {
        this.updateHpFrame();
        resolve();
      },
    });
    this.lastMaxHp = pokemon.getMaxHp();
  }

  // #endregion HP Bar Display handling

  async updateInfo(pokemon: Pokemon, instant?: boolean): Promise<void> {
    let resolve: (r: void | PromiseLike<void>) => void = () => {};
    const promise = new Promise<void>(r => (resolve = r));

    if (!globalScene || !this.active) {
      return resolve();
    }
    this.infoPokemon = pokemon;

    const gender: Gender = pokemon.summonData?.illusion?.gender ?? pokemon.gender;

    this.genderText.setText(getGenderSymbol(gender)).setColor(getGenderColor(gender));

    const nameUpdated = this.updateName(pokemon);

    const teraTypeUpdated = this.updateTeraType(pokemon.isTerastallized ? pokemon.getTeraType() : PokemonType.UNKNOWN);

    const isFusion = pokemon.isFusion(true);

    if (nameUpdated || teraTypeUpdated) {
      this.updateIconDisplay(isFusion);
    }
    // Local fork (2026-11-17): the alpha badge follows the icons, every time: a Pokémon can become an alpha without
    // its name changing (the shiny icon's visibility is settled further down, but its position is not)
    this.updateAlphaBadge(pokemon);

    this.updateMarkIcons(pokemon);
    this.updateStatusIcon(pokemon);

    this.setTypes(pokemon.getTypes({ useIllusion: true }));

    if (this.lastHp !== pokemon.hp || this.lastMaxHp !== pokemon.getMaxHp()) {
      this.updatePokemonHp(pokemon, resolve, instant);
    }

    const stats = pokemon.getStatStages();
    const statsStr = stats.join("");

    if (this.lastStats !== statsStr) {
      this.updateStats(stats);
      this.lastStats = statsStr;
    }

    this.shinyIcon.setVisible(pokemon.isShiny(true));

    const doubleShiny = isFusion && pokemon.shiny && pokemon.fusionShiny;
    const baseVariant = doubleShiny ? pokemon.variant : pokemon.getVariant(true);
    this.shinyIcon.setTint(getVariantTint(baseVariant));

    this.fusionShinyIcon.setVisible(doubleShiny).setPosition(this.shinyIcon.x, this.shinyIcon.y);
    if (isFusion) {
      this.fusionShinyIcon.setTint(getVariantTint(pokemon.fusionVariant));
    }
    // Local fork (2026-11-27): a triple battle's strip shows the icons that fit
    this.fitStripRow();

    resolve();
    await promise;
  }

  /**
   * Local fork (2026-11-17): the widest the name (with the worn mark's title before it) may be drawn before
   * {@linkcode updateNameText} shortens it, so that it and the gender symbol and icons after it stay clear of "Lv".
   * Taken out of updateNameText (so it can be tested).
   * @param pokemon - The Pokémon this info is for
   * @returns The width in pixels
   */
  protected getNameWidthLimit(pokemon: Pokemon): number {
    const gender = pokemon.summonData.illusion?.gender ?? pokemon.gender;
    const levelDigits = pokemon.level.toString().length;
    // Local fork (2026-11-27): a triple battle's strip gives the name all the room before "Lv" but the gender symbol's;
    // the icons after it show only if they still fit (`fitStripRow`)
    if (this.isStripLayout()) {
      const lvLeft = this.baseLvContainerX - this.getLevelDigitPitch() * Math.max(levelDigits - 3, 0) - LV_LABEL_LEFT;
      return lvLeft - LV_GAP - this.nameTextBaseX - (gender === Gender.GENDERLESS ? 0 : GENDER_ROOM);
    }
    const trailing =
      (gender === Gender.GENDERLESS ? 0 : GENDER_ROOM)
      + (pokemon.fusionSpecies ? ICON_ROOM : 0)
      + (pokemon.isShiny() ? ICON_ROOM : 0);
    // Local fork (2026-11-13): 08 명세 4번 (Endless levels up to ~320,000), the level container moves 8px left per digit
    // past the third (setLevelDisplay), so the name gets 8px less per such digit too: before, a 5-digit level's "Lv"
    // already covered the end of a long name and a 6-digit one covered about 12px of it. Levels under 1000 are unchanged.
    const extraLevelDigits = Math.max(levelDigits - 3, 0);
    const gameLimit =
      (this.player || !this.boss ? 60 : 98) - (trailing + (Math.min(levelDigits, 3) - 3) * 8 + extraLevelDigits * 8);
    // Local fork (2026-11-18): never more than the room really left before "Lv". The game gives a name 8 px more per
    // level digit under three, but "Lv" does not move for them (its digits are drawn after it), so with a level under
    // 10 a long name's gender symbol touched "Lv" ("지그제구.♂Lv. 2"). The alpha badge (updateAlphaBadge) comes after
    // the name and its icons, and takes its room here too.
    const lvLeft = this.baseLvContainerX - 8 * extraLevelDigits - LV_LABEL_LEFT;
    const room = lvLeft - LV_GAP - this.nameTextBaseX;
    return Math.min(gameLimit, room - trailing - (pokemon.isAlpha() ? ALPHA_BADGE_ROOM : 0));
  }

  /** Local fork (2026-11-27): the worn mark's title the name row may show; a triple battle's strip drops it */
  protected getShownTitle(pokemon: Pokemon): string {
    return this.isStripLayout() ? "" : getPokemonTitle(pokemon);
  }

  updateNameText(pokemon: Pokemon): void {
    const nameSizeTest = addTextObject(0, 0, "", TextStyle.BATTLE_INFO);
    const measure = (text: Phaser.GameObjects.Text) => (value: string) => text.setText(value).displayWidth;

    // Local fork (2026-11-17): the limit is worked out in getNameWidthLimit, which also leaves room for the alpha badge.
    const allowance = this.getNameWidthLimit(pokemon);
    this.lastNameLimit = allowance;

    // Local fork (2026-11-18): the title is shown whole or not at all (fitTitleAndName)
    const fullTitle = this.getShownTitle(pokemon);
    this.lastTitle = fullTitle;
    const { title, name, titleWidth } = fitTitleAndName(
      fullTitle,
      pokemon.getNameToRender({ prependFormName: false }).replace(/[♂♀]/g, ""),
      allowance,
      measure(this.titleText),
      measure(nameSizeTest),
    );
    this.titleText.setText(title);
    this.nameText.setX(this.nameTextBaseX + titleWidth);

    nameSizeTest.destroy();

    this.nameText.setText(name);
    this.lastName = pokemon.getNameToRender({ prependFormName: false });

    if (this.nameText.visible) {
      this.nameText.setInteractive(
        new Phaser.Geom.Rectangle(0, 0, this.nameText.width, this.nameText.height),
        Phaser.Geom.Rectangle.Contains,
      );
    }
  }

  /**
   * Set the level numbers container to display the provided level
   *
   * @remarks
   * The numbers in the pokemon's level uses images for each number rather than a text object with a special font.
   * This method sets the images for each digit of the level number and then positions the level container based
   * on the number of digits.
   *
   * @param level - The level to display
   * @param textureKey - The texture key for the level numbers
   */
  public setLevelDisplay(level: number, textureKey: "numbers" | "numbers_red" = "numbers"): void {
    this.levelNumbersContainer.removeAll(true);
    const levelStr = level.toString();
    for (let i = 0; i < levelStr.length; i++) {
      this.levelNumbersContainer.add(globalScene.add.image(i * 8, 0, textureKey, levelStr[i]));
    }
    // Local fork (2026-11-28): a triple battle's strip draws the digits at 5/6 (`layoutLevelDigits`)
    if (this.isStripLayout()) {
      this.layoutLevelDigits();
    }
    this.levelContainer.setX(this.baseLvContainerX - this.getLevelDigitPitch() * Math.max(levelStr.length - 3, 0));
  }

  updateStats(stats: number[]): void {
    for (const [i, s] of this.statOrder.entries()) {
      if (s !== Stat.HP) {
        this.statNumbers[i].setFrame(stats[s - 1].toString());
      }
    }
  }

  // #endregion Update methods and helpers

  getBaseY(): number {
    return this.baseY;
  }

  resetY(): void {
    this.y = this.baseY;
  }
}
