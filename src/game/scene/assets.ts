import { useGLTF } from "@react-three/drei";

/**
 * Every model the game loads, by slot. Gameplay never reads these meshes
 * (collision uses the dimensions in assets/court.json), so swapping in a
 * different GLB, e.g. one generated with Meshy, is just a file or path change.
 *
 * Conventions a replacement should follow:
 *  - paddle: origin at the bottom of the handle, blade pointing up (+y),
 *    hitting faces along +/- z, about 0.45 units tall. A material named
 *    "Face" is re-tinted per player.
 *  - ball: unit radius, centred on the origin.
 *  - court / net / props: real-world metres, net along the x axis at z = 0.
 */
export const MODELS = {
  paddle: "/models/paddle.glb",
  ball: "/models/ball.glb",
  court: "/models/court.glb",
  net: "/models/net.glb",
  props: "/models/props.glb",
} as const;

export type ModelSlot = keyof typeof MODELS;

export function useModel(slot: ModelSlot) {
  // No Draco: the models are tiny, and this avoids fetching a decoder.
  return useGLTF(MODELS[slot], false);
}

export function preloadModels() {
  for (const path of Object.values(MODELS)) useGLTF.preload(path, false);
}

export const PLAYER_COLORS = ["#ff4d4d", "#a463ff"] as const;
