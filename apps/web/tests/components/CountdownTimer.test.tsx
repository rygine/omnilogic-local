import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { countdownQueryKey } from "@/client/queries";
import { getSettings, setSettings } from "@/client/settings";
import { CountdownTimer } from "@/components/controls/CountdownTimer/CountdownTimer";
import type * as BowFns from "@/server/fns/bow";
import { getCountdownRemaining } from "@/server/fns/bow";

vi.mock("@/server/fns/bow", async (importOriginal) => ({
  ...(await importOriginal<typeof BowFns>()),
  startCountdown: vi.fn(() => Promise.resolve()),
  // a controller that has not started the countdown yet
  getCountdownRemaining: vi.fn(() => Promise.resolve({ seconds: 0 })),
}));

const saved = getSettings();
beforeEach(() => setSettings({ ...saved, host: "pool.test" }));
afterEach(() => setSettings(saved));

it("keeps a countdown it just started through an early 0 reading, until it is cleared", async () => {
  const qc = new QueryClient();
  const key = countdownQueryKey("pool.test", saved.port, 1, 22);
  render(
    <QueryClientProvider client={qc}>
      <MantineProvider>
        <CountdownTimer
          bowId={1}
          equipmentId={22}
          target="equipment"
          value={1}
          on={true}
          active={undefined}
          onCancel={vi.fn()}
        />
      </MantineProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(qc.getQueryData(key)).toBeDefined());
  await userEvent.click(screen.getByRole("button", { name: /^start$/i }));
  expect(await screen.findByRole("timer")).toBeInTheDocument();

  vi.mocked(getCountdownRemaining).mockClear();
  await act(() => qc.refetchQueries({ queryKey: key }));
  expect(getCountdownRemaining).toHaveBeenCalled();
  expect(screen.getByRole("timer")).toBeInTheDocument();

  act(() => void qc.setQueryData(key, { seconds: 0 }));
  expect(await screen.findByRole("button", { name: /^start$/i })).toBeVisible();
});
