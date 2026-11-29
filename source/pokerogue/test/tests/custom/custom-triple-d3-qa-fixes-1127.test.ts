// Local fork (2026-11-27 evening): regression tests for the QA fixes of the triple battle's wide layout (D3 with a larger
// ground, battle-slot-layout.ts): the zoom's transition in straight lines on screen, the next wave's slide from off
// screen, the parked platform, leaving the layout for a wave that is not a triple battle / after a recall / when the
// last big sprite faints, the target cursor's columns, the stat arrows' place, and the Commander animation's draw
// order. Single and double battles, and a triple without a big sprite, must stay exactly as they were.
// 11-27 night (second round): D3 is for an enemy giant only (a player-only giant takes P5), the recall goes back to the
// plain triple at zoom 1 (the trainer intro fix), and the target columns are the slots in a giant layout.

import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { Button } from "#enums/buttons";
import { MoveId } from "#enums/move-id";
import { PokemonAnimType } from "#enums/pokemon-anim-type";
import { SpeciesId } from "#enums/species-id";
import { UiMode } from "#enums/ui-mode";
import {
  applyTripleFieldLayout,
  centerSpotOffset,
  emptySlotColumn,
  encounterSlideDistance,
  FIELD_CENTER_FEET,
  hideParkedArenaInWide,
  legacyFieldZoom,
  PLAIN_TRIPLE_LAYOUT,
  screenPointFromField,
  showParkedArena,
  TRIPLE_SLOT_OFFSETS,
  TRIPLE_WIDE_SLIDE_EXTRA,
  type TripleFieldLayout,
  tripleWideGroundTransform,
  tripleWideSlotOffset,
  wideStatArrowOrigin,
  wideTransitionShare,
} from "#field/battle-slot-layout";
import type { Pokemon } from "#field/pokemon";
import { PokemonAnimPhase } from "#phases/pokemon-anim-phase";
import { GameManager } from "#test/framework/game-manager";
import { getTargetColumnX, type TargetSelectUiHandler } from "#ui/target-select-ui-handler";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { PLAYER, PLAYER_2, PLAYER_3, ENEMY, ENEMY_2, ENEMY_3 } = BattlerIndex;
const SLOTS = [0, 1, 2] as const;

describe("Local fork - triple wide layout QA fixes (pure)", () => {
  it("moves every field point of the layout change in a straight line on screen while the zoom changes", () => {
    const anchor = [160, 132] as const;
    for (const [z0, z1] of [
      [1, 0.6],
      [0.6, 1],
      [0.75, 0.6],
    ]) {
      const zoomAt = (v: number) => z0 + (z1 - z0) * v;
      // a foot moving from one spot to another (field px), and where it is drawn at both ends
      const from = [60, 138];
      const to = [-13.3, 140.7];
      const s0 = screenPointFromField(from as [number, number], z0);
      const s1 = screenPointFromField(to as [number, number], z1);
      for (const v of [0, 0.1, 0.25, 0.5, 0.8, 1]) {
        const share = wideTransitionShare(v, z0, z1);
        const field = [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share];
        const z = zoomAt(v);
        const screen = [anchor[0] + (field[0] - anchor[0]) * z, anchor[1] + (field[1] - anchor[1]) * z];
        expect(screen[0]).toBeCloseTo(s0[0] + (s1[0] - s0[0]) * v, 9);
        expect(screen[1]).toBeCloseTo(s0[1] + (s1[1] - s0[1]) * v, 9);
      }
    }
    // the ends, and a zoom that stays
    expect(wideTransitionShare(0, 1, 0.6)).toBe(0);
    expect(wideTransitionShare(1, 1, 0.6)).toBe(1);
    expect(wideTransitionShare(0.3, 0.6, 0.6)).toBe(0.3);
  });

  it("gives the zoom the field had before the wide layout (the old formula), 1 for an empty field", () => {
    expect(legacyFieldZoom([1, 1.5, 1])).toBe(0.75);
    expect(legacyFieldZoom([1.65])).toBe(0.7);
    expect(legacyFieldZoom([1, 1, 1])).toBe(1);
    expect(legacyFieldZoom([])).toBe(1);
  });
});

