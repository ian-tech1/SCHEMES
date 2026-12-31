import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Panel, Field, buttonClass, fieldClass } from "@/components/bits";
import { getAiProviderStatus, probeAiProviderKey, revealAiProviderKey, saveAiProviderSettings } from "@/lib/cbe.functions";
import { AI_PROVIDERS, AI_PROVIDER_FREE_NOTES, AI_PROVIDER_LABELS, AI_PROVIDER_SETUP_INFO, AI_PROVIDER_SIGNUP_URLS, MAX_API_KEYS_PER_PROVIDER, type AiProvider } from "@/lib/ai-provider-types";

type Status = {
  preferred: AiProvider;
  keyCounts: Record<AiProvider, number>;
  host: {
    manusApiKeyConfigured: boolean;
    providerKeysVariableConfigured: boolean;
    environmentKeyCounts: Record<AiProvider, number>;
    keyCounts: Record<AiProvider, number>;
  };
};

type HealthStatus = "working" | "rate-limited" | "invalid" | "model-not-found" | "empty" | "unavailable";
type HealthResult = { status: HealthStatus; checkedAt: string; message: string; model?: string };
type ConfiguredKey = { provider: AiProvider; source: "saved" | "host"; index: number; label: string; id: string };

function configuredKeys(status: Status | null): ConfiguredKey[] {
  if (!status) return [];
  return AI_PROVIDERS.flatMap((provider) => [
    ...Array.from({ length: status.host.keyCounts[provider] ?? 0 }, (_, index) => ({
      provider, source: "host" as const, index, label: `Host deployment key ${index + 1}`, id: `host:${provider}:${index}`,
    })),
    ...Array.from({ length: status.keyCounts[provider] ?? 0 }, (_, index) => ({
      provider, source: "saved" as const, index, label: `Encrypted saved key ${index + 1}`, id: `saved:${provider}:${index}`,
    })),
  ]);
}

