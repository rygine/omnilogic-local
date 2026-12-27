import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as hapNodeJs from "@homebridge/hap-nodejs";

import type { Attach } from "@/accessories/attach";
import { Readings } from "@/persist";
import type { ControllerSession } from "@/session";

// hap-nodejs in memory, no bridge runs
export const hap = hapNodeJs as unknown as Attach["hap"];

export const silentLog = {
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
} as unknown as Attach["log"];

export const attachment = (
  service: hapNodeJs.Service,
  session: ControllerSession,
  log: Attach["log"] = silentLog,
  readings: Attach["readings"] = new Readings(
    join(mkdtempSync(join(tmpdir(), "omni-")), "readings.json"),
  ),
): Attach => ({
  hap,
  service,
  session,
  log,
  readings,
});

// a log that keeps its lines
export const recordingLog = () => {
  const lines: string[] = [];
  const push = (m: string) => lines.push(m);
  return {
    lines,
    log: {
      info: push,
      warn: push,
      error: push,
      debug: () => {},
    } as unknown as Attach["log"],
  };
};

type Kind = hapNodeJs.WithUUID<new () => hapNodeJs.Characteristic>;

// how long a slider rests before its value is sent
const SETTLED_MS = 1000;

// a HomeKit set, its slider settled, then one tick for a deferred update to land
export const set = async (
  service: hapNodeJs.Service,
  characteristic: Kind,
  value: hapNodeJs.CharacteristicValue,
) => {
  const real = !vi.isFakeTimers();
  if (real) {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  }
  try {
    const sent = service
      .getCharacteristic(characteristic)
      .handleSetRequest(value);
    // handled below, once the wait has passed
    sent.catch(() => {});
    await vi.advanceTimersByTimeAsync(SETTLED_MS);
    await sent;
  } finally {
    if (real) {
      vi.useRealTimers();
    }
  }
  await new Promise((r) => setImmediate(r));
};

// a slider dragged under fake timers, each set made 400 ms after the last one is answered
export const drag = async (
  service: hapNodeJs.Service,
  characteristic: Kind,
  values: number[],
) => {
  const slider = service.getCharacteristic(characteristic);
  const client = (async () => {
    for (const value of values) {
      await slider.handleSetRequest(value);
      await new Promise((r) => setTimeout(r, 400));
    }
  })();
  // long enough even when each set is answered only after its command
  await vi.advanceTimersByTimeAsync(values.length * (SETTLED_MS + 400));
  await client;
};

export const read = (service: hapNodeJs.Service, characteristic: Kind) =>
  service.getCharacteristic(characteristic).value;
