// Local fork (2026-11-27): the Dev Bridge for triple battles (stage C of docs/더블_트리플_챌린지_계획_20261126.md; the
// bridge is Claude's tool for driving the game, docs/브리지_도구_20261121.md). The pure parts: scenario `format` /
// `challenges` / `enemies` / `trainer` / `meOption`, targets and battler indexes for the third slot and the enemy's
// slots 3-5, `turn` words, the triple crops, look's slot lines and the triple presets in Bridge/presets.json; then look
// and the per-slot setup helpers on a real Triple Battle challenge battle.

import { buildLookView, look, lookSlots } from "#app/dev-bridge/bridge-look";
import {
  CROP_REGIONS,
  challengeIdOf,
  FORMAT_CHALLENGES,
  fieldSizeLabel,
  formatLook,
  formatSlot,
  type LookView,
  normalizeBurstOptions,
  normalizeScenarioSpec,
  parseBattlerIndex,
  parseTarget,
  parseTurnWord,
  resolveCrop,
  resolvePreset,
  scenarioChallengeFieldSize,
  scenarioOverrides,
  TRIPLE_CROP_REGIONS,
} from "#app/dev-bridge/bridge-pure";
import { resolveFormIndex, resolveMove, resolveSpecies } from "#app/dev-bridge/bridge-resolve";
import { faint, resolvePokemon, setHp, setStatus } from "#app/dev-bridge/bridge-setup";
import { allChallenges } from "#data/challenge";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { Challenges } from "#enums/challenges";
import { MoveId } from "#enums/move-id";
import { MysteryEncounterType } from "#enums/mystery-encounter-type";
import { SpeciesId } from "#enums/species-id";
import { StatusEffect } from "#enums/status-effect";
import { TrainerType } from "#enums/trainer-type";
import { GameManager } from "#test/framework/game-manager";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const PRESETS_PATH = path.resolve(import.meta.dirname, "../../../../Bridge/presets.json");

