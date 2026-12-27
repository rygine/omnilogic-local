import {
  type CommandName,
  countdownParams,
  timerParams,
} from "@rygine/omnilogic-local-sdk";

import {
  coalesce,
  forMinutes,
  guard,
  label,
  lightOf,
  lightSender,
  logSent,
  turnsOff,
  type Attach,
  type Handle,
  type OnAndLevel,
} from "@/accessories/attach";
import { colorForShow, showForColor, type HsColor } from "@/colors";

// the wait before an on is sent
const ON_WAIT_MS = 200;

// an OmniDirect light's five steps, and 0 for off
const BRIGHTNESS = { minValue: 0, maxValue: 100, minStep: 20 };

const toBrightness = (percent: number): number =>
  percent === 0 ? 0 : Math.max(20, Math.round(percent / 20) * 20);

export const attachLight = (
  a: Attach,
  opts: { lightId: number; offAfter?: number },
): Handle => {
  const { Characteristic } = a.hap;
  const omni = a.session.omni;
  const light = () => lightOf(a, opts.lightId);
  const shows = () => light().shows;

  const on = a.service.getCharacteristic(Characteristic.On);
  const brightness = light().omniDirect
    ? a.service.getCharacteristic(Characteristic.Brightness)
    : undefined;
  brightness?.setProps(BRIGHTNESS);
  const hue = a.service.getCharacteristic(Characteristic.Hue);
  const saturation = a.service.getCharacteristic(Characteristic.Saturation);
  let lastColor: HsColor = { hue: 0, saturation: 0 };

  const sender = lightSender(a, opts.lightId);
  // resolves once the controller acknowledges, with no re-read
  const send = (
    name: CommandName,
    params: Record<string, number>,
    what: string,
  ) =>
    sender.send(
      () =>
        omni.command(name, {
          poolId: light().poolId,
          equipmentId: opts.lightId,
          ...timerParams(),
          ...params,
        }),
      what,
    );
  // the controller's countdown when this write turns the light on
  const offTimer = (turningOn: boolean) =>
    turningOn && opts.offAfter !== undefined
      ? countdownParams(opts.offAfter)
      : {};

  const apply = async (p: Partial<HsColor> & OnAndLevel) => {
    const colored = p.hue !== undefined || p.saturation !== undefined;
    // a color turns the light on
    if (p.on === false || (!colored && turnsOff(p))) {
      await send("SetUIEquipmentCmd", { isOn: 0 }, "power");
      logSent(a, "off");
      return () => on.updateValue(false);
    }
    // undefined keeps the light's own
    const level = p.percent || undefined;
    const wasOff = !light().isOn;
    const color = {
      hue: p.hue ?? lastColor.hue,
      saturation: p.saturation ?? lastColor.saturation,
    };
    const snapped = colored ? showForColor(color, shows()) : undefined;
    if (snapped !== undefined || level !== undefined) {
      const show = snapped ?? light().state?.currentShow ?? 0;
      await send(
        "SetStandAloneLightShow",
        {
          ...light().showParams(show, { brightness: level }),
          ...offTimer(wasOff),
        },
        level === undefined ? "show" : "brightness",
      );
      const name = shows().find((x) => x.value === show)?.name ?? "";
      if (snapped !== undefined) {
        lastColor = colorForShow(name) ?? color;
      }
      logSent(
        a,
        level === undefined ? `show ${name}` : `show ${name} at ${level}%`,
      );
      return () => {
        on.updateValue(true);
        if (snapped !== undefined) {
          hue.updateValue(lastColor.hue);
          saturation.updateValue(lastColor.saturation);
        }
        if (level !== undefined) {
          brightness?.updateValue(level);
        }
      };
    }
    if (!p.on) {
      return undefined;
    }
    await send("SetUIEquipmentCmd", { isOn: 1, ...offTimer(true) }, "power");
    logSent(a, `on${forMinutes(opts.offAfter)}`);
    return () => on.updateValue(true);
  };

  const queue = coalesce(a, apply, ON_WAIT_MS);
  on.onSet((value) => queue.set({ on: value === true }));
  brightness?.onSet((value) =>
    queue.set({ percent: toBrightness(Number(value)) }),
  );
  hue.onSet((value) => queue.set({ hue: Number(value) }));
  saturation.onSet((value) => queue.set({ saturation: Number(value) }));

  return {
    update: () => {
      sender.read();
      const l = light();
      queue.show(() => {
        on.updateValue(l.isOn);
        lastColor = colorForShow(l.show) ?? lastColor;
        hue.updateValue(lastColor.hue);
        saturation.updateValue(lastColor.saturation);
        // a code outside the light's five steps has no brightness
        const level = l.brightness;
        if (level !== undefined) {
          brightness?.updateValue(level);
        }
      });
    },
  };
};

