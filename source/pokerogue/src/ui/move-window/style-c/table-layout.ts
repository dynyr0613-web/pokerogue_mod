/**
 * Local fork (2026-11-27): move window style "표 목록" (the standard look since 2.0.0; the user, 11-27: "지금 기술 ui가
 * 너무 단순 텍스트"; candidate C of docs/새_이름_UI_후보_20261127.md 3-4: "기술 창 하나에 머리줄 + 4줄 표 ... 위/아래로 고르고, 고른 줄에서 ←→로
 * 강공·중공·속공을 바꿈 → 스타일 팝업이 필요 없음"). The table's geometry (taken from the mockup
 * docs/ui_시안_20261127/03_표목록*.png) and the pure rules it is drawn by: text widths in the game font, how a long
 * name fits, the foes' column headers (up to three foes), the 강공 / 중공 / 속공 cycle, and the cells' texts. Kept apart from the Phaser objects so that tests check
 * them directly (the headless test texts cannot measure themselves).
 */

import { Gender, getGenderSymbol } from "#data/gender";
import { Button } from "#enums/buttons";
import { MoveCategory } from "#enums/move-category";
import { MoveStyle } from "#enums/move-style";
import { PokemonType } from "#enums/pokemon-type";
import type { Move } from "#moves/move";
import { getMoveStylePowerMultiplier, MOVE_STYLE_MENU_ORDER } from "#moves/move-style";
import type { MoveTransformKind } from "#moves/move-transform";
import type { MoveTargetEffectiveness, MoveView } from "#ui/move-window/move-view";

/** The table's window: the whole width of the bottom of the screen (the UI root's origin is the bottom left) */
export const TABLE_WINDOW = Object.freeze({ x: 0, y: -48, width: 320, height: 48 });
/** The centre line of the header's glyphs */
export const TABLE_HEADER_CY = TABLE_WINDOW.y + 7.2;
/** The thin line under the header */
export const TABLE_DIVIDER = Object.freeze({ x: 8, y: TABLE_WINDOW.y + 10.2, width: 304, height: 0.5 });
/** The top of the first move row, and each row's height */
export const TABLE_ROW_TOP = TABLE_WINDOW.y + 11;
export const TABLE_ROW_HEIGHT = 8.4;
/** The highlight of the row under the cursor */
export const TABLE_HIGHLIGHT = Object.freeze({ x: 7, width: 306, inset: 0.2 });

/**
 * Where the type column and the category column start ({@linkcode TABLE_COLUMNS}); the name goes between them, where
 * the type column's look leaves it ({@linkcode getTableTypeColumn})
 */
const TYPE_COLUMN_X = 14;
const CATEGORY_COLUMN_X = 125;

// ---------------------------------------------------------------------------------------------------------------------
// Local fork (2026-11-28): the type and category columns as icons (the user, 11-27 evening: "타입 / 물리 특수 변화 구분은
// 텍스트 말고 아이콘은 어떨까요?"). Only art the game already has: the category icons of the move info panel and the
// move detail card, and for the type two looks for the user to choose from
// ---------------------------------------------------------------------------------------------------------------------

/**
 * How the type column shows a move's type:
 * - "badge" (b): the localized type badge (`types`, `getLocalizedSpriteKey("types")`, as the move detail card);
 * - "icon" (a): the small type icon without text (`pbinfo_player_type1`, as the battle info boxes; the legacy theme's
 *   own copy is its letter tag).
 */
export type TableTypeIconStyle = "badge" | "icon";
/** The type column's looks */
export const TABLE_TYPE_ICON_STYLES: readonly TableTypeIconStyle[] = Object.freeze(["badge", "icon"] as const);
/**
 * The type column's look: an internal choice (not a player setting). Local fork (2026-11-28): the user picked the small
 * type icon ("가안으로 하고"); the badge stays behind this constant. The renderer copies it into
 * `TableMoveWindowRenderer.typeIconStyle` (the Dev Bridge and tests switch that).
 */
export const TABLE_TYPE_ICON_STYLE: TableTypeIconStyle = "icon";

