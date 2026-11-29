/**
 * Local fork (2026-11-27): move window style "표 목록" (the user, 11-27: "지금 기술 ui가 너무 단순 텍스트"; candidate C
 * of docs/새_이름_UI_후보_20261127.md 3-4, mockups docs/ui_시안_20261127/03_표목록*.png; the standard look since
 * 2.0.0: "C+D에 2.0.0 포켓로그:오버클럭"). One window over the whole
 * bottom of the screen: a header and 4 rows of type, name, category (물리 / 특수 / 변화), power (with the row's style:
 * 강공 green, 속공 red), accuracy, PP, style and the multiplier against each foe (a column per foe in a double battle).
 *
 * - Up / down choose the row (no wrap; empty rows are skipped); left / right on the chosen row cycle 강공 / 중공 / 속공
 *   for a move that takes a style while the setting "기술 스타일 선택" is on. The choice is kept per Pokemon and slot for
 *   the current turn, and the move is then chosen in it without the style choice popping up (`chosenMoveStyle`; the
 *   held-item choice of Trick / Fling ... still opens first). With touch input the choice still pops up for a row whose
 *   style was not set with the arrows (the touch panel has no left / right).
 * - The foes' "2×" boxes are off (the table shows every foe's multiplier); with Type Hints off the columns are empty.
 * - Converted rows get a Z / 다이 / 거다이 / Z다이 tag after the name; rows that cannot be chosen (Disable, Taunt, no PP
 *   ...) are dimmed and struck through; for a Tera command the header names the Tera type, the rows of that type get a
 *   bar under their type icon, and the cursor is the Tera cursor (as the classic window).
 * - Holding the info key (C) opens the move info card (the setting "기술 정보 카드", on by default: `FightUiHandler`);
 *   with the card off, it shows the description over the number columns, leaving the types and names readable.
 * - Local fork (2026-11-28): the type and the category are icons, not text ("타입 / 물리 특수 변화 구분은 텍스트 말고
 *   아이콘은 어떨까요?"): the category the `categories` icon of the move info panel and the card; the type one of two
 *   looks (`typeIconStyle`, from `TABLE_TYPE_ICON_STYLE`: the small type icon, the user's pick on 11-28, or the type
 *   badge), the room it saves going to the move's name.
 */

import { globalScene } from "#app/global-scene";
import { settings } from "#app/global-settings-manager";
import { legacyCompatibleImages } from "#app/scene-base";
import { getTypeRgb } from "#data/type";
import { Button } from "#enums/buttons";
import { MoveCategory } from "#enums/move-category";
import { MoveId } from "#enums/move-id";
import { MoveStyle } from "#enums/move-style";
import { PokemonType } from "#enums/pokemon-type";
import { TextStyle } from "#enums/text-style";
import { MOVE_STYLE_DEFAULT } from "#moves/move-style";
import { MoveInfoOverlay } from "#ui/move-info-overlay";
import { type MoveView, rateMoveViewWithHeldItem } from "#ui/move-window/move-view";
import type {
  MoveDetailOverride,
  MoveWindowCreateContext,
  MoveWindowOpenState,
  MoveWindowRenderer,
} from "#ui/move-window/move-window-renderer";
import {
  cycleTableMoveStyle,
  estimateTextWidth,
  fitTableFoeHeaders,
  fitTableText,
  foeColumnNames,
  getTableCategoryFrame,
  getTableEffectivenessText,
  getTableIconArtOffset,
  getTableMarkerKind,
  getTablePowerTone,
  getTablePpText,
  getTableStyledPower,
  getTableTeraBarBox,
  getTableTypeColumn,
  getTableTypeIconFrame,
  TABLE_CATEGORY_ICON,
  TABLE_COLUMNS,
  TABLE_DIVIDER,
  TABLE_HEADER_CY,
  TABLE_HEADER_FONT,
  TABLE_HIGHLIGHT,
  TABLE_MAX_FOE_COLUMNS,
  TABLE_ROW_FONT,
  TABLE_ROW_HEIGHT,
  TABLE_ROW_SMALL_FONT,
  TABLE_STYLE_WIDTH,
  TABLE_TERA_BAR_HEIGHT,
  TABLE_TERA_TAG_ROOM,
  TABLE_TYPE_ICON_STYLE,
  TABLE_WINDOW,
  type TableMarkerKind,
  type TableTypeColumn,
  type TableTypeIconStyle,
  tableEffectivenessColumnWidth,
  tableEffectivenessColumnX,
  tableRowCenterY,
  tableTextTop,
} from "#ui/move-window/style-c/table-layout";
import { addTextObject, getTextColor } from "#ui/text";
import { addWindow } from "#ui/ui-theme";
import { getLocalizedSpriteKey } from "#utils/common";
import { getPokemonTypeLocaleKey } from "#utils/i18n";
import i18next from "i18next";

/** The text scale of the game's texts (drawn at 6x, shown at 1x) */
const TEXT_SCALE = 1 / 6;
/** The marker colours of converted rows: Z gold, 다이 / 거다이 red, Z다이 orange */
const MARKER_COLORS: Readonly<Record<TableMarkerKind, number>> = Object.freeze({
  z: 0xc89818,
  max: 0xd02858,
  gmax: 0xd02858,
  zMax: 0xe06820,
});
const MARKER_KINDS: readonly TableMarkerKind[] = ["z", "max", "gmax", "zMax"];

/** Text colours [text, shadow] of the table on the dark windows and on the legacy (light) windows */
interface TableColors {
  readonly label: readonly [string, string];
  readonly strong: readonly [string, string];
  readonly agile: readonly [string, string];
  readonly agileStyle: readonly [string, string];
  readonly divider: number;
  readonly highlight: number;
  readonly highlightAlpha: number;
}
const DARK_COLORS: TableColors = Object.freeze<TableColors>({
  label: ["#a8a0b8", "#3a3044"],
  strong: ["#78e050", "#2f5a20"],
  agile: ["#f87060", "#6a2a22"],
  agileStyle: ["#68b8f8", "#204060"],
  divider: 0x5a4e68,
  highlight: 0xffffff,
  highlightAlpha: 0.13,
});
const LEGACY_COLORS: TableColors = Object.freeze<TableColors>({
  label: ["#787070", "#e0dcd0"],
  strong: ["#38a020", "#c8e8b8"],
  agile: ["#d83820", "#f8c0b0"],
  agileStyle: ["#2870c0", "#b8d8f0"],
  divider: 0xc8c4b8,
  highlight: 0x000000,
  highlightAlpha: 0.09,
});

