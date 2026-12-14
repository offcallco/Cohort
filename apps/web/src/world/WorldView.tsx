import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import "@fontsource/pixelify-sans/400.css";
import "@fontsource/pixelify-sans/700.css";
import type { WorldState } from "@cohort/shared";
import { api } from "../api.ts";
import { WorldEngine, type Target } from "./engine.ts";
import { JebPanel, MapPanel, NewRepoPanel, PauseMenu, SignPanel, VillagerPanel } from "./panels.tsx";
import "./world.css";

type Open =
  | { kind: "villager"; target: Extract<Target, { kind: "villager" }> }
  | { kind: "sign"; target: Extract<Target, { kind: "sign" }> }
  | { kind: "jeb"; repo: string | null }
  | { kind: "map" }
  | { kind: "newRepo" }
  | null;

const SENSITIVITY_KEY = "cohort.world.sensitivity";
const readSensitivity = () => {
  try {
    return Number(localStorage.getItem(SENSITIVITY_KEY)) || 0.0025;
  } catch {
    return 0.0025;
  }
};

// The world view: repos as buildings, agent runs as villagers, Jeb in the middle to plan with.
export default function WorldView() {
  const mount = useRef<HTMLDivElement>(null);
  const engine = useRef<WorldEngine | null>(null);
  const [search] = useSearchParams();
  const [world, setWorld] = useState<WorldState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<Target | null>(null);
  const [locked, setLocked] = useState(false);
  const [open, setOpen] = useState<Open>(null);
  const [log, setLog] = useState<{ id: number; text: string; at: number }[]>([]);
  const [sensitivity, setSensitivity] = useState(readSensitivity);
  const [started, setStarted] = useState(false);
  // Drag to look instead of capturing the pointer (also how touch devices work).
  const [freeLook, setFreeLook] = useState(false);
  const touch = typeof window !== "undefined" && matchMedia("(pointer: coarse)").matches;

  const refresh = useCallback(async () => {
    try {
      const state = await api<WorldState>("/api/world");
      setWorld(state);
      setError(null);
      engine.current?.setWorld(state);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't reach Cohort");
    }
  }, []);

  // Start the engine once the pixel font is ready (labels are drawn with it).
  useEffect(() => {
    let disposed = false;
    void document.fonts.load('22px "Pixelify Sans"').finally(() => {
      if (disposed || !mount.current) return;
      engine.current = new WorldEngine(mount.current, {
        onHover: setHover,
        onInteract: (target) => {
          if (target.kind === "jeb") setOpen({ kind: "jeb", repo: null });
          else if (target.kind === "sign") setOpen({ kind: "sign", target });
          else if (target.kind === "lot") setOpen({ kind: "newRepo" });
          else if (target.kind === "villager") setOpen({ kind: "villager", target });
        },
        onLockChange: (isLocked) => {
          setLocked(isLocked);
          if (isLocked) setStarted(true);
        },
        onEvent: (text) => setLog((l) => [...l.slice(-5), { id: Math.random(), text, at: Date.now() }]),
      });
      engine.current.sensitivity = sensitivity;
      void refresh().then(() => {
        const at = search.get("at");
        if (at) engine.current?.teleportTo(at);
      });
    });
    return () => {
      disposed = true;
      engine.current?.dispose();
      engine.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    engine.current?.setFrozen(open !== null);
  }, [open]);

  useEffect(() => {
    if (engine.current) engine.current.sensitivity = sensitivity;
    try {
      localStorage.setItem(SENSITIVITY_KEY, String(sensitivity));
    } catch {
      // Private mode: the setting just isn't remembered.
    }
  }, [sensitivity]);

  // M opens the map; old chat lines fade.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      if (e.code === "KeyM") setOpen((o) => (o?.kind === "map" ? null : { kind: "map" }));
      if (e.code === "Escape") setFreeLook(false);
    };
    window.addEventListener("keydown", onKey);
    const fade = setInterval(() => setLog((l) => l.filter((line) => Date.now() - line.at < 12_000)), 1000);
    return () => {
      window.removeEventListener("keydown", onKey);
      clearInterval(fade);
    };
  }, []);

  const close = () => {
    setOpen(null);
    if (!touch && !freeLook) setTimeout(() => engine.current?.lock(), 0);
  };
  const goTo = (key: string) => {
    engine.current?.teleportTo(key);
    close();
  };
  const planWithJeb = (repo: string | null) => {
    engine.current?.teleportTo("jeb");
    setOpen({ kind: "jeb", repo });
  };

  const counts = world
    ? {
        working: world.buildings.reduce((n, b) => n + b.villagers.filter((v) => v.mood === "working").length, 0),
        needs: world.needsYou,
      }
    : null;
  const hint =
    hover?.kind === "villager"
      ? `${hover.villager.agent}: ${hover.villager.says}`
      : hover?.kind === "jeb"
        ? "Jeb: let's plan your next build"
        : hover?.kind === "sign"
          ? `${hover.building.workspace}/${hover.building.slug}`
          : hover?.kind === "lot"
            ? "Build a new repo here"
            : hover?.kind === "mob"
              ? `Pet the ${hover.mob}`
              : null;

  return (
    <div className="world">
      <div ref={mount} className="world-canvas" />
      {(locked || touch || freeLook) && !open && <div className="crosshair" aria-hidden />}

      <div className="hud-top">
        <div className="hud-title">
          <strong>Cohort</strong>
          <span>
            {touch ? "Drag to look · tap a villager to talk · Map to travel" : freeLook ? "Drag to look · WASD move · click to talk · M map" : "WASD move · E talk · M map · Esc menu"}
          </span>
        </div>
        {counts && (
          <div className="hud-counts">
            <span>⚒ {counts.working} working</span>
            <span className={counts.needs ? "hud-alert" : ""}>! {counts.needs} need you</span>
          </div>
        )}
      </div>

      {hint && !open && (
        <div className="hud-hint">
          <kbd>{touch ? "Tap" : "E"}</kbd> {hint}
        </div>
      )}

      <div className="hud-log" aria-live="polite">
        {log.map((line) => (
          <div key={line.id}>{line.text}</div>
        ))}
      </div>

      {error && <div className="hud-error">Lost touch with Cohort: {error}. Retrying…</div>}

      {touch && !open && (
        <div className="touch-pad">
          {(
            [
              ["forward", "▲"],
              ["left", "◀"],
              ["back", "▼"],
              ["right", "▶"],
            ] as const
          ).map(([key, glyph]) => (
            <button
              key={key}
              className={`mc-button pad-${key}`}
              onPointerDown={() => engine.current?.setKey(key, true)}
              onPointerUp={() => engine.current?.setKey(key, false)}
              onPointerLeave={() => engine.current?.setKey(key, false)}
            >
              {glyph}
            </button>
          ))}
          <button className="mc-button pad-map" onClick={() => setOpen({ kind: "map" })}>
            Map
          </button>
        </div>
      )}

      {!touch && !locked && !freeLook && !open && (
        <PauseMenu
          onFreeLook={() => {
            setFreeLook(true);
            setStarted(true);
            if (engine.current) engine.current.dragLook = true;
          }}
          onResume={() => engine.current?.lock()}
          onMap={() => setOpen({ kind: "map" })}
          sensitivity={sensitivity}
          onSensitivity={setSensitivity}
          firstTime={!started}
        />
      )}

      {open?.kind === "villager" && (
        <VillagerPanel
          villager={open.target.villager}
          building={open.target.building}
          onClose={close}
          onChanged={refresh}
          onAskJeb={() => planWithJeb(`${open.target.building.workspace}/${open.target.building.slug}`)}
        />
      )}
      {open?.kind === "sign" && <SignPanel building={open.target.building} onClose={close} onPlan={() => planWithJeb(`${open.target.building.workspace}/${open.target.building.slug}`)} />}
      {open?.kind === "jeb" && world && (
        <JebPanel
          world={world}
          presetRepo={open.repo}
          onClose={close}
          onThinking={(t) => engine.current?.setJebThinking(t)}
          onGoTo={(repo) => {
            void refresh();
            goTo(repo);
          }}
          onNewRepo={() => setOpen({ kind: "newRepo" })}
        />
      )}
      {open?.kind === "map" && world && engine.current && (
        <MapPanel view={engine.current.mapView()} world={world} onGo={goTo} onNewRepo={() => setOpen({ kind: "newRepo" })} onClose={close} />
      )}
      {/* The village rebuilds with the new house as soon as it exists. */}
      {open?.kind === "newRepo" && <NewRepoPanel onClose={close} onCreated={refresh} onGoTo={goTo} />}
    </div>
  );
}
