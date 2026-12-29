// Auth state machine (BRITECH): ONE decision per state, never bounce.
// unknown -> splash, no navigate | signed-out -> sign-in ONCE |
// signed-in -> home ONCE | backend error/503 -> error + retry, NEVER
// bounce to sign-in (a down backend is not a signed-out user).
export type AuthState = "unknown" | "signed-out" | "signed-in" | "backend-error";
export type AuthAction = "splash" | "to-sign-in" | "to-home" | "error-retry" | "stay";

export function resolveAuthState(input: {
  isPending: boolean;
  hasUser: boolean;
  error?: unknown;
}): AuthState {
  if (input.error) return "backend-error";
  if (input.isPending) return "unknown";
  return input.hasUser ? "signed-in" : "signed-out";
}

export function authAction(state: AuthState, pathname: string, signInPath = "/login", homePath = "/"): AuthAction {
  switch (state) {
    case "unknown": return "splash";
    case "backend-error": return "error-retry";
    case "signed-out": return pathname === signInPath ? "stay" : "to-sign-in";
    case "signed-in": return pathname === signInPath ? "to-home" : "stay";
  }
}