/** What one row shows (plain data: tests and the Dev Bridge read it) */
export interface TableRowCells {
  readonly hasMove: boolean;
  /**
   * Local fork (2026-11-28): the type icon's texture as drawn (`types_ko` / `types` for the badge, the info boxes'
   * `pbinfo_player_type1` or its legacy copy for the small icon; "" for an empty row)
   */
  readonly typeTexture: string;
  /** The frame of the type icon (the type's lower-case name, "stellar", "unknown"; "" for an empty row) */
  readonly typeFrame: string;
  /** The type's name (no longer drawn: the icon shows it; tests and the Dev Bridge read it) */
  readonly typeLabel: string;
  readonly name: string;
  /** How the name was fitted (font size, sideways squeeze, width in logical px) */
  readonly nameFontPx: number;
  readonly nameScaleX: number;
  readonly nameWidth: number;
  /** The marker after the name (Z / 다이 / 거다이 / Z다이) */
  readonly marker: TableMarkerKind | undefined;
  readonly markerText: string;
  /** The category's name (no longer drawn: the icon shows it) */
  readonly category: string;
  /** Local fork (2026-11-28): the frame of the category icon (physical / special / status; "" for an empty row) */
  readonly categoryFrame: string;
  readonly power: string;
  readonly powerTone: "strong" | "agile" | "normal";
  readonly accuracy: string;
  readonly pp: string;
  readonly ppStyle: TextStyle;
  /** The style shown ("-" for a move without one, "" for an empty row) */
  readonly style: string;
  /** The style the row will be used in, when it takes one now */
  readonly moveStyle: MoveStyle | undefined;
  /** The multiplier cells, one per foe column ("" when Type Hints are off) */
  readonly effectiveness: readonly string[];
  /** The Type Hints colour of each multiplier cell (`undefined` = the window's text colour) */
  readonly effectivenessColors: readonly (string | undefined)[];
  /** Whether the row cannot be chosen now (dimmed and struck through) */
  readonly disabled: boolean;
  /** Whether the row's move has the Tera type of a Tera command */
  readonly tera: boolean;
}

/** The game objects of one row (children of a container centred on the row's middle line) */
interface TableRowObjects {
  readonly container: Phaser.GameObjects.Container;
  readonly highlight: Phaser.GameObjects.Rectangle;
  /** Local fork (2026-11-28): the type icon (the badge or the small icon, `typeIconStyle`) */
  readonly typeIcon: Phaser.GameObjects.Sprite;
  /** The Tera bar inside the type icon's bottom edge (1 px wide, scaled to the icon) */
  readonly teraBar: Phaser.GameObjects.Rectangle;
  readonly name: Phaser.GameObjects.Text;
  readonly strike: Phaser.GameObjects.Rectangle;
  readonly marker: Phaser.GameObjects.Container;
  readonly markerBgs: Readonly<Record<TableMarkerKind, Phaser.GameObjects.Rectangle>>;
  readonly markerLabel: Phaser.GameObjects.Text;
  /** Local fork (2026-11-28): the category icon (`categories`, as the move info panel and the card) */
  readonly categoryIcon: Phaser.GameObjects.Sprite;
  readonly power: Phaser.GameObjects.Text;
  readonly accuracy: Phaser.GameObjects.Text;
  readonly pp: Phaser.GameObjects.Text;
  readonly style: Phaser.GameObjects.Text;
  readonly leftArrow: Phaser.GameObjects.Image;
  readonly rightArrow: Phaser.GameObjects.Image;
  readonly effectiveness: readonly Phaser.GameObjects.Text[];
  /** The objects hidden while the description shows (the columns right of the name) */
  readonly numberColumns: readonly Phaser.GameObjects.Components.Visible[];
}

/** The header's labels */
interface TableHeaderObjects {
  readonly type: Phaser.GameObjects.Text;
  readonly move: Phaser.GameObjects.Text;
  readonly category: Phaser.GameObjects.Text;
  readonly power: Phaser.GameObjects.Text;
  readonly accuracy: Phaser.GameObjects.Text;
  readonly pp: Phaser.GameObjects.Text;
  readonly style: Phaser.GameObjects.Text;
  readonly tera: Phaser.GameObjects.Text;
  readonly foes: readonly Phaser.GameObjects.Text[];
}

/** `color` (0xrrggbb or [r, g, b]) darkened to `factor` as "#rrggbb" */
function shade(color: number | readonly [number, number, number], factor: number): string {
  const [r, g, b] = typeof color === "number" ? [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff] : color;
  const hex = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * factor)))
      .toString(16)
      .padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/** Local fork (2026-11-28): move a rectangle (the headless test rectangles cannot move) */
function placeRectangle(rect: Phaser.GameObjects.Rectangle, x: number, y: number): void {
  (rect as Partial<Phaser.GameObjects.Rectangle>).setPosition?.(x, y);
}

/**
 * Local fork (2026-11-28): the texture key `look` is drawn with now: the localized badge atlas, or the theme's copy of
 * the info boxes' type icons (the `add.sprite` override picks the legacy copy only when a sprite is made, and the
 * icons are drawn on sprites made with the badge atlas)
 */
function resolveTypeIconTexture(look: TableTypeColumn["look"]): string {
  if (look.localized) {
    return getLocalizedSpriteKey(look.texture);
  }
  if (look.themed && settings.isLegacyTheme && legacyCompatibleImages.includes(look.texture)) {
    return `${look.texture}_legacy`;
  }
  return look.texture;
}

/**
 * Local fork (2026-11-27 review): the Tera header's text and outline colours: the type colour half mixed toward white
 * on the dark windows, darkened on the legacy (light) ones
 */
export function teraHeaderColors(rgb: readonly [number, number, number], legacy: boolean): [string, string] {
  if (legacy) {
    return [shade(rgb, 0.55), "#f8f8f0"];
  }
  const mixed = rgb.map(v => Math.round(v + (255 - v) * 0.5)) as [number, number, number];
  return [shade(mixed, 1), shade(rgb, 0.35)];
}

/** A "#rrggbb" colour darkened (for a coloured text's shadow on the dark windows) */
function shadeHex(color: string, factor: number): string {
  const value = Number.parseInt(color.replace("#", "").slice(0, 6), 16);
  return Number.isNaN(value) ? color : shade(value, factor);
}

