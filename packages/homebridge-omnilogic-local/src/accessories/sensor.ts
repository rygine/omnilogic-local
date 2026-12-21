import {
  tempToShow,
  waterTemp,
  type Attach,
  type Handle,
} from "@/accessories/attach";
import { toCelsius } from "@/helpers";

const attachTemperatureSensor = (
  a: Attach,
  key: string,
  read: () => number | undefined,
  pumpOffTempReading?: string,
): Handle => {
  const { Characteristic } = a.hap;
  const temp = a.service.getCharacteristic(Characteristic.CurrentTemperature);
  // allow readings below freezing
  temp.setProps({ minValue: -40 });
  const active = a.service.getCharacteristic(Characteristic.StatusActive);
  return {
    update: () => {
      const liveTemp = read();
      active.updateValue(liveTemp !== undefined);
      const lastTemp = a.readings.keep(key, liveTemp);
      const shownTemp = tempToShow(liveTemp, lastTemp, pumpOffTempReading);
      if (shownTemp !== undefined) {
        temp.updateValue(toCelsius(shownTemp));
      }
    },
  };
};

export const attachWaterSensor = (
  a: Attach,
  opts: { bodyId: number; pumpOffTempReading?: string },
): Handle =>
  attachTemperatureSensor(
    a,
    `water:${String(opts.bodyId)}`,
    () => waterTemp(a, opts.bodyId),
    opts.pumpOffTempReading,
  );

export const attachAirSensor = (a: Attach): Handle =>
  attachTemperatureSensor(a, "air", () => a.session.omni.backyard.airTemp);
