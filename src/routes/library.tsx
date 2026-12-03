import { Outlet, createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/shell";

export const Route = createFileRoute("/library")({
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  component: function LibraryLayout() {
    return (
      <AppShell>
        <Outlet />
      </AppShell>
    );
  },
});
