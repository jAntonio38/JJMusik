import React, {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AlertCircle, AlertTriangle, Bell, Check, Info, Loader2 } from "lucide-react";
import { toast, type ToastId, type ToastItem } from "../helpers/toast";
import styles from "./Toaster.module.css";

// THE TOASTER: the app's only notification surface. Show a notice with
// `toast(...)` from helpers/toast; this component renders it. It is already
// mounted once in components/_globalContextProviders, so do not render it
// again.
//
// One compact capsule, top-centre, under the status bar, in the theme's
// inverse colours (foreground as background) so it reads as the app speaking
// over any screen. The one action (Undo / Retry / Open) uses --primary.
//
// SEVERAL AT ONCE: only the newest is shown, with a small light "N more" pill
// under it whose dots give the tones of the next few (a red dot = an error is
// waiting). Older notices are never drawn folded behind the front one, so a
// long older notice can't stick out around a short new one. Tap the notice or
// the pill, or hover with a mouse, and the stack fans out into a list where
// each notice can be read, tapped, actioned or swiped away on its own.
// Nothing expires while it is fanned out or hovered. Clearing the front one
// brings the next forward. Tap a single notice to dismiss it; swipe up to
// dismiss with the finger.
//
// ON A DYNAMIC ISLAND IPHONE (native iOS build, portrait) it IS the hardware
// island (IslandView): one pure-black shape over the camera pill, reshaped
// with clip-path. Folded it is "compact": the pill widened sideways, with the
// newest notice's icon (and +N for the stack) left of the camera and its title
// right of it (a title too long for that drops it into a "banner" with the
// whole message). A SINGLE notice never opens: it already shows everything, so
// tapping it dismisses it (a banner cut off by its line clamp unfolds in place
// on the first tap). A STACK opens on tap, or hover with a mouse, into a big
// rounded panel listing every notice with its description and action; tap a
// row to dismiss it. Swipe up on the island to put it away: folded, that
// dismisses it (the whole stack); open, it folds back up. When the last one
// goes it shrinks back into the pill. While it
// is wider than the pill it hides the iOS status bar itself (iOS draws the
// clock above the app), so app code must not hide or show it around toasts.
// Island mode needs the app drawn edge to edge (nativeSystemBars); in the
// default inset mode the top inset is 0 and it stays the capsule.
// Everywhere else it is the plain capsule.

const EMPTY: ToastItem[] = [];
// A little longer than the longest exit (the island shrinking back into the
// pill, 480ms), so the node is never removed on the animation's last frame.
const LEAVE_MS = 520;

/** Cards visible when fanned out. Older live notices wait their turn. */
const MAX_EXPANDED = 5;
/** Folded, the older cards wait behind the front one at this scale, invisible. */
const HIDDEN_SCALE = 0.92;
/** Space between the front card and the "N more" pill, and the pill's height. */
const MORE_GAP = 5;
const MORE_HEIGHT = 20;
/** Tone dots in the pill: the next few notices. */
const MORE_DOTS = 3;
/** Space between fanned-out cards. */
const GAP = 8;
/** Height used for a card before it has been measured (the one-line capsule). */
const DEFAULT_HEIGHT = 34;

type StatusBarPlugin = {
  hide?: (options?: { animation?: string }) => unknown;
  show?: (options?: { animation?: string }) => unknown;
};
type CapacitorGlobal = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: { StatusBar?: StatusBarPlugin };
};

