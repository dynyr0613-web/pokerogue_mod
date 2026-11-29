// Local fork (2026-11-27, 2.0.0 merge): the C+D move window (표 목록 + 기술 정보 카드; the user, 11-27: "C+D에 2.0.0
// 포켓로그:오버클럭") on the six-slot field of the Double / Triple Battle challenges (BattlerIndex PLAYER 0-2, ENEMY 3-5,
// `getField()` with six slots; plan docs/더블_트리플_챌린지_계획_20261126.md). The table and the card were built on the
// 1.2.0 engine (two slots per side); these tests run them in a triple battle (three foe columns with each foe's own
// multiplier, a move with its style and target for each of the three Pokémon, the card listing three foes, each slot's
// own remembered cursor) and in a double battle under the new numbering (foes 3 and 4).

import { settings } from "#app/global-settings-manager";
import { Gender } from "#data/gender";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { Button } from "#enums/buttons";
import { MoveId } from "#enums/move-id";
import { MoveStyle } from "#enums/move-style";
import { PokemonType } from "#enums/pokemon-type";
import { SpeciesId } from "#enums/species-id";
import { TypeHints } from "#enums/type-hints";
import { UiMode } from "#enums/ui-mode";
import { GameManager } from "#test/framework/game-manager";
import type { FightUiHandler } from "#ui/fight-ui-handler";
import {
  FOE_INFO_BOX_BOTTOM,
  MOVE_DETAIL_CARD_BOTTOM,
  MOVE_DETAIL_CARD_COMPACT_HEIGHT,
  type MoveDetailCard,
} from "#ui/move-window/move-detail-card";
import { foeColumnNames } from "#ui/move-window/style-c/table-layout";
import { TableMoveWindowRenderer } from "#ui/move-window/style-c/table-move-window";
import type { TargetSelectUiHandler } from "#ui/target-select-ui-handler";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** The moveset of every player Pokémon: slots 0, 1 and 3 take one target, slot 2 hits every adjacent Pokémon */
const MOVESET = [MoveId.FLAMETHROWER, MoveId.THUNDERBOLT, MoveId.EARTHQUAKE, MoveId.SHADOW_BALL];
/** The foes' types, by field index (set as summon data: the same species, each with its own type) */
const FOE_TYPES = [PokemonType.GRASS, PokemonType.WATER, PokemonType.FLYING];
/** Each move's multiplier text against the foes of {@linkcode FOE_TYPES}, by slot */
const TRIPLE_CELLS = [
  ["2×", "0.5×", "1×"], // Fire: Grass 2, Water 0.5, Flying 1
  ["0.5×", "2×", "2×"], // Electric: Grass 0.5, Water 2, Flying 2
  ["0.5×", "1×", "0×"], // Ground: Grass 0.5, Water 1, Flying 0
  ["1×", "1×", "1×"], // Ghost
];

