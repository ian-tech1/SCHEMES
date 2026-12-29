import { useEffect } from "react";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { Toaster } from "sonner";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { BACKGROUND_BOOT_SCRIPT, THEME_BOOT_SCRIPT } from "@/lib/theme";
import { installChunkReloadGuard } from "@/lib/chunk-reload";
import appCss from "../styles.css?url";

const APP_NAME = "IAN TECH Schemes";
const PUBLIC_ORIGIN = "https://schemes.iantech1.eu.cc";
const PUBLIC_DESCRIPTION = "Kenya CBE schemes, lesson plans, notes and revision for primary, junior school and senior school. By IAN TECH.";
const STRUCTURED_DATA = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      name: APP_NAME,
      url: PUBLIC_ORIGIN,
      telephone: "+254723278526",
      description: PUBLIC_DESCRIPTION,
    },
    {
      "@type": "WebSite",
      name: APP_NAME,
      url: PUBLIC_ORIGIN,
      description: PUBLIC_DESCRIPTION,
    },
  ],
});

/**
 * Register the offline worker. Only in a production build: in dev it would cache
 * HMR modules and serve stale code. A missing worker (older deployment) is
 * ignored — offline is an enhancement, never a reason to break the page.
 */
function OfflineWorker() {
  useEffect(() => { installChunkReloadGuard(); }, []);
  useEffect(() => {
    if (!import.meta.env.PROD) return;
    if (!("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);
  return null;
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: APP_NAME },
      {
        name: "description",
        content: PUBLIC_DESCRIPTION,
      },
      { name: "author", content: "IAN TECH" },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: APP_NAME },
      { property: "og:title", content: APP_NAME },
      { property: "og:description", content: "Kenya CBE schemes, lesson plans, notes and revision for Kenyan schools." },
      { property: "og:url", content: PUBLIC_ORIGIN },
      { property: "og:image", content: `${PUBLIC_ORIGIN}/og.jpg` },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: APP_NAME },
      { name: "twitter:description", content: "Kenya CBE schemes, lesson plans, notes and revision for Kenyan schools." },
      { name: "twitter:image", content: `${PUBLIC_ORIGIN}/og.jpg` },
      { name: "theme-color", content: "#1F6B45" },
    ],
    links: [
      { rel: "canonical", href: PUBLIC_ORIGIN },
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/icons/ian-tech-schemes-180.png" },
    ],
    // Runs before first paint so a dark-mode teacher never sees a white flash.
    scripts: [{ children: THEME_BOOT_SCRIPT }, { children: BACKGROUND_BOOT_SCRIPT }, { type: "application/ld+json", children: STRUCTURED_DATA }],
  }),
  component: () => (
    <html lang="en-KE" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <PreviewHostBridge />
        <OfflineWorker />
        <AuthProvider>
          <Outlet />
        </AuthProvider>
        <Toaster theme="light" position="top-center" closeButton duration={7000} />
        <Scripts />
      </body>
    </html>
  ),
});