export class TableMoveWindowRenderer implements MoveWindowRenderer {
  public readonly styleId = "table" as const;
  /** The table shows every foe's multiplier itself: the foes' "2×" boxes stay off */
  public readonly showsFoeEffectivenessFlyout = false;

  private container: Phaser.GameObjects.Container;
  private window: Phaser.GameObjects.NineSlice;
  private divider: Phaser.GameObjects.Rectangle;
  /** Local fork (2026-11-27 review): the divider's width share (shorter while the description shows; for tests) */
  public dividerScale = 1;
  private header: TableHeaderObjects;
  private rows: TableRowObjects[] = [];
  /** The cursor (made per opening: the arrow, or the Tera cursor for a Tera command) */
  public cursorObj: Phaser.GameObjects.Image | null = null;
  /** The description shown while the info key is held (as the classic window's overlay) */
  public moveInfoOverlay: MoveInfoOverlay;

  /** What the rows show now (tests and the Dev Bridge read it) */
  public rowCells: TableRowCells[] = [];
  /** Whether the info key is held (the description shows over the number columns when the move has one) */
  public infoShown = false;
  /** The foes' names heading the multiplier columns, as drawn (empty with Type Hints off) */
  public foeHeaders: string[] = [];
  /** Local fork (2026-11-27 review): the Tera tag's text colour (for tests) */
  public teraHeaderColor = "";
  /** The Tera tag of the header ("" when the menu is not for a Tera command) */
  public teraHeader = "";
  /**
   * Local fork (2026-11-28): how the type column shows a move's type (the small icon, the user's pick, or the badge;
   * not a player setting). From {@linkcode TABLE_TYPE_ICON_STYLE}; the Dev Bridge and tests may switch it,
   * and it shows from the next drawing (the next opening)
   */
  public typeIconStyle: TableTypeIconStyle = TABLE_TYPE_ICON_STYLE;

  // The classic look's names for the cells of the row under the cursor (the Dev Bridge's "info:" line reads them)
  public get typeIcon(): Phaser.GameObjects.Sprite | undefined {
    return this.state == null ? undefined : this.rows[this.cursor]?.typeIcon;
  }
  public get moveCategoryIcon(): Phaser.GameObjects.Sprite | undefined {
    return this.state == null ? undefined : this.rows[this.cursor]?.categoryIcon;
  }
  public get ppText(): Phaser.GameObjects.Text | undefined {
    return this.state == null ? undefined : this.rows[this.cursor]?.pp;
  }
  public get powerText(): Phaser.GameObjects.Text | undefined {
    return this.state == null ? undefined : this.rows[this.cursor]?.power;
  }
  public get accuracyText(): Phaser.GameObjects.Text | undefined {
    return this.state == null ? undefined : this.rows[this.cursor]?.accuracy;
  }

  private state: MoveWindowOpenState | null = null;
  private moves: readonly MoveView[] = [];
  private cursor = 0;
  private colors: TableColors = DARK_COLORS;
  /** The type / power a choice over the menu shows for a row (Natural Gift's berry, Fling's item) */
  private readonly overrides = new Map<number, MoveDetailOverride>();
  /** The styles chosen with left / right, by Pokemon and slot ("id:slot"), for {@linkcode styleTurnKey} only */
  private readonly chosenStyles = new Map<string, MoveStyle>();
  /** The battle and turn the chosen styles belong to (a new turn forgets them) */
  private styleTurnKey = "";

  // -------------------------------------------------------------------------------------------------------------------
  // Making the objects
  // -------------------------------------------------------------------------------------------------------------------

  create(context: MoveWindowCreateContext): void {
    this.colors = settings.isLegacyTheme ? LEGACY_COLORS : DARK_COLORS;
    this.container = globalScene.add.container(0, 0).setName("move-window-style-c").setVisible(false);
    context.layer.add(this.container);

    this.window = addWindow(TABLE_WINDOW.x, TABLE_WINDOW.y, TABLE_WINDOW.width, TABLE_WINDOW.height).setName(
      "move-table-window",
    );
    this.divider = globalScene.add
      .rectangle(TABLE_DIVIDER.x, TABLE_DIVIDER.y, TABLE_DIVIDER.width, TABLE_DIVIDER.height, this.colors.divider)
      .setOrigin(0);
    this.container.add([this.window, this.divider]);

    this.header = this.makeHeader();
    for (let row = 0; row < 4; row++) {
      this.rows.push(this.makeRow(row));
    }

    // The description while the info key is held: over the number columns (x 127-312), the names stay readable
    const overlayX = TABLE_COLUMNS.category - 6;
    const descWrap = TABLE_WINDOW.width - 8 - (overlayX + 8);
    this.moveInfoOverlay = new MoveInfoOverlay({
      delayVisibility: true,
      onSide: true,
      right: true,
      x: overlayX,
      y: TABLE_WINDOW.y,
      // the overlay's text starts 8 px in and wraps at its width - 12 - 82 (its hidden effect box)
      width: descWrap + 12 + 82,
      hideEffectBox: true,
      hideBg: true,
    });
    this.container.add(this.moveInfoOverlay);
    globalScene.addInfoToggle(this.moveInfoOverlay);
  }

  /** A text of the table at `fontPx` (the window text style: white, or dark grey on the legacy windows) */
  private addText(x: number, y: number, fontPx: number, originX: number): Phaser.GameObjects.Text {
    const text = addTextObject(x, y, "", TextStyle.WINDOW, { fontSize: `${fontPx}px` }).setOrigin(originX, 0);
    if (fontPx < 96) {
      text.setShadowOffset(2, 2);
    }
    return text;
  }

  private makeHeader(): TableHeaderObjects {
    const top = tableTextTop(TABLE_HEADER_CY, TABLE_HEADER_FONT);
    const label = (x: number, originX: number, key: string) =>
      this.colorText(this.addText(x, top, TABLE_HEADER_FONT, originX), this.colors.label).setText(
        i18next.t(`fightUiHandler:styleC.header.${key}`),
      );
    // (the type and move labels' x follow the type column's look: `drawHeader`)
    const column = this.getTypeColumn();
    const header: TableHeaderObjects = {
      type: label(column.centerX, 0.5, "type"),
      move: label(column.nameX, 0, "move"),
      category: label(TABLE_COLUMNS.category + TABLE_CATEGORY_ICON.width / 2, 0.5, "category"),
      power: label(TABLE_COLUMNS.power, 1, "power"),
      accuracy: label(TABLE_COLUMNS.accuracy, 1, "accuracy"),
      pp: label(TABLE_COLUMNS.pp, 1, "pp"),
      style: label(TABLE_COLUMNS.style + TABLE_STYLE_WIDTH / 2, 0.5, "style"),
      tera: this.addText(0, top, TABLE_HEADER_FONT, 0).setVisible(false),
      foes: Array.from({ length: TABLE_MAX_FOE_COLUMNS }, () =>
        this.colorText(this.addText(0, top, TABLE_HEADER_FONT, 0.5), this.colors.label).setVisible(false),
      ),
    };
    this.container.add([
      header.type,
      header.move,
      header.category,
      header.power,
      header.accuracy,
      header.pp,
      header.style,
      header.tera,
      ...header.foes,
    ]);
    return header;
  }

