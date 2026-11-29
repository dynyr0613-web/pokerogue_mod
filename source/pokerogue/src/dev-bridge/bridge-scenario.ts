/*
 * Dev Bridge (local development only): `advance()` through messages, `scenario()` from any state to a ready battle or
 * encounter in one call, and `nextWave()`. Local fork (2026-11-21), for Claude setting up a situation quickly (the
 * user: "원하는 세팅을 빠르게 만드는데 사용할 도구"). Reaching a ready game used to take many calls: waiting for the title,
 * overrides lost in a reload, settings left by an earlier `fast()`, pressing B past "switch?".
 *
 * A scenario that has to reload the page keeps its spec in sessionStorage; the reloaded page's bridge picks it up as
 * soon as it starts, waits for the title and runs it, and `scenarioResult(token)` hands over the result.
 */

import { lastMessageSeq, look } from "#app/dev-bridge/bridge-look";
import {
  challengeIdOf,
  normalizeScenarioSpec,
  parseTurnWord,
  parseUntil,
  type ScenarioSpec,
  scenarioOverrides,
  type TurnWord,
  type UntilSpec,
} from "#app/dev-bridge/bridge-pure";
import { resolveFormIndex, resolveMove, resolveNature, resolveSpecies } from "#app/dev-bridge/bridge-resolve";
import {
  addEggs,
  applySettings,
  checkItemSpec,
  faint,
  forgetStatsKey,
  giveItem,
  openMenu,
  setLevel,
  setMoves,
} from "#app/dev-bridge/bridge-setup";
import { globalScene } from "#app/global-scene";
import { speciesDataRegistry } from "#app/global-species-data-registry";
import { activeOverrides } from "#app/overrides";
import { allChallenges } from "#data/challenge";
import { Button } from "#enums/buttons";
import { MoveCategory } from "#enums/move-category";
import { MoveTarget } from "#enums/move-target";
import { UiMode } from "#enums/ui-mode";
import type { Pokemon } from "#field/pokemon";

/** What the scenario tools use from the rest of the bridge */
export interface ScenarioDeps {
  keys(sequence: string, gapMs?: number): Promise<string>;
  useMove(moveIndex: number, targetIndex?: number | string, style?: any, item?: number | string): Promise<string>;
  /** Local fork (2026-11-27): send out party member `partyIndex` from the command menu (the current field slot) */
  switchTo(partyIndex: number): Promise<string>;
  startRun(spec: {
    mode?: string | number;
    starters: any[];
    challenges?: readonly { id: number; value: number; severity?: number }[];
  }): string;
  override(patch: Record<string, unknown>): Record<string, unknown>;
  /** What `override` would set, checked but not applied */
  resolveOverrides(patch: Record<string, unknown>): Record<string, unknown>;
  encounter(type: number | string | null): string;
  /** Check a Mystery Encounter name or id (throws for an unknown one) */
  resolveEncounter(type: number | string): unknown;
  skipTutorials(): unknown;
  evalCommand(code: string): Promise<unknown>;
  log(...lines: string[]): void;
}

let deps: ScenarioDeps;