describe("UI - Move window C+D on the six-slot field (2.0.0 merge)", () => {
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
      .enemyLevel(100)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .moveset(MOVESET);
    game.settings.typeHints(TypeHints.ON);
    // the table's left / right choose the style (the setting "기술 스타일 선택" on), and the card opens on the info key
    settings.update("general", "moveStyleChoice", true);
    settings.update("display", "moveWindowStyle", "table");
    settings.update("display", "moveDetailCard", true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    settings.update("display", "moveWindowStyle", "classic");
    settings.update("display", "moveDetailCard", false);
    settings.update("general", "moveStyleChoice", false);
  });

  const fight = () => game.scene.ui.handlers[UiMode.FIGHT] as FightUiHandler;
  const table = () => fight().renderer as TableMoveWindowRenderer;

  /** Hold (or let go of) the info key as the input does: every active info toggle in order */
  function pressInfo(pressed: boolean): void {
    for (const toggle of game.scene.getInfoToggles(true)) {
      toggle.toggleInfo(pressed);
    }
  }

  /** Give the foes on the field the types of {@linkcode FOE_TYPES} (and one gender, so their names read alike) */
  function setFoes(count: number): void {
    const foes = game.scene.getEnemyField();
    expect(foes).toHaveLength(count);
    for (const [i, foe] of foes.entries()) {
      foe.summonData.types = [FOE_TYPES[i]];
      foe.gender = Gender.MALE;
    }
  }

  /** What the open table and its card show for the current Pokémon (plain values only) */
  function readTable(cardCursor: number) {
    const h = fight();
    const r = table();
    expect(r).toBeInstanceOf(TableMoveWindowRenderer);
    const views = h.moveViews;
    const out = {
      // the slot the menu was opened for (the handler's own field index)
      fieldIndex: (h as unknown as { fieldIndex: number }).fieldIndex,
      headers: [...r.foeHeaders],
      cells: [0, 1, 2, 3].map(i => [...(r.rowCells[i]?.effectiveness ?? [])]),
      battlerIndexes: views[0].effectiveness.map(e => e.battlerIndex),
      fieldIndexes: views[0].effectiveness.map(e => e.fieldIndex),
      card: { lines: [] as string[], names: [] as string[], compact: false, coversFoeBox: true, height: 0 },
    };
    h.setCursor(cardCursor);
    pressInfo(true);
    const card = h.moveDetailCard as MoveDetailCard;
    expect(card).not.toBeNull();
    const top = MOVE_DETAIL_CARD_BOTTOM - card.height;
    const boxBottom = settings.isLegacyTheme ? FOE_INFO_BOX_BOTTOM.legacy : FOE_INFO_BOX_BOTTOM.normal;
    out.card = {
      lines: card.info?.effectiveness.map(e => e.text) ?? [],
      names: card.info?.effectiveness.map(e => e.name) ?? [],
      compact: card.compact,
      coversFoeBox: game.scene
        .getEnemyField()
        .some(foe => foe.getBattleInfo().visible && top < foe.getBattleInfo().y + boxBottom),
      height: card.height,
    };
    pressInfo(false);
    return out;
  }

  /** Choose the target `target` in the target window */
  function chooseTarget(target: BattlerIndex): boolean {
    const handler = game.scene.ui.getHandler() as TargetSelectUiHandler;
    handler.setCursor(target);
    return handler.processInput(Button.ACTION);
  }

  describe("in a triple battle", () => {
    beforeEach(() => {
      game.override.battleStyle("triple");
    });

    it("shows three foe columns with each foe's multiplier, and each of the three Pokémon chooses a move, a style and a target", async () => {
      await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.CHARIZARD, SpeciesId.PIKACHU);
      expect(game.scene.currentBattle.getBattlerCount()).toBe(3);
      setFoes(3);
      const foes = game.scene.getEnemyField();
      expect(foes.map(f => f.getBattlerIndex())).toEqual([
        BattlerIndex.ENEMY,
        BattlerIndex.ENEMY_2,
        BattlerIndex.ENEMY_3,
      ]);

      const errors: string[] = [];
      const seen: ReturnType<typeof readTable>[] = [];
      const targetsShown: boolean[] = [];
      /** What each slot does: the row, the presses on it (left 강공, right 속공) and the target */
      const plan = [
        { row: 0, press: Button.LEFT, target: BattlerIndex.ENEMY_3 },
        { row: 1, press: Button.RIGHT, target: BattlerIndex.ENEMY },
        { row: 3, press: undefined, target: BattlerIndex.ENEMY_2 },
      ];
      const choose = (fieldIndex: number) => {
        const h = fight();
        seen.push(readTable(fieldIndex === 1 ? 3 : 0));
        const { row, press } = plan[fieldIndex];
        h.setCursor(row);
        if (press != null) {
          h.processInput(press);
        }
        h.processInput(Button.ACTION);
      };
      const onTarget = (fieldIndex: number) => {
        game.onNextPrompt("SelectTargetPhase", UiMode.TARGET_SELECT, () => {
          try {
            targetsShown.push(true);
            expect(chooseTarget(plan[fieldIndex].target)).toBe(true);
          } catch (e) {
            errors.push(`target ${fieldIndex}: ${e}`);
          }
        });
      };

      // the first Pokémon: the menu opened as the command menu does
      await game.scene.ui.setMode(UiMode.FIGHT, 0);
      onTarget(0);
      for (const fieldIndex of [1, 2]) {
        game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
          game.scene.ui.setMode(UiMode.FIGHT, fieldIndex).catch(e => errors.push(`open ${fieldIndex}: ${e}`));
        });
        game.onNextPrompt("CommandPhase", UiMode.FIGHT, () => {
          try {
            choose(fieldIndex);
          } catch (e) {
            errors.push(`fight ${fieldIndex}: ${e}`);
          }
        });
        onTarget(fieldIndex);
      }
      choose(0);
      await game.phaseInterceptor.to("TurnStartPhase", false);

      expect(errors).toEqual([]);
      expect(targetsShown).toEqual([true, true, true]);
      expect(seen.map(s => s.fieldIndex)).toEqual([0, 1, 2]);
      for (const [i, s] of seen.entries()) {
        // three columns, in field order (battler slots 3-5), each headed by its own foe (one species and gender: the
        // field position tells them apart)
        expect(s.battlerIndexes, `slot ${i}`).toEqual([BattlerIndex.ENEMY, BattlerIndex.ENEMY_2, BattlerIndex.ENEMY_3]);
        expect(s.fieldIndexes, `slot ${i}`).toEqual([0, 1, 2]);
        expect(s.headers, `slot ${i}`).toHaveLength(3);
        expect(new Set(s.headers).size, `slot ${i}`).toBe(3);
        expect(
          s.headers.map(h => h.at(-1)),
          `slot ${i}`,
        ).toEqual(["1", "2", "3"]);
        // each foe's own multiplier
        expect(s.cells, `slot ${i}`).toEqual(TRIPLE_CELLS);
        // the card: one line per foe in the facts, drawn compact (the full card would cover a foe's info box)
        const cardRow = i === 1 ? 3 : 0;
        expect(s.card.lines, `slot ${i}`).toEqual(TRIPLE_CELLS[cardRow]);
        expect(s.card.names, `slot ${i}`).toEqual(foeColumnNames(foes));
        expect(s.card.compact, `slot ${i}`).toBe(true);
        expect(s.card.height, `slot ${i}`).toBe(MOVE_DETAIL_CARD_COMPACT_HEIGHT);
        expect(s.card.coversFoeBox, `slot ${i}`).toBe(false);
      }

      const commands = game.scene.currentBattle.turnCommands;
      expect(commands[BattlerIndex.PLAYER]?.move?.move).toBe(MoveId.FLAMETHROWER);
      expect(commands[BattlerIndex.PLAYER]?.moveStyle).toBe(MoveStyle.STRONG);
      expect(commands[BattlerIndex.PLAYER]?.targets).toEqual([BattlerIndex.ENEMY_3]);
      expect(commands[BattlerIndex.PLAYER_2]?.move?.move).toBe(MoveId.THUNDERBOLT);
      expect(commands[BattlerIndex.PLAYER_2]?.moveStyle).toBe(MoveStyle.AGILE);
      expect(commands[BattlerIndex.PLAYER_2]?.targets).toEqual([BattlerIndex.ENEMY]);
      expect(commands[BattlerIndex.PLAYER_3]?.move?.move).toBe(MoveId.SHADOW_BALL);
      // 중공 records no style (as the style choice does)
      expect(commands[BattlerIndex.PLAYER_3]?.moveStyle).toBeUndefined();
      expect(commands[BattlerIndex.PLAYER_3]?.targets).toEqual([BattlerIndex.ENEMY_2]);
    });

    it("remembers each of the three Pokémon's cursor on the next turn (the third no longer opens on the second's)", async () => {
      await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.CHARIZARD, SpeciesId.PIKACHU);
      setFoes(3);
      const errors: string[] = [];
      /**
       * Turn 1: rows 0, 1 and 3 (one target each, the first foe); turn 2: what each menu opens on, then Earthquake (the
       * target window only confirms its spread)
       */
      const rows = [0, 1, 3];
      const opened: number[] = [];

      const runTurn = async (pick: (fieldIndex: number) => void, target: () => void) => {
        await game.scene.ui.setMode(UiMode.FIGHT, 0);
        game.onNextPrompt("SelectTargetPhase", UiMode.TARGET_SELECT, target);
        for (const fieldIndex of [1, 2]) {
          game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
            game.scene.ui.setMode(UiMode.FIGHT, fieldIndex).catch(e => errors.push(`open ${fieldIndex}: ${e}`));
          });
          game.onNextPrompt("CommandPhase", UiMode.FIGHT, () => {
            try {
              pick(fieldIndex);
            } catch (e) {
              errors.push(`fight ${fieldIndex}: ${e}`);
            }
          });
          game.onNextPrompt("SelectTargetPhase", UiMode.TARGET_SELECT, target);
        }
        pick(0);
        await game.phaseInterceptor.to("TurnStartPhase", false);
      };

      await runTurn(
        fieldIndex => {
          fight().setCursor(rows[fieldIndex]);
          fight().processInput(Button.ACTION);
        },
        () => chooseTarget(BattlerIndex.ENEMY),
      );
      expect(errors).toEqual([]);
      expect([0, 1, 2].map(i => game.scene.currentBattle.turnCommands[i]?.move?.move)).toEqual([
        MoveId.FLAMETHROWER,
        MoveId.THUNDERBOLT,
        MoveId.SHADOW_BALL,
      ]);

      await game.toNextTurn();
      await runTurn(
        () => {
          opened.push(fight().getCursor());
          fight().setCursor(2);
          fight().processInput(Button.ACTION);
        },
        () => game.scene.ui.getHandler().processInput(Button.ACTION),
      );
      expect(errors).toEqual([]);
      expect(opened).toEqual(rows);
    });
  });

  describe("in a double battle (the new numbering)", () => {
    beforeEach(() => {
      game.override.battleStyle("double");
    });

    it("rates the foes in battler slots 3 and 4, and the move, style and target go to the right slots", async () => {
      await game.classicMode.startBattle(SpeciesId.MEW, SpeciesId.CHARIZARD);
      setFoes(2);
      // six slots: the player's 0-1, the enemy's 3-4, the third of each side empty
      const field = game.scene.getField();
      expect(field).toHaveLength(6);
      expect(field.map(p => p != null)).toEqual([true, true, false, true, true, false]);

      const errors: string[] = [];
      const seen: ReturnType<typeof readTable>[] = [];
      const plan = [
        { row: 0, press: Button.LEFT, target: BattlerIndex.ENEMY_2 },
        { row: 1, press: Button.RIGHT, target: BattlerIndex.ENEMY },
      ];
      const choose = (fieldIndex: number) => {
        seen.push(readTable(0));
        const { row, press } = plan[fieldIndex];
        fight().setCursor(row);
        fight().processInput(press);
        fight().processInput(Button.ACTION);
      };
      await game.scene.ui.setMode(UiMode.FIGHT, 0);
      game.onNextPrompt("SelectTargetPhase", UiMode.TARGET_SELECT, () => {
        if (!chooseTarget(plan[0].target)) {
          errors.push("target 0");
        }
      });
      game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
        game.scene.ui.setMode(UiMode.FIGHT, 1).catch(e => errors.push(`open 1: ${e}`));
      });
      game.onNextPrompt("CommandPhase", UiMode.FIGHT, () => {
        try {
          choose(1);
        } catch (e) {
          errors.push(`fight 1: ${e}`);
        }
      });
      game.onNextPrompt("SelectTargetPhase", UiMode.TARGET_SELECT, () => {
        if (!chooseTarget(plan[1].target)) {
          errors.push("target 1");
        }
      });
      choose(0);
      await game.phaseInterceptor.to("TurnStartPhase", false);

      expect(errors).toEqual([]);
      expect(seen).toHaveLength(2);
      for (const [i, s] of seen.entries()) {
        expect(s.battlerIndexes, `slot ${i}`).toEqual([BattlerIndex.ENEMY, BattlerIndex.ENEMY_2]);
        expect(s.battlerIndexes, `slot ${i}`).toEqual([3, 4]);
        expect(s.fieldIndexes, `slot ${i}`).toEqual([0, 1]);
        expect(
          s.headers.map(h => h.at(-1)),
          `slot ${i}`,
        ).toEqual(["1", "2"]);
        expect(s.cells, `slot ${i}`).toEqual(TRIPLE_CELLS.map(row => row.slice(0, 2)));
        expect(s.card.lines, `slot ${i}`).toEqual(TRIPLE_CELLS[0].slice(0, 2));
        expect(s.card.compact, `slot ${i}`).toBe(true);
        expect(s.card.coversFoeBox, `slot ${i}`).toBe(false);
      }
      const commands = game.scene.currentBattle.turnCommands;
      expect(commands[BattlerIndex.PLAYER]?.move?.move).toBe(MoveId.FLAMETHROWER);
      expect(commands[BattlerIndex.PLAYER]?.moveStyle).toBe(MoveStyle.STRONG);
      expect(commands[BattlerIndex.PLAYER]?.targets).toEqual([BattlerIndex.ENEMY_2]);
      expect(commands[BattlerIndex.PLAYER_2]?.move?.move).toBe(MoveId.THUNDERBOLT);
      expect(commands[BattlerIndex.PLAYER_2]?.moveStyle).toBe(MoveStyle.AGILE);
      expect(commands[BattlerIndex.PLAYER_2]?.targets).toEqual([BattlerIndex.ENEMY]);
      expect(commands[BattlerIndex.PLAYER_3]).toBeFalsy();
    });
  });

  it("numbers two foes of one name by their own field slot (the right foe stays 3 with the middle one gone)", () => {
    const foe = (fieldIndex: number) => ({
      getNameToRender: () => "Snorlax",
      getGender: () => Gender.MALE,
      getFieldIndex: () => fieldIndex,
    });
    expect(foeColumnNames([foe(0), foe(2)])).toEqual(["Snorlax1", "Snorlax3"]);
    expect(foeColumnNames([foe(0), foe(1), foe(2)])).toEqual(["Snorlax1", "Snorlax2", "Snorlax3"]);
    // a foe without a field slot (a test double) falls back to its place in the list
    expect(foeColumnNames([foe(-1), foe(-1)])).toEqual(["Snorlax1", "Snorlax2"]);
  });
});
