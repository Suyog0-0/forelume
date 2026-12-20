import { END } from "./journey";
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { getLatest, getNepalWeather, getStationReport, getStations } from "./api";
import { useTheme } from "./theme";
import { useQuietNavigation } from "./navVisibility";
import { arrived } from "./boot";
import ThemeToggle from "./components/ThemeToggle";
import BrandLogo from "./components/icons/BrandLogo";
import { NavigationIcon } from "./components/icons/AppIcon";
import { useJourney } from "./components/world/journeyStore";
import { PAGES, pageFromHash, type PageId } from "./pages";
import Skeleton from "./components/ui/Skeleton";
import World from "./components/world/World";
import type { WeatherApiStatus } from "./components/SimpleWeather";
import type { DetailedStatus } from "./components/DetailedWeather";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/ui.css";
import "./styles/nav.css";
import "./App.css";
import "./styles/world.css";

const loadSimpleWeather = () => import("./components/SimpleWeather");
const loadDetailedWeather = () => import("./components/DetailedWeather");
const warm = (page: PageId) => void loadDetailedWeather().then((m) => m.warmPage(page)).catch(() => undefined);
const SimpleWeather = lazy(loadSimpleWeather);
const DetailedWeather = lazy(loadDetailedWeather);

export type { PageId };

/** The phone's bar holds the first four; the rest are one tap further, with room to say what they are. */
const IN_BAR = 4;
const MORE: Partial<Record<PageId, string>> = { scoreboard: "How close each model has come", operations: "Whether the app and its sources work" };

const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Runs a DOM-changing update inside a view transition tagged with `kind`, or directly when unsupported or motion is reduced. */
function withViewTransition(kind: "page" | "theme", update: () => void) {
  const root = document.documentElement;
  if (typeof document.startViewTransition !== "function" || prefersReducedMotion()) {
    update();
    return;
  }
  root.dataset.vt = kind;
  const transition = document.startViewTransition(update);
  // A newer switch skips this one; that is expected, not an error.
  transition.ready.catch(() => undefined);
  void transition.finished.finally(() => { if (root.dataset.vt === kind) delete root.dataset.vt; });
}

if (typeof window !== "undefined") {
  if (pageFromHash(window.location.hash) !== "simple") {
    void loadDetailedWeather();
    void getLatest("VNKT").then(() => arrived("data"), () => arrived("data", false));
    void getStations().catch(() => undefined);
  } else {
    void loadSimpleWeather();
    void getNepalWeather({ includeReport: false }).then(() => arrived("data"), () => arrived("data", false));
    void getStationReport(false).catch(() => undefined);
  }
}