export function initScenarioTools(d: ScenarioDeps): void {
  deps = d;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function modeName(): string {
  return globalScene?.ui ? (UiMode[globalScene.ui.mode] ?? String(globalScene.ui.mode)) : "-";
}

function phaseName(): string {
  return globalScene?.phaseManager?.getCurrentPhase()?.phaseName ?? "-";
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

// #region overrides baseline

let overrideBaseline: string | null = null;

/** Remember the overrides the page started with (called once when the bridge starts) */
export function snapshotOverrides(): void {
  overrideBaseline ??= JSON.stringify(activeOverrides);
}

/**
 * Put every override back to what the page started with.
 * Local fork (2026-11-27): the scenario's enemy slots (`enemies`) too.
 */
export function resetOverrides(): number {
  slotEnemies = null;
  if (overrideBaseline == null) {
    return 0;
  }
  const base = JSON.parse(overrideBaseline) as Record<string, unknown>;
  let changed = 0;
  for (const [key, value] of Object.entries(base)) {
    const current = (activeOverrides as Record<string, unknown>)[key];
    if (JSON.stringify(current) !== JSON.stringify(value)) {
      try {
        Object.defineProperty(activeOverrides, key, { value, configurable: true, enumerable: true, writable: true });
        changed++;
      } catch {
        // A test's spy owns it; leave it
      }
    }
  }
  return changed;
}

// #endregion overrides baseline

// #region enemy slots

/** Local fork (2026-11-27): what a scenario's `enemies` entry changes when the game makes that party member */
interface SlotEnemy {
  readonly species?: number;
  readonly level?: number;
  readonly boss?: boolean;
}

/**
 * Local fork (2026-11-27): the enemy party member per party index (0-2 are the field slots) while a scenario's
 * `enemies` is in force, null otherwise. Like the overrides, it stays for the session's later waves too, until the next
 * scenario or `resetOverrides()`.
 */
let slotEnemies: readonly (SlotEnemy | null)[] | null = null;
let slotHookOn = false;

/** Set an override for the length of a call; returns the function that puts it back */
function swapOverride(key: string, value: unknown): () => void {
  const own = Object.getOwnPropertyDescriptor(activeOverrides, key);
  Object.defineProperty(activeOverrides, key, { value, configurable: true, enumerable: true, writable: true });
  return () => {
    if (own) {
      Object.defineProperty(activeOverrides, key, own);
    } else {
      Reflect.deleteProperty(activeOverrides, key);
    }
  };
}

/**
 * Local fork (2026-11-27): wrap `BattleScene.addEnemyPokemon` once. While `slotEnemies` holds an entry for the party
 * index being made (`enemyParty.length`: the wild loop and the trainer party are made in index order), that entry's
 * species, level and boss flag are used; the species and level overrides give way for that call only. Everything else
 * (forms by `ENEMY_FORM_OVERRIDES`, the moveset override, shininess) goes as usual.
 */
function hookEnemySlots(): void {
  if (slotHookOn) {
    return;
  }
  slotHookOn = true;
  const proto = Object.getPrototypeOf(globalScene);
  const original = proto.addEnemyPokemon as (this: any, ...args: any[]) => unknown;
  proto.addEnemyPokemon = function (this: any, species: any, level: number, trainerSlot: unknown, ...rest: any[]) {
    const index: number = this.currentBattle?.enemyParty?.length ?? -1;
    const slot = slotEnemies?.[index];
    if (!slot) {
      return original.call(this, species, level, trainerSlot, ...rest);
    }
    const restore: (() => void)[] = [];
    if (slot.species != null) {
      species = speciesDataRegistry.getSpecies(slot.species);
      restore.push(swapOverride("ENEMY_SPECIES_OVERRIDE", null));
    }
    if (slot.level != null) {
      level = slot.level;
      restore.push(swapOverride("ENEMY_LEVEL_OVERRIDE", 0));
    }
    if (slot.boss != null) {
      rest[0] = slot.boss;
    }
    try {
      return original.call(this, species, level, trainerSlot, ...rest);
    } finally {
      for (const undo of restore.reverse()) {
        undo();
      }
    }
  };
}

// #endregion enemy slots

// #region phase log

/** Every phase that became current, newest last (installed on first use) */
const phaseLog: string[] = [];
let phaseLogTotal = 0;
let phaseHookOn: object | null = null;

/** Watch the phase manager's current phase, so that `advance` sees phases that start and end between two looks */
function hookPhases(): void {
  const pm: any = globalScene?.phaseManager;
  if (!pm || phaseHookOn === pm) {
    return;
  }
  phaseHookOn = pm;
  let current = pm.currentPhase;
  Object.defineProperty(pm, "currentPhase", {
    configurable: true,
    enumerable: true,
    get: () => current,
    set: (phase: any) => {
      current = phase;
      if (phase?.phaseName) {
        phaseLog.push(phase.phaseName);
        phaseLogTotal++;
        if (phaseLog.length > 400) {
          phaseLog.shift();
        }
      }
    },
  });
}

/** The phases that became current after the first `since` (a `phaseLogTotal`) */
function phasesSince(since: number): string[] {
  const missing = phaseLogTotal - since;
  return missing <= 0 ? [] : phaseLog.slice(Math.max(0, phaseLog.length - missing));
}

// #endregion phase log

// #region advance

/** Modes where the A button only moves the story on (no choice is made) */
const PRESS_MODES = new Set([UiMode.MESSAGE, UiMode.EVOLUTION_SCENE, UiMode.EGG_HATCH_SCENE]);

type Step = "press" | "no" | "wait" | "decide";

/** What `advance` does now: press A on a waiting message, answer "no" to "switch?", wait, or stop for a decision */
export function nextAdvanceStep(): Step {
  const ui = globalScene.ui;
  const mode = ui.mode;
  if (PRESS_MODES.has(mode)) {
    const h: any = ui.getHandler();
    return h?.awaitingActionInput && h.onActionInput ? "press" : "wait";
  }
  if (mode === UiMode.CONFIRM && phaseName() === "CheckSwitchPhase") {
    return "no";
  }
  if (mode === UiMode.LOADING) {
    return "wait";
  }
  return "decide";
}

/** Choose "no" in the open yes / no window */
export function answerNo(): void {
  const h: any = globalScene.ui.getHandler();
  h.setCursor(1);
  h.processInput(Button.ACTION);
}

function reached(target: UntilSpec, phaseStart: number): boolean {
  if (target.kind === "mode") {
    return modeName() === target.value;
  }
  if (target.kind === "phase") {
    return phaseName() === target.value || phasesSince(phaseStart).includes(target.value);
  }
  return false;
}

export interface AdvanceResult {
  readonly presses: number;
  readonly noes: number;
  readonly ms: number;
  /** "reached X", "decision at MODE", "idle", "timeout", "max presses" */
  readonly reason: string;
  readonly ok: boolean;
}

/**
 * Press A through messages and answer "no" to "switch?" until `until` ("input": the first screen that needs a
 * decision; a UI mode; a phase), a decision blocks the way, nothing changes for `idleMs`, or `timeoutMs` passes.
 */
export async function advanceCore(
  until?: string,
  maxPresses = 60,
  timeoutMs = 60_000,
  idleMs = 12_000,
): Promise<AdvanceResult> {
  const target = parseUntil(until);
  hookPhases();
  const phaseStart = phaseLogTotal;
  const start = performance.now();
  let presses = 0;
  let noes = 0;
  let decideSince = 0;
  let signature = "";
  let lastChange = start;
  const done = (reason: string, ok: boolean): AdvanceResult => ({
    presses,
    noes,
    ms: performance.now() - start,
    reason,
    ok,
  });
  while (true) {
    const now = performance.now();
    if (reached(target, phaseStart)) {
      return done(`reached ${target.value}`, true);
    }
    const step = nextAdvanceStep();
    if (step === "decide") {
      // A decision only counts once it stays for two polls (some windows flash by during transitions)
      if (decideSince === 0) {
        decideSince = now;
      } else if (now - decideSince >= 120) {
        const where = `decision at ${modeName()} (${phaseName()})`;
        return done(target.kind === "input" ? where : `${where} before ${target.value}`, target.kind === "input");
      }
    } else {
      decideSince = 0;
    }
    if (step === "press") {
      if (presses >= maxPresses) {
        return done(`max presses (${maxPresses})`, false);
      }
      presses++;
      await deps.keys("ACTION", 60);
    } else if (step === "no") {
      noes++;
      answerNo();
      await sleep(150);
    } else {
      await sleep(50);
    }
    const mh: any = globalScene.ui.getMessageHandler();
    const sig = `${modeName()}|${phaseName()}|${lastMessageSeq()}|${mh?.message?.text?.length ?? 0}|${phaseLogTotal}`;
    if (sig !== signature) {
      signature = sig;
      lastChange = performance.now();
    } else if (performance.now() - lastChange > idleMs) {
      return done(`idle ${seconds(idleMs)} at ${modeName()} (${phaseName()})`, false);
    }
    if (performance.now() - start > timeoutMs) {
      return done(`timeout at ${modeName()} (${phaseName()})`, false);
    }
  }
}

function advanceLine(r: AdvanceResult): string {
  return `advance: ${r.presses} A, ${r.noes} no, ${seconds(r.ms)}, ${r.reason}`;
}

/** `advanceCore`, then `look()` */
export async function advance(until?: string, maxPresses = 60, timeoutMs = 60_000): Promise<string> {
  const r = await advanceCore(until, maxPresses, timeoutMs);
  return `${advanceLine(r)}\n${look()}`;
}

// #endregion advance

// #region next wave

/** Skip the reward screen: cancel, then "yes" to "skip?" */
async function skipRewards(): Promise<void> {
  const ui = globalScene.ui;
  (ui.getHandler() as any).processInput(Button.CANCEL);
  // Local fork (2026-11-28): up to 5 s (it was 2): after a single battle's wave 1 / 2 the reward screen took 2.4 s to
  // take the B (its items still revealing), and the question that then opened was left unanswered
  for (let i = 0; i < 100 && ui.mode !== UiMode.CONFIRM; i++) {
    const h: any = ui.getHandler();
    if (ui.mode === UiMode.MESSAGE && h.awaitingActionInput && h.onActionInput) {
      await deps.keys("ACTION", 60);
    }
    // Local fork (2026-11-27): a reward screen reached the moment it opened can drop the first B (seen live after a
    // triple battle's last command): B again while it is still the reward screen
    if (i % 10 === 9 && ui.mode === UiMode.MODIFIER_SELECT) {
      (ui.getHandler() as any).processInput(Button.CANCEL);
    }
    await sleep(50);
  }
  // Local fork (2026-11-27): "yes" again while the question is still open (one that has just opened may drop it)
  for (let i = 0; i < 4 && ui.mode === UiMode.CONFIRM && phaseName() === "SelectModifierPhase"; i++) {
    const h: any = ui.getHandler();
    h.setCursor(0);
    h.processInput(Button.ACTION);
    await sleep(i === 0 ? 200 : 400);
  }
}

/**
 * End the wave and go to the next one: in the command menu every foe faints, the rewards are skipped, and it stops at
 * the next decision.
 *
 * Local fork (2026-11-28), stage E fix: every field slot's command is chosen first, while the foes still stand (a move
 * that hurts no ally, at its default target), and the foes faint as the turn starts (`faint`), before any move: then
 * the turn plays as after a KO by its first move (the moves at the foes fail, the turn ends, the rewards come). The
 * faint used to come in the first command menu, so the later slots aimed their moves at their own side and the turn
 * played after the rewards, starting the next wave on turn 2.
 */
export async function nextWave(): Promise<string> {
  const ui = globalScene.ui;
  const startWave = globalScene.currentBattle?.waveIndex;
  if (startWave == null) {
    throw new Error("no battle");
  }
  if (ui.mode === UiMode.MYSTERY_ENCOUNTER) {
    throw new Error("in a Mystery Encounter: pick an option instead");
  }
  const lines: string[] = [];
  const startTurn = globalScene.currentBattle?.turn;
  if (ui.mode === UiMode.COMMAND) {
    lines.push(faint("enemies"));
    // Local fork (2026-11-27): each field slot's command of this turn (three in a triple battle; it was two tries)
    await chooseCommands(() => deps.useMove(harmlessMoveIndex()));
  }
  for (let round = 0; round < 6; round++) {
    const r = await advanceCore("MODIFIER_SELECT", 80, 60_000);
    lines.push(advanceLine(r));
    if (ui.mode === UiMode.MODIFIER_SELECT) {
      await skipRewards();
      break;
    }
    if ((globalScene.currentBattle?.waveIndex ?? startWave) !== startWave) {
      break;
    }
    // Local fork (2026-11-27): the foes' faints play once the first slot's command is chosen, so in a double or
    // triple battle the next slots' command menus still come before the rewards (seen live in a triple battle): they
    // pick their first move too, then on. Only while no foe stands, so no extra turn is ever played.
    // Local fork (2026-11-28): or while the turn whose start faints them still waits for a slot's command
    const sameTurn =
      globalScene.currentBattle?.waveIndex === startWave && globalScene.currentBattle?.turn === startTurn;
    if (ui.mode === UiMode.COMMAND && commandPhaseSlot() != null && (noFoeStanding() || sameTurn)) {
      await chooseCommands(() => deps.useMove(harmlessMoveIndex()));
      continue;
    }
    if (!r.ok) {
      break;
    }
  }
  const r = await advanceCore("input", 80, 60_000);
  lines.push(advanceLine(r));
  return `${lines.join("\n")}\n${look()}`;
}

// #endregion next wave

// #region commands per field slot

/** Local fork (2026-11-27): whether every foe on the field has fainted (or none is there) */
function noFoeStanding(): boolean {
  return globalScene.getEnemyField().every(p => p == null || p.isFainted() || !p.isOnField());
}

/** Local fork (2026-11-28): move targets that reach only the foes (a single target defaults to a foe) */
const FOE_ONLY_TARGETS = new Set([
  MoveTarget.OTHER,
  MoveTarget.NEAR_OTHER,
  MoveTarget.NEAR_ENEMY,
  MoveTarget.RANDOM_NEAR_ENEMY,
  MoveTarget.ALL_NEAR_ENEMIES,
  MoveTarget.ALL_ENEMIES,
]);

/**
 * Local fork (2026-11-27): for a slot's command in `nextWave`, a move that hurts no ally. Seen live: move 0 was
 * Earthquake, which then hit only the allies.
 * Local fork (2026-11-28): chosen while the foes still stand, so first a move that reaches only foes (it fails once
 * they faint as the turn starts, with nothing else happening), a status move before an attack; then a move on the user
 * itself (Protect), any status move, move 0.
 */
function harmlessMoveIndex(): number {
  const phase: any = globalScene.phaseManager.getCurrentPhase();
  const pokemon: Pokemon | undefined = phase?.getPokemon?.();
  if (!pokemon) {
    return 0;
  }
  const moves = pokemon.getMoveset();
  const usable = (i: number) =>
    !!moves[i] && pokemon.isMoveSelectable(moves[i].moveId)[0] && moves[i].getMovePp() - moves[i].ppUsed > 0;
  const tests: ((m: (typeof moves)[number]) => boolean)[] = [
    m => FOE_ONLY_TARGETS.has(m.getMove().moveTarget) && m.getMove().category === MoveCategory.STATUS,
    m => FOE_ONLY_TARGETS.has(m.getMove().moveTarget),
    m => m.getMove().moveTarget === MoveTarget.USER,
    m => m.getMove().category === MoveCategory.STATUS,
  ];
  for (const test of tests) {
    const index = moves.findIndex((m, i) => usable(i) && test(m));
    if (index >= 0) {
      return index;
    }
  }
  return 0;
}

/** Local fork (2026-11-27): the field slot whose command is being chosen, null outside the command phase */
function commandPhaseSlot(): number | null {
  const phase: any = globalScene.phaseManager.getCurrentPhase();
  return phase?.is?.("CommandPhase") ? phase.getFieldIndex() : null;
}

/** Windows of the command phase that a slot's command passes through */
const COMMAND_WINDOWS = new Set([
  UiMode.COMMAND,
  UiMode.FIGHT,
  UiMode.TARGET_SELECT,
  UiMode.PARTY,
  UiMode.BALL,
  UiMode.OPTION_SELECT,
]);

/** Local fork (2026-11-27): from a window over the command menu (fight, target, party ...) back to the command menu */
async function backToCommandMenu(): Promise<void> {
  for (let i = 0; i < 5 && commandPhaseSlot() != null && globalScene.ui.mode !== UiMode.COMMAND; i++) {
    globalScene.ui.getHandler().processInput(Button.CANCEL);
    await sleep(150);
  }
}

/**
 * Local fork (2026-11-27): after a slot's command, wait until the next slot's command menu opens or the turn is under
 * way (up to 2 s while the same slot's menu stays open: the command did not take).
 * Local fork (2026-11-28), stage E fix: "under way" is the turn's TurnStartPhase having started (`since`: the phase log
 * count before the command), not just any screen outside the command windows: a scene between two command menus (a
 * form change a held item started mid-turn: Mega, G-Max) ended `turn` after its first word. Its messages are pressed
 * on, as `advance` does, up to 30 s.
 */
async function settleAfterCommand(slot: number, since: number): Promise<void> {
  const battle = globalScene.currentBattle;
  const startTurn = battle?.turn;
  const start = performance.now();
  while (performance.now() - start < 30_000) {
    const step = settleStep(slot, since, battle, startTurn, performance.now() - start);
    if (step === "done") {
      return;
    }
    if (step === "press") {
      globalScene.ui.getHandler().processInput(Button.ACTION);
    }
    await sleep(step === "press" ? 150 : 50);
  }
}

/** Local fork (2026-11-28): what `settleAfterCommand` does next: stop, press A on a waiting message, or wait */
function settleStep(
  slot: number,
  since: number,
  battle: unknown,
  startTurn: number | undefined,
  elapsedMs: number,
): "done" | "press" | "wait" {
  const now = commandPhaseSlot();
  if (now != null) {
    // The next slot's menu, or the same slot's still after 2 s (the command did not take)
    const next = globalScene.ui.mode === UiMode.COMMAND && now !== slot;
    return next || (now === slot && elapsedMs > 2000) ? "done" : "wait";
  }
  const current = globalScene.currentBattle;
  if (phasesSince(since).includes("TurnStartPhase") || current !== battle || current?.turn !== startTurn) {
    return "done";
  }
  return !COMMAND_WINDOWS.has(globalScene.ui.mode) && nextAdvanceStep() === "press" ? "press" : "wait";
}

/**
 * Local fork (2026-11-27): pick the command of each field slot in turn with `pick(fieldIndex, n)`, while the command
 * menu of the same turn is open, at most `max` times (default: the battle's field size). A single battle picks once, a
 * triple battle up to three times; slots the game passes over (fainted, a two-turn move) are not asked.
 * @returns How many commands were picked
 */
export async function chooseCommands(
  pick: (fieldIndex: number, n: number) => Promise<unknown>,
  max?: number,
): Promise<number> {
  const battle = globalScene.currentBattle;
  const startTurn = battle?.turn;
  const count = max ?? battle?.getBattlerCount() ?? 1;
  hookPhases();
  let n = 0;
  while (n < count && globalScene.ui.mode === UiMode.COMMAND && globalScene.currentBattle?.turn === startTurn) {
    const slot = commandPhaseSlot();
    if (slot == null) {
      break;
    }
    const since = phaseLogTotal;
    await pick(slot, n);
    n++;
    await settleAfterCommand(slot, since);
  }
  return n;
}

/** Local fork (2026-11-27): wait (up to `ms`) for a command menu */
async function waitForCommandMenu(ms: number): Promise<void> {
  const start = performance.now();
  while (performance.now() - start < ms) {
    if (globalScene.ui.mode === UiMode.COMMAND && commandPhaseSlot() != null) {
      await sleep(100);
      return;
    }
    await sleep(50);
  }
}

/**
 * Local fork (2026-11-27): go to field slot `n`'s command menu in this turn: back (B in the command menu returns to the
 * slot before) or on (the slots before pick their first move with its default target)
 */
export async function commandSlot(n: number): Promise<string> {
  const battle = globalScene.currentBattle;
  const count = battle?.getBattlerCount() ?? 1;
  if (!battle || !Number.isInteger(n) || n < 0 || n >= count) {
    throw new Error(`slot ${n}: this battle has field slots 0-${count - 1}`);
  }
  if (!globalScene.getPlayerField()[n]?.isActive(true)) {
    throw new Error(`P${n + 1} is not on the field, so it has no command menu`);
  }
  const steps: string[] = [];
  await backToCommandMenu();
  for (let guard = 0; guard < 12; guard++) {
    const slot = commandPhaseSlot();
    if (slot == null || globalScene.ui.mode !== UiMode.COMMAND) {
      throw new Error(`not in a command menu (mode ${modeName()}, phase ${phaseName()})`);
    }
    if (slot === n) {
      return `slot ${n}: P${n + 1}'s command menu${steps.length > 0 ? ` (${steps.join(", ")})` : ""}`;
    }
    if (slot > n) {
      globalScene.ui.getHandler().processInput(Button.CANCEL);
      steps.push(`back from P${slot + 1}`);
    } else {
      await deps.useMove(0);
      steps.push(`P${slot + 1} move 0`);
    }
    await waitForCommandMenu(2000);
  }
  throw new Error(`could not reach P${n + 1}'s command menu (now ${modeName()} / ${phaseName()})`);
}

/**
 * Local fork (2026-11-27), QA fix: from a later slot's command menu back to the turn's first one (B in a command menu
 * goes back to the slot before; it stops where B does nothing, e.g. the first slot or one after a fainted slot)
 * @returns "back to P1 from P3", or "" when the open menu is already the first
 */
async function backToFirstCommandSlot(): Promise<string> {
  const from = commandPhaseSlot();
  let slot = from;
  for (let guard = 0; guard < 4 && slot != null && slot > 0 && globalScene.ui.mode === UiMode.COMMAND; guard++) {
    // (the phase's own answer to "is there a slot before?", when it has one; a private method read by the tool)
    const phase: any = globalScene.phaseManager.getCurrentPhase();
    if (typeof phase?.getPreviousCommandIndex === "function" && phase.getPreviousCommandIndex() == null) {
      break;
    }
    globalScene.ui.getHandler().processInput(Button.CANCEL);
    const start = performance.now();
    while (performance.now() - start < 1500 && commandPhaseSlot() === slot) {
      await sleep(50);
    }
    await waitForCommandMenu(1500);
    const now = commandPhaseSlot();
    if (now == null || now >= slot) {
      break;
    }
    slot = now;
  }
  return from != null && slot != null && slot < from ? `back to P${slot + 1} from P${from + 1}` : "";
}

/**
 * Local fork (2026-11-27): `openMenu`, with "PARTY:N" (N = 0-2) opening the party screen from field slot N's command
 * menu (`commandSlot` first), the screen a triple battle's third slot sees when it switches
 */
export async function openWindow(name: string, arg?: number | string): Promise<string> {
  const m = /^(?:PARTY|POKEMON):([0-2])$/i.exec(String(name).trim());
  if (m) {
    const where = await commandSlot(Number(m[1]));
    return `${where}; ${await openMenu("PARTY")}`;
  }
  return openMenu(name, arg);
}

/**
 * Local fork (2026-11-27): one turn's commands, one word per field slot in order ("M", "M@T", "sw:N"; parseTurnWord),
 * from the turn's first command menu (`backToFirstCommandSlot`), then on to the next decision and `look()`. e.g. `turn("0@4 1 sw:3")`: P1 uses move 0 on ENEMY_2, P2 move 1 at its
 * default target, P3 switches to party member 3.
 */
export async function turn(words: string | readonly string[], style = "normal"): Promise<string> {
  const list: { word: string; cmd: TurnWord }[] = (typeof words === "string" ? words.split(/[\s,]+/) : [...words])
    .filter(Boolean)
    .map(word => ({ word, cmd: parseTurnWord(word) }));
  if (list.length === 0) {
    throw new Error("give one word per field slot: M, M@T (T a battler index 0-5 or e1-e3 / p1-p3), sw:N");
  }
  if (!globalScene.currentBattle) {
    throw new Error("no battle");
  }
  await backToCommandMenu();
  if (globalScene.ui.mode !== UiMode.COMMAND) {
    throw new Error(`not in the command menu (mode ${modeName()}, phase ${phaseName()})`);
  }
  const lines: string[] = [];
  // Local fork (2026-11-27), QA fix: the words start at the turn's first command menu (B goes back a slot, undoing
  // the commands already picked), not at the slot whose menu happens to be open
  const back = await backToFirstCommandSlot();
  if (back) {
    lines.push(back);
  }
  let i = 0;
  const picked = await chooseCommands(async slot => {
    const { word, cmd } = list[i++];
    const out = cmd.kind === "move" ? await deps.useMove(cmd.move, cmd.target, style) : await deps.switchTo(cmd.party);
    lines.push(`P${slot + 1} ${word}: ${out}`);
  }, list.length);
  if (picked < list.length) {
    lines.push(`(${list.length - picked} word(s) not used: the turn went on after ${picked})`);
  }
  const r = await advanceCore("input", 80, 60_000);
  return `${lines.join("\n")}\n${advanceLine(r)}\n${look()}`;
}

/** Local fork (2026-11-27): pick option `n` of the open Mystery Encounter (once its first second of blocked input ends) */
async function chooseEncounterOption(n: number): Promise<string> {
  const ui = globalScene.ui;
  if (ui.mode !== UiMode.MYSTERY_ENCOUNTER) {
    throw new Error(`meOption: no encounter window is open (mode ${modeName()})`);
  }
  const h: any = ui.getHandler();
  for (let t = 0; t < 40 && h.blockInput; t++) {
    await sleep(100);
  }
  h.setCursor(n);
  if (!h.processInput(Button.ACTION)) {
    throw new Error(`meOption: option ${n} could not be picked (disabled, or no such option)`);
  }
  await sleep(200);
  return `option ${n} picked -> ${modeName()}`;
}

// #endregion commands per field slot

// #region scenario

const PENDING_KEY = "devBridge.pendingScenario";
/** How old a stored scenario may be when the reloaded page finds it */
const PENDING_MAX_AGE_MS = 5 * 60_000;

interface ScenarioState {
  done: boolean;
  text?: string;
  error?: string;
}

const scenarioStates = new Map<string, ScenarioState>();

function atTitle(): boolean {
  return phaseName() === "TitlePhase" && globalScene?.ui?.mode === UiMode.TITLE;
}

async function waitForTitle(timeoutMs: number): Promise<void> {
  const start = performance.now();
  while (!atTitle()) {
    if (performance.now() - start > timeoutMs) {
      throw new Error(`the title did not come within ${seconds(timeoutMs)} (now ${modeName()} / ${phaseName()})`);
    }
    await sleep(100);
  }
  await sleep(300);
}

/** Map a scenario starter to what `startRun` takes, with the form key turned into its index */
function starterForRun(s: ScenarioSpec["starters"][number]): Record<string, unknown> {
  const speciesId = resolveSpecies(s.species);
  return {
    species: speciesId,
    ...(s.form == null ? {} : { form: resolveFormIndex(speciesId, s.form) }),
    ...(s.moves ? { moves: [...s.moves] } : {}),
    ...(s.ability == null ? {} : { ability: s.ability }),
    ...(s.passive == null ? {} : { passive: s.passive }),
    ...(s.custom ? { custom: [...s.custom] } : {}),
    ...(s.nature == null ? {} : { nature: s.nature }),
    ...(s.shiny == null ? {} : { shiny: s.shiny }),
    ...(s.nickname == null ? {} : { nickname: s.nickname }),
  };
}

/** Run a checked scenario from the title screen; the result is a summary line and `look()` */
/**
 * Local fork (2026-11-27): a scenario challenge's id, checked against the game's challenges
 * @throws For a name or id the game has no challenge for
 */
function resolveChallengeId(id: string | number): number {
  const value = challengeIdOf(id);
  if (value == null || !allChallenges.some(c => c.id === value)) {
    throw new Error(`unknown challenge ${id} (${allChallenges.map(c => c.id).join(", ")})`);
  }
  return value;
}

/** Local fork (2026-11-27): the scenario's enemy slots with species ids, or null without `enemies` */
function slotEnemiesOf(spec: ScenarioSpec): (SlotEnemy | null)[] | null {
  if (!spec.enemies?.length) {
    return null;
  }
  return spec.enemies.map(e =>
    e == null
      ? null
      : {
          ...(e.species == null ? {} : { species: resolveSpecies(e.species) }),
          ...(e.level == null ? {} : { level: e.level }),
          ...(e.boss == null ? {} : { boss: e.boss }),
        },
  );
}

/**
 * Local fork (2026-11-27): once the first battle is up, each enemy field slot's own moves (`enemies[i].moves`, the
 * others then get `enemy.moves`, since setting moves clears the moveset override) and held items
 */
async function applyEnemySlotExtras(spec: ScenarioSpec, lines: string[]): Promise<void> {
  if (!spec.enemies?.length || !globalScene.currentBattle) {
    return;
  }
  const field = globalScene.getEnemyField().filter(p => p?.isOnField());
  const anyMoves = spec.enemies.some(e => e?.moves?.length);
  for (const p of field) {
    const fieldIndex = p.getFieldIndex();
    const label = `enemy${fieldIndex + 1}`;
    const own = spec.enemies[fieldIndex];
    const moves = own?.moves ?? spec.enemy?.moves;
    if (anyMoves && moves?.length) {
      lines.push(await setMoves(label, moves));
    }
    for (const item of own?.items ?? []) {
      lines.push(await giveItem(label, item));
    }
  }
}

async function runAtTitle(spec: ScenarioSpec, note: string): Promise<string> {
  const start = performance.now();
  const lines: string[] = [];
  const reset = spec.keepOverrides ? 0 : resetOverrides();
  forgetStatsKey();
  // Settings: tutorials off unless asked for, then what the spec says
  const settingsPatch = { tutorials: false, ...spec.settings };
  const settingsNow = applySettings(settingsPatch, () => deps.skipTutorials());
  // Overrides, with the enemy's form key turned into its index
  const patch = scenarioOverrides(spec);
  if (spec.enemy?.form != null) {
    if (spec.enemy.species == null) {
      throw new Error("enemy.form needs enemy.species");
    }
    const enemyId = resolveSpecies(spec.enemy.species);
    patch.ENEMY_FORM_OVERRIDES = {
      ...(patch.ENEMY_FORM_OVERRIDES as object),
      [enemyId]: resolveFormIndex(enemyId, spec.enemy.form),
    };
  }
  // Local fork (2026-11-27): the enemy slots' forms (by species, like the enemy's)
  for (const e of spec.enemies ?? []) {
    if (e?.species != null && e.form != null) {
      const enemyId = resolveSpecies(e.species);
      patch.ENEMY_FORM_OVERRIDES = {
        ...(patch.ENEMY_FORM_OVERRIDES as object),
        [enemyId]: resolveFormIndex(enemyId, e.form),
      };
    }
  }
  deps.override(patch);
  // Local fork (2026-11-27): the enemy party members per index while this scenario's overrides hold
  slotEnemies = slotEnemiesOf(spec);
  if (slotEnemies) {
    hookEnemySlots();
  }
  deps.encounter(spec.encounter ?? null);
  // Local fork (2026-11-27): the challenges (format double / triple: the Double / Triple Battle challenge)
  const challenges = (spec.challenges ?? []).map(c => ({
    id: resolveChallengeId(c.id),
    value: c.value,
    ...(c.severity == null ? {} : { severity: c.severity }),
  }));
  const run = deps.startRun({
    mode: spec.mode,
    starters: spec.starters.map(starterForRun),
    ...(challenges.length > 0 ? { challenges } : {}),
  });
  lines.push(`start: ${run}`);
  // Each starter's own level and held items, given now (the party exists already) like the item overrides are
  for (const [i, s] of spec.starters.entries()) {
    if (s.level != null) {
      await setLevel(i, s.level);
    }
    for (const item of s.items ?? []) {
      lines.push(await giveItem(i, item));
    }
  }
  const stopAt = spec.stopAt ?? "input";
  // The first battle loads its sprites and move animations first: a longer quiet spell is still not stuck
  let r = await advanceCore(stopAt, 80, 120_000, 40_000);
  lines.push(advanceLine(r));
  // Local fork (2026-11-27): an encounter option, then on to the next decision (the encounter's battle)
  if (spec.meOption != null) {
    lines.push(`meOption: ${await chooseEncounterOption(spec.meOption)}`);
    r = await advanceCore("input", 80, 120_000, 40_000);
    lines.push(advanceLine(r));
  }
  // The enemy's held items, once it exists
  if (spec.enemy?.items?.length) {
    const enemies = globalScene.currentBattle ? globalScene.getEnemyField().filter(p => p?.isOnField()) : [];
    if (enemies.length === 0) {
      lines.push("(no enemy on the field: enemy.items not given)");
    }
    for (const p of enemies) {
      for (const item of spec.enemy.items) {
        // Local fork (2026-11-27): by field slot (enemy3 in a triple battle; it was enemy / enemy2 by list position)
        lines.push(await giveItem(`enemy${p.getFieldIndex() + 1}`, item));
      }
    }
  }
  await applyEnemySlotExtras(spec, lines);
  for (let t = 0; t < (spec.turns ?? 0); t++) {
    // Local fork (2026-11-27): each field slot's first move (three in a triple battle; it was two tries)
    await chooseCommands(() => deps.useMove(0));
    r = await advanceCore("input", 80, 60_000);
    lines.push(`turn ${t + 1}: ${advanceLine(r)}`);
  }
  if (spec.eggs) {
    lines.push(addEggs(spec.eggs, {}, resolveSpecies));
  }
  if (spec.open) {
    // Local fork (2026-11-27): openWindow, so "PARTY:2" opens it from the third slot's command menu
    lines.push(`open: ${await openWindow(spec.open)}`);
  }
  if (spec.js) {
    const out = await deps.evalCommand(spec.js);
    lines.push(`js: ${typeof out === "string" ? out : JSON.stringify(out)}`);
  }
  const head = `scenario ready in ${seconds(performance.now() - start)}${note} · overrides reset ${reset} · ${settingsNow}`;
  deps.log(`[S] ${head}`);
  return `${head}\n${lines.join("\n")}\n${look()}`;
}

/**
 * From any state to a ready battle or encounter: back to the title (a page reload unless already there, or with
 * `restart: "soft"` the game's own reset), overrides reset to the page's, settings, an optional forced encounter, the
 * run started with the starters (form key or index, moves, level, held items ...), then messages and "switch?" passed
 * until the first decision (or `stopAt`); then `turns`, `eggs`, `open`, `js`. Returns the summary and `look()`;
 * when the page has to reload, `{ reloading: true, token }` instead: `scenarioResult(token)` on the new page gives
 * the result (the CLI waits for it).
 */
/**
 * Check every name in a scenario (species, forms, moves, natures, items, the encounter, the overrides' values)
 * without changing anything. Review fix (2026-11-21): only species and forms were checked before the reload, so a
 * mistyped move or biome cost a reload and failed on the new page.
 */
export function checkScenarioNames(spec: ScenarioSpec): void {
  for (const s of spec.starters) {
    resolveFormIndex(resolveSpecies(s.species), s.form);
    s.moves?.forEach(m => resolveMove(m));
    s.custom?.forEach(c => resolveSpecies(c));
    if (s.nature != null) {
      resolveNature(s.nature);
    }
    s.items?.forEach(checkItemSpec);
  }
  if (spec.enemy?.form != null && spec.enemy.species == null) {
    throw new Error("enemy.form needs enemy.species");
  }
  if (spec.enemy?.species != null) {
    resolveFormIndex(resolveSpecies(spec.enemy.species), spec.enemy.form);
  }
  spec.enemy?.items?.forEach(checkItemSpec);
  // Local fork (2026-11-27): the enemy slots, the challenges (the trainer goes with the overrides below)
  for (const e of spec.enemies ?? []) {
    if (e?.species != null) {
      resolveFormIndex(resolveSpecies(e.species), e.form);
    }
    e?.moves?.forEach(m => resolveMove(m));
    e?.items?.forEach(checkItemSpec);
  }
  for (const c of spec.challenges ?? []) {
    resolveChallengeId(c.id);
  }
  if (spec.encounter != null) {
    deps.resolveEncounter(spec.encounter);
  }
  // The enemy's moves, ability, nature, the biome, weather ... as `override()` reads them
  deps.resolveOverrides(scenarioOverrides(spec));
}

export async function scenario(
  raw: unknown,
  opts: { detach?: boolean } = {},
): Promise<string | { reloading: true; token: string } | { started: true; token: string }> {
  const spec = normalizeScenarioSpec(raw);
  // Names are checked before anything changes, so a typo costs no reload
  checkScenarioNames(spec);
  // Local fork (2026-11-27): detached, the scenario survives page reloads (the dev server reloads the page whenever a
  // source file is saved): it stays stored until it finishes, a reloaded page runs it again, and the CLI collects the
  // result with `scenarioResult(token)`
  if (opts.detach) {
    const token = Math.random().toString(36).slice(2, 10);
    const atTitleNow = atTitle();
    storePending({ token, spec, at: Date.now(), tries: atTitleNow ? 1 : 0 });
    if (atTitleNow) {
      runTracked(token, spec, "");
      return { started: true, token };
    }
    deps.log(`[S] scenario ${token}: reloading the page, then it runs at the title`);
    setTimeout(() => window.location.reload(), 150);
    return { reloading: true, token };
  }
  if (!atTitle()) {
    if (spec.restart === "soft") {
      resetOverrides();
      globalScene.reset(true);
      try {
        await waitForTitle(25_000);
        return await runAtTitle(spec, " (soft restart)");
      } catch (err) {
        deps.log(
          `[E] soft restart did not reach the title (${err instanceof Error ? err.message : String(err)}); reloading`,
        );
      }
    }
    const token = Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ token, spec, at: Date.now() }));
    deps.log(`[S] scenario ${token}: reloading the page, then it runs at the title`);
    setTimeout(() => window.location.reload(), 150);
    return { reloading: true, token };
  }
  return runAtTitle(spec, "");
}

