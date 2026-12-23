import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { ScheduleTarget } from "@/client/schedule-targets";
import { ScheduleAction } from "@/components/EquipmentValue/ScheduleAction";

const target: ScheduleTarget = {
  kind: "light",
  equipmentId: 8,
  type: "equipment",
  bodyName: "Pool",
  name: "Lights",
  device: {
    id: 8,
    name: "Lights",
    on: false,
    state: "Off",
    busy: null,
    show: null,
    shows: [
      { name: "EMERALD", value: 5 },
      { name: "FLAMINGO", value: 9 },
    ],
    omniDirect: false,
    speed: null,
    brightness: null,
    speeds: [],
    brightnesses: [],
  },
};

it("picks a light schedule's show and leaves its speed and brightness", () => {
  const onChange = vi.fn();
  render(
    <MantineProvider>
      <ScheduleAction target={target} value={0x040405} onChange={onChange} />
    </MantineProvider>,
  );
  expect(screen.getByRole("button", { name: "Emerald" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  fireEvent.click(screen.getByRole("button", { name: "Flamingo" }));
  expect(onChange).toHaveBeenCalledWith(0x040409);
});