/** One look of the type column's icon: its texture and how large it is drawn (logical px) */
export interface TableTypeIconLook {
  /** The texture key: "types" (made `getLocalizedSpriteKey("types")` when drawn) or the info boxes' type icons */
  readonly texture: string;
  /** Whether the key is the base of a localized atlas (`getLocalizedSpriteKey`) */
  readonly localized: boolean;
  /** Whether the key has a legacy theme copy (`<key>_legacy`, loaded with the "ui" folder's art) */
  readonly themed: boolean;
  /** The scale it is drawn at: art pixels of whole canvas pixels (1/2 = 3, 2/3 = 4 on the 6x canvas) */
  readonly scale: number;
  readonly width: number;
  readonly height: number;
  /** Where the Tera bar goes on this icon, when not the rectangle's strip ({@linkcode getTableTeraBarBox}) */
  readonly teraBar?: TableTeraBarBox;
}

/** The Tera bar's place and size on a row's type icon (logical px): x from the icon's left edge, y from the row's middle */
export interface TableTeraBarBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The Tera bar's own height (a 1 px wide rectangle this high, scaled to each look's bar) */
export const TABLE_TERA_BAR_HEIGHT = 0.8;

/**
 * Local fork (2026-11-28 QA): the small type icon's Tera bar. Its 20x12 art is a parallelogram (it leans 5 art px over
 * its height): the rectangle's strip (the icon's x + 1 to its right edge - 1) stuck 2.3 px out past its bottom right
 * corner, over the window, and covered its bottom outline. It is the art's last inner row instead (row 10, x 1-14 inside
 * the outline at x 0 and 15; one art pixel high: 2/3 px at 2/3).
 */
const SMALL_TYPE_ICON_TERA_BAR: TableTeraBarBox = Object.freeze({
  x: 1 * (2 / 3),
  y: -4 + 10 * (2 / 3),
  width: 14 * (2 / 3),
  height: 2 / 3,
});

/**
 * The type column's icon for `style` (rows are 8.4 px apart: an icon is at most 8 px high):
 * - "badge": the 32x14 badge at 1/2 (16x7);
 * - "icon": the 20x12 type icon at 2/3 (13.33x8); the legacy theme's 14x14 letter tag at 1/2 (7x7).
 */
export function getTableTypeIconLook(style: TableTypeIconStyle, legacy: boolean): TableTypeIconLook {
  if (style === "icon") {
    return legacy
      ? { texture: "pbinfo_player_type1", localized: false, themed: true, scale: 1 / 2, width: 7, height: 7 }
      : {
          texture: "pbinfo_player_type1",
          localized: false,
          themed: true,
          scale: 2 / 3,
          width: 40 / 3,
          height: 8,
          teraBar: SMALL_TYPE_ICON_TERA_BAR,
        };
  }
  return { texture: "types", localized: true, themed: false, scale: 1 / 2, width: 16, height: 7 };
}

/**
 * Where the Tera bar goes on a row's type icon of `look`: its own place (the small type icon, inside the parallelogram's
 * bottom edge), else the rectangles' strip of 11-27 QA (the badge, the legacy letter tag): 0.8 px high at
 * height / 2 - 1.1 from the row's middle, from the icon's x + 1 to its right edge - 1. Pure.
 */
export function getTableTeraBarBox(look: TableTypeIconLook): TableTeraBarBox {
  return (
    look.teraBar ?? {
      x: 1,
      y: look.height / 2 - 1.1,
      width: Math.max(look.width - 2, 1),
      height: TABLE_TERA_BAR_HEIGHT,
    }
  );
}

/**
 * An atlas frame's art in its source box, as Phaser's `Frame` keeps it: `x` / `y` where the art starts in the source
 * box, `width` / `height` the art's size, `realWidth` / `realHeight` the source box's (the same for an untrimmed frame)
 */
export interface TableIconFrameBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly realWidth: number;
  readonly realHeight: number;
}

/**
 * Local fork (2026-11-28 QA): how far to move a left-middle icon (origin 0, 0.5) drawn at `scale` so that its art, not
 * its frame's source box, starts at the icon's x and is centred on its y. Phaser puts the origin in the source box of a
 * trimmed frame: the info boxes' type icons are trimmed (the 20x12 art at y 6 of a 23x18 box, drawn 2 px low at 2/3;
 * the legacy 14x14 letter tag at x 4, y 1, drawn 2 px right and half a pixel high at 1/2). An untrimmed frame (the
 * type badges), or none (the headless test sprites), is not moved.
 */
