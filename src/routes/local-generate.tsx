import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/shell";
import { LocalSchemeGenerator } from "@/components/local-scheme-generator";

export const Route = createFileRoute("/local-generate")({
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  component: LocalGeneratePage,
});

function LocalGeneratePage() {
  return (
    <AppShell>
      <LocalSchemeGenerator />
    </AppShell>
  );
}
