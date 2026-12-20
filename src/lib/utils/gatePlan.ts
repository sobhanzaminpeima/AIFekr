/**
 * The plan to check feature gates against. SUPER_ADMIN must be able to open and
 * test every feature, so plan gates see the top plan for them. This changes
 * gates only: credits are still charged as usual and the stored plan is untouched.
 */
export const GATE_PLAN_FOR_SUPER_ADMIN = "TEAM";

export function gatePlan(user: { plan?: string | null; role?: string | null }): string {
  if (user.role === "SUPER_ADMIN") return GATE_PLAN_FOR_SUPER_ADMIN;
  return user.plan || "FREE";
}
