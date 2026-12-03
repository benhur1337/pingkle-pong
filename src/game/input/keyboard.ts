import { BACKHAND, FOREHAND } from "../sim";
import type { Session } from "../net/session";

const MOVE_KEYS = ["KeyW", "KeyA", "KeyS", "KeyD"];

/**
 * WASD moves, P swings a forehand, O a backhand. Uses physical key positions
 * so it works on non-QWERTY layouts too. Returns a cleanup function.
 */
export function attachKeyboard(session: Session, onFirstInput?: () => void) {
  const down = new Set<string>();
  let first = true;

  const update = () => {
    const mx = (down.has("KeyD") ? 1 : 0) - (down.has("KeyA") ? 1 : 0);
    const mz = (down.has("KeyW") ? 1 : 0) - (down.has("KeyS") ? 1 : 0);
    session.setMove(mx, mz);
  };

  const typing = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null;
    return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA");
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (first) {
      first = false;
      onFirstInput?.();
    }
    if (MOVE_KEYS.includes(e.code)) {
      down.add(e.code);
      update();
      e.preventDefault();
    } else if (e.code === "KeyP" && !e.repeat) {
      session.swing(FOREHAND);
    } else if (e.code === "KeyO" && !e.repeat) {
      session.swing(BACKHAND);
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (down.delete(e.code)) update();
  };

  const clear = () => {
    down.clear();
    update();
  };

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", clear);
  return () => {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", clear);
  };
}
