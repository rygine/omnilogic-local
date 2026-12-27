import {
  ColorLogicPowerState,
  type BodyOfWater,
  type Heater,
  type Pump,
} from "@rygine/omnilogic-local-sdk";
import type { CharacteristicValue, HAP, Logging, Service } from "homebridge";

import {
  defaultSpeedFor,
  presetsFor,
  type Presets,
  type Range,
  type SpeedType,
} from "@/helpers";
import type { AutoOff, Readings } from "@/persist";
import type { ControllerSession } from "@/session";

export type Attach = {
  hap: HAP;
  service: Service;
  session: ControllerSession;
  log: Logging;
  readings: Pick<Readings, "keep">;
};

export type Handle = {
  // pushes the controller's current values to HomeKit
  update: () => void;
};

// the accessory's name as HomeKit shows it
export const label = (a: Attach): string => {
  const name = a.service.getCharacteristic(a.hap.Characteristic.Name).value;
  return typeof name === "string" ? name : "";
};

// the error and every cause under it
const errorText = (error: unknown): string =>
  error instanceof Error && error.cause !== undefined
    ? `${String(error)} (${errorText(error.cause)})`
    : String(error);

export const fail = (a: Attach, error: unknown, what = ""): never => {
  a.log.warn(
    `${[label(a), what].filter(Boolean).join(" ")} failed, the tile reverts: ${errorText(error)}`,
  );
  throw new a.hap.HapStatusError(a.hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE);
};

// a handler that logs its errors and reverts the tile
export const guard =
  <V = CharacteristicValue, R = void>(
    a: Attach,
    handler: (value: V) => Promise<R>,
  ) =>
  async (value: V): Promise<R> => {
    try {
      return await handler(value);
    } catch (e) {
      if (e instanceof a.hap.HapStatusError) {
        throw e;
      }
      return fail(a, e);
    }
  };

// logs a change from HomeKit that the controller acknowledged
export const logSent = (a: Attach, what: string): void => {
  a.log.info(`${label(a)}: ${what}`);
};

// "1 minute", "5 minutes"
export const minutes = (n: number): string =>
  `${n} minute${n === 1 ? "" : "s"}`;

// " for 5 minutes" at the end of a log line, empty without a turn-off time
export const forMinutes = (n: number | undefined): string =>
  n === undefined ? "" : ` for ${minutes(n)}`;

export const lightOf = (a: Attach, lightId: number) => {
  const { backyard } = a.session.omni;
  const light = [
    ...backyard.lights,
    ...backyard.bodies.flatMap((b) => b.lights),
  ].find((l) => l.equipmentId === lightId);
  if (light === undefined) {
    throw new Error(`no light ${lightId}`);
  }
  return light;
};

export const relayOf = (a: Attach, relayId: number) => {
  const { backyard } = a.session.omni;
  const relay = [
    ...backyard.relays,
    ...backyard.bodies.flatMap((b) => b.relays),
  ].find((r) => r.equipmentId === relayId);
  if (relay === undefined) {
    throw new Error(`no relay ${relayId}`);
  }
  return relay;
};

// an auxiliary pump
export const pumpOf = (a: Attach, pumpId: number) => {
  const pump = a.session.omni.backyard.bodies
    .flatMap((b) => b.pumps)
    .find((p) => p.equipmentId === pumpId);
  if (pump === undefined) {
    throw new Error(`no pump ${pumpId}`);
  }
  return pump;
};

export const lightChanging = (a: Attach, lightId: number) => {
  const state = lightOf(a, lightId).state?.lightState;
  return (
    state !== undefined &&
    state !== ColorLogicPowerState.OFF &&
    state !== ColorLogicPowerState.ACTIVE
  );
};

// sends to a light, refused while it is changing
export const lightSender = (a: Attach, lightId: number) => {
  let sentSinceRead = false;
  return {
    send: async (command: () => Promise<unknown>, what: string) => {
      await a.session
        .write(async () => {
          if (sentSinceRead || lightChanging(a, lightId)) {
            throw new Error(`${what}: the light is still changing`);
          }
          await command();
          sentSinceRead = true;
        })
        .catch((e: unknown) => fail(a, e, what));
    },
    read: () => {
      sentSinceRead = false;
    },
  };
};

export const deviceOf = <K extends "filter" | "heater" | "chlorinator">(
  a: Attach,
  bodyId: number,
  kind: K,
): NonNullable<BodyOfWater[K]> => {
  const device = a.session.omni.backyard.body(bodyId)?.[kind];
  if (device === undefined) {
    throw new Error(`no ${kind} on body ${bodyId}`);
  }
  return device;
};

export const speedSettings = (
  pump: Pump,
): {
  speedType: SpeedType;
  range: Range;
  presets?: Presets;
  defaultSpeed: number;
} => {
  const presets = presetsFor(pump.speedType, pump.presets);
  return {
    speedType: pump.speedType,
    range: { min: pump.minSpeed, max: pump.maxSpeed },
    presets,
    defaultSpeed: defaultSpeedFor(pump.speedType, presets, pump.maxSpeed),
  };
};

