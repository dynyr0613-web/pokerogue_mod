// Local fork (2026-11-27): move window styles (the user, 11-27: "지금 기술 ui가 너무 단순 텍스트"; decision: "C+D에
// 2.0.0 포켓로그:오버클럭"). The fight menu's look is drawn by the style chosen in the display setting "기술 창"
// (src/ui/move-window): the table "표 목록" (candidate C, the default) or the 1.2.0 window "클래식"; the move info card
// (candidate D) is the setting "기술 정보 카드" (on by default). These tests check the data both looks draw from
// (MoveView), the settings (defaults, old saved values, the settings screen), that both looks open and close in single
// and double battles, that the classic look is unchanged, and the hooks a look can use (navigation, the style choice).

import { settings } from "#app/global-settings-manager";
import { allMoves } from "#data/data-lists";
import { AbilityId } from "#enums/ability-id";
import { BattlerTagType } from "#enums/battler-tag-type";
import { Button } from "#enums/buttons";
import { MoveCategory } from "#enums/move-category";
import { MoveId } from "#enums/move-id";
import { PokemonType } from "#enums/pokemon-type";
import { SpeciesId } from "#enums/species-id";
import { TextStyle } from "#enums/text-style";
import { TypeHints } from "#enums/type-hints";
import { UiMode } from "#enums/ui-mode";
import { PokemonMove } from "#moves/pokemon-move";
import { version } from "#package.json";
import type { CommandPhase } from "#phases/command-phase";
import type { defaultSettings } from "#system/default-settings";
import { SettingsManager } from "#system/settings-manager";
import { GameManager } from "#test/framework/game-manager";
import type { MockText } from "#test/mocks/mocks-container/mock-text";
import { getFreshDefaultSettings } from "#test/utils/fresh-default-settings";
import type { SettingsDisplayUiHandler } from "#ui/display-settings-ui-handler";
import type { FightUiHandler } from "#ui/fight-ui-handler";
import { moveWindowGridNavigate } from "#ui/fight-ui-handler";
import { DefaultMoveWindowRenderer, FIGHT_MOVES_CONTAINER_NAME } from "#ui/move-window/default-move-window";
import { buildMoveView, buildMoveViews, MOVE_WINDOW_SLOTS, type MoveView } from "#ui/move-window/move-view";
import type { MoveDetailOverride, MoveWindowOpenState, MoveWindowRenderer } from "#ui/move-window/move-window-renderer";
import {
  DEFAULT_MOVE_WINDOW_STYLE,
  MOVE_WINDOW_STYLE_IDS,
  MOVE_WINDOW_STYLE_LABEL_KEYS,
  type MoveWindowStyleId,
  migrateTrialMoveWindowSettings,
  resolveMoveWindowStyleId,
  TRIAL_MOVE_WINDOW_STYLE_VALUES,
} from "#ui/move-window/move-window-style-ids";
import { TableMoveWindowRenderer } from "#ui/move-window/style-c/table-move-window";
import { getMoveWindowStyle, MOVE_WINDOW_STYLES } from "#ui/move-window/styles/index";
import { displaySettingUiItems } from "#ui/settings-ui-items";
import { padInt } from "#utils/common";
import i18next from "i18next";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