export function getTableIconArtOffset(
  frame: Partial<TableIconFrameBox> | string | number | null | undefined,
  scale: number,
): { x: number; y: number } {
  if (frame == null || typeof frame !== "object") {
    return { x: 0, y: 0 };
  }
  const { x = 0, y = 0, height, realHeight } = frame;
  if (![x, y, height, realHeight].every(Number.isFinite)) {
    return { x: 0, y: 0 };
  }
  return { x: (0 - x) * scale, y: ((realHeight as number) / 2 - y - (height as number) / 2) * scale };
}

/**
 * The frame of `type` in the type atlases (`types` and the info boxes' type icons name their frames alike, Stellar
 * included): its lower-case name; "unknown" for no type (`PokemonType.UNKNOWN`) or one the atlases do not know
 */
export function getTableTypeIconFrame(type: PokemonType): string {
  if (type === PokemonType.UNKNOWN) {
    return "unknown";
  }
  return PokemonType[type]?.toLowerCase() ?? "unknown";
}

/** The least width of the type column: its header label (타입 11 px, Type 12 px at the header font) */
export const TABLE_TYPE_COLUMN_MIN_WIDTH = 12;
/** The gap between the type column and the name */
export const TABLE_TYPE_NAME_GAP = 3;

/** The type column of a look: the icon centred in it, then the name after it */
export interface TableTypeColumn {
  readonly look: TableTypeIconLook;
  /** The column's width (the icon's, at least the header label's) */
  readonly width: number;
  /** The icon's left edge */
  readonly iconX: number;
  /** The column's centre (the header label's) */
  readonly centerX: number;
  /** Where the name (and the header's 기술) starts */
  readonly nameX: number;
  /** The room for the name, to the category column with a gap */
  readonly nameRoom: number;
}

/** The type column and the name's place for `style` (the room the icon leaves goes to the name) */
export function getTableTypeColumn(style: TableTypeIconStyle, legacy: boolean): TableTypeColumn {
  const look = getTableTypeIconLook(style, legacy);
  const width = Math.max(look.width, TABLE_TYPE_COLUMN_MIN_WIDTH);
  const nameX = TYPE_COLUMN_X + width + TABLE_TYPE_NAME_GAP;
  return {
    look,
    width,
    iconX: TYPE_COLUMN_X + (width - look.width) / 2,
    centerX: TYPE_COLUMN_X + width / 2,
    nameX,
    nameRoom: CATEGORY_COLUMN_X - nameX - 2,
  };
}

/**
 * Where each column starts (power, accuracy and PP are right-aligned on their x; the style is centred in its width).
 * Local fork (2026-11-28): the name starts where the default type column look ({@linkcode TABLE_TYPE_ICON_STYLE}, the
 * default theme) leaves it: 30.33 with the small type icon (the user's pick), 33 with the type badge (39 with the old
 * 22-px text tag)
 */
export const TABLE_COLUMNS = Object.freeze({
  cursor: 10,
  type: TYPE_COLUMN_X,
  name: getTableTypeColumn(TABLE_TYPE_ICON_STYLE, false).nameX,
  category: CATEGORY_COLUMN_X,
  power: 164,
  accuracy: 186,
  pp: 215,
  style: 221,
  effectiveness: 262,
});

/**
 * The category icon (물리 / 특수 / 변화): the move info panel's and the move detail card's `categories` icons (28x11),
 * at 2/3 (18.67x7.33, as high as the type badge). Both themes draw this atlas, as the info panel and the card do (the
 * legacy file `categories_legacy` is not loaded by the game: loading it would change their legacy look too)
 */
export const TABLE_CATEGORY_ICON = Object.freeze({
  texture: "categories",
  scale: 2 / 3,
  width: 56 / 3,
  height: 22 / 3,
});

/** The frame of `category` in the `categories` atlas: physical / special / status */
export function getTableCategoryFrame(category: MoveCategory): string {
  return MoveCategory[category]?.toLowerCase() ?? "status";
}
/** The width of the style column (the arrows sit at its ends) */
export const TABLE_STYLE_WIDTH = 32;
/** The width the per-foe multiplier columns share (one column per foe) */
export const TABLE_EFFECTIVENESS_WIDTH = 50;
/** The most foes the table has columns for (a triple battle) */
export const TABLE_MAX_FOE_COLUMNS = 3;
/**
 * Local fork (2026-11-27, 2.0.0): the least gap between two foes' header names (logical px; it was 1 px: "해피너스1"
 * and "해피너스2" all but touched)
 */