// the body's water temperature, or the pool reading for a spa that shares the pool pump and has none
export const waterTemp = (a: Attach, bodyId: number): number | undefined => {
  const { backyard, config } = a.session.omni;
  const own = backyard.body(bodyId)?.waterTemp;
  const body = config.backyard.bodiesOfWater.find((b) => b.systemId === bodyId);
  const borrows =
    body?.sharedType === "BOW_SHARED_EQUIPMENT" && body.type !== "BOW_POOL";
  if (own !== undefined || !borrows) {
    return own;
  }
  return backyard.bodies
    .filter((b) => b.type === "BOW_POOL")
    .map((b) => b.waterTemp)
    .find((t) => t !== undefined);
};

export const tempToShow = (
  liveTemp: number | undefined,
  lastTemp: number | undefined,
  pumpOffTempReading?: string,
): number | undefined =>
  liveTemp ?? (pumpOffTempReading === "zero" ? 0 : lastTemp);

// the on state and level HomeKit asks for
export type OnAndLevel = { on?: boolean; percent?: number };

export const turnsOff = ({ on, percent }: OnAndLevel): boolean =>
  on === false || (percent === 0 && on !== true);

// shows a sent command's values on the tile
export type ShowSent = () => void;

// how long a slider rests before its value is sent
const SLIDER_REST_MS = 1000;

// sends one slider drag as one command, a tap to off at once
export const coalesce = <P extends { on?: boolean }>(
  a: Attach,
  apply: (part: P) => Promise<ShowSent | void>,
  onWaitMs = SLIDER_REST_MS,
) => {
  const send = guard(a, apply);
  // the values HomeKit sets together
  let write: P | null = null;
  let pendingPart: P | null = null;
  let waitingCallers: { resolve: () => void; reject: (e: unknown) => void }[] =
    [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  // resolves once the last command is sent
  let lastSend = Promise.resolve();
  let unsentCount = 0;

  // moves the tile, unless HomeKit has set a value the controller does not have yet
  const show = (update: () => void) => {
    if (pendingPart === null && unsentCount === 0) {
      update();
    }
  };

  const flush = () => {
    const p = pendingPart;
    pendingPart = null;
    if (p === null) {
      return;
    }
    const settlingCallers = waitingCallers;
    waitingCallers = [];
    unsentCount += 1;
    lastSend = lastSend
      .then(() => send(p))
      .finally(() => {
        unsentCount -= 1;
      })
      .then((showSent) => showSent && show(showSent))
      .then(
        () => settlingCallers.forEach((w) => w.resolve()),
        (e: unknown) => settlingCallers.forEach((w) => w.reject(e)),
      );
  };

  const set = (part: P) =>
    new Promise<void>((resolve, reject) => {
      if (write === null) {
        setImmediate(() => {
          write = null;
        });
        // a newer write replaces the ones still waiting
        waitingCallers.forEach((w) => w.resolve());
        waitingCallers = [];
      }
      write = { ...write, ...part };
      const { on, ...levels } = write;
      const hasLevel = Object.keys(levels).length > 0;
      // a new level outranks an earlier on or off
      if (hasLevel) {
        delete pendingPart?.on;
      }
      pendingPart = { ...pendingPart, ...write };
      waitingCallers.push({ resolve, reject });
      if (hasLevel) {
        // the Home app holds a drag's next value until this one is answered
        waitingCallers.forEach((w) => w.resolve());
      }
      clearTimeout(timer);
      timer = setTimeout(
        flush,
        hasLevel ? SLIDER_REST_MS : on === false ? 0 : onWaitMs,
      );
    });

  return { set, show };
};

// a heater's off timer
export const heaterTimer = (
  a: Attach,
  heaterId: number,
  autoOff: AutoOff | undefined,
) => ({
  // true when turning on started the timer
  sending: (on: boolean, enabled: boolean): boolean => {
    const arming = on && (!enabled || a.session.stopping(heaterId));
    a.session.sending(heaterId, on);
    if (arming) {
      autoOff?.(true);
    }
    return arming;
  },
  read: (enabled: boolean) => {
    const current = a.session.seen(heaterId, enabled);
    if (current && !enabled && autoOff?.(false) === true) {
      logSent(a, "timer canceled, the heater is off");
    }
  },
});

export const enableHeater = (a: Attach, heater: Heater, on: boolean) => {
  if (on && a.session.stopping(heater.equipmentId)) {
    throw new Error("turned off before it turned on");
  }
  return heater.setEnabled(on);
};

// counts a starting pump as on
export const startWindow = (a: Attach, bodyId: number) => {
  const primingSeconds = a.session.primingSeconds(
    deviceOf(a, bodyId, "filter").equipmentId,
  );
  let until = 0;
  return {
    primingSeconds,
    started: (primes: boolean) => {
      until =
        Date.now() +
        (primes && primingSeconds > 0 ? (primingSeconds + 30) * 1000 : 60_000);
    },
    stopped: () => {
      until = 0;
    },
    isOn: (reported: boolean) => {
      if (reported) {
        until = 0;
      }
      return reported || Date.now() < until;
    },
  };
};