// No Capacitor import, on purpose: the native build injects window.Capacitor
// before the bundle runs, so on the web (and in the preview, and on Android)
// this finds nothing and the Toaster is the plain capsule.
function nativeIosBridge(): CapacitorGlobal | null {
  try {
    const cap = (globalThis as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
    return cap?.isNativePlatform?.() === true && cap.getPlatform?.() === "ios" ? cap : null;
  } catch {
    return null;
  }
}

/** True inside the native iOS build. */
function isNativeIos(): boolean {
  return nativeIosBridge() !== null;
}

/**
 * Hide or show the iOS status bar (clock, signal, battery), with a fade.
 * iOS draws it ABOVE the app's pixels, so while the island is wider than the
 * camera pill the clock and battery would sit on top of it; iOS's own island
 * hides them while it is expanded, and so does this one. Every native iOS
 * build ships the StatusBar plugin; anywhere else this does nothing.
 */
function setStatusBarHidden(hidden: boolean): void {
  const plugin = nativeIosBridge()?.Plugins?.StatusBar;
  const fn = hidden ? plugin?.hide : plugin?.show;
  if (typeof fn !== "function") return;
  try {
    void Promise.resolve(fn.call(plugin, { animation: "FADE" })).catch(() => {});
  } catch {
    /* A failed native call is not worth a crash. */
  }
}

/** iOS-style resistance: follows almost 1:1 at first, then ever more reluctantly, never past `dim`. */
function rubberBand(over: number, dim: number, c = 0.55): number {
  if (dim <= 0 || over === 0) return 0;
  const sign = over < 0 ? -1 : 1;
  const a = Math.abs(over);
  return sign * (1 - 1 / ((a * c) / dim + 1)) * dim;
}

/** The real top safe-area inset in CSS px, which env() knows and JS doesn't. */
function measureSafeTop(): number {
  if (typeof document === "undefined" || !document.body) return 0;
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:0;left:0;width:0;visibility:hidden;pointer-events:none;height:env(safe-area-inset-top, 0px)";
  document.body.appendChild(probe);
  const h = probe.getBoundingClientRect().height;
  probe.remove();
  return h;
}

/**
 * Where the hardware Dynamic Island's top edge is, or null when this isn't a
 * Dynamic Island iPhone held upright.
 *
 * THE INSET ALONE IS NOT ENOUGH (ported from Dojo's fix, 2026-11-22). It
 * changes under us: the island hides the iOS status bar while it is open, and
 * on Dynamic Island phones the top inset can then drop, so the next measure
 * says "not a Dynamic Island phone" and every notice falls back to the plain
 * capsule under the pill. It can also be 0 on the very first measure, before
 * the WebView applies its insets. So the phone's screen size in points is the
 * primary test (it never changes), the inset (59pt+ on Dynamic Island phones,
 * 44–50 notched, 0 landscape; pill ~48pt above its bottom) a fallback for
 * future models, and within one orientation a found island is never dropped.
 * Native iOS only: desktop, the web and Android keep the plain capsule.
 * Like the rest of island mode it assumes the app is drawn edge to edge.
 */
const DYNAMIC_ISLAND_SCREENS: Record<string, number> = {
  "393x852": 11, // 14 Pro, 15, 15 Pro, 16
  "430x932": 11, // 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus
  "402x874": 14, // 16 Pro, 17, 17 Pro
  "440x956": 14, // 16 Pro Max, 17 Pro Max
  "420x912": 14, // Air
};

function dynamicIslandTopNow(): number | null {
  if (typeof window === "undefined") return null;
  if (window.innerHeight < window.innerWidth) return null;
  const w = Math.min(window.screen.width, window.screen.height);
  const h = Math.max(window.screen.width, window.screen.height);
  const known = DYNAMIC_ISLAND_SCREENS[`${w}x${h}`];
  if (known !== undefined) return known;
  const inset = measureSafeTop();
  return inset >= 51 ? Math.min(16, Math.max(10, Math.round(inset - 48))) : null;
}

function useDynamicIslandTop(): number | null {
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    if (!isNativeIos()) return;
    let lastPortrait: boolean | null = null;
    const update = () => {
      const portrait = window.innerHeight >= window.innerWidth;
      const next = dynamicIslandTopNow();
      // Within one orientation, never drop a Dynamic Island once found: a
      // smaller inset then only means our own hidden status bar.
      setTop((prev) => (next === null && prev !== null && portrait === lastPortrait ? prev : next));
      lastPortrait = portrait;
    };
    update();
    // The first measure can run before the WebView has its insets.
    const retries = [250, 1000].map((ms) => window.setTimeout(update, ms));
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      retries.forEach((t) => window.clearTimeout(t));
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, []);
  return top;
}

const toneIcon = (item: ToastItem): React.ReactNode => {
  if (item.icon) return item.icon;
  switch (item.tone) {
    case "success":
      return <Check size={12} strokeWidth={3} />;
    case "error":
      return <AlertCircle size={13} strokeWidth={2.5} />;
    case "warning":
      return <AlertTriangle size={12} strokeWidth={2.5} />;
    case "info":
      return <Info size={13} strokeWidth={2.5} />;
    case "loading":
      return <Loader2 size={13} className={styles.spin} />;
    default:
      return null;
  }
};

type Layout = { y: number; scale: number; opacity: number; z: number };

export interface ToasterViewProps {
  /** Live notices, oldest first (the toast store's order). */
  items: ToastItem[];
  /** Notices just dismissed, kept mounted while they animate out. */
  leavingItems?: ToastItem[];
  /** Dynamic Island shape (native iOS, portrait). */
  dynamic?: boolean;
  /** Top edge of the hardware pill in CSS px (Dynamic Island mode only). */
  islandTop?: number;
  /** Lay out where it is rendered instead of pinned to the top of the screen. */
  inline?: boolean;
  /** Start fanned out (a stack is otherwise folded until tapped or hovered). */
  defaultExpanded?: boolean;
}

/**
 * The Toaster's presentation: the given notices as a stack, in the plain
 * capsule or Dynamic Island shape. `Toaster` feeds it from the toast store;
 * it is exported so notices can be shown in a given state on their own.
 *
 * Each card sits in a "slot" that carries its place in the stack (a CSS
 * transition moves it when the stack changes). The card inside the slot
 * carries only the swipe gesture, so the two transforms never fight.
 */
export const ToasterView = (props: ToasterViewProps) =>
  props.dynamic ? <IslandView {...props} /> : <CapsuleStackView {...props} />;

/** The hardware pill's size in CSS px, and the space between rows in the open panel. */
const PILL_HEIGHT = 37;
/** Half the hardware pill's width (126px). */
const CAMERA_HALF = 63;
/**
 * How long a title may be, as a multiple of the slot right of the camera
 * (only ~90px), and still stay on the one compact row, cut off with "…".
 * Most notices are a few words; without this nearly every one dropped into the
 * two-row banner. A single cut-off notice unfolds into the banner on its first
 * tap, so nothing is lost.
 */
const TITLE_STRETCH = 1.75;
const PANEL_TOP_GAP = 6;
const PANEL_BOTTOM = 14;
const BANNER_BOTTOM = 16;

