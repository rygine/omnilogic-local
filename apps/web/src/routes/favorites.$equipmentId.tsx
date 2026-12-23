import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { useFavorites } from "@/client/queries";
import { EquipmentControlModal } from "@/components/controls/EquipmentControl/EquipmentControlModal";
import { ThemeModal } from "@/components/ThemeModal/ThemeModal";
import { THEME_FAVORITE_DATA } from "@/shared/spillover";

// a favorite is a device or a theme, told apart by the record's marker
const FavoriteControlRoute = () => {
  const navigate = useNavigate();
  const { equipmentId } = Route.useParams();
  const id = Number(equipmentId);
  const favorites = useFavorites();
  const onExited = () => void navigate({ to: "/favorites" });
  // kept from the first read, so removing the favorite does not swap the open modal
  const [opened, setOpened] = useState<{ id: number; theme: boolean }>();
  if (favorites.data && opened?.id !== id) {
    setOpened({
      id,
      theme: favorites.data.some(
        (f) => f.equipmentId === id && f.data === THEME_FAVORITE_DATA,
      ),
    });
  }
  return opened?.theme ? (
    <ThemeModal themeId={id} onExited={onExited} />
  ) : (
    <EquipmentControlModal equipmentId={id} onExited={onExited} />
  );
};

export const Route = createFileRoute("/favorites/$equipmentId")({
  component: FavoriteControlRoute,
});