export const TABLE_FOE_HEADER_GAP = 3;
/** How far a foe's header name may be squeezed sideways before it is cut */
export const TABLE_FOE_HEADER_MIN_SQUEEZE = 0.75;
/**
 * The room for a move's name (to the category icon, with a gap) with the default type column look and the default theme
 * (local fork 2026-11-28: 92.67 px with the small type icon, the user's pick; 90 with the type badge, 84 with the old
 * text tag; the renderer takes each look's and theme's own from {@linkcode getTableTypeColumn})
 */
export const TABLE_NAME_ROOM = getTableTypeColumn(TABLE_TYPE_ICON_STYLE, false).nameRoom;
/** The room for the Tera tag in the header (between the 기술 label and the 분류 label) */
export const TABLE_TERA_TAG_ROOM = 62;

/** Font sizes (the game draws texts at 96 px on the 6x canvas: 16 logical px) */
export const TABLE_ROW_FONT = 64;
export const TABLE_ROW_SMALL_FONT = 56;
export const TABLE_HEADER_FONT = 48;
/** How far a text may be squeezed sideways before it is cut */
export const TABLE_MIN_SQUEEZE = 0.8;

/** The vertical centre of move row `row` (0-3) */
export function tableRowCenterY(row: number): number {
  return TABLE_ROW_TOP + TABLE_ROW_HEIGHT * row + TABLE_ROW_HEIGHT / 2;
}

/** The top of a text of `fontPx` whose glyphs are centred on `cy` (the game font's glyph centre is ~0.48 em down) */
export function tableTextTop(cy: number, fontPx: number): number {
  return cy - fontPx * 0.08;
}

/** The width of one column of the multiplier columns for `count` foes */
export function tableEffectivenessColumnWidth(count: number): number {
  return TABLE_EFFECTIVENESS_WIDTH / Math.max(count, 1);
}

/** The centre x of multiplier column `column` of `count` */
export function tableEffectivenessColumnX(column: number, count: number): number {
  const width = tableEffectivenessColumnWidth(count);
  return TABLE_COLUMNS.effectiveness + width * column + width / 2;
}

// ---------------------------------------------------------------------------------------------------------------------
// Text widths (the game font pokemon-emerald-pro, measured at 96 px: logical px per glyph)
// ---------------------------------------------------------------------------------------------------------------------

/** Glyph advances other than the usual 6 (at 96 px) */
const GLYPH_WIDTHS: ReadonlyMap<string, number> = new Map(
  (
    [
      ["!'il|", 2],
      [" (),.:;·", 3],
      ['"[]`{}', 4],
      ["=jr", 5],
      ["Q~", 7],
      ["#@…", 9],
    ] as const
  ).flatMap(([chars, width]) => [...chars].map(ch => [ch, width] as const)),
);
/** Code point ranges [first, last, advance]: Hangul (syllables, jamo, compatibility jamo), kana and full width, CJK */
const GLYPH_RANGES: readonly (readonly [number, number, number])[] = [
  [0xac00, 0xd7a3, 11],
  [0x1100, 0x11ff, 11],
  [0x3130, 0x318f, 11],
  [0x3040, 0x30ff, 10],
  [0xff00, 0xffef, 10],
  [0x4e00, 0x9fff, 13],
];

/** One glyph's advance at 96 px (16 logical px), as the game font draws it */
function glyphAdvance(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  const range = GLYPH_RANGES.find(([first, last]) => code >= first && code <= last);
  return range?.[2] ?? GLYPH_WIDTHS.get(ch) ?? 6;
}

/** The logical width of `text` in the game font at `fontPx` (canvas px, 96 = the usual window text) */
export function estimateTextWidth(text: string, fontPx: number): number {
  let width = 0;
  for (const ch of text) {
    width += glyphAdvance(ch);
  }
  return (width * fontPx) / 96;
}

/** How a text is drawn to fit its room */
export interface TableTextFit {
  /** The text drawn (cut with "…" only when even the smallest squeezed size does not fit) */
  readonly text: string;
  /** The font size (canvas px) */
  readonly fontPx: number;
  /** The sideways squeeze (1 = none) */
  readonly scaleX: number;
  /** The width it takes (logical px, squeeze counted) */
  readonly width: number;
}

