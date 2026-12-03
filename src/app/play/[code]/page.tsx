import type { Metadata } from "next";
import { Suspense } from "react";
import { PlayRoom } from "@/game/PlayRoom";

export const metadata: Metadata = { title: "Match · Pingkle Pong" };

export default function PlayPage() {
  return (
    <Suspense>
      <PlayRoom />
    </Suspense>
  );
}
