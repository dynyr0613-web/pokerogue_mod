// Local fork (2026-11-27 night): the second round of the triple battle's giant layouts (docs/트리플_화면_20261127/
// 거인_배치_2차, giant_tables.json from tools/triple_ui/giant_layouts_v2.py). The user's decisions: "우리만 다이맥스가 있고,
// 적은 다이맥스가 없는 상황의 트리플배틀도 또 다른 배치가 되도록" + "다이맥스 포켓몬이 어디 있느냐에 따라 포켓몬 배치도 다
// 다르게" + "0.75배 (P5)" (P5: giants only on the player's side), feet tables by where the giants stand in P5 and D3, the
// G-Max nudges (Snorlax lower, Lapras to the left), and the trainer who spoke small and off its spot after a giant's
// wave. Covered here: the mode pick, the tables per pattern, the corrections, the P5 size and platform, the transitions
// in one counter with an exact way back, the recall before a trainer wave, the target columns, and that single /
// double battles never leave the plain layout.

import type { SpeciesFormChange } from "#data/pokemon-forms";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { Button } from "#enums/buttons";
import { FieldPosition } from "#enums/field-position";
import { MoveId } from "#enums/move-id";
import { PokeballType } from "#enums/pokeball";
import { SpeciesFormKey } from "#enums/species-form-key";
import { SpeciesId } from "#enums/species-id";
import { UiMode } from "#enums/ui-mode";
import {
  ARENA_BASE_REST,
  applyTripleFieldLayout,
  D3_ENEMY_SCREEN_FEET,
  D3_PLAYER_SCREEN_FEET,
  FIELD_CENTER_FEET,
  fieldPointFromScreen,
  fieldZoomFor,
  followFieldInGiantLayout,
  GIANT_PATTERNS,
  type GiantPattern,
  GMAX_SPRITE_CORRECTIONS,
  GROUND_HOME,
  giantCorrectionKey,
  giantPatternOf,
  layoutDisplayScale,
  layoutGroundTransform,
  layoutSlotOf,
  layoutSpotOffset,
  legacyFieldZoom,
  P5_LONE_GIANT_FEET,
  P5_PLAYER_DISPLAY_SCALE,
  P5_PLAYER_GROUND,
  P5_PLAYER_SCREEN_FEET,
  PLAIN_TRIPLE_LAYOUT,
  placeTrainerForWideShow,
  restoreTrainerAfterWideShow,
  sameTripleLayout,
  screenPointFromField,
  TRIPLE_LAYOUT_MIN_SPAN,
  TRIPLE_SLOT_OFFSETS,
  TRIPLE_WIDE_SCREEN_FEET,
  TRIPLE_WIDE_ZOOM,
  type TripleFieldLayout,
  tripleFieldLayoutFor,
  tripleLayoutField,
  tripleLayoutModeFor,
  tripleLayoutSpan,
  tripleWideGroundTransform,
  wideStatArrowOrigin,
  wideTrainerSlideFactor,
  wideTransitionShare,
} from "#field/battle-slot-layout";
import type { Pokemon } from "#field/pokemon";
import { NextEncounterPhase } from "#phases/next-encounter-phase";
import { PartyReorderSwitchPhase } from "#phases/party-reorder-switch-phase";
import { GameManager } from "#test/framework/game-manager";
import { getTargetColumnX, type TargetSelectUiHandler } from "#ui/target-select-ui-handler";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { PLAYER, PLAYER_2, PLAYER_3, ENEMY, ENEMY_2, ENEMY_3 } = BattlerIndex;
const SLOTS = [0, 1, 2] as const;
const POSITIONS = [FieldPosition.TRIPLE_LEFT, FieldPosition.TRIPLE_CENTER, FieldPosition.TRIPLE_RIGHT] as const;

/** A stand-in for a Pokémon on the field, for the pure layout pick (11-28: `onField` false for one not sent out yet) */
function fieldMon(
  id: number,
  player: boolean,
  slot: 0 | 1 | 2 | null,
  scale: number,
  spriteId = `${player ? "back__" : ""}143`,
  { onField = true, fieldIndex = slot ?? 0, switchOutStatus = false } = {},
) {
  return {
    id,
    fieldPosition: slot === null ? FieldPosition.CENTER : POSITIONS[slot],
    switchOutStatus,
    isOnField: () => onField,
    getFieldIndex: () => fieldIndex,
    isPlayer: () => player,
    getSpriteScale: () => scale,
    getBattleSpriteId: () => spriteId,
  };
}

/** The field px offset of a screen foot from its side's centre feet under a zoom */
function offsetOf(feet: readonly [number, number], zoom: number, player: boolean): [number, number] {
  const anchor = [160, 132];
  const [cx, cy] = FIELD_CENTER_FEET[player ? "player" : "enemy"];
  return [anchor[0] + (feet[0] - anchor[0]) / zoom - cx, anchor[1] + (feet[1] - anchor[1]) / zoom - cy];
}

/** A layout with these patterns and no corrections */
const layoutOf = (mode: TripleFieldLayout["mode"], enemyGiants: GiantPattern, playerGiants: GiantPattern) =>
  ({ mode, enemyGiants, playerGiants, corrections: new Map() }) as TripleFieldLayout;