/**
 * Fit `text` into `room` logical px: the first of `sizes` it fits at; else the last size squeezed sideways (down to
 * `minScaleX`); else the last size squeezed and cut with "…"
 */
export function fitTableText(
  text: string,
  room: number,
  sizes: readonly number[],
  minScaleX = TABLE_MIN_SQUEEZE,
): TableTextFit {
  for (const fontPx of sizes) {
    const width = estimateTextWidth(text, fontPx);
    if (width <= room) {
      return { text, fontPx, scaleX: 1, width };
    }
  }
  const fontPx = sizes.at(-1) ?? TABLE_ROW_FONT;
  const width = estimateTextWidth(text, fontPx);
  if (width * minScaleX <= room) {
    return { text, fontPx, scaleX: room / width, width: room };
  }
  const chars = [...text];
  while (chars.length > 1) {
    chars.pop();
    const cut = `${chars.join("").trimEnd()}…`;
    const cutWidth = estimateTextWidth(cut, fontPx);
    if (cutWidth * minScaleX <= room) {
      const scaleX = Math.min(1, room / cutWidth);
      return { text: cut, fontPx, scaleX, width: cutWidth * scaleX };
    }
  }
  return { text: "…", fontPx, scaleX: 1, width: estimateTextWidth("…", fontPx) };
}

/** Local fork (2026-11-27 review): a foe's header name (shown name, or with the form for a duplicate) */
export interface FoeNameSource {
  getNameToRender(options?: { prependFormName?: boolean }): string;
  getGender?(ignoreOverride?: boolean, useIllusion?: boolean): Gender;
  /** Local fork (2026-11-27, 2.0.0 merge): the foe's field index (0-2), for the position after a name */
  getFieldIndex?(): number;
}

/**
 * Local fork (2026-11-27 review): the foes' column headers (and the card's effectiveness lines). Two foes of one name
 * (the QA's 맛보돈 | 맛보돈, or Rotom forms) are told apart: by the form name, else the gender sign, else the field
 * position (1, 2 ...)
 */
export function foeColumnNames(foes: readonly FoeNameSource[]): string[] {
  const names = foes.map(foe => safeName(foe, false));
  const dupes = (list: readonly string[]) => list.map(n => list.filter(m => m === n).length > 1);
  let dup = dupes(names);
  if (!dup.some(Boolean)) {
    return names;
  }
  const withForm = names.map((n, i) => (dup[i] ? safeName(foes[i], true) : n));
  dup = dupes(withForm);
  const withGender = withForm.map((n, i) => {
    if (!dup[i]) {
      return n;
    }
    let gender = Gender.GENDERLESS;
    try {
      gender = foes[i].getGender?.(false, true) ?? Gender.GENDERLESS;
    } catch {
      // a test double without a gender
    }
    return n + getGenderSymbol(gender);
  });
  dup = dupes(withGender);
  // the same gender too: the field position after the name (the sign told nothing). Local fork (2026-11-27, 2.0.0
  // merge): the foe's own field slot when it has one, so that in a triple battle whose middle foe is gone the right
  // one still reads 3 (the list holds only the foes on the field)
  return withGender.map((n, i) => (dup[i] ? `${withForm[i]}${fieldPosition(foes[i], i)}` : n));
}

/** The 1-based field position of `foe` (its field index + 1), else `index + 1` (its place in the list) */
function fieldPosition(foe: FoeNameSource, index: number): number {
  try {
    const fieldIndex = foe.getFieldIndex?.();
    if (fieldIndex != null && fieldIndex >= 0) {
      return fieldIndex + 1;
    }
  } catch {
    // a test double without a field index
  }
  return index + 1;
}

function safeName(foe: FoeNameSource, prependFormName: boolean): string {
  try {
    return foe.getNameToRender({ prependFormName });
  } catch {
    return "";
  }
}

/**
 * Local fork (2026-11-27, 2.0.0): the foes' column headers as drawn (`names` from {@linkcode foeColumnNames}, one per
 * column). Each fits its column less {@linkcode TABLE_FOE_HEADER_GAP} (with one foe, the whole column less 1 px as
 * before): the header font, squeezed down to {@linkcode TABLE_FOE_HEADER_MIN_SQUEEZE}, else cut with "…". Names that
 * come out alike after the cut (three 해피너스 of a triple battle all read "해피…") keep the end that tells them apart
 * after a shorter start ("해피1" / "해피2" / "해피3"); if even that cannot fit, the field position ("1", "2", "3").
 */
