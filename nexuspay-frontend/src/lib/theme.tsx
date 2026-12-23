import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

const Theme = createContext({ night: false, toggle: () => {} });
export const useTheme = () => useContext(Theme);

function saved() {
  try {
    return localStorage.getItem("nexus-look");
  } catch {
    return null;
  }
}

/** Two looks: light glass, which everyone starts with, and the same glass at night. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [night, setNight] = useState(() => saved() === "night");
  useEffect(() => {
    document.documentElement.dataset.theme = night ? "night" : "day";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", night ? "#0f1030" : "#eef0fd");
  }, [night]);
  function toggle() {
    setNight(!night);
    try {
      localStorage.setItem("nexus-look", night ? "day" : "night");
    } catch {
      // Private windows can refuse storage. The choice then lasts for this visit.
    }
  }
  return <Theme.Provider value={{ night, toggle }}>{children}</Theme.Provider>;
}
