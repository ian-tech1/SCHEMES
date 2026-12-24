import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useRouter } from "@tanstack/react-router";
import { Moon, Search, Sun, WifiOff } from "lucide-react";
import { RedirectToSignIn, UserButton } from "@/lib/auth/gates";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { getMe } from "@/lib/cbe.functions";
import type { Me } from "@/lib/cbe-types";
import { waLink } from "@/lib/contact";
import { applyTheme, readTheme, type Theme } from "@/lib/theme";
import { CommandPalette } from "@/components/command-palette";
import { ErrorState, LoadingState } from "@/components/bits";

type DeskContext = { me: Me | null; refresh: () => Promise<void> };
const Desk = createContext<DeskContext>({ me: null, refresh: async () => {} });
export function useDesk() { return useContext(Desk); }
function isUnauthorized(error: unknown) { return (error instanceof Error ? error.message : String(error)).toLowerCase().includes("unauthorized"); }
function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => { setOnline(navigator.onLine); const up = () => setOnline(true); const down = () => setOnline(false); window.addEventListener("online", up); window.addEventListener("offline", down); return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); }; }, []);
  return online;
}
function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => { setTheme(readTheme()); }, []);
  return <button type="button" className="grid size-10 shrink-0 place-items-center rounded-xl border border-line text-ink/80 hover:bg-paper" onClick={() => { const next: Theme = theme === "dark" ? "light" : "dark"; applyTheme(next); setTheme(next); }} aria-label={theme === "dark" ? "Switch to the light desk" : "Switch to the dark desk"} title={theme === "dark" ? "Light mode" : "Dark mode"}>{theme === "dark" ? <Sun className="size-5" aria-hidden="true" /> : <Moon className="size-5" aria-hidden="true" />}</button>;
}

