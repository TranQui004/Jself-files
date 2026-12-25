import { useCallback, useEffect, useRef, useState } from "react";
import {
  Files,
  HardDrive,
  KeyRound,
  Loader2,
  LogOut,
  Moon,
  Sun,
  Upload,
} from "lucide-react";
import type { AuthStatusResponse, LinkInfo, StorageStats } from "../shared/types";
import {
  deleteRemoteFile,
  fetchAuthStatus,
  fetchStats,
  logout,
} from "./lib/api";
import { formatStorageBytes } from "./lib/format";
import {
  appendHistoryItem,
  clearHistory,
  getStealthMode,
  loadHistory,
  removeHistoryItem,
  setStealthMode,
  type LocalHistoryItem,
} from "./lib/history";
import { PasscodeGate } from "./components/PasscodeGate";
import { UploadWorkspace } from "./components/UploadWorkspace";
import { LocalHistoryPanel } from "./components/LocalHistoryPanel";
import { SharePage } from "./pages/SharePage";
import { DashboardPage } from "./pages/DashboardPage";

type DashboardTab = "files" | "keys" | "storage";

function getShareIdFromPath(pathname: string): string | null {
  const match = /^\/f\/([A-Za-z0-9_-]+)\/?$/.exec(pathname);
  return match ? match[1] : null;
}

function getDashboardTabFromPath(pathname: string): DashboardTab | null {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (clean === "/dashboard") return "files";
  if (clean === "/dashboard/keys") return "keys";
  if (clean === "/dashboard/storage") return "storage";
  return null;
}

const NAV_TABS: {
  id: "upload" | DashboardTab;
  label: string;
  path: string;
  icon: typeof Upload;
}[] = [
  { id: "upload", label: "Upload", path: "/", icon: Upload },
  { id: "files", label: "Files", path: "/dashboard", icon: Files },
  { id: "keys", label: "API Keys", path: "/dashboard/keys", icon: KeyRound },
  { id: "storage", label: "Storage", path: "/dashboard/storage", icon: HardDrive },
];