/**
 * Dynamic Island mode: the notices ARE the island. One black shape sits over
 * the hardware pill and is reshaped with clip-path between three outlines:
 * the pill itself (nothing to show, or the last notice leaving), "compact"
 * (wider than the pill, icon and +N left of the camera, title right of it)
 * and "full" (a big rounded panel listing every notice). The black matches
 * the hardware's, so the join is invisible.
 */
const IslandView = ({
  items,
  leavingItems = EMPTY,
  islandTop = 11,
  inline = false,
  defaultExpanded = false,
}: ToasterViewProps) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [hovered, setHovered] = useState(false);
  const [rowsHeight, setRowsHeight] = useState(0);

  const probeRef = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState(true);

  const list = items.slice(-MAX_EXPANDED).reverse(); // newest first
  const front = list[0] ?? null;
  const more = items.length - 1;
  // Only a STACK opens into the full panel. A single notice already shows
  // everything it has (compact or banner), so opening it would only redraw the
  // same text in another layout: tapping it dismisses it instead.
  const stacked = more > 0;
  const open = !!front && stacked && (expanded || hovered);

  // The last notice shown stays in the compact slot while the island shrinks
  // back into the pill, fading out.
  const lastFront = useRef<ToastItem | null>(null);
  if (front) lastFront.current = front;
  const shown = front ?? lastFront.current;
  const shownKey = shown ? `${shown.id}:${shown.version}` : "";

  // A single banner whose text is cut off by its line clamp: the first tap
  // unfolds it in place (same layout, just the rest of the text), the next
  // tap dismisses it.
  const bannerRef = useRef<HTMLDivElement>(null);
  const [unfoldedKey, setUnfoldedKey] = useState<string | null>(null);
  const unfolded = !!front && unfoldedKey === shownKey;

  // Swipe up anywhere on the island to put it away: a folded island is
  // dismissed (the whole stack), the open panel folds back up.
  const islandRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x0: number; y0: number; dy: number; active: boolean; t: number; ty: number } | null>(
    null,
  );
  const suppressClick = useRef(false);

  // A title that fits right of the camera stays "compact". One that would be
  // cut off makes it a "banner" instead: the island drops down below the
  // camera with the whole title (and description) wrapped over a few lines.
  // Measured with a hidden copy of the compact title, before paint.
  //
  // An ACTION stays on the one row too when it can: its pill sits left of the
  // camera next to the icon ([icon][Undo] (camera) Draft archived), with the
  // island a little wider. Measured with a hidden copy of that left cluster:
  // it must end before the camera.
  const actionProbeRef = useRef<HTMLSpanElement>(null);
  const [actionFits, setActionFits] = useState(false);
  const measure = () => {
    const el = probeRef.current;
    if (el) {
      const next = el.scrollWidth <= el.clientWidth * TITLE_STRETCH + 1;
      setFits((prev) => (prev === next ? prev : next));
    }
    const a = actionProbeRef.current;
    const isl = islandRef.current;
    const nextA = !!a && !!isl && a.offsetLeft + a.offsetWidth <= isl.clientWidth / 2 - CAMERA_HALF - 6;
    setActionFits((prev) => (prev === nextA ? prev : nextA));
  };
  useLayoutEffect(measure);
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!shown]);

  // A description, or an action whose pill won't fit left of the camera,
  // makes it a banner too: a single notice is dismissed by a tap, so
  // everything it has must show on the folded island.
  const wantsBanner = !fits || !!shown?.description || (!!shown?.action && !actionFits) || unfolded;

  // ENTRY, the exit played backwards: when a notice arrives on an empty
  // island it is first painted as the bare pill, then (two frames later, so
  // the pill has been painted) takes its real shape and the clip-path / height
  // transitions grow it out of the camera.
  const present = !!front;
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (!present) {
      setEntered(false);
      return;
    }
    let r2 = 0;
    const r1 = requestAnimationFrame(() => {
      r2 = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(r1);
      cancelAnimationFrame(r2);
    };
  }, [present]);

  const shape = !front || !entered ? "pill" : open ? "full" : wantsBanner ? "banner" : "compact";
  /** Compact with the action pill beside the icon. */
  const inlineAction = !!shown?.action && !wantsBanner && shape !== "full";

  // The open panel's height follows its rows: measured before paint, and again
  // whenever they resize (fonts loading, a page that was hidden when it rendered).
  useLayoutEffect(() => {
    const h = rowsRef.current?.offsetHeight ?? 0;
    if (h !== rowsHeight) setRowsHeight(h);
  });
  const hasRows = shape === "full";
  useEffect(() => {
    const el = rowsRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setRowsHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasRows]);

  // Nothing expires while the island is open, unfolded or under the pointer.
  const holding = open || hovered || unfolded;
  const wasHolding = useRef(false);
  useEffect(() => {
    if (holding) toast._store.pauseAll();
    else if (wasHolding.current) toast._store.resumeAll();
    wasHolding.current = holding;
  }, [holding, items.length]);

  useEffect(() => {
    if (!stacked) setExpanded(false);
  }, [stacked]);

  // While the island is wider than the pill (compact or full) the iOS status
  // bar is hidden, so the clock and battery are not drawn over it; it comes
  // back as the island shrinks into the pill, and whenever this view goes away
  // (rotation, unmount). Not for an inline island (examples, canvases).
  const hideStatusBar = !inline && shape !== "pill";
  useEffect(() => {
    if (!hideStatusBar) return;
    setStatusBarHidden(true);
    return () => setStatusBarHidden(false);
  }, [hideStatusBar]);

  // Opened by a tap: a tap anywhere else closes it.
  useEffect(() => {
    if (!expanded) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setExpanded(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [expanded]);

  if (!shown || (!front && leavingItems.length === 0)) return null;

  const height =
    shape === "full"
      ? PILL_HEIGHT + PANEL_TOP_GAP + rowsHeight + PANEL_BOTTOM
      : shape === "banner"
        ? PILL_HEIGHT + PANEL_TOP_GAP + rowsHeight + BANNER_BOTTOM
        : PILL_HEIGHT;
  const icon = toneIcon(shown) ?? <Bell size={12} strokeWidth={2.5} />;
  // A banner keeps its wrapped text while the island shrinks back into the pill.
  const showBanner = shape === "banner" || (shape === "pill" && wantsBanner);
  const showCompact = shape === "compact" || (shape === "pill" && !wantsBanner);

  /** Tap on the folded island: a stack opens; a single notice is dismissed (or unfolded first if cut off). */
  const onFoldedTap = () => {
    if (!front) return;
    if (stacked) {
      setExpanded(true);
      return;
    }
    let clipped = false;
    if (shape === "compact") {
      // The title on the row ends in "…".
      const p = probeRef.current;
      clipped = !!p && p.scrollWidth > p.clientWidth + 1;
    } else {
      const b = bannerRef.current;
      clipped =
        !!b &&
        Array.from(b.children).some((c) => (c as HTMLElement).scrollHeight > (c as HTMLElement).clientHeight + 1);
    }
    if (clipped && !unfolded) setUnfoldedKey(shownKey);
    else toast.dismiss(front.id);
  };
  const foldedTitle = stacked ? "Show notifications" : "Dismiss";

  // --- Swipe up to put the island away ---
  const setDragStyle = (dy: number) => {
    const el = islandRef.current;
    if (!el) return;
    if (dy === 0) {
      el.style.transitionProperty = "";
      el.style.transform = "";
      return;
    }
    el.style.transitionProperty = "clip-path, height";
    if (dy < 0) {
      // Up: shrink toward the camera, following the finger.
      const p = clamp01(-dy / DRAG_DIST);
      el.style.transform = `translateY(${dy * 0.3}px) scale(${1 - 0.12 * p}, ${1 - 0.3 * p})`;
    } else {
      // Down: a little reluctant stretch, nothing to do.
      const k = rubberBand(dy, 80) / 80;
      el.style.transform = `translateY(${k * 10}px) scale(${1 + k * 0.03}, ${1 + k * 0.06})`;
    }
  };
  const onDragDown = (e: React.PointerEvent) => {
    if (!front || (e.pointerType === "mouse" && e.button !== 0)) return;
    suppressClick.current = false;
    drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dy: 0, active: false, t: e.timeStamp, ty: 0 };
  };
  const onDragMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dy = e.clientY - d.y0;
    if (!d.active) {
      if (Math.abs(dy) < DRAG_SLOP || Math.abs(dy) < Math.abs(e.clientX - d.x0)) return;
      d.active = true;
      islandRef.current?.setPointerCapture(e.pointerId);
    }
    d.dy = dy;
    d.t = e.timeStamp;
    d.ty = dy;
    setDragStyle(dy);
  };
  const onDragEnd = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.active) return;
    suppressClick.current = true;
    const fast = d.dy < -12 && e.timeStamp - d.t < 80 && d.dy < -DRAG_DIST * 0.2;
    const away = e.type !== "pointercancel" && (d.dy < -DRAG_DIST * 0.5 || fast);
    setDragStyle(0);
    if (!away) return;
    if (open) {
      setExpanded(false);
      setHovered(false);
    } else if (stacked) {
      toast.dismiss();
    } else if (front) {
      toast.dismiss(front.id);
    }
  };

  return (
    <div
      ref={rootRef}
      className={[styles.islandRoot, inline ? styles.islandInline : ""].join(" ")}
      style={{ "--toast-island-top": `${islandTop}px` } as React.CSSProperties}
      aria-live="polite"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setHovered(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") setHovered(false);
      }}
    >
      <div
        ref={islandRef}
        className={[
          styles.island,
          styles[`island_${shape}`],
          inlineAction && shape !== "banner" ? styles.island_wide : "",
        ].join(" ")}
        style={{ height }}
        onPointerDown={onDragDown}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
        onClickCapture={(e) => {
          // The click that ends a swipe is not a tap.
          if (suppressClick.current) {
            suppressClick.current = false;
            e.stopPropagation();
            e.preventDefault();
          }
        }}
      >
        <span ref={probeRef} className={`${styles.compactTitle} ${styles.compactProbe}`} aria-hidden>
          {shown.title}
        </span>
        {shown.action && (
          // Hidden copy of the left cluster with the action pill, at the wide
          // island's inset, measured to decide whether the action fits there.
          <span
            ref={actionProbeRef}
            className={`${styles.compactLeft} ${styles.compactLeftProbe} ${styles.compactProbe}`}
            aria-hidden
          >
            <span className={styles.islandIcon}>{icon}</span>
            {more > 0 && <span className={styles.compactCount}>+{more}</span>}
            <span className={styles.compactAction}>{shown.action.label}</span>
          </span>
        )}

        {showBanner && (
          <>
            <button
              type="button"
              key={`top:${shown.id}:${shown.version}`}
              className={[styles.compact, front ? "" : styles.compactLeaving].join(" ")}
              onClick={onFoldedTap}
              tabIndex={-1}
              aria-hidden
            >
              <span className={styles.compactLeft}>
                <span className={`${styles.islandIcon} ${styles[`islandIcon_${shown.tone}`] ?? ""}`}>{icon}</span>
                {more > 0 && <span className={styles.compactCount}>+{more}</span>}
              </span>
            </button>
            {shown.action && (
              <button
                type="button"
                className={[styles.bannerAction, front ? "" : styles.compactLeaving].join(" ")}
                onClick={() => {
                  shown.action?.onClick();
                  toast.dismiss(shown.id);
                }}
              >
                {shown.action.label}
              </button>
            )}
          </>
        )}

        {showCompact && (
          <button
            type="button"
            key={`${shown.id}:${shown.version}`}
            className={[styles.compact, front ? "" : styles.compactLeaving].join(" ")}
            onClick={onFoldedTap}
            tabIndex={front ? 0 : -1}
            role={shown.tone === "error" ? "alert" : "status"}
            title={foldedTitle}
          >
            {!inlineAction && (
              <span className={styles.compactLeft}>
                <span className={`${styles.islandIcon} ${styles[`islandIcon_${shown.tone}`] ?? ""}`}>{icon}</span>
                {more > 0 && <span className={styles.compactCount}>+{more}</span>}
              </span>
            )}
            <span className={styles.compactTitle}>{shown.title}</span>
          </button>
        )}

        {showCompact && inlineAction && shown.action && (
          // Its own layer over the compact button (a button can't hold a
          // button): tapping the icon side still counts as tapping the notice.
          <div
            key={`lead:${shown.id}:${shown.version}`}
            className={[styles.compactLeft, styles.compactLead, front ? "" : styles.compactLeaving].join(" ")}
            onClick={onFoldedTap}
          >
            <span className={`${styles.islandIcon} ${styles[`islandIcon_${shown.tone}`] ?? ""}`}>{icon}</span>
            {more > 0 && <span className={styles.compactCount}>+{more}</span>}
            <button
              type="button"
              className={styles.compactAction}
              onClick={(e) => {
                e.stopPropagation();
                shown.action?.onClick();
                toast.dismiss(shown.id);
              }}
            >
              {shown.action.label}
            </button>
          </div>
        )}

        {shape === "full" && (
          <>
            <span className={styles.panelFlank}>
              {items.length > 1 ? `${items.length} notifications` : ""}
            </span>
            {items.length > 1 && (
              <button type="button" className={styles.panelClearAll} onClick={() => toast.dismiss()}>
                Clear all
              </button>
            )}
          </>
        )}

        <div ref={rowsRef} className={styles.panelRows}>
          {showBanner && (
            <div
              ref={bannerRef}
              key={`banner:${shown.id}:${shown.version}`}
              className={[
                styles.banner,
                unfolded ? styles.bannerUnfolded : "",
                front ? "" : styles.compactLeaving,
              ].join(" ")}
              role={shown.tone === "error" ? "alert" : "status"}
              title={foldedTitle}
              onClick={onFoldedTap}
            >
              <span className={styles.bannerTitle}>{shown.title}</span>
              {shown.description && <span className={styles.bannerDescription}>{shown.description}</span>}
            </div>
          )}
          {open &&
            list.map((it, i) => (
              <React.Fragment key={`${it.id}:${it.version}`}>
                {i > 0 && <span className={styles.panelSep} />}
                <IslandRow item={it} />
              </React.Fragment>
            ))}
        </div>
      </div>
    </div>
  );
};