const NAV_ITEMS = [
  ["/desk", "Dashboard"], ["/generate", "New scheme"], ["/local-generate", "Local AI"], ["/create", "Create resource"], ["/curriculum", "Curriculum"], ["/learn", "Learn"], ["/past-papers", "Past papers"], ["/marks", "Marks"], ["/library", "Library"], ["/studio", "Studio"], ["/variables", "Variables"], ["/calendar", "Calendar"], ["/profile", "Profile"], ["/updates", "Updates"],
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const { user, isPending } = useCurrentUserState();
  const router = useRouter();
  const pathname = useLocation({ select: (location) => location.pathname });
  const [me, setMe] = useState<Me | null>(null);
  const [failed, setFailed] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const online = useOnline();
  const refresh = useCallback(async () => { setFailed(""); const next = await getMe(); setMe(next); }, []);

  useEffect(() => {
    if (isPending || !user?.id) return;
    let gone = false;
    getMe().then((next) => { if (!gone) setMe(next); }).catch((error: unknown) => { if (gone) return; if (isUnauthorized(error)) { void router.navigate({ to: "/login" }); return; } setFailed(error instanceof Error ? error.message : "The desk could not open."); });
    return () => { gone = true; };
  }, [user?.id, isPending, router]);
  useEffect(() => { function onKey(event: KeyboardEvent) { const target = event.target; const editing = target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)); if (!editing && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setPaletteOpen((open) => !open); } } window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, []);
  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileNavOpen(false);
        mobileMenuButtonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileNavOpen]);
  useEffect(() => { setMobileNavOpen(false); }, [pathname]);
  useEffect(() => {
    if (!mobileNavOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      const menu = document.getElementById("mobile-main-nav");
      if (menu?.contains(target) || mobileMenuButtonRef.current?.contains(target)) return;
      setMobileNavOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [mobileNavOpen]);

  if (isPending || (user && !me && !failed)) return <div className="mx-auto min-h-screen max-w-5xl px-4 py-6"><LoadingState label="Opening your desk…" /><div className="mt-6 h-40 animate-pulse rounded-xl bg-ink/10" aria-hidden="true" /></div>;
  if (!user) return <RedirectToSignIn />;
  const whatsapp = waLink(me?.settings.whatsapp ?? "254723278526");
  const navLink = "shrink-0 rounded-lg px-3 py-2 text-ink/80 hover:bg-paper";
  const navActive = "shrink-0 rounded-lg bg-leaf px-3 py-2 text-paper";
  const navProps = (to: (typeof NAV_ITEMS)[number][0]) => ({ to, ...(to === "/generate" ? { search: { from: "" } } : {}), className: navLink, activeProps: { className: navActive, "aria-current": "page" as const } });
  const renderNav = (onNavigate?: () => void) => <>{NAV_ITEMS.map(([to, label]) => <Link key={to} {...navProps(to)} onClick={onNavigate}>{label}</Link>)}{me && (me.profile.role === "admin" || me.profile.role === "deputy") ? <Link to="/admin" className={navLink} activeProps={{ className: navActive, "aria-current": "page" }}>Admin desk</Link> : null}</>;

  return <Desk.Provider value={{ me, refresh }}>
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-30 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2">Skip to content</a>
      <header className="no-print sticky top-0 z-20 border-b border-line bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-3">
          <button ref={mobileMenuButtonRef} type="button" className="dashboard-menu-trigger" onClick={() => setMobileNavOpen((open) => !open)} aria-expanded={mobileNavOpen} aria-controls="mobile-main-nav" aria-label={mobileNavOpen ? "Close dashboard menu" : "Open dashboard menu"} title={mobileNavOpen ? "Close dashboard menu" : "Open dashboard menu"}>
            <span className="dashboard-menu-lines" aria-hidden="true"><i /><i /><i /></span>
            <span className="dashboard-menu-label">Menu</span>
          </button>
          <Link to="/" className="font-display text-xl leading-none text-ink">IANTECH <span className="text-leaf">SCHEMES</span></Link>
          <nav className="hidden flex-1 gap-1 overflow-x-auto text-sm font-semibold md:flex" aria-label="Primary navigation">{renderNav(() => setMobileNavOpen(false))}</nav>
          <div className="ml-auto flex items-center gap-2">
            <button type="button" className="flex min-h-10 items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-ink/80 hover:bg-paper" onClick={() => setPaletteOpen(true)} aria-label="Search your desk (Ctrl+K)"><Search className="size-4" aria-hidden="true" /><span className="hidden sm:inline">Search</span><kbd className="hidden rounded border border-line px-1.5 text-xs text-ink/70 md:block">⌘K</kbd></button>
            <ThemeToggle /><a className="hidden text-sm font-semibold text-leaf sm:inline" href={whatsapp} target="_blank" rel="noreferrer">WhatsApp</a><UserButton />
          </div>
        </div>
        {mobileNavOpen ? <nav id="mobile-main-nav" className="border-t border-line bg-card px-4 py-3 shadow-lg" aria-label="Dashboard navigation"> <div className="mx-auto grid max-w-5xl grid-cols-2 gap-2 text-sm font-semibold sm:grid-cols-3 lg:grid-cols-4">{renderNav(() => { setMobileNavOpen(false); requestAnimationFrame(() => mobileMenuButtonRef.current?.focus()); })}</div></nav> : null}
        {!online ? <p role="status" aria-live="polite" className="flex items-center gap-2 bg-gold/15 px-4 py-2 text-sm font-semibold text-ink"><WifiOff className="size-4" aria-hidden="true" />You are offline. Schemes already opened still read, and ticks save when the network returns.</p> : null}
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-5xl px-4 py-6">{failed ? <ErrorState action={<button type="button" className="rounded-lg border border-clay px-3 py-2 font-semibold text-clay hover:bg-clay/10" onClick={() => void refresh()}>Try again</button>}>{failed}</ErrorState> : null}{children}</main>
      <footer className="no-print mx-auto max-w-5xl px-4 pb-8 text-xs text-ink/70"><Link to="/status" className="font-semibold text-leaf">Deployment status</Link>{" · "}School documents prepared with IAN TECH Schemes. Not issued by KICD or KNEC.</footer>
    </div>
    <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
  </Desk.Provider>;
}
