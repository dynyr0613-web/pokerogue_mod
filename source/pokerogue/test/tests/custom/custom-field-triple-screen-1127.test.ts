// Local fork (2026-11-27): stage C of the Double / Triple Battle challenges, the field side (plan
// docs/더블_트리플_챌린지_계획_20261126.md; screen survey docs/더블_트리플_조사_20261126.md "survey:triple-ui"). The
// triple field's spots (src/field/battle-slot-layout.ts), the draw order (enemies below players, slot 2 on top within
// a side), the smaller Substitute step, the info boxes' strip slot (`BattleInfo.setTripleSlot`) and their order, a
// boss strip's slide, and Revival Blessing's step out of the centre. Single and double battles must keep every number
// they had: the second half checks the old spots, offsets and calls.

import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { FieldPosition } from "#enums/field-position";
import { MoveId } from "#enums/move-id";
import { SpeciesId } from "#enums/species-id";
import {
  FIELD_CENTER_FEET,
  fieldDepthOrder,
  isTripleFieldPosition,
  reorderWithin,
  sendToBackInOrder,
  TRIPLE_SLOT_OFFSETS,
  TRIPLE_SUBSTITUTE_OFFSETS,
  tripleSlotOf,
} from "#field/battle-slot-layout";
import type { EnemyPokemon, Pokemon } from "#field/pokemon";
import { PartyReorderSwitchPhase } from "#phases/party-reorder-switch-phase";
import { GameManager } from "#test/framework/game-manager";
import { BattleInfo } from "#ui/battle-info";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const PLAYER_SLOTS = [BattlerIndex.PLAYER, BattlerIndex.PLAYER_2, BattlerIndex.PLAYER_3] as const;
const ENEMY_SLOTS = [BattlerIndex.ENEMY, BattlerIndex.ENEMY_2, BattlerIndex.ENEMY_3] as const;
const TRIPLE_SPOTS = [FieldPosition.TRIPLE_LEFT, FieldPosition.TRIPLE_CENTER, FieldPosition.TRIPLE_RIGHT];
/** The survey's feet: player (60,138) / (106,143) / (150,148), enemy (186,74) / (232,79) / (276,84) */
const PLAYER_FEET = [
  [60, 138],
  [106, 143],
  [150, 148],
];
const ENEMY_FEET = [
  [186, 74],
  [232, 79],
  [276, 84],
];

