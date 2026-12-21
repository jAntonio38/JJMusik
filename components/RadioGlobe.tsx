import { useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { countryAt, getWorld, toVec } from "../helpers/globe";
import type { Station } from "../helpers/usePlayer";
import styles from "./RadioGlobe.module.css";

const RAD = Math.PI / 180;
const MIN_ZOOM = 1;
const MAX_ZOOM = 14;

export interface GlobeView {
  lat: number;
  lon: number;
  zoom: number;
}

export interface GlobeHandle {
  flyTo: (lat: number, lon: number, zoom?: number, turns?: number) => void;
  zoomTo: (zoom: number) => void;
  view: () => GlobeView;
}

interface Props {
  ref?: React.Ref<GlobeHandle>;
  stations: Station[];
  selected: Station | null;
  playing: boolean;
  loading: boolean;
  /** País cuyos puntos se iluminan. */
  highlight: string | null;
  start: GlobeView;
  onPick: (s: Station) => void;
  onCountry: (cc: string) => void;
  /** Cuando el planeta se queda quieto. */
  onRest: (v: GlobeView) => void;
}

const clampLat = (v: number) => Math.max(-85, Math.min(85, v));
const wrapLon = (v: number) => ((((v + 180) % 360) + 360) % 360) - 180;
const clampZoom = (v: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v));
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/**
 * El planeta del centro del vinilo: tierra en puntos, fronteras tenues y cada emisora
 * como una luz. Solo se dibuja cuando algo se mueve, para no gastar batería.
 */
