/**
 * Settlement decision for an M-Pesa STK callback.
 *
 * Safaricom does not sign callbacks, so a posted callback body proves
 * nothing on its own. The callback is only a hint to ask Safaricom directly
 * (authenticated STK query); this decision is taken solely on that verified
 * answer. `null` means Daraja gave no settled answer yet (still processing,
 * unreachable, or not configured) and the payment must stay pending.
 */
export type DarajaSettlement = "wait" | "paid" | "failed";

export function darajaCallbackDecision(
  verified: { resultCode: number } | null,
): DarajaSettlement {
  if (!verified) return "wait";
  return verified.resultCode === 0 ? "paid" : "failed";
}