describe("Local fork - triple field layout (pure)", () => {
  it("puts the triple spots at the survey's feet, one table per side", () => {
    const feet = (side: "player" | "enemy") =>
      TRIPLE_SLOT_OFFSETS[side].map(([x, y]) => [FIELD_CENTER_FEET[side][0] + x, FIELD_CENTER_FEET[side][1] + y]);
    expect(feet("player")).toEqual(PLAYER_FEET);
    expect(feet("enemy")).toEqual(ENEMY_FEET);
    expect(TRIPLE_SUBSTITUTE_OFFSETS).toEqual({ player: [-20, 8], enemy: [20, -8] });
  });

  it("knows the triple slot of each field position, none for the single / double ones", () => {
    expect(TRIPLE_SPOTS.map(tripleSlotOf)).toEqual([0, 1, 2]);
    for (const position of [FieldPosition.CENTER, FieldPosition.LEFT, FieldPosition.RIGHT]) {
      expect(tripleSlotOf(position)).toBeNull();
      expect(isTripleFieldPosition(position)).toBe(false);
    }
    expect(TRIPLE_SPOTS.every(isTripleFieldPosition)).toBe(true);
  });

  // Local fork (2026-11-27 evening): the key is the slot rank now (strictly by slot, the user's 16:55 decision)
  it("orders the field back to front: every enemy, then every player Pokémon, each side by slot", () => {
    const entries = [
      { id: "p2", player: true, rank: 2, fieldIndex: 2 },
      { id: "e0", player: false, rank: 0, fieldIndex: 0 },
      { id: "p0", player: true, rank: 0, fieldIndex: 0 },
      { id: "e2", player: false, rank: 2, fieldIndex: 2 },
      { id: "p1", player: true, rank: 1, fieldIndex: 1 },
      { id: "e1", player: false, rank: 1, fieldIndex: 1 },
    ];
    expect(fieldDepthOrder(entries, e => e).map(e => e.id)).toEqual(["e0", "e1", "e2", "p0", "p1", "p2"]);
    // Same rank: the field index decides, then the input order
    const ties = [
      { id: "b", player: true, rank: 0, fieldIndex: 1 },
      { id: "a", player: true, rank: 0, fieldIndex: 0 },
      { id: "c", player: true, rank: 0, fieldIndex: 1 },
    ];
    expect(fieldDepthOrder(ties, e => e).map(e => e.id)).toEqual(["a", "b", "c"]);
  });

  it("reorders only within the places the sorted items take, leaving everything else where it is", () => {
    const list = ["base", "P1", "doll", "E0", "P0", "anim", "E1"];
    expect(reorderWithin(list, ["E0", "E1", "P0", "P1", "missing"])).toBe(true);
    expect(list).toEqual(["base", "E0", "doll", "E1", "P0", "anim", "P1"]);
    // Already in order: nothing moves
    expect(reorderWithin(list, ["E0", "E1", "P0", "P1"])).toBe(false);
    // A repeated item in the wanted order is taken once
    expect(reorderWithin(list, ["P1", "P1", "E0"])).toBe(true);
    expect(list).toEqual(["base", "P1", "doll", "E1", "P0", "anim", "E0"]);
  });

  it("sends items to the back so that the first ends up at the very back", () => {
    const list = ["text", "x", "b", "a", "c"];
    const container = {
      sendToBack(child: string) {
        list.splice(list.indexOf(child), 1);
        list.unshift(child);
      },
    };
    sendToBackInOrder(container, ["a", "b", "c"]);
    expect(list.slice(0, 3)).toEqual(["a", "b", "c"]);
  });
});

