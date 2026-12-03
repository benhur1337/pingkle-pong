import type { GameEvent } from "./sim";

type Listener = (event: GameEvent) => void;

/** Fan-out of simulation events to sound and visual effects. */
export class EventBus {
  private listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: GameEvent) {
    for (const l of this.listeners) l(event);
  }
}