/** A scenario stored across a page reload */
interface PendingScenario {
  token: string;
  spec: ScenarioSpec;
  at: number;
  /**
   * Local fork (2026-11-27): how many pages have started it; a detached scenario stays stored until it finishes, so a
   * page reloaded in the middle (by the dev server, when a source file is saved) runs it again, up to
   * {@linkcode PENDING_MAX_TRIES} times. A scenario stored before a reload it asked for itself starts at 0.
   */
  tries?: number;
  /** Local fork (2026-11-27): kept until the scenario finishes (detached), or taken at once (as before) */
  keep?: boolean;
}

/** Local fork (2026-11-27): the most pages one detached scenario is started on */
const PENDING_MAX_TRIES = 6;
/** Local fork (2026-11-27): where a finished detached scenario leaves its result for a page that reloaded meanwhile */
const RESULT_KEY = "devBridge.scenarioResult";

function storePending(record: Omit<PendingScenario, "keep">): void {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ ...record, keep: true }));
  } catch {
    // Without storage it still runs on this page
  }
}

function readStored<T>(key: string): T | null {
  try {
    const text = sessionStorage.getItem(key);
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}

/**
 * Local fork (2026-11-27): run a scenario on this page and keep its state for `scenarioResult`; when it finishes, the
 * stored record is removed and the result left in sessionStorage too (a reload right after does not lose it)
 */
function runTracked(token: string, spec: ScenarioSpec, note: string): void {
  const state: ScenarioState = { done: false };
  scenarioStates.set(token, state);
  (async () => {
    try {
      await waitForTitle(180_000);
      state.text = await runAtTitle(spec, note);
    } catch (err) {
      state.error = err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err);
      deps.log(`[E] scenario ${token}: ${state.error.split("\n")[0]}`);
    } finally {
      state.done = true;
      try {
        if (readStored<PendingScenario>(PENDING_KEY)?.token === token) {
          sessionStorage.removeItem(PENDING_KEY);
        }
        sessionStorage.setItem(RESULT_KEY, JSON.stringify({ token, text: state.text, error: state.error }));
      } catch {
        // The result stays in this page's memory
      }
    }
  })();
}