describe("Local fork - triple battle field (stage C)", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .battleStyle("triple")
      .battleType(BattleType.WILD)
      .startingWave(3)
      .startingLevel(100)
      .enemyLevel(5)
      .enemySpecies(SpeciesId.MAGIKARP)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .ability(AbilityId.BALL_FETCH)
      .moveset([MoveId.SPLASH, MoveId.TACKLE, MoveId.SUBSTITUTE]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The Pokémon in the field container, back to front */
  function fieldPokemonOrder(): Pokemon[] {
    const onField = new Set<unknown>([...game.scene.getEnemyField(), ...game.scene.getPlayerField()]);
    return game.scene.field.list.filter(o => onField.has(o)) as unknown as Pokemon[];
  }

  /** The enemy's x once the encounter slide (+300, a tween the test scene skips) is done */
  function slidX(enemy: EnemyPokemon): number {
    return enemy.x + 300;
  }

  it("stands each Pokémon on its slot's spot and draws enemies below players, slot 2 on top", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
    const players = game.scene.getPlayerField();
    const enemies = game.scene.getEnemyField();

    expect(players.map(p => p.fieldPosition)).toEqual(TRIPLE_SPOTS);
    expect(players.map(p => [p.x, p.y])).toEqual(PLAYER_FEET);
    expect(enemies.map(e => e.fieldPosition)).toEqual(TRIPLE_SPOTS);
    expect(enemies.map(e => [slidX(e), e.y])).toEqual(ENEMY_FEET);

    expect(fieldPokemonOrder()).toEqual([...enemies, ...players]);
  });

  it("gives each info box its strip slot and leaves the mini / offset toggles alone", async () => {
    const tripleSlot = vi.spyOn(BattleInfo.prototype, "setTripleSlot");
    const offset = vi.spyOn(BattleInfo.prototype, "setOffset");
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);

    const field = [...game.scene.getPlayerField(), ...game.scene.getEnemyField()];
    for (const pokemon of field) {
      const box = pokemon["battleInfo"];
      const calls = tripleSlot.mock.contexts.flatMap((ctx, i) => (ctx === box ? [tripleSlot.mock.calls[i][0]] : []));
      expect(calls).toEqual([pokemon.getFieldIndex()]);
      expect(offset.mock.contexts).not.toContain(box);
    }
  });

  it("puts a switched-in Pokémon on the slot's spot and keeps the draw order", async () => {
    await game.classicMode.startBattle(
      SpeciesId.BULBASAUR,
      SpeciesId.CHARMANDER,
      SpeciesId.SQUIRTLE,
      SpeciesId.PIKACHU,
    );

    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
    game.doSwitchPokemon(3);
    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
    await game.toEndOfTurn();

    const players = game.scene.getPlayerField();
    expect(players[1].species.speciesId).toBe(SpeciesId.PIKACHU);
    expect(players[1].fieldPosition).toBe(FieldPosition.TRIPLE_CENTER);
    expect([players[1].x, players[1].y]).toEqual(PLAYER_FEET[1]);
    expect(fieldPokemonOrder()).toEqual([...game.scene.getEnemyField(), ...players]);
  });

  it("brings a reserve into a fainted slot on that slot's spot, below the next slot", async () => {
    await game.classicMode.startBattle(
      SpeciesId.BULBASAUR,
      SpeciesId.CHARMANDER,
      SpeciesId.SQUIRTLE,
      SpeciesId.PIKACHU,
    );
    const bulbasaur = game.scene.getPlayerField()[0];
    bulbasaur.hp = 1;

    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
    await game.move.forceEnemyMove(MoveId.TACKLE, BattlerIndex.PLAYER);
    await game.move.forceEnemyMove(MoveId.SPLASH);
    await game.move.forceEnemyMove(MoveId.SPLASH);
    game.doSelectPartyPokemon(3);
    await game.toNextTurn();

    expect(bulbasaur).toHaveFainted();
    const players = game.scene.getPlayerField();
    expect(players[0].species.speciesId).toBe(SpeciesId.PIKACHU);
    expect(players.map(p => p.fieldPosition)).toEqual(TRIPLE_SPOTS);
    expect([players[0].x, players[0].y]).toEqual(PLAYER_FEET[0]);
    // Sent out last, it still goes below the two others
    expect(fieldPokemonOrder()).toEqual([...game.scene.getEnemyField(), ...players]);
  });

  it("keeps the draw order when an enemy faints and the survivors keep their spots", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
    const [e0, e1, e2] = game.scene.getEnemyField();
    e1.hp = 1;

    game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY_2);
    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
    await game.toNextTurn();

    expect(e1).toHaveFainted();
    expect([e0.fieldPosition, e2.fieldPosition]).toEqual([FieldPosition.TRIPLE_LEFT, FieldPosition.TRIPLE_RIGHT]);
    expect(fieldPokemonOrder()).toEqual([e0, e2, ...game.scene.getPlayerField()]);
  });

  it("moves a lone survivor to the centre with its strip taken off first", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
    const [bulbasaur, charmander, squirtle] = game.scene.getPlayerField();
    const box = squirtle["battleInfo"];
    const order: string[] = [];
    vi.spyOn(box, "setTripleSlot").mockImplementation(slot => order.push(`strip ${slot}`));
    vi.spyOn(box, "setMini").mockImplementation(mini => order.push(`mini ${mini}`));
    vi.spyOn(box, "setOffset").mockImplementation(offset => order.push(`offset ${offset}`));
    bulbasaur.hp = 1;
    charmander.hp = 1;

    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
    await game.move.forceEnemyMove(MoveId.TACKLE, BattlerIndex.PLAYER);
    await game.move.forceEnemyMove(MoveId.TACKLE, BattlerIndex.PLAYER_2);
    await game.move.forceEnemyMove(MoveId.SPLASH);
    await game.toNextTurn();

    expect(squirtle.fieldPosition).toBe(FieldPosition.CENTER);
    expect(order).toEqual(["strip null", "mini false", "offset false"]);
    // The centre is the single battle's spot (the slide is a tween the test scene skips, so only the offset is checked)
    expect(squirtle.getFieldPositionOffset()).toEqual([0, 0]);
  });

  it("steps a Substitute user aside by the triple offset and back by the same one", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
    const players = game.scene.getPlayerField();
    const enemies = game.scene.getEnemyField();
    expect(players.map(p => p.getSubstituteOffset())).toEqual([
      [-20, 8],
      [-20, 8],
      [-20, 8],
    ]);
    expect(enemies.map(e => e.getSubstituteOffset())).toEqual([
      [20, -8],
      [20, -8],
      [20, -8],
    ]);

    // The step itself is a tween the test scene skips; taking the doll down at the end of a wave (resetSprite) moves
    // the Pokémon back by the same offset it would have stepped
    const charmander = players[1];
    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
    game.move.select(MoveId.SUBSTITUTE, BattlerIndex.PLAYER_2);
    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
    await game.toNextTurn();
    expect(charmander.isOffsetBySubstitute()).toBe(true);
    const [x, y] = [charmander.x, charmander.y];
    charmander.resetSprite();
    expect([charmander.x, charmander.y]).toEqual([x + 20, y - 8]);
  });

  // The party reordered between waves (PartyReorderSwitchPhase): the leads that stay slide to their new slots' spots
  it("slides reordered leads to their new slots' spots and sorts the field by them", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
    const party = game.scene.getPlayerParty();
    const [bulbasaur, charmander, squirtle] = party;
    [party[0], party[2]] = [squirtle, bulbasaur];

    const phase = new PartyReorderSwitchPhase(false);
    await phase["repositionStayingPokemon"](party.slice(0, 3), true);

    expect([squirtle, charmander, bulbasaur].map(p => p.fieldPosition)).toEqual(TRIPLE_SPOTS);
    expect(fieldPokemonOrder()).toEqual([...game.scene.getEnemyField(), squirtle, charmander, bulbasaur]);
  });

  it("sorts the six info boxes by slot when one is shown", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
    const players = game.scene.getPlayerField();
    const enemies = game.scene.getEnemyField();
    const boxes = [...enemies, ...players].map(p => p["battleInfo"]);

    await players[1].hideInfo();
    const sent: unknown[] = [];
    vi.spyOn(game.scene.fieldUI, "sendToBack").mockImplementation(child => {
      sent.push(child);
      return game.scene.fieldUI;
    });
    const moveAbove = vi.spyOn(game.scene.fieldUI, "moveAbove");
    players[1].showInfo();

    // Sent back last to first, so enemy slot 0's box ends up at the very back, player slot 2's on top; the texts follow
    expect(sent.slice(0, 6)).toEqual([...boxes].reverse());
    expect(sent.slice(6)).toEqual([game.scene["biomeWaveText"], game.scene["moneyText"], game.scene["scoreText"]]);
    expect(moveAbove).not.toHaveBeenCalled();
  });

  // A boss's box slides by the boss distances (198 out, 246 in: 48 px right while shown) in a triple battle too, and
  // its strip's parts make up for the shift (BattleInfo's BOSS_SHOW_SHIFT), so the two must not both change
  it("slides a boss's strip by the boss box's distances", async () => {
    game.override.enemyHealthSegments(3);
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
    const boss = game.scene.getEnemyField()[0];
    expect(boss.isBoss()).toBe(true);
    expect(boss.fieldPosition).toBe(FieldPosition.TRIPLE_LEFT);
    const box = boss["battleInfo"];

    const shownX = box.x;
    await boss.hideInfo();
    // The tween is skipped in the test scene: only the reset by the hidden distance shows
    expect(box.x - shownX).toBe(198);
    boss.showInfo();
    expect(box.x).toBe(shownX);
  });

  // An enemy trainer alone at the centre (sent out as its only Pokémon able to fight) that revives one steps to its
  // own slot's spot, as a double battle's steps to the left
  it("steps an enemy Revival Blessing user out of the centre to its own slot's spot", async () => {
    game.override
      .battleType(BattleType.TRAINER)
      .startingWave(25)
      .enemyLevel(100)
      .enemySpecies(SpeciesId.SNORLAX)
      .criticalHits(false)
      .enemyMoveset(MoveId.REVIVAL_BLESSING);
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
    const [e1, e2, e3] = game.scene.getEnemyField();
    e2.hp = 1;
    e3.hp = 1;
    // The test puts the user at the centre (what a lone send-out does)
    // With a duration: the instant form's promise never settles (the test scene ends every tween at once)
    await e1.setFieldPosition(FieldPosition.CENTER, 1);
    vi.spyOn(e1, "randBattleSeedInt").mockReturnValue(1);
    const trainer = game.scene.currentBattle.trainer!;
    vi.spyOn(trainer, "getPartyMemberMatchupScores")
      .mockReturnValueOnce([])
      .mockReturnValueOnce([])
      .mockReturnValueOnce([]);

    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
    game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY_2);
    game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_3, BattlerIndex.ENEMY_3);
    game.setTurnOrder([...PLAYER_SLOTS, ...ENEMY_SLOTS]);
    await game.toNextTurn();

    expect(e3.isOnField()).toBe(true);
    expect(e3.fieldPosition).toBe(FieldPosition.TRIPLE_RIGHT);
    expect(e1.fieldPosition).toBe(FieldPosition.TRIPLE_LEFT);
    expect(e1.getFieldPositionOffset()).toEqual([-48, -10]);
  });
});

