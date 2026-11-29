// Local fork (2026-11-27): the Triple Battle challenge's one-row info strips (더블·트리플 C단계; plan
// docs/더블_트리플_챌린지_계획_20261126.md). The user's decision: three slim one-row strips per side (status, name,
// gender, Lv, HP bar; 13 px), opened into the double battle's boxes while the stats key is held. These tests check the
// layout tables (battle-info-strips.ts), `BattleInfo.setTripleSlot` on the real triple field (each slot's strip, opening
// and closing on the stats key, a boss's strip with dividers, the name fitted to the strip, leaving the strip), the
// move detail card against the strips, and that the single and double battles' boxes keep their old numbers.
//
// The headless mocks do not move text and the tween mock never moves anything (it only completes): positions are read
// from the battle info containers (real Phaser containers) and the fields the layouts set.

import { settings } from "#app/global-settings-manager";
import { Gender } from "#data/gender";
import { getPokemonTitle } from "#data/pokemon-marks";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { MoveId } from "#enums/move-id";
import { PokemonMark } from "#enums/pokemon-mark";
import { SpeciesId } from "#enums/species-id";
import { TypeHints } from "#enums/type-hints";
import { UiMode } from "#enums/ui-mode";
import type { Pokemon } from "#field/pokemon";
import { GameManager } from "#test/framework/game-manager";
import { type BattleInfo, noteMoveDetailCard } from "#ui/battle-info";
import {
  BOSS_SHOW_SHIFT,
  getExpandingStripSlots,
  getMoveDetailCardTop,
  getTripleExpandedRows,
  getTripleStripRect,
  type StripSide,
  TRIPLE_EXPANDED_POSITIONS,
  TRIPLE_STRIP_HEIGHT,
  TRIPLE_STRIP_LAYOUT,
  TRIPLE_STRIP_POSITIONS,
  TRIPLE_STRIP_WIDTH,
  type TripleSlot,
} from "#ui/battle-info-strips";
import type { FightUiHandler } from "#ui/fight-ui-handler";
import {
  MOVE_DETAIL_CARD_BOTTOM,
  MOVE_DETAIL_CARD_COMPACT_HEIGHT,
  type MoveDetailCard,
} from "#ui/move-window/move-detail-card";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

const SLOTS: TripleSlot[] = [0, 1, 2];
const SIDES: StripSide[] = ["player", "enemy"];
/** The screen's field UI: y = 0 is the bottom, the message window takes the bottom 48 px */
const SCREEN_TOP = -180;
const MESSAGE_TOP = -48;
/** The compact card's top (it is what a triple battle gets) */
const COMPACT_CARD_TOP = MOVE_DETAIL_CARD_BOTTOM - MOVE_DETAIL_CARD_COMPACT_HEIGHT;