describe("Local fork - triple wide layout QA fixes (in battle)", () => {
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

  /**
   * Gives `pokemon` a 1.5x sprite: an enemy turns the wide layout (D3) on, a player's Pokémon P5 (11-27 night)
   */
  async function makeGiant(pokemon: Pokemon) {
    const scale = vi.spyOn(pokemon, "getSpriteScale").mockReturnValue(1.5);
    await game.scene.updateFieldScale();
    expect(game.scene.tripleFieldLayout.mode).toBe(pokemon.isPlayer() ? "p5" : "d3");
    return scale;
  }

  /** setFieldScale's calls as "zoom,mode" (11-27 night: the layout is an object, not a flag) */
  const zoomCalls = (spy: { mock: { calls: unknown[][] } }) =>
    spy.mock.calls.map(
      ([zoom, _instant, layout]) => `${zoom},${((layout as TripleFieldLayout) ?? PLAIN_TRIPLE_LAYOUT).mode}`,
    );

  async function splashAll(): Promise<void> {
    for (const slot of [PLAYER, PLAYER_2, PLAYER_3] as const) {
      if (game.scene.getPlayerField()[slot]?.isActive(true)) {
        game.move.select(MoveId.SPLASH, slot);
      }
    }
  }

  describe("the next wave's slide", () => {
    it("starts further left and slides further only in the wide layout", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      const a = { x: 10 };
      const b = { x: -280 };
      expect(encounterSlideDistance([a, b, null, undefined])).toBe(300);
      expect([a.x, b.x]).toEqual([10, -280]);

      // P5 (a player giant): the enemy side of a plain triple, the usual slide
      await makeGiant(game.scene.getPlayerField()[1]);
      expect(encounterSlideDistance([a, b, null, undefined])).toBe(300);
      expect([a.x, b.x]).toEqual([10, -280]);

      await makeGiant(game.scene.getEnemyField()[1]);
      expect(encounterSlideDistance([a, b, a, null])).toBe(300 + TRIPLE_WIDE_SLIDE_EXTRA);
      // each one once, a repeat included
      expect([a.x, b.x]).toEqual([10 - TRIPLE_WIDE_SLIDE_EXTRA, -280 - TRIPLE_WIDE_SLIDE_EXTRA]);
    });

    it("starts the new foes and their platform off screen in the wide layout (screen x of the first frame)", () => {
      // the wide spots' first frame: 524 px left of the rest, at 0.6
      for (const slot of SLOTS) {
        const [ox] = tripleWideSlotOffset(slot, false);
        const restX = FIELD_CENTER_FEET.enemy[0] + ox;
        const [startX] = screenPointFromField([restX - 300 - TRIPLE_WIDE_SLIDE_EXTRA, 84], 0.6);
        expect(startX).toBeLessThan(-20);
      }
      // the platform's ground, its texture's columns up to 280 (as at zoom 1, where -280 hides it exactly)
      const ground = tripleWideGroundTransform(false);
      const right = -280 - TRIPLE_WIDE_SLIDE_EXTRA + ground.x + ground.scale * 280;
      expect(screenPointFromField([right, 0], 0.6)[0]).toBeLessThanOrEqual(0);
      // without the extra it showed up to x 132.8
      expect(screenPointFromField([-280 + ground.x + ground.scale * 280, 0], 0.6)[0]).toBeCloseTo(132.8, 6);
    });

    it("keeps a double battle's slide (300 px from -66 + offset) with a giant", async () => {
      game.override.battleStyle("double");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP);
      vi.spyOn(game.scene.getPlayerField()[0], "getSpriteScale").mockReturnValue(1.5);
      await game.scene.updateFieldScale();
      expect(game.scene.tripleWideField).toBe(false);
      await splashAll();
      await game.doKillOpponents();
      await game.toNextWave();
      for (const foe of game.scene.getEnemyField()) {
        expect(foe.x).toBe(-66 + foe.getFieldPositionOffset()[0]);
      }
    });
  });

  describe("the parked platform", () => {
    it("hides a platform parked at -280 only in the wide layout, until it slides in or the game resets", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      const base = game.scene.arenaEnemy;
      const visible = vi.spyOn(base, "setVisible");
      hideParkedArenaInWide(base);
      expect(visible).not.toHaveBeenCalled();
      showParkedArena();
      expect(visible).not.toHaveBeenCalled();

      await makeGiant(game.scene.getEnemyField()[0]);
      hideParkedArenaInWide(base);
      expect(visible).toHaveBeenLastCalledWith(false);
      showParkedArena();
      expect(visible).toHaveBeenLastCalledWith(true);

      hideParkedArenaInWide(base);
      game.scene.reset();
      expect(visible).toHaveBeenLastCalledWith(true);
    });
  });

  describe("leaving the wide layout", () => {
    it("leaves it for a wave that is not a triple battle, at the old zoom, before the new foe is made", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      // a player giant (P5 since 11-27 night); a giant layout either way
      await makeGiant(game.scene.getPlayerField()[0]);
      const zoom = vi.spyOn(game.scene, "setFieldScale");

      await splashAll();
      await game.doKillOpponents();
      game.override.battleStyle("single");
      // whether a giant layout was still on when each new foe was made (it put them on its centre spot)
      const addEnemy = game.scene.addEnemyPokemon.bind(game.scene);
      const modeWhenMade: string[] = [];
      vi.spyOn(game.scene, "addEnemyPokemon").mockImplementation((...args) => {
        modeWhenMade.push(game.scene.tripleFieldLayout.mode);
        return addEnemy(...args);
      });
      await game.toNextWave();
      expect(modeWhenMade.length).toBeGreaterThan(0);
      expect(modeWhenMade.every(mode => mode === "plain")).toBe(true);

      expect(game.scene.currentBattle.getBattlerCount()).toBe(1);
      expect(game.scene.tripleFieldLayout.mode).toBe("plain");
      // out at the old zoom (a big sprite's 0.75) and never back in a giant layout
      const calls = zoomCalls(zoom);
      const out = calls.indexOf("0.75,plain");
      expect(out).toBeGreaterThanOrEqual(0);
      expect(calls.slice(out).filter(c => !c.endsWith(",plain"))).toEqual([]);
      // the new foe stands on the normal centre spot (x once the +300 slide is done)
      const foe = game.scene.getEnemyField()[0];
      expect(foe.getFieldPositionOffset()).toEqual([0, 0]);
      expect([foe.x + 300, foe.y]).toEqual([FIELD_CENTER_FEET.enemy[0], FIELD_CENTER_FEET.enemy[1]]);
    });

    // 11-27 night (the trainer intro fix): out at the recall to the plain triple at zoom 1 (it was the recalled giant's
    // old 0.75, which drew the next trainer small and off its spot while it spoke), back in when the giant comes out
    it("leaves it once a recall empties the field (a trainer wave), for the plain triple at zoom 1", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      await makeGiant(game.scene.getPlayerField()[1]);
      const leave = vi.spyOn(game.scene, "leaveTripleWideField");
      const zoom = vi.spyOn(game.scene, "setFieldScale");

      await splashAll();
      await game.doKillOpponents();
      game.override.battleType(BattleType.TRAINER);
      await game.toNextWave();

      // 11-28 review fix: the giant's own recall already leaves P5 (a recalled Pokémon no longer counts for the layout),
      // so the recall's leaveTripleWideField([]) finds the plain layout; never with the recalled giant's old scale
      expect(leave.mock.calls.every(([scales]) => scales.length === 0)).toBe(true);
      const calls = zoomCalls(zoom);
      expect(calls.indexOf("1,plain")).toBeGreaterThanOrEqual(0);
      expect(calls).not.toContain("0.75,plain");
      // the player's giant is sent out again: P5 (the new foes have no giant)
      expect(calls.lastIndexOf("1,p5")).toBeGreaterThan(calls.indexOf("1,plain"));
      expect(game.scene.tripleFieldLayout.mode).toBe("p5");
    });

    it("leaves it when the last big sprite faints (triple), not in a double battle", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      const foes = game.scene.getEnemyField();
      const players = game.scene.getPlayerField();
      const before = players.map(p => [p.x, p.y]);
      await makeGiant(foes[1]);
      const zoom = vi.spyOn(game.scene, "setFieldScale");

      foes[1].hp = 1;
      game.move.select(MoveId.TACKLE, PLAYER, ENEMY_2);
      game.move.select(MoveId.SPLASH, PLAYER_2);
      game.move.select(MoveId.SPLASH, PLAYER_3);
      await game.toNextTurn();

      expect(foes[1].isFainted()).toBe(true);
      expect(zoom).toHaveBeenCalledWith(1, false, PLAIN_TRIPLE_LAYOUT);
      expect(game.scene.tripleWideField).toBe(false);
      players.forEach((p, i) => {
        expect(p.x).toBeCloseTo(before[i][0], 9);
        expect(p.y).toBeCloseTo(before[i][1], 9);
      });
    });

    it("keeps a double battle's zoom when its big sprite faints (until the next summon, as before)", async () => {
      game.override.battleStyle("double");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP);
      const foes = game.scene.getEnemyField();
      vi.spyOn(foes[1], "getSpriteScale").mockReturnValue(1.5);
      await game.scene.updateFieldScale();
      const zoom = vi.spyOn(game.scene, "setFieldScale");
      const update = vi.spyOn(game.scene, "updateFieldScale");

      foes[1].hp = 1;
      game.move.select(MoveId.TACKLE, PLAYER, ENEMY_2);
      game.move.select(MoveId.SPLASH, PLAYER_2);
      await game.toNextTurn();

      expect(foes[1].isFainted()).toBe(true);
      expect(update).not.toHaveBeenCalled();
      expect(zoom).not.toHaveBeenCalled();
    });
  });

  describe("the target cursor's columns", () => {
    async function openTargets(user: number) {
      await game.scene.ui.setMode(UiMode.MESSAGE);
      await game.scene.ui.setMode(UiMode.TARGET_SELECT, user, MoveId.TACKLE, () => {});
      expect(game.scene.ui.mode).toBe(UiMode.TARGET_SELECT);
      return game.scene.ui.getHandler() as TargetSelectUiHandler;
    }

    it("faces left to left, centre to centre and right to right in the wide layout too", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      const normal = [PLAYER, PLAYER_2, PLAYER_3, ENEMY, ENEMY_2, ENEMY_3].map(i => getTargetColumnX(i));
      // the normal layout's columns are the spots' offsets, as before
      expect(normal).toEqual([
        ...TRIPLE_SLOT_OFFSETS.player.map(o => o[0]),
        ...TRIPLE_SLOT_OFFSETS.enemy.map(o => o[0]),
      ]);
      expect(SLOTS.map(slot => emptySlotColumn(slot, true))).toEqual([-44, 0, 44]);

      await makeGiant(game.scene.getEnemyField()[1]);
      const wide = [PLAYER, PLAYER_2, PLAYER_3, ENEMY, ENEMY_2, ENEMY_3].map(i => getTargetColumnX(i));
      for (const slot of SLOTS) {
        expect(wide[slot]).toBeCloseTo(wide[3 + slot], 9);
        expect(wide[slot]).toBeCloseTo(emptySlotColumn(slot, true), 9);
        expect(wide[slot]).toBeCloseTo(emptySlotColumn(slot, false), 9);
      }
      // 11-27 night: by slot in a giant layout (the feet tables move the two sides unevenly), 44 apart as in the plain
      expect(wide[1]).toBeCloseTo(0, 9);
      expect(wide[2]).toBeCloseTo(44, 9);
      expect(centerSpotOffset(true)).toEqual(tripleWideSlotOffset(1, true));

      const steps: [number, BattlerIndex, Button, BattlerIndex][] = [
        [0, PLAYER_2, Button.UP, ENEMY_2],
        [0, PLAYER_3, Button.UP, ENEMY_3],
        [1, PLAYER, Button.UP, ENEMY],
        [0, ENEMY_2, Button.DOWN, PLAYER_2],
        [0, ENEMY_3, Button.DOWN, PLAYER_3],
        [1, ENEMY, Button.DOWN, PLAYER],
      ];
      for (const [user, from, button, to] of steps) {
        const handler = await openTargets(user);
        handler.setCursor(from);
        handler.processInput(button);
        expect(handler.getCursor(), `user ${user}: ${BattlerIndex[from]} ${Button[button]}`).toBe(to);
      }
    });
  });

  describe("the stat arrows", () => {
    /** The test scene's field keeps no scale: give it the real game's transform for a zoom */
    function setField(zoom: number): void {
      const s = zoom * 6;
      Object.assign(game.scene.field as any, { scale: s, x: (320 * 6 - 320 * s) / 2, y: 132 * 6 - 132 * s });
    }

    it("start at the Pokémon's feet on screen in the wide layout, and as before anywhere else", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      const foe = game.scene.getEnemyField()[0];
      setField(1);
      expect(wideStatArrowOrigin(foe, false)).toBeNull();

      await makeGiant(game.scene.getEnemyField()[1]);
      setField(0.6);
      const [sx, sy] = screenPointFromField([foe.x, foe.y], 0.6);
      const [x, y] = wideStatArrowOrigin(foe, false)!;
      expect(x).toBeCloseTo(sx * 6, 9);
      expect(y).toBeCloseTo(sy * 6, 9);
      // a rise starts 160 px below the feet and slides up to them
      expect(wideStatArrowOrigin(foe, true)![1]).toBeCloseTo((sy + 160) * 6, 9);
      await applyTripleFieldLayout(PLAIN_TRIPLE_LAYOUT, 0);
    });
  });

  describe("the Commander animation's draw order", () => {
    /** A stand-in for a Pokémon sprite: the test scene's sprites have no frame, which the animation reads */
    function fakeSprite(): any {
      const sprite: any = {
        x: 0,
        y: 0,
        height: 10,
        texture: {},
        frame: { name: "0" },
        renderNodeData: { SpriteSubmitter: {} },
        destroy: () => {},
      };
      sprite.setRenderNodeData = Object.assign(() => sprite, { SpriteSubmitter: {} });
      for (const method of ["setOrigin", "setScale", "setVisible", "setFrame", "on"]) {
        sprite[method] = () => sprite;
      }
      return sprite;
    }

    /** Runs one Commander animation phase by itself (its tweens end at once in the test scene); returns its sprites */
    function runCommanderAnim(type: PokemonAnimType, pokemon: Pokemon, tatsugiri: Pokemon): unknown[] {
      const made: unknown[] = [];
      vi.spyOn(game.scene, "addPokemonSprite").mockImplementation(() => {
        const sprite = fakeSprite();
        made.push(sprite);
        return sprite;
      });
      for (const p of new Set([pokemon, tatsugiri])) {
        vi.spyOn(p, "getSprite").mockReturnValue(fakeSprite());
      }
      const phase = new PokemonAnimPhase(type, pokemon);
      const end = vi.spyOn(phase, "end").mockImplementation(() => {});
      phase.start();
      expect(end).toHaveBeenCalled();
      return made;
    }

    async function start(
      style: "double" | "triple",
      ...species: [SpeciesId, SpeciesId] | [SpeciesId, SpeciesId, SpeciesId]
    ) {
      game.override.battleStyle(style).ability(AbilityId.COMMANDER);
      vi.spyOn(game.scene, "triggerPokemonBattleAnim").mockReturnValue(true);
      await game.classicMode.startBattle(...species);
      const [dondozo, tatsugiri] = game.scene.getPlayerField();
      expect(tatsugiri.getCommandedDondozo()).toBe(dondozo);
      return { dondozo, tatsugiri };
    }

    const at = (item: unknown) => game.scene.field.list.indexOf(item as never);

    it("keeps the slot order in a triple battle: the Tatsugiri goes in and out under its Dondozo", async () => {
      const { dondozo, tatsugiri } = await start("triple", SpeciesId.DONDOZO, SpeciesId.TATSUGIRI, SpeciesId.SHUCKLE);
      const field = [...game.scene.getEnemyField(), ...game.scene.getPlayerField()];
      const bringToTop = vi.spyOn(game.scene.field, "bringToTop");
      const sorted = () => [...field].sort((a, b) => at(a) - at(b));

      const [jumping] = runCommanderAnim(PokemonAnimType.COMMANDER_APPLY, tatsugiri, tatsugiri);
      expect(bringToTop).not.toHaveBeenCalled();
      expect(at(jumping)).toBe(at(dondozo) - 1);
      expect(sorted()).toEqual(field);

      tatsugiri.setVisible(false);
      const [coming] = runCommanderAnim(PokemonAnimType.COMMANDER_REMOVE, dondozo, tatsugiri);
      expect(bringToTop).not.toHaveBeenCalled();
      expect(at(coming)).toBe(at(dondozo) - 1);
      expect(sorted()).toEqual(field);
    });

    it("still brings the Dondozo to the top in a double battle", async () => {
      const { dondozo, tatsugiri } = await start("double", SpeciesId.DONDOZO, SpeciesId.TATSUGIRI);
      const bringToTop = vi.spyOn(game.scene.field, "bringToTop");
      runCommanderAnim(PokemonAnimType.COMMANDER_APPLY, tatsugiri, tatsugiri);
      expect(bringToTop).toHaveBeenCalledWith(dondozo);
      bringToTop.mockClear();
      tatsugiri.setVisible(false);
      runCommanderAnim(PokemonAnimType.COMMANDER_REMOVE, dondozo, tatsugiri);
      expect(bringToTop).toHaveBeenCalledWith(dondozo);
    });
  });
});
