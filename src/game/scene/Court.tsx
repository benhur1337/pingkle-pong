"use client";

import { useModel } from "./assets";

/** The static world: court surface, net and surrounding props. */
export function Court() {
  const court = useModel("court");
  const net = useModel("net");
  const props = useModel("props");
  return (
    <group>
      <primitive object={court.scene} />
      <primitive object={net.scene} />
      <primitive object={props.scene} />
    </group>
  );
}