export const attachLightSwitch = (
  a: Attach,
  opts: {
    lightId: number;
    show: number;
    speed?: string;
    brightness?: number;
    offAfter?: number;
  },
): Handle => {
  const on = a.service.getCharacteristic(a.hap.Characteristic.On);
  const light = () => lightOf(a, opts.lightId);
  const showOptions = () => {
    const chosen = opts.speed !== undefined || opts.brightness !== undefined;
    if (light().omniDirect || !chosen) {
      return { speed: opts.speed, brightness: opts.brightness };
    }
    a.log.warn(
      `${label(a)}: a speed or brightness is set, but the light is not in OmniDirect mode, so the switch sends its show without them`,
    );
    return {};
  };
  const showName = () =>
    light().shows.find((s) => s.value === opts.show)?.name ??
    `show ${opts.show}`;
  const sender = lightSender(a, opts.lightId);
  on.onSet(
    guard(a, async (value) => {
      const ids = () => ({ poolId: light().poolId, equipmentId: opts.lightId });
      await sender.send(
        () =>
          value === true
            ? a.session.omni.command("SetStandAloneLightShow", {
                ...ids(),
                ...timerParams(),
                ...light().showParams(opts.show, showOptions()),
                ...(opts.offAfter === undefined
                  ? {}
                  : countdownParams(opts.offAfter)),
              })
            : a.session.omni.command("SetUIEquipmentCmd", {
                ...ids(),
                isOn: 0,
                ...timerParams(),
              }),
        "power",
      );
      on.updateValue(value === true);
      logSent(
        a,
        value === true
          ? `on with ${showName()}${forMinutes(opts.offAfter)}`
          : "off",
      );
    }),
  );
  return {
    update: () => {
      sender.read();
      on.updateValue(light().isOn);
    },
  };
};

// the light as a Lightbulb held to one show, with a brightness slider
export const attachLightDimmer = (
  a: Attach,
  opts: { lightId: number; show: number; speed?: string; offAfter?: number },
): Handle => {
  const { Characteristic } = a.hap;
  const light = () => lightOf(a, opts.lightId);
  const on = a.service.getCharacteristic(Characteristic.On);
  const brightness = a.service.getCharacteristic(Characteristic.Brightness);
  brightness.setProps(BRIGHTNESS);
  const showName = () =>
    light().shows.find((s) => s.value === opts.show)?.name ??
    `show ${opts.show}`;

  const sender = lightSender(a, opts.lightId);
  const ids = () => ({ poolId: light().poolId, equipmentId: opts.lightId });

  const apply = async (part: OnAndLevel) => {
    if (turnsOff(part)) {
      await sender.send(
        () =>
          a.session.omni.command("SetUIEquipmentCmd", {
            ...ids(),
            isOn: 0,
            ...timerParams(),
          }),
        "power",
      );
      logSent(a, "off");
      return () => on.updateValue(false);
    }
    const level = part.percent || (light().brightness ?? 100);
    const wasOff = !light().isOn;
    await sender.send(
      () =>
        a.session.omni.command("SetStandAloneLightShow", {
          ...ids(),
          ...timerParams(),
          ...light().showParams(opts.show, {
            speed: opts.speed,
            brightness: level,
          }),
          ...(wasOff && opts.offAfter !== undefined
            ? countdownParams(opts.offAfter)
            : {}),
        }),
      part.percent ? "brightness" : "power",
    );
    logSent(
      a,
      `${showName()} at ${level}%${wasOff ? forMinutes(opts.offAfter) : ""}`,
    );
    return () => {
      on.updateValue(true);
      brightness.updateValue(level);
    };
  };
  // a tap turns the light on at once
  const queue = coalesce(a, apply, 0);
  on.onSet((value) => queue.set({ on: value === true }));
  brightness.onSet((value) =>
    queue.set({ percent: toBrightness(Number(value)) }),
  );

  return {
    update: () => {
      sender.read();
      const l = light();
      queue.show(() => {
        on.updateValue(l.isOn);
        const level = l.brightness;
        if (level !== undefined) {
          brightness.updateValue(level);
        }
      });
    },
  };
};
