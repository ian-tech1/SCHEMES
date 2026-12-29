// Guarded one-time reload on chunk-load failure (BRITECH): a phone holding
// previous-deploy HTML can request a hashed chunk that no longer exists.
// Reload ONCE per session to pick up fresh HTML; never loop.
const KEY = "schemes:chunk-reloaded";

export function isChunkLoadError(message: string): boolean {
  return /loading chunk|failed to fetch dynamically imported module|importing a module script failed|chunkloaderror/i.test(
    message,
  );
}

export function installChunkReloadGuard(): void {
  if (typeof window === "undefined") return;
  const reloadOnce = () => {
    try {
      if (sessionStorage.getItem(KEY)) return;
      sessionStorage.setItem(KEY, "1");
    } catch {
      return;
    }
    window.location.reload();
  };
  window.addEventListener("vite:preloadError", (event) => {
    event.preventDefault();
    reloadOnce();
  });
  window.addEventListener("error", (event) => {
    if (isChunkLoadError(String(event.message ?? ""))) reloadOnce();
  });
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason as { message?: string } | undefined;
    if (isChunkLoadError(String(reason?.message ?? event.reason ?? ""))) reloadOnce();
  });
}