export default function App() {
  const [page, setPage] = useState<PageId>(() =>
    typeof window !== "undefined" ? pageFromHash(window.location.hash) : "simple",
  );
  const experience = page === "simple" ? "simple" : "detailed";
  const [detailedError, setDetailedError] = useState("");
  const [simpleApiStatus, setSimpleApiStatus] = useState<WeatherApiStatus>("checking");
  const [theme, toggleTheme] = useTheme();
  // Over a scene at night the bar takes the night's colours too.
  const night = useJourney((s) => s.night && !s.noScene && s.g < END - 0.01);
  const topbarRef = useRef<HTMLElement | null>(null);
  useQuietNavigation(page === "simple");

  useEffect(() => {
    const el = topbarRef.current;
    if (!el || typeof document === "undefined") return;
    const syncTopbarHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) document.documentElement.style.setProperty("--topbar-actual-h", `${h}px`);
    };
    syncTopbarHeight();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(syncTopbarHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const apiStatus = experience === "simple" ? simpleApiStatus : detailedError ? "unavailable" : "connected";
  // Says only what this page's own requests showed; per-layer health lives on the Operations page.
  const apiStatusLabel =
    experience === "simple"
      ? apiStatus === "checking"
        ? "Loading weather"
        : apiStatus === "connected"
          ? "Weather data loaded"
          : apiStatus === "degraded"
            ? "Showing saved data"
            : "Weather data unavailable"
      : apiStatus === "connected"
        ? "Data requests OK"
        : "Data request failed";

  const scrollToPageTop = useCallback(() => {
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" })),
    );
  }, []);

  const handleDetailedStatus = useCallback((status: DetailedStatus) => {
    setDetailedError(status.error);
  }, []);

  const pageRef = useRef(page);
  pageRef.current = page;

  useEffect(() => {
    // Both page bundles are small; fetch the other one while idle so a switch never waits on the network.
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1500));
    idle(() => { void loadSimpleWeather(); void loadDetailedWeather(); });
    // Then, unless the visitor saves data, what the other pages open with: a touch comes too late to ask ahead as a pointer's hover does.
    if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const timer = window.setTimeout(() => idle(() => PAGES.forEach((p) => warm(p.id))), 6000);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const sync = () => {
      const next = pageFromHash(window.location.hash);
      if (next === pageRef.current) return;
      const from = PAGES.findIndex((p) => p.id === pageRef.current);
      const to = PAGES.findIndex((p) => p.id === next);
      document.documentElement.style.setProperty("--nav-dir", to >= from ? "1" : "-1");
      if (typeof document.startViewTransition === "function" && !prefersReducedMotion()) {
        // The new page starts at the top inside the transition, so the old view slides out as it was seen.
        withViewTransition("page", () => {
          flushSync(() => setPage(next));
          window.scrollTo(0, 0);
        });
        return;
      }
      setPage(next);
      scrollToPageTop();
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [scrollToPageTop]);

  const tucked = PAGES.slice(IN_BAR).find((item) => item.id === page);
  const navLinks = (withIcon: boolean) =>
    (withIcon ? PAGES.slice(0, IN_BAR) : PAGES).map((item, index) => (
      <a
        key={item.id}
        className="nav-link"
        href={`#${item.id}`}
        aria-current={page === item.id ? "page" : undefined}
        onPointerEnter={() => warm(item.id)}
        onFocus={() => warm(item.id)}
        // Weather · Verification · System: more room where each group starts.
        data-group-start={index > 0 && PAGES[index - 1].group !== item.group ? "" : undefined}
      >
        {withIcon && <NavigationIcon name={item.icon} size={21} />}
        {withIcon
          ? <span className="nav-name" data-name={item.short}><span>{item.short}</span></span>
          : <>
              <span className="nav-full"><span className="nav-name" data-name={item.label}><span>{item.label}</span></span></span>
              <span className="nav-short"><span className="nav-name" data-name={item.short}><span>{item.short}</span></span></span>
            </>}
      </a>
    ));

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className={page === "simple" && night ? "topbar night" : "topbar"} ref={topbarRef}>
        <div className="topbar-inner">
          <a className="brand" href="#simple" aria-label="Forelume home — Simple Weather">
            <BrandLogo variant="horizontal" size={26} />
          </a>

          <nav className="topnav" aria-label="Primary navigation">{navLinks(false)}</nav>

          <div className="topbar-actions">
            <span
              className={`station${apiStatus === "unavailable" || apiStatus === "degraded" ? " is-down" : apiStatus === "checking" ? " is-checking" : ""}`}
              role="status"
              title={apiStatusLabel}
            >
              <i aria-hidden="true" />
              <span className="station-place">Kathmandu · VNKT</span>
              <span className="station-state">{apiStatusLabel}</span>
            </span>
            <ThemeToggle
              theme={theme}
              onToggle={(button) => {
                const r = button.getBoundingClientRect();
                const x = r.left + r.width / 2;
                const y = r.top + r.height / 2;
                const root = document.documentElement;
                root.style.setProperty("--vt-x", `${x}px`);
                root.style.setProperty("--vt-y", `${y}px`);
                root.style.setProperty("--vt-r", `${Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))}px`);
                withViewTransition("theme", () => {
                  root.setAttribute("data-theme", theme === "dark" ? "light" : "dark");
                  flushSync(toggleTheme);
                });
              }}
            />
          </div>
        </div>
      </header>

      <World page={page} />
      <main className="page" id="main">
        <Suspense
          fallback={
            <div className="page-loading-shell" aria-busy="true">
              <Skeleton height={44} width="45%" label="Loading weather workspace" />
              <Skeleton height={240} label="Loading primary weather view" />
            </div>
          }
        >
          {page === "simple" ? (
            <SimpleWeather active onStatusChange={setSimpleApiStatus} />
          ) : (
            <DetailedWeather view={page} onStatusChange={handleDetailedStatus} />
          )}
        </Suspense>
      </main>
      <nav className={page === "simple" && night ? "bottomnav night" : "bottomnav"} aria-label="Mobile navigation">
        {navLinks(true)}
        <button type="button" className="nav-link" popoverTarget="nav-more" data-current={tucked ? "" : undefined} aria-label={tucked ? `More pages, ${tucked.label} is open` : "More pages"}>
          <NavigationIcon name={tucked?.icon ?? "more"} size={21} />
          <span className="nav-name" data-name={tucked?.short ?? "More"}><span>{tucked?.short ?? "More"}</span></span>
        </button>
        <div id="nav-more" className="nav-more" popover="auto">
          {PAGES.slice(IN_BAR).map((item) => (
            <a key={item.id} href={`#${item.id}`} aria-current={page === item.id ? "page" : undefined} onClick={(e) => e.currentTarget.parentElement?.hidePopover()}>
              <NavigationIcon name={item.icon} size={22} />
              <span><b>{item.label}</b><small>{MORE[item.id]}</small></span>
            </a>
          ))}
        </div>
      </nav>
    </>
  );
}
