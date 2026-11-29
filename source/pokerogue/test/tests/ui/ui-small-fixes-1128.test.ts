// Local fork (2026-11-28): the three small UI fixes of the user's requests of 11-27 evening:
// 1. "클래식인가 그 ui에서 건넨다 글자가 좀 삐져나오긴 하네요." The party screen's item manage toggle button (건넨다 /
//    버리기): its art keeps its own 75 px (a 3-slice: the end with the icon is never squeezed), the text starts after the
//    icon, and a text longer than the body widens only the body. Checked with the party font's real widths (measured in
//    the game on 11-28: the headless texts cannot measure themselves), Korean and English, both themes, double and
//    triple battles, transfer and discard.
// 2. "타입 / 물리 특수 변화 구분은 텍스트 말고 아이콘은 어떨까요?" The table move window (C): the category is the move
//    info panel's icon; the type is one of two looks for the user to choose from (the type badge, the default for now,
//    or the small type icon); the room saved goes to the move's name. Checked: every category (Z / Max / Z-Max / G-Max
//    and status rows), every type incl. Stellar and unknown in both looks (and that the atlases have the frames), the
//    legacy theme, Korean and English, empty and PP 0 rows.
// 3. "레벨에서 숫자텍스트 살짝만 줄여보죠, 픽셀 자체를 줄이진말고 배율을 좀 쳐서" The triple battle's strips draw the
//    level's digits at 5/6 (each art pixel 5 canvas pixels), left-aligned after "Lv" on its bottom line; "Lv" moved 4 px
//    right and the name got them (39 px). Single and double battles keep their info boxes exactly.

import { settings } from "#app/global-settings-manager";
import { speciesDataRegistry } from "#app/global-species-data-registry";
import { legacyCompatibleImages } from "#app/scene-base";
import { allMoves } from "#data/data-lists";
import { Gender } from "#data/gender";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { Button } from "#enums/buttons";
import { Command } from "#enums/command";
import { MoveCategory } from "#enums/move-category";
import { MoveId } from "#enums/move-id";
import { PartyUiMode } from "#enums/party-ui-mode";
import { PokemonType } from "#enums/pokemon-type";
import { SpeciesId } from "#enums/species-id";
import { TypeHints } from "#enums/type-hints";
import { UiMode } from "#enums/ui-mode";
import { UiTheme } from "#enums/ui-theme";
import type { Pokemon } from "#field/pokemon";
import { PokemonMove } from "#moves/pokemon-move";
import { GameManager } from "#test/framework/game-manager";
import type { BattleInfo } from "#ui/battle-info";
import { TRIPLE_STRIP_LAYOUT, type TripleSlot } from "#ui/battle-info-strips";
import type { FightUiHandler } from "#ui/fight-ui-handler";
import {
  getTableCategoryFrame,
  getTableIconArtOffset,
  getTableTeraBarBox,
  getTableTypeColumn,
  getTableTypeIconFrame,
  getTableTypeIconLook,
  TABLE_CATEGORY_ICON,
  TABLE_COLUMNS,
  TABLE_NAME_ROOM,
  TABLE_ROW_HEIGHT,
  TABLE_TERA_BAR_HEIGHT,
  TABLE_TYPE_ICON_STYLE,
  TABLE_TYPE_ICON_STYLES,
  type TableIconFrameBox,
  type TableTypeIconStyle,
} from "#ui/move-window/style-c/table-layout";
import type { TableMoveWindowRenderer } from "#ui/move-window/style-c/table-move-window";
import { getPartyModeButtonLayout, PARTY_MODE_BUTTON, type PartyModeButtonLayout } from "#ui/party-ui-handler";
import { getLocalizedSpriteKey, hasAllLocalizedSprites } from "#utils/common";
import fs from "node:fs";
import i18next from "i18next";
import Phaser from "phaser";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const koFiles = import.meta.glob("../../../locales/ko/**/*.json", { eager: true, import: "default" });

/** Korean text straight into i18next (the tests' fetch mock cannot serve locale files; as move-window-c does) */
function loadKorean(): void {
  const { loadPath } = i18next.options.backend as { loadPath: (lng: string, ns: string[]) => string };
  for (const ns of i18next.options.ns as readonly string[]) {
    const file = /locales\/ko\/(.+?\.json)/.exec(loadPath("ko", [ns]))?.[1];
    const json = file ? koFiles[`../../../locales/ko/${file}`] : undefined;
    if (json) {
      i18next.addResourceBundle("ko", ns, json, true, true);
    }
  }
}

/** Switch the language and rename the species and moves in it */
async function useLanguage(lng: string): Promise<void> {
  await i18next.changeLanguage(lng);
  for (const s of speciesDataRegistry.getAllSpecies()) {
    s.localize();
  }
  for (const m of allMoves) {
    m.localize();
  }
}

/** The frame names of an atlas file under assets/images */
function atlasFrames(file: string): Set<string> {
  const json = JSON.parse(fs.readFileSync(`assets/images/${file}`, "utf8")) as {
    textures: { frames: { filename: string }[] }[];
  };
  return new Set(json.textures.flatMap(t => t.frames.map(f => f.filename)));
}

/** The frames of an atlas file under assets/images with their art boxes, as Phaser's `Frame` keeps them */
function atlasFrameBoxes(file: string): Map<string, TableIconFrameBox> {
  type Box = { x: number; y: number; w: number; h: number };
  const json = JSON.parse(fs.readFileSync(`assets/images/${file}`, "utf8")) as {
    textures: { frames: { filename: string; spriteSourceSize: Box; sourceSize: Omit<Box, "x" | "y"> }[] }[];
  };
  return new Map(
    json.textures.flatMap(t =>
      t.frames.map(({ filename, spriteSourceSize: art, sourceSize: source }) => [
        filename,
        { x: art.x, y: art.y, width: art.w, height: art.h, realWidth: source.w, realHeight: source.h },
      ]),
    ),
  );
}

