import type { EarnedTitle, TitleId } from './achievements'

export type User = {
  id: string
  name: string
  email: string
  avatarUrl: string | null
}

/** Why Google sign-in sent someone back, in the query of the page they return to. */
export const SIGN_IN_PROBLEM_PARAM = 'sign-in'
export type SignInProblem = 'failed' | 'unverified'

export type Member = {
  id: string
  name: string
  avatarUrl: string | null
  selectedTitle?: TitleId | null
  joinedAt: number
  isAdmin: boolean
}

export type GroupSummary = {
  id: string
  name: string
  isAdmin: boolean
  memberCount: number
}

export type GoalSummary = {
  id: string
  name: string
  startDate: string
  endDate: string
  archived: boolean
}

/** How a goal went, for the history list. Worked out on the server so the list does not load every goal's entries. */
export type GoalOutcome = {
  goalId: string
  phase: 'upcoming' | 'active' | 'finished'
  /** Share of the goal the group reached, capped at 1. */
  fraction: number
  /** The day the last activity reached its target, when the group completed the goal. */
  completedOn: string | null
  /** Members who logged at least once. */
  contributors: number
  /** Share of the goal's days that have happened, which is how far across `trend` reaches. */
  elapsed: number
  /** Group progress over those days, sampled evenly. */
  trend: number[]
  you: { share: number; rank: number; of: number } | null
}

export type CommissionerBadge = {
  id: string
  userId: string | null // null is the Commissioner
  label: string
  description: string | null // shown when the badge is tapped; null on badges from before descriptions
  emoji: string
  color: 'gold' | 'blue' | 'green' | 'purple' | 'red'
  expiresAt: number | null
}

export type CommissionerPin = {
  id: string
  goalId: string
  entryId: string
  commentId: string
  userId: string
  body: string
  expiresAt: number
}

export type CommissionerBanner = {
  id: string
  body: string
  dismissed: boolean
}

export type GroupDetail = {
  id: string
  name: string
  timezone: string
  isAdmin: boolean
  inviteCode: string | null
  members: Member[]
  goals: GoalSummary[]
  commissionerEnabled?: boolean
  // Admins only. null means the built-in default character sheet.
  commissionerPersonality?: string | null
  commissionerBadges?: CommissionerBadge[]
  commissionerPin?: CommissionerPin | null
  commissionerBanner?: CommissionerBanner | null
  achievementsEnabled?: boolean
  earnedTitles?: EarnedTitle[]
}

export const COMPONENT_PERIODS = ['day', 'week', 'month'] as const
export type ComponentPeriod = (typeof COMPONENT_PERIODS)[number]

export type Component = {
  id: string
  name: string
  unit: string
  target: number
  /** Percent of the goal, derived from the relations below when the goal is saved. */
  weight: number
  period: ComponentPeriod
  /** "1 unit of this = ratio units of relativeTo". Null for the first component and for goals saved before relations. */
  relativeTo: string | null
  ratio: number | null
}

export type EntryAmount = {
  componentId: string
  amount: number
}

export type Entry = {
  id: string
  userId: string
  amounts: EntryAmount[]
  date: string
  note: string | null
  /** Members tagged in the note. */
  noteMentions?: CommentMention[]
  /** Set while a Commissioner tag in the note has no reply. The reply itself arrives as a comment. */
  commissionerStatus?: Comment['commissionerStatus']
  occurredAt: number
  createdAt: number
  photoUrl: string | null
  reactions: Reaction[]
  comments: Comment[]
}

export type Reaction = {
  emoji: string
  userIds: string[]
}

/** UTF-16 offsets into the posted body, including @ and excluding end. */
export type CommentMention = { userId: string; start: number; end: number }

export type Comment = {
  id: string
  /** Null for the Commissioner. */
  userId: string | null
  mentions?: CommentMention[]
  /** On a Commissioner comment: the tagged comment it answers. A reply to a tag in the note has none. */
  replyTo?: string
  commissionerStatus?: 'pending' | 'limited' | 'unavailable'
  commissionerReaction?: string
  body: string
  createdAt: number
}

export type NotificationSettings = {
  reminders: boolean
  reminderMinute: number
  reminderDays: number
  contributions: boolean
  comments: boolean
  timezone: string
}

export type NotificationConfig = {
  settings: NotificationSettings
  vapidPublicKey: string
}

export type PushSubscriptionInput = {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

export type GoalDetail = GoalSummary & {
  components: Component[]
  entries: Entry[]
}

export type ComponentInput = {
  id?: string
  name: string
  unit: string
  target: number
  /** Index of an earlier component in the same list; null for the first. The server derives weights from these. */
  relativeTo: number | null
  ratio: number | null
  period?: ComponentPeriod
}

export type GoalInput = {
  name: string
  startDate: string
  endDate: string
  components: ComponentInput[]
  removedComponentIds: string[]
}

export type EntryInput = {
  amounts: EntryAmount[]
  occurredAt: number
  note: string | null
}

export type InvitePreview = {
  groupId: string
  groupName: string
  memberCount: number
  alreadyMember: boolean
}
