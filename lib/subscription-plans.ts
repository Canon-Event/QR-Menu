export const subscriptionPlans = {
  standard: { name: 'Standard', tier: 2, monthlyPaise: 149900, setupPaise: 0 },
  premium: { name: 'Premium', tier: 3, monthlyPaise: 299900, setupPaise: 160000 },
} as const
export type PaidPlan = keyof typeof subscriptionPlans
export function isPaidPlan(value: unknown): value is PaidPlan { return value === 'standard' || value === 'premium' }
