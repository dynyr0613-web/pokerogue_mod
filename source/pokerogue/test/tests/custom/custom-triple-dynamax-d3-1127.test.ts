// Local fork (2026-11-27 evening): the wide layout of a triple battle with a big (G-Max / Dynamax) sprite, the user's
// decision of 16:50 (variant D3: a fixed 0.6 zoom and wider spots, plus a larger ground and the enemy feet lower; the
// prototype tools/triple_ui/dynamax_d3_ground.py, candidate G1.2), and the strict slot draw order of 16:55. The layout
// math is pure (battle-slot-layout.ts); in battle the spots, the ground sprites and the zoom go there and back exactly,
// and single / double battles, a triple without a big sprite and an alpha-only field keep the old zoom and spots.
// 11-27 night (second round): D3 is for an enemy giant only (a player-only giant takes P5, covered with the feet tables
// in custom-triple-giant-layouts-1127.test.ts), and D3's feet come from tables by where the giants stand.

import { settings } from "#app/global-settings-manager";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { DamageNumbersMode } from "#enums/damage-numbers-mode";
import { FieldPosition } from "#enums/field-position";
import { MoveId } from "#enums/move-id";
import { SpeciesId } from "#enums/species-id";
import {
  ARENA_BASE_REST,
  applyTripleFieldLayout,
  FIELD_CENTER_FEET,
  fieldPointFromScreen,
  fieldPointInFieldUI,
  fieldZoomFor,
  GROUND_HOME,
  layoutSpotOffset,
  PLAIN_TRIPLE_LAYOUT,
  screenPointFromField,
  TRIPLE_BIG_SPRITE_SCALE,
  TRIPLE_SLOT_OFFSETS,
  TRIPLE_WIDE_GROUND,
  TRIPLE_WIDE_SCREEN_FEET,
  TRIPLE_WIDE_ZOOM,
  type TripleFieldLayout,
  tripleFieldLayoutFor,
  tripleWideGroundTransform,
  tripleWideSlotOffset,
} from "#field/battle-slot-layout";
import type { Pokemon } from "#field/pokemon";
import { GameManager } from "#test/framework/game-manager";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** BattleScene.updateFieldScale's formula before the wide layout */
const oldZoom = (scales: number[]) =>
  Math.floor(Math.pow(1 / scales.reduce((h, s) => Math.max(s, h), 0), 0.7) * 40) / 40;

const SLOTS = [0, 1, 2] as const;

/** A stand-in for a Pokémon on the field, for the layout pick (11-27 night) */
const fieldMon = (id: number, player: boolean, slot: 0 | 1 | 2, scale: number) => ({
  id,
  fieldPosition: [FieldPosition.TRIPLE_LEFT, FieldPosition.TRIPLE_CENTER, FieldPosition.TRIPLE_RIGHT][slot],
  switchOutStatus: false, // 11-28: on the field
  isOnField: () => true,
  getFieldIndex: () => slot,
  isPlayer: () => player,
  getSpriteScale: () => scale,
  getBattleSpriteId: () => `${player ? "back__" : ""}143`,
});

