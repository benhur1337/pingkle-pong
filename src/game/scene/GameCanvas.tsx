"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { Suspense, useCallback, useMemo, useRef } from "react";
import { Vector3, type PerspectiveCamera } from "three";
import type { EventBus } from "../events";
import type { Session } from "../net/session";
import { HALF_L, sideOf, type GameState } from "../sim";
import { preloadModels } from "./assets";
import { Ball } from "./Ball";
import { GameSceneContext, useScene, type SceneContext } from "./context";
import { Court } from "./Court";
import { Effects } from "./Effects";
import { Paddle } from "./Paddle";

preloadModels();

const SKY = "#a9e1ff";

/** Runs before every other frame callback, so they all see fresh state. */
function FrameDriver({ onFrame }: { onFrame: () => void }) {
  useFrame(onFrame, -1);
  return null;
}

/** Chase camera behind the local player's baseline. */
function CameraRig() {
  const { view, localId } = useScene();
  const target = useMemo(() => new Vector3(), []);
  const lookAt = useMemo(() => new Vector3(), []);
  const started = useRef(false);

  useFrame((state, delta) => {
    const camera = state.camera as PerspectiveCamera;
    const aspect = state.size.width / state.size.height;
    const s = sideOf(localId);
    const p = view.current.players[localId];
    const depth = p.z * s;
    // Pull back as the player retreats so the paddle never leaves the frame.
    const back = 6.6 + Math.max(0, depth - HALF_L) * 0.9;
    target.set(p.x * 0.4, 5.4, s * (HALF_L + back));
    lookAt.set(p.x * 0.2, 0.6, -s * 0.6);

    const k = started.current ? 1 - Math.exp(-delta * 6) : 1;
    started.current = true;
    camera.position.lerp(target, k);
    camera.lookAt(lookAt);

    const fov = aspect < 1.3 ? 64 : 48; // widen on narrow windows
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  });
  return null;
}

export function GameCanvas({
  session,
  events,
  initialView,
}: {
  session: Session;
  events: EventBus;
  initialView: GameState;
}) {
  const view = useRef(initialView);
  const pullView = useCallback(() => {
    view.current = session.getView();
  }, [session]);
  const ctx = useMemo<SceneContext>(
    () => ({ view, events, localId: session.localId }),
    [events, session],
  );

  return (
    <Canvas
      flat
      dpr={[1, 2]}
      camera={{ fov: 48, near: 0.1, far: 300, position: [0, 5.4, 13.3] }}
    >
      <color attach="background" args={[SKY]} />
      <fog attach="fog" args={[SKY, 55, 150]} />
      <hemisphereLight args={["#ffffff", "#8fb7a0", 1.5]} />
      <directionalLight position={[9, 16, 7]} intensity={1.9} />
      <GameSceneContext.Provider value={ctx}>
        <FrameDriver onFrame={pullView} />
        <Suspense fallback={null}>
          <CameraRig />
          <Court />
          <Paddle id={0} />
          <Paddle id={1} />
          <Ball />
          <Effects />
        </Suspense>
      </GameSceneContext.Provider>
    </Canvas>
  );
}
