// Local fork (2026-11-27): move window style "표 목록" (candidate C of docs/새_이름_UI_후보_20261127.md 3-4; the
// standard look since 2.0.0, the user, 11-27: "C+D에 2.0.0 포켓로그:오버클럭"). One window with a header and 4 rows:
// type, name, category, power (in the
// row's style), accuracy, PP, style, the multiplier against each foe. Up / down choose the row, left / right change its
// 강공 / 중공 / 속공 (kept per slot for the turn), and the move is chosen in it without the style choice popping up.
// These tests open the table in single and double battles and check what each row shows (normal / Z / Max / Tera /
// disabled moves), that long names fit (the game font's widths), the foes' headers (two and three foes), the legacy
// theme, and the cursor and input behaviour.

import { settings } from "#app/global-settings-manager";
import { speciesDataRegistry } from "#app/global-species-data-registry";
import { allMoves } from "#data/data-lists";
import { AbilityId } from "#enums/ability-id";
import { BattlerIndex } from "#enums/battler-index";
import { BattlerTagType } from "#enums/battler-tag-type";
import { Button } from "#enums/buttons";
import { Command } from "#enums/command";
import { MoveId } from "#enums/move-id";
import { MoveStyle } from "#enums/move-style";
import { PokemonType } from "#enums/pokemon-type";
import { SpeciesId } from "#enums/species-id";
import { TextStyle } from "#enums/text-style";
import { TypeHints } from "#enums/type-hints";
import { UiMode } from "#enums/ui-mode";
import { UiTheme } from "#enums/ui-theme";
import { UiWindowStyle } from "#enums/ui-window-style";
import { PokemonMove } from "#moves/pokemon-move";
import { GameManager } from "#test/framework/game-manager";
import type { MockText } from "#test/mocks/mocks-container/mock-text";
import type { FightUiHandler } from "#ui/fight-ui-handler";
import {
  cycleTableMoveStyle,
  estimateTextWidth,
  fitTableFoeHeaders,
  fitTableText,
  getTableStyledPower,
  getTableTypeColumn,
  TABLE_COLUMNS,
  TABLE_EFFECTIVENESS_WIDTH,
  TABLE_FOE_HEADER_GAP,
  TABLE_FOE_HEADER_MIN_SQUEEZE,
  TABLE_MAX_FOE_COLUMNS,
  TABLE_NAME_ROOM,
  TABLE_ROW_FONT,
  TABLE_ROW_SMALL_FONT,
  TABLE_STYLE_WIDTH,
  TABLE_TYPE_ICON_STYLE,
  TABLE_WINDOW,
  tableEffectivenessColumnWidth,
  tableEffectivenessColumnX,
  tableRowCenterY,
} from "#ui/move-window/style-c/table-layout";
import { TableMoveWindowRenderer } from "#ui/move-window/style-c/table-move-window";
import { MOVE_WINDOW_STYLES } from "#ui/move-window/styles/index";
import type { OptionSelectUiHandler } from "#ui/option-select-ui-handler";
import { getTextColor } from "#ui/text";
import i18next from "i18next";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const koFiles = import.meta.glob("../../../locales/ko/**/*.json", { eager: true, import: "default" });

