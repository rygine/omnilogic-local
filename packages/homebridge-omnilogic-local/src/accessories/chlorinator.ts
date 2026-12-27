import {
  coalesce,
  deviceOf,
  fail,
  label,
  logSent,
  turnsOff,
  type Attach,
  type Handle,
  type OnAndLevel,
} from "@/accessories/attach";
import { clampToRange, type Range } from "@/helpers";

const OUTPUT: Range = { min: 1, max: 100 };

export const attachChlorinator = (
  a: Attach,
  opts: { bodyId: number; asSwitch: boolean; onPercent?: number },
): Handle => {
  const { Characteristic } = a.hap;
  const on = a.service.getCharacteristic(Characteristic.On);
  const output = opts.asSwitch
    ? undefined
    : a.service.getCharacteristic(Characteristic.RotationSpeed);
  // 0 turns the chlorinator off
  output?.setProps({ minValue: 0, maxValue: OUTPUT.max, minStep: 1 });
  // the alert and error text the cell last reported
  let lastAlert = "None";
  let lastError = "None";
  const onPercent =
    opts.onPercent === undefined
      ? undefined
      : clampToRange(opts.onPercent, OUTPUT);

  const apply = async (part: OnAndLevel) => {
    const c = deviceOf(a, opts.bodyId, "chlorinator");
    const turningOn = !turnsOff(part);
    const slidPercent = turningOn ? part.percent || undefined : undefined;
    const percent = slidPercent ?? onPercent;
    await a.session
      .write(async () => {
        if (
          turningOn &&
          percent !== undefined &&
          (slidPercent !== undefined || c.state.timedPercent !== percent)
        ) {
          await c.setTimedPercent(percent);
        }
        await c.setEnabled(turningOn);
      })
      .catch((e: unknown) =>
        fail(a, e, slidPercent === undefined ? "" : "output"),
      );
    const onAt = percent === undefined ? "on" : `on at ${percent}%`;
    logSent(a, turningOn ? onAt : "off");
    return () => {
      on.updateValue(turningOn);
      if (slidPercent !== undefined) {
        output?.updateValue(slidPercent);
      }
    };
  };
  // a tap turns the chlorinator on at once
  const queue = coalesce(a, apply, 0);
  on.onSet((value) => queue.set({ on: value === true }));
  output?.onSet((value) => queue.set({ percent: Number(value) }));

  return {
    update: () => {
      const c = deviceOf(a, opts.bodyId, "chlorinator");
      queue.show(() => {
        output?.updateValue(clampToRange(c.state.timedPercent, OUTPUT));
        on.updateValue(c.enabled);
      });
      const alert = c.alert;
      if (alert !== lastAlert) {
        lastAlert = alert;
        a.log.warn(`${label(a)}: alert ${alert}`);
      }
      const error = c.error;
      if (error !== lastError) {
        lastError = error;
        a.log.warn(`${label(a)}: error ${error}`);
      }
    },
  };
};
