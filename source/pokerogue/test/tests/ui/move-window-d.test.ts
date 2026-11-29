// Local fork (2026-11-27): 기술 정보 카드 (move window candidate D, docs/새_이름_UI_후보_20261127.md 3-5; the user, 11-27:
// "C를 누르면 설명이 기술 이름을 덮습니다"; with the table the standard since 2.0.0: "C+D에 2.0.0 포켓로그:오버클럭"). With
// the display setting "기술 정보 카드" on (the default since 2.0.0), holding the info key opens a card above the fight
// menu instead of covering the move names: type / category / name, 위력 ·
// 명중률 · 우선도 · PP, tags, one effectiveness sentence per foe (Type Hints rule), the description (scrolling), the Tera
// STAB of a Tera command, and the converted move of a Z / Max slot. These tests open it in single and double battles
// (over the 1.2.0 window "클래식", the tests' usual look, and over the table), and check what it shows, that long texts
// fit, the legacy theme, and the cursor / input behaviour.

import { settings } from "#app/global-settings-manager";
import { allMoves } from "#data/data-lists";
import { getTypeDamageMultiplierColor } from "#data/type";
import { AbilityId } from "#enums/ability-id";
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
import { PokemonMove } from "#moves/pokemon-move";
import { GameManager } from "#test/framework/game-manager";
import { getFreshDefaultSettings } from "#test/utils/fresh-default-settings";
import type { FightUiHandler } from "#ui/fight-ui-handler";
import { MoveInfoOverlay } from "#ui/move-info-overlay";
import { DefaultMoveWindowRenderer } from "#ui/move-window/default-move-window";
import {
  buildMoveDetailCardInfo,
  estimateTextWidth,
  FOE_INFO_BOX_BOTTOM,
  fitName,
  getMoveDetailCardRoom,
  layoutTags,
  MOVE_DETAIL_CARD_BASE_HEIGHT,
  MOVE_DETAIL_CARD_BOTTOM,
  MOVE_DETAIL_CARD_COMPACT_HEIGHT,
  MOVE_DETAIL_CARD_WIDTH,
  MOVE_DETAIL_LINE_HEIGHT,
  MOVE_DETAIL_LINE_ROOM,
  MOVE_DETAIL_NAME_ROOM,
  type MoveDetailCard,
  type MoveDetailCardInfo,
  wrapText,
} from "#ui/move-window/move-detail-card";
import { buildMoveView } from "#ui/move-window/move-view";
import { MOVE_WINDOW_STYLE_IDS } from "#ui/move-window/move-window-style-ids";
import { TableMoveWindowRenderer } from "#ui/move-window/style-c/table-move-window";
import { displaySettingUiItems } from "#ui/settings-ui-items";
import { getTextColor } from "#ui/text";
import { readFileSync } from "node:fs";
import i18next from "i18next";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const card = (key: string, options?: Record<string, unknown>) => i18next.t(`fightUiHandler:detailCard.${key}`, options);