describe("Local fork - triple giant layouts, second round (pure)", () => {
  it("picks plain with no giant, P5 for giants only on the player's side, D3 for any enemy giant", () => {
    expect(tripleLayoutModeFor(false, false)).toBe("plain");
    expect(tripleLayoutModeFor(false, true)).toBe("p5");
    expect(tripleLayoutModeFor(true, false)).toBe("d3");
    expect(tripleLayoutModeFor(true, true)).toBe("d3");

    // an alpha (1.1x) and exactly 1.25x are not giants: the very same plain layout object
    expect(tripleFieldLayoutFor([fieldMon(1, true, 0, 1.1), fieldMon(2, false, 2, 1.25)])).toBe(PLAIN_TRIPLE_LAYOUT);
    const p5 = tripleFieldLayoutFor([
      fieldMon(1, true, 2, 1.5),
      fieldMon(2, true, 0, 1.65),
      fieldMon(3, false, 1, 1.1),
    ]);
    expect([p5.mode, p5.playerGiants, p5.enemyGiants]).toEqual(["p5", "13", ""]);
    const d3 = tripleFieldLayoutFor([fieldMon(1, true, 1, 1.5), fieldMon(2, false, 2, 1.5)]);
    expect([d3.mode, d3.playerGiants, d3.enemyGiants]).toEqual(["d3", "2", "3"]);
  });

  it("counts a Pokémon not sent out yet in the slot of its field index, not the centre's slot 2 (11-28)", () => {
    // a trainer's third Pokémon (a G-Max) while the first two come out: still on init's centre spot, off the field
    const third = fieldMon(3, false, null, 1.5, "131-gigantamax", { onField: false, fieldIndex: 2 });
    expect(layoutSlotOf(third)).toBe(2);
    expect(tripleFieldLayoutFor([fieldMon(1, false, 0, 1), fieldMon(2, false, 1, 1), third]).enemyGiants).toBe("3");
    // a lone survivor on the centre spot (on the field) still counts as slot 2, and so does one coming back
    expect(layoutSlotOf(fieldMon(4, true, null, 1.5, "back__143", { fieldIndex: 0 }))).toBeNull();
    expect(
      layoutSlotOf(fieldMon(4, true, null, 1.5, "back__143", { onField: false, switchOutStatus: true })),
    ).toBeNull();
    // a spot already given (SummonPhase sets it first) wins over the field index
    expect(layoutSlotOf(fieldMon(5, false, 1, 1.5, "143", { onField: false, fieldIndex: 2 }))).toBe(1);
  });

  it("names a side's giant pattern by slot, in order, a lone survivor at the centre as slot 2", () => {
    expect(giantPatternOf([])).toBe("");
    expect(giantPatternOf([2, 0])).toBe("13");
    expect(giantPatternOf([1, 1])).toBe("2");
    expect(giantPatternOf([null])).toBe("2");
    expect(giantPatternOf([2, 1, 0])).toBe("123");
  });

  it("holds the design's P5 table (0.75x, giant feet 3 px lower) for every pattern, and the lone giant's spot", () => {
    expect(P5_PLAYER_DISPLAY_SCALE).toBe(0.75);
    const design: Record<string, number[][]> = {
      "1": [
        [53, 139],
        [120, 136],
        [166, 136],
      ],
      "2": [
        [31, 136],
        [99, 139],
        [168, 136],
      ],
      "3": [
        [30, 136],
        [74, 136],
        [141, 139],
      ],
      "12": [
        [53, 139],
        [123, 139],
        [179, 136],
      ],
      "23": [
        [29, 136],
        [88, 139],
        [152, 139],
      ],
      "13": [
        [52, 139],
        [109, 136],
        [167, 139],
      ],
      "123": [
        [55, 139],
        [112, 139],
        [167, 139],
      ],
    };
    for (const [pattern, feet] of Object.entries(design)) {
      expect(P5_PLAYER_SCREEN_FEET[pattern as GiantPattern]).toEqual(feet);
      const layout = layoutOf("p5", "", pattern as GiantPattern);
      for (const slot of SLOTS) {
        // a giant's foot at 139, everyone else's at 136
        expect(feet[slot][1]).toBe(pattern.includes(String(slot + 1)) ? 139 : 136);
        // no zoom in P5: the field offset is the screen foot less the centre feet (106, 148)
        expect(layoutSpotOffset(layout, slot, true)).toEqual([feet[slot][0] - 106, feet[slot][1] - 148]);
        // the enemy side is the plain triple's
        expect(layoutSpotOffset(layout, slot, false)).toEqual([...TRIPLE_SLOT_OFFSETS.enemy[slot]]);
      }
      expect(layoutSpotOffset(layout, null, true)).toEqual([-2, -9]);
      expect(layoutSpotOffset(layout, null, false)).toEqual([0, 0]);
    }
    expect(P5_LONE_GIANT_FEET).toEqual([104, 139]);
  });

  it("holds the design's D3 tables for every pattern of both sides, through the 0.6 zoom", () => {
    expect(D3_ENEMY_SCREEN_FEET["3"]).toEqual([
      [174, 89],
      [217, 89],
      [277, 89],
    ]);
    expect(D3_ENEMY_SCREEN_FEET["13"]).toEqual([
      [174, 89],
      [225, 89],
      [278, 89],
    ]);
    expect(D3_PLAYER_SCREEN_FEET["3"]).toEqual([
      [50, 136],
      [88, 136],
      [143, 136],
    ]);
    // no giant on a side: the first D3 row
    expect(D3_ENEMY_SCREEN_FEET[""]).toBe(TRIPLE_WIDE_SCREEN_FEET.enemy);
    expect(D3_PLAYER_SCREEN_FEET[""]).toBe(TRIPLE_WIDE_SCREEN_FEET.player);
    for (const enemy of GIANT_PATTERNS) {
      for (const player of GIANT_PATTERNS) {
        const layout = layoutOf("d3", enemy, player);
        for (const slot of SLOTS) {
          for (const [side, table] of [
            [true, D3_PLAYER_SCREEN_FEET[player]],
            [false, D3_ENEMY_SCREEN_FEET[enemy]],
          ] as const) {
            const [ox, oy] = layoutSpotOffset(layout, slot, side);
            const [cx, cy] = FIELD_CENTER_FEET[side ? "player" : "enemy"];
            const [sx, sy] = screenPointFromField([cx + ox, cy + oy], TRIPLE_WIDE_ZOOM);
            expect(sx).toBeCloseTo(table[slot][0], 9);
            expect(sy).toBeCloseTo(table[slot][1], 9);
            expect(table[slot][1]).toBe(side ? 136 : 89);
          }
        }
      }
    }
    // the giant in enemy slot 3 is well inside the right edge (a 1.5x giant 0.9x on screen, at most ~96 px wide)
    expect(D3_ENEMY_SCREEN_FEET["3"][2][0]).toBeLessThanOrEqual(320 - 40);
  });

  it("puts a lone survivor at the centre in D3 on slot 2 of its side's row for one giant or none (11-28)", () => {
    // its side's only Pokémon: whatever pattern the layout was picked with before it slid to the centre
    for (const pattern of GIANT_PATTERNS) {
      for (const [side, table, layout] of [
        [true, D3_PLAYER_SCREEN_FEET, layoutOf("d3", "1", pattern)],
        [false, D3_ENEMY_SCREEN_FEET, layoutOf("d3", pattern, "")],
      ] as const) {
        const [ox, oy] = layoutSpotOffset(layout, null, side);
        const [wx, wy] = offsetOf(table[pattern === "" ? "" : "2"][1], TRIPLE_WIDE_ZOOM, side);
        expect(ox, `lone ${side ? "player" : "enemy"} ${pattern}`).toBeCloseTo(wx, 9);
        expect(oy).toBeCloseTo(wy, 9);
      }
    }
  });

  it("keeps the plain layout's spots exactly (the plain triple is untouched)", () => {
    for (const player of [true, false]) {
      for (const slot of SLOTS) {
        expect(layoutSpotOffset(PLAIN_TRIPLE_LAYOUT, slot, player)).toEqual([
          ...TRIPLE_SLOT_OFFSETS[player ? "player" : "enemy"][slot],
        ]);
      }
      expect(layoutSpotOffset(PLAIN_TRIPLE_LAYOUT, null, player)).toEqual([0, 0]);
      expect(layoutGroundTransform(PLAIN_TRIPLE_LAYOUT, player)).toBe(GROUND_HOME);
    }
  });

  it("names the correction keys and nudges the listed G-Max sprites by sprite px times their drawn size", () => {
    expect(giantCorrectionKey("back__shiny__143-gigantamax_2")).toBe("back/143-gigantamax");
    expect(giantCorrectionKey("female__131-gigantamax")).toBe("131-gigantamax");
    expect(giantCorrectionKey("143-gigantamax")).toBe("143-gigantamax");
    expect(GMAX_SPRITE_CORRECTIONS["back/143-gigantamax"]).toEqual([0, 16 / 3]);
    expect(GMAX_SPRITE_CORRECTIONS["131-gigantamax"]).toEqual([-7, 0]);
    expect([...Object.keys(GMAX_SPRITE_CORRECTIONS)].sort()).toEqual(
      [
        "back/143-gigantamax",
        "131-gigantamax",
        "25-gigantamax",
        "back/25-gigantamax",
        "815-gigantamax",
        "back/815-gigantamax",
        "823-gigantamax",
        "back/823-gigantamax",
      ].sort(),
    );

    // P5: the player's G-Max Snorlax 6 px lower on screen (16/3 sprite px x 1.125), nobody else's moved
    const snorlax = fieldMon(7, true, 1, 1.5, "back__143-gigantamax");
    const pikachu = fieldMon(8, true, 0, 1, "back__25");
    const p5 = tripleFieldLayoutFor([snorlax, pikachu]);
    expect(p5.mode).toBe("p5");
    expect(p5.corrections.get(snorlax)).toEqual([0, 6]);
    expect(p5.corrections.has(pikachu)).toBe(false);
    // an alpha giant's 1.65x: 16/3 x 1.65 x 0.75
    const alphaSnorlax = fieldMon(7, true, 1, 1.65, "back__shiny__143-gigantamax");
    const alpha = tripleFieldLayoutFor([alphaSnorlax]);
    expect(alpha.corrections.get(alphaSnorlax)![1]).toBeCloseTo(6.6, 9);

    // D3: the enemy's G-Max Lapras 6.3 px left on screen (10.5 field px at 0.6), the player's Snorlax 4.8 px lower
    const lapras = fieldMon(1, false, 2, 1.5, "131-gigantamax");
    const backSnorlax = fieldMon(7, true, 0, 1.5, "back__143-gigantamax");
    const charizard = fieldMon(9, false, 0, 1.5, "6-gigantamax"); // none
    const d3 = tripleFieldLayoutFor([lapras, backSnorlax, charizard]);
    expect(d3.mode).toBe("d3");
    expect(d3.corrections.get(lapras)![0]).toBeCloseTo(-10.5, 9);
    expect(d3.corrections.get(lapras)![0] * TRIPLE_WIDE_ZOOM).toBeCloseTo(-6.3, 9);
    expect(d3.corrections.get(backSnorlax)![1] * TRIPLE_WIDE_ZOOM).toBeCloseTo(4.8, 9);
    expect(d3.corrections.has(charizard)).toBe(false);
    // 11-28 review fix: by the Pokémon itself, not its id (a caught foe's id goes on to the new party member)
    expect(d3.corrections.has(fieldMon(1, true, null, 1, "back__131"))).toBe(false);
    // a Dynamax-state Snorlax (its own sprite, 1.5x) has no correction
    expect(tripleFieldLayoutFor([fieldMon(7, true, 1, 1.5, "back__143")]).corrections.size).toBe(0);
  });

  it("draws the player's side 0.75x on a 1.4x platform in P5 only", () => {
    expect(layoutDisplayScale("p5", true)).toBe(0.75);
    expect(layoutDisplayScale("p5", false)).toBe(1);
    expect(layoutDisplayScale("d3", true)).toBe(1);
    expect(layoutDisplayScale("plain", true)).toBe(1);

    const p5 = layoutOf("p5", "", "2");
    const g = layoutGroundTransform(p5, true);
    expect(g.scale).toBeCloseTo(P5_PLAYER_GROUND.screenScale, 9);
    expect(g.x).toBeCloseTo(-41.6, 9);
    expect(g.y).toBeCloseTo(-52.8, 9);
    // the texture's centre column on its cut row lands on (104, 132): no zoom, the container rests at (0, 0)
    const [u, v] = P5_PLAYER_GROUND.texturePoint;
    expect(ARENA_BASE_REST.player[0] + g.x + g.scale * u).toBeCloseTo(104, 9);
    expect(ARENA_BASE_REST.player[1] + g.y + g.scale * v).toBeCloseTo(132, 9);
    expect(layoutGroundTransform(p5, false)).toBe(GROUND_HOME);
    // D3's ground as before for both sides
    for (const player of [true, false]) {
      expect(layoutGroundTransform(layoutOf("d3", "1", ""), player)).toEqual(tripleWideGroundTransform(player));
    }
  });

  it("takes P5's zoom 1, D3's 0.6 and the old formula otherwise", () => {
    expect(fieldZoomFor([1.5, 1, 1], "p5")).toBe(1);
    expect(fieldZoomFor([1.5, 1, 1], "d3")).toBe(0.6);
    expect(fieldZoomFor([1.1, 1, 1], "plain")).toBe(0.925);
    expect(fieldZoomFor([1.5])).toBe(0.75);
    expect(fieldZoomFor([])).toBe(Number.POSITIVE_INFINITY); // as the old formula always gave
    expect(legacyFieldZoom([])).toBe(1);
  });

  it("times a change by the zoom alone when the layout stays, else at least 400 ms", () => {
    const plain = PLAIN_TRIPLE_LAYOUT;
    const p5 = layoutOf("p5", "", "2");
    const d3 = layoutOf("d3", "2", "2");
    // the same layout (every single and double battle): exactly the zoom's span
    expect(tripleLayoutSpan(plain, plain, 1, 0.75, 1.5)).toBe(1.5);
    expect(tripleLayoutSpan(plain, { ...plain }, 1, 0.75, 1.5)).toBe(1.5);
    // P5 in and out: the player's size 1 <-> 0.75 is 1.5 units, raised to the 400 ms minimum
    expect(tripleLayoutSpan(plain, p5, 1, 1, 0)).toBe(TRIPLE_LAYOUT_MIN_SPAN);
    expect(tripleLayoutSpan(p5, plain, 1, 1, 0)).toBe(TRIPLE_LAYOUT_MIN_SPAN);
    // P5 -> D3: the zoom's 2.4 units (480 ms) cover the player's 0.75 -> 0.6 on screen
    expect(tripleLayoutSpan(p5, d3, 1, 0.6, 2.4)).toBeCloseTo(2.4, 9);
    // only the pattern moves
    expect(tripleLayoutSpan(d3, layoutOf("d3", "3", "2"), 0.6, 0.6, 0)).toBe(TRIPLE_LAYOUT_MIN_SPAN);
  });

  it("changes the player's drawn size in a straight line on screen while the zoom changes (no bump)", () => {
    // P5 -> D3: field scale f(v) = f0 + (f1 - f0) * share, drawn size zoom(v) * f(v)
    for (const [z0, z1, f0, f1] of [
      [1, 0.6, 0.75, 1],
      [0.6, 1, 1, 0.75],
      [1, 1, 1, 0.75],
    ]) {
      for (const v of [0, 0.2, 0.5, 0.9, 1]) {
        const share = wideTransitionShare(v, z0, z1);
        const zoom = z0 + (z1 - z0) * v;
        expect(zoom * (f0 + (f1 - f0) * share)).toBeCloseTo(z0 * f0 + (z1 * f1 - z0 * f0) * v, 9);
      }
    }
  });

  it("compares layouts by mode, patterns and corrections", () => {
    const a = layoutOf("p5", "", "2");
    expect(sameTripleLayout(a, layoutOf("p5", "", "2"))).toBe(true);
    expect(sameTripleLayout(a, layoutOf("p5", "", "3"))).toBe(false);
    expect(sameTripleLayout(a, layoutOf("d3", "", "2"))).toBe(false);
    const mon = {};
    expect(sameTripleLayout(a, { ...a, corrections: new Map([[mon, [0, 6]]]) })).toBe(false);
    expect(
      sameTripleLayout(
        { ...a, corrections: new Map([[mon, [0, 6]]]) },
        { ...a, corrections: new Map([[mon, [0, 6]]]) },
      ),
    ).toBe(true);
    expect(
      sameTripleLayout({ ...a, corrections: new Map([[mon, [0, 6]]]) }, { ...a, corrections: new Map([[{}, [0, 6]]]) }),
    ).toBe(false);
  });
});

