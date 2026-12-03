"use client";

import { PLAYER_COLORS } from "../scene/assets";
import { otherPlayer, type PlayerId, type PointReason } from "../sim";
import { useHud } from "../store";

const REASON_TEXT: Record<PointReason, string> = {
  out: "Out!",
  net: "Into the net",
  doubleBounce: "Double bounce",
  kitchen: "Kitchen fault",
  twoBounceRule: "Let it bounce first",
  shortServe: "Short serve",
};

function ScoreCell({ id, label }: { id: PlayerId; label: string }) {
  const score = useHud((s) => s.score[id]);
  const serving = useHud((s) => s.server === id && s.phase !== "gameOver");
  return (
    <div className="flex min-w-24 flex-col items-center px-4 py-2">
      <div className="flex items-center gap-1.5 text-xs font-bold tracking-widest uppercase text-slate-500">
        <span
          className="inline-block size-2.5 rounded-full"
          style={{ background: PLAYER_COLORS[id] }}
        />
        {label}
        <span
          aria-label={serving ? "serving" : undefined}
          className={`text-amber-500 ${serving ? "" : "invisible"}`}
        >
          ●
        </span>
      </div>
      <div
        data-testid={`score-${label.toLowerCase()}`}
        className="text-4xl font-black tabular-nums text-slate-900"
      >
        {score}
      </div>
    </div>
  );
}

export function Hud() {
  const localId = useHud((s) => s.localId);
  const phase = useHud((s) => s.phase);
  const lastPoint = useHud((s) => s.lastPoint);
  const server = useHud((s) => s.server);
  const ping = useHud((s) => s.ping);
  const code = useHud((s) => s.code);
  const connected = useHud((s) => s.connection.kind === "connected");
  const opponent = otherPlayer(localId);

  return (
    <div className="pointer-events-none absolute inset-0 select-none">
      <div className="absolute top-4 left-1/2 flex -translate-x-1/2 divide-x divide-slate-200 rounded-2xl bg-white/90 shadow-lg ring-1 ring-black/5 backdrop-blur">
        <ScoreCell id={localId} label="You" />
        <ScoreCell id={opponent} label="Opponent" />
      </div>

      {phase === "point" && lastPoint && (
        <div className="absolute top-[30%] left-1/2 -translate-x-1/2 text-center">
          <div
            data-testid="callout"
            className="text-5xl font-black tracking-tight text-white uppercase drop-shadow-[0_3px_0_rgba(0,0,0,0.35)]"
          >
            {REASON_TEXT[lastPoint.reason]}
          </div>
          <div className="mt-2 inline-block rounded-full bg-slate-900/75 px-4 py-1 text-sm font-bold text-white">
            {lastPoint.winner === localId ? "Your point" : "Opponent's point"}
          </div>
        </div>
      )}

      {phase === "serve" && connected && (
        <div className="absolute bottom-24 left-1/2 -translate-x-1/2 rounded-full bg-slate-900/75 px-5 py-2 text-sm font-bold text-white">
          {server === localId ? (
            <>
              Your serve: press <Key>P</Key> or <Key>O</Key>
            </>
          ) : (
            "Opponent is serving"
          )}
        </div>
      )}

      <div className="absolute bottom-4 left-4 rounded-xl bg-slate-900/70 px-4 py-3 text-xs leading-6 text-white">
        <div>
          <Key>W</Key>
          <Key>A</Key>
          <Key>S</Key>
          <Key>D</Key> move
        </div>
        <div>
          <Key>P</Key> forehand <Key>O</Key> backhand
        </div>
        <div className="text-white/70">
          Hold while hitting: <Key>A</Key>/<Key>D</Key> aim, <Key>W</Key> drop,{" "}
          <Key>S</Key> lob
        </div>
      </div>

      <div className="absolute right-4 bottom-4 rounded-xl bg-slate-900/70 px-3 py-2 text-right text-xs text-white">
        <div className="font-mono font-bold tracking-widest">{code}</div>
        {ping !== null && <div className="text-white/70">{ping} ms</div>}
      </div>
    </div>
  );
}

function Key({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="mx-0.5 inline-block min-w-5 rounded border border-white/30 bg-white/15 px-1 text-center font-mono text-[11px] font-bold">
      {children}
    </kbd>
  );
}
