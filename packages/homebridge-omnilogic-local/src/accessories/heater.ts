import {
  coalesce,
  deviceOf,
  enableHeater,
  fail,
  forMinutes,
  guard,
  heaterTimer,
  logSent,
  tempToShow,
  waterTemp,
  type Attach,
  type Handle,
} from "@/accessories/attach";
import { clampToRange, fromCelsius, toCelsius } from "@/helpers";
import type { AutoOff } from "@/persist";

export const attachHeaterThermostat = (
  a: Attach,
  opts: {
    bodyId: number;
    pumpOffTempReading?: string;
    autoOff?: AutoOff;
    offAfter?: number;
  },
): Handle => {
  const { Characteristic } = a.hap;
  const omni = a.session.omni;
  const units = () => omni.config.system.units;
  const heater = () => deviceOf(a, opts.bodyId, "heater");
  const timer = heaterTimer(a, heater().equipmentId, opts.autoOff);
  const range = { min: heater().minSetPoint, max: heater().maxSetPoint };

  const target = a.service.getCharacteristic(
    Characteristic.TargetHeatingCoolingState,
  );
  const current = a.service.getCharacteristic(
    Characteristic.CurrentHeatingCoolingState,
  );
  const setPoint = a.service.getCharacteristic(
    Characteristic.TargetTemperature,
  );
  const water = a.service.getCharacteristic(Characteristic.CurrentTemperature);
  const active = a.service.getCharacteristic(Characteristic.StatusActive);
  const displayUnits = a.service.getCharacteristic(
    Characteristic.TemperatureDisplayUnits,
  );

  // the controller's heater mode for each HomeKit target state
  const modes = [
    {
      label: "Heat",
      mode: 0,
      target: Characteristic.TargetHeatingCoolingState.HEAT,
    },
    {
      label: "Cool",
      mode: 1,
      target: Characteristic.TargetHeatingCoolingState.COOL,
    },
    {
      label: "Auto",
      mode: 2,
      target: Characteristic.TargetHeatingCoolingState.AUTO,
    },
  ];
  const cools = heater().appliances[0]?.supportsCooling === true;
  target.setProps({
    validValues: [
      Characteristic.TargetHeatingCoolingState.OFF,
      ...(cools
        ? modes.map((m) => m.target)
        : [Characteristic.TargetHeatingCoolingState.HEAT]),
    ],
  });
  setPoint.setProps({
    minValue: toCelsius(range.min),
    maxValue: toCelsius(range.max),
    minStep: null,
  });
  // allow readings below freezing
  water.setProps({ minValue: -40 });

  // the set point in °F not sent yet
  let waitingSetPoint: number | undefined;
  let unsentSetPoints = 0;
  const sendSetPoint = async () => {
    const degrees = waitingSetPoint;
    if (degrees === undefined) {
      return;
    }
    waitingSetPoint = undefined;
    unsentSetPoints += 1;
    await a.session
      .write(() => heater().setSetPoint(degrees))
      .catch((e: unknown) => fail(a, e, "set point"))
      .finally(() => {
        unsentSetPoints -= 1;
      });
    // a newer set point stays on the tile
    if (waitingSetPoint === undefined) {
      setPoint.updateValue(toCelsius(degrees));
    }
    logSent(a, `set point ${degrees}°F`);
  };

  target.onSet(
    guard(a, async (value) => {
      const h = heater();
      const wanted = modes.find((m) => m.target === Number(value));
      const on = wanted !== undefined;
      const arming = timer.sending(on, h.enabled);
      if (on) {
        // HomeKit may set the mode just before the set point
        await new Promise((resolve) => setImmediate(resolve));
        await sendSetPoint();
      }
      await a.session
        .write(async () => {
          if (cools && wanted !== undefined && h.mode !== wanted.label) {
            await h.setMode(wanted.mode);
          }
          await enableHeater(a, h, on);
        })
        .catch((e: unknown) => fail(a, e, "enable"));
      target.updateValue(value);
      logSent(
        a,
        on
          ? `${wanted.label.toLowerCase()}${arming ? forMinutes(opts.offAfter) : ""}`
          : "off",
      );
    }),
  );
  const setPointQueue = coalesce<{ on?: boolean; celsius: number }>(
    a,
    sendSetPoint,
  );
  setPoint.onSet((value) => {
    const celsius = Number(value);
    waitingSetPoint = clampToRange(fromCelsius(celsius), range);
    return setPointQueue.set({ celsius });
  });

  return {
    update: () => {
      // with no flow there is no reading
      const liveTemp = waterTemp(a, opts.bodyId);
      const lastTemp = a.readings.keep(
        `water:${String(opts.bodyId)}`,
        liveTemp,
      );
      const shownTemp = tempToShow(liveTemp, lastTemp, opts.pumpOffTempReading);
      if (shownTemp !== undefined) {
        water.updateValue(toCelsius(shownTemp));
      }
      displayUnits.updateValue(
        units() === "Standard"
          ? Characteristic.TemperatureDisplayUnits.FAHRENHEIT
          : Characteristic.TemperatureDisplayUnits.CELSIUS,
      );
      const h = heater();
      timer.read(h.enabled);
      active.updateValue(h.enabled);
      const shown = cools ? modes.find((m) => m.label === h.mode) : undefined;
      target.updateValue(
        h.enabled
          ? (shown?.target ?? Characteristic.TargetHeatingCoolingState.HEAT)
          : Characteristic.TargetHeatingCoolingState.OFF,
      );
      const running = h.enabled && h.appliances[0]?.isOn === true;
      const cooling =
        shown?.label === "Cool" ||
        (shown?.label === "Auto" &&
          lastTemp !== undefined &&
          lastTemp > h.setPoint);
      current.updateValue(
        !running
          ? Characteristic.CurrentHeatingCoolingState.OFF
          : cooling
            ? Characteristic.CurrentHeatingCoolingState.COOL
            : Characteristic.CurrentHeatingCoolingState.HEAT,
      );
      if (unsentSetPoints === 0) {
        setPointQueue.show(() => setPoint.updateValue(toCelsius(h.setPoint)));
      }
    },
  };
};

export const attachHeaterSwitch = (
  a: Attach,
  opts: {
    bodyId: number;
    setPoint?: number;
    autoOff?: AutoOff;
    offAfter?: number;
  },
): Handle => {
  const on = a.service.getCharacteristic(a.hap.Characteristic.On);
  const attached = deviceOf(a, opts.bodyId, "heater");
  const timer = heaterTimer(a, attached.equipmentId, opts.autoOff);
  const setPoint =
    opts.setPoint === undefined
      ? undefined
      : clampToRange(opts.setPoint, {
          min: attached.minSetPoint,
          max: attached.maxSetPoint,
        });

  on.onSet(
    guard(a, async (value) => {
      const h = deviceOf(a, opts.bodyId, "heater");
      const turningOn = value === true;
      const arming = timer.sending(turningOn, h.enabled);
      await a.session.write(async () => {
        if (turningOn && setPoint !== undefined) {
          await h.setSetPoint(setPoint);
        }
        await enableHeater(a, h, turningOn);
      });
      on.updateValue(turningOn);
      logSent(
        a,
        turningOn
          ? `on${setPoint === undefined ? "" : ` at ${setPoint}°F`}${arming ? forMinutes(opts.offAfter) : ""}`
          : "off",
      );
    }),
  );
  return {
    update: () => {
      const enabled = deviceOf(a, opts.bodyId, "heater").enabled;
      timer.read(enabled);
      on.updateValue(enabled);
    },
  };
};