describe("Local fork - triple wide layout for a big sprite (pure)", () => {
  it("takes the fixed 0.6 zoom (D3) only in a triple battle with an enemy sprite larger than 1.25x", () => {
    expect(TRIPLE_WIDE_ZOOM).toBe(0.6);
    expect(TRIPLE_BIG_SPRITE_SCALE).toBe(1.25);
    const pick = (enemy: number[], player: number[]) =>
      tripleFieldLayoutFor([
        ...enemy.map((s, i) => fieldMon(10 + i, false, i as 0 | 1 | 2, s)),
        ...player.map((s, i) => fieldMon(20 + i, true, i as 0 | 1 | 2, s)),
      ]).mode;
    expect(pick([1, 1.5, 1], [1, 1, 1])).toBe("d3");
    expect(pick([1.65, 1, 1], [1, 1, 1])).toBe("d3"); // an alpha giant: the same zoom
    expect(pick([1.5], [])).toBe("d3"); // a lone giant
    expect(pick([1, 1.5, 1], [1.5, 1, 1])).toBe("d3"); // giants on both sides
    // 11-27 night: a giant on the player's side only is P5 (no zoom), not D3
    expect(pick([1, 1, 1], [1, 1.5, 1])).toBe("p5");
    expect(fieldZoomFor([1, 1.5, 1], "d3")).toBe(0.6);
    expect(fieldZoomFor([1, 1.5, 1], "p5")).toBe(1);
  });

  it("keeps the old formula for single and double battles, a triple without a big sprite and an alpha-only field", () => {
    const cases: number[][] = [[1], [1.5], [1.65], [1.1], [0.9, 1], [1.5, 1], [1.65, 1.1], [1, 1, 1]];
    for (const scales of cases) {
      expect(fieldZoomFor(scales)).toBe(oldZoom(scales));
      expect(fieldZoomFor(scales, "plain")).toBe(oldZoom(scales));
    }
    // an alpha only, or not larger than 1.25: the plain triple at the old zoom
    for (const scales of [
      [1.1, 1, 1],
      [1.25, 1, 0.9],
    ]) {
      expect(tripleFieldLayoutFor(scales.map((s, i) => fieldMon(i, i === 0, (i % 3) as 0 | 1 | 2, s)))).toBe(
        PLAIN_TRIPLE_LAYOUT,
      );
      expect(fieldZoomFor(scales, "plain")).toBe(oldZoom(scales));
    }
    expect(fieldZoomFor([1.5])).toBe(0.75);
    expect(fieldZoomFor([1.65, 1])).toBe(0.7);
  });

  it("turns screen points into field points and back around the anchor (160, 132)", () => {
    expect(fieldPointFromScreen([160, 132], 0.6)).toEqual([160, 132]);
    expect(fieldPointFromScreen([100, 72], 0.5)).toEqual([40, 12]);
    for (const p of [
      [0, 0],
      [236, 89],
      [56, 136],
    ] as const) {
      const [x, y] = screenPointFromField(fieldPointFromScreen(p, 0.6), 0.6);
      expect(x).toBeCloseTo(p[0], 9);
      expect(y).toBeCloseTo(p[1], 9);
    }
  });

  it("puts every foot on its screen spot: 56 apart, the enemy's at y 89, the player's at y 136", () => {
    expect(TRIPLE_WIDE_SCREEN_FEET.enemy).toEqual([
      [180, 89],
      [236, 89],
      [292, 89],
    ]);
    expect(TRIPLE_WIDE_SCREEN_FEET.player).toEqual([
      [56, 136],
      [112, 136],
      [168, 136],
    ]);
    for (const player of [true, false]) {
      const side = player ? "player" : "enemy";
      for (const slot of SLOTS) {
        const [ox, oy] = tripleWideSlotOffset(slot, player);
        const [sx, sy] = screenPointFromField(
          [FIELD_CENTER_FEET[side][0] + ox, FIELD_CENTER_FEET[side][1] + oy],
          TRIPLE_WIDE_ZOOM,
        );
        expect(sx).toBeCloseTo(TRIPLE_WIDE_SCREEN_FEET[side][slot][0], 9);
        expect(sy).toBeCloseTo(TRIPLE_WIDE_SCREEN_FEET[side][slot][1], 9);
      }
    }
    // the prototype's field numbers (metrics_d3_ground.json, G1.2 "slot_offsets")
    const proto = {
      enemy: [
        [-40.667, -23.667],
        [52.667, -23.667],
        [146.0, -23.667],
      ],
      player: [
        [-119.333, -9.333],
        [-26.0, -9.333],
        [67.333, -9.333],
      ],
    };
    for (const slot of SLOTS) {
      expect(tripleWideSlotOffset(slot, false)[0]).toBeCloseTo(proto.enemy[slot][0], 2);
      expect(tripleWideSlotOffset(slot, false)[1]).toBeCloseTo(proto.enemy[slot][1], 2);
      expect(tripleWideSlotOffset(slot, true)[0]).toBeCloseTo(proto.player[slot][0], 2);
      expect(tripleWideSlotOffset(slot, true)[1]).toBeCloseTo(proto.player[slot][1], 2);
    }
    // a fresh array each time
    const a = tripleWideSlotOffset(0, true);
    a[0] = 999;
    expect(tripleWideSlotOffset(0, true)[0]).not.toBe(999);
  });

  it("scales the ground 2x inside the 0.6 field (1.2x on screen) and puts its anchor point on its screen point", () => {
    for (const player of [true, false]) {
      const side = player ? "player" : "enemy";
      const t = tripleWideGroundTransform(player);
      expect(t.scale).toBeCloseTo(2, 9);
      expect(t.scale * TRIPLE_WIDE_ZOOM).toBeCloseTo(TRIPLE_WIDE_GROUND.screenScale, 9);
      const [u, v] = TRIPLE_WIDE_GROUND[side].texturePoint;
      const [rx, ry] = ARENA_BASE_REST[side];
      const [sx, sy] = screenPointFromField([rx + t.x + t.scale * u, ry + t.y + t.scale * v], TRIPLE_WIDE_ZOOM);
      expect(sx).toBeCloseTo(TRIPLE_WIDE_GROUND[side].screenPoint[0], 9);
      expect(sy).toBeCloseTo(TRIPLE_WIDE_GROUND[side].screenPoint[1], 9);
    }
    // the prototype's numbers (G1.2 "platform_child_offset")
    expect(tripleWideGroundTransform(true).x).toBeCloseTo(-128, 2);
    expect(tripleWideGroundTransform(true).y).toBeCloseTo(-132, 2);
    expect(tripleWideGroundTransform(false).x).toBeCloseTo(-165.333, 2);
    expect(tripleWideGroundTransform(false).y).toBeCloseTo(-100.667, 2);
    // the player platform's flat cut (its texture's bottom row, 132) stays at the message window's top edge
    const p = tripleWideGroundTransform(true);
    expect(screenPointFromField([0, p.y + p.scale * 132], TRIPLE_WIDE_ZOOM)[1]).toBeCloseTo(132, 9);
    // the enemy platform's front rim (texture row 90) at screen y 100.4, under the player's top strip (from 90.5)
    const e = tripleWideGroundTransform(false);
    expect(screenPointFromField([0, e.y + e.scale * 90], TRIPLE_WIDE_ZOOM)[1]).toBeCloseTo(100.4, 9);
    expect(GROUND_HOME).toEqual({ x: 0, y: 0, scale: 1 });
  });
});

