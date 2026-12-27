import {
  countdownParams,
  timerParams,
  type Pump,
} from "@rygine/omnilogic-local-sdk";
import type { Characteristic } from "homebridge";

import {
  coalesce,
  deviceOf,
  fail,
  forMinutes,
  guard,
  pumpOf,
  logSent,
  speedSettings,
  startWindow,
  turnsOff,
  type Attach,
  type Handle,
  type OnAndLevel,
  type ShowSent,
} from "@/accessories/attach";
import {
  clampToRange,
  snapToPreset,
  startSpeed,
  type Presets,
  type Range,
} from "@/helpers";

// a slider's percent, snapped to a preset or kept in range, 0 for off
const fitSpeed = (
  mode: "presets" | "percent" | "switch",
  percent: number,
  presets: Presets | undefined,
  range: Range,
): number =>
  percent === 0
    ? 0
    : mode === "presets" && presets !== undefined
      ? snapToPreset(percent, presets)
      : clampToRange(percent, range);

// a fan's speed slider
const speedSlider = (speed: Characteristic, range: Range) => {
  // the Home app's tile slider cannot reach the maximum when the minimum is above 0
  speed.setProps({ minValue: 0, maxValue: range.max, minStep: 1 });
  // the last speed sent or reported, 0 after a stop
  let lastSpeed = Number(speed.value);
  return {
    sent: (percent: number) => {
      lastSpeed = percent;
      if (percent > 0) {
        speed.updateValue(percent);
      }
    },
    // a stopped pump keeps its last speed, or shows its next start's speed
    show: (current: number, startAt: number) => {
      lastSpeed = current || lastSpeed;
      speed.updateValue(clampToRange(lastSpeed || startAt, range));
    },
  };
};

// one command for a fan's power and slider
const fanQueue = (
  a: Attach,
  send: (percent: number) => Promise<ShowSent>,
  start: () => Promise<ShowSent | void>,
) =>
  coalesce(a, (part: OnAndLevel) => {
    if (turnsOff(part)) {
      return send(0);
    }
    return part.percent ? send(part.percent) : start();
  });

const lastOrDefaultSpeed = (
  pump: Pump,
  defaultSpeed: number,
  fit = (percent: number) => percent,
): number => (pump.lastSpeed > 0 ? fit(pump.lastSpeed) : defaultSpeed);

export const attachFilter = (
  a: Attach,
  opts: {
    bodyId: number;
    speedMode: "presets" | "percent" | "switch";
    onSpeed?: string;
    onPercent?: number;
  },
): Handle => {
  const { Characteristic } = a.hap;
  const { speedType, range, presets, defaultSpeed } = speedSettings(
    deviceOf(a, opts.bodyId, "filter"),
  );
  const on = a.service.getCharacteristic(Characteristic.On);
  const speed =
    opts.speedMode === "switch"
      ? undefined
      : a.service.getCharacteristic(Characteristic.RotationSpeed);
  const slider = speed && speedSlider(speed, range);

  const targetSpeed = (percent: number) =>
    fitSpeed(opts.speedMode, percent, presets, range);

  const pumpStart = startWindow(a, opts.bodyId);
  const pumpId = deviceOf(a, opts.bodyId, "filter").equipmentId;

  const send = async (percent: number) => {
    const filter = deviceOf(a, opts.bodyId, "filter");
    const starting =
      percent > 0 && (!filter.isRunning || a.session.stopping(pumpId));
    let undo: (() => void) | undefined;
    await a.session
      .write(() => {
        if (a.session.pumpsSettling()) {
          throw new Error("a pump is priming");
        }
        undo = a.session.sending(pumpId, percent > 0);
        return filter.setSpeed(percent);
      })
      .catch((e: unknown) => {
        undo?.();
        fail(a, e, "speed");
      });
    if (starting) {
      pumpStart.started(true);
      if (pumpStart.primingSeconds > 0) {
        a.session.lockPumps(pumpStart.primingSeconds);
      }
    } else if (percent === 0) {
      pumpStart.stopped();
    }
    logSent(a, percent > 0 ? `on at ${percent}%` : "off");
    return () => {
      on.updateValue(percent > 0);
      slider?.sent(percent);
    };
  };

  const chosenSpeed =
    opts.speedMode !== "switch"
      ? undefined
      : speedType === "single"
        ? range.max
        : startSpeed(opts.onSpeed, opts.onPercent, presets);
  const onPercent =
    chosenSpeed === undefined ? undefined : clampToRange(chosenSpeed, range);

  const start = async () => {
    const filter = deviceOf(a, opts.bodyId, "filter");
    if ((filter.isRunning || filter.isPriming) && !a.session.stopping(pumpId)) {
      return undefined;
    }
    return send(
      onPercent ??
        (filter.isRunning
          ? targetSpeed(filter.speed)
          : lastOrDefaultSpeed(filter, defaultSpeed, targetSpeed)),
    );
  };

  const queue = fanQueue(a, send, start);

  on.onSet((value) => queue.set({ on: value === true }));
  speed?.onSet((value) => queue.set({ percent: targetSpeed(Number(value)) }));

  return {
    update: () => {
      const filter = deviceOf(a, opts.bodyId, "filter");
      queue.show(() => {
        on.updateValue(pumpStart.isOn(filter.isRunning || filter.isPriming));
        slider?.show(
          filter.isRunning ? filter.speed : 0,
          lastOrDefaultSpeed(filter, defaultSpeed, targetSpeed),
        );
      });
    },
  };
};

