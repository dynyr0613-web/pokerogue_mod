import { globalScene } from "#app/global-scene";
import { settings } from "#app/global-settings-manager";
import { Phase } from "#app/phase";
import { maskPlayerNames, unmaskPlayerNames } from "#utils/player-name-mask";

export class MessagePhase extends Phase {
  public readonly phaseName = "MessagePhase";
  private text: string;
  // TODO: Remove null from signatures
  private readonly callbackDelay?: number | null | undefined;
  private readonly prompt?: boolean | null | undefined;
  private readonly promptDelay?: number | null | undefined;
  private readonly speaker?: string | undefined;

  constructor(
    text: string,
    callbackDelay?: number | null,
    prompt?: boolean | null,
    promptDelay?: number | null,
    speaker?: string,
  ) {
    super();

    this.text = text;
    this.callbackDelay = callbackDelay;
    this.prompt = prompt;
    this.promptDelay = promptDelay;
    this.speaker = speaker;

    if (settings.general.manualMessageClear) {
      this.prompt = true;
    }
  }

  public override start(): void {
    super.start();

    if (this.text.indexOf("$") > -1) {
      // Local fork (2026-11-27): one placeholder per field slot (three in triples), see player-name-mask.ts
      const pokename = globalScene.getPlayerField().map(p => p.getNameToRender());
      this.text = maskPlayerNames(this.text, pokename);
      const pageIndex = this.text.indexOf("$");
      if (pageIndex === -1) {
        this.text = unmaskPlayerNames(this.text, pokename);
      } else {
        // Pokemon names must be re-inserted _after_ the split, otherwise the index will be wrong
        const page0 = unmaskPlayerNames(this.text.slice(0, pageIndex), pokename);
        const page1 = unmaskPlayerNames(this.text.slice(pageIndex + 1), pokename);
        globalScene.phaseManager.unshiftNew(
          "MessagePhase",
          page1,
          this.callbackDelay,
          this.prompt,
          this.promptDelay,
          this.speaker,
        );
        this.text = page0.trim();
      }
    }

    if (this.speaker) {
      globalScene.ui.showDialogue(
        this.text,
        this.speaker,
        null,
        () => this.end(),
        this.callbackDelay || (this.prompt ? 0 : 1500),
        this.promptDelay ?? 0,
      );
    } else {
      globalScene.ui.showText(
        this.text,
        null,
        () => this.end(),
        this.callbackDelay || (this.prompt ? 0 : 1500),
        this.prompt,
        this.promptDelay,
      );
    }
  }
}
