"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import type { Group, Mesh, MeshBasicMaterial } from "three";
import { useScene } from "./context";

const RINGS = 6;
const BURSTS = 4;
const RING_LIFE = 0.55;
const BURST_LIFE = 0.18;

interface Slot {
  age: number;
  x: number;
  y: number;
  z: number;
  size: number;
}

const dead = (): Slot => ({ age: Infinity, x: 0, y: 0, z: 0, size: 1 });

/** Bounce rings on the court and a flash where the ball is struck. */
export function Effects() {
  const { events } = useScene();
  const rings = useRef<Slot[]>(Array.from({ length: RINGS }, dead));
  const bursts = useRef<Slot[]>(Array.from({ length: BURSTS }, dead));
  const ringGroup = useRef<Group>(null);
  const burstGroup = useRef<Group>(null);
  const next = useRef({ ring: 0, burst: 0 });

  useEffect(
    () =>
      events.subscribe((e) => {
        if (e.type === "bounce") {
          const i = next.current.ring++ % RINGS;
          rings.current[i] = {
            age: 0, x: e.x, y: 0.035, z: e.z,
            size: Math.min(1.6, 0.7 + e.speed * 0.1),
          };
        } else if (e.type === "hit") {
          const i = next.current.burst++ % BURSTS;
          bursts.current[i] = {
            age: 0, x: e.x, y: e.y, z: e.z,
            size: Math.min(1.8, 0.6 + e.speed * 0.06),
          };
        }
      }),
    [events],
  );

  useFrame((_, delta) => {
    animate(ringGroup.current, rings.current, RING_LIFE, delta, 0.25, 1.1);
    animate(burstGroup.current, bursts.current, BURST_LIFE, delta, 0.15, 0.55);
  });

  return (
    <>
      <group ref={ringGroup}>
        {Array.from({ length: RINGS }, (_, i) => (
          <mesh key={i} rotation-x={-Math.PI / 2} visible={false} renderOrder={4}>
            <ringGeometry args={[0.7, 1, 24]} />
            <meshBasicMaterial color="#fff" transparent depthWrite={false} />
          </mesh>
        ))}
      </group>
      <group ref={burstGroup}>
        {Array.from({ length: BURSTS }, (_, i) => (
          <mesh key={i} visible={false}>
            <icosahedronGeometry args={[1, 0]} />
            <meshBasicMaterial color="#fffbe0" transparent depthWrite={false} />
          </mesh>
        ))}
      </group>
    </>
  );
}

function animate(
  group: Group | null,
  slots: Slot[],
  life: number,
  delta: number,
  startScale: number,
  endScale: number,
) {
  if (!group) return;
  slots.forEach((slot, i) => {
    const mesh = group.children[i] as Mesh;
    slot.age += delta;
    const k = slot.age / life;
    mesh.visible = k < 1;
    if (!mesh.visible) return;
    mesh.position.set(slot.x, slot.y, slot.z);
    mesh.scale.setScalar((startScale + (endScale - startScale) * k) * slot.size);
    (mesh.material as MeshBasicMaterial).opacity = 0.85 * (1 - k);
  });
}