function BrandLogo() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M4 5H14.5L20 10.5V12H13L10.5 9.5H4V5Z" fill="currentColor" />
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M4 13.5H20V19.5H4V13.5ZM10.75 15.5H13.25V17.75H10.75V15.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function App() {
  const [dark, setDark] = useState(() =>
    document.documentElement.classList.contains("dark"),
  );
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [auth, setAuth] = useState<AuthStatusResponse | null>(null);
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [history, setHistory] = useState<LocalHistoryItem[]>(() =>
    loadHistory(),
  );
  const [stealth, setStealth] = useState<boolean>(() => getStealthMode());
  const statsRefreshTimerRef = useRef<number | null>(null);

  const shareId = getShareIdFromPath(pathname);
  const dashboardTab = getDashboardTabFromPath(pathname);
  const activeNavId: "upload" | DashboardTab = dashboardTab ?? "upload";

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("jself-app-theme", next ? "dark" : "light");
    } catch {
      // Ignore storage errors
    }
  };

  const navigate = useCallback((to: string) => {
    window.history.pushState({}, "", to);
    setPathname(window.location.pathname);
  }, []);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const status = await fetchAuthStatus();
      setAuth(status);
      if (status.authenticated) {
        const s = await fetchStats();
        setStats(s);
      } else {
        setStats(null);
      }
    } catch {
      // Keep previous state
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const scheduleStatsRefresh = useCallback(() => {
    if (statsRefreshTimerRef.current !== null) {
      window.clearTimeout(statsRefreshTimerRef.current);
    }
    statsRefreshTimerRef.current = window.setTimeout(() => {
      statsRefreshTimerRef.current = null;
      void fetchStats()
        .then((s) => {
          setStats(s);
          if (s.totalLinks === 0 && loadHistory().length > 0) {
            clearHistory();
            setHistory([]);
          }
        })
        .catch(() => undefined);
    }, 350);
  }, []);

  useEffect(() => {
    return () => {
      if (statsRefreshTimerRef.current !== null) {
        window.clearTimeout(statsRefreshTimerRef.current);
      }
    };
  }, []);

  const handleUploaded = useCallback(
    (link: LinkInfo, deleteToken: string, deduplicated: boolean) => {
      setHistory(appendHistoryItem(link, deleteToken, deduplicated));
      scheduleStatsRefresh();
    },
    [scheduleStatsRefresh],
  );

  const handleDeleteRemote = useCallback(
    async (item: LocalHistoryItem) => {
      try {
        await deleteRemoteFile(item.id, item.deleteToken);
      } catch {
        // Remove from local history even if already expired/deleted
      }
      setHistory(removeHistoryItem(item.id));
      scheduleStatsRefresh();
    },
    [scheduleStatsRefresh],
  );

  const toggleStealth = () => {
    const next = !stealth;
    setStealth(next);
    setStealthMode(next);
  };

  const handleLogout = async () => {
    await logout();
    await refreshAuth();
  };

  const usagePct =
    stats && stats.maxStorageBytes > 0
      ? Math.min(100, (stats.usedBytes / stats.maxStorageBytes) * 100)
      : 0;

  const showWorkspaceShell = !shareId && Boolean(auth?.authenticated);

  return (
    <div
      className="flex min-h-screen flex-col transition-colors"
      style={{
        backgroundColor: "var(--bg-canvas)",
        color: "var(--text-primary)",
      }}
    >
      {/* Frosted Studio Top Bar */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          backgroundColor: "color-mix(in srgb, var(--bg-rail) 86%, transparent)",
          borderColor: "var(--border)",
        }}
      >
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          {/* Left: Brand */}
          <button
            type="button"
            onClick={() => navigate("/")}
            className="flex shrink-0 items-center gap-2 text-left transition hover:opacity-80"
            style={{ color: "var(--text-primary)" }}
          >
            <span
              className="flex h-7 w-7 items-center justify-center rounded-lg border"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-strong)",
              }}
            >
              <BrandLogo />
            </span>
            <span className="text-sm font-semibold tracking-[-0.02em]">
              Jself-files
            </span>
          </button>

          {/* Center: Segmented Navigation (Desktop) */}
          {showWorkspaceShell && (
            <nav
              aria-label="Workspace navigation"
              className="hidden items-center gap-0.5 rounded-lg border p-0.5 lg:flex"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border)",
              }}
            >
              {NAV_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeNavId === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => navigate(tab.path)}
                    className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs transition"
                    style={{
                      backgroundColor: active
                        ? "var(--bg-elevated)"
                        : "transparent",
                      color: active
                        ? "var(--text-primary)"
                        : "var(--text-secondary)",
                      fontWeight: active ? 500 : 400,
                    }}
                  >
                    <Icon
                      className="h-3.5 w-3.5"
                      style={{
                        color: active ? "var(--accent)" : "var(--text-muted)",
                      }}
                    />
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          )}

          {/* Right: Live Quota Pill + Theme + Lock */}
          <div className="flex shrink-0 items-center gap-2">
            {stats && showWorkspaceShell && (
              <button
                type="button"
                onClick={() => navigate("/dashboard/storage")}
                className="hidden items-center gap-2.5 rounded-lg border px-2.5 py-1.5 transition hover:opacity-90 sm:inline-flex"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border)",
                }}
                title="View storage usage"
              >
                <div
                  className="h-1.5 w-12 overflow-hidden rounded-full"
                  style={{ backgroundColor: "var(--border)" }}
                >
                  <div
                    className="h-full transition-all duration-300"
                    style={{
                      width: `${Math.max(usagePct > 0 ? 6 : 0, usagePct)}%`,
                      backgroundColor: "var(--accent)",
                    }}
                  />
                </div>
                <span
                  className="font-mono text-[11px] tabular-nums"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {formatStorageBytes(stats.usedBytes)} /{" "}
                  {formatStorageBytes(stats.maxStorageBytes)}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border transition hover:opacity-85"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--bg-surface)",
                color: "var(--text-secondary)",
              }}
            >
              {dark ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
            </button>

            {auth?.authenticated && auth.accessMode === "private" && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                title="Lock workspace"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition hover:opacity-85"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--bg-surface)",
                  color: "var(--text-secondary)",
                }}
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Lock</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Workspace Sub-Bar */}
        {showWorkspaceShell && (
          <nav
            aria-label="Mobile workspace navigation"
            className="border-t lg:hidden"
            style={{
              backgroundColor: "var(--bg-canvas)",
              borderColor: "var(--border)",
            }}
          >
            <div className="no-scrollbar flex h-10 items-center gap-1 overflow-x-auto px-3">
              {NAV_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeNavId === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => navigate(tab.path)}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs transition"
                    style={{
                      backgroundColor: active
                        ? "var(--bg-elevated)"
                        : "transparent",
                      color: active
                        ? "var(--text-primary)"
                        : "var(--text-muted)",
                      fontWeight: active ? 500 : 400,
                    }}
                  >
                    <Icon
                      className="h-3.5 w-3.5"
                      style={{
                        color: active ? "var(--accent)" : "var(--text-muted)",
                      }}
                    />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </nav>
        )}
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {shareId ? (
          <SharePage fileId={shareId} onBackHome={() => navigate("/")} />
        ) : !auth ? (
          <div
            className="flex min-h-[45vh] items-center justify-center gap-2 font-mono text-xs"
            style={{ color: "var(--text-muted)" }}
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Connecting…
          </div>
        ) : !auth.authenticated ? (
          <PasscodeGate
            configured={auth.configured}
            onAuthenticated={() => void refreshAuth()}
          />
        ) : dashboardTab ? (
          <DashboardPage
            activeTab={dashboardTab}
            onStatsUpdated={setStats}
            onNavigateShare={(target) => navigate(target)}
          />
        ) : (
          <div className="space-y-8">
            <UploadWorkspace
              maxFileSizeBytes={auth.maxFileSizeBytes}
              stealthMode={stealth}
              onToggleStealth={toggleStealth}
              onUploaded={handleUploaded}
            />
            <LocalHistoryPanel
              items={history}
              stealthMode={stealth}
              onDeleteRemote={handleDeleteRemote}
              onClearAll={() => {
                clearHistory();
                setHistory([]);
              }}
              onNavigateShare={(target) => navigate(target)}
            />
          </div>
        )}
      </main>
    </div>
  );
}