describe("UI - Move window: the table (표 목록, C)", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .ability(AbilityId.BALL_FETCH)
      .battleStyle("single")
      .startingLevel(50)
      .enemySpecies(SpeciesId.BLISSEY)
      .enemyLevel(50)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .moveset([MoveId.EARTHQUAKE, MoveId.DRAGON_CLAW, MoveId.SWORDS_DANCE, MoveId.QUICK_ATTACK]);
    game.settings.typeHints(TypeHints.ON);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    settings.update("display", "moveWindowStyle", "classic");
    settings.update("general", "moveStyleChoice", false);
  });

  const fight = () => game.scene.ui.handlers[UiMode.FIGHT] as FightUiHandler;

  /** Open the fight menu as the table (for `fromCommand`), as the command menu does */
  async function openC(fieldIndex = 0, fromCommand = Command.FIGHT) {
    settings.update("display", "moveWindowStyle", "table");
    await game.scene.ui.setMode(UiMode.FIGHT, fieldIndex, fromCommand);
    expect(game.scene.ui.mode).toBe(UiMode.FIGHT);
    const h = fight();
    expect(h.styleId).toBe("table");
    expect(h.renderer).toBeInstanceOf(TableMoveWindowRenderer);
    return { h, r: h.renderer as TableMoveWindowRenderer };
  }

  /** The plain cells of row `i` (never the views or Pokemon themselves: a deep match walks the whole scene) */
  const cells = (r: TableMoveWindowRenderer, i: number) => ({ ...r.rowCells[i] });

  describe("the table layout (the mockup 03_표목록)", () => {
    it("is registered as 'table'", () => {
      expect(MOVE_WINDOW_STYLES.table.id).toBe("table");
      expect(MOVE_WINDOW_STYLES.table.createRenderer()).toBeInstanceOf(TableMoveWindowRenderer);
    });

    it("fits every column into one 320 x 48 window", () => {
      expect(TABLE_WINDOW).toEqual({ x: 0, y: -48, width: 320, height: 48 });
      // rows inside the window, under the header
      expect(tableRowCenterY(0) - 4.2).toBeGreaterThan(TABLE_WINDOW.y + 10);
      expect(tableRowCenterY(3) + 4.2).toBeLessThanOrEqual(TABLE_WINDOW.y + TABLE_WINDOW.height - 2);
      // the columns in order, the last one inside the window's border
      const xs = Object.values(TABLE_COLUMNS);
      expect([...xs].sort((a, b) => a - b)).toEqual(xs);
      expect(TABLE_COLUMNS.style + TABLE_STYLE_WIDTH).toBeLessThan(TABLE_COLUMNS.effectiveness);
      expect(TABLE_COLUMNS.effectiveness + TABLE_EFFECTIVENESS_WIDTH).toBeLessThanOrEqual(TABLE_WINDOW.width - 8);
      // local fork (2026-11-28): 84 with the 22-px text tag; 90 with the type badge, 92.67 with the small type icon
      // (ui-small-fixes-1128); the room follows the chosen default look of the type column (QA 11-28: the user picked
      // the small icon)
      expect(TABLE_NAME_ROOM).toBe(getTableTypeColumn(TABLE_TYPE_ICON_STYLE, false).nameRoom);
      expect(getTableTypeColumn("badge", false).nameRoom).toBe(90);
    });

    it("measures texts with the game font's widths (Hangul 11, most Latin 6, narrow 2-5 at 96 px)", () => {
      expect(estimateTextWidth("가", 96)).toBe(11);
      expect(estimateTextWidth("A1/×", 96)).toBe(24);
      expect(estimateTextWidth("il.", 96)).toBe(7);
      expect(estimateTextWidth("섀도애로우즈스트라이크", 96)).toBe(121);
      expect(estimateTextWidth("섀도애로우즈스트라이크", 64)).toBeCloseTo(80.67, 1);
    });

    it("fits the longest names: the row font, then the small font, then a squeeze (never past the room)", () => {
      const fits = ["드래곤애로", "섀도애로우즈스트라이크", "하늘을태우는멸망의빛"].map(n =>
        fitTableText(n, TABLE_NAME_ROOM, [TABLE_ROW_FONT, TABLE_ROW_SMALL_FONT]),
      );
      for (const fit of fits) {
        expect(fit.width).toBeLessThanOrEqual(TABLE_NAME_ROOM);
        expect(fit.text.endsWith("…")).toBe(false);
      }
      // all three fit at the row font (the doc: "가장 긴 이름도 들어갑니다")
      expect(fits.map(f => [f.fontPx, f.scaleX])).toEqual([
        [TABLE_ROW_FONT, 1],
        [TABLE_ROW_FONT, 1],
        [TABLE_ROW_FONT, 1],
      ]);
      // with a Z tag (room - tag) 하늘을태우는멸망의빛 still fits
      const zRoom = TABLE_NAME_ROOM - (estimateTextWidth("Z", 48) + 3 + 2);
      expect(
        fitTableText("하늘을태우는멸망의빛", zRoom, [TABLE_ROW_FONT, TABLE_ROW_SMALL_FONT]).width,
      ).toBeLessThanOrEqual(zRoom);
      // English: the small font, then a squeeze
      const english = fitTableText("10,000,000 Volt Thunderbolt", TABLE_NAME_ROOM, [
        TABLE_ROW_FONT,
        TABLE_ROW_SMALL_FONT,
      ]);
      expect(english.fontPx).toBe(TABLE_ROW_SMALL_FONT);
      expect(english.width).toBeLessThanOrEqual(TABLE_NAME_ROOM);
      // a text no squeeze can fit is cut with "…"
      const cut = fitTableText("가나다라마바사아자차카타파하", 40, [TABLE_ROW_FONT]);
      expect(cut.text.endsWith("…")).toBe(true);
      expect(cut.width).toBeLessThanOrEqual(40);
    });

    it("cycles 강공 ◀ 중공 ▶ 속공 with wrap-around, and computes the styled power as the style choice does", () => {
      expect(cycleTableMoveStyle(MoveStyle.NORMAL, Button.RIGHT)).toBe(MoveStyle.AGILE);
      expect(cycleTableMoveStyle(MoveStyle.AGILE, Button.RIGHT)).toBe(MoveStyle.STRONG);
      expect(cycleTableMoveStyle(MoveStyle.NORMAL, Button.LEFT)).toBe(MoveStyle.STRONG);
      expect(cycleTableMoveStyle(MoveStyle.STRONG, Button.LEFT)).toBe(MoveStyle.AGILE);
      expect(cycleTableMoveStyle(MoveStyle.STRONG, Button.UP)).toBe(MoveStyle.STRONG);
      const claw = allMoves[MoveId.DRAGON_CLAW];
      const quick = allMoves[MoveId.QUICK_ATTACK];
      expect(getTableStyledPower(80, MoveStyle.STRONG, claw)).toBe(120);
      expect(getTableStyledPower(80, MoveStyle.AGILE, claw)).toBe(64);
      expect(getTableStyledPower(40, MoveStyle.STRONG, quick)).toBe(80); // a priority move: x2
      expect(getTableStyledPower(-1, MoveStyle.STRONG, claw)).toBe(-1);
    });

    it("splits the multiplier columns between the foes (one, two or three)", () => {
      expect(tableEffectivenessColumnWidth(1)).toBe(TABLE_EFFECTIVENESS_WIDTH);
      expect(tableEffectivenessColumnWidth(2)).toBe(TABLE_EFFECTIVENESS_WIDTH / 2);
      // a three-foe column still fits "0.25×" at the smallest font
      const width = tableEffectivenessColumnWidth(3);
      expect(fitTableText("0.25×", width - 1, [64, 56, 48]).width).toBeLessThanOrEqual(width - 1);
    });

    /** The room between two neighbouring headers (or cells) of `count` columns drawn centred with these widths */
    const gaps = (widths: readonly number[], count: number) =>
      widths
        .slice(1)
        .map(
          (w, i) =>
            tableEffectivenessColumnX(i + 1, count) - w / 2 - (tableEffectivenessColumnX(i, count) + widths[i] / 2),
        );

    it("(2.0.0) keeps at least 3 px between two foes' header names (해피너스1 | 해피너스2 had 1 px)", () => {
      expect(TABLE_FOE_HEADER_GAP).toBeGreaterThanOrEqual(2);
      const fits = fitTableFoeHeaders(["해피너스1", "해피너스2"]);
      expect(fits.map(f => f.text)).toEqual(["해피너스1", "해피너스2"]);
      for (const fit of fits) {
        expect(fit.width).toBeLessThanOrEqual(tableEffectivenessColumnWidth(2) - TABLE_FOE_HEADER_GAP);
        expect(fit.scaleX).toBeGreaterThanOrEqual(TABLE_FOE_HEADER_MIN_SQUEEZE);
      }
      for (const gap of gaps(
        fits.map(f => f.width),
        2,
      )) {
        expect(gap).toBeGreaterThanOrEqual(TABLE_FOE_HEADER_GAP - 0.01);
      }
      // one foe: the whole column less 1 px, as before
      expect(fitTableFoeHeaders(["해피너스"])[0]).toMatchObject({ text: "해피너스", scaleX: 1 });
      expect(fitTableFoeHeaders([])).toEqual([]);
    });

    it("(2.0.0) lays out three foes (a future triple battle): names fit, read apart, and the multipliers fit", () => {
      expect(TABLE_MAX_FOE_COLUMNS).toBe(3);
      const width = tableEffectivenessColumnWidth(3);
      const room = width - TABLE_FOE_HEADER_GAP;
      const check = (names: string[]) => {
        const fits = fitTableFoeHeaders(names);
        expect(fits).toHaveLength(3);
        // every header inside its column less the gap, never squeezed past the limit, and all three different
        for (const fit of fits) {
          expect(fit.width).toBeLessThanOrEqual(room + 0.01);
          expect(fit.scaleX).toBeGreaterThanOrEqual(TABLE_FOE_HEADER_MIN_SQUEEZE - 0.01);
          expect(fit.text.length).toBeGreaterThan(0);
        }
        expect(new Set(fits.map(f => f.text)).size).toBe(3);
        for (const gap of gaps(
          fits.map(f => f.width),
          3,
        )) {
          expect(gap).toBeGreaterThanOrEqual(TABLE_FOE_HEADER_GAP - 0.01);
        }
        return fits.map(f => f.text);
      };
      // three of one species (foeColumnNames numbers them): cut alike as "해피…", they keep their numbers
      expect(check(["해피너스1", "해피너스2", "해피너스3"])).toEqual(["해피1", "해피2", "해피3"]);
      expect(check(["Blissey1", "Blissey2", "Blissey3"]).map(t => t.at(-1))).toEqual(["1", "2", "3"]);
      // gender signs, too
      expect(check(["맛보돈♀", "맛보돈♂", "맛보돈3"]).map(t => t.at(-1))).toEqual(["♀", "♂", "3"]);
      // short names stay whole; long ones are cut with "…" (their starts differ)
      expect(check(["피카츄", "라이츄", "파이리"])).toEqual(["피카츄", "라이츄", "파이리"]);
      const long = check(["Crabominable", "Blacephalon", "Kangaskhan"]);
      expect(long.every(t => t.endsWith("…"))).toBe(true);
      // two names cut alike keep the end that tells them apart
      const [a, b] = check(["이상해씨", "이상해꽃", "꼬부기"]);
      expect([a.at(-1), b.at(-1)]).toEqual(["씨", "꽃"]);

      // the multiplier cells of three columns: every value fits its column (at the smallest font at worst) and two
      // neighbours never touch
      const values = ["0×", "0.25×", "0.5×", "1×", "2×", "4×", "-"];
      for (const left of values) {
        for (const right of values) {
          const drawn = [left, right, "0.25×"].map(v => fitTableText(v, width - 1, [64, 56, 48]));
          for (const cell of drawn) {
            expect(cell.width).toBeLessThanOrEqual(width - 1);
            expect(cell.scaleX).toBe(1);
          }
          for (const gap of gaps(
            drawn.map(c => c.width),
            3,
          )) {
            expect(gap).toBeGreaterThanOrEqual(2);
          }
        }
      }
      // the columns stay inside the window
      expect(tableEffectivenessColumnX(2, 3) + width / 2).toBeLessThanOrEqual(TABLE_WINDOW.width - 8);
    });
  });

  describe("in a single battle", () => {
    it("shows every move's type, name, category, power, accuracy, PP, style and multiplier; the foe's box stays off", async () => {
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const enemy = game.field.getEnemyPokemon();
      const flyout = vi.spyOn(enemy, "updateEffectiveness");
      const { h, r } = await openC();

      expect(r.showsFoeEffectivenessFlyout).toBe(false);
      expect(flyout.mock.calls.filter(c => c[0] !== undefined)).toHaveLength(0);
      expect(r.foeHeaders).toEqual([enemy.getNameToRender({ prependFormName: false })]);
      expect(r.teraHeader).toBe("");
      expect(r.rowCells).toHaveLength(4);

      expect(cells(r, 0)).toMatchObject({
        hasMove: true,
        typeFrame: "ground",
        typeLabel: i18next.t("pokemonInfo:type.ground"),
        name: allMoves[MoveId.EARTHQUAKE].name,
        category: i18next.t("fightUiHandler:styleC.category.physical"),
        power: "100",
        powerTone: "normal",
        accuracy: "100",
        pp: "10/10",
        ppStyle: TextStyle.MOVE_PP_FULL,
        style: "-", // the setting "기술 스타일 선택" is off in tests
        effectiveness: ["1×"],
        disabled: false,
        marker: undefined,
      });
      expect(cells(r, 1)).toMatchObject({ typeFrame: "dragon", power: "80", pp: "15/15" });
      // a status move: "---", and "-" for a foe it is not blocked by
      expect(cells(r, 2)).toMatchObject({
        typeFrame: "normal",
        category: i18next.t("fightUiHandler:styleC.category.status"),
        power: "---",
        accuracy: "---",
        style: "-",
        effectiveness: ["-"],
      });
      // the cursor row: the arrow cursor on row 0
      expect(r.cursorObj).not.toBeNull();
      expect(h.getCursor()).toBe(0);

      await game.scene.ui.setMode(UiMode.COMMAND, 0);
      expect(r.cursorObj).toBeNull();
      expect(r.rowCells).toHaveLength(0);
    });

    it("colours each multiplier with the Type Hints rule (immune grey, high contrast), and hides it with Type Hints off", async () => {
      game.override
        .enemySpecies(SpeciesId.SKARMORY)
        .moveset([MoveId.EARTHQUAKE, MoveId.THUNDERBOLT, MoveId.IRON_HEAD, MoveId.TOXIC]);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      let { r } = await openC();
      // Skarmory (Steel / Flying): Earthquake 0×, Thunderbolt 2×, Iron Head 0.5×, Toxic (a status move) "-"
      expect(r.rowCells.map(c => c.effectiveness[0])).toEqual(["0×", "2×", "0.5×", "-"]);
      expect(r.rowCells[0].effectivenessColors[0]).toBe("#929292");
      expect(r.rowCells[1].effectivenessColors[0]).toBe("#4AA500");
      expect(r.rowCells[2].effectivenessColors[0]).toBe("#FE8E00");
      expect(r.rowCells[3].effectivenessColors[0]).toBeUndefined();
      await game.scene.ui.setMode(UiMode.COMMAND, 0);

      game.settings.typeHints(TypeHints.HIGH_CONTRAST);
      ({ r } = await openC());
      expect(r.rowCells[1].effectivenessColors[0]).toBe("#2DB4FF");
      await game.scene.ui.setMode(UiMode.COMMAND, 0);

      game.settings.typeHints(TypeHints.OFF);
      ({ r } = await openC());
      expect(r.foeHeaders).toEqual([]);
      expect(r.rowCells.map(c => c.effectiveness[0])).toEqual(["", "", "", ""]);
      expect(r.rowCells.every(c => c.effectivenessColors[0] === undefined)).toBe(true);
      await game.scene.ui.setMode(UiMode.COMMAND, 0);
    });

    it("marks Z / Max rows, dims rows that cannot be chosen, and marks the Tera type for a Tera command", async () => {
      game.override.moveset([MoveId.EARTHQUAKE, MoveId.DRAGON_CLAW, MoveId.SWORDS_DANCE, MoveId.STONE_EDGE]);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const player = game.field.getPlayerPokemon();
      game.move.changeMoveset(player, [MoveId.EARTHQUAKE, MoveId.DRAGON_CLAW, MoveId.SWORDS_DANCE, MoveId.STONE_EDGE]);
      player.moveset[1] = new PokemonMove(MoveId.DRAGON_CLAW, 3, 0, undefined, {
        kind: "max",
        moveId: MoveId.MAX_WYRMWIND,
      });
      player.moveset[3] = new PokemonMove(MoveId.STONE_EDGE, 0, 0, undefined, {
        kind: "z",
        moveId: MoveId.CONTINENTAL_CRUSH__PHYSICAL,
      });
      player.moveset[0].ppUsed = player.moveset[0].getMovePp(); // Earthquake: no PP
      player.addTag(BattlerTagType.TAUNT, 4, MoveId.TAUNT, game.field.getEnemyPokemon().id); // Swords Dance
      player.teraType = PokemonType.DRAGON;

      const { h, r } = await openC(0, Command.TERA);
      expect(cells(r, 1)).toMatchObject({
        name: player.getMoveset()[1].getName(),
        marker: "max",
        markerText: i18next.t("fightUiHandler:styleC.marker.max"),
        typeFrame: "dragon",
        pp: "12/15", // the original move's PP
        tera: true,
        disabled: false,
      });
      expect(cells(r, 1).name).not.toBe(allMoves[MoveId.DRAGON_CLAW].name);
      expect(cells(r, 1).power).toBe(`${player.getMoveset()[1].getMove().power}`);
      expect(cells(r, 3)).toMatchObject({
        name: player.getMoveset()[3].getName(),
        marker: "z",
        typeFrame: "rock",
        tera: false,
      });
      // (11-27 QA) Z / Max attacks never miss: 필중 (as on the card); a status move without accuracy keeps "---"
      expect(cells(r, 1).accuracy).toBe(i18next.t("fightUiHandler:styleC.sureHit"));
      expect(cells(r, 3).accuracy).toBe(i18next.t("fightUiHandler:styleC.sureHit"));
      expect(cells(r, 2).accuracy).toBe("---");
      // the name and its tag stay inside the name column
      for (const i of [1, 3]) {
        const tagWidth = estimateTextWidth(r.rowCells[i].markerText, 48) + 3;
        expect(r.rowCells[i].nameWidth + 2 + tagWidth).toBeLessThanOrEqual(TABLE_NAME_ROOM);
      }
      // no PP / Taunt: dimmed and struck through
      expect(cells(r, 0)).toMatchObject({ disabled: true, pp: "0/10", ppStyle: TextStyle.MOVE_PP_EMPTY });
      expect(cells(r, 2)).toMatchObject({ disabled: true });
      expect(h.moveViews[2].usable).toBe(false);
      // the Tera command: the header names the Tera type
      expect(r.teraHeader).toBe(
        i18next.t("fightUiHandler:styleC.tera", { type: i18next.t("pokemonInfo:type.dragon") }),
      );
      await game.scene.ui.setMode(UiMode.COMMAND, 0);
    });

    it("draws Tera Blast in the Tera type for a Tera command (its own type otherwise)", async () => {
      game.override.moveset([MoveId.TERA_BLAST, MoveId.SPLASH]);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      game.field.getPlayerPokemon().teraType = PokemonType.FIRE;
      let { r } = await openC();
      expect(cells(r, 0)).toMatchObject({ typeFrame: "normal", tera: false });
      await game.scene.ui.setMode(UiMode.COMMAND, 0);
      ({ r } = await openC(0, Command.TERA));
      expect(cells(r, 0)).toMatchObject({ typeFrame: "fire", tera: true });
      // empty slots show "-" and nothing else
      expect(cells(r, 2)).toMatchObject({ hasMove: false, name: "-", typeFrame: "", power: "", style: "" });
      await game.scene.ui.setMode(UiMode.COMMAND, 0);
    });

    it("moves up / down through the rows (no wrap, empty rows skipped); left / right do nothing on a move without a style", async () => {
      game.override.moveset([MoveId.EARTHQUAKE, MoveId.SWORDS_DANCE, MoveId.DRAGON_CLAW]);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const { h, r } = await openC();
      expect(h.processInput(Button.UP)).toBe(false);
      expect(h.processInput(Button.DOWN)).toBe(true);
      expect(h.getCursor()).toBe(1);
      expect(h.processInput(Button.DOWN)).toBe(true);
      expect(h.getCursor()).toBe(2);
      expect(h.processInput(Button.DOWN)).toBe(false); // row 3 is empty
      expect(h.getCursor()).toBe(2);
      // the setting "기술 스타일 선택" is off: no style to change
      expect(h.processInput(Button.RIGHT)).toBe(false);
      expect(cells(r, 2).style).toBe("-");
      expect(h.processInput(Button.UP)).toBe(true);
      expect(h.getCursor()).toBe(1);

      // the info key: the description covers the number columns only (the names stay)
      h.toggleInfo(true);
      expect(r.infoShown).toBe(true);
      expect(r.moveInfoOverlay.isActive()).toBe(true);
      h.toggleInfo(false);
      expect(r.infoShown).toBe(false);
      await game.scene.ui.setMode(UiMode.COMMAND, 0);
    });
  });

  describe("강공 / 중공 / 속공 on the table", () => {
    it("left / right change the row's style and power; the move is chosen in it without the style choice", async () => {
      settings.update("general", "moveStyleChoice", true);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const { h, r } = await openC();
      expect(cells(r, 1)).toMatchObject({ style: i18next.t("fightUiHandler:styleC.style.normal"), power: "80" });
      expect(cells(r, 1).moveStyle).toBe(MoveStyle.NORMAL);
      expect(cells(r, 2).style).toBe("-"); // Swords Dance takes none

      h.setCursor(1);
      expect(h.processInput(Button.RIGHT)).toBe(true); // 속공
      expect(h.getCursor()).toBe(1);
      expect(cells(r, 1)).toMatchObject({ power: "64", powerTone: "agile", moveStyle: MoveStyle.AGILE });
      expect(cells(r, 1).style).toBe(i18next.t("fightUiHandler:styleC.style.agile"));
      expect(h.processInput(Button.RIGHT)).toBe(true); // wraps to 강공
      expect(cells(r, 1)).toMatchObject({ power: "120", powerTone: "strong", moveStyle: MoveStyle.STRONG });
      // other rows keep theirs
      expect(cells(r, 0)).toMatchObject({ power: "100", moveStyle: MoveStyle.NORMAL });
      // Quick Attack (priority +1): 강공 doubles
      h.setCursor(3);
      h.processInput(Button.LEFT);
      expect(cells(r, 3)).toMatchObject({ power: "80", moveStyle: MoveStyle.STRONG });
      // Swords Dance: nothing to change
      h.setCursor(2);
      expect(h.processInput(Button.LEFT)).toBe(false);

      // kept when the menu is closed and opened again this turn
      await game.scene.ui.setMode(UiMode.COMMAND, 0);
      const again = await openC();
      expect(again.r.getChosenStyle(1)).toBe(MoveStyle.STRONG);
      expect(cells(again.r, 1).power).toBe("120");

      // choosing it: no style choice, the command has the style
      again.h.setCursor(1);
      again.h.processInput(Button.ACTION);
      expect(game.scene.ui.mode).not.toBe(UiMode.OPTION_SELECT);
      expect(again.h.openChoice).toBeNull();
      await game.phaseInterceptor.to("TurnStartPhase", false);
      const command = game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER];
      expect(command?.move?.move).toBe(MoveId.DRAGON_CLAW);
      expect(command?.moveStyle).toBe(MoveStyle.STRONG);
    });

    it("chooses 중공 as the style choice would (no style recorded) and forgets the styles on the next turn", async () => {
      settings.update("general", "moveStyleChoice", true);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const { h, r } = await openC();
      h.setCursor(0);
      h.processInput(Button.LEFT); // Earthquake 강공
      expect(r.getChosenStyle(0)).toBe(MoveStyle.STRONG);
      h.processInput(Button.RIGHT); // back to 중공
      h.setCursor(1);
      h.processInput(Button.ACTION);
      await game.phaseInterceptor.to("TurnStartPhase", false);
      const command = game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER];
      expect(command?.move?.move).toBe(MoveId.DRAGON_CLAW);
      expect(command?.moveStyle).toBeUndefined();

      await game.toNextTurn();
      const next = await openC();
      expect(next.r.getChosenStyle(0)).toBe(MoveStyle.NORMAL);
      expect(cells(next.r, 0).power).toBe("100");
      await game.scene.ui.setMode(UiMode.COMMAND, 0);
    });

    it("Fling: the held item is still chosen first, then the move goes in the row's style (no style choice)", async () => {
      settings.update("general", "moveStyleChoice", true);
      game.override.moveset([MoveId.SPLASH, MoveId.FLING]).startingHeldItems([
        { name: "LEFTOVERS", count: 1 },
        { name: "QUICK_CLAW", count: 1 },
      ]);
      await game.classicMode.startBattle(SpeciesId.LUCARIO);
      game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
        settings.update("display", "moveWindowStyle", "table");
        game.scene.ui.setMode(UiMode.FIGHT, 0).catch(() => {});
      });
      game.onNextPrompt("CommandPhase", UiMode.FIGHT, () => {
        const h = fight();
        h.setCursor(1);
        h.processInput(Button.RIGHT); // 속공
        h.processInput(Button.ACTION);
      });
      const opened: (string | null)[] = [];
      game.onNextPrompt("CommandPhase", UiMode.OPTION_SELECT, () => {
        opened.push(fight().openChoice);
        const handler = game.scene.ui.getHandler<OptionSelectUiHandler>();
        handler.setCursor(1); // Quick Claw
        handler.processInput(Button.ACTION);
      });
      await game.phaseInterceptor.to("TurnStartPhase", false);
      expect(opened).toEqual(["heldItem"]);
      expect(game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER]).toMatchObject({
        command: Command.FIGHT,
        move: { move: MoveId.FLING },
        heldItemKey: "QUICK_CLAW",
        moveStyle: MoveStyle.AGILE,
      });
    });

    it("with touch input, a row whose style was not set with the arrows still asks with the style choice", async () => {
      settings.update("general", "moveStyleChoice", true);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const input = game.scene.inputMethod;
      game.scene.inputMethod = "touch";
      try {
        const { h } = await openC();
        h.setCursor(1);
        h.processInput(Button.ACTION);
        expect(game.scene.ui.mode).toBe(UiMode.OPTION_SELECT);
        expect(h.openChoice).toBe("moveStyle");
        game.scene.ui.getHandler().processInput(Button.CANCEL);
        await vi.waitUntil(() => game.scene.ui.mode === UiMode.FIGHT);
        // set with the on-screen arrows: chosen at once
        h.processInput(Button.RIGHT); // 속공
        h.processInput(Button.ACTION);
        expect(game.scene.ui.mode).not.toBe(UiMode.OPTION_SELECT);
        await game.phaseInterceptor.to("TurnStartPhase", false);
        expect(game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER]?.moveStyle).toBe(MoveStyle.AGILE);
      } finally {
        game.scene.inputMethod = input;
      }
    });

    it("the classic window still asks with the style choice", async () => {
      settings.update("general", "moveStyleChoice", true);
      settings.update("display", "moveWindowStyle", "classic");
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      await game.scene.ui.setMode(UiMode.FIGHT, 0);
      const h = fight();
      expect(h.styleId).toBe("classic");
      h.setCursor(1);
      h.processInput(Button.ACTION);
      expect(game.scene.ui.mode).toBe(UiMode.OPTION_SELECT);
      expect(h.openChoice).toBe("moveStyle");
      game.scene.ui.getHandler().processInput(Button.CANCEL);
      await vi.waitUntil(() => game.scene.ui.mode === UiMode.FIGHT);
      await game.scene.ui.setMode(UiMode.COMMAND, 0);
    });
  });

  describe("in a double battle", () => {
    it("has a column per foe for both Pokemon, keeps the styles per Pokemon, and the target choice follows", async () => {
      settings.update("general", "moveStyleChoice", true);
      game.override
        .battleStyle("double")
        .enemySpecies(SpeciesId.JELLICENT)
        .moveset([MoveId.FLAMETHROWER, MoveId.EARTHQUAKE, MoveId.SWORDS_DANCE, MoveId.SHADOW_BALL]);
      await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.CHARIZARD);
      const foes = game.scene.getEnemyField();

      // Mew: a column per foe (the name cut or squeezed to its column)
      const { h, r } = await openC(0);
      expect(r.foeHeaders).toHaveLength(2);
      for (const [i, name] of r.foeHeaders.entries()) {
        const full = foes[i].getNameToRender({ prependFormName: false });
        // (11-27 review) two foes of one name get their gender sign or position after it (both Jellicent here)
        expect(full.startsWith(name.replace("…", "").replace(/[♂♀\d]+$/u, ""))).toBe(true);
        // (2.0.0) inside the column less the gap to the next header
        expect(estimateTextWidth(name, 48) * TABLE_FOE_HEADER_MIN_SQUEEZE).toBeLessThanOrEqual(
          tableEffectivenessColumnWidth(2) - TABLE_FOE_HEADER_GAP,
        );
      }
      // Jellicent (Water / Ghost): Flamethrower 0.5×, Shadow Ball 2× (both foes)
      expect(cells(r, 0).effectiveness).toEqual(["0.5×", "0.5×"]);
      expect(cells(r, 3).effectiveness).toEqual(["2×", "2×"]);
      h.setCursor(0);
      h.processInput(Button.LEFT); // Flamethrower 강공 for Mew
      expect(cells(r, 0).power).toBe("135");

      const seen: { target?: boolean; charizard?: { style: MoveStyle; power: string; foes: number; field: number } } =
        {};
      // the target choice comes after the move, as before
      game.onNextPrompt("SelectTargetPhase", UiMode.TARGET_SELECT, () => {
        seen.target = true;
        game.scene.ui.getHandler().processInput(Button.ACTION);
      });
      // Charizard: its own slots (중공), then Swords Dance
      game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
        settings.update("display", "moveWindowStyle", "table");
        game.scene.ui.setMode(UiMode.FIGHT, 1).catch(() => {});
      });
      game.onNextPrompt("CommandPhase", UiMode.FIGHT, () => {
        const handler = fight();
        const table = handler.renderer as TableMoveWindowRenderer;
        seen.charizard = {
          style: table.getChosenStyle(0),
          power: table.rowCells[0]?.power ?? "",
          foes: table.foeHeaders.length,
          field: handler.moveViews[0]?.effectiveness.length ?? 0,
        };
        handler.setCursor(2);
        handler.processInput(Button.ACTION);
      });
      h.processInput(Button.ACTION);
      await game.phaseInterceptor.to("TurnStartPhase", false);

      expect(seen.target).toBe(true);
      expect(seen.charizard).toEqual({ style: MoveStyle.NORMAL, power: "90", foes: 2, field: 2 });
      const commands = game.scene.currentBattle.turnCommands;
      expect(commands[BattlerIndex.PLAYER]?.move?.move).toBe(MoveId.FLAMETHROWER);
      expect(commands[BattlerIndex.PLAYER]?.moveStyle).toBe(MoveStyle.STRONG);
      expect(commands[BattlerIndex.PLAYER_2]?.move?.move).toBe(MoveId.SWORDS_DANCE);
    });
  });

  describe("long names, themes", () => {
    /** Korean text straight into i18next (the tests' fetch mock cannot serve locale files; as custom-dark-chest does) */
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

    it("fits the longest Korean names in the real rows (ko)", async () => {
      loadKorean();
      await useLanguage("ko");
      try {
        const moveset = [MoveId.DRAGON_DARTS, MoveId.SHADOW_BALL, MoveId.EARTHQUAKE, MoveId.LIGHT_THAT_BURNS_THE_SKY];
        game.override.moveset(moveset);
        await game.classicMode.startBattle(SpeciesId.NECROZMA);
        const player = game.field.getPlayerPokemon();
        game.move.changeMoveset(player, moveset);
        player.moveset[1] = new PokemonMove(MoveId.SHADOW_BALL, 0, 0, undefined, {
          kind: "z",
          moveId: MoveId.NEVER_ENDING_NIGHTMARE__SPECIAL,
        });
        const { r } = await openC();
        expect(cells(r, 0).name).toBe("드래곤애로");
        expect(cells(r, 3).name).toBe("하늘을태우는멸망의빛");
        const widths = r.rowCells.map(
          c => c.nameWidth + (c.marker == null ? 0 : estimateTextWidth(c.markerText, 48) + 5),
        );
        expect(widths.every(w => w <= TABLE_NAME_ROOM)).toBe(true);
        expect(r.rowCells.some(c => c.name.endsWith("…"))).toBe(false);
        expect(cells(r, 0).category).toBe("물리");
        expect(cells(r, 1).marker).toBe("z");
        expect(r.foeHeaders[0]).toBe("해피너스");
        await game.scene.ui.setMode(UiMode.COMMAND, 0);
      } finally {
        await useLanguage("en");
      }
    });

    it("draws with the legacy theme's colours and every window style", async () => {
      settings.update("display", "uiTheme", UiTheme.LEGACY);
      try {
        await game.classicMode.startBattle(SpeciesId.GARCHOMP);
        settings.update("general", "moveStyleChoice", true);
        const { h, r } = await openC();
        h.setCursor(1);
        h.processInput(Button.LEFT); // 강공: the legacy green on the light window
        const rows = (r as unknown as { rows: { power: MockText; name: MockText }[] }).rows;
        expect(rows[1].power.color).toBe("#38a020");
        expect(rows[0].name.color).toBe(getTextColor(TextStyle.WINDOW));
        expect(getTextColor(TextStyle.WINDOW)).toBe("#484848");
        await game.scene.ui.setMode(UiMode.COMMAND, 0);
      } finally {
        settings.update("display", "uiTheme", UiTheme.DEFAULT);
      }

      const nineslice = vi.spyOn(game.scene.add, "nineslice");
      for (const windowStyle of [1, 2, 3, 4, 5] as const) {
        settings.update("display", "uiWindowStyle", windowStyle);
        const again = await openC();
        expect(again.r.rowCells).toHaveLength(4);
        await game.scene.ui.setMode(UiMode.COMMAND, 0);
      }
      // the table's window is the game's window (addWindow: it follows the window style and the legacy theme)
      expect(nineslice).not.toHaveBeenCalledWith(0, -48, expect.anything(), expect.anything(), 320, 48);
      settings.update("display", "uiWindowStyle", UiWindowStyle.RED_ORANGE);
    });
  });
});
