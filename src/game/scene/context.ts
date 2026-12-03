import { createContext, useContext, type RefObject } from "react";
import type { EventBus } from "../events";
import type { GameState, PlayerId } from "../sim";

export interface SceneContext {
  /** The state to draw this frame, refreshed before the scene updates. */
  view: RefObject<GameState>;
  events: EventBus;
  localId: PlayerId;
}

export const GameSceneContext = createContext<SceneContext | null>(null);

export function useScene(): SceneContext {
  const ctx = useContext(GameSceneContext);
  if (!ctx) throw new Error("Scene components must be inside <GameCanvas>");
  return ctx;
}