describe("Move window D - 기술 정보 카드 (2026-11-27)", () => {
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
      .enemySpecies(SpeciesId.JELLICENT)
      .enemyLevel(50)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .moveset([MoveId.FLAMETHROWER, MoveId.EARTHQUAKE, MoveId.SWORDS_DANCE, MoveId.SHADOW_BALL]);
    game.settings.typeHints(TypeHints.ON);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    settings.update("display", "moveDetailCard", false);
    settings.update("display", "moveWindowStyle", "classic");
    settings.update("display", "uiTheme", UiTheme.DEFAULT);
  });

  const fight = () => game.scene.ui.handlers[UiMode.FIGHT] as FightUiHandler;

  /** Open the fight menu as the command menu does */
  async function openFight(fieldIndex = 0, command: Command = Command.FIGHT): Promise<FightUiHandler> {
    await game.scene.ui.setMode(UiMode.FIGHT, fieldIndex, command);
    expect(game.scene.ui.mode).toBe(UiMode.FIGHT);
    return fight();
  }

  /** Hold (or let go of) the info key as the input does (`UiInputs.buttonStats`): every active info toggle in order */
  function pressInfo(pressed: boolean): void {
    for (const toggle of game.scene.getInfoToggles(true)) {
      toggle.toggleInfo(pressed);
    }
  }

  /** The card's info without game objects (comparing a Pokemon walks the whole scene) */
  function plainInfo(info: MoveDetailCardInfo | null) {
    return info == null
      ? null
      : {
          ...info,
          tags: info.tags.map(t => t.text),
          effectiveness: info.effectiveness.map(e => `${e.name} ${e.text} ${e.sentence}`),
        };
  }

  function getCard(handler: FightUiHandler): MoveDetailCard {
    const detail = handler.moveDetailCard;
    expect(detail).not.toBeNull();
    return detail!;
  }

  /** The classic look's move names are on screen (not covered) */
  function namesShown(handler: FightUiHandler): boolean {
    const container = handler.movesContainer as unknown as { visible: boolean } | undefined;
    return container?.visible !== false;
  }

  describe("the setting", () => {
    it("is on by default (2.0.0), is a display item with 끔 / 켬, and its texts exist", async () => {
      // a fresh copy of the defaults (the imported object is the live settings' own, written by the test helper).
      // Local fork (2026-11-27, 2.0.0 merge): without `vi.resetModules()` (see `getFreshDefaultSettings`)
      const defaults = await getFreshDefaultSettings();
      expect(defaults.display.moveDetailCard).toBe(true);
      const item = displaySettingUiItems.find(i => i.key === "moveDetailCard");
      expect(item).toBeDefined();
      expect(item!.options.map(o => o.value)).toEqual([false, true]);
      expect(i18next.exists("settings:moveDetailCard")).toBe(true);
      for (const key of [
        "priority",
        "physical",
        "contact",
        "targetFoe",
        "effectChance",
        "effSuper",
        "teraStab",
        "zMove",
      ]) {
        expect(i18next.exists(`fightUiHandler:detailCard.${key}`), key).toBe(true);
      }
      const ko = JSON.parse(readFileSync("locales/ko/fight-ui-handler.json", "utf8"));
      expect(ko.detailCard.teraStab).toBe("테라 자속 ×{{multiplier}}");
      expect(ko.detailCard.effNotVery).toBe("효과가 별로인 듯하다");
      expect(JSON.parse(readFileSync("locales/ko/settings.json", "utf8")).moveDetailCard).toBe("기술 정보 카드");
    });

    it("off: the info key works as in 1.2.0 (the names hide, the description box shows, no card)", async () => {
      await game.classicMode.startBattle(SpeciesId.MEW);
      const handler = await openFight();
      handler.setCursor(0);
      pressInfo(true);

      // no card shown (Local fork (2026-11-27, 2.0.0 merge): the fight menu handler may keep a card an earlier test of
      // the worker made, so the check is that none shows, not that none was ever made)
      expect(handler.moveDetailCard?.isVisible ?? false).toBe(false);
      expect(namesShown(handler)).toBe(false);
      expect(handler.moveInfoOverlay?.active).toBe(true);
      pressInfo(false);
      expect(namesShown(handler)).toBe(true);
    });
  });

  describe("in a single battle", () => {
    it("holding the info key opens the card above the menu; the names stay; letting go closes it", async () => {
      settings.update("display", "moveDetailCard", true);
      await game.classicMode.startBattle(SpeciesId.MEW);
      const handler = await openFight();
      handler.setCursor(0);
      pressInfo(true);

      const detail = getCard(handler);
      expect(detail.isVisible).toBe(true);
      expect(namesShown(handler)).toBe(true);
      // the classic look's description box no longer answers the info key
      expect(handler.moveInfoOverlay?.active).toBe(false);
      expect((handler.moveInfoOverlay as unknown as { visible: boolean }).visible).toBe(false);

      const flamethrower = allMoves[MoveId.FLAMETHROWER];
      expect(plainInfo(detail.info)).toMatchObject({
        name: flamethrower.name,
        typeKey: "fire",
        categoryKey: "special",
        powerText: "90",
        teraPowerText: undefined,
        accuracyText: "100",
        priorityText: "0",
        ppText: "15/15",
        tags: [
          card("special"),
          card("noContact"),
          card("targetFoe"),
          card("effectChance", { effect: i18next.t("statusEffect:burn.name"), chance: 10 }),
        ],
        description: flamethrower.effect,
      });
      // Jellicent (Water / Ghost) resists Fire
      const foe = game.field.getEnemyPokemon();
      expect(plainInfo(detail.info)!.effectiveness).toEqual([
        `${foe.getNameToRender()} ${i18next.t("fightUiHandler:effectivenessMultiplier", { effectiveness: 0.5 })} ${card("effNotVery")}`,
      ]);
      expect(detail.info!.effectiveness[0].color).toBe(getTypeDamageMultiplierColor(0.5, "offense", false));
      expect(detail.height).toBe(MOVE_DETAIL_CARD_BASE_HEIGHT + MOVE_DETAIL_LINE_HEIGHT);

      pressInfo(false);
      expect(detail.isVisible).toBe(false);
      expect(detail.info).toBeNull();
      expect(namesShown(handler)).toBe(true);
    });

    it("follows the cursor while held (keyboard), and shows contact, spread targets and super effective", async () => {
      settings.update("display", "moveDetailCard", true);
      await game.classicMode.startBattle(SpeciesId.MEW);
      const handler = await openFight();
      handler.setCursor(0);
      pressInfo(true);
      const detail = getCard(handler);

      expect(handler.processInput(Button.RIGHT)).toBe(true);
      expect(handler.getCursor()).toBe(1);
      expect(detail.info?.name).toBe(allMoves[MoveId.EARTHQUAKE].name);
      expect(detail.info?.tags.map(t => t.text)).toEqual([
        card("physical"),
        card("noContact"),
        card("targetAllOthers"),
      ]);

      expect(handler.processInput(Button.DOWN)).toBe(true);
      expect(handler.getCursor()).toBe(3);
      expect(detail.info?.name).toBe(allMoves[MoveId.SHADOW_BALL].name);
      expect(detail.info?.effectiveness[0].sentence).toBe(card("effSuper"));
      expect(detail.info?.tags.at(-1)?.text).toBe(
        card("effectChance", {
          effect: card("statChange", { stat: i18next.t("pokemonInfo:stat.spdefShortened"), stages: "-1" }),
          chance: 20,
        }),
      );
      expect(detail.isVisible).toBe(true);
      pressInfo(false);
    });

    it("a status move: no contact tag, its own target, and no effectiveness line unless a foe is immune", async () => {
      settings.update("display", "moveDetailCard", true);
      await game.classicMode.startBattle(SpeciesId.MEW);
      const handler = await openFight();
      handler.setCursor(2);
      pressInfo(true);
      const detail = getCard(handler);

      expect(plainInfo(detail.info)).toMatchObject({
        name: allMoves[MoveId.SWORDS_DANCE].name,
        categoryKey: "status",
        powerText: "---",
        accuracyText: "---",
        tags: [card("status"), card("targetUser")],
        effectiveness: [],
      });
      expect(detail.height).toBe(MOVE_DETAIL_CARD_BASE_HEIGHT);
      pressInfo(false);
    });

    it("an empty slot closes the card and leaves the names", async () => {
      settings.update("display", "moveDetailCard", true);
      game.override.moveset([MoveId.FLAMETHROWER, MoveId.EARTHQUAKE, MoveId.SWORDS_DANCE]);
      await game.classicMode.startBattle(SpeciesId.MEW);
      const handler = await openFight();
      handler.setCursor(0);
      pressInfo(true);
      const detail = getCard(handler);
      expect(detail.isVisible).toBe(true);

      handler.setCursor(3);
      expect(detail.isVisible).toBe(false);
      expect(namesShown(handler)).toBe(true);
      handler.setCursor(2);
      expect(detail.isVisible).toBe(true);
      pressInfo(false);
    });

    it("Type Hints: off hides the sentences; high contrast uses its colours", async () => {
      settings.update("display", "moveDetailCard", true);
      game.settings.typeHints(TypeHints.OFF);
      await game.classicMode.startBattle(SpeciesId.MEW);
      const handler = await openFight();
      handler.setCursor(0);
      pressInfo(true);
      expect(getCard(handler).info?.effectiveness).toEqual([]);
      expect(getCard(handler).height).toBe(MOVE_DETAIL_CARD_BASE_HEIGHT);
      pressInfo(false);
      await game.scene.ui.setMode(UiMode.COMMAND, 0);

      game.settings.typeHints(TypeHints.HIGH_CONTRAST);
      const again = await openFight();
      again.setCursor(0);
      pressInfo(true);
      expect(getCard(again).info?.effectiveness[0].color).toBe(getTypeDamageMultiplierColor(0.5, "offense", true));
      pressInfo(false);
    });

    it("moves that cannot be chosen are tagged (no PP, Taunt)", async () => {
      settings.update("display", "moveDetailCard", true);
      await game.classicMode.startBattle(SpeciesId.MEW);
      const player = game.field.getPlayerPokemon();
      player.moveset[0].ppUsed = player.moveset[0].getMovePp();
      player.addTag(BattlerTagType.TAUNT, 3);
      const handler = await openFight();
      handler.setCursor(0);
      pressInfo(true);
      const detail = getCard(handler);
      expect(detail.info?.tags.at(-1)).toMatchObject({ text: card("noPp"), kind: "unusable" });
      expect(detail.info?.ppText).toBe("0/15");
      expect(detail.info?.ppStyle).toBe(TextStyle.MOVE_PP_EMPTY);

      handler.setCursor(2);
      expect(detail.info?.tags.at(-1)).toMatchObject({ text: card("unusable"), kind: "unusable" });
      pressInfo(false);
    });

    it("a Max slot shows the converted move (name, power) with the original move's name and PP", async () => {
      settings.update("display", "moveDetailCard", true);
      await game.classicMode.startBattle(SpeciesId.MEW);
      const player = game.field.getPlayerPokemon();
      game.move.changeMoveset(player, [MoveId.FLAMETHROWER, MoveId.EARTHQUAKE]);
      const slot = new PokemonMove(MoveId.FLAMETHROWER, 3, 0, undefined, { kind: "max", moveId: MoveId.MAX_FLARE });
      player.moveset[0] = slot;
      const handler = await openFight();
      handler.setCursor(0);
      pressInfo(true);
      const info = plainInfo(getCard(handler).info)!;

      expect(info.name).toBe(slot.getName());
      expect(info.name).not.toBe(allMoves[MoveId.FLAMETHROWER].name);
      expect(info.powerText).toBe(`${slot.getMove().power}`);
      expect(info.ppText).toBe("12/15");
      expect(info.accuracyText).toBe(card("sureHit")); // (11-27 QA) a Max move never misses: 필중 as in B / C / E
      expect(info.tags.slice(0, 2)).toEqual([
        card("maxMove"),
        card("fromMove", { moveName: allMoves[MoveId.FLAMETHROWER].name }),
      ]);
      expect(info.description).toBe(slot.getMove().effect);
      pressInfo(false);
    });

    it("a Z slot is tagged Z기술", async () => {
      settings.update("display", "moveDetailCard", true);
      await game.classicMode.startBattle(SpeciesId.MEW);
      const player = game.field.getPlayerPokemon();
      const view = buildMoveView(player, 0);
      const z = { ...view, transformKind: "z" as const, name: "Z" };
      const info = buildMoveDetailCardInfo(z, { pokemon: player, tera: false, revealEffectiveness: true });
      expect(info?.tags[0]).toMatchObject({ text: card("zMove"), kind: "z" });
    });

    it("a Tera command: the Tera STAB power and tag (new type ×1.5, own type ×1.5→×2, the 60 floor)", async () => {
      settings.update("display", "moveDetailCard", true);
      game.override.moveset([MoveId.FLAMETHROWER, MoveId.PSYCHIC, MoveId.EMBER, MoveId.SWORDS_DANCE]);
      await game.classicMode.startBattle(SpeciesId.MEW);
      const player = game.field.getPlayerPokemon();
      player.teraType = PokemonType.FIRE;
      const handler = await openFight(0, Command.TERA);
      handler.setCursor(0);
      pressInfo(true);
      const detail = getCard(handler);

      expect(detail.info).toMatchObject({ powerText: "90", teraPowerText: "135" });
      expect(detail.info?.tags.at(-1)).toMatchObject({ text: card("teraStab", { multiplier: 1.5 }), teraIcon: true });
      // Ember (40) is raised to 60 first: 60 × 1.5
      handler.setCursor(2);
      expect(detail.info).toMatchObject({ powerText: "40", teraPowerText: "90" });
      // not the Tera type: no boost
      handler.setCursor(1);
      expect(detail.info?.teraPowerText).toBeUndefined();
      expect(detail.info?.tags.some(t => t.kind === "tera")).toBe(false);
      pressInfo(false);
      await game.scene.ui.setMode(UiMode.COMMAND, 0);

      // Psychic Tera on a Psychic type: STAB ×1.5 → ×2 (90 → 120)
      player.teraType = PokemonType.PSYCHIC;
      const again = await openFight(0, Command.TERA);
      again.setCursor(1);
      pressInfo(true);
      expect(getCard(again).info).toMatchObject({ powerText: "90", teraPowerText: "120" });
      expect(getCard(again).info?.tags.at(-1)?.text).toBe(card("teraStabUp", { from: 1.5, to: 2 }));
      pressInfo(false);
      await game.scene.ui.setMode(UiMode.COMMAND, 0);

      // a plain FIGHT command shows no Tera boost
      const plainFight = await openFight();
      plainFight.setCursor(1);
      pressInfo(true);
      expect(getCard(plainFight).info?.teraPowerText).toBeUndefined();
      pressInfo(false);
    });

    it("the hovered 강공 / 속공 shows its power, priority and tag; cancel goes back", async () => {
      settings.update("display", "moveDetailCard", true);
      await game.classicMode.startBattle(SpeciesId.MEW);
      const handler = await openFight();
      handler.setCursor(0);
      pressInfo(true);
      const detail = getCard(handler);
      const slot = game.field.getPlayerPokemon().getMoveset()[0];
      const hover = (style: MoveStyle) =>
        (handler as unknown as { showMoveStylePower(s: PokemonMove, m: MoveStyle): void }).showMoveStylePower(
          slot,
          style,
        );

      // the priority each style gives (the game's rule, `Move.getPriority`)
      const priority = (style: MoveStyle) => {
        const p = allMoves[MoveId.FLAMETHROWER].getPriority(game.field.getPlayerPokemon(), true, style);
        return p > 0 ? `+${p}` : `${p}`;
      };
      hover(MoveStyle.STRONG);
      expect(detail.info).toMatchObject({ powerText: "135", priorityText: priority(MoveStyle.STRONG) });
      expect(detail.info?.tags.at(-1)).toMatchObject({
        text: i18next.t("fightUiHandler:moveStyleStrong"),
        kind: "styleStrong",
      });
      hover(MoveStyle.AGILE);
      expect(detail.info).toMatchObject({ powerText: "72", priorityText: "+1" });
      hover(MoveStyle.NORMAL);
      expect(detail.info).toMatchObject({ powerText: "90", priorityText: "0" });
      expect(detail.info?.tags.some(t => t.kind === "styleStrong" || t.kind === "styleAgile")).toBe(false);
      // a cursor move drops the hovered style
      hover(MoveStyle.STRONG);
      handler.setCursor(1);
      handler.setCursor(0);
      expect(detail.info?.powerText).toBe("90");
      pressInfo(false);
    });

    it("A chooses the move with the card open; cancel closes the menu and the card", async () => {
      settings.update("display", "moveDetailCard", true);
      await game.classicMode.startBattle(SpeciesId.MEW);
      let handler = await openFight();
      handler.setCursor(1);
      pressInfo(true);
      const detail = getCard(handler);
      expect(handler.processInput(Button.CANCEL)).toBe(true);
      await vi.waitFor(() => expect(game.scene.ui.mode).toBe(UiMode.COMMAND));
      expect(detail.isVisible).toBe(false);
      pressInfo(false);

      handler = await openFight();
      handler.setCursor(1);
      pressInfo(true);
      expect(detail.isVisible).toBe(true);
      handler.processInput(Button.ACTION);
      expect(game.scene.currentBattle.turnCommands[0]?.move?.move).toBe(MoveId.EARTHQUAKE);
      await vi.waitFor(() => expect(game.scene.ui.mode).not.toBe(UiMode.FIGHT));
      expect(detail.isVisible).toBe(false);
      pressInfo(false);
    });

    it("the legacy theme: the card's texts take the legacy colours", async () => {
      settings.update("display", "moveDetailCard", true);
      settings.update("display", "uiTheme", UiTheme.LEGACY);
      await game.classicMode.startBattle(SpeciesId.MEW);
      const handler = await openFight();
      handler.setCursor(0);
      pressInfo(true);
      const detail = getCard(handler);
      const desc = (detail as unknown as { descText: { color?: string } }).descText;
      expect(desc.color).toBe(getTextColor(TextStyle.MOVE_INFO_CONTENT, false));
      expect(desc.color).toBe("#484848");
      const name = (detail as unknown as { nameText: { color?: string } }).nameText;
      expect(name.color).toBe(getTextColor(TextStyle.WINDOW, false));
      pressInfo(false);
    });
  });

  describe("on both looks", () => {
    it("opens over the table and the classic window with the setting on, never with it off; the names stay", async () => {
      await game.classicMode.startBattle(SpeciesId.MEW);
      const seen: string[] = [];
      for (const styleId of MOVE_WINDOW_STYLE_IDS) {
        for (const on of [true, false]) {
          settings.update("display", "moveDetailCard", on);
          settings.update("display", "moveWindowStyle", styleId);
          const handler = await openFight();
          expect(handler.styleId).toBe(styleId);
          handler.setCursor(0);
          pressInfo(true);
          const open = handler.moveDetailCard?.isVisible ?? false;
          seen.push(`${styleId} ${on ? "on" : "off"}: ${open ? "card" : "-"}`);
          if (open) {
            expect(handler.moveDetailCard?.info?.name).toBe(allMoves[MoveId.FLAMETHROWER].name);
            if (handler.renderer instanceof DefaultMoveWindowRenderer) {
              expect(namesShown(handler)).toBe(true);
            }
            if (handler.renderer instanceof TableMoveWindowRenderer) {
              // the table keeps every column (its own description is not shown under the card)
              expect(handler.renderer.infoShown).toBe(false);
              expect(handler.renderer.rowCells[0].power).not.toBe("");
            }
            // no description box of the look answered the key
            const overlays = game.scene.getInfoToggles(true).filter(t => t instanceof MoveInfoOverlay);
            expect(overlays.every(o => !(o as unknown as { visible: boolean }).visible)).toBe(true);
          }
          handler.processInput(Button.RIGHT);
          pressInfo(false);
          expect(handler.moveDetailCard?.isVisible ?? false).toBe(false);
          await game.scene.ui.setMode(UiMode.COMMAND, 0);
        }
      }
      expect(seen).toEqual(MOVE_WINDOW_STYLE_IDS.flatMap(id => [`${id} on: card`, `${id} off: -`]));
    });
  });

  describe("in a double battle", () => {
    it("the compact card (it covers no foe info box); the target choice after the move is unchanged", async () => {
      settings.update("display", "moveDetailCard", true);
      game.override.battleStyle("double").enemySpecies(SpeciesId.JELLICENT);
      await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.PIKACHU);
      const errors: string[] = [];
      const heights: number[] = [];
      for (const fieldIndex of [0, 1]) {
        game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
          game.scene.ui.setMode(UiMode.FIGHT, fieldIndex).catch(e => errors.push(`open ${fieldIndex}: ${e}`));
        });
        game.onNextPrompt("CommandPhase", UiMode.FIGHT, () => {
          try {
            const handler = fight();
            handler.setCursor(0); // Flamethrower: one target, so the target choice follows
            pressInfo(true);
            const detail = getCard(handler);
            // the facts keep one effectiveness line per foe; the compact card draws none (the table's columns and the
            // classic look's flyouts show them)
            expect(detail.info?.effectiveness).toHaveLength(2);
            expect(detail.compact).toBe(true);
            heights.push(detail.height);
            // A with the info key still held: the menu (and the card) close for the target choice
            handler.processInput(Button.ACTION);
          } catch (e) {
            errors.push(`fight ${fieldIndex}: ${e}`);
          }
        });
        game.onNextPrompt("SelectTargetPhase", UiMode.TARGET_SELECT, () => {
          try {
            expect(fight().moveDetailCard?.isVisible).toBe(false);
            // the info key in the target choice does not bring the card back
            pressInfo(true);
            expect(fight().moveDetailCard?.isVisible).toBe(false);
            pressInfo(false);
            game.scene.ui.getHandler().processInput(Button.ACTION);
          } catch (e) {
            errors.push(`target ${fieldIndex}: ${e}`);
          }
        });
      }
      await game.phaseInterceptor.to("TurnStartPhase", false);

      expect(errors).toEqual([]);
      expect(heights).toEqual([0, 1].map(() => MOVE_DETAIL_CARD_COMPACT_HEIGHT));
      for (const i of [0, 1]) {
        expect(game.scene.currentBattle.turnCommands[i]?.move?.move).toBe(MoveId.FLAMETHROWER);
        expect(game.scene.currentBattle.turnCommands[i]?.targets).toHaveLength(1);
      }
    });

    // Local fork (2026-11-27 review): holding the info key shows the stat changes in the foes' info boxes; the full card
    // (87 px with two foes) covered the second foe's box whole. Its top now stays under every shown foe box
    it("covers no foe info box in either theme or look; full again once the lower foe's box is gone", async () => {
      settings.update("display", "moveDetailCard", true);
      game.override.battleStyle("double");
      await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.PIKACHU);
      const foes = game.scene.getEnemyField();
      expect(foes[1].getBattleInfo().y).toBeGreaterThan(foes[0].getBattleInfo().y); // the second foe's box is lower
      const seen: string[] = [];
      for (const theme of [UiTheme.DEFAULT, UiTheme.LEGACY]) {
        settings.update("display", "uiTheme", theme);
        const boxBottom = theme === UiTheme.LEGACY ? FOE_INFO_BOX_BOTTOM.legacy : FOE_INFO_BOX_BOTTOM.normal;
        for (const styleId of MOVE_WINDOW_STYLE_IDS) {
          settings.update("display", "moveWindowStyle", styleId);
          const handler = await openFight();
          for (const cursor of [0, 1, 2, 3]) {
            handler.setCursor(cursor);
            pressInfo(true);
            const detail = getCard(handler);
            const top = MOVE_DETAIL_CARD_BOTTOM - detail.height;
            for (const foe of foes) {
              expect(top, `${theme} ${styleId} ${cursor}`).toBeGreaterThanOrEqual(foe.getBattleInfo().y + boxBottom);
            }
            expect(detail.compact).toBe(true);
            // the room is what the second foe's box leaves: 57.5 px (54.5 in the legacy theme, its box is taller)
            expect(getMoveDetailCardRoom()).toBe(MOVE_DETAIL_CARD_BOTTOM - (foes[1].getBattleInfo().y + boxBottom));
            expect(getMoveDetailCardRoom()).toBeGreaterThanOrEqual(MOVE_DETAIL_CARD_COMPACT_HEIGHT);
            seen.push(`${detail.height}`);
            pressInfo(false);
          }
          await game.scene.ui.setMode(UiMode.COMMAND, 0);
        }
      }
      expect(new Set(seen)).toEqual(new Set([`${MOVE_DETAIL_CARD_COMPACT_HEIGHT}`]));

      // the lower foe fainted (its box hidden, no replacement): the full card with the other foe's effectiveness line
      for (const theme of [UiTheme.DEFAULT, UiTheme.LEGACY]) {
        settings.update("display", "uiTheme", theme);
        foes[1].hp = 0;
        foes[1].getBattleInfo().setVisible(false);
        const handler = await openFight();
        handler.setCursor(0);
        pressInfo(true);
        const detail = getCard(handler);
        expect(detail.info?.effectiveness).toHaveLength(1);
        expect(detail.compact).toBe(false);
        expect(detail.height).toBe(MOVE_DETAIL_CARD_BASE_HEIGHT + MOVE_DETAIL_LINE_HEIGHT);
        const boxBottom = theme === UiTheme.LEGACY ? FOE_INFO_BOX_BOTTOM.legacy : FOE_INFO_BOX_BOTTOM.normal;
        expect(MOVE_DETAIL_CARD_BOTTOM - detail.height).toBeGreaterThanOrEqual(foes[0].getBattleInfo().y + boxBottom);
        pressInfo(false);
        await game.scene.ui.setMode(UiMode.COMMAND, 0);
      }
    });
  });

  describe("long texts fit (game font widths)", () => {
    it("measures like the game font (Hangul 11, Latin 6 at 96 px)", () => {
      expect(estimateTextWidth("하늘을태우는멸망의빛", 96)).toBe(110);
      expect(estimateTextWidth("섀도애로우즈스트라이크", 96)).toBe(121);
      expect(estimateTextWidth("PP 12/15", 96)).toBe(45);
    });

    it("every move name fits the name room (Korean and English), the longest ones made smaller or squeezed", () => {
      const ko = JSON.parse(readFileSync("locales/ko/move.json", "utf8")) as Record<string, { name?: string }>;
      const names = [...Object.values(ko).map(m => m.name ?? ""), ...allMoves.map(m => m.name)];
      for (const name of names) {
        const fit = fitName(name, MOVE_DETAIL_NAME_ROOM);
        expect(fit.width, name).toBeLessThanOrEqual(MOVE_DETAIL_NAME_ROOM + 1e-6);
      }
      expect(fitName("드래곤애로", MOVE_DETAIL_NAME_ROOM)).toMatchObject({ fontPx: 96, scaleX: 1 });
      const shadow = fitName("섀도애로우즈스트라이크", MOVE_DETAIL_NAME_ROOM);
      expect(shadow.fontPx).toBe(64);
      expect(shadow.scaleX).toBeGreaterThan(0.9);
      expect(fitName("하늘을태우는멸망의빛", MOVE_DETAIL_NAME_ROOM).scaleX).toBeGreaterThanOrEqual(0.9);
    });

    it("every description wraps inside the card, and the tags always fit one line", () => {
      const ko = JSON.parse(readFileSync("locales/ko/move.json", "utf8")) as Record<string, { effect?: string }>;
      const texts = [...Object.values(ko).map(m => m.effect ?? ""), ...allMoves.map(m => m.effect ?? "")];
      for (const text of texts) {
        for (const line of wrapText(text, 56, MOVE_DETAIL_LINE_ROOM)) {
          expect(estimateTextWidth(line, 56), line).toBeLessThanOrEqual(MOVE_DETAIL_LINE_ROOM + 1e-6);
        }
      }
      const tags = [
        { text: card("maxMove"), kind: "max" as const, keep: 90 },
        { text: card("fromMove", { moveName: "섀도애로우즈스트라이크" }), kind: "plain" as const, keep: 15 },
        { text: card("special"), kind: "special" as const, keep: 80 },
        { text: card("noContact"), kind: "plain" as const, keep: 30 },
        { text: card("targetAllOthers"), kind: "plain" as const, keep: 40 },
        { text: "Burn 100%", kind: "effect" as const, keep: 60 },
        { text: card("teraStabUp", { from: 1.5, to: 2 }), kind: "tera" as const, keep: 95, teraIcon: true },
        { text: card("unusable"), kind: "unusable" as const, keep: 100 },
      ];
      const placed = layoutTags(tags);
      const last = placed.at(-1)!;
      expect(last.x + last.width).toBeLessThanOrEqual(MOVE_DETAIL_LINE_ROOM);
      // the least important go first
      const kept = placed.map(p => p.tag.keep);
      expect(kept).toContain(100);
      expect(kept).toContain(95);
      expect(kept).toContain(90);
    });

    it("the card sits above the menu window, inside the screen", async () => {
      settings.update("display", "moveDetailCard", true);
      await game.classicMode.startBattle(SpeciesId.MEW);
      const handler = await openFight();
      handler.setCursor(0);
      pressInfo(true);
      const detail = getCard(handler);
      expect(MOVE_DETAIL_CARD_BOTTOM).toBe(-47);
      expect(MOVE_DETAIL_CARD_WIDTH).toBeLessThanOrEqual(game.scene.scaledCanvas.width);
      expect(MOVE_DETAIL_CARD_BOTTOM - detail.height).toBeGreaterThan(-game.scene.scaledCanvas.height);
      expect(detail.descLines.length).toBeGreaterThan(0);
      // (11-27 review) the full card in a single battle: under the foe's info box, also the legacy theme's taller one
      expect(detail.compact).toBe(false);
      expect(detail.info?.effectiveness).toHaveLength(1);
      expect(MOVE_DETAIL_CARD_BOTTOM - detail.height).toBeGreaterThanOrEqual(
        game.scene.getEnemyField()[0].getBattleInfo().y + FOE_INFO_BOX_BOTTOM.legacy,
      );
      pressInfo(false);
    });
  });
});