describe("UI - the Triple Battle challenge's info strips (stage C)", () => {
  describe("the layout tables", () => {
    it("puts three 136x13 strips per side 14 px apart, stair-stepped like the double battle's boxes, on screen", () => {
      for (const side of SIDES) {
        const rects = SLOTS.map(slot => getTripleStripRect(side, slot));
        for (const [i, r] of rects.entries()) {
          expect(r.right - r.left, `${side} ${i}`).toBe(TRIPLE_STRIP_WIDTH);
          expect(r.bottom - r.top, `${side} ${i}`).toBe(TRIPLE_STRIP_HEIGHT);
          expect(r.left, `${side} ${i}`).toBeGreaterThanOrEqual(0);
          expect(r.right, `${side} ${i}`).toBeLessThanOrEqual(320);
          expect(r.top, `${side} ${i}`).toBeGreaterThanOrEqual(SCREEN_TOP + 24); // under the item bar
          expect(r.bottom, `${side} ${i}`).toBeLessThanOrEqual(MESSAGE_TOP);
          // every corner on a whole pixel (the strip texture is drawn pixel for pixel)
          expect(Number.isInteger(r.top) && Number.isInteger(r.left), `${side} ${i}`).toBe(true);
          if (i > 0) {
            expect(r.top - rects[i - 1].top, `${side} ${i}`).toBe(14);
            // lower slots step right on the player's side and left on the foes', as in a double battle
            expect(r.right - rects[i - 1].right, `${side} ${i}`).toBe(side === "player" ? 4 : -4);
          }
        }
      }
      // the survey's numbers: the foes' strips end at screen y 65, the player's start at 90
      expect(getTripleStripRect("enemy", 2).bottom - SCREEN_TOP).toBe(65);
      expect(getTripleStripRect("player", 0).top - SCREEN_TOP).toBe(90);
      expect(getTripleStripRect("player", 2).bottom).toBe(-49);
    });

    it("keeps the strip's parts apart: the name, then Lv (or the status in its place), then the bar's slot", () => {
      const L = TRIPLE_STRIP_LAYOUT;
      const left = -TRIPLE_STRIP_WIDTH;
      // the name starts inside the strip's slanted end, the bar's slot (2 px of frame each side) ends before the other
      expect(L.nameX - left).toBe(4);
      expect(L.hpBarX + 48 + 2).toBeLessThanOrEqual(-4);
      // "Lv" (8 px, ending 5.5 px right of the level container) and three digits end before the slot's frame (local
      // fork 2026-11-28: the digits at 5/6, 6.67 px each, so Lv stands 4 px further right; ui-small-fixes-1128)
      const lvLeft = L.levelX + 5.5 - 8;
      const digitsRight = L.levelX + L.levelDigitsX + 3 * L.levelDigitPitch;
      expect(digitsRight).toBeCloseTo(-57.5, 9);
      expect(digitsRight).toBeLessThan(L.hpBarX - 2);
      // the status (20x8) takes Lv's place, inside the same room
      expect(L.statusX).toBeGreaterThanOrEqual(lvLeft);
      expect(L.statusX + 20).toBeLessThanOrEqual(digitsRight);
      // the name gets the room before Lv (39 px with the gender symbol; 35 before the digits were drawn at 5/6)
      expect(lvLeft - 1.5 - L.nameX - 6).toBe(39);
      // the bar's two rows sit on whole pixels at the strip's middle (rows 6-7 of 13)
      expect(L.hpBarY + TRIPLE_STRIP_HEIGHT / 2).toBe(6);
      expect(L.statusY + TRIPLE_STRIP_HEIGHT / 2 + 4).toBe(TRIPLE_STRIP_HEIGHT / 2);
    });

    it("opens every strip without the card, and no foe's strip whose box would reach under it or cover a closed strip", () => {
      for (const legacy of [false, true]) {
        for (const side of SIDES) {
          expect(getExpandingStripSlots(side, SLOTS, null, legacy), `${side} ${legacy}`).toEqual(SLOTS);
          expect(getExpandingStripSlots(side, [2, 0], null, legacy), `${side} ${legacy}`).toEqual([0, 2]);
        }
        // the player's side ignores the card (it covers the screen's left part only)
        expect(getExpandingStripSlots("player", SLOTS, COMPACT_CARD_TOP, legacy)).toEqual(SLOTS);
        // the foes' third box would reach under the compact card; the second would then cover the third's strip, and
        // the first the second's
        expect(getTripleExpandedRows("enemy", 2, legacy)[1]).toBeGreaterThan(COMPACT_CARD_TOP);
        expect(getExpandingStripSlots("enemy", SLOTS, COMPACT_CARD_TOP, legacy)).toEqual([]);
        // a single foe's first strip opens (nothing to cover); a lone third does not (the card)
        expect(getExpandingStripSlots("enemy", [0], COMPACT_CARD_TOP, legacy)).toEqual([0]);
        expect(getExpandingStripSlots("enemy", [2], COMPACT_CARD_TOP, legacy)).toEqual([]);
      }
    });

    it("stacks the opened boxes by slot without overlap, each on screen", () => {
      for (const legacy of [false, true]) {
        for (const side of SIDES) {
          const rows = SLOTS.map(slot => getTripleExpandedRows(side, slot, legacy));
          for (const [i, [top, bottom]] of rows.entries()) {
            // no higher than the double battle's first foe box (the legacy one's outer line starts at y 23.5)
            expect(top, `${side} ${i} ${legacy}`).toBeGreaterThanOrEqual(-141 + (legacy ? -15.5 : -13.5));
            expect(bottom, `${side} ${i} ${legacy}`).toBeLessThanOrEqual(MESSAGE_TOP);
            if (i > 0) {
              // rows are [top, bottom): a box may start on the row the one above ends at
              expect(top, `${side} ${i} ${legacy}`).toBeGreaterThanOrEqual(rows[i - 1][1]);
            }
          }
        }
      }
      // the foes' boxes stay right of the screen's left edge (the mini box's art is 120 of its 130 px)
      for (const legacy of ["normal", "legacy"] as const) {
        for (const [x] of TRIPLE_EXPANDED_POSITIONS[legacy].enemy) {
          expect(x - 130).toBeGreaterThanOrEqual(0);
        }
      }
    });
  });

  describe("in battle", () => {
    let phaserGame: Phaser.Game;
    let game: GameManager;

    beforeAll(() => {
      phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
    });

    beforeEach(() => {
      game = new GameManager(phaserGame);
      game.override
        .battleType(BattleType.WILD)
        .startingWave(3)
        .ability(AbilityId.BALL_FETCH)
        .startingLevel(50)
        .enemySpecies(SpeciesId.SNORLAX)
        .enemyLevel(50)
        .enemyAbility(AbilityId.BALL_FETCH)
        .enemyMoveset(MoveId.SPLASH)
        .moveset([MoveId.FLAMETHROWER, MoveId.THUNDERBOLT, MoveId.EARTHQUAKE, MoveId.SHADOW_BALL]);
    });

    afterEach(() => {
      noteMoveDetailCard(null);
      settings.update("display", "moveWindowStyle", "classic");
      settings.update("display", "moveDetailCard", false);
    });

    const infoOf = (pokemon: Pokemon) => pokemon.getBattleInfo() as BattleInfo;
    /** A protected field or method of an info */
    const peek = <T>(info: BattleInfo, key: string): T => (info as unknown as Record<string, T>)[key];
    const sideOf = (pokemon: Pokemon): StripSide => (pokemon.isPlayer() ? "player" : "enemy");
    const home = (pokemon: Pokemon) => (pokemon.isPlayer() ? 310 : 140);
    const field = () => [...game.scene.getPlayerField(), ...game.scene.getEnemyField()];

    /** Check that each Pokémon's info shows the closed strip of its slot */
    function expectStrips(): void {
      for (const pokemon of field()) {
        const info = infoOf(pokemon);
        const slot = pokemon.getFieldIndex() as TripleSlot;
        const label = `${sideOf(pokemon)} ${slot}`;
        expect(info.getTripleSlot(), label).toBe(slot);
        expect(info.isTripleStripExpanded(), label).toBe(false);
        const [x, y] = TRIPLE_STRIP_POSITIONS[sideOf(pokemon)][slot];
        expect(info.y, label).toBe(y);
        expect(info.getBaseY(), label).toBe(y);
        // the container keeps the double battle box's x (the show / hide slides start from it); the parts move
        const dx = x - home(pokemon) - (pokemon.isBoss() ? BOSS_SHOW_SHIFT : 0);
        expect(peek<number>(info, "stripDx"), label).toBe(dx);
        expect(peek<number>(info, "nameTextBaseX"), label).toBe(TRIPLE_STRIP_LAYOUT.nameX + dx);
        expect(peek<number>(info, "baseLvContainerX"), label).toBe(TRIPLE_STRIP_LAYOUT.levelX + dx);
        expect(info.getTripleStripBottom(), label).toBe(y + TRIPLE_STRIP_HEIGHT / 2);
      }
    }

    it("gives each of the six Pokémon the strip of its slot", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.CHARIZARD, SpeciesId.PIKACHU);
      expect(game.scene.currentBattle.getBattlerCount()).toBe(3);
      expect(field()).toHaveLength(6);
      expectStrips();
      // the player's boxes are the mini ones (the stats key opens those)
      for (const pokemon of game.scene.getPlayerField()) {
        expect(peek<boolean>(infoOf(pokemon), "mini")).toBe(true);
      }
    });

    it("opens the strips into the double battle's boxes while the stats key is held, stacked by slot", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.CHARIZARD, SpeciesId.PIKACHU);
      const legacy = settings.isLegacyTheme ? "legacy" : "normal";

      game.scene.uiInputs.buttonStats(true);
      for (const pokemon of field()) {
        const info = infoOf(pokemon);
        const slot = pokemon.getFieldIndex() as TripleSlot;
        const label = `${sideOf(pokemon)} ${slot}`;
        expect(info.isTripleStripExpanded(), label).toBe(true);
        const [x, y] = TRIPLE_EXPANDED_POSITIONS[legacy][sideOf(pokemon)][slot];
        expect(info.y, label).toBe(y);
        expect(peek<number>(info, "stripDx"), label).toBe(x - home(pokemon));
        // the double battle box's name row (from its own left end), moved with the box
        const nameLeft = pokemon.isPlayer() ? -115 : -124;
        expect(peek<number>(info, "nameTextBaseX"), label).toBe(nameLeft + x - home(pokemon));
        // the strip's bottom is still where the card is kept above
        expect(info.getTripleStripBottom(), label).toBe(getTripleStripRect(sideOf(pokemon), slot).bottom);
      }

      game.scene.uiInputs.buttonStats(false);
      expectStrips();
    });

    it("keeps the foes' strips closed under the move detail card, and opens them when it closes", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.CHARIZARD, SpeciesId.PIKACHU);
      noteMoveDetailCard(COMPACT_CARD_TOP);
      game.scene.uiInputs.buttonStats(true);
      for (const pokemon of game.scene.getEnemyField()) {
        expect(infoOf(pokemon).isTripleStripExpanded(), `enemy ${pokemon.getFieldIndex()}`).toBe(false);
      }
      for (const pokemon of game.scene.getPlayerField()) {
        expect(infoOf(pokemon).isTripleStripExpanded(), `player ${pokemon.getFieldIndex()}`).toBe(true);
      }
      // the card closes while the key is still held (e.g. the cursor on an empty move): the foes' strips open
      noteMoveDetailCard(null);
      for (const pokemon of game.scene.getEnemyField()) {
        expect(infoOf(pokemon).isTripleStripExpanded(), `enemy ${pokemon.getFieldIndex()}`).toBe(true);
      }
      // and close again when it comes back
      noteMoveDetailCard(COMPACT_CARD_TOP);
      for (const pokemon of game.scene.getEnemyField()) {
        expect(infoOf(pokemon).isTripleStripExpanded(), `enemy ${pokemon.getFieldIndex()}`).toBe(false);
      }
      game.scene.uiInputs.buttonStats(false);
      noteMoveDetailCard(null);
      expectStrips();
    });

    it("shows the compact move detail card below every foe's strip, with the strips closed (coversFoeBox)", async () => {
      settings.update("display", "moveWindowStyle", "table");
      settings.update("display", "moveDetailCard", true);
      game.settings.typeHints(TypeHints.ON);
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.CHARIZARD, SpeciesId.PIKACHU);
      await game.scene.ui.setMode(UiMode.FIGHT, 0);
      const fight = game.scene.ui.handlers[UiMode.FIGHT] as FightUiHandler;
      fight.setCursor(0);

      game.scene.uiInputs.buttonStats(true);
      const card = fight.moveDetailCard as MoveDetailCard;
      expect(card).not.toBeNull();
      expect(card.isVisible).toBe(true);
      expect(card.compact).toBe(true);
      expect(card.height).toBe(MOVE_DETAIL_CARD_COMPACT_HEIGHT);
      const top = MOVE_DETAIL_CARD_BOTTOM - card.height;
      expect(getMoveDetailCardTop()).toBe(top);
      for (const foe of game.scene.getEnemyField()) {
        const info = infoOf(foe);
        expect(info.visible).toBe(true);
        // coversFoeBox, for strips: the card's top is below the strip, which stays closed
        const bottom = info.getTripleStripBottom() as number;
        expect(top, `foe ${foe.getFieldIndex()}`).toBeGreaterThanOrEqual(bottom);
        expect(info.isTripleStripExpanded(), `foe ${foe.getFieldIndex()}`).toBe(false);
      }
      // the card's cursor moves keep it there
      fight.setCursor(1);
      expect(card.isVisible).toBe(true);
      expect(game.scene.getEnemyField().some(foe => infoOf(foe).isTripleStripExpanded())).toBe(false);

      game.scene.uiInputs.buttonStats(false);
      expect(card.isVisible).toBe(false);
      expect(getMoveDetailCardTop()).toBeNull();
      expectStrips();
    });

    it("draws a boss's strip in its slot (shifted for the boss slide) with dividers on the 48-px bar", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.CHARIZARD, SpeciesId.PIKACHU);
      const boss = game.scene.getEnemyField()[1];
      boss.setBoss(true, 4);
      boss.initBattleInfo();
      const info = infoOf(boss);
      expect(peek<boolean>(info, "boss")).toBe(true);
      expect(info.getTripleSlot()).toBe(1);
      // the strip stays in its slot: Pokemon.showInfo shows a boss's box 48 px right of its place
      expect(peek<number>(info, "stripDx")).toBe(TRIPLE_STRIP_POSITIONS.enemy[1][0] - 140 - BOSS_SHOW_SHIFT);
      expect(info.y).toBe(TRIPLE_STRIP_POSITIONS.enemy[1][1]);
      expect(peek<unknown[]>(info, "hpBarSegmentDividers")).toHaveLength(3);
      expectStrips();

      // opened, the boss box (its long bar, its dividers) stands where a double battle's boss box would
      game.scene.uiInputs.buttonStats(true);
      expect(info.isTripleStripExpanded()).toBe(true);
      expect(peek<number>(info, "stripDx")).toBe(TRIPLE_EXPANDED_POSITIONS.normal.enemy[1][0] - 140);
      expect(peek<unknown[]>(info, "hpBarSegmentDividers")).toHaveLength(3);
      game.scene.uiInputs.buttonStats(false);
      expectStrips();

      // a boss no more (its segments gone)
      boss.setBoss(false);
      boss.initBattleInfo();
      expect(peek<boolean>(info, "boss")).toBe(false);
      expect(peek<unknown[]>(info, "hpBarSegmentDividers")).toHaveLength(0);
      expectStrips();
    });

    it("fits the name to the strip's room (no title, icons only if they fit) and the box's again when opened", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.CHARIZARD, SpeciesId.PIKACHU);
      for (const pokemon of [game.scene.getPlayerField()[1], game.scene.getEnemyField()[2]]) {
        const info = infoOf(pokemon);
        const limit = () => peek<(p: Pokemon) => number>(info, "getNameWidthLimit").call(info, pokemon);
        pokemon.marks = [PokemonMark.RARE_MARK];
        pokemon.equippedMark = PokemonMark.RARE_MARK;
        expect(getPokemonTitle(pokemon)).not.toBe("");
        pokemon.gender = Gender.MALE;
        pokemon.level = 50;
        // (local fork 2026-11-28: 4 px more since the level's digits are drawn at 5/6; ui-small-fixes-1128)
        expect(limit()).toBe(39);
        pokemon.level = 1000; // a fourth digit moves Lv one digit (6.67 px at 5/6) left
        expect(limit()).toBeCloseTo(39 - 20 / 3, 9);
        pokemon.level = 50;
        pokemon.gender = Gender.GENDERLESS;
        expect(limit()).toBe(45);
        // the strip drops the title; the opened box shows it again
        expect(peek<(p: Pokemon) => string>(info, "getShownTitle").call(info, pokemon)).toBe("");
        game.scene.uiInputs.buttonStats(true);
        expect(peek<(p: Pokemon) => string>(info, "getShownTitle").call(info, pokemon)).toBe(getPokemonTitle(pokemon));
        expect(limit()).toBeGreaterThan(45);
        game.scene.uiInputs.buttonStats(false);
      }
    });

    it("comes back to the double battle's box exactly when the strip is left (a lone survivor at the centre)", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.CHARIZARD, SpeciesId.PIKACHU);
      const player = game.scene.getPlayerField()[0];
      const info = infoOf(player);
      info.setTripleSlot(null);
      // the box it was given before the strip: the full one (it was forced to the mini one only for the strip)
      expect(info.getTripleSlot()).toBeNull();
      expect(peek<boolean>(info, "mini")).toBe(false);
      expect(info.y).toBe(-72);
      expect(peek<number>(info, "nameTextBaseX")).toBe(-115);
      expect(peek<number>(info, "baseLvContainerX")).toBe(-41);
      // setMini / setOffset while the strip shows wait for it to be left
      info.setTripleSlot(2);
      info.setMini(true);
      info.setOffset(true);
      expect(info.y).toBe(TRIPLE_STRIP_POSITIONS.player[2][1]);
      info.setTripleSlot(null);
      expect(peek<boolean>(info, "mini")).toBe(true);
      expect(peek<boolean>(info, "offset")).toBe(true);
      expect(info.y).toBe(-72 - 12 + 27);
      expect(peek<number>(info, "nameTextBaseX")).toBe(-115);

      const foe = game.scene.getEnemyField()[1];
      const foeInfo = infoOf(foe);
      foeInfo.setTripleSlot(null);
      expect(foeInfo.y).toBe(-141);
      expect(peek<number>(foeInfo, "nameTextBaseX")).toBe(-124);
      expect(peek<number>(foeInfo, "baseLvContainerX")).toBe(-50);
    });

    describe("single and double battles keep their boxes", () => {
      /** The base x the tween mock leaves `showInfo`'s slide on (it never runs a tween): 150 px out */
      const shownX = (pokemon: Pokemon, x: number) => x + (pokemon.isPlayer() ? 150 : -150);

      it("in a single battle", async () => {
        game.override.battleStyle("single");
        await game.classicMode.startBattle(SpeciesId.MEW);
        const player = game.field.getPlayerPokemon();
        const enemy = game.field.getEnemyPokemon();
        for (const [pokemon, x, y, nameX, lvX] of [
          [player, 310, -72, -115, -41],
          [enemy, 140, -141, -124, -50],
        ] as const) {
          const info = infoOf(pokemon);
          expect(info.getTripleSlot()).toBeNull();
          expect(info.getTripleStripBottom()).toBeUndefined();
          expect(info.x).toBe(shownX(pokemon, x));
          expect(info.y).toBe(y);
          expect(info.getBaseY()).toBe(y);
          expect(peek<number>(info, "nameTextBaseX")).toBe(nameX);
          expect(peek<number>(info, "baseLvContainerX")).toBe(lvX);
        }
        // the stats key fades the stat changes in, as before (no strip to open)
        game.scene.uiInputs.buttonStats(true);
        expect(infoOf(player).isTripleStripExpanded()).toBe(false);
        expect(infoOf(player).y).toBe(-72);
        game.scene.uiInputs.buttonStats(false);
        // the game's name room (custom-alpha-pokemon's numbers)
        player.gender = Gender.MALE;
        const limit = (level: number) => {
          player.level = level;
          return peek<(p: Pokemon) => number>(infoOf(player), "getNameWidthLimit").call(infoOf(player), player);
        };
        expect([5, 50, 100, 1000].map(limit)).toEqual([64, 62, 54, 46]);
      });

      it("in a double battle", async () => {
        game.override.battleStyle("double");
        await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.CHARIZARD);
        const expected = [
          // [x, y, nameTextBaseX, baseLvContainerX] by field index: the mini boxes, the second offset
          { player: [310, -84, -115, -41], enemy: [140, -141, -124, -50] },
          { player: [320, -57, -115, -41], enemy: [130, -114, -124, -50] },
        ];
        for (const pokemon of field()) {
          const info = infoOf(pokemon);
          const [x, y, nameX, lvX] = expected[pokemon.getFieldIndex()][sideOf(pokemon)];
          const label = `${sideOf(pokemon)} ${pokemon.getFieldIndex()}`;
          expect(info.getTripleSlot(), label).toBeNull();
          expect(info.x, label).toBe(shownX(pokemon, x));
          expect(info.y, label).toBe(y);
          expect(peek<number>(info, "nameTextBaseX"), label).toBe(nameX);
          expect(peek<number>(info, "baseLvContainerX"), label).toBe(lvX);
        }
        // the card's room: the second foe's mini box (as before the strips)
        settings.update("display", "moveDetailCard", true);
        game.scene.uiInputs.buttonStats(true);
        for (const pokemon of field()) {
          expect(infoOf(pokemon).isTripleStripExpanded()).toBe(false);
        }
        game.scene.uiInputs.buttonStats(false);
      });
    });
  });
});