describe("Local fork - triple wide layout for a big sprite (in battle)", () => {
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
  /** A ground sprite's place and size (the test scene's sprite keeps them on the Phaser sprite it wraps) */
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
  /** The zoom and layout mode of setFieldScale's last call (11-27 night: the layout is an object, not a flag) */
  const lastZoom = (spy: { mock: { lastCall?: readonly unknown[] | undefined } }) => {
    const [zoom, instant, layout] = spy.mock.lastCall as [number, boolean, TripleFieldLayout | undefined];
    return [zoom, instant, (layout ?? PLAIN_TRIPLE_LAYOUT).mode];
  };

  it("moves every spot and the ground into the wide layout and back exactly (triple)", async () => {
    game.override.battleStyle("triple");
    await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX, SpeciesId.EEVEE);
    const players = game.scene.getPlayerField();
    const enemies = game.scene.getEnemyField();
    const bench = game.scene.getPlayerParty()[3];
    const everyone = [...game.scene.getEnemyParty(), ...game.scene.getPlayerParty()];
    const before = everyone.map(place);
    const offsetsBefore = everyone.map(p => p.getFieldPositionOffset());
    expect(game.scene.tripleWideField).toBe(false);
    expect(homeGrounds()).toBe(true);

    const zoom = vi.spyOn(game.scene, "setFieldScale");
    const scale = vi.spyOn(enemies[1], "getSpriteScale").mockReturnValue(1.5);
    await game.scene.updateFieldScale();

    expect(lastZoom(zoom)).toEqual([0.6, false, "d3"]);
    expect(game.scene.tripleWideField).toBe(true);
    // 11-27 night: the enemy feet by the enemy giant's slot (2), the player's (no giant) the first D3 row
    const layout = game.scene.tripleFieldLayout;
    expect([layout.enemyGiants, layout.playerGiants]).toEqual(["2", ""]);
    for (const slot of SLOTS) {
      expect(players[slot].getFieldPositionOffset()).toEqual(tripleWideSlotOffset(slot, true));
      expect(enemies[slot].getFieldPositionOffset()).toEqual(layoutSpotOffset(layout, slot, false));
    }
    // each one moved by its spot's change, the bench too (its spot keeps x / y = centre + offset)
    everyone.forEach((p, i) => {
      const off = p.getFieldPositionOffset();
      expect(p.x).toBeCloseTo(before[i][0] + off[0] - offsetsBefore[i][0], 9);
      expect(p.y).toBeCloseTo(before[i][1] + off[1] - offsetsBefore[i][1], 9);
    });
    expect(bench.fieldPosition).toBe(FieldPosition.CENTER);
    expect(bench.getFieldPositionOffset()).toEqual(tripleWideSlotOffset(1, true));
    // the player's feet land on their screen spots
    for (const slot of SLOTS) {
      const [sx, sy] = screenPointFromField([players[slot].x, players[slot].y], TRIPLE_WIDE_ZOOM);
      expect(sx).toBeCloseTo(TRIPLE_WIDE_SCREEN_FEET.player[slot][0], 9);
      expect(sy).toBeCloseTo(TRIPLE_WIDE_SCREEN_FEET.player[slot][1], 9);
    }
    // all four platforms' ground sprites (the next wave's and the biome change's too)
    for (const g of grounds()) {
      const t = tripleWideGroundTransform(g.player);
      expect(g.t).toEqual([t.x, t.y, t.scale, t.scale]);
    }

    // a second call with the same field changes nothing
    const wide = everyone.map(place);
    await game.scene.updateFieldScale();
    expect(everyone.map(place)).toEqual(wide);

    // the giant shrinks (the Dynamax ends, it faints or leaves): everything back where it was, exactly
    scale.mockReturnValue(1);
    await game.scene.updateFieldScale();
    expect(lastZoom(zoom)).toEqual([1, false, "plain"]);
    expect(game.scene.tripleWideField).toBe(false);
    everyone.forEach((p, i) => {
      expect(p.x).toBeCloseTo(before[i][0], 9);
      expect(p.y).toBeCloseTo(before[i][1], 9);
    });
    expect(everyone.map(p => p.getFieldPositionOffset())).toEqual(offsetsBefore);
    expect(homeGrounds()).toBe(true);
  });

  // 11-27 night: a player giant (an alpha giant included) takes P5, an enemy alpha giant D3
  it("takes a giant layout for an alpha giant (1.65x), not for an alpha alone (triple)", async () => {
    game.override.battleStyle("triple");
    await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
    const players = game.scene.getPlayerField();
    const zoom = vi.spyOn(game.scene, "setFieldScale");

    const alpha = vi.spyOn(players[2], "getSpriteScale").mockReturnValue(1.1);
    await game.scene.updateFieldScale();
    expect(lastZoom(zoom)).toEqual([oldZoom([1.1]), false, "plain"]);
    expect(game.scene.tripleWideField).toBe(false);
    expect(players[2].getFieldPositionOffset()).toEqual([...TRIPLE_SLOT_OFFSETS.player[2]]);

    alpha.mockReturnValue(1.65);
    await game.scene.updateFieldScale();
    expect(lastZoom(zoom)).toEqual([1, false, "p5"]);
    expect(game.scene.tripleWideField).toBe(false);

    vi.spyOn(game.scene.getEnemyField()[0], "getSpriteScale").mockReturnValue(1.65);
    await game.scene.updateFieldScale();
    expect(lastZoom(zoom)).toEqual([0.6, false, "d3"]);
    expect(game.scene.tripleWideField).toBe(true);
  });

  it("brings a switched-in Pokémon onto its wide spot while the layout is on (triple)", async () => {
    game.override.battleStyle("triple");
    await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX, SpeciesId.EEVEE);
    vi.spyOn(game.scene.getEnemyField()[0], "getSpriteScale").mockReturnValue(1.5);
    await game.scene.updateFieldScale();
    expect(game.scene.tripleWideField).toBe(true);

    game.move.select(MoveId.SPLASH, 0);
    game.doSwitchPokemon(3);
    game.move.select(MoveId.SPLASH, 2);
    await game.toEndOfTurn();

    const players = game.scene.getPlayerField();
    expect(players[1].species.speciesId).toBe(SpeciesId.EEVEE);
    expect(game.scene.tripleWideField).toBe(true);
    const [ox, oy] = tripleWideSlotOffset(1, true);
    expect(players[1].x).toBeCloseTo(FIELD_CENTER_FEET.player[0] + ox, 9);
    expect(players[1].y).toBeCloseTo(FIELD_CENTER_FEET.player[1] + oy, 9);
  });

  // 11-27 night: a player giant that stays is P5 now, whose enemy side is the plain triple's: the next wave's foes come
  // in on the plain spots with the usual 300 px slide, and nothing of theirs moves when the giant leaves
  it("puts the next wave's foes on the plain spots while a player giant stays (P5), and leaves them when it goes", async () => {
    game.override.battleStyle("triple");
    await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
    const giant = vi.spyOn(game.scene.getPlayerField()[1], "getSpriteScale").mockReturnValue(1.5);
    await game.scene.updateFieldScale();
    expect(game.scene.tripleFieldLayout.mode).toBe("p5");

    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
    await game.doKillOpponents();
    await game.toNextWave();

    expect(game.scene.currentBattle.waveIndex).toBe(4);
    expect(game.scene.tripleFieldLayout.mode).toBe("p5");
    const foes = game.scene.getEnemyField();
    const slide = 300;
    for (const slot of SLOTS) {
      const [ox, oy] = TRIPLE_SLOT_OFFSETS.enemy[slot];
      expect(foes[slot].x + slide).toBeCloseTo(FIELD_CENTER_FEET.enemy[0] + ox, 9);
      expect(foes[slot].y).toBeCloseTo(FIELD_CENTER_FEET.enemy[1] + oy, 9);
    }

    giant.mockReturnValue(1);
    await game.scene.updateFieldScale();
    expect(game.scene.tripleFieldLayout.mode).toBe("plain");
    for (const slot of SLOTS) {
      const [ox, oy] = TRIPLE_SLOT_OFFSETS.enemy[slot];
      expect(foes[slot].x + slide).toBeCloseTo(FIELD_CENTER_FEET.enemy[0] + ox, 9);
      expect(foes[slot].y).toBeCloseTo(FIELD_CENTER_FEET.enemy[1] + oy, 9);
    }
  });

  it("makes a new Pokémon on the wide centre spot while the layout is on, on the old one otherwise", async () => {
    game.override.battleStyle("triple");
    await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
    const species = game.scene.getPlayerParty()[0].species;
    const plain = game.scene.addPlayerPokemon(species, 5);
    expect([plain.x, plain.y]).toEqual([...FIELD_CENTER_FEET.player]);

    vi.spyOn(game.scene.getEnemyField()[0], "getSpriteScale").mockReturnValue(1.5);
    await game.scene.updateFieldScale();
    const made = game.scene.addPlayerPokemon(species, 5);
    const [ox, oy] = tripleWideSlotOffset(1, true);
    expect(made.fieldPosition).toBe(FieldPosition.CENTER);
    expect(made.getFieldPositionOffset()).toEqual([ox, oy]);
    expect(made.x).toBeCloseTo(FIELD_CENTER_FEET.player[0] + ox, 9);
    expect(made.y).toBeCloseTo(FIELD_CENTER_FEET.player[1] + oy, 9);
    made.destroy();
    plain.destroy();
  });

  it("leaves the wide layout on any other zoom (the encounter's 1) and on a reset", async () => {
    game.override.battleStyle("triple");
    await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
    const players = game.scene.getPlayerField();
    const before = players.map(place);
    vi.spyOn(game.scene.getEnemyField()[0], "getSpriteScale").mockReturnValue(1.5);
    await game.scene.updateFieldScale();
    expect(game.scene.tripleWideField).toBe(true);

    await game.scene.setFieldScale(1);
    expect(game.scene.tripleWideField).toBe(false);
    players.forEach((p, i) => {
      expect(p.x).toBeCloseTo(before[i][0], 9);
      expect(p.y).toBeCloseTo(before[i][1], 9);
    });
    expect(homeGrounds()).toBe(true);

    await game.scene.updateFieldScale();
    expect(game.scene.tripleWideField).toBe(true);
    game.scene.reset();
    expect(game.scene.tripleWideField).toBe(false);
    expect(homeGrounds()).toBe(true);
  });

  it("moves a Pokémon's running x / y tweens with it, so a move it is making lands on the new spot", async () => {
    game.override.battleStyle("triple");
    await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
    const target = game.scene.getPlayerField()[2];
    const running = (key: string, start: number, end: number) => ({
      key,
      start,
      end,
      current: start,
      getTarget: () => target,
      isPlayingForward: () => true,
      isPlayingBackward: () => false,
      isHolding: () => false,
      isRepeating: () => false,
    });
    const x = running("x", 10, 20);
    const y = running("y", 30, 40);
    const alpha = running("alpha", 0, 1);
    vi.spyOn(game.scene.tweens, "getTweensOf").mockImplementation((t: unknown) =>
      t === target ? ([{ data: [x, y, alpha] }] as never) : [],
    );
    const [x0, y0] = place(target);
    const before = target.getFieldPositionOffset();
    const d3: TripleFieldLayout = { ...PLAIN_TRIPLE_LAYOUT, mode: "d3", enemyGiants: "2" };
    await applyTripleFieldLayout(d3, 0);
    const after = target.getFieldPositionOffset();
    const [dx, dy] = [after[0] - before[0], after[1] - before[1]];
    expect(target.x).toBeCloseTo(x0 + dx, 9);
    expect(target.y).toBeCloseTo(y0 + dy, 9);
    expect([x.start, x.end]).toEqual([10 + dx, 20 + dx]);
    expect([y.start, y.end]).toEqual([30 + dy, 40 + dy]);
    expect([alpha.start, alpha.end]).toEqual([0, 1]);
    await applyTripleFieldLayout(PLAIN_TRIPLE_LAYOUT, 0);
    expect(target.x).toBeCloseTo(x0, 9);
    expect(x.start).toBeCloseTo(10, 9);
  });

  for (const style of ["single", "double"] as const) {
    it(`changes nothing in a ${style} battle with a giant: old zoom, old spots, ground at home`, async () => {
      game.override.battleStyle(style);
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP);
      const field = [...game.scene.getPlayerField(), ...game.scene.getEnemyField()];
      const before = field.map(place);
      const offsets = field.map(p => p.getFieldPositionOffset());
      const zoom = vi.spyOn(game.scene, "setFieldScale");
      vi.spyOn(game.scene.getPlayerField()[0], "getSpriteScale").mockReturnValue(1.5);
      await game.scene.updateFieldScale();
      expect(zoom).toHaveBeenLastCalledWith(0.75, false, PLAIN_TRIPLE_LAYOUT);
      expect(game.scene.tripleWideField).toBe(false);
      expect(field.map(place)).toEqual(before);
      expect(field.map(p => p.getFieldPositionOffset())).toEqual(offsets);
      expect(homeGrounds()).toBe(true);
      // asking for a giant layout outside a triple battle does nothing either
      for (const mode of ["d3", "p5"] as const) {
        await applyTripleFieldLayout({ ...PLAIN_TRIPLE_LAYOUT, mode, enemyGiants: "1", playerGiants: "1" }, 0);
        expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
        expect(field.map(place)).toEqual(before);
      }
    });
  }

  it("changes nothing in a triple battle without a big sprite", async () => {
    game.override.battleStyle("triple");
    await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
    const field = [...game.scene.getPlayerField(), ...game.scene.getEnemyField()];
    const before = field.map(place);
    const zoom = vi.spyOn(game.scene, "setFieldScale");
    await game.scene.updateFieldScale();
    expect(zoom).toHaveBeenLastCalledWith(1, false, PLAIN_TRIPLE_LAYOUT);
    expect(game.scene.tripleWideField).toBe(false);
    expect(field.map(place)).toEqual(before);
    expect(homeGrounds()).toBe(true);
  });

  describe("damage numbers", () => {
    let mode: DamageNumbersMode;
    beforeEach(() => {
      mode = settings.display.damageNumbersMode;
      settings.update("display", "damageNumbersMode", DamageNumbersMode.SIMPLE);
    });
    afterEach(() => {
      settings.update("display", "damageNumbersMode", mode);
    });

    /** Where the next damage number is made (in fieldUI, which holds it); the test scene's sprite has no height */
    function numberAt(target: Pokemon): [number, number] {
      vi.spyOn(target, "getSprite").mockReturnValue({ height: 40 } as never);
      const text = vi.spyOn(game.scene.add, "text");
      game.scene.damageNumberHandler.add(target, 12);
      const [x, y] = text.mock.calls.at(-1)!;
      text.mockRestore();
      return [x, y];
    }

    /** The test scene's containers keep no scale: give the field and fieldUI the real game's transform */
    function setField(zoom: number): void {
      const { field, fieldUI } = game.scene as any;
      const s = zoom * 6;
      Object.assign(field, { scale: s, x: (320 * 6 - 320 * s) / 2, y: 132 * 6 - 132 * s });
      Object.assign(fieldUI, { scale: 6, x: 0, y: game.scene.scaledCanvas.height * 6 });
    }

    // QA fix (evening): only the wide layout moves the numbers; a triple battle without a big sprite keeps the old
    // placement under its own zoom (an alpha's 0.925) as the hard rule says (it was every triple battle)
    it("goes through the field zoom in a triple battle's wide layout, and stays put in any other triple", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      const foe = game.scene.getEnemyField()[2];
      const old = () => [foe.x, -game.scene.scaledCanvas.height + foe.y - 20];
      setField(1);
      expect(numberAt(foe)).toEqual(old());
      // an alpha's zoom, not the wide layout: the old placement
      setField(0.925);
      expect(numberAt(foe)).toEqual(old());

      // the wide layout, the field as setFieldScale(0.6) leaves it
      await applyTripleFieldLayout({ ...PLAIN_TRIPLE_LAYOUT, mode: "d3", enemyGiants: "3" }, 0);
      expect(game.scene.tripleWideField).toBe(true);
      setField(0.6);
      const [sx, sy] = screenPointFromField([foe.x, foe.y - 20], 0.6);
      const [x, y] = numberAt(foe);
      expect(x).toBeCloseTo(sx, 9);
      expect(y).toBeCloseTo(sy - 180, 9);
      expect(fieldPointInFieldUI(160, 132)).toEqual([160, 132 - 180]);
      await applyTripleFieldLayout(PLAIN_TRIPLE_LAYOUT, 0);
    });

    it("keeps the old placement in a double battle, zoomed or not", async () => {
      game.override.battleStyle("double");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP);
      const foe = game.scene.getEnemyField()[1];
      const old = [foe.x, -game.scene.scaledCanvas.height + foe.y - 20];
      setField(0.75);
      expect(numberAt(foe)).toEqual(old);
    });
  });
});
