const excludedStatuses = ["PENDING", "EXPIRED", "CANCELLED", "RESCHEDULED", "NO_SHOW"] as const;

export function appointmentEligibilityPredicate(statusExpression: string) {
  if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(statusExpression)) throw new Error("Invalid SQL status expression");
  return `${statusExpression} NOT IN (${excludedStatuses.map(status => `'${status}'`).join(",")})`;
}

export function isAppointmentCollectible(status: string) {
  return !(excludedStatuses as readonly string[]).includes(status);
}
