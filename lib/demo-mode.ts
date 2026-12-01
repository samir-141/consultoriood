import { env } from "node:process";

export function isDemoEnabled() {
  if (env.DENTAL_DEMO_MODE !== undefined) return env.DENTAL_DEMO_MODE === "true";
  return env.NODE_ENV === "development" || env.NODE_ENV === "test";
}

export function isDemoQuickAccessEnabled() {
  return isDemoEnabled() && env.NODE_ENV !== "production";
}
