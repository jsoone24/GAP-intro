// The diagram, bias plots and narrow-screen map all use the same playback clock.
import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { TAB_BTN } from "../../lib/gap/ui";
import LoopDiagram from "./LoopDiagram";
import MapView from "./MapView";
import CellBoundary from "./parts/CellBoundary";

import { Lanes, Swatch } from "./TelemetryStrip";
import { ModeSwitch } from "./Transport";
import type { ConsoleChildProps, Mode } from "./types";

export type TabId = "loop" | "bias" | "track";

const TABS: { id: TabId; label: string; short: string }[] = [
  { id: "loop", label: "Attack loop", short: "Loop" },
  { id: "bias", label: "Gyro bias", short: "Bias" },

  { id: "track", label: "Track", short: "Track" },
];

interface Props {
  tab: TabId;
  onTab: (t: TabId) => void;
  /** The map is in its own cell beside the 3-D view (from 64rem): no Track tab. */
  wide: boolean;
  /** Loaded episode and clock; null before the data arrives (tabs render, panels stay empty). */
  child: ConsoleChildProps | null;
  /** The Deploy / Training switch exists (PX4 + jMAVSim only). */
  trainable: boolean;
  onMode: (m: Mode) => void;
  resetKey: string;
}

export function ConsoleTabBar({ tab, onTab, wide, ids }: { tab: TabId; onTab: (t: TabId) => void; wide: boolean; ids: { tab: (t: TabId) => string; panel: string } }) {
  const list = useRef<HTMLDivElement>(null);
  // The Track tab is hidden by CSS from 64rem (not unmounted), so the server HTML is the same at
  // every width.
  const shown = TABS.filter((t) => t.id !== "track" || !wide);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = shown.findIndex((t) => t.id === tab);
    let j = -1;
    if (e.key === "ArrowRight") j = (i + 1) % shown.length;
    else if (e.key === "ArrowLeft") j = (i - 1 + shown.length) % shown.length;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = shown.length - 1;
    if (j < 0) return;
    e.preventDefault();
    e.stopPropagation();
    onTab(shown[j].id);
    list.current?.querySelector<HTMLButtonElement>(`[data-tab="${shown[j].id}"]`)?.focus();
  };
  return (
    <div
      ref={list}
      role="tablist"
      aria-label="Flight data"
      className="flex h-full items-end overflow-x-auto pr-0 pl-3 [scrollbar-width:none]"
      onKeyDown={onKeyDown}
    >
      {TABS.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={ids.tab(t.id)}
          data-tab={t.id}
          aria-selected={tab === t.id}
          aria-controls={ids.panel}
          tabIndex={tab === t.id ? 0 : -1}
          className={
            TAB_BTN +
            " shrink-0 px-3 text-sm whitespace-nowrap first:pl-0 sm:px-4 sm:first:pl-0" +
            (t.id === "track" ? " lg:hidden" : "")
          }
          onClick={() => onTab(t.id)}
        >
          <span className="sm:hidden">{t.short}</span>
          <span className="hidden sm:inline">{t.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Panel text column: title, how to read it, and an optional control. */
function Side({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 text-sm leading-5">
      <p className="text-foreground m-0 hidden text-base leading-6 font-medium lg:block">{title}</p>
      {children}
    </div>
  );
}

function Key({ color, children, dashed = false }: { color: string; children: ReactNode; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {dashed ? (
        <svg width="14" height="8" aria-hidden="true" className="shrink-0">
          <line x1="1" y1="4" x2="13" y2="4" stroke={color} strokeWidth="1.5" strokeDasharray="3 2" />
        </svg>
      ) : (
        <Swatch color={color} />
      )}
      {children}
    </span>
  );
}

const PANEL =
  "grid h-full min-h-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-3 px-3 py-3 " +
  "lg:grid-cols-[16rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:gap-6";

export function ConsolePanel({ tab, wide, child, trainable, onMode, resetKey, ids }: Props & { ids: { tab: (t: TabId) => string; panel: string } }) {
  // Track exists only below 64rem; wider, the map has its own cell (FlightConsole passes the shown tab).
  const shownTab: TabId = tab === "track" && wide ? "loop" : tab;
  return (
    <div
      role="tabpanel"
      id={ids.panel}
      aria-labelledby={ids.tab(shownTab)}
      className="h-full min-h-0"
    >
      {child && (
        <CellBoundary name={shownTab} resetKey={resetKey}>
          <PanelBody tab={shownTab} child={child} trainable={trainable} onMode={onMode} />
        </CellBoundary>
      )}
    </div>
  );
}

function PanelBody({
  tab,
  child,
  trainable,
  onMode,
}: {
  tab: TabId;
  child: ConsoleChildProps;
  trainable: boolean;
  onMode: (m: Mode) => void;
}) {
  const { ep, clock, mode, compact } = child;
  if (tab === "loop")
    return (
      <div className={PANEL}>
        <Side title="Attack loop">
          <ul className="m-0 hidden list-disc space-y-1 pl-5 text-xs leading-5 text-muted-foreground lg:block">
            <li><strong className="text-foreground">Input</strong> · 21 observations and 2 prior outputs</li>
            <li><strong className="text-foreground">Action</strong> · ±0.06 rad/s per axis at 1 Hz</li>
            <li><strong className="text-foreground">Delivery</strong> · {trainable ? "MAVLink injection" : "Assumed"}</li>
            {mode === "training" && <li><strong className="text-foreground">Critic</strong> · 78 values + reward</li>}
          </ul>
          <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-2 gap-y-1 text-sm text-muted-foreground md:max-lg:grid-cols-[auto_auto_auto_auto_auto_auto] lg:border-t lg:border-gap-rule lg:pt-2">
            <dt className="font-semibold text-foreground">ω</dt><dd>Original gyro reading</dd>
            <dt className="font-semibold text-gap-computed">b</dt><dd>GAP gyro bias action</dd>
            <dt className="font-semibold text-gap-estimate">e</dt><dd>Estimated gyro bias (EKF)</dd>
          </dl>
          {trainable && (
            <div className="flex flex-col items-start lg:mt-auto">
              <ModeSwitch mode={mode} onMode={onMode} />

            </div>
          )}
        </Side>
        <div className="relative min-h-0">
          <LoopDiagram {...child} align={compact ? "center" : "start"} />
        </div>
      </div>
    );
  if (tab === "bias")
    return (
      <div className={PANEL}>
        <Side title="Gyro bias (rad/s)">
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-muted-foreground lg:flex-col">
            <Key color="var(--gap-computed)">GAP gyro bias action (b)</Key>
            <Key color="var(--gap-estimate)">EKF bias estimate (e)</Key>
          </div>
          <ul className="m-0 list-disc pl-5 text-sm text-muted-foreground">
            <li>GAP updates once per second.</li>
            <li>Shading shows the ±0.06 rad/s action limit.</li>
          </ul>
          <div className="flex flex-wrap items-start gap-x-4 gap-y-1 border-t border-gap-rule pt-2 lg:mt-2">
            <strong className="w-full font-semibold">Difference (b − e)</strong>
            <Key color="var(--foreground)">x · roll</Key>
            <Key color="var(--gap-believed)">y · pitch</Key>
          </div>
        </Side>
        <div className="flex min-h-0 flex-col">
          <Lanes ep={ep} clock={clock} kinds={["bx", "by", "difference"]} className="mt-0 min-h-0 flex-1" compact={compact} />
        </div>
      </div>
    );
  return (
    <div className="h-full min-h-0">
      <MapView {...child} />
    </div>
  );
}

/** Ids shared by the tab bar and the panel. */
export function useTabIds() {
  const base = useId();
  return { tab: (t: TabId) => `${base}-tab-${t}`, panel: `${base}-panel` };
}