describe("Custom - Move window styles (2026-11-27)", () => {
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
      .moveset([MoveId.EARTHQUAKE, MoveId.DRAGON_CLAW, MoveId.SWORDS_DANCE]);
    game.settings.typeHints(TypeHints.ON);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    settings.update("display", "moveWindowStyle", "classic");
    settings.update("display", "moveDetailCard", false);
  });

  const fight = () => game.scene.ui.handlers[UiMode.FIGHT] as FightUiHandler;

  /**
   * A view without its game objects (slot, move, foes), for the matchers: comparing or printing a Pokemon walks the
   * whole scene (a deep match of one hung this file for minutes)
   */
  function plain(view: MoveView) {
    return {
      ...view,
      slot: view.slot == null ? undefined : view.slot.moveId,
      move: view.move?.id,
      effectiveness: view.effectiveness.map(e => ({ ...e, target: e.target.id })),
    };
  }

  /** Open the fight menu of the Pokemon whose command is asked now, as the command menu does */
  async function openFight(fieldIndex = 0): Promise<FightUiHandler> {
    await game.scene.ui.setMode(UiMode.FIGHT, fieldIndex);
    expect(game.scene.ui.mode).toBe(UiMode.FIGHT);
    return fight();
  }

  /**
   * Open and close the fight menu in the classic look, so that it is the handler's current renderer (the handler
   * outlives a test: an earlier test may have left the table as its renderer)
   */
  async function useClassicLook(): Promise<FightUiHandler> {
    settings.update("display", "moveWindowStyle", "classic");
    const handler = await openFight();
    await game.scene.ui.setMode(UiMode.COMMAND, 0);
    expect(handler.styleId).toBe("classic");
    return handler;
  }

  describe("MoveView (what every style draws from)", () => {
    it("lays out 4 slots: names, types, categories, power, accuracy, PP, contact, description; empty slots are '-'", async () => {
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const player = game.field.getPlayerPokemon();
      const views = buildMoveViews(player);

      expect(views).toHaveLength(MOVE_WINDOW_SLOTS);
      const claw = views[1];
      expect(plain(claw)).toMatchObject({
        index: 1,
        hasMove: true,
        name: allMoves[MoveId.DRAGON_CLAW].name,
        baseMoveId: MoveId.DRAGON_CLAW,
        moveId: MoveId.DRAGON_CLAW,
        type: PokemonType.DRAGON,
        typeKey: "dragon",
        category: MoveCategory.PHYSICAL,
        categoryKey: "physical",
        power: 80,
        powerText: "80",
        accuracy: 100,
        accuracyText: "100",
        pp: 15,
        maxPp: 15,
        ppText: `${padInt(15, 2, "  ")}/${padInt(15, 2, "  ")}`,
        ppStyle: TextStyle.MOVE_PP_FULL,
        priority: 0,
        effectivePriority: 0,
        contact: true,
        description: allMoves[MoveId.DRAGON_CLAW].effect,
        usable: true,
        outOfPp: false,
        styleOffered: true,
        transformKind: undefined,
      });
      expect(views[0].contact).toBe(false); // Earthquake
      expect(plain(views[2])).toMatchObject({ category: MoveCategory.STATUS, powerText: "---", accuracyText: "---" });
      expect(views[2].styleOffered).toBe(false);
      expect(plain(views[3])).toMatchObject({ index: 3, hasMove: false, name: "-", usable: false, effectiveness: [] });
    });

    it("takes the type the game uses: an -ate ability, and Tera Blast of a terastallized Pokemon", async () => {
      game.override.ability(AbilityId.PIXILATE).moveset([MoveId.HYPER_VOICE, MoveId.TERA_BLAST]);
      await game.classicMode.startBattle(SpeciesId.SYLVEON);
      const player = game.field.getPlayerPokemon();

      expect(buildMoveView(player, 0).type).toBe(PokemonType.FAIRY);
      expect(buildMoveView(player, 0).typeKey).toBe("fairy");

      player.teraType = PokemonType.FIRE;
      player.isTerastallized = true;
      expect(plain(buildMoveView(player, 1))).toMatchObject({ type: PokemonType.FIRE, typeKey: "fire" });
      expect(buildMoveView(player, 1).type).toBe(player.getMoveType(allMoves[MoveId.TERA_BLAST]));
    });

    it("shows a converted (Max) slot by its converted move, with the original move's PP", async () => {
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const player = game.field.getPlayerPokemon();
      game.move.changeMoveset(player, [MoveId.EARTHQUAKE, MoveId.DRAGON_CLAW]);
      const slot = new PokemonMove(MoveId.DRAGON_CLAW, 3, 0, undefined, { kind: "max", moveId: MoveId.MAX_WYRMWIND });
      player.moveset[1] = slot;

      const view = buildMoveView(player, 1);
      expect(view.transformKind).toBe("max");
      expect(view.baseMoveId).toBe(MoveId.DRAGON_CLAW);
      expect(view.moveId).toBe(slot.getMove().id);
      expect(view.name).toBe(slot.getName());
      expect(view.name).not.toBe(allMoves[MoveId.DRAGON_CLAW].name);
      expect(plain(view)).toMatchObject({ pp: 12, maxPp: 15 });
    });

    it("marks PP colours and moves that cannot be chosen (no PP, Taunt), with the game's reason", async () => {
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const player = game.field.getPlayerPokemon();
      player.moveset[0].ppUsed = player.moveset[0].getMovePp(); // Earthquake: 0 PP
      player.moveset[1].ppUsed = 12; // Dragon Claw: 3/15

      let views = buildMoveViews(player);
      expect(plain(views[0])).toMatchObject({ pp: 0, outOfPp: true, usable: false, ppStyle: TextStyle.MOVE_PP_EMPTY });
      expect(views[0].unusableReason).not.toBe("");
      expect(plain(views[1])).toMatchObject({ pp: 3, usable: true, ppStyle: TextStyle.MOVE_PP_NEAR_EMPTY });
      expect(views[1].ppText).toBe(`${padInt(3, 2, "  ")}/${padInt(15, 2, "  ")}`);
      expect(views[2].usable).toBe(true);

      player.addTag(BattlerTagType.TAUNT, 4, MoveId.TAUNT, game.field.getEnemyPokemon().id);
      views = buildMoveViews(player);
      expect(views[2].usable).toBe(false); // Swords Dance under Taunt
      expect(views[2].unusableReason).toBe(player.trySelectMove(2)[1]);
      expect(views[1].usable).toBe(true);
    });

    it("rates each foe with the Type Hints rule: an unrevealed ability does not count, and nothing is coloured when off", async () => {
      // Flash Fire (an ability the hint ignores until it is revealed); Levitate would not do: grounding is checked
      // outside the ability rule, so the hint shows its immunity from the start, as before 2026-11-27
      game.override
        .enemyAbility(AbilityId.FLASH_FIRE)
        .moveset([MoveId.FLAMETHROWER, MoveId.DRAGON_CLAW, MoveId.SWORDS_DANCE]);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const player = game.field.getPlayerPokemon();
      const enemy = game.field.getEnemyPokemon();

      let quake = buildMoveView(player, 0);
      expect(quake.effectiveness).toHaveLength(1);
      expect(quake.effectiveness[0].target === enemy).toBe(true);
      expect(plain(quake).effectiveness[0]).toMatchObject({ multiplier: 1, fieldIndex: 0 });
      expect(quake.effectiveness[0].text).toBe(
        i18next.t("fightUiHandler:effectivenessMultiplier", { effectiveness: 1 }),
      );

      enemy.waveData.abilityRevealed = true;
      quake = buildMoveView(player, 0);
      expect(quake.effectiveness[0].multiplier).toBe(0);
      expect(quake.effectiveness[0].color).toBeDefined();
      expect(quake.hintColor).toBe(quake.effectiveness[0].color);
      expect(quake.hintColor).toBe(fight().getMoveColor(player, player.moveset[0]));

      // A status move is only coloured when blocked; its text is 1×
      const dance = buildMoveView(player, 2);
      expect(dance.effectiveness[0].text).toBe(i18next.t("fightUiHandler:effectiveness100"));
      expect(dance.hintColor).toBeUndefined();

      game.settings.typeHints(TypeHints.OFF);
      quake = buildMoveView(player, 0);
      expect(quake.effectiveness[0].multiplier).toBe(0); // still computed
      expect(quake.effectiveness[0].color).toBeUndefined();
      expect(quake.hintColor).toBeUndefined();
    });
  });

  describe("the setting 기술 창 (and the card's default)", () => {
    /**
     * The default settings as the code defines them: the imported object is the live settings' own (the settings
     * manager keeps it as its display settings, and the test helper's updates write into it), so a fresh copy of the
     * module is read. Local fork (2026-11-27, 2.0.0 merge): without `vi.resetModules()`, which made the next test file
     * of the worker fail to load (see `getFreshDefaultSettings`)
     */
    async function freshDefaults(): Promise<typeof defaultSettings> {
      return await getFreshDefaultSettings();
    }

    it("is 표 목록 by default with the card on; only 'classic' is the 1.2.0 window, any other saved value is the table", async () => {
      expect(DEFAULT_MOVE_WINDOW_STYLE).toBe("table");
      const defaults = await freshDefaults();
      expect(defaults.display.moveWindowStyle).toBe("table");
      expect(defaults.display.moveDetailCard).toBe(true);
      expect([...MOVE_WINDOW_STYLE_IDS]).toEqual(["table", "classic"]);
      expect(resolveMoveWindowStyleId("classic")).toBe("classic");
      expect(resolveMoveWindowStyleId("table")).toBe("table");
      // nothing saved (1.2.0), the 11-27 trial builds' values, edited or future values
      const oldValues = [undefined, null, "default", "styleA", "styleB", "styleC", "styleD", "styleE", "notAStyle", 3];
      for (const old of oldValues) {
        expect(resolveMoveWindowStyleId(old), String(old)).toBe("table");
      }
      expect(getMoveWindowStyle("nope")).toBe(MOVE_WINDOW_STYLES.table);
      expect(getMoveWindowStyle("classic")).toBe(MOVE_WINDOW_STYLES.classic);

      const item = displaySettingUiItems.find(i => i.key === "moveWindowStyle");
      expect(item?.options.map(o => o.value)).toEqual(["table", "classic"]);
      expect(item?.resolveValue?.("styleB")).toBe("table");
      expect(item?.resolveValue?.("classic")).toBe("classic");
      expect([...Object.keys(MOVE_WINDOW_STYLES)].sort()).toEqual([...MOVE_WINDOW_STYLE_IDS].sort());
      for (const id of MOVE_WINDOW_STYLE_IDS) {
        expect(MOVE_WINDOW_STYLES[id].id).toBe(id);
        expect(i18next.exists(MOVE_WINDOW_STYLE_LABEL_KEYS[id])).toBe(true);
      }
      expect(i18next.exists("settings:moveWindowStyle")).toBe(true);
      const { readFileSync } = await import("node:fs");
      const ko = JSON.parse(readFileSync("locales/ko/settings.json", "utf8"));
      const en = JSON.parse(readFileSync("locales/en/settings.json", "utf8"));
      expect([ko.moveWindowStyleTable, ko.moveWindowStyleClassic]).toEqual(["표 목록", "클래식"]);
      expect([en.moveWindowStyleTable, en.moveWindowStyleClassic]).toEqual(["Table", "Classic"]);
      // the candidates' texts are gone (labels and the looks' own texts)
      for (const lang of [ko, en]) {
        expect(Object.keys(lang).filter(k => /^moveWindowStyle(Default|[A-E])$/.test(k))).toEqual([]);
      }
      for (const lng of ["ko", "en"]) {
        const fightTexts = JSON.parse(readFileSync(`locales/${lng}/fight-ui-handler.json`, "utf8"));
        expect(Object.keys(fightTexts).filter(k => /^style[ABDE]$/.test(k))).toEqual([]);
        expect(fightTexts.styleC).toBeDefined();
        expect(fightTexts.detailCard).toBeDefined();
      }

      // the fight menu opens as the table for an unknown value, and with the defaults (table, card on)
      settings.update("display", "moveWindowStyle", "notAStyle");
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      let handler = await openFight();
      expect(handler.styleId).toBe("table");
      expect(handler.renderer).toBeInstanceOf(TableMoveWindowRenderer);
      await game.scene.ui.setMode(UiMode.COMMAND, 0);
      settings.update("display", "moveWindowStyle", defaults.display.moveWindowStyle);
      settings.update("display", "moveDetailCard", defaults.display.moveDetailCard);
      handler = await openFight();
      expect(handler.styleId).toBe("table");
      handler.setCursor(0);
      handler.toggleInfo(true);
      expect(handler.moveDetailCard?.isVisible).toBe(true);
      handler.toggleInfo(false);
      expect(handler.moveDetailCard?.isVisible).toBe(false);
      await game.scene.ui.setMode(UiMode.COMMAND, 0);
    });

    it("keeps a stored choice (classic, card off) and fills in the defaults for a 1.2.0 save", async () => {
      const defaults = await freshDefaults();
      const key = "settings_move_window_test";
      // saved by this version (no settings migration runs)
      const meta = { gameVersion: version };
      try {
        localStorage.setItem(
          key,
          JSON.stringify({ meta, display: { moveWindowStyle: "classic", moveDetailCard: false } }),
        );
        let manager = new SettingsManager(key, structuredClone(defaults));
        expect(manager.display.moveWindowStyle).toBe("classic");
        expect(manager.display.moveDetailCard).toBe(false);
        // a 1.2.0 save has neither: the table with the card
        localStorage.setItem(key, JSON.stringify({ meta, display: { moneyFormat: 0 } }));
        manager = new SettingsManager(key, structuredClone(defaults));
        expect(manager.display.moveWindowStyle).toBe("table");
        expect(manager.display.moveDetailCard).toBe(true);
        // a trial build's value opens as the table
        localStorage.setItem(key, JSON.stringify({ meta, display: { moveWindowStyle: "styleB" } }));
        manager = new SettingsManager(key, structuredClone(defaults));
        expect(manager.display.moveWindowStyle).toBe("table");
        expect(manager.display.moveDetailCard).toBe(true);
      } finally {
        localStorage.removeItem(key);
      }
    });

    // Local fork (2026-11-27 review): the trial builds saved the whole display category on any change, with the card off
    // as their default, so a saved "off" there was no choice: such settings open as the decision C+D
    it("opens an 11-27 trial build's settings as the table with the card; a card turned off in 2.0.0 stays off", async () => {
      const defaults = await freshDefaults();
      const key = "settings_move_window_trial_test";
      const meta = { gameVersion: version };
      const load = (display: Record<string, unknown>) => {
        localStorage.setItem(key, JSON.stringify({ meta, display: { moneyFormat: 0, ...display } }));
        return new SettingsManager(key, structuredClone(defaults));
      };
      try {
        for (const trial of TRIAL_MOVE_WINDOW_STYLE_VALUES) {
          for (const card of [false, true]) {
            const manager = load({ moveWindowStyle: trial, moveDetailCard: card });
            expect(manager.display.moveWindowStyle, `${trial} ${card}`).toBe("table");
            expect(manager.display.moveDetailCard, `${trial} ${card}`).toBe(true);
            // the other display settings are read as saved
            expect(manager.display.moneyFormat).toBe(0);
          }
        }
        // opening alone writes nothing
        const setItem = vi.spyOn(localStorage, "setItem");
        load({ moveWindowStyle: "default", moveDetailCard: false });
        expect(setItem.mock.calls.filter(c => c[0] === key)).toHaveLength(1); // the test's own write
        setItem.mockRestore();

        // after the trial: the card turned off in 2.0.0 (any change saves the whole category) stays off
        let manager = load({ moveWindowStyle: "styleD", moveDetailCard: false });
        manager.update("display", "moveDetailCard", false);
        const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
        expect(saved.display.moveWindowStyle).toBe("table");
        expect(saved.display.moveDetailCard).toBe(false);
        manager = new SettingsManager(key, structuredClone(defaults));
        expect(manager.display.moveDetailCard).toBe(false);
        // 2.0.0's own values are kept as saved, an unknown one opens as the table and leaves the card as saved
        expect(load({ moveWindowStyle: "classic", moveDetailCard: false }).display).toMatchObject({
          moveWindowStyle: "classic",
          moveDetailCard: false,
        });
        expect(load({ moveWindowStyle: "table", moveDetailCard: false }).display.moveDetailCard).toBe(false);
        expect(load({ moveWindowStyle: "notAStyle", moveDetailCard: false }).display.moveDetailCard).toBe(false);
        expect(migrateTrialMoveWindowSettings(undefined)).toBe(false);
        expect(migrateTrialMoveWindowSettings({})).toBe(false);
      } finally {
        localStorage.removeItem(key);
      }
    });

    it("the settings screen shows the right option for any saved value and saves nothing just by opening", async () => {
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const display = settings.display as unknown as Record<string, unknown>;
      const cases: [unknown, number][] = [
        ["classic", 1],
        ["table", 0],
        ["default", 0],
        ["styleB", 0],
        ["styleD", 0],
        ["styleE", 0],
        [undefined, 0],
      ];
      for (const [saved, expected] of cases) {
        display.moveWindowStyle = saved;
        const update = vi.spyOn(settings, "update");
        const setItem = vi.spyOn(localStorage, "setItem");
        const settingsWrites = () => setItem.mock.calls.filter(c => c[0] === settings.lsKey);
        const warn = vi.spyOn(console, "warn");
        await game.scene.ui.setMode(UiMode.SETTINGS_DISPLAY);
        const screen = game.scene.ui.getHandler() as SettingsDisplayUiHandler;
        const items = (screen as unknown as { uiItems: { key: string }[] }).uiItems;
        const row = items.findIndex(i => i.key === "moveWindowStyle");
        expect(row).toBeGreaterThanOrEqual(0);
        expect((screen as unknown as { optionCursors: number[] }).optionCursors[row], String(saved)).toBe(expected);
        const cardRow = items.findIndex(i => i.key === "moveDetailCard");
        expect(cardRow).toBe(row + 1);
        expect(update).not.toHaveBeenCalled();
        expect(settingsWrites()).toEqual([]);
        expect(warn.mock.calls.filter(c => String(c[0]).includes("moveWindowStyle"))).toEqual([]);
        expect(display.moveWindowStyle).toBe(saved);
        await game.scene.ui.setMode(UiMode.MESSAGE);
        vi.restoreAllMocks();
      }
      display.moveWindowStyle = "classic";
    });
  });

  describe("both looks", () => {
    /**
     * For each style in turn: (at the command menu) choose it and open the fight menu; (in the fight menu) move the
     * cursor, hold and let go of the info key, press a style key, then cancel back to the command menu, where the closed
     * renderer is checked. Errors are collected (a throwing prompt callback would only stall the test).
     */
    function cycleStyles(fieldIndex: number, log: string[]): void {
      MOVE_WINDOW_STYLE_IDS.forEach((id, i) => {
        game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
          try {
            if (i > 0) {
              checkClosed(MOVE_WINDOW_STYLE_IDS[i - 1], log);
            }
            settings.update("display", "moveWindowStyle", id);
            game.scene.ui.setMode(UiMode.FIGHT, fieldIndex).catch(e => log.push(`open ${id}: ${e}`));
          } catch (e) {
            log.push(`command ${id}: ${e}`);
          }
        });
        game.onNextPrompt("CommandPhase", UiMode.FIGHT, () => {
          try {
            const handler = fight();
            const phase = game.scene.phaseManager.getCurrentPhase() as CommandPhase;
            const own = phase.getPokemon();
            log.push(`${id}@${fieldIndex}: style ${handler.styleId} views ${handler.moveViews.length}`);
            expect(handler.styleId).toBe(id);
            expect(handler.renderer.styleId).toBe(id);
            expect(handler.moveViews.map(v => v.name).slice(0, 2)).toEqual(
              own
                .getMoveset()
                .slice(0, 2)
                .map(m => m.getName()),
            );
            handler.setCursor(0);
            // Local fork (2026-11-27): the table lists the moves in one column (left / right change the row's style)
            expect(handler.processInput(id === "table" ? Button.DOWN : Button.RIGHT)).toBe(true);
            expect(handler.getCursor()).toBe(1);
            handler.processInput(Button.DOWN);
            handler.toggleInfo(true);
            handler.toggleInfo(false);
            // the spare keys do nothing in the fight menu (as in 1.2.0)
            expect(handler.processInput(Button.CYCLE_FORM)).toBe(false);
            handler.processInput(Button.CANCEL);
          } catch (e) {
            log.push(`fight ${id}: ${e}`);
          }
        });
      });
      game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
        try {
          checkClosed(MOVE_WINDOW_STYLE_IDS.at(-1)!, log);
          settings.update("display", "moveWindowStyle", DEFAULT_MOVE_WINDOW_STYLE);
          settings.update("display", "moveDetailCard", true);
        } catch (e) {
          log.push(`last ${e}`);
        }
        // the next prompt (the move choice) opens the fight menu itself
        game.scene.ui.setMode(UiMode.FIGHT, fieldIndex).catch(() => {});
      });
    }

    /** The renderer of `id` hid its objects when the menu closed */
    function checkClosed(id: MoveWindowStyleId, log: string[]): void {
      const handler = fight();
      const renderer = handler.renderer;
      if (renderer.styleId !== id) {
        log.push(`closed ${id}: renderer is ${renderer.styleId}`);
      }
      if (
        renderer instanceof DefaultMoveWindowRenderer
        && (renderer.movesContainer.list.length > 0 || renderer.cursorObj != null)
      ) {
        log.push(`closed ${id}: objects left`);
      }
      if (renderer instanceof TableMoveWindowRenderer && (renderer.rowCells.length > 0 || renderer.cursorObj != null)) {
        log.push(`closed ${id}: rows left`);
      }
      if (handler.active) {
        log.push(`closed ${id}: handler still active`);
      }
    }

    /** Choose `move` for the Pokemon of `fieldIndex` from the open fight menu (after `cycleStyles`) */
    function chooseFromFight(slot: number): void {
      game.onNextPrompt("CommandPhase", UiMode.FIGHT, () => {
        const handler = fight();
        handler.setCursor(slot);
        handler.processInput(Button.ACTION);
      });
    }

    it("opens and closes in a single battle, then the default look (the table, card on) chooses the move", async () => {
      game.override.moveset([MoveId.SPLASH, MoveId.DRAGON_CLAW]);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const log: string[] = [];
      cycleStyles(0, log);
      chooseFromFight(0);
      await game.phaseInterceptor.to("TurnStartPhase", false);

      const errors = log.filter(l => !/^(table|classic)@/.test(l));
      expect(errors).toEqual([]);
      expect(log.filter(l => l.includes("views 4"))).toHaveLength(MOVE_WINDOW_STYLE_IDS.length);
      expect(game.scene.currentBattle.turnCommands[0]?.move?.move).toBe(MoveId.SPLASH);
    });

    it("opens and closes for both Pokemon of a double battle", async () => {
      game.override.battleStyle("double").moveset([MoveId.SPLASH, MoveId.DRAGON_CLAW]);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP, SpeciesId.PIKACHU);
      const log: string[] = [];
      cycleStyles(0, log);
      chooseFromFight(0);
      cycleStyles(1, log);
      chooseFromFight(0);
      await game.phaseInterceptor.to("TurnStartPhase", false);

      const errors = log.filter(l => !/^(table|classic)@/.test(l));
      expect(errors).toEqual([]);
      expect(log.filter(l => l.endsWith("views 4"))).toHaveLength(MOVE_WINDOW_STYLE_IDS.length * 2);
      expect(log.some(l => l.includes("@1:"))).toBe(true);
      expect(game.scene.currentBattle.turnCommands[0]?.move?.move).toBe(MoveId.SPLASH);
      expect(game.scene.currentBattle.turnCommands[1]?.move?.move).toBe(MoveId.SPLASH);
    });
  });

  describe("the classic look is the 1.2.0 window", () => {
    it("same move texts, positions, colours, cursor, info box, and the same objects found by name", async () => {
      game.override.moveset([MoveId.EARTHQUAKE, MoveId.DRAGON_CLAW, MoveId.STONE_EDGE]);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const { ui } = game.scene;
      const handler = await useClassicLook();
      const setTexture = vi.spyOn(handler.typeIcon!, "setTexture");
      const addText = vi.spyOn(game.scene.add, "text");
      const infoVisible = vi.spyOn(handler.moveCategoryIcon!, "setVisible");
      settings.update("display", "moveWindowStyle", "classic");
      await openFight();
      handler.setCursor(1);

      expect(handler.styleId).toBe("classic");
      const moves = ui.getByName<Phaser.GameObjects.Container>(FIGHT_MOVES_CONTAINER_NAME);
      expect(moves === handler.movesContainer).toBe(true);
      expect([moves.x, moves.y]).toEqual([18, -38.7]);
      const texts = moves.getAll<Phaser.GameObjects.Text>() as unknown as MockText[];
      expect(texts.map(t => t.text)).toEqual([
        allMoves[MoveId.EARTHQUAKE].name,
        allMoves[MoveId.DRAGON_CLAW].name,
        allMoves[MoveId.STONE_EDGE].name,
        "", // made as "-" (below); the text mocks keep only what setText gives them
      ]);
      // the move texts are made with "-" at their places (the text mocks keep no position or first text)
      const made = addText.mock.calls.filter(c => c[2] === "-").map(c => [c[0], c[1]]);
      expect(made).toEqual([
        [0, 0],
        [114, 0],
        [0, 16],
        [114, 16],
      ]);
      expect(texts[3].name).toBe("text-empty-move");
      expect(texts[1].name).toBe(allMoves[MoveId.DRAGON_CLAW].name);

      const cursor = handler.cursorObj as any;
      expect([cursor.x, cursor.y]).toEqual([127, -31]);
      expect(cursor.texture).toBe("cursor");
      expect(handler.ppText!.text).toBe(`${padInt(15, 2, "  ")}/${padInt(15, 2, "  ")}`);
      expect(handler.powerText!.text).toBe("80");
      expect(handler.accuracyText!.text).toBe("100");
      expect(setTexture.mock.calls.at(-1)?.[1]).toBe("dragon");
      expect(infoVisible.mock.calls.at(-1)?.[0]).toBe(true); // the info box shows (the sprite mocks keep no visibility)
      expect(ui.getMessageHandler().movesWindowContainer.visible).toBe(true);
      expect((ui.getMessageHandler().bg as any).phaserSprite.visible).toBe(false);

      handler.processInput(Button.DOWN);
      expect([cursor.x, cursor.y]).toEqual([127, -16]);
      // the empty slot hides the info box
      expect(infoVisible.mock.calls.at(-1)?.[0]).toBe(false);

      await ui.setMode(UiMode.COMMAND, 0);
      expect(handler.movesContainer!.list).toHaveLength(0);
      expect(handler.cursorObj).toBeNull();
      expect((ui.getMessageHandler().bg as any).phaserSprite.visible).toBe(true);
    });

    it("keeps the classic look's objects first in the UI after the table was used (tests and the Bridge find them)", async () => {
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const { ui } = game.scene;
      const defaultMoves = (await useClassicLook()).movesContainer;
      expect(defaultMoves).toBeDefined();
      settings.update("display", "moveWindowStyle", "table");
      const handler = await openFight();
      expect(handler.styleId).toBe("table");
      expect(handler.movesContainer === defaultMoves).toBe(false);
      expect(ui.getByName(FIGHT_MOVES_CONTAINER_NAME) === defaultMoves).toBe(true);
      // the classic window's two boxes stay hidden under the table
      expect(ui.getMessageHandler().movesWindowContainer.visible).toBe(false);
      await ui.setMode(UiMode.COMMAND, 0);
      settings.update("display", "moveWindowStyle", "classic");
      await openFight();
      expect(fight().movesContainer === defaultMoves).toBe(true);
      expect(defaultMoves!.list).toHaveLength(4);
      await ui.setMode(UiMode.COMMAND, 0);
    });

    it("moves on the 2x2 grid as before", () => {
      expect(moveWindowGridNavigate(0, Button.RIGHT)).toBe(1);
      expect(moveWindowGridNavigate(1, Button.RIGHT)).toBeNull();
      expect(moveWindowGridNavigate(1, Button.DOWN)).toBe(3);
      expect(moveWindowGridNavigate(3, Button.UP)).toBe(1);
      expect(moveWindowGridNavigate(2, Button.LEFT)).toBeNull();
      expect(moveWindowGridNavigate(3, Button.LEFT)).toBe(2);
      expect(moveWindowGridNavigate(0, Button.ACTION)).toBeNull();
    });
  });

  describe("what a look can hook into", () => {
    /** A renderer that records what the menu asked of it */
    class RecordingRenderer implements MoveWindowRenderer {
      readonly styleId = "table" as const;
      readonly showsFoeEffectivenessFlyout = false;
      calls: string[] = [];
      details: MoveDetailOverride[] = [];
      lastState: MoveWindowOpenState | undefined;
      create() {
        this.calls.push("create");
      }
      open(state: MoveWindowOpenState) {
        this.lastState = state;
        this.calls.push(`open ${state.fieldIndex} ${state.moves.length} ${state.double}`);
      }
      setMoves(moves: readonly MoveView[]) {
        this.calls.push(`moves ${moves.map(m => m.name).join("|")}`);
      }
      setCursor(cursor: number, view: MoveView) {
        this.calls.push(`cursor ${cursor} ${view.name}`);
      }
      setDetail(_view: MoveView, override: MoveDetailOverride) {
        this.details.push(override);
      }
      toggleInfo(visible: boolean) {
        this.calls.push(`info ${visible}`);
      }
      close() {
        this.calls.push("close");
      }
      destroy() {}
      navigate(cursor: number, button: Button) {
        // one column
        if (button === Button.DOWN) {
          return Math.min(cursor + 1, 3);
        }
        return button === Button.UP ? Math.max(cursor - 1, 0) : null;
      }
    }

    it("gets the lifecycle calls, lays the cursor out itself, and sees the style choice's power", async () => {
      settings.update("general", "moveStyleChoice", true);
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      const handler = await useClassicLook();
      const recording = new RecordingRenderer();
      const table = (handler as any).renderers.get("table");
      (handler as any).renderers.set("table", recording);
      settings.update("display", "moveWindowStyle", "table");
      const enemy = game.field.getEnemyPokemon();
      const flyout = vi.spyOn(enemy, "updateEffectiveness");

      await openFight();
      expect(handler.renderer === recording).toBe(true);
      expect(recording.calls.slice(0, 4)).toEqual([
        "open 0 4 false",
        `moves ${allMoves[MoveId.EARTHQUAKE].name}|${allMoves[MoveId.DRAGON_CLAW].name}|${allMoves[MoveId.SWORDS_DANCE].name}|-`,
        `cursor 0 ${allMoves[MoveId.EARTHQUAKE].name}`,
        "info false",
      ]);
      // this style shows effectiveness itself: no flyout text on the foe's box
      expect(flyout.mock.calls.filter(c => c[0] !== undefined)).toHaveLength(0);

      // one column: DOWN goes 0 -> 1 (the grid would go 0 -> 2)
      expect(handler.processInput(Button.DOWN)).toBe(true);
      expect(handler.getCursor()).toBe(1);
      expect(handler.processInput(Button.RIGHT)).toBe(false);

      // the spare keys do nothing (no look uses them since 2.0.0)
      expect(handler.processInput(Button.CYCLE_FORM)).toBe(false);
      expect(game.scene.ui.mode).toBe(UiMode.FIGHT);
      // the info key reaches it through the handler's info toggle
      handler.toggleInfo(true);
      expect(recording.calls.at(-1)).toBe("info true");

      // the style choice's hovered power goes to setDetail (Dragon Claw 80: 강공 x1.5 = 120)
      handler.processInput(Button.ACTION);
      expect(game.scene.ui.mode).toBe(UiMode.OPTION_SELECT);
      const options = game.scene.ui.getHandler() as any;
      options.setCursor(0);
      expect(recording.details.at(-1)).toMatchObject({ power: 120 });
      expect(recording.details.at(-1)?.moveStyle).toBeDefined();
      options.processInput(Button.CANCEL);
      await vi.waitUntil(() => game.scene.ui.mode === UiMode.FIGHT);
      // Local fork (2026-11-27 verify): 취소 restores the view's own values (an override with no fields), so no 중공 is
      // left over the window as a choice
      expect(Object.values(recording.details.at(-1) ?? { x: 1 }).every(v => v == null)).toBe(true);

      await game.scene.ui.setMode(UiMode.COMMAND, 0);
      expect(recording.calls.at(-1)).toBe("close");
      settings.update("general", "moveStyleChoice", false);
      // the real table back for the next tests (the handler outlives this one)
      await useClassicLook();
      if (table == null) {
        (handler as any).renderers.delete("table");
      } else {
        (handler as any).renderers.set("table", table);
      }
    });

    it("keeps the spare keys (R / F / G / E / N) out of the fight menu as in 1.2.0, and V for the moveset flyout", async () => {
      await game.classicMode.startBattle(SpeciesId.GARCHOMP);
      for (const style of MOVE_WINDOW_STYLE_IDS) {
        settings.update("display", "moveWindowStyle", style);
        const handler = await openFight();
        const processInput = vi.spyOn(handler, "processInput");
        const flyout = vi.spyOn(game.scene.uiInputs, "buttonInfo").mockImplementation(() => {});
        game.scene.uiInputs.buttonCycleOption(Button.CYCLE_FORM);
        game.scene.uiInputs.buttonCycleOption(Button.CYCLE_NATURE);
        game.scene.uiInputs.buttonCycleOption(Button.CYCLE_TERA);
        expect(processInput).not.toHaveBeenCalled();
        expect(flyout).toHaveBeenCalledWith(true);
        expect(handler.processInput(Button.CYCLE_SHINY)).toBe(false);
        await game.scene.ui.setMode(UiMode.COMMAND, 0);
        vi.restoreAllMocks();
      }
    });
  });
});
