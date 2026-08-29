import { createFileRoute } from "@tanstack/react-router";
import { GameView } from "@/game/game-view";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return <GameView />;
}