  private makeRow(row: number): TableRowObjects {
    const cy = tableRowCenterY(row);
    const container = globalScene.add.container(0, cy).setName(`move-table-row-${row}`);
    const top = (fontPx: number) => tableTextTop(0, fontPx);

    const highlight = globalScene.add
      .rectangle(
        TABLE_HIGHLIGHT.x,
        -TABLE_ROW_HEIGHT / 2 + TABLE_HIGHLIGHT.inset,
        TABLE_HIGHLIGHT.width,
        TABLE_ROW_HEIGHT - TABLE_HIGHLIGHT.inset * 2,
        this.colors.highlight,
        this.colors.highlightAlpha,
      )
      .setOrigin(0)
      .setVisible(false);

    // Local fork (2026-11-28): the type icon, left-middle on the row's middle line. Made with the badge atlas (which has
    // no legacy copy, so `add.sprite` leaves its texture calls alone); each drawing sets the look's texture and scale
    const typeIcon = globalScene.add
      .sprite(TABLE_COLUMNS.type, 0, getLocalizedSpriteKey("types"), "unknown")
      .setOrigin(0, 0.5)
      .setVisible(false);
    const teraBar = globalScene.add
      // Local fork (2026-11-27 QA): inside the icon's bottom edge (under it, the last row's bar was hidden by the window
      // border). 1 px wide, scaled to the icon's width (rectangles are not resized)
      .rectangle(TABLE_COLUMNS.type + 1, 0, 1, TABLE_TERA_BAR_HEIGHT, 0xffffff)
      .setOrigin(0)
      .setVisible(false);

    const name = this.addText(TABLE_COLUMNS.name, top(TABLE_ROW_FONT), TABLE_ROW_FONT, 0);
    // a 1 px wide line scaled to the name's width (rectangles are not resized)
    const strike = globalScene.add.rectangle(TABLE_COLUMNS.name, -0.3, 1, 0.6, 0xe13d3d).setOrigin(0).setVisible(false);

    const marker = globalScene.add.container(0, 0).setVisible(false);
    const markerBgs = {} as Record<TableMarkerKind, Phaser.GameObjects.Rectangle>;
    for (const kind of MARKER_KINDS) {
      markerBgs[kind] = globalScene.add.rectangle(0, -3, 1, 6, MARKER_COLORS[kind]).setOrigin(0).setVisible(false);
      marker.add(markerBgs[kind]);
    }
    const markerLabel = this.addText(1.5, top(TABLE_HEADER_FONT), TABLE_HEADER_FONT, 0);
    markerLabel.setColor("#f8f8f8");
    marker.add(markerLabel);

    // Local fork (2026-11-28): the category icon (left-middle on the row's middle line)
    const categoryIcon = globalScene.add
      .sprite(TABLE_COLUMNS.category, 0, TABLE_CATEGORY_ICON.texture, "physical")
      .setOrigin(0, 0.5)
      .setScale(TABLE_CATEGORY_ICON.scale)
      .setVisible(false);

    const power = this.addText(TABLE_COLUMNS.power, top(TABLE_ROW_FONT), TABLE_ROW_FONT, 1);
    const accuracy = this.addText(TABLE_COLUMNS.accuracy, top(TABLE_ROW_FONT), TABLE_ROW_FONT, 1);
    const pp = this.addText(TABLE_COLUMNS.pp, top(TABLE_ROW_FONT), TABLE_ROW_FONT, 1);
    const style = this.addText(
      TABLE_COLUMNS.style + TABLE_STYLE_WIDTH / 2,
      top(TABLE_ROW_SMALL_FONT),
      TABLE_ROW_SMALL_FONT,
      0.5,
    );
    const leftArrow = globalScene.add
      .image(TABLE_COLUMNS.style + 3, 0, "cursor_reverse")
      .setScale(0.5)
      .setVisible(false);
    const rightArrow = globalScene.add
      .image(TABLE_COLUMNS.style + TABLE_STYLE_WIDTH - 3, 0, "cursor")
      .setScale(0.5)
      .setVisible(false);
    const effectiveness = Array.from({ length: TABLE_MAX_FOE_COLUMNS }, () =>
      this.addText(0, top(TABLE_ROW_FONT), TABLE_ROW_FONT, 0.5),
    );

    container.add([
      highlight,
      typeIcon,
      teraBar,
      name,
      strike,
      marker,
      categoryIcon,
      power,
      accuracy,
      pp,
      style,
      leftArrow,
      rightArrow,
      ...effectiveness,
    ]);
    this.container.add(container);

    return {
      container,
      highlight,
      typeIcon,
      teraBar,
      name,
      strike,
      marker,
      markerBgs,
      markerLabel,
      categoryIcon,
      power,
      accuracy,
      pp,
      style,
      leftArrow,
      rightArrow,
      effectiveness,
      numberColumns: [categoryIcon, power, accuracy, pp, style, ...effectiveness],
    };
  }

  /** Local fork (2026-11-28): the type column of the current look and theme (where the icon and the name go) */
  private getTypeColumn(): TableTypeColumn {
    return getTableTypeColumn(this.typeIconStyle, settings.isLegacyTheme);
  }

  /** Set a text's colour and shadow */
  private colorText(
    text: Phaser.GameObjects.Text,
    [color, shadow]: readonly [string, string],
  ): Phaser.GameObjects.Text {
    return text.setColor(color).setShadowColor(shadow);
  }

  /** Set a text's colour to a window text style's (white / legacy grey, PP colours) */
  private styleText(text: Phaser.GameObjects.Text, style: TextStyle): Phaser.GameObjects.Text {
    return text.setColor(getTextColor(style, false)).setShadowColor(getTextColor(style, true));
  }

