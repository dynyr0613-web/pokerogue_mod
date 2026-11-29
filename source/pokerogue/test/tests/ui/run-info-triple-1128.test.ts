// Local fork (2026-11-28), stage E review fix: the run info screen (a run history entry, and the load list's session
// preview) drew the wild foes of a defeat only for one or two of them, so a Triple Battle challenge run's three wild
// foes left the box empty; drawn as for two, the third icon went past the window. Three are now drawn at 3/4 size,
// 28 px apart; one and two as before.

import { globalScene } from "#app/global-scene";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { Challenges } from "#enums/challenges";
import { MoveId } from "#enums/move-id";
import { SpeciesId } from "#enums/species-id";
import { UiMode } from "#enums/ui-mode";
import { GameManager } from "#test/framework/game-manager";
import { MockContainer } from "#test/mocks/mocks-container/mock-container";
import type { SessionSaveData } from "#types/save-data";
import { RunDisplayMode, type RunInfoUiHandler, TRIPLE_ICON_SCALE, TRIPLE_ICON_SPACING } from "#ui/run-info-ui-handler";
import { addWindow } from "#ui/ui-theme";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** The width of a Pokémon icon frame (the icon atlas' 40 x 30 frames) */
const ICON_WIDTH = 40;

/** A mock game object's position (the mocks keep it in protected fields) */
function posOf(o: unknown): [number, number] {
  const { x, y } = o as { x: number; y: number };
  return [x, y];
}

describe("Local fork - the run info screen's wild foes in a Triple Battle run (2026-11-28)", () => {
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
      .enemySpecies(SpeciesId.MAGIKARP)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .ability(AbilityId.BALL_FETCH)
      .moveset(MoveId.SPLASH);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const replacer = (_k: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);

  function savedSession(): SessionSaveData {
    return JSON.parse(JSON.stringify(game.scene.gameData.getSessionSaveData(), replacer));
  }

  /**
   * Builds the handler's defeat box as `show` does (its window, then the run result or the session status) and
   * returns the row of wild foes: the box's container of icon containers. The rest of `show` draws nothing of it.
   */
  async function foeRow(session: SessionSaveData, mode: RunDisplayMode): Promise<MockContainer | undefined> {
    const handler = globalScene.ui.handlers[UiMode.RUN_INFO] as RunInfoUiHandler;
    handler["runInfo"] = globalScene.gameData.parseSessionData(JSON.stringify(session));
    handler["isVictory"] = false;
    handler["runDisplayMode"] = mode;
    handler["statsBgWidth"] = (globalScene.scaledCanvas.width - 2) / 3;
    const box = globalScene.add.container(0, 24);
    handler["runResultContainer"] = box as unknown as Phaser.GameObjects.Container;
    const width = handler["statsBgWidth"] - 11;
    const window = addWindow(0, 0, width, 65);
    // (the mock window has no geometry helpers; the session status text is placed by them)
    Object.assign(window, {
      getTopCenter: () => ({ x: width / 2, y: 0 }),
      getBottomCenter: () => ({ x: width / 2, y: 65 }),
    });
    window.setName("Run_Result_Window");
    box.add(window);
    if (mode === RunDisplayMode.RUN_HISTORY) {
      await handler["parseRunResult"]();
    } else {
      handler["parseRunStatus"]();
    }
    return (box as unknown as MockContainer).list.find(
      (o): o is MockContainer =>
        o instanceof MockContainer && o.list.length > 0 && o.list.every(c => c instanceof MockContainer),
    );
  }

  const MODES = [RunDisplayMode.RUN_HISTORY, RunDisplayMode.SESSION_PREVIEW] as const;

  it("draws a Triple Battle run's three wild foes inside the window, in the run history and the session preview", async () => {
    game.challengeMode.addChallenge(Challenges.TRIPLE_BATTLE, 1, 0);
    await game.challengeMode.startBattle(SpeciesId.FEEBAS, SpeciesId.BIDOOF, SpeciesId.SHINX);
    const session = savedSession();
    expect(session.enemyParty).toHaveLength(3);
    const windowWidth = (globalScene.scaledCanvas.width - 2) / 3 - 11;

    for (const mode of MODES) {
      const setScale = vi.spyOn(MockContainer.prototype, "setScale");
      const row = await foeRow(session, mode);
      expect(row, RunDisplayMode[mode]).toBeDefined();
      const icons = row!.list;
      expect(icons.map(c => posOf(c)[0])).toEqual([0, TRIPLE_ICON_SPACING, 2 * TRIPLE_ICON_SPACING]);
      expect(setScale.mock.contexts.filter(c => icons.includes(c as MockContainer))).toHaveLength(3);
      expect(setScale).toHaveBeenCalledWith(TRIPLE_ICON_SCALE);
      const lastRight = posOf(row)[0] + posOf(icons[2])[0] + ICON_WIDTH * TRIPLE_ICON_SCALE;
      expect(lastRight).toBeLessThanOrEqual(windowWidth);
      setScale.mockRestore();
    }
  });

  it("keeps a double battle's two wild foes as before (35 px apart, full size)", async () => {
    game.override.battleStyle("double");
    await game.classicMode.startBattle(SpeciesId.FEEBAS, SpeciesId.BIDOOF);
    const session = savedSession();
    expect(session.enemyParty).toHaveLength(2);

    for (const mode of MODES) {
      const setScale = vi.spyOn(MockContainer.prototype, "setScale");
      const row = await foeRow(session, mode);
      expect(row, RunDisplayMode[mode]).toBeDefined();
      expect(row!.list.map(posOf)).toEqual([
        [0, 0],
        [35, 0],
      ]);
      expect(posOf(row)).toEqual([8, 14]);
      expect(setScale.mock.contexts.filter(c => row!.list.includes(c as MockContainer))).toHaveLength(0);
      setScale.mockRestore();
    }
  });
});
