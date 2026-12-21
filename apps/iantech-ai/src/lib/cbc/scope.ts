import { authenticateApiKey } from "@/lib/api-auth";

/**
 * Education scope handling (slice C).
 *
 * Schemes server-to-server calls should use a key scoped `education:generate`.
 * Until the integrator adds that scope to the key-service allow-list (owned by
 * the keys slice — see slice C report), keys cannot be issued with it, so
 * `generate:documents` is accepted as an equivalent scope on education
 * endpoints. `authenticateApiKey` checks permission BEFORE reserving quota,
 * so trying scopes in order never double-charges the key.
 */
export const EDUCATION_SCOPE = "education:generate";
export const DOCUMENTS_SCOPE = "generate:documents";
export const EDUCATION_SCOPES = [EDUCATION_SCOPE, DOCUMENTS_SCOPE] as const;

type KeyContext = Exclude<Awaited<ReturnType<typeof authenticateApiKey>>, Response>;

export async function authenticateAnyScope(
  request: Request,
  scopes: readonly string[],
  reservedTokens = 0,
): Promise<KeyContext | Response> {
  let last: Response | null = null;
  for (const scope of scopes) {
    const result = await authenticateApiKey(request, scope, reservedTokens);
    if (!(result instanceof Response)) return result;
    // Only a permission denial is worth retrying with the next scope;
    // invalid key / quota errors are final.
    if (result.status !== 403) return result;
    last = result;
  }
  return last as Response;
}
