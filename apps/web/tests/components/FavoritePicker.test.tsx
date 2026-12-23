import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { makeBow } from "@tests/bow";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FavoritePicker } from "@/components/controls/FavoritePicker/FavoritePicker";
import type { BowDetail, FavoriteSummary } from "@/server/serializers";

const read = <T,>(data: T | undefined, isPending = false) => ({
  data,
  isPending,
  isFetching: false,
  refetch: vi.fn(),
});
let bows = read<BowDetail[]>([]);
let favorites = read<FavoriteSummary[]>([]);

vi.mock("@/client/queries", () => ({
  useBows: () => bows,
  useFavorites: () => favorites,
}));
vi.mock("@/client/mutations", () => ({
  useAddFavorite: () => ({ mutate: vi.fn(), isPending: false }),
}));

const show = () =>
  render(
    <MantineProvider>
      <FavoritePicker onDone={vi.fn()} />
    </MantineProvider>,
  );
const allFavorited = () => screen.queryByText(/already favorited/i);

describe("FavoritePicker", () => {
  beforeEach(() => {
    bows = read<BowDetail[]>([makeBow()]);
    favorites = read<FavoriteSummary[]>([]);
  });

  it("lists the equipment not yet favorited", () => {
    show();
    expect(
      screen.getByRole("button", { name: /Filter Pump/ }),
    ).toBeInTheDocument();
  });

  it("claims nothing while the first read is pending", () => {
    bows = read<BowDetail[]>(undefined, true);
    favorites = read<FavoriteSummary[]>(undefined, true);
    show();
    expect(allFavorited()).toBeNull();
  });

  it("offers a retry after a failed first read", () => {
    bows = read<BowDetail[]>(undefined);
    favorites = read<FavoriteSummary[]>(undefined);
    show();
    expect(allFavorited()).toBeNull();
    screen.getByRole("button", { name: "Try again" }).click();
    expect(bows.refetch).toHaveBeenCalledOnce();
  });
});
