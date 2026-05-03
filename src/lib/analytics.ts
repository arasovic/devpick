type Events = {
  search: { q: string; results: number; to: string };
  search_zero: { q: string };
  outbound: { to: "npm" | "github"; pkg: string };
  catcher_start: undefined;
  catcher_over: { score: number; level: number };
  not_found: { path: string };
  theme_toggle: { to: "dark" | "light" };
};

declare global {
  interface Window {
    umami?: {
      track: (name: string, props?: Record<string, unknown>) => Promise<string> | undefined;
    };
  }
}

export function track<K extends keyof Events>(name: K, props?: Events[K]): void {
  if (typeof window === "undefined") return;
  window.umami?.track(name, props as Record<string, unknown> | undefined);
}