describe("Dev Bridge for triple battles (2026-11-27): pure parts", () => {
  describe("crops", () => {
    it("'enemy' is wider in a triple battle; singles and doubles resolve as before", () => {
      expect(resolveCrop("enemy")).toEqual(CROP_REGIONS.enemy);
      expect(resolveCrop("enemy", 2)).toEqual([150, 0, 170, 104]);
      expect(resolveCrop("enemy", 3)).toEqual([136, 0, 184, 104]);
      expect(resolveCrop("ENEMY", 3)).toEqual(TRIPLE_CROP_REGIONS.enemy);
      // the others are the same in every format
      expect(resolveCrop("player", 3)).toEqual(CROP_REGIONS.player);
      expect(resolveCrop("field", 3)).toEqual([0, 0, 320, 132]);
      expect(resolveCrop("10,20,30,40", 3)).toEqual([10, 20, 30, 40]);
    });

    it("the strip and box crops hold the survey's strip rectangles inside the field", () => {
      const inside = (outer: readonly number[], inner: readonly number[]) =>
        inner[0] >= outer[0]
        && inner[1] >= outer[1]
        && inner[0] + inner[2] <= outer[0] + outer[2]
        && inner[1] + inner[3] <= outer[1] + outer[3];
      // survey:triple-ui: enemy strips x 0-144, y 24-65; player strips x 176-320, y 90-131
      expect(inside(resolveCrop("strips-enemy"), [0, 24, 144, 41])).toBe(true);
      expect(inside(resolveCrop("strips-player"), [176, 90, 144, 41])).toBe(true);
      expect(inside(resolveCrop("boxes-enemy"), resolveCrop("strips-enemy"))).toBe(true);
      expect(inside(resolveCrop("boxes-player"), resolveCrop("strips-player"))).toBe(true);
      // the doubles' mini boxes (screen y 25.5-74.5 enemy, 77-126 player) fit the box crops too
      expect(inside(resolveCrop("boxes-enemy"), [10, 26, 120, 49])).toBe(true);
      expect(inside(resolveCrop("boxes-player"), [190, 77, 120, 49])).toBe(true);
      for (const name of ["strips-enemy", "strips-player", "boxes-enemy", "boxes-player"]) {
        const [x, y, w, h] = resolveCrop(name);
        expect(x + w, name).toBeLessThanOrEqual(320);
        expect(y + h, name).toBeLessThanOrEqual(180);
      }
    });

    it("burst options take the field size for crop names and a battler name as the target", () => {
      expect(normalizeBurstOptions({ crop: "enemy" }, 3).crop).toEqual([136, 0, 184, 104]);
      expect(normalizeBurstOptions({ crop: "enemy" }).crop).toEqual([150, 0, 170, 104]);
      expect(normalizeBurstOptions({ move: 0, target: "e3" }).action).toEqual({ move: 0, target: 5 });
      expect(normalizeBurstOptions({ move: 1, target: 4 }).action).toEqual({ move: 1, target: 4 });
      expect(() => normalizeBurstOptions({ move: 0, target: "e4" })).toThrow(/unknown battler/);
    });
  });

  describe("targets, battler indexes and turn words", () => {
    it("targets name the third slot of each side and battler indexes; the old names mean what they did", () => {
      expect(parseTarget("player")).toEqual({ side: "player", index: 0, party: false });
      expect(parseTarget("player2")).toEqual({ side: "player", index: 1, party: false });
      expect(parseTarget("player3")).toEqual({ side: "player", index: 2, party: false });
      expect(parseTarget("p1")).toEqual({ side: "player", index: 0, party: false });
      expect(parseTarget("enemy")).toEqual({ side: "enemy", index: 0, party: false });
      expect(parseTarget("enemy2")).toEqual({ side: "enemy", index: 1, party: false });
      expect(parseTarget("enemy3")).toEqual({ side: "enemy", index: 2, party: false });
      expect(parseTarget("E3")).toEqual({ side: "enemy", index: 2, party: false });
      expect(parseTarget("b:2")).toEqual({ side: "player", index: 2, party: false });
      expect(parseTarget("b3")).toEqual({ side: "enemy", index: 0, party: false });
      expect(parseTarget("battler:5")).toEqual({ side: "enemy", index: 2, party: false });
      expect(parseTarget(3)).toEqual({ side: "player", index: 3, party: true });
      expect(parseTarget("enemy:4")).toEqual({ side: "enemy", index: 4, party: true });
      expect(() => parseTarget("enemy4")).toThrow(/unknown target/);
      expect(() => parseTarget("b:6")).toThrow(/unknown target/);
    });

    it("battler indexes follow the renumbered BattlerIndex (player 0-2, enemy 3-5)", () => {
      expect(parseBattlerIndex(0)).toBe(BattlerIndex.PLAYER);
      expect(parseBattlerIndex("4")).toBe(BattlerIndex.ENEMY_2);
      expect(parseBattlerIndex("e1")).toBe(BattlerIndex.ENEMY);
      expect(parseBattlerIndex("e3")).toBe(BattlerIndex.ENEMY_3);
      expect(parseBattlerIndex("enemy")).toBe(BattlerIndex.ENEMY);
      expect(parseBattlerIndex("ENEMY_2")).toBe(BattlerIndex.ENEMY_2);
      expect(parseBattlerIndex("p3")).toBe(BattlerIndex.PLAYER_3);
      expect(parseBattlerIndex("PLAYER_3")).toBe(BattlerIndex.PLAYER_3);
      expect(parseBattlerIndex("player")).toBe(BattlerIndex.PLAYER);
      expect(() => parseBattlerIndex(6)).toThrow(/not 0-5/);
      expect(() => parseBattlerIndex(-1)).toThrow();
      expect(() => parseBattlerIndex("e4")).toThrow(/unknown battler/);
      expect(() => parseBattlerIndex("someone")).toThrow();
    });

    it("turn words: a move with or without a target, or a switch", () => {
      expect(parseTurnWord("0")).toEqual({ kind: "move", move: 0 });
      expect(parseTurnWord("1@4")).toEqual({ kind: "move", move: 1, target: 4 });
      expect(parseTurnWord("2>e3")).toEqual({ kind: "move", move: 2, target: 5 });
      expect(parseTurnWord("3@p2")).toEqual({ kind: "move", move: 3, target: 1 });
      expect(parseTurnWord("sw:3")).toEqual({ kind: "switch", party: 3 });
      expect(parseTurnWord("switch:4")).toEqual({ kind: "switch", party: 4 });
      expect(() => parseTurnWord("4")).toThrow(/unknown turn word/);
      expect(() => parseTurnWord("0@e9")).toThrow();
      expect(() => parseTurnWord("run")).toThrow();
    });
  });

  describe("scenario specs", () => {
    it("format double / triple turns on that challenge and makes it a Challenge run", () => {
      const triple = normalizeScenarioSpec({ starters: ["PIKACHU"], format: "triple" });
      expect(triple.mode).toBe("CHALLENGE");
      expect(triple.format).toBe("triple");
      expect(triple.challenges).toEqual([{ id: "TRIPLE_BATTLE", value: 1 }]);
      expect(scenarioChallengeFieldSize(triple)).toBe(3);
      const double = normalizeScenarioSpec({ starters: ["PIKACHU"], format: "Double" });
      expect(double.challenges).toEqual([{ id: "DOUBLE_BATTLE", value: 1 }]);
      expect(scenarioChallengeFieldSize(double)).toBe(2);
      const single = normalizeScenarioSpec({ starters: ["PIKACHU"], format: "single" });
      expect(single.mode).toBe("CLASSIC");
      expect(single.challenges).toBeUndefined();
      expect(scenarioChallengeFieldSize(single)).toBe(1);
      expect(() => normalizeScenarioSpec({ starters: ["A"], format: "quad" })).toThrow(/format is single/);
      expect(() => normalizeScenarioSpec({ starters: ["A"], format: "triple", mode: "CLASSIC" })).toThrow(
        /need mode CHALLENGE/,
      );
      expect(() => normalizeScenarioSpec({ starters: ["A"], format: "double", challenges: ["TRIPLE_BATTLE"] })).toThrow(
        /different battle formats/,
      );
      // the same format twice is one challenge
      expect(normalizeScenarioSpec({ starters: ["A"], format: "triple", challenges: [101] }).challenges).toEqual([
        { id: 101, value: 1 },
      ]);
    });

    it("challenges in every written form; the format ids match the game's enum", () => {
      const forms = [
        "TRIPLE_BATTLE",
        101,
        ["triple battle"],
        [{ id: "TRIPLE_BATTLE", value: 1 }],
        { TRIPLE_BATTLE: 1 },
        ["101"],
      ];
      for (const challenges of forms) {
        const spec = normalizeScenarioSpec({ starters: ["A"], challenges });
        expect(spec.mode, JSON.stringify(challenges)).toBe("CHALLENGE");
        expect(scenarioChallengeFieldSize(spec), JSON.stringify(challenges)).toBe(3);
      }
      expect(scenarioChallengeFieldSize({ challenges: [{ id: "TRIPLE_BATTLE", value: 0 }] })).toBe(1);
      expect(scenarioChallengeFieldSize({ challenges: [{ id: "HARDCORE", value: 1 }] })).toBe(1);
      expect(challengeIdOf("TRIPLE_BATTLE")).toBe(Challenges.TRIPLE_BATTLE);
      expect(challengeIdOf("NOPE")).toBeUndefined();
      expect(FORMAT_CHALLENGES).toEqual({
        single: null,
        double: Challenges.DOUBLE_BATTLE,
        triple: Challenges.TRIPLE_BATTLE,
      });
      expect(() => normalizeScenarioSpec({ starters: ["A"], challenges: [{ id: "X", value: -1 }] })).toThrow();
    });

    it("enemy slots, the trainer and the encounter option are checked and kept as names", () => {
      const spec = normalizeScenarioSpec({
        starters: ["PIKACHU"],
        enemies: [
          "BLISSEY",
          null,
          { species: "ROTOM:wash", level: 30, moves: "SPLASH", items: "LEFTOVERS", boss: true },
        ],
        trainer: "ace trainer",
        meOption: 1,
      });
      expect(spec.enemies).toEqual([
        { species: "BLISSEY" },
        null,
        {
          species: "ROTOM",
          form: "wash",
          level: 30,
          moves: ["SPLASH"],
          items: [{ name: "LEFTOVERS", count: 1 }],
          boss: true,
        },
      ]);
      expect(spec.trainer).toEqual({ type: "ACE_TRAINER" });
      expect(spec.meOption).toBe(1);
      expect(normalizeScenarioSpec({ starters: ["A"], trainer: { type: "HIKER", variant: "female" } }).trainer).toEqual(
        {
          type: "HIKER",
          variant: "FEMALE",
        },
      );
      expect(normalizeScenarioSpec({ starters: ["A"], enemies: "SNORLAX" }).enemies).toEqual([{ species: "SNORLAX" }]);
      expect(() => normalizeScenarioSpec({ starters: ["A"], enemies: [{ specie: "X" }] })).toThrow(
        /unknown enemies\[0\] key "specie"/,
      );
      expect(() => normalizeScenarioSpec({ starters: ["A"], enemies: [{ form: "wash" }] })).toThrow(/needs a species/);
      expect(() => normalizeScenarioSpec({ starters: ["A"], enemies: new Array(7).fill("A") })).toThrow(/at most 6/);
      expect(() => normalizeScenarioSpec({ starters: ["A"], trainer: "HIKER", battleType: "wild" })).toThrow(
        /needs a trainer battle/,
      );
      expect(() => normalizeScenarioSpec({ starters: ["A"], trainer: { variant: "DOUBLE" } })).toThrow(/needs a type/);
      expect(() => normalizeScenarioSpec({ starters: ["A"], meOption: 6 })).toThrow(/meOption/);
      expect(() => normalizeScenarioSpec({ starters: ["A"], battleType: "wild quad" })).toThrow();
    });

    it("overrides: the challenge decides the size (a size word gives way); 'triple' is the test override", () => {
      const triple = scenarioOverrides(
        normalizeScenarioSpec({ starters: ["A"], format: "triple", battleType: "wild single" }),
      );
      expect(triple).toMatchObject({ FIELD_SIZE_OVERRIDE: null, BATTLE_TYPE_OVERRIDE: "WILD" });
      expect(scenarioOverrides(normalizeScenarioSpec({ starters: ["A"], format: "double" })).FIELD_SIZE_OVERRIDE).toBe(
        null,
      );
      expect(
        scenarioOverrides(normalizeScenarioSpec({ starters: ["A"], battleType: "wild triple" })).FIELD_SIZE_OVERRIDE,
      ).toBe("triple");
      // as before: single unless asked, double when asked
      expect(scenarioOverrides(normalizeScenarioSpec({ starters: ["A"] })).FIELD_SIZE_OVERRIDE).toBe("single");
      expect(
        scenarioOverrides(normalizeScenarioSpec({ starters: ["A"], battleType: "double" })).FIELD_SIZE_OVERRIDE,
      ).toBe("double");
      // the trainer makes it a trainer battle with the random trainer override (names until override() reads them)
      expect(
        scenarioOverrides(
          normalizeScenarioSpec({ starters: ["A"], trainer: { type: "ACE_TRAINER", variant: "DOUBLE" } }),
        ),
      ).toMatchObject({
        BATTLE_TYPE_OVERRIDE: "TRAINER",
        RANDOM_TRAINER_OVERRIDE: { trainerType: "ACE_TRAINER", trainerVariant: "DOUBLE" },
      });
      // enemy slots make no override (the game hook places them)
      const slots = scenarioOverrides(normalizeScenarioSpec({ starters: ["A"], enemies: ["BLISSEY"] }));
      expect(slots.ENEMY_SPECIES_OVERRIDE).toBeUndefined();
    });
  });

  describe("look's slot lines", () => {
    it("one line per side with battler index, field index, position, sprite point, HP and box", () => {
      expect(fieldSizeLabel(1)).toBe("싱글");
      expect(fieldSizeLabel(2)).toBe("더블");
      expect(fieldSizeLabel(3)).toBe("트리플");
      expect(
        formatSlot({
          battlerIndex: 3,
          label: "E1",
          fieldIndex: 0,
          name: "해피너스",
          position: "TRIPLE_LEFT",
          x: 186,
          y: 74,
          hp: 325,
          maxHp: 650,
          box: "box 144,30",
        }),
      ).toBe("[3] E1 f0 해피너스 TRIPLE_LEFT @186,74 HP 50% box 144,30");
      expect(formatSlot({ battlerIndex: 5, label: "E3", fieldIndex: 2 })).toBe("[5] E3 f2 (empty)");
      const view: LookView = {
        header: ["COMMAND", "CommandPhase", "CHALLENGE wave 12 turn 1", "야생 트리플"],
        field: [],
        slots: [
          { battlerIndex: 0, label: "P1", fieldIndex: 0, name: "피카츄", position: "TRIPLE_LEFT", hp: 1, maxHp: 1 },
          {
            battlerIndex: 1,
            label: "P2",
            fieldIndex: 1,
            name: "한카리아스",
            position: "TRIPLE_CENTER",
            hp: 0,
            maxHp: 1,
            state: "기절",
          },
          { battlerIndex: 2, label: "P3", fieldIndex: 2 },
          { battlerIndex: 3, label: "E1", fieldIndex: 0, name: "해피너스", position: "TRIPLE_LEFT", hp: 2, maxHp: 4 },
        ],
        windows: [],
      };
      expect(formatLook(view).split("\n")).toEqual([
        "COMMAND · CommandPhase · CHALLENGE wave 12 turn 1 · 야생 트리플",
        "slots P: [0] P1 f0 피카츄 TRIPLE_LEFT HP 100% | [1] P2 f1 한카리아스 TRIPLE_CENTER HP 0% 기절 | [2] P3 f2 (empty)",
        "slots E: [3] E1 f0 해피너스 TRIPLE_LEFT HP 50%",
      ]);
    });
  });

  describe("the triple presets (Bridge/presets.json)", () => {
    const presets: Record<string, unknown> | null = existsSync(PRESETS_PATH)
      ? JSON.parse(readFileSync(PRESETS_PATH, "utf8"))
      : null;

    it.runIf(presets != null)("exist, are valid specs, and their names are the game's", () => {
      const ids = ["triple", "double", "triple-trainer", "triple-solo", "triple-boss", "triple-me", "triple-party"];
      expect(Object.keys(presets!)).toEqual(expect.arrayContaining(ids));
      for (const id of ids) {
        const spec = normalizeScenarioSpec(resolvePreset(presets!, id));
        expect(spec.mode, id).toBe("CHALLENGE");
        for (const c of spec.challenges ?? []) {
          expect(
            allChallenges.some(ch => ch.id === challengeIdOf(c.id)),
            `${id} ${c.id}`,
          ).toBe(true);
        }
        for (const s of spec.starters) {
          resolveFormIndex(resolveSpecies(s.species), s.form);
          s.moves?.forEach(m => resolveMove(m));
        }
        for (const e of spec.enemies ?? []) {
          if (e?.species != null) {
            resolveFormIndex(resolveSpecies(e.species), e.form);
          }
        }
        if (spec.trainer) {
          expect(typeof (TrainerType as unknown as Record<string, unknown>)[spec.trainer.type], id).toBe("number");
        }
        if (spec.encounter != null) {
          expect(typeof (MysteryEncounterType as unknown as Record<string, unknown>)[spec.encounter], id).toBe(
            "number",
          );
        }
      }
      const triple = normalizeScenarioSpec(resolvePreset(presets!, "triple"));
      expect(scenarioChallengeFieldSize(triple)).toBe(3);
      expect(triple.starters).toHaveLength(4); // a bench member for the party screen and switches
      expect(triple.enemies).toHaveLength(3);
      expect(scenarioChallengeFieldSize(normalizeScenarioSpec(resolvePreset(presets!, "double")))).toBe(2);
      const boss = normalizeScenarioSpec(resolvePreset(presets!, "triple-boss"));
      expect(boss).toMatchObject({ wave: 10, enemy: { level: 50, moves: ["SPLASH"], boss: 3 } });
      expect(scenarioOverrides(boss).ENEMY_HEALTH_SEGMENTS_OVERRIDE).toBe(3);
      expect(normalizeScenarioSpec(resolvePreset(presets!, "triple-me"))).toMatchObject({
        encounter: "FIGHT_OR_FLIGHT",
        meOption: 0,
      });
      expect(scenarioOverrides(normalizeScenarioSpec(resolvePreset(presets!, "triple-solo")))).toMatchObject({
        BATTLE_TYPE_OVERRIDE: "TRAINER",
        RANDOM_TRAINER_OVERRIDE: { trainerType: "HIKER" },
        FIELD_SIZE_OVERRIDE: null,
      });
      expect(normalizeScenarioSpec(resolvePreset(presets!, "triple-party")).open).toBe("PARTY:2");
      // any preset runs as a triple with format=triple (bridge.sh scenario flame format=triple)
      const flame = normalizeScenarioSpec({ ...resolvePreset(presets!, "flame"), format: "triple" });
      expect(scenarioOverrides(flame).FIELD_SIZE_OVERRIDE).toBeNull();
    });
  });
});