describe("Local fork - single and double battle field unchanged (stage C)", () => {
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
      .enemyLevel(5)
      .enemySpecies(SpeciesId.MAGIKARP)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .ability(AbilityId.BALL_FETCH)
      .moveset([MoveId.SPLASH, MoveId.TACKLE]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps the double battle's spots, offsets and info box toggles", async () => {
    const tripleSlot = vi.spyOn(BattleInfo.prototype, "setTripleSlot");
    game.override.battleStyle("double");
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER);
    const players = game.scene.getPlayerField();
    const enemies = game.scene.getEnemyField();

    expect(players.map(p => p.fieldPosition)).toEqual([FieldPosition.LEFT, FieldPosition.RIGHT]);
    expect(players.map(p => p.getFieldPositionOffset())).toEqual([
      [-32, -8],
      [32, 0],
    ]);
    expect(enemies.map(e => e.getFieldPositionOffset())).toEqual([
      [-32, -8],
      [32, 0],
    ]);
    expect(players.map(p => [p.x, p.y])).toEqual([
      [74, 140],
      [138, 148],
    ]);
    expect(enemies.map(e => [e.x + 300, e.y])).toEqual([
      [202, 76],
      [266, 84],
    ]);
    expect(players.map(p => p.getSubstituteOffset())).toEqual([
      [-30, 10],
      [-30, 10],
    ]);
    expect(enemies.map(e => e.getSubstituteOffset())).toEqual([
      [30, -10],
      [30, -10],
    ]);
    expect(tripleSlot).not.toHaveBeenCalled();
    // The double battle's lower boxes (slot 1) are offset, slot 0's are not
    expect(players.map(p => p["battleInfo"]["offset"])).toEqual([false, true]);
    expect(enemies.map(e => e["battleInfo"]["offset"])).toEqual([false, true]);
  });

  it("keeps the single battle's centre spot and offsets", async () => {
    const tripleSlot = vi.spyOn(BattleInfo.prototype, "setTripleSlot");
    game.override.battleStyle("single");
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);
    const player = game.field.getPlayerPokemon();
    const enemy = game.field.getEnemyPokemon();

    expect(player.fieldPosition).toBe(FieldPosition.CENTER);
    expect(player.getFieldPositionOffset()).toEqual([0, 0]);
    expect([player.x, player.y]).toEqual([106, 148]);
    expect([enemy.x + 300, enemy.y]).toEqual([234, 84]);
    expect(player.getSubstituteOffset()).toEqual([-30, 10]);
    expect(enemy.getSubstituteOffset()).toEqual([30, -10]);
    expect(tripleSlot).not.toHaveBeenCalled();
  });

  it("slides a single battle boss's wide box by its own distance", async () => {
    game.override.battleStyle("single").enemyHealthSegments(3);
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);
    const boss = game.field.getEnemyPokemon();
    const box = boss["battleInfo"];
    const shownX = box.x;
    await boss.hideInfo();
    expect(box.x - shownX).toBe(198);
  });
});
