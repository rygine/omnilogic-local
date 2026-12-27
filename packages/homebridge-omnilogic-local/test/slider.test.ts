import { Characteristic, Service } from "@homebridge/hap-nodejs";

import type { Attach, Handle } from "@/accessories/attach";
import { attachChlorinator } from "@/accessories/chlorinator";
import { attachHeaterThermostat } from "@/accessories/heater";
import { attachLight, attachLightDimmer } from "@/accessories/light";
import { attachFilter, attachSpilloverFan } from "@/accessories/pump";

import { omniDirectConfigXml } from "./fixtures";
import { attachment, read } from "./hap";
import { testSession } from "./session";

afterEach(() => vi.useRealTimers());

const { RotationSpeed, Brightness, Hue, TargetTemperature } = Characteristic;

type Slider = {
  service: Service;
  moved: typeof RotationSpeed | typeof Hue;
  attach: (a: Attach) => Handle;
};

// every accessory with a value that can be dragged
const sliders: [string, () => Slider][] = [
  [
    "pump fan",
    () => ({
      service: new Service.Fan("Slider"),
      moved: RotationSpeed,
      attach: (a) => attachFilter(a, { bodyId: 1, speedMode: "percent" }),
    }),
  ],
  [
    "spillover fan",
    () => ({
      service: new Service.Fan("Slider"),
      moved: RotationSpeed,
      attach: (a) => attachSpilloverFan(a, { bodyId: 1, speedMode: "percent" }),
    }),
  ],
  [
    "chlorinator fan",
    () => ({
      service: new Service.Fan("Slider"),
      moved: RotationSpeed,
      attach: (a) => attachChlorinator(a, { bodyId: 1, asSwitch: false }),
    }),
  ],
  [
    "light's brightness",
    () => ({
      service: new Service.Lightbulb("Slider"),
      moved: Brightness,
      attach: (a) => attachLight(a, { lightId: 8 }),
    }),
  ],
  [
    "light's color",
    () => ({
      service: new Service.Lightbulb("Slider"),
      moved: Hue,
      attach: (a) => attachLight(a, { lightId: 8 }),
    }),
  ],
  [
    "one-color light",
    () => ({
      service: new Service.Lightbulb("Slider"),
      moved: Brightness,
      attach: (a) => attachLightDimmer(a, { lightId: 8, show: 1 }),
    }),
  ],
  [
    "thermostat",
    () => ({
      service: new Service.Thermostat("Slider"),
      moved: TargetTemperature,
      attach: (a) => attachHeaterThermostat(a, { bodyId: 1 }),
    }),
  ],
];

// both are in every slider's range
const FIRST = 20;
const NEWER = 40;

describe.each(sliders)("%s", (_name, make) => {
  const setup = async () => {
    const t = testSession({ config: omniDirectConfigXml });
    await t.session.refresh();
    const { service, moved, attach } = make();
    const handle = attach(attachment(service, t.session));
    handle.update();
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setImmediate", "clearImmediate"],
    });
    const slide = (value: number) =>
      service.getCharacteristic(moved).handleSetRequest(value);
    return { ...t, handle, slide, shown: () => read(service, moved) };
  };

  it("keeps the value it was moved to when a read comes in before it is sent", async () => {
    const { handle, slide, shown } = await setup();
    await slide(NEWER);
    handle.update();
    expect(shown()).toBe(NEWER);
  });

  it("keeps the value it was moved to when a read comes in while it is being sent", async () => {
    const { session, handle, slide, shown } = await setup();
    vi.spyOn(session, "write").mockReturnValue(new Promise(() => {}));
    await slide(NEWER);
    await vi.advanceTimersByTimeAsync(1000);
    expect(session.write).toHaveBeenCalledOnce();
    handle.update();
    expect(shown()).toBe(NEWER);
  });

  it("keeps a newer value when the command before it is acknowledged", async () => {
    const { session, slide, shown } = await setup();
    let acknowledge = () => {};
    vi.spyOn(session, "write").mockReturnValueOnce(
      new Promise((resolve) => {
        acknowledge = resolve;
      }),
    );
    await slide(FIRST);
    await vi.advanceTimersByTimeAsync(1000);
    await slide(NEWER);
    acknowledge();
    await vi.advanceTimersByTimeAsync(100);
    expect(shown()).toBe(NEWER);
  });

  it("shows the controller's value again once its command is done", async () => {
    const { handle, slide, shown } = await setup();
    await slide(NEWER);
    await vi.advanceTimersByTimeAsync(1100);
    handle.update();
    expect(shown()).not.toBe(NEWER);
  });
});

it("a thermostat set together with a mode keeps its set point while it is being sent", async () => {
  const t = testSession();
  await t.session.refresh();
  const service = new Service.Thermostat("Slider");
  const handle = attachHeaterThermostat(attachment(service, t.session), {
    bodyId: 1,
  });
  handle.update();
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setImmediate", "clearImmediate"],
  });
  vi.spyOn(t.session, "write").mockReturnValue(new Promise(() => {}));
  void service
    .getCharacteristic(Characteristic.TargetHeatingCoolingState)
    .handleSetRequest(Characteristic.TargetHeatingCoolingState.HEAT);
  await service.getCharacteristic(TargetTemperature).handleSetRequest(NEWER);
  await vi.advanceTimersByTimeAsync(1100);
  expect(t.session.write).toHaveBeenCalledOnce();
  handle.update();
  expect(read(service, TargetTemperature)).toBe(NEWER);
});