describe("Local fork - triple giant layouts, second round (in battle)", () => {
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
      .startingLevel(100)
      .enemyLevel(50)
      .enemySpecies(SpeciesId.SNORLAX)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .ability(AbilityId.BALL_FETCH)
      .moveset([MoveId.SPLASH, MoveId.TACKLE]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const place = (p: Pokemon) => [p.x, p.y];
  const transformOf = (s: any) => {
    const o = s.phaserSprite ?? s;
    return [o.x, o.y, o.scaleX, o.scaleY];
  };
  const grounds = () =>
    [
      game.scene.arenaPlayer,
      game.scene.arenaPlayerTransition,
      game.scene.arenaEnemy,
      game.scene.arenaNextEnemy,
    ].flatMap(base => [base.base, ...base.props].map(s => ({ player: base.player, t: transformOf(s) })));
  const homeGrounds = () => grounds().every(g => g.t.join() === "0,0,1,1");

  /** Starts a triple battle; every field Pokémon at its resting size (the test scene skips the summon's grow) */
  async function startTriple(
    species: [SpeciesId, SpeciesId, SpeciesId] | [SpeciesId, SpeciesId, SpeciesId, SpeciesId] = [
      SpeciesId.PIKACHU,
      SpeciesId.GARCHOMP,
      SpeciesId.SNORLAX,
    ],
  ) {
    game.override.battleStyle("triple");
    await game.classicMode.startBattle(...species);
    for (const p of [...game.scene.getPlayerParty(), ...game.scene.getEnemyParty()]) {
      p.setScale(p.getFieldSpriteScale());
    }
    return { players: game.scene.getPlayerField(), enemies: game.scene.getEnemyField() };
  }

  /** Makes these Pokémon giants (1.5x) and picks the layout */
  async function giants(...pokemon: Pokemon[]) {
    const spies = pokemon.map(p => vi.spyOn(p, "getSpriteScale").mockReturnValue(1.5));
    // a giant's own size changes at once in the game (updateScale / changeForm) before the layout follows
    for (const p of pokemon) {
      p.updateScale();
    }
    await game.scene.updateFieldScale();
    return spies;
  }

  /**
   * Where a Pokémon's feet are drawn on screen in the layout now (a foe's x once the encounter's +300 slide is done, a
   * tween the test scene skips)
   */
  const screenFeet = (p: Pokemon) => {
    const zoom = game.scene.tripleFieldLayout.mode === "d3" ? TRIPLE_WIDE_ZOOM : 1;
    return screenPointFromField([p.x + (p.isPlayer() ? 0 : 300), p.y], zoom);
  };
  const expectFeet = (p: Pokemon, feet: readonly [number, number], label: string) => {
    const [x, y] = screenFeet(p);
    expect(x, `${label} x`).toBeCloseTo(feet[0], 9);
    expect(y, `${label} y`).toBeCloseTo(feet[1], 9);
  };

  it("turns P5 on for a player giant (no zoom, enemy side untouched, player 0.75x on a 1.4x platform) and off exactly", async () => {
    const { players, enemies } = await startTriple();
    const everyone = [...game.scene.getEnemyParty(), ...game.scene.getPlayerParty()];
    const before = everyone.map(place);
    const scalesBefore = everyone.map(p => p.scaleX);
    const zoom = vi.spyOn(game.scene, "setFieldScale");

    const [giant] = await giants(players[0]);
    const [z, instant, layout] = zoom.mock.lastCall!;
    expect([z, instant, layout!.mode, layout!.playerGiants, layout!.enemyGiants]).toEqual([1, false, "p5", "1", ""]);
    expect(game.scene.tripleWideField).toBe(false);
    // the player feet on the P5 table's pattern "1"
    SLOTS.forEach(slot => expectFeet(players[slot], P5_PLAYER_SCREEN_FEET["1"][slot], `P${slot + 1}`));
    // drawn 0.75x: the giant 1.125x, the others 0.75x
    expect(players[0].scaleX).toBeCloseTo(1.125, 9);
    expect(players[1].scaleX).toBeCloseTo(0.75, 9);
    expect(players[2].getFieldSpriteScale()).toBeCloseTo(0.75, 9);
    // the enemy side exactly as in the plain triple
    enemies.forEach(e => {
      const i = everyone.indexOf(e);
      expect(place(e)).toEqual(before[i]);
      expect(e.scaleX).toBe(scalesBefore[i]);
      expect(e.getFieldDisplayScale()).toBe(1);
    });
    // the platforms: the player's 1.4x, the enemy's at home
    for (const g of grounds()) {
      const t = layoutGroundTransform(game.scene.tripleFieldLayout, g.player);
      expect(g.t).toEqual([t.x, t.y, t.scale, t.scale]);
      expect(g.t[2]).toBeCloseTo(g.player ? 1.4 : 1, 9);
    }

    // the giant shrinks: everyone back exactly (place and size), the platforms home
    giant.mockReturnValue(1);
    players[0].updateScale();
    await game.scene.updateFieldScale();
    expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
    everyone.forEach((p, i) => {
      expect(p.x).toBeCloseTo(before[i][0], 9);
      expect(p.y).toBeCloseTo(before[i][1], 9);
      expect(p.scaleX).toBeCloseTo(scalesBefore[i], 9);
    });
    expect(homeGrounds()).toBe(true);
  });

  it("puts the player feet on the P5 table for every pattern, and a lone giant on its own spot", async () => {
    const { players } = await startTriple();
    for (const pattern of GIANT_PATTERNS.filter(p => p !== "")) {
      const spies = SLOTS.map(slot =>
        vi.spyOn(players[slot], "getSpriteScale").mockReturnValue(pattern.includes(String(slot + 1)) ? 1.5 : 1),
      );
      await game.scene.updateFieldScale();
      expect(game.scene.tripleFieldLayout.playerGiants).toBe(pattern);
      SLOTS.forEach(slot => expectFeet(players[slot], P5_PLAYER_SCREEN_FEET[pattern][slot], `${pattern} P${slot + 1}`));
      spies.forEach(s => s.mockRestore());
    }
    // a lone survivor (always a giant here) at the centre: (104, 139), clear of the single info box
    vi.spyOn(players[0], "getSpriteScale").mockReturnValue(1.5);
    await game.scene.updateFieldScale();
    // (setFieldPosition with no duration moves at once and never resolves its promise, as always)
    players[0].setFieldPosition(FieldPosition.CENTER).catch(() => {});
    expectFeet(players[0], P5_LONE_GIANT_FEET, "lone giant");
    players[0].setFieldPosition(FieldPosition.TRIPLE_LEFT).catch(() => {});
    expectFeet(players[0], P5_PLAYER_SCREEN_FEET["1"][0], "back in slot 1");
  });

  it("puts both sides' feet on the D3 tables by each side's giants, for every enemy pattern", async () => {
    const { players, enemies } = await startTriple();
    for (const enemy of GIANT_PATTERNS.filter(p => p !== "")) {
      for (const player of ["", "3", "13"] as GiantPattern[]) {
        const spies = SLOTS.flatMap(slot => [
          vi.spyOn(enemies[slot], "getSpriteScale").mockReturnValue(enemy.includes(String(slot + 1)) ? 1.5 : 1),
          vi.spyOn(players[slot], "getSpriteScale").mockReturnValue(player.includes(String(slot + 1)) ? 1.5 : 1),
        ]);
        await game.scene.updateFieldScale();
        const layout = game.scene.tripleFieldLayout;
        expect([layout.mode, layout.enemyGiants, layout.playerGiants]).toEqual(["d3", enemy, player]);
        for (const slot of SLOTS) {
          expectFeet(enemies[slot], D3_ENEMY_SCREEN_FEET[enemy][slot], `E${enemy} ${slot + 1}`);
          expectFeet(players[slot], D3_PLAYER_SCREEN_FEET[player][slot], `P${player} ${slot + 1}`);
          // D3 draws everyone at their own size (the zoom does the rest)
          expect(players[slot].getFieldDisplayScale()).toBe(1);
        }
        spies.forEach(s => s.mockRestore());
      }
    }
  });

  it("nudges the G-Max Snorlax 6 px lower in P5 and the G-Max Lapras 6.3 px left in D3", async () => {
    const { players, enemies } = await startTriple();
    vi.spyOn(players[1], "getBattleSpriteId").mockReturnValue("back__143-gigantamax");
    const [snorlax] = await giants(players[1]);
    expect(game.scene.tripleFieldLayout.mode).toBe("p5");
    const [x, y] = screenFeet(players[1]);
    expect(x).toBeCloseTo(P5_PLAYER_SCREEN_FEET["2"][1][0], 9);
    expect(y).toBeCloseTo(P5_PLAYER_SCREEN_FEET["2"][1][1] + 6, 9);
    // its neighbours stand on the table
    expectFeet(players[0], P5_PLAYER_SCREEN_FEET["2"][0], "P1");

    vi.spyOn(enemies[2], "getBattleSpriteId").mockReturnValue("131-gigantamax");
    await giants(enemies[2]);
    expect(game.scene.tripleFieldLayout.mode).toBe("d3");
    const [ex, ey] = screenFeet(enemies[2]);
    expect(ex).toBeCloseTo(D3_ENEMY_SCREEN_FEET["3"][2][0] - 6.3, 9);
    expect(ey).toBeCloseTo(89, 9);
    const [sx, sy] = screenFeet(players[1]);
    expect(sx).toBeCloseTo(D3_PLAYER_SCREEN_FEET["2"][1][0], 9);
    expect(sy).toBeCloseTo(136 + 4.8, 9);

    // the Dynamax ends: no correction, back on the plain spot
    snorlax.mockReturnValue(1);
    vi.spyOn(enemies[2], "getSpriteScale").mockReturnValue(1);
    await game.scene.updateFieldScale();
    expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
    expect(players[1].getFieldPositionOffset()).toEqual([...TRIPLE_SLOT_OFFSETS.player[1]]);
    expect(place(players[1])).toEqual([106 + TRIPLE_SLOT_OFFSETS.player[1][0], 148 + TRIPLE_SLOT_OFFSETS.player[1][1]]);
  });

  it("goes plain -> P5 -> D3 -> P5 -> plain with everyone's place and size back exactly", async () => {
    const { players, enemies } = await startTriple();
    const everyone = [...game.scene.getEnemyParty(), ...game.scene.getPlayerParty()];
    const before = everyone.map(place);
    const sizes = everyone.map(p => p.scaleX);

    const [playerGiant] = await giants(players[2]); // a mid-battle player Dynamax
    expect(game.scene.tripleFieldLayout.mode).toBe("p5");
    const [enemyGiant] = await giants(enemies[0]); // the enemy Dynamaxes later
    expect(game.scene.tripleFieldLayout.mode).toBe("d3");
    expect(players.map(p => p.scaleX)).toEqual([1, 1, 1.5]);
    enemyGiant.mockReturnValue(1); // the enemy's Dynamax ends
    enemies[0].updateScale();
    await game.scene.updateFieldScale();
    expect(game.scene.tripleFieldLayout.mode).toBe("p5");
    expect(players[2].scaleX).toBeCloseTo(1.125, 9);
    playerGiant.mockReturnValue(1); // the player's Dynamax ends
    players[2].updateScale();
    await game.scene.updateFieldScale();
    expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
    everyone.forEach((p, i) => {
      expect(p.x, `${p.name} x`).toBeCloseTo(before[i][0], 9);
      expect(p.y, `${p.name} y`).toBeCloseTo(before[i][1], 9);
      expect(p.scaleX, `${p.name} size`).toBeCloseTo(sizes[i], 9);
    });
    expect(homeGrounds()).toBe(true);
  });

  it("moves places, sizes and the ground in one counter, and leaves a Pokémon another tween sizes alone", async () => {
    const { players, enemies } = await startTriple();
    const giant = players[1];
    vi.spyOn(giant, "getSpriteScale").mockReturnValue(1.5);
    giant.setScale(1.5);
    // drive the counter by hand (the test scene's counter ends at once)
    let counter: { onUpdate: (tween: { getValue(): number }) => void; onComplete: () => void } | undefined;
    vi.spyOn(game.scene.tweens, "addCounter").mockImplementation(((config: never) => {
      counter = config;
      return { stop: () => {} };
    }) as never);
    const p5 = tripleFieldLayoutFor(game.scene.getField(true));
    const from = players.map(place);
    const done = applyTripleFieldLayout(p5, 400, 1, 1);
    expect(done).toBeInstanceOf(Promise);
    expect(game.scene.tripleFieldLayout).toBe(p5);
    expect(counter).toBeDefined();

    counter!.onUpdate({ getValue: () => 0.5 });
    // halfway: places and sizes halfway (no zoom change: share = v), the ground halfway to 1.4x
    players.forEach((p, slot) => {
      const to = P5_PLAYER_SCREEN_FEET["2"][slot];
      expect(p.x).toBeCloseTo((from[slot][0] + to[0]) / 2, 9);
      expect(p.y).toBeCloseTo((from[slot][1] + to[1]) / 2, 9);
    });
    expect(giant.scaleX).toBeCloseTo(1.5 * 0.875, 9);
    expect(players[0].scaleX).toBeCloseTo(0.875, 9);
    expect(transformOf(game.scene.arenaPlayer.base)[2]).toBeCloseTo(1.2, 9);
    expect(transformOf(game.scene.arenaEnemy.base)[2]).toBe(1);

    // another tween takes slot 1's size over (a summon's grow from half size): the counter leaves it there
    players[0].setScale(0.5 * 0.75);
    counter!.onUpdate({ getValue: () => 0.8 });
    expect(players[0].scaleX).toBeCloseTo(0.375, 9);
    expect(players[2].scaleX).toBeCloseTo(1 - 0.25 * 0.8, 9);
    counter!.onComplete();
    await done;
    expect(players[0].scaleX).toBeCloseTo(0.375, 9);
    expect(players[2].scaleX).toBeCloseTo(0.75, 9);
    expect(giant.scaleX).toBeCloseTo(1.125, 9);
    SLOTS.forEach(slot => expectFeet(players[slot], P5_PLAYER_SCREEN_FEET["2"][slot], `P${slot + 1}`));
    expect(enemies.every(e => e.scaleX === e.getFieldSpriteScale())).toBe(true);
  });

  it("snaps a player's giant made or ended on the field straight to its size in the coming layout (11-28)", async () => {
    const { players, enemies } = await startTriple();
    let counter: { onUpdate: (tween: { getValue(): number }) => void; onComplete: () => void } | undefined;
    vi.spyOn(game.scene.tweens, "addCounter").mockImplementation(((config: never) => {
      counter = config;
      return { stop: () => {} };
    }) as never);
    const giant = players[1];
    const spy = vi.spyOn(giant, "getSpriteScale").mockReturnValue(1.5);

    // the Dynamax starts (the Max Mushrooms' apply: updateScale, then updateFieldScale): drawn 1.125x at once, never
    // 1.5x and then down; the others shrink with the layout's counter
    giant.updateScale();
    expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
    expect(giant.scaleX).toBeCloseTo(1.125, 9);
    const into = game.scene.updateFieldScale();
    expect(game.scene.tripleFieldLayout.mode).toBe("p5");
    counter!.onUpdate({ getValue: () => 0.5 });
    expect(giant.scaleX).toBeCloseTo(1.125, 9);
    expect(players[0].scaleX).toBeCloseTo(0.875, 9);
    counter!.onComplete();
    await into;
    expect(players.map(p => p.scaleX)).toEqual([0.75, 1.125, 0.75]);

    // the Dynamax ends: 1x at once, not 0.75x and then up; the others grow back with the counter
    spy.mockReturnValue(1);
    giant.updateScale();
    expect(giant.scaleX).toBe(1);
    const out = game.scene.updateFieldScale();
    counter!.onUpdate({ getValue: () => 0.5 });
    expect(giant.scaleX).toBe(1);
    expect(players[2].scaleX).toBeCloseTo(0.875, 9);
    counter!.onComplete();
    await out;
    expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
    expect(players.map(p => p.scaleX)).toEqual([1, 1, 1]);

    // 11-28 review fix: a foe's giant made on the plain field is drawn at once at its size in D3 (1.5 x 0.6 = 0.9x on
    // screen at zoom 1 now), not 1.5x and then down; the layout's counter takes its field size to 1.5x with the zoom,
    // so its drawn size holds at 0.9 (the test scene's field tweens do not run: the zoom is the counter's own)
    const fieldScale = (game.scene.field as any).scale;
    (game.scene.field as any).scale = 6;
    vi.spyOn(enemies[0], "getSpriteScale").mockReturnValue(1.5);
    enemies[0].updateScale();
    expect(enemies[0].scaleX).toBeCloseTo(0.9, 9);
    const wide = game.scene.updateFieldScale();
    (game.scene.field as any).scale = fieldScale;
    expect(game.scene.tripleFieldLayout.mode).toBe("d3");
    for (const v of [0.25, 0.5, 0.9]) {
      counter!.onUpdate({ getValue: () => v });
      const zoom = 1 + (TRIPLE_WIDE_ZOOM - 1) * v;
      expect(enemies[0].scaleX * zoom, `drawn at ${v}`).toBeCloseTo(0.9, 9);
      // the other foes shrink with the zoom
      expect(enemies[1].scaleX).toBe(1);
    }
    counter!.onComplete();
    await wide;
    expect(enemies[0].scaleX).toBeCloseTo(1.5, 9);
    // ... and a player's Pokémon off the field takes its own size
    const bench = game.scene.getPlayerParty().find(p => !p.isOnField());
    if (bench) {
      bench.updateScale();
      expect(bench.scaleX).toBe(bench.getSpriteScale());
    }
  });

  it("follows a player's G-Max form change on a triple field at once (11-28), and back", async () => {
    const { players } = await startTriple();
    const snorlax = players[2];
    await snorlax.changeForm({ formKey: SpeciesFormKey.GIGANTAMAX } as SpeciesFormChange);
    expect(snorlax.getFormKey()).toBe(SpeciesFormKey.GIGANTAMAX);
    expect(game.scene.tripleFieldLayout.mode).toBe("p5");
    expect(game.scene.tripleFieldLayout.playerGiants).toBe("3");
    expect(snorlax.scaleX).toBeCloseTo(1.125, 9);
    expect(players[0].scaleX).toBeCloseTo(0.75, 9);
    expectFeet(players[0], P5_PLAYER_SCREEN_FEET["3"][0], "P1");

    await snorlax.changeForm({ formKey: "" } as SpeciesFormChange);
    expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
    expect(players.map(p => p.scaleX)).toEqual([1, 1, 1]);
  });

  it("leaves a double battle's player form change as it was (no size, no zoom until the next summon)", async () => {
    game.override.battleStyle("double");
    await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.SNORLAX);
    const snorlax = game.scene.getPlayerField()[1];
    const scale = snorlax.scaleX;
    const zoom = vi.spyOn(game.scene, "updateFieldScale");
    await snorlax.changeForm({ formKey: SpeciesFormKey.GIGANTAMAX } as SpeciesFormChange);
    expect(snorlax.getFormKey()).toBe(SpeciesFormKey.GIGANTAMAX);
    expect(snorlax.scaleX).toBe(scale);
    expect(zoom).not.toHaveBeenCalled();
    expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
  });

  it("follows faints: a P5 giant's faint goes plain, a D3 giant's faint goes to P5 with the player giant", async () => {
    const { players, enemies } = await startTriple();
    await giants(players[0], enemies[1]);
    expect(game.scene.tripleFieldLayout.mode).toBe("d3");

    enemies[1].hp = 1;
    game.move.select(MoveId.TACKLE, PLAYER, ENEMY_2);
    game.move.select(MoveId.SPLASH, PLAYER_2);
    game.move.select(MoveId.SPLASH, PLAYER_3);
    await game.toNextTurn();
    expect(enemies[1].isFainted()).toBe(true);
    expect(game.scene.tripleFieldLayout.mode).toBe("p5");
    SLOTS.forEach(slot => expectFeet(players[slot], P5_PLAYER_SCREEN_FEET["1"][slot], `P${slot + 1}`));
    expect(players[1].scaleX).toBeCloseTo(0.75, 9);

    // the player giant faints: back to the plain triple, the others at their own size again
    players[0].hp = 1;
    game.move.select(MoveId.SPLASH, PLAYER);
    game.move.select(MoveId.SPLASH, PLAYER_2);
    game.move.select(MoveId.SPLASH, PLAYER_3);
    await game.move.forceEnemyMove(MoveId.TACKLE, PLAYER);
    await game.move.forceHit();
    await game.toNextTurn();
    expect(players[0].isFainted()).toBe(true);
    expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
    expect(players[1].scaleX).toBeCloseTo(1, 9);
    expect(players[1].getFieldPositionOffset()).toEqual([...TRIPLE_SLOT_OFFSETS.player[1]]);
  });

  it("brings a switched-in Pokémon to its P5 spot, aiming its grow at 0.75x", async () => {
    const { players } = await startTriple([SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX, SpeciesId.EEVEE]);
    await giants(players[0]);
    expect(game.scene.tripleFieldLayout.mode).toBe("p5");
    const add = game.scene.tweens.add.bind(game.scene.tweens);
    const grows: { target: unknown; scale: unknown }[] = [];
    vi.spyOn(game.scene.tweens, "add").mockImplementation(((config: any) => {
      if (config?.scale != null) {
        grows.push({ target: config.targets, scale: config.scale });
      }
      return add(config);
    }) as never);

    game.move.select(MoveId.SPLASH, 0);
    game.doSwitchPokemon(3);
    game.move.select(MoveId.SPLASH, 2);
    await game.toEndOfTurn();

    const eevee = game.scene.getPlayerField()[1];
    expect(eevee.species.speciesId).toBe(SpeciesId.EEVEE);
    expect(game.scene.tripleFieldLayout.mode).toBe("p5");
    expectFeet(eevee, P5_PLAYER_SCREEN_FEET["1"][1], "Eevee");
    // the recall shrank the old one to half its P5 size, the summon grows Eevee to its P5 size
    expect(grows.some(g => g.target === eevee && g.scale === 0.75)).toBe(true);
    expect(grows.some(g => g.target !== eevee && g.scale === 0.5 * 0.75)).toBe(true);
  });

  describe("the trainer after a giant's wave", () => {
    it("is met on the plain triple at zoom 1: the recall leaves P5 at once (the player platform home)", async () => {
      const { players } = await startTriple();
      await giants(players[1]);
      expect(game.scene.tripleFieldLayout.mode).toBe("p5");
      const zoom = vi.spyOn(game.scene, "setFieldScale");
      const encounter = NextEncounterPhase.prototype["doEncounter"];
      const atEncounter: { mode: string; trainerShift: number; homeGrounds: boolean }[] = [];
      vi.spyOn(NextEncounterPhase.prototype as any, "doEncounter").mockImplementation(function (this: any) {
        const trainer = game.scene.currentBattle.trainer;
        const x0 = trainer?.x ?? 0;
        const mode = game.scene.tripleFieldLayout.mode;
        const home = homeGrounds();
        encounter.call(this);
        atEncounter.push({ mode, trainerShift: (trainer?.x ?? 0) - x0, homeGrounds: home });
      });

      for (const slot of [PLAYER, PLAYER_2, PLAYER_3] as const) {
        game.move.select(MoveId.SPLASH, slot);
      }
      await game.doKillOpponents();
      game.override.battleType(BattleType.TRAINER);
      await game.toNextWave();

      expect(game.scene.currentBattle.battleType).toBe(BattleType.TRAINER);
      expect(atEncounter.length).toBeGreaterThan(0);
      // the trainer slides in on the plain triple: no giant layout, the usual slide (no extra start), the ground home
      expect(atEncounter[0]).toEqual({ mode: "plain", trainerShift: 0, homeGrounds: true });
      const calls = zoom.mock.calls.map(([z, , l]) => `${z},${(l ?? PLAIN_TRIPLE_LAYOUT).mode}`);
      expect(calls).toContain("1,plain");
      expect(calls).not.toContain("0.75,plain");
    });

    it("is met at zoom 1 after D3 too: the recall's leave takes no old zoom", async () => {
      const { enemies } = await startTriple();
      await giants(enemies[2]);
      expect(game.scene.tripleWideField).toBe(true);
      const zoom = vi.spyOn(game.scene, "setFieldScale");
      const phase = new PartyReorderSwitchPhase(true);
      vi.spyOn(phase, "end").mockImplementation(() => {});
      vi.spyOn(phase as any, "recallPokemon").mockImplementation(async (...args: unknown[]) => {
        for (const p of args[0] as Pokemon[]) {
          p.leaveField(true, false);
        }
      });
      await phase.start();
      expect(zoom).toHaveBeenLastCalledWith(1, false);
      expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
      expect(homeGrounds()).toBe(true);
    });
  });

  describe("review fixes (11-28)", () => {
    it("keeps a caught foe's G-Max correction off the new party member (keyed by the Pokémon, not its id)", async () => {
      const { enemies } = await startTriple();
      vi.spyOn(enemies[2], "getBattleSpriteId").mockReturnValue("131-gigantamax");
      await giants(enemies[2]);
      expect(game.scene.tripleFieldLayout.mode).toBe("d3");
      expect(game.scene.tripleFieldLayout.corrections.get(enemies[2])![0]).toBeCloseTo(-10.5, 9);

      // AttemptCapturePhase: the new party member first (the foe's id), then the foe leaves, then the new one
      const caught = enemies[2].addToParty(PokeballType.POKEBALL)!;
      expect(caught.id).toBe(enemies[2].id);
      expect(caught.getFieldPositionOffset()).toEqual(layoutSpotOffset(game.scene.tripleFieldLayout, null, true));
      enemies[2].hp = 0;
      enemies[2].leaveField(true, true, true);
      caught.leaveField(true, true, false);
      expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
      // on its own centre spot, not 10.5 px to the right of it
      expect(caught.x).toBeCloseTo(106 + caught.getFieldPositionOffset()[0], 9);
      expect(caught.y).toBeCloseTo(148 + caught.getFieldPositionOffset()[1], 9);
    });

    it("leaves a giant layout when the giant has gone from the field without fainting (fled, recalled)", async () => {
      const { players, enemies } = await startTriple();
      await giants(enemies[1]);
      expect(game.scene.tripleFieldLayout.mode).toBe("d3");
      // a wild foe flees (Emergency Exit: leaveField(false), hp left): D3 goes off at once
      enemies[1].leaveField(false);
      expect(enemies[1].isActive()).toBe(true);
      expect(tripleLayoutField()).not.toContain(enemies[1]);
      expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);

      // a player's giant recalled: P5 off, and not on again while it is off the field
      await giants(players[0]);
      expect(game.scene.tripleFieldLayout.mode).toBe("p5");
      players[0].leaveField(true, false);
      expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
      await game.scene.updateFieldScale();
      expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
    });

    it("goes back to the plain triple at zoom 1 when nobody is left on the field", async () => {
      const { players, enemies } = await startTriple();
      await giants(enemies[0], players[2]);
      expect(game.scene.tripleFieldLayout.mode).toBe("d3");
      const zoom = vi.spyOn(game.scene, "setFieldScale");
      for (const p of [...players, ...enemies]) {
        p.hp = 0;
      }
      followFieldInGiantLayout();
      expect(zoom).toHaveBeenLastCalledWith(1, false);
      expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
      expect(homeGrounds()).toBe(true);
      // nothing outside a giant layout
      zoom.mockClear();
      followFieldInGiantLayout();
      expect(zoom).not.toHaveBeenCalled();
    });

    it("leaves the giant layout before a trainer wave when none of the player's are on the field", async () => {
      const { players, enemies } = await startTriple();
      await giants(enemies[2]);
      expect(game.scene.tripleWideField).toBe(true);
      // every player's Pokémon went down and off the field in the last turn; the layout was left on
      for (const p of players) {
        p.hp = 0;
        game.scene.field.remove(p);
      }
      expect(game.scene.tripleWideField).toBe(true);
      const phase = new PartyReorderSwitchPhase(true);
      vi.spyOn(phase, "end").mockImplementation(() => {});
      await phase.start();
      expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
    });

    it("waits for a running zoom tween to the same zoom instead of adding a shorter one (a triple battle)", async () => {
      const { players } = await startTriple();
      const fieldScale = (game.scene.field as any).scale;
      (game.scene.field as any).scale = 6;
      vi.spyOn(players[1], "getSpriteScale").mockReturnValue(1.1); // an alpha: the plain triple's 0.925
      const fieldTweens: { scale: number; duration: number; onComplete: () => void }[] = [];
      vi.spyOn(game.scene.tweens, "add").mockImplementation(((config: any) => {
        if (config.targets === game.scene.field) {
          fieldTweens.push(config);
          return { isPlaying: () => true };
        }
        config.onComplete?.();
      }) as never);
      try {
        const plainZoom = game.scene.updateFieldScale();
        expect(fieldTweens.map(t => t.scale)).toEqual([0.925 * 6]);
        // the field is at 0.925 now; a giant comes out: P5 at zoom 1 in one 400 ms change, asked twice (SummonPhase)
        (game.scene.field as any).scale = 0.925 * 6;
        fieldTweens[0].onComplete();
        await plainZoom;
        vi.spyOn(players[0], "getSpriteScale").mockReturnValue(1.5);
        let resolved = 0;
        const both = [game.scene.updateFieldScale(), game.scene.updateFieldScale()].map(p => p.then(() => resolved++));
        expect(game.scene.tripleFieldLayout.mode).toBe("p5");
        expect(fieldTweens.slice(1).map(t => [t.scale, Number(t.duration)])).toEqual([[6, 400]]);
        expect(resolved).toBe(0);
        fieldTweens[1].onComplete();
        await Promise.all(both);
        expect(resolved).toBe(2);
      } finally {
        // no tween left that the next test's zoom would wait for
        for (const t of fieldTweens) {
          t.onComplete();
        }
        await new Promise(r => setTimeout(r, 0));
        (game.scene.field as any).scale = fieldScale;
      }
    });

    it("shows an enemy trainer in D3 on its plain triple spot on screen, drawn 0.6x (11-28 pick)", async () => {
      const { enemies } = await startTriple();
      const trainer = {
        x: 244,
        y: 64,
        scaleX: 1,
        scaleY: 1,
        setScale(x: number, y = x) {
          this.scaleX = x;
          this.scaleY = y;
        },
      };
      // outside D3: nothing moves
      expect(placeTrainerForWideShow(trainer)).toBe(1);
      expect([trainer.x, trainer.y, trainer.scaleX]).toEqual([244, 64, 1]);
      await giants(enemies[0]);
      const k = placeTrainerForWideShow(trainer);
      expect(k).toBeCloseTo(1 / TRIPLE_WIDE_ZOOM, 9);
      expect(wideTrainerSlideFactor(trainer)).toBe(k);
      // its own size (the user's pick 11-28, "0.6배로 하죠"): drawn through the 0.6 zoom like the field
      expect([trainer.scaleX, trainer.scaleY]).toEqual([1, 1]);
      // its slide ends on screen at (228, 80), its plain triple spot
      const [sx, sy] = screenPointFromField([trainer.x - 16 * k, trainer.y + 16 * k], TRIPLE_WIDE_ZOOM);
      expect(sx).toBeCloseTo(228, 9);
      expect(sy).toBeCloseTo(80, 9);
      expect([trainer.x, trainer.y]).toEqual(fieldPointFromScreen([244, 64], TRIPLE_WIDE_ZOOM));
      // hidden again: back on its own pose and size
      restoreTrainerAfterWideShow(trainer);
      expect([trainer.x, trainer.y, trainer.scaleX, trainer.scaleY]).toEqual([244, 64, 1, 1]);
      expect(wideTrainerSlideFactor(trainer)).toBe(1);
    });

    it("leaves a plain triple's form change that makes no giant as it was (no size, no zoom)", async () => {
      const { players } = await startTriple();
      const zoom = vi.spyOn(game.scene, "updateFieldScale");
      await players[0].changeForm({ formKey: "" } as SpeciesFormChange);
      expect(zoom).not.toHaveBeenCalled();
      expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
    });
  });

  it("faces slot to slot with the target cursor in P5 (the two sides' spots are not symmetric there)", async () => {
    const { players } = await startTriple();
    await giants(players[0]);
    expect(game.scene.tripleFieldLayout.mode).toBe("p5");
    expect([PLAYER, PLAYER_2, PLAYER_3, ENEMY, ENEMY_2, ENEMY_3].map(i => getTargetColumnX(i))).toEqual([
      -44, 0, 44, -44, 0, 44,
    ]);
    const steps: [number, BattlerIndex, Button, BattlerIndex][] = [
      [1, PLAYER, Button.UP, ENEMY],
      [0, PLAYER_2, Button.UP, ENEMY_2],
      [0, PLAYER_3, Button.UP, ENEMY_3],
      [1, ENEMY, Button.DOWN, PLAYER],
      [0, ENEMY_3, Button.DOWN, PLAYER_3],
      [2, ENEMY_2, Button.DOWN, PLAYER_2],
    ];
    for (const [user, from, button, to] of steps) {
      await game.scene.ui.setMode(UiMode.MESSAGE);
      await game.scene.ui.setMode(UiMode.TARGET_SELECT, user, MoveId.TACKLE, () => {});
      const handler = game.scene.ui.getHandler() as TargetSelectUiHandler;
      handler.setCursor(from);
      handler.processInput(button);
      expect(handler.getCursor(), `user ${user}: ${BattlerIndex[from]} ${Button[button]}`).toBe(to);
    }
  });

  it("starts a stat change's arrows at the feet in P5", async () => {
    const { players } = await startTriple();
    expect(wideStatArrowOrigin(players[0], false)).toBeNull();
    await giants(players[0]);
    Object.assign(game.scene.field as any, { scale: 6, x: 0, y: 0 });
    expect(wideStatArrowOrigin(players[2], false)).toEqual([players[2].x * 6, players[2].y * 6]);
    expect(wideStatArrowOrigin(players[2], true)).toEqual([players[2].x * 6, (players[2].y + 160) * 6]);
  });

  for (const style of ["single", "double"] as const) {
    it(`never leaves the plain layout in a ${style} battle with a player giant (place, size, zoom, ground)`, async () => {
      game.override.battleStyle(style);
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP);
      const field = [...game.scene.getPlayerField(), ...game.scene.getEnemyField()];
      const before = field.map(place);
      const zoom = vi.spyOn(game.scene, "setFieldScale");
      vi.spyOn(game.scene.getPlayerField()[0], "getSpriteScale").mockReturnValue(1.5);
      game.scene.getPlayerField()[0].updateScale();
      await game.scene.updateFieldScale();
      expect(zoom).toHaveBeenLastCalledWith(0.75, false, PLAIN_TRIPLE_LAYOUT);
      expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
      expect(game.scene.getPlayerField()[0].scaleX).toBe(1.5);
      expect(game.scene.getPlayerField()[0].getFieldDisplayScale()).toBe(1);
      expect(field.map(place)).toEqual(before);
      expect(homeGrounds()).toBe(true);
      // asking for P5 outside a triple battle does nothing
      expect(applyTripleFieldLayout(layoutOf("p5", "", "1"), 0)).toBeUndefined();
      expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
    });
  }

  it("keeps a plain triple (an alpha only) exactly as it was: the old zoom, the plain spots and sizes", async () => {
    const { players } = await startTriple();
    const field = [...game.scene.getPlayerField(), ...game.scene.getEnemyField()];
    const before = field.map(place);
    const zoom = vi.spyOn(game.scene, "setFieldScale");
    vi.spyOn(players[1], "getSpriteScale").mockReturnValue(1.1);
    await game.scene.updateFieldScale();
    expect(zoom).toHaveBeenLastCalledWith(0.925, false, PLAIN_TRIPLE_LAYOUT);
    expect(field.map(place)).toEqual(before);
    expect(players.every(p => p.getFieldDisplayScale() === 1)).toBe(true);
    expect(homeGrounds()).toBe(true);
  });
});
