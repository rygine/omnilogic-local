import { EventEmitter } from "node:events";

import {
  FirmwareTooOldError,
  type OmniLogic,
} from "@rygine/omnilogic-local-sdk";
import type { Logging } from "homebridge";

import { unsupportedFirmwareMessage } from "@/firmware";

// the delays after a write before each re-read
const SETTLE_MS = [2000, 10000, 30000, 60000];
// the interval between reads while a filter primes
const PRIMING_POLL_MS = 10000;
// the delay after priming ends before a pump takes commands again
const PRIMING_GRACE_MS = 30000;

export class ControllerSession extends EventEmitter<{
  refreshed: [];
  fault: [boolean];
}> {
  omni: OmniLogic;
  faulted = false;
  #pollInterval: number;
  #log: Logging;
  #timer: ReturnType<typeof setInterval> | null = null;
  #settle: ReturnType<typeof setTimeout>[] = [];
  #primingPoll: ReturnType<typeof setTimeout> | null = null;
  #pumpsLockedUntil = Number.NEGATIVE_INFINITY;
  #read = false;
  #firmwareRefused = false;
  #stopped = false;
  #inFlight: Promise<boolean> | null = null;
  // the last on or off sent to each piece of equipment, and the good reads begun since
  #sent = new Map<number, { on: boolean; reads: number }>();

  constructor(
    omni: OmniLogic,
    options: { pollInterval: number; log: Logging },
  ) {
    super();
    this.omni = omni;
    this.#pollInterval = options.pollInterval;
    this.#log = options.log;
  }

  // overlapping reads share the one in flight
  refresh(): Promise<boolean> {
    if (this.#inFlight) {
      return this.#inFlight;
    }
    const run = this.#refreshNow().finally(() => {
      this.#inFlight = null;
    });
    this.#inFlight = run;
    return run;
  }

  async #refreshNow(): Promise<boolean> {
    const sentBefore = [...this.#sent.values()];
    let ok: boolean;
    try {
      await this.omni.refresh();
      for (const last of sentBefore) {
        last.reads += 1;
      }
      this.#read = true;
      if (this.faulted) {
        this.faulted = false;
        this.#log.info(
          this.#firmwareRefused
            ? `controller firmware ${this.omni.mspVersion}`
            : "controller answering again",
        );
        this.#firmwareRefused = false;
        this.emit("fault", false);
      }
      const priming = this.#priming();
      if (priming !== undefined) {
        if (Date.now() >= this.#pumpsLockedUntil) {
          this.lockPumps(this.primingSeconds(priming.equipmentId));
        } else {
          // priming is already under way
          this.lockPumps(0);
        }
      }
      ok = true;
    } catch (error) {
      const firmware = error instanceof FirmwareTooOldError;
      if (!this.faulted || firmware !== this.#firmwareRefused) {
        this.#log.warn(
          error instanceof FirmwareTooOldError
            ? await unsupportedFirmwareMessage(this.omni, error)
            : `controller not answering: ${String(error)}`,
        );
      }
      this.#firmwareRefused = firmware;
      if (!this.faulted) {
        this.faulted = true;
        this.emit("fault", true);
      }
      ok = false;
    }
    this.#clearPrimingPoll();
    if (!this.#stopped && this.#priming() !== undefined) {
      this.#primingPoll = setTimeout(this.#poll, PRIMING_POLL_MS);
    }
    if (ok) {
      this.emit("refreshed");
    }
    return ok;
  }

  // the scheduled read
  #poll = (): void => {
    this.refresh().catch((error: unknown) => {
      this.#log.warn(`a poll failed: ${String(error)}`);
    });
  };

  start(): void {
    this.#stopped = false;
    this.#poll();
    this.#timer = setInterval(this.#poll, this.#pollInterval * 1000);
  }

  stop(): void {
    this.#stopped = true;
    if (this.#timer !== null) {
      clearInterval(this.#timer);
      this.#timer = null;
    }
    this.#clearSettle();
    this.#clearPrimingPoll();
  }

  #priming() {
    return this.#read
      ? this.omni.backyard.bodies.map((b) => b.filter).find((f) => f?.isPriming)
      : undefined;
  }

  #clearPrimingPoll(): void {
    if (this.#primingPoll !== null) {
      clearTimeout(this.#primingPoll);
      this.#primingPoll = null;
    }
  }

  // notes an on or off before its write, returns the undo for a write that failed
  sending(equipmentId: number, on: boolean): () => void {
    const before = this.#sent.get(equipmentId);
    const mine = { on, reads: 0 };
    this.#sent.set(equipmentId, mine);
    return () => {
      if (this.#sent.get(equipmentId) !== mine) {
        return;
      }
      if (before === undefined) {
        this.#sent.delete(equipmentId);
      } else {
        this.#sent.set(equipmentId, before);
      }
    };
  }

  // the last thing sent was an off, and the reads may not show it yet
  stopping(equipmentId: number): boolean {
    const last = this.#sent.get(equipmentId);
    return last?.on === false && last.reads < 2;
  }

  // false for a state read before the last on or off took effect
  seen(equipmentId: number, on: boolean): boolean {
    const last = this.#sent.get(equipmentId);
    if (last === undefined) {
      return true;
    }
    if (last.reads === 0 || last.on !== on) {
      return false;
    }
    this.#sent.delete(equipmentId);
    return true;
  }

  // seconds, 0 when the filter does not prime
  primingSeconds(filterId: number): number {
    const filter = this.omni.config.backyard.bodiesOfWater.find(
      (b) => b.filter?.systemId === filterId,
    )?.filter;
    return filter?.primingEnabled === true ? filter.primingDuration : 0;
  }

  lockPumps(primingSeconds: number): void {
    this.#pumpsLockedUntil = Math.max(
      this.#pumpsLockedUntil,
      Date.now() + primingSeconds * 1000 + PRIMING_GRACE_MS,
    );
  }

  pumpsSettling(): boolean {
    return this.#priming() !== undefined || Date.now() < this.#pumpsLockedUntil;
  }

  #clearSettle(): void {
    for (const timer of this.#settle) {
      clearTimeout(timer);
    }
    this.#settle = [];
  }

  // the reads after a write, shared by writes in quick succession
  async write(fn: () => Promise<unknown>): Promise<void> {
    try {
      await fn();
    } finally {
      // a write that failed may still have been applied
      this.#clearSettle();
      if (!this.#stopped) {
        this.#settle = SETTLE_MS.map((ms) => setTimeout(this.#poll, ms));
      }
    }
  }
}
