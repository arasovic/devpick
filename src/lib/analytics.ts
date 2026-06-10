type Events = {
  search: { q: string; results: number; to: string };
  search_zero: { q: string };
  outbound: { to: "npm" | "github"; pkg: string };
  engaged_session: { path: string; page_type: string; seconds: number };
  content_scroll: { path: string; page_type: string; depth: number };
  support_click: { path: string; page_type: string; source: string; to: "patreon_shop" };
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
