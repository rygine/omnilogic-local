import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { ScheduleTarget } from "@/client/schedule-targets";
import { ScheduleCreate } from "@/components/controls/ScheduleControl/ScheduleCreate";

const theme: ScheduleTarget = {
  kind: "theme",
  equipmentId: 29,
  type: "theme",
  bodyName: "Themes",
  name: "Party",
  device: { id: 29, name: "Party", active: false, equipment: [] },
};

it("refuses an empty clock time, and takes sunrise in its place", () => {
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <MantineProvider>
        <ScheduleCreate
          targets={[theme]}
          initialEquipmentId={29}
          initialType="theme"
          onDone={vi.fn()}
        />
      </MantineProvider>
    </QueryClientProvider>,
  );
  const create = screen.getByRole("button", { name: "Create" });
  expect(create).toBeEnabled();

  const start = container.querySelector('input[type="time"]')!;
  fireEvent.change(start, { target: { value: "" } });
  expect(create).toBeDisabled();
  expect(screen.getByText("Enter a time.")).toBeVisible();

  fireEvent.click(screen.getAllByRole("button", { name: "Sunrise" })[0]!);
  expect(create).toBeEnabled();
});
