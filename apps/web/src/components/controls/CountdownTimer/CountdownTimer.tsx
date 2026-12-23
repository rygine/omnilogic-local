import { Divider, Stack, Text } from "@mantine/core";

import { useStartCountdown } from "@/client/mutations";
import { useCountdownRemaining } from "@/client/queries";
import { useNow } from "@/client/tick";

import { CountdownRunning } from "./CountdownRunning";
import { DurationPicker } from "./DurationPicker";

// a duration and Start when idle, the time left and Cancel while running
export const CountdownTimer = ({
  bowId,
  equipmentId,
  target,
  value,
  on,
  active,
  onCancel,
  cancelPending = false,
  disabled = false,
}: {
  bowId: number;
  equipmentId: number;
  target: "equipment" | "spillover";
  // the value the countdown runs at
  value: number;
  on: boolean;
  // telemetry's countdown flag, undefined for a light
  active: boolean | undefined;
  // the ordinary off, which clears the countdown once it is written
  onCancel: () => void;
  cancelPending?: boolean;
  // the equipment is between states: no start until it settles
  disabled?: boolean;
}) => {
  const startMut = useStartCountdown(bowId);
  const now = useNow();
  const remaining = useCountdownRemaining(
    bowId,
    equipmentId,
    on && active !== false,
  );

  // a 0 reading means no countdown
  const leftMs = remaining.data?.seconds
    ? Math.max(0, remaining.dataUpdatedAt + remaining.data.seconds * 1000 - now)
    : 0;
  // telemetry's flag stands in only until the controller has answered
  const running =
    leftMs > 0 || (on && active === true && remaining.data === undefined);

  return (
    <Stack gap="xs">
      <Divider />
      <Text size="xs" c="dimmed" fw={600} tt="uppercase">
        Countdown timer
      </Text>
      {running ? (
        <CountdownRunning
          leftMs={leftMs}
          onCancel={onCancel}
          pending={cancelPending}
          disabled={disabled}
        />
      ) : (
        <DurationPicker
          onStart={(hours, minutes) =>
            startMut.mutate({ equipmentId, target, value, hours, minutes })
          }
          pending={startMut.isPending}
          disabled={disabled}
        />
      )}
      <Divider />
    </Stack>
  );
};
