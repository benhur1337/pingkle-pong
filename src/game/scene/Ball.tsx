"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { Object3D, type Group, type InstancedMesh, type Mesh } from "three";
import { BALL_R } from "../sim";
import { useModel } from "./assets";
import { useScene } from "./context";

/** Drawn a little larger than the physics radius so it reads from the baseline. */
const BALL_VISUAL_R = BALL_R * 1.5;
const TRAIL_LENGTH = 10;

export function Ball() {
  const { view } = useScene();
  const { scene } = useModel("ball");
  const ball = useRef<Group>(null);
  const shadow = useRef<Mesh>(null);
  const trail = useRef<InstancedMesh>(null);
  const history = useRef<{ x: number; y: number; z: number }[]>([]);
  const dummy = useMemo(() => new Object3D(), []);

  useFrame((_, delta) => {
    const b = view.current.ball;
    if (!ball.current || !shadow.current || !trail.current) return;
    const y = b.y - BALL_R + BALL_VISUAL_R;
    ball.current.position.set(b.x, y, b.z);
    if (!b.held) {
      // Roll in the direction of travel.
      ball.current.rotation.x += (b.vz * delta) / BALL_VISUAL_R * 0.35;
      ball.current.rotation.z -= (b.vx * delta) / BALL_VISUAL_R * 0.35;
    }

    // The ground shadow is the main cue for judging depth and height.
    const h = Math.max(0, b.y - BALL_R);
    shadow.current.position.set(b.x, 0.03, b.z);
    const spread = 1 + h * 0.35;
    shadow.current.scale.set(spread, spread, 1);
    const mat = shadow.current.material as { opacity: number };
    mat.opacity = Math.max(0.12, 0.42 - h * 0.09);

    // Trail of shrinking dots; cleared whenever the ball is held or teleports.
    const hist = history.current;
    const last = hist[0];
    const jumped = last && Math.hypot(last.x - b.x, last.z - b.z) > 2;
    if (b.held || jumped) hist.length = 0;
    else {
      hist.unshift({ x: b.x, y, z: b.z });
      if (hist.length > TRAIL_LENGTH) hist.length = TRAIL_LENGTH;
    }
    const speed = Math.hypot(b.vx, b.vy, b.vz);
    for (let i = 0; i < TRAIL_LENGTH; i++) {
      const p = hist[i];
      const visible = p && i > 0 && speed > 4;
      const s = visible ? BALL_VISUAL_R * 0.8 * (1 - i / TRAIL_LENGTH) : 0;
      dummy.position.set(p?.x ?? 0, p?.y ?? -5, p?.z ?? 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      trail.current.setMatrixAt(i, dummy.matrix);
    }
    trail.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <group ref={ball} scale={BALL_VISUAL_R}>
        <primitive object={scene} />
      </group>
      <mesh ref={shadow} rotation-x={-Math.PI / 2} renderOrder={3}>
        <circleGeometry args={[BALL_VISUAL_R * 1.1, 16]} />
        <meshBasicMaterial color="#000" transparent opacity={0.4} depthWrite={false} />
      </mesh>
      <instancedMesh
        ref={trail}
        args={[undefined, undefined, TRAIL_LENGTH]}
        frustumCulled={false}
      >
        <sphereGeometry args={[1, 8, 6]} />
        <meshBasicMaterial color="#f4ff7a" transparent opacity={0.45} depthWrite={false} />
      </instancedMesh>
    </>
  );
}