describe("Dev Bridge for triple battles (2026-11-27): a real Triple Battle challenge battle", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .battleType(BattleType.WILD)
      .startingWave(12)
      .startingLevel(50)
      .ability(AbilityId.BALL_FETCH)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemySpecies(SpeciesId.BLISSEY)
      .enemyLevel(50)
      .enemyMoveset(MoveId.SPLASH)
      .moveset([MoveId.SPLASH, MoveId.TACKLE]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("look labels the battle 트리플 and lists the six slots; the per-slot helpers reach slot 3 and enemy slots", async () => {
    game.challengeMode.addChallenge(Challenges.TRIPLE_BATTLE, 1, 0);
    await game.challengeMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.CRESSELIA, SpeciesId.SNORLAX);
    expect(game.scene.currentBattle.fieldSize).toBe(3);

    const lines = look().split("\n");
    // (the test helper puts the challenges on a Classic game mode; the bridge's startRun uses CHALLENGE)
    expect(lines[0]).toMatch(/ · (CLASSIC|CHALLENGE) wave 12 turn 1 · .+ · 야생 트리플 · /);
    expect(lines.some(l => /^P3 .+\[CRESSELIA\]/.test(l))).toBe(true);
    expect(lines.some(l => /^E3 .+\[BLISSEY\]/.test(l))).toBe(true);
    const slotP = lines.find(l => l.startsWith("slots P: "));
    const slotE = lines.find(l => l.startsWith("slots E: "));
    expect(slotP).toMatch(
      /^slots P: \[0\] P1 f0 .+ \| \[1\] P2 f1 .+ \| \[2\] P3 f2 .+ TRIPLE_RIGHT @-?\d+,-?\d+ HP 100%/,
    );
    expect(slotE).toMatch(/^slots E: \[3\] E1 f0 .+ \| \[4\] E2 f1 .+ \| \[5\] E3 f2 /);
    // stage C fix: each info is where its strip is drawn (the container's x + the strip's shift), stair-stepped. The
    // show slide (container x +-150) is a tween the test scene skips, so the x are read relative to each other
    const stripXY = (line: string | undefined) =>
      [...(line ?? "").matchAll(/ strip (-?\d+),(-?\d+)/g)].map(m => [Number(m[1]), Number(m[2])]);
    const [p, e] = [stripXY(slotP), stripXY(slotE)];
    expect(p.map(([, y]) => y)).toEqual([97, 111, 125]);
    expect(e.map(([, y]) => y)).toEqual([31, 45, 59]);
    expect(p.map(([x]) => x - p[0][0])).toEqual([0, 4, 8]);
    expect(e.map(([x]) => x - e[0][0])).toEqual([0, -4, -8]);
    // the command window says whose command it is
    expect(lines).toContain("== COMMAND P1 ==");

    const slots = lookSlots();
    expect(slots.map(s => s.battlerIndex)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(slots.map(s => s.label)).toEqual(["P1", "P2", "P3", "E1", "E2", "E3"]);
    expect(slots.map(s => s.position)).toEqual([
      "TRIPLE_LEFT",
      "TRIPLE_CENTER",
      "TRIPLE_RIGHT",
      "TRIPLE_LEFT",
      "TRIPLE_CENTER",
      "TRIPLE_RIGHT",
    ]);
    expect(buildLookView().slots).toHaveLength(6);

    // per-slot helpers
    expect(resolvePokemon("player3")).toBe(game.scene.getPlayerField()[2]);
    expect(resolvePokemon("enemy3")).toBe(game.scene.getEnemyField()[2]);
    expect(resolvePokemon("b:4")).toBe(game.scene.getEnemyField()[1]);
    const foe3 = game.scene.getEnemyField()[2];
    expect(await setHp("e3", "50%")).toMatch(/^E3 .+ HP \d+\/\d+$/);
    expect(foe3.hp).toBe(Math.round(foe3.getMaxHp() / 2));
    await setStatus("player3", "BURN");
    expect(game.scene.getPlayerField()[2].status?.effect).toBe(StatusEffect.BURN);
    // Local fork (2026-11-28), stage E: asked in a command menu, the faint plays as the turn starts
    expect(faint("enemy2")).toMatch(/^E2 .+ faints when this turn starts, before any move/);
    expect(game.scene.getEnemyField()[1].hp).toBeGreaterThan(0);
    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
    await game.phaseInterceptor.to("FaintPhase", false);
    expect(game.scene.getEnemyField()[1].hp).toBe(0);
    expect(lookSlots()[4].state).toBe("기절");
  });

  it("a double battle lists the six slots with the third of each side empty", async () => {
    game.challengeMode.addChallenge(Challenges.DOUBLE_BATTLE, 1, 0);
    await game.challengeMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP);
    const text = look();
    expect(text).toMatch(/ · 야생 더블 · /);
    expect(text).toMatch(/slots P: \[0\] P1 f0 .+ LEFT .+ \| \[1\] P2 f1 .+ RIGHT .+ \| \[2\] P3 f2 \(empty\)/);
    expect(text).toMatch(/slots E: .+ \| \[5\] E3 f2 \(empty\)/);
    expect(() => resolvePokemon("player3")).toThrow(/no Pokémon at player3/);
    // stage C fix: a double battle's window titles are the old ones (the baseline shots wait for them)
    expect(text.split("\n")).toContain("== COMMAND ==");
    expect(text).not.toMatch(/COMMAND P\d/);
    expect(text).toMatch(/slots P: \[0\] P1 f0 .+ box -?\d+,-?\d+ \|/);
  });
});
