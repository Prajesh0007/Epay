import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

const Theme = createContext({ uv: false, toggle: () => {} });
export const useTheme = () => useContext(Theme);

function saved() {
  try {
    return localStorage.getItem("nexus-lamp");
  } catch {
    return null;
  }
}

/** Two looks: printed paper by day, and the same page under a UV lamp. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [uv, setUv] = useState(() => {
    const choice = saved();
    return choice ? choice === "on" : (window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false);
  });
  useEffect(() => {
    document.documentElement.dataset.theme = uv ? "uv" : "paper";
  }, [uv]);
  function toggle() {
    setUv(!uv);
    try {
      localStorage.setItem("nexus-lamp", uv ? "off" : "on");
    } catch {
      // Private windows can refuse storage. The choice then lasts for this visit.
    }
  }
  return <Theme.Provider value={{ uv, toggle }}>{children}</Theme.Provider>;
}