export const attachPump = (a: Attach, opts: { pumpId: number }): Handle => {
  const on = a.service.getCharacteristic(a.hap.Characteristic.On);
  const pump = () => pumpOf(a, opts.pumpId);
  on.onSet(
    guard(a, async (value) => {
      await a.session.write(() =>
        pump().setSpeed(value === true ? pump().lastSpeed || 100 : 0),
      );
      on.updateValue(value === true);
      logSent(a, value === true ? "on" : "off");
    }),
  );
  return { update: () => on.updateValue(pump().isRunning) };
};

export const attachPumpFan = (
  a: Attach,
  opts: { pumpId: number; speedMode: "presets" | "percent" },
): Handle => {
  const { Characteristic } = a.hap;
  const pump = () => pumpOf(a, opts.pumpId);
  const { range, presets, defaultSpeed } = speedSettings(pump());
  const on = a.service.getCharacteristic(Characteristic.On);
  const speed = a.service.getCharacteristic(Characteristic.RotationSpeed);
  const slider = speedSlider(speed, range);

  const targetSpeed = (percent: number) =>
    fitSpeed(opts.speedMode, percent, presets, range);

  const send = async (percent: number) => {
    let undo: (() => void) | undefined;
    await a.session
      .write(() => {
        undo = a.session.sending(opts.pumpId, percent > 0);
        return pump().setSpeed(percent);
      })
      .catch((e: unknown) => {
        undo?.();
        fail(a, e, "speed");
      });
    logSent(a, percent > 0 ? `on at ${percent}%` : "off");
    return () => {
      on.updateValue(percent > 0);
      slider.sent(percent);
    };
  };

  const startAt = () => lastOrDefaultSpeed(pump(), defaultSpeed, targetSpeed);

  const start = async () => {
    const { isRunning, speed: current } = pump();
    if (isRunning && !a.session.stopping(opts.pumpId)) {
      return undefined;
    }
    return send(isRunning ? targetSpeed(current) : startAt());
  };

  const queue = fanQueue(a, send, start);
  on.onSet((value) => queue.set({ on: value === true }));
  speed.onSet((value) => queue.set({ percent: targetSpeed(Number(value)) }));

  return {
    update: () => {
      const { isRunning, speed: current } = pump();
      queue.show(() => {
        on.updateValue(isRunning);
        slider.show(isRunning ? current : 0, startAt());
      });
    },
  };
};

// 0 while the valves are out of spillover
const spilloverSpeed = (a: Attach, bodyId: number): number => {
  const body = a.session.omni.backyard.body(bodyId);
  return body?.spilloverOn === true ? (body.filter?.speed ?? 0) : 0;
};