  /** Draw `fit` in `text` at the top for the row's middle line (squeezed sideways when needed) */
  private applyFit(text: Phaser.GameObjects.Text, fit: { text: string; fontPx: number; scaleX: number }, room: number) {
    text
      .setFontSize(`${fit.fontPx}px`)
      .setText(fit.text)
      .setScale(TEXT_SCALE * fit.scaleX, TEXT_SCALE);
    text.setY(tableTextTop(0, fit.fontPx));
    // The game measures the real glyphs; never let a text pass its room (the estimate is the game font's widths)
    const real = (text as { displayWidth?: number }).displayWidth;
    if (typeof real === "number" && real > room + 0.25) {
      text.setScale(TEXT_SCALE * fit.scaleX * (room / real), TEXT_SCALE);
    }
  }

  // -------------------------------------------------------------------------------------------------------------------
  // The renderer's calls
  // -------------------------------------------------------------------------------------------------------------------

  open(state: MoveWindowOpenState): void {
    this.state = state;
    this.refreshTheme();
    this.overrides.clear();
    this.infoShown = false;
    // The classic window's two windows stay hidden: the table has its own (the message window's bg is hidden by the menu)
    state.messageHandler.movesWindowContainer.setVisible(false);
    // A new turn (or battle) forgets the styles chosen with left / right
    const battle = globalScene.currentBattle;
    const turnKey = `${battle?.waveIndex ?? 0}:${battle?.turn ?? 0}`;
    if (turnKey !== this.styleTurnKey) {
      this.styleTurnKey = turnKey;
      this.chosenStyles.clear();
    }
    this.container.setVisible(true);
  }

  setMoves(moves: readonly MoveView[], state: MoveWindowOpenState): void {
    this.state = state;
    this.moves = moves;
    this.drawHeader(state);
    this.rowCells = moves.slice(0, 4).map(view => this.drawRow(view));
  }

  setCursor(cursor: number, view: MoveView, state: MoveWindowOpenState): void {
    this.state = state;
    this.cursor = cursor;
    if (!this.cursorObj) {
      this.cursorObj = globalScene.add.image(0, 0, state.tera ? "cursor_tera" : "cursor");
      this.cursorObj.setScale(state.tera ? 0.5 : 0.75);
      this.container.add(this.cursorObj);
    }
    this.cursorObj.setPosition(TABLE_COLUMNS.cursor, tableRowCenterY(cursor));
    this.rows.forEach((row, i) => {
      row.highlight.setVisible(i === cursor);
    });

    this.moveInfoOverlay.clear();
    if (view.hasMove && view.move != null) {
      this.moveInfoOverlay.show(view.move);
    }
    // redraw: the arrows show only on the chosen row
    this.redraw();
  }

  setDetail(view: MoveView, override: MoveDetailOverride): void {
    if (override.power == null && override.type == null && override.moveStyle == null) {
      this.overrides.delete(view.index);
    } else {
      this.overrides.set(view.index, override);
    }
    const index = this.moves.findIndex(v => v.index === view.index);
    if (index >= 0 && index < 4) {
      this.rowCells[index] = this.drawRow(this.moves[index]);
    }
  }

  toggleInfo(visible: boolean): void {
    this.infoShown = visible;
    if (this.state != null) {
      this.redraw();
    }
  }

  close(): void {
    this.container?.setVisible(false);
    this.moveInfoOverlay?.clear();
    this.cursorObj?.destroy();
    this.cursorObj = null;
    this.overrides.clear();
    this.infoShown = false;
    this.state = null;
    this.moves = [];
    this.rowCells = [];
  }

  destroy(): void {
    this.cursorObj?.destroy();
    this.cursorObj = null;
    this.container?.destroy();
    this.rows = [];
  }

  /**
   * Up / down move between the rows (no wrap, empty rows skipped); left / right cycle the chosen row's style (when it
   * takes one now: the cursor stays and the select sound plays)
   */
  navigate(cursor: number, button: Button, moves: readonly MoveView[]): number | null {
    switch (button) {
      // Local fork (2026-11-27 review): the nearest row with a move (not only the next one): a cursor left on a row that
      // is empty now (Transform into a Pokemon with fewer moves) got stuck there before
      case Button.UP:
        for (let i = Math.min(cursor, moves.length) - 1; i >= 0; i--) {
          if (moves[i]?.hasMove) {
            return i;
          }
        }
        return null;
      case Button.DOWN:
        for (let i = cursor + 1; i < Math.min(moves.length, 4); i++) {
          if (moves[i]?.hasMove) {
            return i;
          }
        }
        return null;
      case Button.LEFT:
      case Button.RIGHT:
        return this.cycleStyle(cursor, button, moves) ? cursor : null;
      default:
        return null;
    }
  }

  /** The style the move in `view`'s slot is chosen in (the one picked with left / right; 중공 by default) */
  chosenMoveStyle(view: MoveView, state: MoveWindowOpenState): MoveStyle | undefined {
    if (!view.hasMove || !view.styleOffered) {
      return;
    }
    const chosen = this.chosenStyles.get(`${state.pokemon.id}:${view.index}`);
    // The touch panel (touch-choices.ts) picks a move without left / right: there the style choice still opens, unless
    // the row's style was set with the arrows (the on-screen pad)
    if (chosen == null && globalScene.inputMethod === "touch") {
      return;
    }
    return chosen ?? MOVE_STYLE_DEFAULT;
  }

