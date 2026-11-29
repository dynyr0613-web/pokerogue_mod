// Local fork (2026-11-28): the user's picks of 11-28 morning ("가안으로 하고 / X자몽 위치는 괜찮아보입니다 / 0.6배로
// 하죠 / 정보창 가림은 괜찮습니다 / D3도 괜찮을 듯 하네요 / P5 데미지 숫자 크기는 과하지 않을 정도로만 줄여봅시다"):
// 1. the table move window's type column shows the small type icon by default (가안), the type badge kept behind the
//    constant (ui-small-fixes-1128 checks both looks);
// 2. an enemy trainer shown during a battle in D3 is drawn 0.6x like the field, on the same spot on screen, and goes
//    back to its own pose when it hides; the trainer of the lines before a battle stays at (228, 80), 1x;
// 3. P5's player-side damage numbers 0.875x (about 13 px, they followed the side's drawn 0.75), the foes' and every
//    other mode unchanged.
// (Mega Charizard X's place in P5, the strips over P5 giants and D3's slot-3 substitute stay as they are.)

import { settings } from "#app/global-settings-manager";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { DamageNumbersMode } from "#enums/damage-numbers-mode";
import { MoveId } from "#enums/move-id";
import { SpeciesId } from "#enums/species-id";
import { UiMode } from "#enums/ui-mode";
import {
  layoutDamageNumberScale,
  layoutDisplayScale,
  P5_PLAYER_DAMAGE_NUMBER_SCALE,
  P5_PLAYER_DISPLAY_SCALE,
  PLAIN_TRIPLE_LAYOUT,
  screenPointFromField,
  TRIPLE_WIDE_ZOOM,
  type TripleLayoutMode,
  wideTrainerSlideFactor,
} from "#field/battle-slot-layout";
import type { Pokemon } from "#field/pokemon";
import { NextEncounterPhase } from "#phases/next-encounter-phase";
import { TrainerVictoryPhase } from "#phases/trainer-victory-phase";
import { GameManager } from "#test/framework/game-manager";
import { MockText } from "#test/mocks/mocks-container/mock-text";
import type { FightUiHandler } from "#ui/fight-ui-handler";
import {
  getTableTypeColumn,
  getTableTypeIconLook,
  TABLE_COLUMNS,
  TABLE_NAME_ROOM,
  TABLE_TYPE_ICON_STYLE,
} from "#ui/move-window/style-c/table-layout";
import { TableMoveWindowRenderer } from "#ui/move-window/style-c/table-move-window";
import { getLocalizedSpriteKey } from "#utils/common";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { PLAYER, PLAYER_2, PLAYER_3 } = BattlerIndex;
const MODES: readonly TripleLayoutMode[] = ["plain", "p5", "d3"];

describe("Local fork - the user's picks of 11-28 (pure)", () => {
  it("shows the small type icon in the table's type column by default; the badge stays one constant away", () => {
    expect(TABLE_TYPE_ICON_STYLE).toBe("icon");
    expect(new TableMoveWindowRenderer().typeIconStyle).toBe("icon");
    // the name starts after the small icon's column and gets its room (92.67 px; 90 with the badge)
    const icon = getTableTypeColumn("icon", false);
    expect(TABLE_COLUMNS.name).toBe(icon.nameX);
    expect(TABLE_COLUMNS.name).toBeCloseTo(30.33, 2);
    expect(TABLE_NAME_ROOM).toBeCloseTo(92.67, 2);
    // the badge path, unchanged behind the constant
    expect(getTableTypeColumn("badge", false)).toMatchObject({ nameX: 33, nameRoom: 90 });
    expect(getTableTypeIconLook("badge", false)).toMatchObject({ texture: "types", localized: true, scale: 1 / 2 });
  });

  it("draws P5's player-side damage numbers 0.875x, every other side and mode at 1", () => {
    expect(P5_PLAYER_DAMAGE_NUMBER_SCALE).toBe(0.875);
    // halfway between the side's drawn size and the foes' numbers: "not excessive"
    expect(P5_PLAYER_DAMAGE_NUMBER_SCALE).toBe((P5_PLAYER_DISPLAY_SCALE + 1) / 2);
    expect(layoutDamageNumberScale("p5", true)).toBe(0.875);
    for (const mode of MODES) {
      expect(layoutDamageNumberScale(mode, false), mode).toBe(1);
      if (mode !== "p5") {
        expect(layoutDamageNumberScale(mode, true), mode).toBe(1);
      }
    }
    // the Pokémon themselves keep P5's drawn 0.75
    expect(layoutDisplayScale("p5", true)).toBe(0.75);
    // the game's damage number text is 15 px at 1x: about 13 px now (11.25 before)
    expect(15 * P5_PLAYER_DAMAGE_NUMBER_SCALE).toBeCloseTo(13.1, 1);
  });
});

