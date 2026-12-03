"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { Color, type Group, type Mesh, type MeshStandardMaterial } from "three";
import {
  BACKHAND,
  SWING_DURATION,
  SWING_LOCK,
  type PlayerId,
} from "../sim";
import { PLAYER_COLORS, useModel } from "./assets";
import { useScene } from "./context";

const PADDLE_SCALE = 2.1;
const DEG = Math.PI / 180;

// Ready pose: held upright, slightly in front and to the right.
const REST = { angle: 25 * DEG, radius: 0.28, tilt: 0.12, height: 0.55 };
// Swing arc, forehand: from behind-right, around the front, to the left.
const SWING = { from: -55 * DEG, to: 135 * DEG, radius: 0.42, tilt: 0.95, height: 0.72 };

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export function Paddle({ id }: { id: PlayerId }) {
  const { view, localId } = useScene();
  const { scene } = useModel("paddle");
  const root = useRef<Group>(null);
  const arm = useRef<Group>(null);
  const blade = useRef<Group>(null);

  // Each player gets their own copy with the face re-tinted.
  const model = useMemo(() => {
    const copy = scene.clone(true);
    copy.traverse((obj) => {
      const mesh = obj as Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as MeshStandardMaterial;
      if (mat.name === "Face") {
        const tinted = mat.clone();
        tinted.color = new Color(PLAYER_COLORS[id]);
        mesh.material = tinted;
      }
    });
    return copy;
  }, [scene, id]);

  useFrame(({ clock }) => {
    const p = view.current.players[id];
    if (!root.current || !arm.current || !blade.current) return;
    root.current.position.set(p.x, 0, p.z);

    // Blend from the ready pose into the swing arc and back out.
    let weight = 0;
    let progress = 0;
    if (p.swingKind !== 0) {
      const t = p.swingT;
      weight =
        t < 0.04
          ? t / 0.04
          : t < SWING_DURATION
            ? 1
            : Math.max(0, 1 - (t - SWING_DURATION) / (SWING_LOCK - SWING_DURATION));
      const u = Math.min(1, t / SWING_DURATION);
      progress = 1 - (1 - u) * (1 - u);
    }
    let swingAngle = lerp(SWING.from, SWING.to, progress);
    if (p.swingKind === BACKHAND) swingAngle = Math.PI - swingAngle;

    const bob = Math.sin(clock.elapsedTime * 3 + id * 2) * 0.035 * (1 - weight);
    arm.current.rotation.y = lerp(REST.angle, swingAngle, weight);
    blade.current.position.set(
      lerp(REST.radius, SWING.radius, weight),
      lerp(REST.height, SWING.height, weight) + bob,
      0,
    );
    blade.current.rotation.z = -lerp(REST.tilt, SWING.tilt, weight);
  });

  return (
    // In this group +x is the player's right and +z is behind them.
    <group ref={root} rotation-y={id === 0 ? 0 : Math.PI}>
      <group ref={arm}>
        <group ref={blade} scale={PADDLE_SCALE}>
          <primitive object={model} />
        </group>
      </group>
      {/* Blob shadow, plus a ring so you can find your own paddle at a glance */}
      <mesh rotation-x={-Math.PI / 2} position-y={0.02} renderOrder={1}>
        <circleGeometry args={[0.42, 20]} />
        <meshBasicMaterial color="#000" transparent opacity={0.22} depthWrite={false} />
      </mesh>
      {id === localId && (
        <mesh rotation-x={-Math.PI / 2} position-y={0.025} renderOrder={2}>
          <ringGeometry args={[0.5, 0.58, 28]} />
          <meshBasicMaterial
            color={PLAYER_COLORS[id]}
            transparent
            opacity={0.7}
            depthWrite={false}
          />
        </mesh>
      )}
    </group>
  );
}