// the shared pump in the spillover valve position
const spillover = (a: Attach, bodyId: number) => {
  const pumpStart = startWindow(a, bodyId);
  return {
    // a speed, 0 for off
    send: async (percent: number, offAfter?: number) => {
      const starting = percent > 0 && spilloverSpeed(a, bodyId) === 0;
      const priming = percent > 0 && deviceOf(a, bodyId, "filter").speed === 0;
      await a.session
        .write(() => {
          if (a.session.pumpsSettling()) {
            throw new Error("a pump is priming");
          }
          return a.session.omni.command("SetUISpilloverCmd", {
            poolId: bodyId,
            data: percent,
            ...(percent > 0 && offAfter !== undefined
              ? countdownParams(offAfter)
              : timerParams()),
          });
        })
        .catch((e: unknown) => fail(a, e));
      if (starting) {
        pumpStart.started(priming);
      } else if (percent === 0) {
        pumpStart.stopped();
      }
      if (priming && pumpStart.primingSeconds > 0) {
        a.session.lockPumps(pumpStart.primingSeconds);
      }
    },
    isOn: (current: number) => pumpStart.isOn(current > 0),
  };
};

export const attachSpilloverFan = (
  a: Attach,
  opts: { bodyId: number; speedMode: "presets" | "percent"; offAfter?: number },
): Handle => {
  const { Characteristic } = a.hap;
  const { range, presets, defaultSpeed } = speedSettings(
    deviceOf(a, opts.bodyId, "filter"),
  );
  const pump = spillover(a, opts.bodyId);
  const on = a.service.getCharacteristic(Characteristic.On);
  const speed = a.service.getCharacteristic(Characteristic.RotationSpeed);
  const slider = speedSlider(speed, range);

  const targetSpeed = (percent: number) =>
    fitSpeed(opts.speedMode, percent, presets, range);

  const send = async (percent: number) => {
    await pump.send(percent, opts.offAfter);
    logSent(
      a,
      percent > 0 ? `on at ${percent}%${forMinutes(opts.offAfter)}` : "off",
    );
    return () => {
      on.updateValue(percent > 0);
      slider.sent(percent);
    };
  };

  const startAt = () =>
    lastOrDefaultSpeed(
      deviceOf(a, opts.bodyId, "filter"),
      defaultSpeed,
      targetSpeed,
    );

  const queue = fanQueue(a, send, () =>
    send(spilloverSpeed(a, opts.bodyId) || startAt()),
  );
  on.onSet((value) => queue.set({ on: value === true }));
  speed.onSet((value) => queue.set({ percent: targetSpeed(Number(value)) }));

  return {
    update: () => {
      const current = spilloverSpeed(a, opts.bodyId);
      queue.show(() => {
        on.updateValue(pump.isOn(current));
        slider.show(current, startAt());
      });
    },
  };
};

export const attachSpilloverSwitch = (
  a: Attach,
  opts: {
    bodyId: number;
    onSpeed?: string;
    onPercent?: number;
    offAfter?: number;
  },
): Handle => {
  const on = a.service.getCharacteristic(a.hap.Characteristic.On);
  const { speedType, range, presets, defaultSpeed } = speedSettings(
    deviceOf(a, opts.bodyId, "filter"),
  );
  const pump = spillover(a, opts.bodyId);
  const chosenSpeed =
    speedType === "single"
      ? range.max
      : startSpeed(opts.onSpeed, opts.onPercent, presets);

  on.onSet(
    guard(a, async (value) => {
      const percent =
        value === true
          ? clampToRange(
              chosenSpeed ??
                lastOrDefaultSpeed(
                  deviceOf(a, opts.bodyId, "filter"),
                  defaultSpeed,
                ),
              range,
            )
          : 0;
      await pump.send(percent, opts.offAfter);
      on.updateValue(percent > 0);
      logSent(
        a,
        percent > 0 ? `on at ${percent}%${forMinutes(opts.offAfter)}` : "off",
      );
    }),
  );

  return {
    update: () => on.updateValue(pump.isOn(spilloverSpeed(a, opts.bodyId))),
  };
};