export function fitTableFoeHeaders(names: readonly string[]): TableTextFit[] {
  const count = Math.min(names.length, TABLE_MAX_FOE_COLUMNS);
  const width = tableEffectivenessColumnWidth(count);
  const room = count > 1 ? width - TABLE_FOE_HEADER_GAP : width - 1;
  const fitHeader = (text: string) => fitTableText(text, room, [TABLE_HEADER_FONT], TABLE_FOE_HEADER_MIN_SQUEEZE);
  const fits = names.slice(0, count).map(fitHeader);
  const alike = (i: number) => fits.some((f, j) => j !== i && f.text === fits[i].text && names[j] !== names[i]);
  const clashing = fits.map((_, i) => alike(i));
  return fits.map((f, i) => {
    if (!clashing[i]) {
      return f;
    }
    // the start every clashing name shares, and this name's own end after it
    const others = names.filter((_, j) => j !== i && clashing[j] && fits[j].text === f.text);
    const own = [...names[i]];
    let shared = own.length;
    for (const other of others) {
      const chars = [...other];
      let k = 0;
      while (k < shared && k < chars.length && chars[k] === own[k]) {
        k++;
      }
      shared = k;
    }
    const tail = own.slice(shared).join("");
    for (let keep = shared - 1; keep >= 1 && tail !== ""; keep--) {
      const short = fitHeader(own.slice(0, keep).join("") + tail);
      if (!short.text.endsWith("…")) {
        return short;
      }
    }
    return fitHeader(`${i + 1}`);
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Cells
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The style after pressing left / right on a row (the order 강공 ◀ 중공 ▶ 속공 of the style choice, wrapping around)
 * @returns `style` for any other button
 */
export function cycleTableMoveStyle(style: MoveStyle, button: Button): MoveStyle {
  const order = MOVE_STYLE_MENU_ORDER;
  const index = Math.max(order.indexOf(style), 0);
  if (button === Button.RIGHT) {
    return order[(index + 1) % order.length];
  }
  if (button === Button.LEFT) {
    return order[(index + order.length - 1) % order.length];
  }
  return style;
}

/** `power` in `style` (as the style choice shows it: floored); -1 stays -1 (no power) */
export function getTableStyledPower(power: number, style: MoveStyle, move: Move | undefined): number {
  if (power < 0 || move == null) {
    return power;
  }
  return Math.floor(power * getMoveStylePowerMultiplier(style, move));
}

/** Whether a power cell shows a style's change: "strong" (green), "agile" (red) or "normal" */
export function getTablePowerTone(style: MoveStyle | undefined, power: number): "strong" | "agile" | "normal" {
  if (power < 0 || style == null || style === MoveStyle.NORMAL) {
    return "normal";
  }
  return style === MoveStyle.STRONG ? "strong" : "agile";
}

/** The PP cell ("12/15") */
export function getTablePpText(view: MoveView): string {
  return view.hasMove ? `${view.pp}/${view.maxPp}` : "";
}

/**
 * A multiplier cell: the foe box's text ("2×", "0.5×", "0×"); a status move shows "-" unless the foe is immune (as the
 * Type Hints colour a status move gets only when blocked)
 */
export function getTableEffectivenessText(view: MoveView, effectiveness: MoveTargetEffectiveness): string {
  if (view.category === MoveCategory.STATUS && effectiveness.multiplier !== 0) {
    return "-";
  }
  return effectiveness.text;
}

/** The marker of a converted (Z / Max) row: its locale key under `fightUiHandler:styleC.marker` */
export type TableMarkerKind = "z" | "max" | "gmax" | "zMax";

/** The marker of a row's conversion, if any (Z: 다이사탕 / Z 크리스탈 conversions) */
export function getTableMarkerKind(kind: MoveTransformKind | undefined): TableMarkerKind | undefined {
  switch (kind) {
    case "z":
    case "zExclusive":
      return "z";
    case "max":
      return "max";
    case "gmax":
      return "gmax";
    case "zMax":
      return "zMax";
    default:
      return;
  }
}
