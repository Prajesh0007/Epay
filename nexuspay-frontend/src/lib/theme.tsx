import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

const Theme = createContext({ night: false, toggle: (_from: Element) => {} });
export const useTheme = () => useContext(Theme);

function saved() {
  try {
    return localStorage.getItem("nexus-look");
  } catch {
    return null;
  }
}

/** Shapes of a wave that runs outwards from a point until it covers the window. Its edge ripples as it goes. */
export function wave(x: number, y: number, width: number, height: number) {
  const reach = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
  return Array.from({ length: 25 }, (_, step) => {
    const t = step / 24;
    // Ripples are at most 9% of the way, so the last shape still covers the farthest corner.
    const radius = reach * 1.1 * t;
    const points = Array.from({ length: 240 }, (_, i) => {
      const a = (i / 240) * Math.PI * 2;
      const ripple = 1 + 0.055 * Math.sin(a * 9 + t * 7) + 0.03 * Math.sin(a * 5 - t * 9);
      return `${(x + Math.cos(a) * radius * ripple).toFixed(1)}px ${(y + Math.sin(a) * radius * ripple).toFixed(1)}px`;
    });
    return `polygon(${points.join(",")})`;
  });
}

/** Two looks: light glass, which everyone starts with, and the same glass at night. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [night, setNight] = useState(() => saved() === "night");
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = night ? "night" : "day";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", night ? "#0f1030" : "#eef0fd");
  }, [night]);
  function toggle(from: Element) {
    const root = document.documentElement;
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) setNight(!night);
    else {
      const { left, top, width, height } = from.getBoundingClientRect();
      // The browser keeps a picture of the old look, and the new one washes over it.
      root.dataset.wave = "";
      const change = document.startViewTransition(() => flushSync(() => setNight(!night)));
      change.ready
        .then(() =>
          root.animate(
            { clipPath: wave(left + width / 2, top + height / 2, innerWidth, innerHeight) },
            { duration: 1100, easing: "cubic-bezier(0.45, 0, 0.3, 1)", pseudoElement: "::view-transition-new(root)" },
          ),
        )
        // A second click, or a hidden tab, ends the wave early. The look has still changed.
        .catch(() => {});
      change.finished.finally(() => delete root.dataset.wave);
    }
    try {
      localStorage.setItem("nexus-look", night ? "day" : "night");
    } catch {
      // Private windows can refuse storage. The choice then lasts for this visit.
    }
  }
  return <Theme.Provider value={{ night, toggle }}>{children}</Theme.Provider>;
}