export const RadioGlobe = ({ ref, stations, selected, playing, loading, highlight, start, onPick, onCountry, onRest }: Props) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  const view = useRef<GlobeView>({ ...start });
  const raf = useRef(0);
  const anim = useRef<((now: number) => boolean) | null>(null);
  const size = useRef(0);
  const colors = useRef({ land: "#888", line: "#666", star: "#f39", sea: "#111", hot: "#f39" });
  const rest = useRef(0);

  const points = useMemo(() => {
    const list = stations.filter((s) => s.lat !== undefined && s.lon !== undefined);
    const xyz = new Float32Array(list.length * 3);
    list.forEach((s, i) => toVec(s.lat!, s.lon!, xyz, i * 3));
    return { list, xyz };
  }, [stations]);

  const latest = useRef({ points, selected, highlight, onPick, onCountry, onRest });
  latest.current = { points, selected, highlight, onPick, onCountry, onRest };

  /** Matriz de giro: derecha, arriba y hacia quien mira. */
  const basis = () => {
    const { lat, lon } = view.current;
    const sa = Math.sin(lon * RAD), ca = Math.cos(lon * RAD);
    const sb = Math.sin(lat * RAD), cb = Math.cos(lat * RAD);
    return [-sa, ca, -sb * ca, -sb * sa, cb, cb * ca, cb * sa, sb];
  };

  const paint = () => {
    const cv = canvasRef.current;
    const g = cv?.getContext("2d");
    if (!cv || !g || !size.current) return;
    const S = size.current;
    const c = S / 2;
    const dpr = cv.width / S;
    const zoom = view.current.zoom;
    const R = c * 0.965 * zoom;
    const [rx, ry, ux, uy, uz, zx, zy, zz] = basis();
    const col = colors.current;
    const W = getWorld();
    const { points: pts, selected: sel, highlight: hl } = latest.current;

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalAlpha = 1;
    g.clearRect(0, 0, S, S);
    g.fillStyle = col.sea;
    g.beginPath();
    g.arc(c, c, Math.min(R, c), 0, Math.PI * 2);
    g.fill();

    // Fronteras y costas
    g.strokeStyle = col.line;
    g.lineWidth = zoom > 4 ? 1.1 : 0.8;
    g.globalAlpha = Math.min(0.55, 0.22 + zoom * 0.05);
    g.beginPath();
    for (const l of W.lines) {
      let pen = false;
      for (let i = 0; i < l.length; i += 3) {
        const x = l[i], y = l[i + 1], z = l[i + 2];
        const px = c + (rx * x + ry * y) * R;
        const py = c - (ux * x + uy * y + uz * z) * R;
        const ok = zx * x + zy * y + zz * z > 0.02 && px > -40 && py > -40 && px < S + 40 && py < S + 40;
        if (ok && pen) g.lineTo(px, py);
        else if (ok) g.moveTo(px, py);
        pen = ok;
      }
    }
    g.stroke();

    // Tierra
    const fine = zoom >= 1.7;
    const r = Math.min(2.6, fine ? 0.72 + zoom * 0.17 : 0.95 + zoom * 0.16);
    const hot = hl ? W.codes.indexOf(hl) : -1;
    const near = new Path2D();
    const far = new Path2D();
    const lit = new Path2D();
    for (let i = 0; i < W.dotCc.length; i++) {
      if (!fine && !W.coarse[i]) continue;
      const x = W.dots[i * 3], y = W.dots[i * 3 + 1], z = W.dots[i * 3 + 2];
      const d = zx * x + zy * y + zz * z;
      if (d <= 0.03) continue;
      const px = c + (rx * x + ry * y) * R;
      const py = c - (ux * x + uy * y + uz * z) * R;
      if (px < -3 || py < -3 || px > S + 3 || py > S + 3) continue;
      const path = W.dotCc[i] === hot ? lit : d > 0.45 ? near : far;
      path.moveTo(px + r, py);
      path.arc(px, py, r, 0, Math.PI * 2);
    }
    g.fillStyle = col.land;
    g.globalAlpha = 0.3;
    g.fill(far);
    g.globalAlpha = 0.6;
    g.fill(near);
    g.fillStyle = col.hot;
    g.globalAlpha = 0.95;
    g.fill(lit);

    // Emisoras: una aureola y su luz
    const glow = new Path2D();
    const core = new Path2D();
    const base = Math.min(3.6, 1.45 + zoom * 0.17);
    for (let i = 0; i < pts.list.length; i++) {
      const x = pts.xyz[i * 3], y = pts.xyz[i * 3 + 1], z = pts.xyz[i * 3 + 2];
      if (zx * x + zy * y + zz * z <= 0.05) continue;
      const px = c + (rx * x + ry * y) * R;
      const py = c - (ux * x + uy * y + uz * z) * R;
      if (px < -8 || py < -8 || px > S + 8 || py > S + 8) continue;
      const rr = base * ((pts.list[i].clicks ?? 0) > 150 ? 1.35 : 1);
      glow.moveTo(px + rr * 2.1, py);
      glow.arc(px, py, rr * 2.1, 0, Math.PI * 2);
      core.moveTo(px + rr, py);
      core.arc(px, py, rr, 0, Math.PI * 2);
    }
    g.fillStyle = col.star;
    g.globalAlpha = 0.18;
    g.fill(glow);
    g.globalAlpha = 1;
    g.fill(core);
    // Un borde fino para que no se fundan donde hay muchas juntas.
    if (zoom > 2) {
      g.strokeStyle = col.sea;
      g.lineWidth = 0.7;
      g.stroke(core);
    }

    // La emisora sintonizada va aparte (late con CSS, sin redibujar el mapa).
    const mk = markerRef.current;
    if (mk) {
      let show = false;
      if (sel?.lat !== undefined && sel.lon !== undefined) {
        const v = new Float32Array(3);
        toVec(sel.lat, sel.lon, v, 0);
        const px = (rx * v[0] + ry * v[1]) * R;
        const py = -(ux * v[0] + uy * v[1] + uz * v[2]) * R;
        show = zx * v[0] + zy * v[1] + zz * v[2] > 0.05 && Math.hypot(px, py) < c - 4;
        if (show) mk.style.transform = `translate(${c + px}px, ${c + py}px)`;
      }
      mk.style.opacity = show ? "1" : "0";
    }
  };

  const tick = (now: number) => {
    raf.current = 0;
    const go = anim.current;
    if (go && !go(now)) anim.current = null;
    paint();
    if (anim.current) draw();
    else {
      window.clearTimeout(rest.current);
      rest.current = window.setTimeout(() => latest.current.onRest({ ...view.current }), 450);
    }
  };
  const tickRef = useRef(tick);
  tickRef.current = tick;
  const draw = () => {
    if (!raf.current) raf.current = requestAnimationFrame((t) => tickRef.current(t));
  };

  const flyTo = (lat: number, lon: number, zoom?: number, turns = 0) => {
    const from = { ...view.current };
    const to = clampZoom(zoom ?? from.zoom);
    const dLat = clampLat(lat) - from.lat;
    const dLon = wrapLon(lon - from.lon) + turns * 360;
    const far = Math.min(1, Math.hypot(dLat, wrapLon(dLon)) / 60);
    if (reduced()) {
      view.current = { lat: clampLat(lat), lon: wrapLon(lon), zoom: to };
      anim.current = null;
      draw();
      return;
    }
    const ms = turns ? 2600 : 380 + far * 750;
    // En los viajes largos se aleja un poco a mitad de camino.
    const dip = turns ? 1 : far * 0.5;
    let t0 = 0;
    anim.current = (now) => {
      t0 ||= now;
      const t = Math.min(1, (now - t0) / ms);
      const k = turns ? 1 - (1 - t) ** 3 : ease(t);
      const direct = from.zoom * (to / from.zoom) ** k;
      const wide = direct ** (1 - dip * Math.sin(Math.PI * Math.min(1, t)));
      view.current = {
        lat: clampLat(from.lat + dLat * k),
        lon: wrapLon(from.lon + dLon * k),
        zoom: clampZoom(wide),
      };
      return t < 1;
    };
    draw();
  };

  useImperativeHandle(ref, () => ({
    flyTo,
    zoomTo: (z) => flyTo(view.current.lat, view.current.lon, z),
    view: () => ({ ...view.current }),
  }));

  // Tamaño y colores del tema
  useEffect(() => {
    const cv = canvasRef.current!;
    const readColors = () => {
      const probe = document.createElement("span");
      cv.parentElement!.append(probe);
      const get = (v: string) => {
        probe.style.color = v;
        return getComputedStyle(probe).color;
      };
      colors.current = {
        land: get("color-mix(in srgb, var(--foreground) 62%, var(--background))"),
        line: get("var(--foreground)"),
        star: get("var(--primary)"),
        hot: get("color-mix(in srgb, var(--accent) 70%, var(--foreground))"),
        sea: get("color-mix(in srgb, var(--accent) 9%, var(--background))"),
      };
      probe.remove();
      draw();
    };
    const fit = () => {
      const s = cv.clientWidth;
      if (!s) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      size.current = s;
      cv.width = cv.height = Math.round(s * dpr);
      draw();
    };
    const ro = new ResizeObserver(fit);
    ro.observe(cv);
    const mo = new MutationObserver(readColors);
    mo.observe(document.documentElement, { attributes: true });
    fit();
    readColors();
    return () => {
      ro.disconnect();
      mo.disconnect();
      cancelAnimationFrame(raf.current);
      raf.current = 0;
      window.clearTimeout(rest.current);
    };
    // Solo al montar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, selected, highlight]);

  // Gestos: girar con un dedo (con inercia), acercar con dos y tocar para sintonizar.
  useEffect(() => {
    const cv = canvasRef.current!;
    const fingers = new Map<number, { x: number; y: number }>();
    let moved = 0;
    let downAt = 0;
    let multi = false;
    let vx = 0;
    let vy = 0;
    let lastMove = 0;
    let pinch = 0;

    const turn = (dx: number, dy: number) => {
      const v = view.current;
      const k = 1 / ((size.current / 2) * v.zoom * RAD);
      v.lon = wrapLon(v.lon - (dx * k) / Math.max(0.35, Math.cos(v.lat * RAD)));
      v.lat = clampLat(v.lat + dy * k);
    };
    const spread = () => {
      const [a, b] = [...fingers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const tap = (e: PointerEvent) => {
      const box = cv.getBoundingClientRect();
      const c = size.current / 2;
      const X = e.clientX - box.left - c;
      const Y = e.clientY - box.top - c;
      if (Math.hypot(X, Y) > c) return;
      const R = c * 0.965 * view.current.zoom;
      const [rx, ry, ux, uy, uz, zx, zy, zz] = basis();
      const { list, xyz } = latest.current.points;
      let best = 26;
      let hit: Station | null = null;
      for (let i = 0; i < list.length; i++) {
        const x = xyz[i * 3], y = xyz[i * 3 + 1], z = xyz[i * 3 + 2];
        if (zx * x + zy * y + zz * z <= 0.05) continue;
        const d = Math.hypot((rx * x + ry * y) * R - X, -(ux * x + uy * y + uz * z) * R - Y);
        // A igual cercanía gana la más escuchada (la lista viene en ese orden).
        if (d < best - 0.5) {
          best = d;
          hit = list[i];
        }
      }
      if (hit) return latest.current.onPick(hit);
      const a = X / R;
      const b = -Y / R;
      const q = 1 - a * a - b * b;
      if (q <= 0) return;
      const d = Math.sqrt(q);
      const px = rx * a + ux * b + zx * d;
      const py = ry * a + uy * b + zy * d;
      const pz = uz * b + zz * d;
      const cc = countryAt(Math.asin(pz) / RAD, Math.atan2(py, px) / RAD);
      if (cc) latest.current.onCountry(cc);
    };

    const down = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      cv.setPointerCapture?.(e.pointerId);
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      anim.current = null;
      window.clearTimeout(rest.current);
      if (fingers.size === 1) {
        moved = 0;
        multi = false;
        downAt = performance.now();
        vx = vy = 0;
      } else if (fingers.size === 2) {
        multi = true;
        pinch = spread();
      }
    };
    const move = (e: PointerEvent) => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      const dx = e.clientX - f.x;
      const dy = e.clientY - f.y;
      f.x = e.clientX;
      f.y = e.clientY;
      if (fingers.size === 2) {
        const now = spread();
        if (pinch > 0 && now > 0) view.current.zoom = clampZoom((view.current.zoom * now) / pinch);
        pinch = now;
        turn(dx / 2, dy / 2);
        draw();
        return;
      }
      if (fingers.size > 2) return;
      moved += Math.hypot(dx, dy);
      if (moved < 7) return;
      const t = performance.now();
      const dt = Math.max(1, t - lastMove);
      lastMove = t;
      vx = vx * 0.6 + (dx / dt) * 0.4;
      vy = vy * 0.6 + (dy / dt) * 0.4;
      turn(dx, dy);
      draw();
    };
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId)) return;
      if (fingers.size) return;
      const now = performance.now();
      if (e.type === "pointerup" && !multi && moved < 7 && now - downAt < 600) return tap(e);
      if (multi || now - lastMove > 60 || Math.hypot(vx, vy) < 0.05 || reduced()) return draw();
      let last = now;
      anim.current = (t) => {
        const dt = Math.min(40, Math.max(0, t - last));
        last = t;
        turn(vx * dt, vy * dt);
        const f = Math.exp(-dt / 320);
        vx *= f;
        vy *= f;
        return Math.hypot(vx, vy) > 0.012;
      };
      draw();
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      anim.current = null;
      view.current.zoom = clampZoom(view.current.zoom * Math.exp(-e.deltaY * 0.0016));
      draw();
    };
    const key = (e: KeyboardEvent) => {
      const step = 14 / view.current.zoom;
      const v = view.current;
      if (e.key === "ArrowLeft") flyTo(v.lat, v.lon - step);
      else if (e.key === "ArrowRight") flyTo(v.lat, v.lon + step);
      else if (e.key === "ArrowUp") flyTo(v.lat + step, v.lon);
      else if (e.key === "ArrowDown") flyTo(v.lat - step, v.lon);
      else if (e.key === "+") flyTo(v.lat, v.lon, v.zoom * 1.6);
      else if (e.key === "-") flyTo(v.lat, v.lon, v.zoom / 1.6);
      else return;
      e.preventDefault();
    };
    cv.addEventListener("pointerdown", down);
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
    cv.addEventListener("wheel", wheel, { passive: false });
    cv.addEventListener("keydown", key);
    return () => {
      cv.removeEventListener("pointerdown", down);
      cv.removeEventListener("pointermove", move);
      cv.removeEventListener("pointerup", up);
      cv.removeEventListener("pointercancel", up);
      cv.removeEventListener("wheel", wheel);
      cv.removeEventListener("keydown", key);
    };
    // Usa refs: basta con engancharlo una vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={styles.lens}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        tabIndex={0}
        role="application"
        aria-label="Planeta de emisoras. Arrastra para girarlo, pellizca para acercar y toca una luz para escucharla."
      />
      <span
        ref={markerRef}
        className={`${styles.marker} ${playing ? styles.on : ""} ${loading ? styles.busy : ""}`}
        aria-hidden="true"
      />
      <span className={styles.shade} aria-hidden="true" />
    </div>
  );
};
