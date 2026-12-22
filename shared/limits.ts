export const LIMITS = {
  name: 60,
  loginCode: 6,
  amount: 1_000_000,
  target: 1_000_000_000,
  unit: 20,
  note: 200,
  comment: 500,
  personality: 4000,
  components: 20,
  goalDays: 366,
  /** Groups one person can be in, and people one group can have. */
  groups: 30,
  groupMembers: 100,
} as const