describe("Local fork - the user's picks of 11-28 (in battle)", () => {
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

  /** Starts a triple battle; every field Pokémon at its resting size (the test scene skips the summon's grow) */
  async function startTriple() {
    game.override.battleStyle("triple");
    await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
    for (const p of [...game.scene.getPlayerParty(), ...game.scene.getEnemyParty()]) {
      p.setScale(p.getFieldSpriteScale());
    }
    return { players: game.scene.getPlayerField(), enemies: game.scene.getEnemyField() };
  }

  /** Makes these Pokémon giants (1.5x) and picks the layout */
  async function giants(...pokemon: Pokemon[]) {
    for (const p of pokemon) {
      vi.spyOn(p, "getSpriteScale").mockReturnValue(1.5);
      p.updateScale();
    }
    await game.scene.updateFieldScale();
  }

  describe("the table's type column", () => {
    let style: typeof settings.display.moveWindowStyle;
    beforeEach(() => {
      style = settings.display.moveWindowStyle;
    });
    afterEach(() => {
      settings.update("display", "moveWindowStyle", style);
    });

    it("draws the small type icon when nothing switches the look", async () => {
      await game.classicMode.startBattle(SpeciesId.PIKACHU);
      settings.update("display", "moveWindowStyle", "table");
      await game.scene.ui.setMode(UiMode.FIGHT, 0);
      const fight = game.scene.ui.handlers[UiMode.FIGHT] as FightUiHandler;
      expect(fight.styleId).toBe("table");
      const r = fight.renderer as TableMoveWindowRenderer;
      expect(r.typeIconStyle).toBe("icon");
      expect(r.rowCells.filter(c => c.hasMove).map(c => c.typeTexture)).toEqual([
        "pbinfo_player_type1",
        "pbinfo_player_type1",
      ]);
      expect(r.rowCells.map(c => c.typeTexture)).not.toContain(getLocalizedSpriteKey("types"));
      await game.scene.ui.setMode(UiMode.COMMAND, 0);
    });
  });

  describe("an enemy trainer shown during a battle", () => {
    beforeEach(() => {
      game.override.battleType(BattleType.TRAINER);
    });

    /** The trainer's slide of each tween asked for it: [x, y] as Phaser's relative strings */
    function slidesOf(add: ReturnType<typeof vi.spyOn>, trainer: object): [string, string][] {
      return add.mock.calls
        .map(([config]) => config as { targets: unknown; x?: unknown; y?: unknown })
        .filter(c => c.targets === trainer && typeof c.x === "string")
        .map(c => [c.x as string, c.y as string]);
    }

    it("is drawn 0.6x like the D3 field on its plain triple spot on screen, and goes back to its own pose when hidden", async () => {
      const { enemies } = await startTriple();
      const trainer = game.scene.currentBattle.trainer!;
      expect(trainer).toBeDefined();
      const zoom = vi.spyOn(game.scene, "setFieldScale");
      await giants(enemies[0]);
      expect(game.scene.tripleFieldLayout.mode).toBe("d3");
      const fieldZoom = zoom.mock.calls.at(-1)![0];
      expect(fieldZoom).toBe(TRIPLE_WIDE_ZOOM);

      const home = [trainer.x, trainer.y, trainer.scaleX, trainer.scaleY];
      const add = vi.spyOn(game.scene.tweens, "add");
      const phase = new TrainerVictoryPhase();
      phase.showEnemyTrainer();
      // its own size, so drawn through the field's zoom: 0.6x on screen (the review fix had drawn it 1x)
      expect([trainer.scaleX, trainer.scaleY]).toEqual([home[2], home[3]]);
      expect(trainer.scaleX * fieldZoom).toBeCloseTo(TRIPLE_WIDE_ZOOM, 9);
      // the same spot on screen as on a plain triple field: its hidden pose through the zoom, slid 16 px on screen
      const k = wideTrainerSlideFactor(trainer);
      expect(k).toBeCloseTo(1 / TRIPLE_WIDE_ZOOM, 9);
      expect(screenPointFromField([trainer.x, trainer.y], TRIPLE_WIDE_ZOOM)[0]).toBeCloseTo(home[0], 9);
      expect(screenPointFromField([trainer.x, trainer.y], TRIPLE_WIDE_ZOOM)[1]).toBeCloseTo(home[1], 9);
      const end = screenPointFromField([trainer.x - 16 * k, trainer.y + 16 * k], TRIPLE_WIDE_ZOOM);
      expect(end[0]).toBeCloseTo(home[0] - 16, 9);
      expect(end[1]).toBeCloseTo(home[1] + 16, 9);
      expect(slidesOf(add, trainer)).toEqual([[`-=${16 * k}`, `+=${16 * k}`]]);

      // hidden (the test scene's tween ends at once): back on its own pose and size
      phase.hideEnemyTrainer();
      expect(slidesOf(add, trainer).at(-1)).toEqual([`+=${16 * k}`, `-=${16 * k}`]);
      expect([trainer.x, trainer.y, trainer.scaleX, trainer.scaleY]).toEqual(home);
      expect(wideTrainerSlideFactor(trainer)).toBe(1);
    });

    it("is shown as before outside D3 (a plain triple and P5): its own spot and size, the 16 px slide", async () => {
      const { players } = await startTriple();
      const trainer = game.scene.currentBattle.trainer!;
      const phase = new TrainerVictoryPhase();
      for (const make of [async () => {}, () => giants(players[0])]) {
        await make();
        expect(game.scene.tripleFieldLayout.mode).not.toBe("d3");
        const home = [trainer.x, trainer.y, trainer.scaleX, trainer.scaleY];
        const add = vi.spyOn(game.scene.tweens, "add");
        phase.showEnemyTrainer();
        expect([trainer.x, trainer.y, trainer.scaleX, trainer.scaleY]).toEqual(home);
        phase.hideEnemyTrainer();
        expect(slidesOf(add, trainer)).toEqual([
          ["-=16", "+=16"],
          ["+=16", "-=16"],
        ]);
        expect([trainer.x, trainer.y, trainer.scaleX, trainer.scaleY]).toEqual(home);
        add.mockRestore();
      }
      expect(game.scene.tripleFieldLayout.mode).toBe("p5");
    });

    // (QA 11-28) the layout changing while the trainer is out. The test scene's tweens do not run: the field's zoom is
    // set by hand, and the trainer put where its show slide ends
    /** The field's zoom set to `zoom` for `task`, then back */
    async function atZoom(zoom: number, task: () => Promise<void>) {
      const field = game.scene.field as unknown as { scale: number };
      const kept = field.scale;
      field.scale = 6 * zoom;
      try {
        await task();
      } finally {
        field.scale = kept;
      }
    }

    /** Shows the trainer and puts it where its show slide ends (16 px left and down on screen) */
    function showTrainer(phase: TrainerVictoryPhase, trainer: { x: number; y: number }) {
      phase.showEnemyTrainer();
      const k = wideTrainerSlideFactor(trainer);
      trainer.x -= 16 * k;
      trainer.y += 16 * k;
    }

    /** The calls asking for a new field zoom, settled */
    async function zoomsSettled(zoom: ReturnType<typeof vi.spyOn>): Promise<number[]> {
      await Promise.all(zoom.mock.results.map(r => r.value));
      return zoom.mock.calls.map(([z]) => z as number);
    }

    it("stays on its spot on screen when the field leaves D3 while it is out (a recalled giant): 1x at zoom 1", async () => {
      const { enemies } = await startTriple();
      const trainer = game.scene.currentBattle.trainer!;
      await giants(enemies[0]);
      expect(game.scene.tripleFieldLayout.mode).toBe("d3");
      const home = [trainer.x, trainer.y, trainer.scaleX, trainer.scaleY];
      await atZoom(TRIPLE_WIDE_ZOOM, async () => {
        const phase = new TrainerVictoryPhase();
        showTrainer(phase, trainer);
        const shown = screenPointFromField([trainer.x, trainer.y], TRIPLE_WIDE_ZOOM);
        expect(shown[0]).toBeCloseTo(home[0] - 16, 9);
        expect(shown[1]).toBeCloseTo(home[1] + 16, 9);
        // its show slide still running: its start, end and current values go along
        const [tx, ty] = [trainer.x, trainer.y];
        const slideData = (key: "x" | "y", start: number, end: number, current: number) => ({
          key,
          start,
          end,
          current,
          getTarget: () => trainer,
          isPlayingForward: () => true,
          isPlayingBackward: () => false,
          isHolding: () => false,
          isRepeating: () => false,
        });
        const k = 1 / TRIPLE_WIDE_ZOOM;
        const running = [slideData("x", tx + 16 * k, tx, tx + 8 * k), slideData("y", ty - 16 * k, ty, ty - 8 * k)];
        const before = running.map(d => ({ ...d }));
        vi.spyOn(game.scene.tweens, "getTweensOf").mockImplementation(((target: unknown) =>
          target === trainer ? [{ data: running }] : []) as never);

        // the giant goes back in its ball (its own switch, U-turn, Eject Button) before the trainer hides
        const zoom = vi.spyOn(game.scene, "setFieldScale");
        enemies[0].leaveField(true, false);
        expect((await zoomsSettled(zoom)).at(-1)).toBe(1);
        expect(game.scene.tripleFieldLayout.mode).toBe("plain");

        // the same spot on screen at zoom 1 (it was drawn 1x at (273, 45), its head off screen), its own size: 1x
        expect(trainer.x).toBeCloseTo(home[0] - 16, 9);
        expect(trainer.y).toBeCloseTo(home[1] + 16, 9);
        expect([trainer.scaleX, trainer.scaleY]).toEqual([home[2], home[3]]);
        for (const [i, d] of running.entries()) {
          for (const key of ["start", "end", "current"] as const) {
            const axis = d.key === "x" ? 0 : 1;
            const was = before[i][key];
            const point: [number, number] = axis === 0 ? [was, 0] : [0, was];
            const now: [number, number] = axis === 0 ? [d[key], 0] : [0, d[key]];
            expect(screenPointFromField(now, 1)[axis], `${d.key}.${key}`).toBeCloseTo(
              screenPointFromField(point, TRIPLE_WIDE_ZOOM)[axis],
              9,
            );
          }
        }
        // its slide back is 16 px again
        expect(wideTrainerSlideFactor(trainer)).toBeCloseTo(1, 9);
        vi.mocked(game.scene.tweens.getTweensOf).mockRestore();
        const add = vi.spyOn(game.scene.tweens, "add");
        phase.hideEnemyTrainer();
        const [x, y] = slidesOf(add, trainer).at(-1)!;
        expect(x.slice(0, 2)).toBe("+=");
        expect(Number(x.slice(2))).toBeCloseTo(16, 9);
        expect(y.slice(0, 2)).toBe("-=");
        expect(Number(y.slice(2))).toBeCloseTo(16, 9);
        expect([trainer.x, trainer.y, trainer.scaleX, trainer.scaleY]).toEqual(home);
        expect(wideTrainerSlideFactor(trainer)).toBe(1);
      });
    });

    it("stays on its spot on screen when the field zooms into D3 while it is out (a giant thrown out): 0.6x", async () => {
      const { enemies } = await startTriple();
      const trainer = game.scene.currentBattle.trainer!;
      expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
      const home = [trainer.x, trainer.y, trainer.scaleX, trainer.scaleY];
      const phase = new TrainerVictoryPhase();
      await atZoom(1, async () => {
        showTrainer(phase, trainer);
        expect([trainer.x, trainer.y]).toEqual([home[0] - 16, home[1] + 16]);
        const zoom = vi.spyOn(game.scene, "setFieldScale");
        await giants(enemies[0]);
        expect(await zoomsSettled(zoom)).toContain(TRIPLE_WIDE_ZOOM);
      });
      expect(game.scene.tripleFieldLayout.mode).toBe("d3");
      const [sx, sy] = screenPointFromField([trainer.x, trainer.y], TRIPLE_WIDE_ZOOM);
      expect(sx).toBeCloseTo(home[0] - 16, 9);
      expect(sy).toBeCloseTo(home[1] + 16, 9);
      // its own size, drawn 0.6x; its slide back 16 px on screen
      expect([trainer.scaleX, trainer.scaleY]).toEqual([home[2], home[3]]);
      expect(wideTrainerSlideFactor(trainer)).toBeCloseTo(1 / TRIPLE_WIDE_ZOOM, 9);
      phase.hideEnemyTrainer();
      expect([trainer.x, trainer.y, trainer.scaleX, trainer.scaleY]).toEqual(home);
    });
  });

  it("meets the next trainer after a D3 wave as fixed: zoom 1, its spot (228, 80) after the slide, 1x", async () => {
    const { enemies } = await startTriple();
    await giants(enemies[2]);
    expect(game.scene.tripleFieldLayout.mode).toBe("d3");
    const zoom = vi.spyOn(game.scene, "setFieldScale");
    const encounter = NextEncounterPhase.prototype["doEncounter"];
    const atEncounter: { mode: string; feet: number[]; scale: number[]; slide: number }[] = [];
    vi.spyOn(NextEncounterPhase.prototype as any, "doEncounter").mockImplementation(function (this: any) {
      const trainer = game.scene.currentBattle.trainer!;
      atEncounter.push({
        mode: game.scene.tripleFieldLayout.mode,
        // the encounter slides it 300 px to the right (a tween the test scene skips)
        feet: [trainer.x + 300, trainer.y],
        scale: [trainer.scaleX, trainer.scaleY],
        slide: wideTrainerSlideFactor(trainer),
      });
      encounter.call(this);
    });

    for (const slot of [PLAYER, PLAYER_2, PLAYER_3] as const) {
      game.move.select(MoveId.SPLASH, slot);
    }
    await game.doKillOpponents();
    game.override.battleType(BattleType.TRAINER);
    await game.toNextWave();

    expect(game.scene.currentBattle.battleType).toBe(BattleType.TRAINER);
    expect(atEncounter[0]).toEqual({ mode: "plain", feet: [228, 80], scale: [1, 1], slide: 1 });
    expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
    expect(zoom.mock.calls.map(([z]) => z)).toContain(1);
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

    /** The scale the next damage number on `target` is drawn at (times 6: the 6x canvas), the text style's own aside */
    function numberScale(target: Pokemon): number {
      vi.spyOn(target, "getSprite").mockReturnValue({ height: 40 } as never);
      const scale = vi.spyOn(MockText.prototype, "setScale");
      game.scene.damageNumberHandler.add(target, 12);
      const last = scale.mock.calls.at(-1)![0] as number;
      scale.mockRestore();
      return last * 6;
    }

    it("draws P5's player-side numbers 0.875x (a giant's times its 1.5), the foes' at 1", async () => {
      const { players, enemies } = await startTriple();
      await giants(players[0]);
      expect(game.scene.tripleFieldLayout.mode).toBe("p5");
      expect(numberScale(players[1])).toBeCloseTo(0.875, 9);
      expect(numberScale(players[2])).toBeCloseTo(0.875, 9);
      expect(numberScale(players[0])).toBeCloseTo(1.5 * 0.875, 9);
      // the Pokémon are still drawn 0.75x (the giant 1.125x)
      expect(players[1].getFieldSpriteScale()).toBeCloseTo(0.75, 9);
      expect(players[0].getFieldSpriteScale()).toBeCloseTo(1.125, 9);
      for (const foe of enemies) {
        expect(numberScale(foe)).toBeCloseTo(1, 9);
      }
    });

    it("keeps every other mode's numbers at the Pokémon's own scale: plain triple, D3, double, single", async () => {
      const { players, enemies } = await startTriple();
      expect(game.scene.tripleFieldLayout).toBe(PLAIN_TRIPLE_LAYOUT);
      for (const p of [...players, ...enemies]) {
        expect(numberScale(p)).toBeCloseTo(p.getSpriteScale(), 9);
      }
      await giants(enemies[1]);
      expect(game.scene.tripleFieldLayout.mode).toBe("d3");
      for (const p of [...players, ...enemies]) {
        expect(numberScale(p)).toBeCloseTo(p.getSpriteScale(), 9);
      }
      expect(numberScale(enemies[1])).toBeCloseTo(1.5, 9);
    });

    for (const style of ["single", "double"] as const) {
      it(`keeps a ${style} battle's numbers at the Pokémon's own scale, a giant's included`, async () => {
        game.override.battleStyle(style);
        await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP);
        const player = game.scene.getPlayerField()[0];
        vi.spyOn(player, "getSpriteScale").mockReturnValue(1.5);
        expect(numberScale(player)).toBeCloseTo(1.5, 9);
        expect(numberScale(game.scene.getEnemyField()[0])).toBeCloseTo(1, 9);
      });
    }
  });
});