/** One notice in the open island panel. Tap it to dismiss it. */
const IslandRow = ({ item }: { item: ToastItem }) => {
  const icon = toneIcon(item) ?? <Bell size={12} strokeWidth={2.5} />;
  return (
    <div
      className={styles.panelRow}
      role={item.tone === "error" ? "alert" : "status"}
      title="Dismiss"
      onClick={() => toast.dismiss(item.id)}
    >
      <span className={`${styles.islandIcon} ${styles[`islandIcon_${item.tone}`] ?? ""}`}>{icon}</span>
      <span className={styles.panelText}>
        <span className={styles.panelTitle}>{item.title}</span>
        {item.description && <span className={styles.panelDescription}>{item.description}</span>}
      </span>
      {item.action && (
        <button
          type="button"
          className={styles.panelAction}
          onClick={(e) => {
            e.stopPropagation();
            item.action?.onClick();
            toast.dismiss(item.id);
          }}
        >
          {item.action.label}
        </button>
      )}
    </div>
  );
};

/** The plain capsule stack (every screen except a Dynamic Island iPhone). */
const CapsuleStackView = ({
  items,
  leavingItems = EMPTY,
  dynamic = false,
  islandTop = 11,
  inline = false,
  defaultExpanded = false,
}: ToasterViewProps) => {
  const regionRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [hovered, setHovered] = useState(false);
  const [heights, setHeights] = useState<Record<string, number>>({});

  const shown = items.slice(-MAX_EXPANDED).reverse(); // newest first
  const stacked = shown.length > 1;
  const open = stacked && (expanded || hovered);
  const holding = hovered || open;
  const holdingRef = useRef(holding);
  holdingRef.current = holding;

  const heightOf = (id: ToastId) => heights[String(id)] ?? DEFAULT_HEIGHT;
  const frontHeight = shown.length ? heightOf(shown[0].id) : 0;

  // Where every visible card goes. Folded, only the front card shows; the
  // older ones wait behind it, scaled down and invisible, so they can fade up
  // into its place when it is cleared. Fanned out, they simply list downward.
  const layouts = new Map<string, Layout>();
  let listed = 0;
  shown.forEach((it, i) => {
    const h = heightOf(it.id);
    const z = MAX_EXPANDED - i;
    if (open) {
      layouts.set(String(it.id), { y: listed, scale: 1, opacity: 1, z });
      listed += h + GAP;
    } else if (i === 0) {
      layouts.set(String(it.id), { y: 0, scale: 1, opacity: 1, z });
    } else {
      layouts.set(String(it.id), { y: 0, scale: HIDDEN_SCALE, opacity: 0, z });
    }
  });
  const stackHeight = open
    ? Math.max(0, listed - GAP)
    : frontHeight + (stacked ? MORE_GAP + MORE_HEIGHT : 0);

  // The "N more" pill: how many notices wait behind the front one. The last
  // count is kept while the pill fades out, so it never reads "0 more".
  const moreCount = items.length - 1;
  const lastMore = useRef({ count: 0, dots: [] as ToastItem[] });
  if (moreCount > 0) lastMore.current = { count: moreCount, dots: shown.slice(1, 1 + MORE_DOTS) };
  const showMore = stacked && !open;

  // A dismissed card animates out from wherever it last stood.
  const lastLayout = useRef(new Map<string, Layout>());
  layouts.forEach((l, id) => lastLayout.current.set(id, l));
  useEffect(() => {
    const keep = new Set([...items, ...leavingItems].map((i) => String(i.id)));
    lastLayout.current.forEach((_, id) => {
      if (!keep.has(id)) lastLayout.current.delete(id);
    });
  });

  // Measure every card (offsetHeight ignores the stack's scale). Only commits
  // when something actually changed, so it settles after one pass.
  useLayoutEffect(() => {
    const region = regionRef.current;
    if (!region) return;
    const next: Record<string, number> = {};
    let changed = false;
    region.querySelectorAll<HTMLElement>("[data-toast-slot]").forEach((slot) => {
      const id = slot.dataset.toastSlot!;
      const card = slot.firstElementChild as HTMLElement | null;
      if (!card) return;
      next[id] = card.offsetHeight;
      if (heights[id] !== next[id]) changed = true;
    });
    if (changed) setHeights((prev) => ({ ...prev, ...next }));
  });

  // Nothing expires while the reader is looking at the stack. Resume only on
  // the way out of holding, so a timer a swipe has paused isn't restarted.
  const wasHolding = useRef(false);
  useEffect(() => {
    if (holding) toast._store.pauseAll();
    else if (wasHolding.current) toast._store.resumeAll();
    wasHolding.current = holding;
  }, [holding, items.length]);

  useEffect(() => {
    if (!stacked) setExpanded(false);
  }, [stacked]);

  // Fanned out by a tap: a tap anywhere else folds it back up.
  useEffect(() => {
    if (!expanded) return;
    const onDown = (e: PointerEvent) => {
      if (!regionRef.current?.contains(e.target as Node)) setExpanded(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [expanded]);

  const entries = [
    ...shown.map((it, i) => ({ it, i, leaving: false, layout: layouts.get(String(it.id))! })),
    ...leavingItems
      .filter((it) => lastLayout.current.has(String(it.id)))
      .map((it) => ({ it, i: -1, leaving: true, layout: lastLayout.current.get(String(it.id))! })),
  ];

  return (
    <div
      ref={regionRef}
      className={[
        styles.region,
        dynamic ? styles.dynamic : "",
        inline ? styles.inline : "",
        open ? styles.open : "",
      ].join(" ")}
      style={
        {
          ...(dynamic ? { "--toast-island-top": `${islandTop}px` } : {}),
          // Inline, the region is sized to the stack; in Dynamic Island mode it
          // also keeps the room above the card where the neck reaches the pill.
          ...(inline ? { height: stackHeight + (dynamic ? islandTop + 34 : 0) } : {}),
        } as React.CSSProperties
      }
      aria-live="polite"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setHovered(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") setHovered(false);
      }}
    >
      {entries.map(({ it, i, leaving, layout }) => (
        <div
          key={`${it.id}:${it.version}`}
          data-toast-slot={String(it.id)}
          className={styles.slot}
          style={{
            transform: `translateY(${layout.y}px) scale(${layout.scale})`,
            opacity: layout.opacity,
            zIndex: layout.z,
          }}
        >
          <ToastCard
            item={it}
            leaving={leaving}
            dynamic={dynamic}
            front={i === 0}
            behind={!leaving && !open && i > 0}
            interactive={!leaving && (open || i === 0) && layout.opacity > 0}
            title={i === 0 && stacked && !open ? "Show all" : "Dismiss"}
            onTap={() => {
              if (stacked && !open) setExpanded(true);
              else toast.dismiss(it.id);
            }}
            held={() => holdingRef.current}
          />
        </div>
      ))}
      {shown.length > 0 && (
        <button
          type="button"
          className={[styles.more, showMore ? "" : styles.moreHidden].join(" ")}
          style={{ transform: `translate(-50%, ${frontHeight + MORE_GAP}px)` }}
          tabIndex={showMore ? 0 : -1}
          aria-hidden={!showMore || undefined}
          aria-label={`Show ${lastMore.current.count} more notifications`}
          onClick={() => setExpanded(true)}
        >
          {lastMore.current.dots.map((it) => (
            <span key={String(it.id)} className={`${styles.moreDot} ${styles[`dot_${it.tone}`] ?? ""}`} />
          ))}
          {lastMore.current.count} more
        </button>
      )}
    </div>
  );
};

/**
 * Renders every notice raised with `toast(...)`. Already mounted in
 * components/_globalContextProviders: do not render it again.
 */
export const Toaster = ({ inline = false }: { inline?: boolean }) => {
  const items = useSyncExternalStore(toast._store.subscribe, toast._store.getSnapshot, () => EMPTY);

  // Keep each dismissed notice mounted for its exit animation. Decided DURING
  // render: storing the leaving notice in state from an effect commits one
  // frame without it before the exit starts, a visible blink.
  const prevItems = useRef<ToastItem[]>(EMPTY);
  const leaving = useRef(new Map<string, { item: ToastItem; since: number }>());
  const [tick, bump] = useReducer((n: number) => n + 1, 0);
  const liveIds = new Set(items.map((i) => String(i.id)));
  const now = Date.now();
  for (const p of prevItems.current) {
    const id = String(p.id);
    if (!liveIds.has(id) && !leaving.current.has(id)) leaving.current.set(id, { item: p, since: now });
  }
  leaving.current.forEach((v, id) => {
    if (liveIds.has(id) || now - v.since >= LEAVE_MS) leaving.current.delete(id);
  });
  prevItems.current = items;
  const leavingItems = [...leaving.current.values()].map((v) => v.item);
  useEffect(() => {
    if (!leavingItems.length) return;
    const t = setTimeout(bump, LEAVE_MS);
    return () => clearTimeout(t);
  }, [leavingItems.length, tick]);

  const islandTop = useDynamicIslandTop();

  return (
    <ToasterView
      items={items}
      leavingItems={leavingItems}
      dynamic={islandTop !== null}
      islandTop={islandTop ?? undefined}
      inline={inline}
    />
  );
};

/** Finger travel (px, upward) that takes a card all the way to its dismissed shape. */
const DRAG_DIST = 64;
/** Movement before a press becomes a drag, so taps on the card and its action still work. */
const DRAG_SLOP = 6;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * One notice. SWIPE UP TO DISMISS, DRIVEN BY THE FINGER: the card's position
 * is a single number, `y` (how far the finger has travelled, negative is up),
 * and its shape is a pure function of it. Release hands `y` to a spring seeded
 * with the finger's velocity: past half way or flicked up, it finishes the
 * dismiss; otherwise it springs home. Transforms are written straight to the
 * element on every frame; React only learns when the drag starts and ends.
 */
const ToastCard = ({
  item,
  leaving,
  dynamic,
  front,
  behind,
  interactive,
  title,
  onTap,
  held,
}: {
  item: ToastItem;
  leaving: boolean;
  dynamic: boolean;
  /** Newest card: in Dynamic Island mode, the one joined to the pill. */
  front: boolean;
  /** Folded behind the front card: just an edge, text hidden. */
  behind: boolean;
  /** Can be tapped and swiped (the front card, or any card when fanned out). */
  interactive: boolean;
  title: string;
  onTap: () => void;
  /** Whether the stack is holding every timer (fanned out / hovered). */
  held: () => boolean;
}) => {
  const icon = toneIcon(item);
  const toneClass = styles[`tone_${item.tone}`] ?? "";
  const ref = useRef<HTMLDivElement>(null);
  /** Once touched, the entrance animation is retired so it can't replay or fight the finger. */
  const [handled, setHandled] = useState(false);
  /** Swiped away: the exit animation must not replay over the spot the finger left it. */
  const [swiped, setSwiped] = useState(false);
  const dynamicRef = useRef(dynamic);
  dynamicRef.current = dynamic;
  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;
  const heldRef = useRef(held);
  heldRef.current = held;
  const suppressClick = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let y = 0;
    let dismissTarget = -DRAG_DIST;
    let frame: number | null = null;
    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let dragging = false;
    let samples: Array<{ t: number; y: number }> = [];

    /** The whole look of the card as a function of finger travel. */
    const apply = (v: number) => {
      if (dynamicRef.current) {
        if (v <= 0) {
          // Up: shrink back toward the pill, exactly the exit's end state at p = 1.
          const p = clamp01(-v / DRAG_DIST);
          el.style.transform = `translateY(${-34 * p}px) scale(${lerp(1, 0.33, p)}, ${lerp(1, 0.4, p)})`;
          el.style.setProperty("--toast-content-opacity", String(clamp01(1 - p * 2.2)));
        } else {
          // Down: the island stretches out of the pill, ever more reluctantly.
          const k = rubberBand(v, 80) / 80;
          el.style.transform = `translateY(${k * 22}px) scale(${1 + k * 0.06}, ${1 + k * 0.14})`;
          el.style.setProperty("--toast-content-opacity", "1");
        }
        el.style.opacity = "";
      } else {
        if (v <= 0) {
          // Up: follow the finger 1:1, shrinking and fading as it goes.
          const p = clamp01(-v / DRAG_DIST);
          el.style.transform = `translateY(${v}px) scale(${1 - 0.12 * p})`;
          el.style.opacity = String(1 - 0.85 * p);
        } else {
          const r = rubberBand(v, 80) * 0.5;
          el.style.transform = `translateY(${r}px) scale(${1 + (r / 40) * 0.04})`;
          el.style.opacity = "";
        }
        el.style.setProperty("--toast-content-opacity", "1");
      }
    };

    const stop = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
    };

    /** Damped spring from the current y to `target`, starting at `v0` px/ms. */
    const springTo = (target: number, v0: number, zeta: number, onDone: () => void) => {
      stop();
      const k = 420;
      const c = 2 * Math.sqrt(k) * zeta;
      let vel = v0 * 1000;
      let last = performance.now();
      const step = (now: number) => {
        const dt = Math.min(0.032, (now - last) / 1000);
        last = now;
        for (let i = 0; i < 4; i++) {
          const a = -k * (y - target) - c * vel;
          vel += a * (dt / 4);
          y += vel * (dt / 4);
        }
        const arrived = Math.abs(y - target) < 0.5 && Math.abs(vel) < 15;
        // Going away, there is nothing to settle: done the moment it gets there.
        const passed = target < 0 && y <= target + 0.5;
        if (arrived || passed) {
          y = target;
          apply(y);
          frame = null;
          onDone();
          return;
        }
        apply(y);
        frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    };

    const velocity = () => {
      if (samples.length < 2) return 0;
      const a = samples[0];
      const b = samples[samples.length - 1];
      const dt = b.t - a.t;
      if (dt < 8 || performance.now() - b.t > 60) return 0;
      return (b.y - a.y) / dt;
    };

    const onDown = (e: PointerEvent) => {
      if (pointerId !== null || (e.pointerType === "mouse" && e.button !== 0)) return;
      if (!interactiveRef.current || el.classList.contains(styles.leaving)) return;
      pointerId = e.pointerId;
      stop();
      // Catching it mid-spring continues from where it is, with no slop.
      dragging = y !== 0;
      startX = e.clientX;
      startY = e.clientY - y;
      samples = [{ t: performance.now(), y: e.clientY }];
      if (dragging) el.setPointerCapture(e.pointerId);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const dy = e.clientY - startY;
      if (!dragging) {
        const dx = e.clientX - startX;
        if (Math.abs(dy) < DRAG_SLOP || Math.abs(dy) < Math.abs(dx)) return;
        dragging = true;
        // Measured before any transform: how far up "fully off screen" is.
        if (!dynamicRef.current) dismissTarget = -(el.getBoundingClientRect().bottom + 24);
        else dismissTarget = -DRAG_DIST;
        setHandled(true);
        toast._store.pause(item.id);
        try {
          // Captured only now, so a plain tap on the action button still clicks it.
          el.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      }
      suppressClick.current = true;
      y = dy;
      const now = performance.now();
      samples.push({ t: now, y: e.clientY });
      while (samples.length > 2 && now - samples[0].t > 100) samples.shift();
      apply(y);
    };

    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      pointerId = null;
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      if (!dragging) return;
      dragging = false;
      const vy = e.type === "pointercancel" ? 0 : velocity();
      const p = clamp01(-y / DRAG_DIST);
      if (p > 0.5 || (vy < -0.35 && y < 0)) {
        setSwiped(true);
        springTo(dismissTarget, Math.min(vy, 0), 1, () => toast.dismiss(item.id));
      } else {
        springTo(0, vy, 0.72, () => {
          el.style.transform = "";
          el.style.opacity = "";
          el.style.removeProperty("--toast-content-opacity");
          if (!heldRef.current()) toast._store.resume(item.id);
        });
      }
    };

    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    return () => {
      stop();
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
    };
  }, [item.id]);

  return (
    <div
      ref={ref}
      role={item.tone === "error" ? "alert" : "status"}
      className={[
        styles.toast,
        toneClass,
        item.description ? styles.twoLine : "",
        item.action ? "" : styles.noAction,
        icon ? "" : styles.noIcon,
        leaving ? styles.leaving : "",
        handled ? styles.handled : "",
        swiped ? styles.swiped : "",
        front ? styles.front : "",
        behind ? styles.behind : "",
      ].join(" ")}
      title={title}
      aria-hidden={behind || undefined}
      // A drag ends in a click on whatever it started over; that click is not a tap.
      onClickCapture={(e) => {
        if (!suppressClick.current) return;
        suppressClick.current = false;
        e.stopPropagation();
        e.preventDefault();
      }}
      onPointerDown={() => {
        suppressClick.current = false;
      }}
      onClick={() => {
        if (interactiveRef.current) onTap();
      }}
    >
      <span className={`${styles.fillet} ${styles.filletLeft}`} aria-hidden />
      <span className={`${styles.fillet} ${styles.filletRight}`} aria-hidden />
      {icon && <span className={styles.icon}>{icon}</span>}
      <span className={styles.text}>
        <span className={styles.title}>{item.title}</span>
        {item.description && <span className={styles.description}>{item.description}</span>}
      </span>
      {item.action && (
        <>
          <span className={styles.divider} />
          <button
            type="button"
            className={styles.action}
            onClick={(e) => {
              e.stopPropagation();
              item.action?.onClick();
              toast.dismiss(item.id);
            }}
          >
            {item.action.label}
          </button>
        </>
      )}
    </div>
  );
};
