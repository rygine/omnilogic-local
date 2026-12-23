import { NumberInput } from "@mantine/core";

import { inputNumber } from "@/client/number-input";

// a 1–100% value
export const PercentInput = ({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (percent: number) => void;
}) => (
  <NumberInput
    label={label}
    value={value}
    min={1}
    max={100}
    allowDecimal={false}
    suffix="%"
    onChange={(v) => onChange(inputNumber(v, 0))}
  />
);