  /** Follow the UI theme (legacy or not) chosen since the table was made (the rectangles' colours; texts per draw) */
  private refreshTheme(): void {
    const colors = settings.isLegacyTheme ? LEGACY_COLORS : DARK_COLORS;
    if (colors === this.colors) {
      return;
    }
    this.colors = colors;
    // (the headless test rectangles cannot change colour)
    const fill = (rect: Phaser.GameObjects.Rectangle, color: number, alpha?: number) =>
      (rect as Partial<Phaser.GameObjects.Rectangle>).setFillStyle?.(color, alpha);
    fill(this.divider, colors.divider);
    for (const row of this.rows) {
      fill(row.highlight, colors.highlight, colors.highlightAlpha);
    }
    for (const text of [
      this.header.type,
      this.header.move,
      this.header.category,
      this.header.power,
      this.header.accuracy,
      this.header.pp,
      this.header.style,
      ...this.header.foes,
    ]) {
      this.colorText(text, colors.label);
    }
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Styles
  // -------------------------------------------------------------------------------------------------------------------

  /** Whether `view`'s style can be chosen on the table now (the setting on, a usable move that takes one) */
  private takesStyle(view: MoveView | undefined): boolean {
    return !!view?.hasMove && view.styleOffered && view.usable && !!settings.general.moveStyleChoice;
  }

  /** The style kept for slot `index` of the opening's Pokemon this turn (중공 when none) */
  private getRowStyle(state: MoveWindowOpenState | null, index: number): MoveStyle {
    if (state == null) {
      return MOVE_STYLE_DEFAULT;
    }
    return this.chosenStyles.get(`${state.pokemon.id}:${index}`) ?? MOVE_STYLE_DEFAULT;
  }

  /** Cycle the style of row `cursor` for left / right; false when the row takes none */
  private cycleStyle(cursor: number, button: Button, moves: readonly MoveView[]): boolean {
    const view = moves[cursor];
    if (this.state == null || !this.takesStyle(view)) {
      return false;
    }
    const next = cycleTableMoveStyle(this.getRowStyle(this.state, cursor), button);
    this.chosenStyles.set(`${this.state.pokemon.id}:${cursor}`, next);
    return true;
  }

  /** Local fork (2026-11-27 review): set the row's style as left / right would (the Dev Bridge's `move --style`) */
  setChosenMoveStyle(view: MoveView, state: MoveWindowOpenState, style: MoveStyle): boolean {
    if (!this.takesStyle(view)) {
      return false;
    }
    this.chosenStyles.set(`${state.pokemon.id}:${view.index}`, style);
    this.redraw();
    return true;
  }

  /** The style the table's left / right chose for slot `index` of the open Pokemon (for tests and the Dev Bridge) */
  public getChosenStyle(index: number): MoveStyle {
    return this.getRowStyle(this.state, index);
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Drawing
  // -------------------------------------------------------------------------------------------------------------------

  private drawHeader(state: MoveWindowOpenState): void {
    const numbers = !this.isDescriptionShown();
    for (const text of [this.header.category, this.header.power, this.header.accuracy, this.header.pp]) {
      text.setVisible(numbers);
    }
    this.header.style.setVisible(numbers);
    // Local fork (2026-11-28): the type label over the type column, the 기술 label where the names start
    const column = this.getTypeColumn();
    this.header.type.setX(column.centerX);
    this.header.move.setX(column.nameX);

    // The Tera type of a Tera command, after the 기술 label
    const tera = this.header.tera;
    if (state.tera) {
      const teraType = state.pokemon.getTeraType();
      const label = i18next.t("fightUiHandler:styleC.tera", { type: i18next.t(getPokemonTypeLocaleKey(teraType)) });
      const moveLabelWidth = estimateTextWidth(i18next.t("fightUiHandler:styleC.header.move"), TABLE_HEADER_FONT);
      const fit = fitTableText(label, TABLE_TERA_TAG_ROOM, [TABLE_HEADER_FONT]);
      tera.setText(fit.text).setScale(TEXT_SCALE * fit.scaleX, TEXT_SCALE);
      tera.setX(column.nameX + moveLabelWidth + 4);
      // Local fork (2026-11-27 review): the type colour mixed toward the window's text colour (a dark Tera type such as
      // 악 or 고스트 all but vanished on the dark window), with an outline in its dark shade
      const rgb = getTypeRgb(teraType === PokemonType.STELLAR ? PokemonType.UNKNOWN : teraType);
      const [color, outline] = teraHeaderColors(rgb, settings.isLegacyTheme);
      tera.setColor(color).setShadow(0, 0, "#000000", 0, false, false).setStroke(outline, 6);
      this.teraHeaderColor = color;
      tera.setVisible(true);
      this.teraHeader = fit.text;
    } else {
      tera.setVisible(false);
      this.teraHeader = "";
    }

    // One multiplier column per foe, headed by its name (squeezed or cut to keep a gap to the next one; names cut
    // alike keep the end that tells them apart: `fitTableFoeHeaders`)
    const fits = fitTableFoeHeaders(this.getFoeNames());
    this.foeHeaders = [];
    this.header.foes.forEach((text, i) => {
      const fit = fits[i];
      if (fit == null || !state.revealEffectiveness || !numbers) {
        text.setVisible(false);
        return;
      }
      text.setText(fit.text).setScale(TEXT_SCALE * fit.scaleX, TEXT_SCALE);
      text.setX(tableEffectivenessColumnX(i, fits.length));
      text.setVisible(true);
      this.foeHeaders.push(fit.text);
    });
  }

  /** The foes' names over the columns (from the first move's effectiveness: every move lists the same foes in order) */
  private getFoeNames(): string[] {
    const first = this.moves.find(v => v.hasMove);
    return foeColumnNames((first?.effectiveness ?? []).slice(0, TABLE_MAX_FOE_COLUMNS).map(e => e.target));
  }

  /** The type a row shows: a choice's (Natural Gift's berry), Tera Blast's Tera type for a Tera command, else its own */
  private getRowType(view: MoveView): PokemonType {
    const override = this.overrides.get(view.index);
    if (override?.type != null) {
      return override.type;
    }
    if (this.state?.tera && view.baseMoveId === MoveId.TERA_BLAST && view.transformKind == null) {
      return this.state.pokemon.getTeraType();
    }
    return view.type;
  }

  /** Fill row `view.index` and return what it shows */
  private drawRow(view: MoveView): TableRowCells {
    const row = this.rows[view.index];
    const isCursor = view.index === this.cursor && this.state != null;
    const emptyCells: TableRowCells = {
      hasMove: false,
      typeTexture: "",
      typeFrame: "",
      typeLabel: "",
      name: view.hasMove ? view.name : "-",
      nameFontPx: TABLE_ROW_FONT,
      nameScaleX: 1,
      nameWidth: estimateTextWidth("-", TABLE_ROW_FONT),
      marker: undefined,
      markerText: "",
      category: "",
      categoryFrame: "",
      power: "",
      powerTone: "normal",
      accuracy: "",
      pp: "",
      ppStyle: TextStyle.WINDOW,
      style: "",
      moveStyle: undefined,
      effectiveness: [],
      effectivenessColors: [],
      disabled: false,
      tera: false,
    };
    if (row == null) {
      return emptyCells;
    }
    row.container.setAlpha(1);
    const column = this.getTypeColumn();
    row.name.setX(column.nameX);
    placeRectangle(row.strike, column.nameX, row.strike.y);
    if (!view.hasMove) {
      this.hideRowParts(row);
      this.styleText(row.name, TextStyle.WINDOW);
      this.applyFit(row.name, { text: "-", fontPx: TABLE_ROW_FONT, scaleX: 1 }, column.nameRoom);
      return emptyCells;
    }

    const cells: TableRowCells = {
      hasMove: true,
      ...this.drawTypeIcon(row, view, column),
      ...this.drawName(row, view, column),
      ...this.drawNumbers(row, view, isCursor),
      ...this.drawEffectiveness(row, view),
    };

    // the description shows over the number columns while the info key is held
    if (this.isDescriptionShown()) {
      for (const part of row.numberColumns) {
        part.setVisible(false);
      }
      row.leftArrow.setVisible(false);
      row.rightArrow.setVisible(false);
    }
    return cells;
  }

  /**
   * Local fork (2026-11-28): the type icon of the column's look (the badge or the small icon), centred in the type
   * column, and the Tera bar inside its bottom edge
   */
  private drawTypeIcon(
    row: TableRowObjects,
    view: MoveView,
    column: TableTypeColumn,
  ): Pick<TableRowCells, "typeTexture" | "typeFrame" | "typeLabel" | "tera"> {
    const type = this.getRowType(view);
    const typeFrame = getTableTypeIconFrame(type);
    const typeLabel = i18next.t(getPokemonTypeLocaleKey(type));
    const { look } = column;
    const typeTexture = resolveTypeIconTexture(look);
    row.typeIcon.setTexture(typeTexture, typeFrame).setScale(look.scale);
    // Local fork (2026-11-28 QA): the small type icons' frames are trimmed; their art (not the source box) goes where
    // the column puts the icon, centred on the row (it was drawn 2 px low, over the next row and the window's border)
    const artOffset = getTableIconArtOffset(row.typeIcon.frame, look.scale);
    row.typeIcon.setPosition(column.iconX + artOffset.x, artOffset.y).setVisible(true);
    const teraType = this.state?.tera ? this.state.pokemon.getTeraType() : undefined;
    const tera = teraType != null && (type === teraType || teraType === PokemonType.STELLAR);
    if (tera) {
      // (the headless test rectangles cannot change colour)
      (row.teraBar as Partial<Phaser.GameObjects.Rectangle>).setFillStyle?.(
        Number.parseInt(shade(getTypeRgb(teraType), 1.9).slice(1), 16),
      );
      // 11-28 QA: the look's own bar (the small type icon's inside its slanted bottom edge; getTableTeraBarBox)
      const bar = getTableTeraBarBox(look);
      placeRectangle(row.teraBar, column.iconX + bar.x, bar.y);
      row.teraBar.setScale(bar.width, bar.height / TABLE_TERA_BAR_HEIGHT);
    }
    row.teraBar.setVisible(tera);
    return { typeTexture, typeFrame, typeLabel, tera };
  }

  /** The name (fitted), its Z / 다이 tag, and the dimming of a move that cannot be chosen */
  private drawName(
    row: TableRowObjects,
    view: MoveView,
    column: TableTypeColumn,
  ): Pick<TableRowCells, "name" | "nameFontPx" | "nameScaleX" | "nameWidth" | "marker" | "markerText" | "disabled"> {
    const marker = getTableMarkerKind(view.transformKind);
    const markerText = marker == null ? "" : i18next.t(`fightUiHandler:styleC.marker.${marker}`);
    const markerWidth = marker == null ? 0 : estimateTextWidth(markerText, TABLE_HEADER_FONT) + 3;
    const nameRoom = column.nameRoom - (marker == null ? 0 : markerWidth + 2);
    const nameFit = fitTableText(view.name, nameRoom, [TABLE_ROW_FONT, TABLE_ROW_SMALL_FONT]);
    this.styleText(row.name, TextStyle.WINDOW);
    this.applyFit(row.name, nameFit, nameRoom);
    row.marker.setVisible(marker != null);
    for (const kind of MARKER_KINDS) {
      row.markerBgs[kind].setVisible(kind === marker).setScale(Math.max(markerWidth, 1), 1);
    }
    if (marker != null) {
      row.markerLabel.setText(markerText).setShadowColor(shade(MARKER_COLORS[marker], 0.5));
      row.marker.setPosition(column.nameX + nameFit.width + 2, 0);
    }

    // disabled (Disable, Taunt, Encore, no PP ...): dimmed and struck through
    const disabled = !view.usable;
    row.container.setAlpha(disabled ? 0.55 : 1);
    row.strike.setVisible(disabled).setScale(Math.max(nameFit.width, 1), 1);
    return {
      name: nameFit.text,
      nameFontPx: nameFit.fontPx,
      nameScaleX: nameFit.scaleX,
      nameWidth: nameFit.width,
      marker,
      markerText,
      disabled,
    };
  }

  /** The category icon, the power (in the row's style), accuracy, PP and the style (arrows on the chosen row) */
  private drawNumbers(
    row: TableRowObjects,
    view: MoveView,
    isCursor: boolean,
  ): Pick<
    TableRowCells,
    "category" | "categoryFrame" | "power" | "powerTone" | "accuracy" | "pp" | "ppStyle" | "style" | "moveStyle"
  > {
    // Local fork (2026-11-28): the category's icon (the move info panel's and the card's), not a text pill
    const categoryFrame = getTableCategoryFrame(view.category);
    row.categoryIcon.setTexture(TABLE_CATEGORY_ICON.texture, categoryFrame).setVisible(true);
    const category = i18next.t(`fightUiHandler:styleC.category.${view.categoryKey}`);

    // a choice over the menu (a held item's power / type) still gets the row's style
    const override = this.overrides.get(view.index);
    const moveStyle = this.takesStyle(view)
      ? (override?.moveStyle ?? this.getRowStyle(this.state, view.index))
      : undefined;
    let power = override?.power ?? view.power;
    if (override?.moveStyle == null && moveStyle != null) {
      power = getTableStyledPower(power, moveStyle, view.move);
    }
    const powerText = power >= 0 ? `${power}` : "---";
    const powerTone = getTablePowerTone(moveStyle, power);
    row.power.setText(powerText).setVisible(true);
    if (powerTone === "normal") {
      this.styleText(row.power, TextStyle.WINDOW);
    } else {
      this.colorText(row.power, powerTone === "strong" ? this.colors.strong : this.colors.agile);
    }
    // Local fork (2026-11-27 QA): an attack that never misses (Z / Max moves, Swift ...) reads 필중 (as on the card);
    // a status move without accuracy keeps "---"
    const accuracyText =
      view.accuracy < 0 && view.category !== MoveCategory.STATUS
        ? i18next.t("fightUiHandler:styleC.sureHit")
        : view.accuracyText;
    this.styleText(row.accuracy.setText(accuracyText).setVisible(true), TextStyle.WINDOW);

    // PP (the info box's colours)
    const pp = getTablePpText(view);
    this.styleText(row.pp.setText(pp).setVisible(true), view.ppStyle);

    const style = this.drawStyle(row, moveStyle, isCursor);
    return {
      category,
      categoryFrame,
      power: powerText,
      powerTone,
      accuracy: accuracyText,
      pp,
      ppStyle: view.ppStyle,
      style,
      moveStyle,
    };
  }

  /** The style cell (강공 green, 속공 blue, "-" for a move without one) and its arrows on the chosen row */
  private drawStyle(row: TableRowObjects, moveStyle: MoveStyle | undefined, isCursor: boolean): string {
    const style = moveStyle == null ? "-" : i18next.t(`fightUiHandler:styleC.style.${styleKey(moveStyle)}`);
    const styleFit = fitTableText(style, TABLE_STYLE_WIDTH - 9, [TABLE_ROW_SMALL_FONT, TABLE_HEADER_FONT]);
    row.style
      .setFontSize(`${styleFit.fontPx}px`)
      .setText(styleFit.text)
      .setScale(TEXT_SCALE * styleFit.scaleX, TEXT_SCALE)
      .setVisible(true);
    row.style.setY(tableTextTop(0, styleFit.fontPx));
    if (moveStyle === MoveStyle.STRONG) {
      this.colorText(row.style, this.colors.strong);
    } else if (moveStyle === MoveStyle.AGILE) {
      this.colorText(row.style, this.colors.agileStyle);
    } else {
      this.styleText(row.style, TextStyle.WINDOW);
    }
    const arrows = isCursor && moveStyle != null;
    row.leftArrow.setVisible(arrows);
    row.rightArrow.setVisible(arrows);
    return style;
  }

  /** The multiplier against each foe (Type Hints colours; empty cells with Type Hints off) */
  private drawEffectiveness(
    row: TableRowObjects,
    ownView: MoveView,
  ): Pick<TableRowCells, "effectiveness" | "effectivenessColors"> {
    const reveal = this.state?.revealEffectiveness ?? false;
    // Local fork (2026-11-27 verify): Natural Gift's hovered berry is rated as its own type (the type tag shows it)
    const override = this.overrides.get(ownView.index);
    const view =
      this.state != null && override?.type != null && override.type !== ownView.type
        ? rateMoveViewWithHeldItem(this.state.pokemon, ownView, override.heldItemKey)
        : ownView;
    const columns = Math.min(view.effectiveness.length, TABLE_MAX_FOE_COLUMNS);
    const columnWidth = tableEffectivenessColumnWidth(columns);
    const effectiveness: string[] = [];
    const effectivenessColors: (string | undefined)[] = [];
    row.effectiveness.forEach((text, i) => {
      const entry = i < columns ? view.effectiveness[i] : undefined;
      if (entry == null) {
        text.setVisible(false);
        return;
      }
      const cell = reveal ? getTableEffectivenessText(view, entry) : "";
      const color = cell === "-" || cell === "" ? undefined : entry.color;
      effectiveness.push(cell);
      effectivenessColors.push(color);
      text.setVisible(reveal);
      if (!reveal) {
        return;
      }
      text.setX(tableEffectivenessColumnX(i, columns));
      this.drawEffectivenessCell(text, cell, color, columnWidth - 1);
    });
    return { effectiveness, effectivenessColors };
  }

  /** One multiplier cell, fitted to its column, in its Type Hints colour (the window's text colour without one) */
  private drawEffectivenessCell(text: Phaser.GameObjects.Text, cell: string, color: string | undefined, room: number) {
    this.applyFit(text, fitTableText(cell, room, [TABLE_ROW_FONT, TABLE_ROW_SMALL_FONT, TABLE_HEADER_FONT]), room);
    if (color == null) {
      this.styleText(text, TextStyle.WINDOW);
      return;
    }
    text
      .setColor(color)
      .setShadowColor(settings.isLegacyTheme ? getTextColor(TextStyle.WINDOW, true) : shadeHex(color, 0.35));
  }

  /** Hide the parts of an empty row (its name shows "-") */
  private hideRowParts(row: TableRowObjects): void {
    row.typeIcon.setVisible(false);
    row.teraBar.setVisible(false);
    row.strike.setVisible(false);
    row.marker.setVisible(false);
    for (const part of [row.categoryIcon, row.power, row.accuracy, row.pp, row.style, row.leftArrow, row.rightArrow]) {
      part.setVisible(false);
    }
    for (const text of row.effectiveness) {
      text.setVisible(false);
    }
  }

  /** Whether the description shows over the number columns (the info key held, and the move info on) */
  private isDescriptionShown(): boolean {
    return this.infoShown && !!this.moveInfoOverlay?.isActive();
  }

  /** Draw the header and every row again (after the cursor, the info key or the style moved) */
  private redraw(): void {
    if (this.state == null) {
      return;
    }
    this.drawHeader(this.state);
    this.rowCells = this.moves.slice(0, 4).map(v => this.drawRow(v));
    // Local fork (2026-11-27 QA): while the description covers the number columns, the cursor row's highlight stops
    // before them (across the whole row it ran as a light stripe through the description's first line)
    const highlightScale = this.isDescriptionShown()
      ? (TABLE_COLUMNS.category - 3 - TABLE_HIGHLIGHT.x) / TABLE_HIGHLIGHT.width
      : 1;
    for (const row of this.rows) {
      (row.highlight as Partial<Phaser.GameObjects.Rectangle>).setScale?.(highlightScale, 1);
    }
    // Local fork (2026-11-27 review): the header's divider too (it crossed the top of the description's first line
    // like a strike-through)
    this.dividerScale = this.isDescriptionShown()
      ? (TABLE_COLUMNS.category - 3 - TABLE_DIVIDER.x) / TABLE_DIVIDER.width
      : 1;
    (this.divider as Partial<Phaser.GameObjects.Rectangle>).setScale?.(this.dividerScale, 1);
  }
}

/** The locale key of a style (`fightUiHandler:styleC.style.<key>`) */
function styleKey(style: MoveStyle): "strong" | "normal" | "agile" {
  switch (style) {
    case MoveStyle.STRONG:
      return "strong";
    case MoveStyle.AGILE:
      return "agile";
    default:
      return "normal";
  }
}
