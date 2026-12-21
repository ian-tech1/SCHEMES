import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import * as ipaddr from "ipaddr.js";
import { Agent } from "undici";

function isPublicAddress(raw: string): boolean {
  try {
    return ipaddr.process(raw).range() === "unicast";
  } catch {
    return false;
  }
}

function normalizedHostname(url: URL): string {
  return url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

export function assertSafeProviderBaseUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Provider base URL must be a valid absolute URL.");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("Provider base URL must use HTTPS and must not contain credentials, query parameters, or fragments.");
  }
  const host = normalizedHostname(url);
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".intranet") || host.endsWith(".home.arpa") || host.endsWith(".test") || host.endsWith(".invalid") || host.endsWith(".example")) {
    throw new Error("Local, reserved, and internal provider hostnames are not allowed.");
  }
  const family = isIP(host);
  if (family && !isPublicAddress(host)) throw new Error("Private or non-public provider addresses are not allowed.");
  if (!family && !host.includes(".")) throw new Error("Provider hostname must be a public fully qualified domain name.");
  return url;
}

export function assertPublicResolvedAddresses(addresses: { address: string; family: number }[]): void {
  if (!addresses.length || addresses.some((entry) => !isPublicAddress(entry.address))) {
    throw new Error("Provider hostname resolves to a private or non-public address.");
  }
}

export async function createPinnedProviderDispatcher(raw: string): Promise<{ url: URL; dispatcher: Agent }> {
  const url = assertSafeProviderBaseUrl(raw);
  const hostname = normalizedHostname(url);
  let addresses: { address: string; family: number }[];
  const family = isIP(hostname);
  if (family) {
    addresses = [{ address: hostname, family }];
  } else {
    try {
      addresses = await dnsLookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new Error("Provider hostname could not be resolved safely.");
    }
  }
  assertPublicResolvedAddresses(addresses);

  let next = 0;
  type LookupCallback = (error: NodeJS.ErrnoException | null, address: string | { address: string; family: number }[], family?: number) => void;
  const pinnedLookup = ((host: string, options: { all?: boolean } | number, callback: LookupCallback) => {
    if (host.toLowerCase().replace(/\.$/, "") !== hostname) {
      const error = Object.assign(new Error("Unexpected provider host lookup."), { code: "ENOTFOUND" }) as NodeJS.ErrnoException;
      callback(error, "", 0);
      return;
    }
    if (typeof options === "object" && options?.all) {
      callback(null, addresses);
      return;
    }
    const selected = addresses[next++ % addresses.length];
    callback(null, selected.address, selected.family);
  }) as never;
  const dispatcher = new Agent({ connect: { lookup: pinnedLookup, timeout: 10_000 } });
  return { url, dispatcher };
}