/**
 * On a fresh page: run the scenario a reload was made for, if any (called once when the bridge starts).
 * Local fork (2026-11-27): a detached scenario (`scenario(spec, {detach: true})`, what bridge.sh uses) is run again on
 * a page that reloaded while it ran, up to {@linkcode PENDING_MAX_TRIES} pages.
 */
export function resumePendingScenario(): void {
  const stored = readStored<PendingScenario>(PENDING_KEY);
  if (!stored) {
    return;
  }
  const { token, spec, at, keep } = stored;
  const tries = (stored.tries ?? 0) + 1;
  const drop = () => {
    try {
      sessionStorage.removeItem(PENDING_KEY);
    } catch {
      // nothing to drop
    }
  };
  if (!keep) {
    drop();
  }
  if (Date.now() - at > PENDING_MAX_AGE_MS) {
    drop();
    deps.log(`[S] scenario ${token} is too old; not run`);
    return;
  }
  if (keep && tries > PENDING_MAX_TRIES) {
    drop();
    const error = `scenario ${token}: the page reloaded ${tries - 1} times while it ran (the dev server reloads it whenever a source file is saved); not run again`;
    scenarioStates.set(token, { done: true, error });
    deps.log(`[E] ${error}`);
    return;
  }
  if (keep) {
    storePending({ token, spec, at, tries });
  }
  runTracked(token, spec, tries > 1 ? ` (page ${tries}: it reloaded while the scenario ran)` : " (after a reload)");
}

/**
 * The result of the scenario that reloaded the page; waits for it.
 * Local fork (2026-11-27): also a detached scenario's, from this page's memory or, when it finished on a page that has
 * since reloaded, from sessionStorage.
 */
export async function scenarioResult(token: string, timeoutMs = 170_000): Promise<string> {
  const state =
    scenarioStates.get(token)
    ?? (() => {
      const saved = readStored<{ token: string; text?: string; error?: string }>(RESULT_KEY);
      return saved?.token === token ? { done: true, text: saved.text, error: saved.error } : undefined;
    })();
  if (!state) {
    throw new Error(`no scenario ${token} on this page (still the old page?)`);
  }
  const start = performance.now();
  while (!state.done) {
    if (performance.now() - start > timeoutMs) {
      throw new Error(
        `scenario ${token} still running after ${seconds(timeoutMs)} (now ${modeName()} / ${phaseName()})`,
      );
    }
    await sleep(100);
  }
  if (state.error) {
    throw new Error(state.error);
  }
  return state.text ?? "";
}

/** Scenarios this page is running after a reload */
export function pendingScenarios(): string[] {
  return [...scenarioStates.entries()].filter(([, s]) => !s.done).map(([t]) => t);
}

// #endregion scenario
