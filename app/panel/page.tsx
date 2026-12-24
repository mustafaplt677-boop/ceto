import type { Metadata } from "next";
import { PlayerPanel } from "@/components/PlayerPanel";

export const metadata: Metadata = { title: "Oyuncu Paneli" };

export default function PlayerPanelPage() {
  return <PlayerPanel />;
}