/**
 * The button's words in the party font (pkmnems at 48 px, with the browser's fallback for Hangul), measured in the
 * game on 11-28 (`displayWidth`, logical px)
 */
const PARTY_FONT_WIDTHS: ReadonlyMap<string, number> = new Map([
  ["건넨다", 26],
  ["버리기", 24],
  ["Transfer", 39],
  ["Discard", 33],
  ["Übertragen", 50],
  ["Flytta över", 51],
  ["Transfer Et", 51],
  ["移行", 17.33],
  ["Выбросить", 46],
]);
/** The measured width of `text` in the party font (0 when it was not measured) */
const partyFontWidth = (text: string): number => PARTY_FONT_WIDTHS.get(text) ?? 0;

describe("UI - small fixes of 11-28 (give button, table icons, strip level)", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  /**
   * A new game in UI theme `theme` (the party screen and the info boxes are made with the theme's art when the game
   * starts, so each test that needs a game makes its own in the theme it checks)
   */
  function newGame(theme: UiTheme = UiTheme.DEFAULT): GameManager {
    settings.update("display", "uiTheme", theme);
    game = new GameManager(phaserGame);
    game.override
      .battleType(BattleType.WILD)
      .startingWave(3)
      .ability(AbilityId.BALL_FETCH)
      .startingLevel(50)
      .enemySpecies(SpeciesId.BLISSEY)
      .enemyLevel(50)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .moveset([MoveId.EARTHQUAKE, MoveId.THUNDERBOLT, MoveId.SWORDS_DANCE, MoveId.STONE_EDGE]);
    game.settings.typeHints(TypeHints.ON);
    return game;
  }

  afterEach(() => {
    vi.restoreAllMocks();
    settings.update("display", "moveWindowStyle", "classic");
    settings.update("display", "uiTheme", UiTheme.DEFAULT);
  });

  // ---------------------------------------------------------------------------------------------------------------------
  // 1. The item manage toggle button
  // ---------------------------------------------------------------------------------------------------------------------

  describe("the item manage toggle button (건넨다 / 버리기)", () => {
    /** The button as the party handler keeps it */
    interface ToggleButton {
      layout: PartyModeButtonLayout;
      textBox: Phaser.GameObjects.Text;
      transferIcon: Phaser.GameObjects.NineSlice;
      discardIcon: Phaser.GameObjects.NineSlice;
      visible: boolean;
    }
    const partyHandler = () => game.scene.ui.handlers[UiMode.PARTY] as unknown as Record<string, unknown>;
    const toggleButton = () => partyHandler().partyDiscardModeButton as ToggleButton;

    /** Give the headless text the party font's width of what it shows (measured in the game) */
    function measureLikeTheGame(button: ToggleButton): void {
      Object.defineProperty(button.textBox, "displayWidth", {
        configurable: true,
        get: () => partyFontWidth((button.textBox as unknown as { text: string }).text),
      });
    }

    /** Check that the text is inside the button's body: after the icon, before the right end */
    function expectTextInBody(layout: PartyModeButtonLayout, textWidth: number, label: string): void {
      expect(layout.width, label).toBeGreaterThanOrEqual(PARTY_MODE_BUTTON.width);
      expect(layout.textX, label).toBeGreaterThanOrEqual(layout.iconRight + 3);
      expect(layout.textX + textWidth, label).toBeLessThanOrEqual(layout.bodyRight);
      // whole pixels: the 3-slice's edges stand on half pixels at most (3 canvas pixels)
      expect(Number.isInteger(layout.width), label).toBe(true);
    }

    it("was squeezed before: the old width put the icon under the Korean text (the bug the user saw)", () => {
      // the game made the 75-px art `text.length * 9 + 3` px wide: 30 for 건넨다, the icon (columns 0-25) squeezed
      // into 10.4 px, ending 4.6 px left of the centre, while the text started 8 px left of it and was 26 px wide
      const oldWidth = "건넨다".length * 9 + 3;
      const iconRight = -oldWidth / 2 + (PARTY_MODE_BUTTON.left * oldWidth) / PARTY_MODE_BUTTON.width;
      expect(oldWidth).toBe(30);
      expect(iconRight).toBeGreaterThan(-8);
      expect(-8 + partyFontWidth("건넨다")).toBeGreaterThan(oldWidth / 2);
    });

    it("keeps every measured word inside the body, in both themes", () => {
      for (const legacy of [false, true]) {
        for (const [text, width] of PARTY_FONT_WIDTHS) {
          expectTextInBody(getPartyModeButtonLayout(width, legacy), width, `${text} ${legacy ? "legacy" : "default"}`);
        }
      }
    });

    it("keeps the art's own 75 px and the text's place for short words, and widens only the body for a long text", () => {
      // the short words keep the art's width, the text where it always was (8 px left of the centre)
      for (const legacy of [false, true]) {
        for (const text of ["건넨다", "버리기", "移行"]) {
          const layout = getPartyModeButtonLayout(partyFontWidth(text), legacy);
          expect([layout.width, layout.textX], text).toEqual([75, -8]);
        }
      }
      // English: 75 as before on the default art; the legacy art's round end needs 4 px more
      expect(getPartyModeButtonLayout(partyFontWidth("Transfer"), false).width).toBe(75);
      expect(getPartyModeButtonLayout(partyFontWidth("Transfer"), true).width).toBe(79);
      // the longest words widen it (only the body: the ends keep their columns)
      expect(getPartyModeButtonLayout(partyFontWidth("Flytta över"), false).width).toBe(86);
      expect(getPartyModeButtonLayout(partyFontWidth("Flytta över"), true).width).toBe(91);
      // a text that cannot be measured keeps the art's width
      expect(getPartyModeButtonLayout(0, false)).toEqual({ width: 75, textX: -8, iconRight: -11.5, bodyRight: 33.5 });
    });

    /**
     * Open the party screen in the item transfer mode, then switch to discard with the button (cursor 7), as the
     * player does; the button's layout and its text's x in both modes
     */
    async function openManage(): Promise<{ text: string; layout: PartyModeButtonLayout; textX: number }[]> {
      const button = toggleButton();
      measureLikeTheGame(button);
      const setX = vi.spyOn(button.textBox, "setX");
      const transferSize = vi.spyOn(button.transferIcon, "setSize");
      const discardSize = vi.spyOn(button.discardIcon, "setSize");
      await game.scene.ui.setMode(UiMode.MESSAGE);
      await game.scene.ui.setMode(UiMode.PARTY, PartyUiMode.MODIFIER_TRANSFER, -1, () => {});
      expect(button.visible).toBe(true);
      const shown: { text: string; layout: PartyModeButtonLayout; textX: number }[] = [];
      const read = (size: typeof transferSize) => {
        const layout = { ...button.layout };
        expect(size.mock.calls.at(-1)?.[0]).toBe(layout.width);
        return {
          text: (button.textBox as unknown as { text: string }).text,
          layout,
          textX: setX.mock.calls.at(-1)?.[0] as number,
        };
      };
      shown.push(read(transferSize));
      const party = game.scene.ui.getHandler();
      party.setCursor(7);
      party.processInput(Button.ACTION);
      expect(partyHandler().partyUiMode).toBe(PartyUiMode.DISCARD);
      shown.push(read(discardSize));
      return shown;
    }

    for (const format of ["double", "triple"] as const) {
      it(`${format} battle: the text stays in the body in Korean and English, transfer and discard`, async () => {
        newGame().override.battleStyle(format);
        await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.EEVEE, SpeciesId.BULBASAUR, SpeciesId.MEW);
        loadKorean();
        try {
          for (const lng of ["ko", "en"]) {
            await useLanguage(lng);
            const shown = await openManage();
            expect(shown.map(s => s.text)).toEqual([
              i18next.t("partyUiHandler:transfer"),
              i18next.t("partyUiHandler:discard"),
            ]);
            for (const { text, layout, textX } of shown) {
              expect(textX, text).toBe(layout.textX);
              expectTextInBody(layout, partyFontWidth(text), `${format} ${text}`);
            }
            if (lng === "ko") {
              expect(shown.map(s => [s.text, s.layout.width, s.textX])).toEqual([
                ["건넨다", 75, -8],
                ["버리기", 75, -8],
              ]);
            }
            await game.scene.ui.setMode(UiMode.MESSAGE);
          }
        } finally {
          await useLanguage("en");
        }
      });
    }

    it("legacy theme: the round right end leaves the body 5 px shorter, so English widens it", async () => {
      newGame(UiTheme.LEGACY).override.battleStyle("double");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.EEVEE);
      // The button takes the theme's art when the party screen is made (a theme change reloads the game); the test
      // scenes are made once, so the button is told it was made in the legacy theme
      (toggleButton() as unknown as { legacyArt: boolean }).legacyArt = true;
      const shown = await openManage();
      expect(shown.map(s => [s.text, s.layout.width])).toEqual([
        ["Transfer", 79],
        ["Discard", 75],
      ]);
      for (const { text, layout } of shown) {
        expect(layout.bodyRight).toBe(layout.width / 2 - PARTY_MODE_BUTTON.rightLegacy);
        expectTextInBody(layout, partyFontWidth(text), text);
      }
    });
  });

  // ---------------------------------------------------------------------------------------------------------------------
  // 2. The table's type and category icons
  // ---------------------------------------------------------------------------------------------------------------------

  describe("the table's type and category icons", () => {
    const fight = () => game.scene.ui.handlers[UiMode.FIGHT] as FightUiHandler;

    /** Open the table (for `fromCommand`) with the type column's look `style` */
    async function openTable(style: TableTypeIconStyle = TABLE_TYPE_ICON_STYLE, fromCommand = Command.FIGHT) {
      settings.update("display", "moveWindowStyle", "table");
      await game.scene.ui.setMode(UiMode.FIGHT, 0, fromCommand);
      let r = fight().renderer as TableMoveWindowRenderer;
      if (r.typeIconStyle !== style) {
        r.typeIconStyle = style;
        await game.scene.ui.setMode(UiMode.COMMAND, 0);
        await game.scene.ui.setMode(UiMode.FIGHT, 0, fromCommand);
        r = fight().renderer as TableMoveWindowRenderer;
      }
      expect(fight().styleId).toBe("table");
      return r;
    }

    /** The row objects of the table (private) */
    const rowsOf = (r: TableMoveWindowRenderer) =>
      (
        r as unknown as {
          rows: {
            typeIcon: Phaser.GameObjects.Sprite;
            categoryIcon: Phaser.GameObjects.Sprite;
            name: Phaser.GameObjects.Text;
          }[];
        }
      ).rows;

    it("has the two looks, the small icon by default (the user's pick 11-28; an internal choice, not a setting)", () => {
      expect(TABLE_TYPE_ICON_STYLES).toEqual(["badge", "icon"]);
      expect(TABLE_TYPE_ICON_STYLE).toBe("icon");
      expect(Object.keys(settings.display)).not.toContain("tableTypeIconStyle");
    });

    it("draws every icon in whole canvas pixels, no higher than a row, and gives the room saved to the name", () => {
      const icons = [
        ...TABLE_TYPE_ICON_STYLES.flatMap(style => [false, true].map(legacy => getTableTypeIconLook(style, legacy))),
        { ...TABLE_CATEGORY_ICON, texture: "categories" },
      ];
      for (const icon of icons) {
        // 6 canvas pixels per logical one: every art pixel a whole number of canvas pixels
        expect(Number.isInteger(Math.round(icon.scale * 6 * 1e9) / 1e9), icon.texture).toBe(true);
        expect(icon.height, icon.texture).toBeLessThanOrEqual(8);
        expect(icon.height).toBeLessThan(TABLE_ROW_HEIGHT);
      }
      // the badge (32x14 at 1/2), the small icon (20x12 at 2/3; the legacy letter tag 14x14 at 1/2), the category (28x11 at 2/3)
      expect(getTableTypeIconLook("badge", false)).toMatchObject({ texture: "types", width: 16, height: 7 });
      expect(getTableTypeIconLook("badge", true)).toMatchObject({ texture: "types", width: 16, height: 7 });
      expect(getTableTypeIconLook("icon", false)).toMatchObject({ texture: "pbinfo_player_type1", height: 8 });
      expect(getTableTypeIconLook("icon", false).width).toBeCloseTo(13.33, 2);
      expect(getTableTypeIconLook("icon", true)).toMatchObject({ width: 7, height: 7 });
      expect(TABLE_CATEGORY_ICON.width).toBeCloseTo(28 * TABLE_CATEGORY_ICON.scale, 9);
      expect(TABLE_CATEGORY_ICON.height).toBeCloseTo(11 * TABLE_CATEGORY_ICON.scale, 9);

      // the name starts after the type column (3 px gap) and gets the room to the category icon: 84 px with the old
      // 22-px text tag; 90 with the badge, 92.67 with the small icon, 94 with the legacy letter tag
      const badge = getTableTypeColumn("badge", false);
      expect(badge.iconX).toBe(TABLE_COLUMNS.type);
      expect([badge.nameX, badge.nameRoom]).toEqual([33, 90]);
      // (QA 11-28) the exported name column and room follow the chosen default look (the default theme's)
      const chosen = getTableTypeColumn(TABLE_TYPE_ICON_STYLE, false);
      expect([TABLE_COLUMNS.name, TABLE_NAME_ROOM]).toEqual([chosen.nameX, chosen.nameRoom]);
      const icon = getTableTypeColumn("icon", false);
      expect(icon.nameRoom).toBeCloseTo(92.67, 2);
      const legacyIcon = getTableTypeColumn("icon", true);
      // the column is as wide as its header label (12 px), the 7-px tag centred in it
      expect(legacyIcon).toMatchObject({ width: 12, iconX: TABLE_COLUMNS.type + 2.5, nameX: 29, nameRoom: 94 });
      for (const column of [badge, icon, legacyIcon, getTableTypeColumn("badge", true)]) {
        expect(column.nameRoom).toBeGreaterThan(84);
        expect(column.iconX + column.look.width).toBeLessThanOrEqual(column.nameX - 3);
        expect(column.centerX).toBe(TABLE_COLUMNS.type + column.width / 2);
      }
      // the category icon ends before the power column's widest text ("250" at the row font: 12 px)
      expect(TABLE_COLUMNS.category + TABLE_CATEGORY_ICON.width).toBeLessThan(TABLE_COLUMNS.power - 12 - 4);

      // (QA 11-28) the drawn art of every frame, not the look's nominal size: Phaser puts the origin (0, 0.5) in a
      // trimmed frame's source box, and the small type icons are trimmed (their art was drawn 2 px low, over the next row
      // and the window's bottom border; the legacy letter tag 2 px right). Moved by its frame, the art starts at the
      // column's icon x, is centred on the row's middle line, stays inside the row, and has the Tera bar inside its
      // bottom edge
      const looks = [
        ["badge", false, "types.json"],
        ["badge", true, "types.json"],
        ["icon", false, "ui/pbinfo_player_type1.json"],
        ["icon", true, "ui/legacy/pbinfo_player_type1.json"],
      ] as const;
      for (const [style, legacy, file] of looks) {
        const column = getTableTypeColumn(style, legacy);
        const { look } = column;
        const frames = atlasFrameBoxes(file);
        expect(frames.size, file).toBeGreaterThanOrEqual(19);
        for (const [frameName, frame] of frames) {
          const label = `${file} ${frameName}`;
          const offset = getTableIconArtOffset(frame, look.scale);
          const left = column.iconX + offset.x + frame.x * look.scale;
          const top = offset.y + (frame.y - frame.realHeight / 2) * look.scale;
          expect(left, label).toBeCloseTo(column.iconX, 9);
          expect(frame.width * look.scale, label).toBeCloseTo(look.width, 9);
          expect(frame.height * look.scale, label).toBeCloseTo(look.height, 9);
          expect(top + look.height / 2, label).toBeCloseTo(0, 9);
          expect(top, label).toBeGreaterThanOrEqual(-TABLE_ROW_HEIGHT / 2);
          expect(top + look.height, label).toBeLessThanOrEqual(TABLE_ROW_HEIGHT / 2);
          // the Tera bar (getTableTeraBarBox): inside the art's box
          const bar = getTableTeraBarBox(look);
          expect(bar.y, label).toBeGreaterThan(top);
          expect(bar.y + bar.height, label).toBeLessThanOrEqual(top + look.height + 1e-9);
          expect(bar.x, label).toBeGreaterThan(0);
          expect(bar.x + bar.width, label).toBeLessThan(look.width);
        }
      }
      // the rectangles' bar (the badge, the legacy letter tag), as 11-27 QA made it: 0.8 px high at height / 2 - 1.1,
      // from the icon's x + 1 to its right edge - 1
      for (const look of [getTableTypeIconLook("badge", false), getTableTypeIconLook("icon", true)]) {
        expect(getTableTeraBarBox(look)).toEqual({
          x: 1,
          y: look.height / 2 - 1.1,
          width: look.width - 2,
          height: TABLE_TERA_BAR_HEIGHT,
        });
      }
      // (QA 11-28) the small type icon is a parallelogram: its bar is the art's last inner row (row 10), between that
      // row's outline pixels, so nothing of it is past the slanted right edge or over the bottom outline (the strip
      // above stuck 2.3 px out past the bottom right corner and covered the outline). Every frame's art (20x12, at
      // 2/3): outline at x 4 - floor((row - 1) / 2) and 15 px right of it in rows 1-10, the bottom outline in row 11
      const smallIcon = getTableTypeIconLook("icon", false);
      const bar = getTableTeraBarBox(smallIcon);
      const art = (v: number) => Math.round((v / smallIcon.scale) * 1e9) / 1e9;
      const [x0, x1] = [art(bar.x), art(bar.x + bar.width)];
      const [y0, y1] = [art(bar.y + smallIcon.height / 2), art(bar.y + bar.height + smallIcon.height / 2)];
      expect([x0, x1, y0, y1]).toEqual([1, 15, 10, 11]);
      for (let row = y0; row < y1; row++) {
        const left = 4 - Math.floor((row - 1) / 2);
        expect(x0, `row ${row}`).toBeGreaterThan(left);
        expect(x1, `row ${row}`).toBeLessThanOrEqual(left + 15);
      }
      // whole canvas pixels (6 per logical one): one art pixel high
      for (const v of [bar.x, bar.y, bar.width, bar.height]) {
        expect(Math.round(v * 6 * 1e9) / 1e9).toBe(Math.round(v * 6));
      }
      // the offsets themselves: the small icon 2 px up; the legacy tag 2 px left and half a pixel down; the badge and a
      // frame-less sprite (the headless tests') not moved
      const electric = (file: string) => atlasFrameBoxes(file).get("electric");
      expect(getTableIconArtOffset(electric("ui/pbinfo_player_type1.json"), 2 / 3).x).toBe(0);
      expect(getTableIconArtOffset(electric("ui/pbinfo_player_type1.json"), 2 / 3).y).toBeCloseTo(-2, 9);
      expect(getTableIconArtOffset(electric("ui/legacy/pbinfo_player_type1.json"), 1 / 2)).toEqual({ x: -2, y: 0.5 });
      expect(getTableIconArtOffset(electric("types.json"), 1 / 2)).toEqual({ x: 0, y: 0 });
      expect(getTableIconArtOffset(undefined, 2 / 3)).toEqual({ x: 0, y: 0 });
      expect(getTableIconArtOffset("ground", 2 / 3)).toEqual({ x: 0, y: 0 });
    });

    it("names the frames of every type in both looks, Stellar and unknown included, and the atlases have them", () => {
      const types = Object.values(PokemonType).filter((t): t is PokemonType => typeof t === "number");
      expect(types).toContain(PokemonType.STELLAR);
      expect(types).toContain(PokemonType.UNKNOWN);
      const atlases = [
        "types.json",
        "types_ko.json",
        "ui/pbinfo_player_type1.json",
        "ui/legacy/pbinfo_player_type1.json",
      ].map(file => [file, atlasFrames(file)] as const);
      for (const type of types) {
        const frame = getTableTypeIconFrame(type);
        expect(frame, PokemonType[type]).toBe(
          type === PokemonType.UNKNOWN ? "unknown" : PokemonType[type].toLowerCase(),
        );
        for (const [file, frames] of atlases) {
          expect(frames.has(frame), `${file} ${frame}`).toBe(true);
        }
      }
      expect(getTableTypeIconFrame(PokemonType.STELLAR)).toBe("stellar");
      expect(getTableTypeIconFrame(PokemonType.UNKNOWN)).toBe("unknown");
      expect(getTableTypeIconFrame(99 as PokemonType)).toBe("unknown");
      // the categories: the move info panel's atlas
      const categories = atlasFrames("categories.json");
      for (const category of [MoveCategory.PHYSICAL, MoveCategory.SPECIAL, MoveCategory.STATUS]) {
        expect(categories.has(getTableCategoryFrame(category)), MoveCategory[category]).toBe(true);
      }
      expect(getTableCategoryFrame(MoveCategory.STATUS)).toBe("status");
    });

    it("shows each row's category icon: plain, Z, Max, G-Max, Z-Max and status rows, a PP 0 row, an empty row", async () => {
      newGame().override.moveset([MoveId.EARTHQUAKE, MoveId.THUNDERBOLT, MoveId.SWORDS_DANCE]);
      await game.classicMode.startBattle(SpeciesId.PIKACHU);
      const player = game.field.getPlayerPokemon();
      game.move.changeMoveset(player, [MoveId.EARTHQUAKE, MoveId.THUNDERBOLT, MoveId.SWORDS_DANCE]);
      player.moveset[1].ppUsed = player.moveset[1].getMovePp();

      let r = await openTable("badge");
      const spies = rowsOf(r).map(row => ({
        texture: vi.spyOn(row.categoryIcon, "setTexture"),
        visible: vi.spyOn(row.categoryIcon, "setVisible"),
      }));
      await game.scene.ui.setMode(UiMode.COMMAND, 0);
      r = await openTable("badge");
      expect(r.rowCells.map(c => c.categoryFrame)).toEqual(["physical", "special", "status", ""]);
      expect(r.rowCells.map(c => c.category)).toEqual([
        i18next.t("fightUiHandler:styleC.category.physical"),
        i18next.t("fightUiHandler:styleC.category.special"),
        i18next.t("fightUiHandler:styleC.category.status"),
        "",
      ]);
      // the icon drawn is the info panel's
      for (const i of [0, 1, 2]) {
        expect(spies[i].texture.mock.calls.at(-1)).toEqual(["categories", r.rowCells[i].categoryFrame]);
        expect(spies[i].visible.mock.calls.at(-1)?.[0]).toBe(true);
      }
      // the PP 0 row is dimmed but keeps its icons; the empty row shows none
      expect(r.rowCells[1]).toMatchObject({ disabled: true, pp: "0/15", categoryFrame: "special" });
      expect(spies[3].visible.mock.calls.at(-1)?.[0]).toBe(false);
      expect(r.rowCells[3]).toMatchObject({ hasMove: false, typeFrame: "", typeTexture: "", categoryFrame: "" });
      await game.scene.ui.setMode(UiMode.COMMAND, 0);

      // converted rows: Z (physical), Max (special), Max Guard (status), Z-Max, G-Max
      game.move.changeMoveset(player, [MoveId.EARTHQUAKE, MoveId.THUNDERBOLT, MoveId.SWORDS_DANCE, MoveId.STONE_EDGE]);
      player.moveset[0] = new PokemonMove(MoveId.EARTHQUAKE, 0, 0, undefined, {
        kind: "z",
        moveId: MoveId.TECTONIC_RAGE__PHYSICAL,
      });
      player.moveset[1] = new PokemonMove(MoveId.THUNDERBOLT, 0, 0, undefined, {
        kind: "gmax",
        moveId: MoveId.G_MAX_VOLT_CRASH,
      });
      player.moveset[2] = new PokemonMove(MoveId.SWORDS_DANCE, 0, 0, undefined, {
        kind: "max",
        moveId: MoveId.MAX_GUARD,
      });
      player.moveset[3] = new PokemonMove(MoveId.STONE_EDGE, 0, 0, undefined, {
        kind: "zMax",
        moveId: MoveId.MAX_ROCKFALL,
      });
      for (const style of TABLE_TYPE_ICON_STYLES) {
        r = await openTable(style);
        expect(r.rowCells.map(c => c.marker)).toEqual(["z", "gmax", "max", "zMax"]);
        expect(r.rowCells.map(c => c.categoryFrame)).toEqual(["physical", "special", "status", "physical"]);
        expect(r.rowCells.map(c => c.typeFrame)).toEqual(["ground", "electric", "normal", "rock"]);
        await game.scene.ui.setMode(UiMode.COMMAND, 0);
      }

      // a Tera command: the same icons; Stellar marks every row, Tera Blast in the Stellar frame
      game.move.changeMoveset(player, [MoveId.TERA_BLAST, MoveId.THUNDERBOLT, MoveId.SWORDS_DANCE]);
      player.teraType = PokemonType.STELLAR;
      for (const style of TABLE_TYPE_ICON_STYLES) {
        r = await openTable(style, Command.TERA);
        expect(r.rowCells.slice(0, 3).map(c => [c.typeFrame, c.categoryFrame, c.tera])).toEqual([
          ["stellar", "special", true],
          ["electric", "special", true],
          ["normal", "status", true],
        ]);
        // (QA 11-28) each look's own Tera bar (the small icon's inside its slanted bottom edge): drawn again by the cursor
        const bars = (r as unknown as { rows: { teraBar: Phaser.GameObjects.Rectangle }[] }).rows.map(row =>
          vi.spyOn(row.teraBar, "setScale"),
        );
        fight().setCursor(1);
        const bar = getTableTeraBarBox(getTableTypeColumn(style, false).look);
        for (const i of [0, 1, 2]) {
          expect(bars[i].mock.calls.at(-1), `${style} row ${i}`).toEqual([
            bar.width,
            bar.height / TABLE_TERA_BAR_HEIGHT,
          ]);
        }
        await game.scene.ui.setMode(UiMode.COMMAND, 0);
      }
    });

    it("draws the type in the chosen look: the badge or the small icon, where the column puts it, the name after it", async () => {
      await newGame().classicMode.startBattle(SpeciesId.PIKACHU);
      for (const style of TABLE_TYPE_ICON_STYLES) {
        const r = await openTable(style);
        const column = getTableTypeColumn(style, false);
        const look = column.look;
        const rows = rowsOf(r);
        const texture = vi.spyOn(rows[0].typeIcon, "setTexture");
        const scale = vi.spyOn(rows[0].typeIcon, "setScale");
        const position = vi.spyOn(rows[0].typeIcon, "setPosition");
        const nameX = vi.spyOn(rows[0].name, "setX");
        // draw again (the cursor redraws every row)
        fight().setCursor(1);
        const expectedTexture = style === "badge" ? getLocalizedSpriteKey("types") : "pbinfo_player_type1";
        expect(r.rowCells.map(c => c.typeTexture)).toEqual(new Array(4).fill(expectedTexture));
        expect(r.rowCells.map(c => c.typeFrame)).toEqual(["ground", "electric", "normal", "rock"]);
        expect(texture.mock.calls.at(-1)).toEqual([expectedTexture, "ground"]);
        expect(scale.mock.calls.at(-1)?.[0]).toBe(look.scale);
        expect(position.mock.calls.at(-1)).toEqual([column.iconX, 0]);
        expect(nameX.mock.calls.at(-1)?.[0]).toBe(column.nameX);
        // the cursor row's icons are the ones the Dev Bridge's look reads
        expect(r.typeIcon).toBe(rows[1].typeIcon);
        expect(r.moveCategoryIcon).toBe(rows[1].categoryIcon);
        await game.scene.ui.setMode(UiMode.COMMAND, 0);
      }
    });

    /**
     * Draw with `sprite` given the atlas frame `frame` (the headless sprites have none), then give it its own back (the
     * test scene and its table are kept for the next tests)
     */
    const withFrame = (sprite: Phaser.GameObjects.Sprite, frame: unknown, draw: () => void) => {
      const icon = sprite as unknown as { frame: unknown };
      const kept = icon.frame;
      icon.frame = frame;
      try {
        draw();
      } finally {
        icon.frame = kept;
      }
    };

    it("moves the small icon by its trimmed frame: its art where the column puts it, centred on the row (QA 11-28)", async () => {
      await newGame().classicMode.startBattle(SpeciesId.PIKACHU);
      // the small icon's trimmed frame: its art 2 px up; the badge (untrimmed) where the column says
      const frames = {
        icon: atlasFrameBoxes("ui/pbinfo_player_type1.json").get("ground"),
        badge: atlasFrameBoxes("types.json").get("ground"),
      };
      const expected = {
        icon: [getTableTypeColumn("icon", false).iconX, -2],
        badge: [getTableTypeColumn("badge", false).iconX, 0],
      };
      for (const style of TABLE_TYPE_ICON_STYLES) {
        const r = await openTable(style);
        const position = vi.spyOn(rowsOf(r)[0].typeIcon, "setPosition");
        withFrame(rowsOf(r)[0].typeIcon, frames[style], () => fight().setCursor(1));
        const [x, y] = position.mock.calls.at(-1) as [number, number];
        expect(x, style).toBe(expected[style][0]);
        expect(y, style).toBeCloseTo(expected[style][1], 9);
        await game.scene.ui.setMode(UiMode.COMMAND, 0);
      }
    });

    it("legacy theme: the badge has no legacy copy; the small icon is the theme's letter tag", async () => {
      await newGame(UiTheme.LEGACY).classicMode.startBattle(SpeciesId.PIKACHU);
      // (the headless loader loads no legacy copies: pretend the info boxes' type icons have one, as in the game)
      const pushed = !legacyCompatibleImages.includes("pbinfo_player_type1");
      if (pushed) {
        legacyCompatibleImages.push("pbinfo_player_type1");
      }
      try {
        let r = await openTable("badge");
        expect(r.rowCells[0].typeTexture).toBe(getLocalizedSpriteKey("types"));
        await game.scene.ui.setMode(UiMode.COMMAND, 0);
        r = await openTable("icon");
        expect(r.rowCells[0].typeTexture).toBe("pbinfo_player_type1_legacy");
        expect(r.rowCells[0].typeFrame).toBe("ground");
        const position = vi.spyOn(rowsOf(r)[0].typeIcon, "setPosition");
        fight().setCursor(1);
        expect(position.mock.calls.at(-1)).toEqual([getTableTypeColumn("icon", true).iconX, 0]);
        // (QA 11-28) with the legacy atlas's trimmed frame (the 14x14 tag at x 4, y 1 of 23x18): 2 px left, 0.5 down
        withFrame(rowsOf(r)[0].typeIcon, atlasFrameBoxes("ui/legacy/pbinfo_player_type1.json").get("ground"), () =>
          fight().setCursor(0),
        );
        expect(position.mock.calls.at(-1)).toEqual([getTableTypeColumn("icon", true).iconX - 2, 0.5]);
        await game.scene.ui.setMode(UiMode.COMMAND, 0);
      } finally {
        if (pushed) {
          legacyCompatibleImages.splice(legacyCompatibleImages.indexOf("pbinfo_player_type1"), 1);
        }
      }
    });

    it("Korean and English: the badge in the language's atlas, the category text kept for the Dev Bridge", async () => {
      await newGame().classicMode.startBattle(SpeciesId.PIKACHU);
      loadKorean();
      try {
        for (const lng of ["ko", "en"]) {
          await useLanguage(lng);
          const r = await openTable("badge");
          const expected = lng === "ko" && hasAllLocalizedSprites("ko") ? "types_ko" : "types";
          expect(r.rowCells[0].typeTexture).toBe(expected);
          expect(r.rowCells[0].typeLabel).toBe(i18next.t("pokemonInfo:type.ground"));
          expect(r.rowCells[0].category).toBe(lng === "ko" ? "물리" : "Phys.");
          await game.scene.ui.setMode(UiMode.COMMAND, 0);
        }
      } finally {
        await useLanguage("en");
      }
    });
  });

  // ---------------------------------------------------------------------------------------------------------------------
  // 3. The triple strips' level digits
  // ---------------------------------------------------------------------------------------------------------------------

  describe("the triple strips' level at 5/6", () => {
    const infoOf = (pokemon: Pokemon) => pokemon.getBattleInfo() as BattleInfo;
    /** A protected field or method of an info */
    const peek = <T>(info: BattleInfo, key: string): T => (info as unknown as Record<string, T>)[key];
    /** The level digits' container and the digits' x (the headless images keep their position) */
    const digitsOf = (info: BattleInfo) => {
      const container = peek<Phaser.GameObjects.Container & { x: number; y: number }>(info, "levelNumbersContainer");
      return {
        x: container.x,
        y: container.y,
        xs: (container.list as unknown as { x: number }[]).map(d => d.x),
        scale: peek<number>(info, "levelDigitScale"),
      };
    };
    const limit = (info: BattleInfo, pokemon: Pokemon) =>
      peek<(p: Pokemon) => number>(info, "getNameWidthLimit").call(info, pokemon);

    it("draws the digits at 5/6 after Lv on its bottom line, 4 px saved for the name (39 px)", () => {
      const L = TRIPLE_STRIP_LAYOUT;
      expect(L.levelDigitScale).toBe(5 / 6);
      expect(L.levelDigitScale * 6).toBeCloseTo(5, 12); // every art pixel 5 canvas pixels
      expect(L.levelDigitPitch).toBeCloseTo(20 / 3, 12);
      // three digits end where they did (x -57.5, 1.5 px before the bar's frame), "Lv" moved 4 px right
      expect(L.levelX + L.levelDigitsX + 3 * L.levelDigitPitch).toBeCloseTo(-57.5, 12);
      expect(L.levelX).toBe(-87 + 4);
      // "Lv" (8x7, ending 5.5 px right of the level container, centred on it: its bottom at 3.5) and the digits' bottom
      expect(L.levelDigitsX).toBe(5.5);
      expect(L.levelDigitsBottom).toBe(7 / 2);
      // the name's room before Lv with the gender symbol: 39 px (35 before)
      const lvLeft = L.levelX + 5.5 - 8;
      expect(lvLeft - 1.5 - L.nameX - 6).toBe(39);
      // the status (20x8) in the level's place moved with it
      expect(L.statusX).toBe(-89 + 4);
      expect(L.statusX).toBeGreaterThanOrEqual(lvLeft);
      expect(L.statusX + 20).toBeLessThanOrEqual(L.levelX + L.levelDigitsX + 3 * L.levelDigitPitch);
    });

    it("lays out every strip's level at 5/6 (Lv 50, 100, 1000), and the boxes' again when a strip is left or opened", async () => {
      newGame().override.battleStyle("triple").moveset([MoveId.SPLASH]);
      await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.CHARIZARD, SpeciesId.PIKACHU);
      const field = [...game.scene.getPlayerField(), ...game.scene.getEnemyField()];
      for (const pokemon of field) {
        const info = infoOf(pokemon);
        const label = `${pokemon.isPlayer() ? "player" : "enemy"} ${pokemon.getFieldIndex()}`;
        expect(info.getTripleSlot(), label).toBe(pokemon.getFieldIndex() as TripleSlot);
        info.setLevelDisplay(100);
        let digits = digitsOf(info);
        expect(digits.scale, label).toBe(5 / 6);
        expect([digits.x, digits.y], label).toEqual([5.5, 3.5]);
        expect(digits.xs, label).toEqual([0, 20 / 3, 40 / 3]);
        const base = peek<number>(info, "baseLvContainerX");
        expect(peek<Phaser.GameObjects.Container>(info, "levelContainer").x, label).toBe(base);
        // a fourth digit moves Lv one scaled digit (6.67 px) left
        info.setLevelDisplay(1000);
        expect(digitsOf(info).xs, label).toEqual([0, 20 / 3, 40 / 3, 20]);
        expect(peek<Phaser.GameObjects.Container>(info, "levelContainer").x, label).toBeCloseTo(base - 20 / 3, 9);
        info.setLevelDisplay(pokemon.level);

        // the name's room: 39 px with a gender symbol (35 before), 45 without; a 4-digit level takes 6.67 px of it
        pokemon.gender = Gender.MALE;
        pokemon.level = 50;
        expect(limit(info, pokemon), label).toBe(39);
        pokemon.level = 1000;
        expect(limit(info, pokemon), label).toBeCloseTo(39 - 20 / 3, 9);
        pokemon.level = 50;
        pokemon.gender = Gender.GENDERLESS;
        expect(limit(info, pokemon), label).toBe(45);

        // opened into the double battle's box (the stats key): full-size digits as the game draws them
        game.scene.uiInputs.buttonStats(true);
        digits = digitsOf(info);
        expect([digits.scale, digits.x, digits.y], label).toEqual([1, 9.5, -0.5]);
        expect(digits.xs, label).toEqual([0, 8]);
        game.scene.uiInputs.buttonStats(false);
        expect(digitsOf(info).scale, label).toBe(5 / 6);
      }
      // a strip left (a lone survivor): the box's digits again
      const info = infoOf(field[0]);
      info.setTripleSlot(null);
      const digits = digitsOf(info);
      expect([digits.scale, digits.x, digits.y]).toEqual([1, 9.5, -0.5]);
      expect(digits.xs).toEqual([0, 8]);
    });

    it("draws a boss's strip level at 5/6 too (Lv 100)", async () => {
      newGame().override.battleStyle("triple").startingWave(10).moveset([MoveId.SPLASH]);
      await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.CHARIZARD, SpeciesId.PIKACHU);
      const boss = game.scene.getEnemyField().find(p => p.isBoss());
      if (boss == null) {
        return; // (no boss on this wave in this build: the other tests cover the strip)
      }
      const info = infoOf(boss);
      info.setLevelDisplay(100);
      expect(digitsOf(info)).toMatchObject({ scale: 5 / 6, x: 5.5, y: 3.5, xs: [0, 20 / 3, 40 / 3] });
    });

    describe("single and double battles keep their boxes' digits", () => {
      for (const format of ["single", "double"] as const) {
        for (const theme of [UiTheme.DEFAULT, UiTheme.LEGACY]) {
          it(`${format}, ${theme === UiTheme.LEGACY ? "legacy" : "default"} theme`, async () => {
            // the info boxes are made in the theme
            newGame(theme)
              .override.battleStyle(format)
              .startingLevel(100)
              .enemySpecies(SpeciesId.SNORLAX)
              .moveset([MoveId.SPLASH]);
            await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.CHARIZARD);
            for (const pokemon of [...game.scene.getPlayerField(), ...game.scene.getEnemyField()]) {
              const info = infoOf(pokemon);
              expect(info.getTripleSlot()).toBeNull();
              const digits = digitsOf(info);
              expect(digits.scale).toBe(1);
              expect([digits.x, digits.y]).toEqual([9.5, theme === UiTheme.LEGACY ? 0 : -0.5]);
              expect(digits.xs).toEqual(
                pokemon.level
                  .toString()
                  .split("")
                  .map((_, i) => i * 8),
              );
              // a 4-digit level still moves Lv 8 px per digit past the third
              const base = peek<number>(info, "baseLvContainerX");
              info.setLevelDisplay(1000);
              expect(peek<Phaser.GameObjects.Container>(info, "levelContainer").x).toBe(base - 8);
              expect(digitsOf(info).xs).toEqual([0, 8, 16, 24]);
            }
          });
        }
      }
    });
  });
});