export function AiKeysAdmin({ verified }: { verified: boolean }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [preferred, setPreferred] = useState<AiProvider>("manus");
  const [provider, setProvider] = useState<AiProvider>("manus");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState("");
  const [filter, setFilter] = useState("");
  const [note, setNote] = useState("");
  const [tab, setTab] = useState<"manage" | "health">("manage");
  const [health, setHealth] = useState<Record<string, HealthResult>>({});
  const [testing, setTesting] = useState("");
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [revealing, setRevealing] = useState("");
  const shown = AI_PROVIDERS.filter((item) => item !== "grok" && (!filter.trim() || AI_PROVIDER_LABELS[item].toLowerCase().includes(filter.trim().toLowerCase())));

  async function load() {
    const result = await getAiProviderStatus();
    if (!result.ok) {
      setNote(result.error);
      return;
    }
    setStatus({ preferred: result.preferred, keyCounts: result.keyCounts, host: result.host });
    setPreferred(result.preferred);
    setNote("");
  }

  useEffect(() => { void load().catch(() => setNote("Writer keys could not be loaded.")); }, []);
  useEffect(() => { if (!verified) setRevealed({}); }, [verified]);

  async function testDraft() {
    const keys = draft.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length >= 8);
    if (!keys.length) {
      toast.error("Paste at least one full key before testing.");
      return;
    }
    setBusy("test");
    let passed = 0;
    for (const apiKey of keys) {
      try {
        const result = await probeAiProviderKey({ data: { provider, apiKey } });
        if (result.ok) passed += 1;
        else toast.error(result.error);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "The test did not finish.");
      }
    }
    if (passed) toast.success(`${passed} of ${keys.length} ${AI_PROVIDER_LABELS[provider]} key${keys.length === 1 ? "" : "s"} answered.`);
    setBusy("");
  }

  async function saveDraft() {
    const keys = draft.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length >= 8);
    if (!keys.length) {
      toast.error("Paste at least one full key before saving.");
      return;
    }
    setBusy("save");
    try {
      const result = await saveAiProviderSettings({ data: { preferred, keys: { [provider]: keys }, remove: {}, clear: [], collaborativeReview: false } });
      if (!result.ok) toast.error(result.error);
      else {
        setDraft("");
        const working = result.keyChecks.filter((check) => check.status === "working").length;
        toast.success(`${keys.length} ${AI_PROVIDER_LABELS[provider]} key${keys.length === 1 ? "" : "s"} saved; ${working} of ${result.keyChecks.length} passed the connection check.`);
        await load();
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The key could not be saved.");
    }
    setBusy("");
  }

  async function savePreferred() {
    setBusy("preferred");
    try {
      const result = await saveAiProviderSettings({ data: { preferred, keys: {}, remove: {}, clear: [], collaborativeReview: false } });
      if (!result.ok) toast.error(result.error);
      else {
        toast.success("Writer order saved.");
        await load();
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The order could not be saved.");
    }
    setBusy("");
  }

  async function removeLast(target: AiProvider) {
    const count = status?.keyCounts[target] ?? 0;
    if (count < 1) return;
    setBusy(`remove-${target}`);
    try {
      const result = await saveAiProviderSettings({ data: { preferred, keys: {}, remove: { [target]: [count - 1] }, clear: [], collaborativeReview: false } });
      if (!result.ok) toast.error(result.error);
      else {
        toast.success("The newest key was removed.");
        await load();
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The key could not be removed.");
    }
    setBusy("");
  }

  async function testConfiguredKey(target: AiProvider, source: "saved" | "host", index: number, id: string) {
    setTesting(id);
    try {
      const result = await probeAiProviderKey({ data: { provider: target, savedIndex: index, source } });
      const state: HealthResult = {
        status: result.status,
        checkedAt: new Date().toLocaleString(),
        message: result.ok ? `Working · ${result.latencyMs} ms` : result.error,
        model: result.model,
      };
      setHealth((current) => ({ ...current, [id]: state }));
    } catch (error) {
      setHealth((current) => ({ ...current, [id]: { status: "unavailable", checkedAt: new Date().toLocaleString(), message: error instanceof Error ? error.message : "The connection test failed." } }));
    } finally {
      setTesting("");
    }
  }

  async function testAllConfigured() {
    if (!verified) return;
    const rows = configuredKeys(status);
    setTesting("all");
    for (const row of rows) {
      try {
        const result = await probeAiProviderKey({ data: { provider: row.provider, savedIndex: row.index, source: row.source } });
        setHealth((current) => ({
          ...current,
          [row.id]: {
            status: result.status,
            checkedAt: new Date().toLocaleString(),
            message: result.ok ? `Working · ${result.latencyMs} ms` : result.error,
            model: result.model,
          },
        }));
      } catch (error) {
        setHealth((current) => ({
          ...current,
          [row.id]: {
            status: "unavailable",
            checkedAt: new Date().toLocaleString(),
            message: error instanceof Error ? error.message : "The connection test failed.",
          },
        }));
      }
    }
    setTesting("");
  }

  async function toggleRevealKey(target: AiProvider, source: "saved" | "host", index: number, id: string) {
    if (Object.hasOwn(revealed, id)) {
      setRevealed((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      return;
    }
    setRevealing(id);
    try {
      const result = await revealAiProviderKey({ data: { provider: target, source, index } });
      if (!result.ok) toast.error(result.error);
      else setRevealed((current) => ({ ...current, [id]: result.key }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The key could not be revealed.");
    } finally {
      setRevealing("");
    }
  }

  const locked = !verified || Boolean(busy);
  const allConfigured = configuredKeys(status);
  const workingCount = allConfigured.filter((row) => health[row.id]?.status === "working").length;
  const unconfiguredProviders = AI_PROVIDERS.filter((item) => !(status?.keyCounts[item] ?? 0) && !(status?.host.keyCounts[item] ?? 0));

  return (
    <Panel className="space-y-4">
      <div>
        <h2 className="font-display text-2xl">Writer keys</h2>
        <p className="mt-1 text-sm text-ink/75">Manus AI is the preferred writing engine. The server tries the host and saved keys in order and continues through every configured key before falling back. If all remote writers fail, the structured generator saves a classroom draft; open <a className="font-semibold text-leaf underline" href="/local-generate">Local AI</a> to write with an on-device browser model. Paste one key, or several keys (one per line). Each key is tested before storage. You can keep {MAX_API_KEYS_PER_PROVIDER} keys for each writer.</p>
      </div>
      {note ? <p className="rounded-lg bg-gold/15 p-3 text-sm">{note}</p> : null}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="AI key settings">
        <button type="button" role="tab" aria-selected={tab === "manage"} className={buttonClass(tab === "manage" ? "leaf" : "ghost")} onClick={() => { setRevealed({}); setTab("manage"); }}>Manage keys</button>
        <button type="button" role="tab" aria-selected={tab === "health"} className={buttonClass(tab === "health" ? "leaf" : "ghost")} onClick={() => setTab("health")}>API key health</button>
      </div>
      {tab === "health" ? (
        <section role="tabpanel" aria-label="API key health" className="space-y-3">
          <div className="rounded-lg bg-paper p-3 text-sm">
            <h3 className="font-semibold">Deployment variables</h3>
            <p className="mt-1">MANUS_API_KEY: {status?.host.manusApiKeyConfigured ? "configured" : "not configured"}. AI_PROVIDER_KEYS_JSON: {status?.host.providerKeysVariableConfigured ? "configured" : "not configured"}.</p>
            <p className="mt-1 text-xs text-ink/65">The verified owner can reveal individual values on demand. Revealed values stay in this page’s memory only; hide them or leave this tab when finished. Test results last only for this page session.</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-leaf/25 bg-leaf/5 p-3">
            <p className="font-semibold" aria-live="polite">{workingCount} of {allConfigured.length} configured keys working</p>
            <button type="button" className={buttonClass("leaf")} disabled={!verified || Boolean(testing) || allConfigured.length === 0} onClick={() => void testAllConfigured()}>
              {testing === "all" ? "Testing every configured key…" : "Test all configured keys"}
            </button>
          </div>
          {!verified ? <p className="rounded-lg border border-gold/50 bg-gold/10 p-3 text-sm">Verify the admin desk key before testing configured credentials.</p> : null}
          <ul className="space-y-2">
            {shown.flatMap((item) => {
              const rows = allConfigured.filter((row) => row.provider === item);
              return rows.map((row) => {
                const result = health[row.id];
                return <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-paper p-3 text-sm">
                  <div className="min-w-0 flex-1"><p className="font-semibold">{AI_PROVIDER_LABELS[item]} · {row.label}</p><p className={result?.status === "working" ? "text-leaf" : result ? "text-clay" : "text-ink/65"}>{result ? `${result.status}: ${result.message} · checked ${result.checkedAt}` : "Not tested"}</p>{result?.model ? <p className="text-xs text-ink/65">Model checked: {result.model}</p> : null}{revealed[row.id] ? <code className="mt-2 block max-w-full overflow-x-auto rounded bg-card p-2 text-xs select-all">{revealed[row.id]}</code> : null}</div>
                  <div className="flex flex-wrap gap-2"><button type="button" className={buttonClass("ghost")} disabled={!verified || Boolean(testing) || Boolean(revealing)} onClick={() => void testConfiguredKey(item, row.source, row.index, row.id)}>{testing === row.id ? "Testing…" : "Test connection"}</button><button type="button" className={buttonClass("ghost")} disabled={!verified || Boolean(revealing)} onClick={() => void toggleRevealKey(item, row.source, row.index, row.id)}>{revealing === row.id ? "Loading…" : revealed[row.id] ? "Hide key" : "Reveal key"}</button></div>
                </li>;
              });
            })}
          </ul>
          {allConfigured.length === 0 ? <p className="rounded-lg bg-paper p-3 text-sm">No configured AI provider keys were found. Add your own free-tier key in Manage keys, or configure a provider on the host.</p> : null}
          {unconfiguredProviders.length > 0 ? <details className="rounded-lg bg-paper p-3 text-sm"><summary className="cursor-pointer font-semibold">Not configured · {unconfiguredProviders.length} providers</summary><ul className="mt-2 grid gap-2 sm:grid-cols-2">{unconfiguredProviders.map((item) => <li key={item} className="rounded bg-card p-2"><span className="font-semibold">{AI_PROVIDER_LABELS[item]}</span><p className="text-xs text-ink/70">Not configured — add your own key. {AI_PROVIDER_FREE_NOTES[item]}</p><a className="text-xs font-semibold text-leaf underline" href={AI_PROVIDER_SIGNUP_URLS[item]} target="_blank" rel="noreferrer">Get a key</a></li>)}</ul></details> : null}
        </section>
      ) : (
        <div role="tabpanel" aria-label="Manage AI keys" className="space-y-4">
      <Field label="Search writers">
        <input className={fieldClass} value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Type Gemini, Groq, DeepSeek…" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <Field label="Preferred writer">
          <select className={fieldClass} value={preferred} disabled={locked} onChange={(event) => setPreferred(event.target.value as AiProvider)}>
            {shown.map((item) => <option key={item} value={item}>{AI_PROVIDER_LABELS[item]}</option>)}
          </select>
        </Field>
        <button type="button" className={`${buttonClass("ink")} self-end`} disabled={locked} onClick={() => void savePreferred()}>{busy === "preferred" ? "Saving…" : "Save order"}</button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Writer">
          <select className={fieldClass} value={provider} disabled={locked} onChange={(event) => setProvider(event.target.value as AiProvider)}>
            {shown.map((item) => <option key={item} value={item}>{AI_PROVIDER_LABELS[item]} · {status?.keyCounts[item] ?? 0} saved</option>)}
          </select>
        </Field>
        <Field label="New API key or keys" hint={AI_PROVIDER_FREE_NOTES[provider]}>
          <textarea className={fieldClass} rows={3} autoComplete="off" value={draft} disabled={locked} onChange={(event) => setDraft(event.target.value)} placeholder="Paste one key, or one key per line" />
        </Field>
      </div>
      <p className="text-sm"><a className="font-semibold text-leaf underline" href={AI_PROVIDER_SIGNUP_URLS[provider]} target="_blank" rel="noreferrer">Open the {AI_PROVIDER_LABELS[provider]} key page</a></p>
      {AI_PROVIDER_SETUP_INFO[provider] ? <p className="break-words rounded-lg bg-paper p-3 text-xs text-ink/70">Host setup: key variable <code>{AI_PROVIDER_SETUP_INFO[provider].keyEnv}</code>{AI_PROVIDER_SETUP_INFO[provider].modelEnv ? <>; optional model override <code>{AI_PROVIDER_SETUP_INFO[provider].modelEnv}</code>, default <code>{AI_PROVIDER_SETUP_INFO[provider].defaultModel}</code></> : null}; API <code>{AI_PROVIDER_SETUP_INFO[provider].endpoint}</code>. Never paste a key you do not control.</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass("ghost")} disabled={locked} onClick={() => void testDraft()}>{busy === "test" ? "Testing…" : "Test key"}</button>
        <button type="button" className={buttonClass("leaf")} disabled={locked} onClick={() => void saveDraft()}>{busy === "save" ? "Testing and saving…" : "Test and save key"}</button>
        <button type="button" className={buttonClass("ghost")} disabled={locked || (status?.keyCounts[provider] ?? 0) < 1} onClick={() => void removeLast(provider)}>Remove newest {AI_PROVIDER_LABELS[provider]} key</button>
      </div>
      <ul className="grid gap-2 text-sm sm:grid-cols-2">
        {shown.map((item) => <li key={item} className="rounded-lg bg-paper px-3 py-2"><span className="font-semibold">{AI_PROVIDER_LABELS[item]}</span> · {status?.keyCounts[item] ?? 0} of {MAX_API_KEYS_PER_PROVIDER}</li>)}
      </ul>
      <p className="text-xs text-ink/65">Cloudflare also needs CLOUDFLARE_ACCOUNT_ID in the server environment. Rate-limited, invalid, or unavailable keys are reported separately and cooled/skipped so they do not block another configured provider. Keys are tested sequentially; do not paste a key you do not control.</p>
        </div>
      )}
    </Panel>
  );
}
