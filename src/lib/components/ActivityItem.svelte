<script lang="ts">
  import { describeActivity } from '$shared/units'
  import MessageCircleIcon from '@lucide/svelte/icons/message-circle'
  import type { Component, Entry, GroupDetail, Member } from '$shared/api'
  import { COMMISSIONER_NAME, badgeFor, commissionerNote, isCommissioner } from '$lib/commissioner'
  import { activityLines, formatDateTime, formatFineShare, formatTime, formatWhen, memberLabel } from '$lib/format'
  import type { EntryImpact } from '$lib/impact'
  import { cn } from '$lib/utils'
  import CommentText from './CommentText.svelte'
  import CommissionerBadgeChip from './CommissionerBadgeChip.svelte'
  import EntryAmounts from './EntryAmounts.svelte'
  import ReactionBar from './ReactionBar.svelte'
  import UserAvatar from './UserAvatar.svelte'

  const INLINE_COMMENTS = 2
  /** Keeps the smallest log's bar visible. */
  const MIN_IMPACT_WIDTH = 0.08

  let { entry, group, componentsById, goalId, userId, membersById, now, impact, largestImpact = 0, showComments = false, compact = false, timeZone, onOpen }: {
    entry: Entry
    group: GroupDetail
    componentsById: Map<string, Component>
    goalId: string
    userId: string
    membersById: Map<string, Member>
    now: Date
    /** What the entry earned toward the goal, drawn against the goal's biggest entry. */
    impact?: EntryImpact
    largestImpact?: number
    showComments?: boolean
    compact?: boolean
    timeZone?: string
    onOpen: (focusComposer: boolean) => void
  } = $props()

  const member = $derived(membersById.get(entry.userId))
  const isMine = $derived(entry.userId === userId)
  const badge = $derived(badgeFor(group, entry.userId, now))
  const authorName = (id: string) => memberLabel(membersById, id, userId)
  const shownComments = $derived(entry.comments.slice(-INLINE_COMMENTS))

  const lines = $derived(activityLines(entry.amounts, componentsById))
  const bestLabel = $derived.by(() => {
    if (impact?.biggest) return 'Biggest log yet'
    const bests = impact?.bests ?? []
    if (bests.length > 1) return `${bests.length} personal bests`
    const name = componentsById.get(bests[0])?.name
    return name ? `Best ${name.toLowerCase()} yet` : null
  })
</script>

<article class="flex gap-3">
  <UserAvatar name={member?.name ?? '?'} avatarUrl={member?.avatarUrl ?? null} size="sm" tone={isMine ? 'highlight' : 'muted'} />
  <div class="min-w-0 flex-1">
    <button
      type="button"
      class="-mx-2 -my-1 block w-[calc(100%+1rem)] rounded-xl px-2 py-1 text-left transition-colors hover:bg-accent"
      aria-label="Open {isMine ? 'your' : `${authorName(entry.userId)}'s`} {describeActivity(lines)}, {formatDateTime(entry.occurredAt)}"
      onclick={() => onOpen(false)}
    >
      <span class="flex items-baseline justify-between gap-3">
        <span class="min-w-0 text-sm">
          <span class="font-medium">{authorName(entry.userId)}</span>
          {#if badge}<CommissionerBadgeChip {badge} compact static />{/if}
          <span class="text-muted-foreground">logged</span>
          <EntryAmounts {lines} />
        </span>
        <time class="shrink-0 text-xs text-muted-foreground" datetime={new Date(entry.occurredAt).toISOString()}>
          {timeZone ? formatTime(entry.occurredAt, timeZone) : formatWhen(entry.occurredAt, now)}
        </time>
      </span>
      {#if impact}
        <span class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {#if impact.contribution > 0}
            <span class="flex items-center gap-1.5" title="Share of the goal this log earned">
              <span class="relative h-1 w-8 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
                <span
                  class="absolute inset-y-0 left-0 rounded-full bg-foreground/55"
                  style="width: {Math.max(MIN_IMPACT_WIDTH, largestImpact > 0 ? impact.contribution / largestImpact : 0) * 100}%"
                ></span>
              </span>
              <span class="tabular">+{formatFineShare(impact.contribution)} of goal</span>
            </span>
          {:else}
            <span title="The group had already reached the target">Past the group target</span>
          {/if}
          {#if bestLabel}
            <span class="rounded-full bg-highlight px-1.5 py-px font-medium text-highlight-foreground">{bestLabel}</span>
          {/if}
        </span>
      {/if}
      {#if entry.note}
        <span class="mt-1.5 block w-fit max-w-full rounded-[14px] rounded-tl-[4px] bg-secondary px-3 py-1.5 text-sm break-words"><CommentText comment={{ body: entry.note, mentions: entry.noteMentions }} {userId} /></span>
      {/if}
      {#if entry.photoUrl}
        <img
          src={entry.photoUrl}
          alt=""
          loading="lazy"
          class={cn('mt-2 block aspect-[4/3] w-full rounded-2xl bg-secondary object-cover', compact ? 'max-w-40' : 'max-w-72')}
        />
      {/if}
    </button>

    {#if !compact || entry.reactions.length > 0 || entry.comments.length > 0}
      <div class="mt-2 flex items-center justify-between gap-2">
        <ReactionBar {entry} {group} {goalId} {userId} {membersById} />
        <button
          type="button"
          class="flex h-7 shrink-0 items-center gap-1 self-start rounded-full px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          aria-label={entry.comments.length ? `${entry.comments.length} comments` : 'Add a comment'}
          onclick={() => onOpen(true)}
        >
          <MessageCircleIcon class="size-4" />
          {#if entry.comments.length}<span class="tabular">{entry.comments.length}</span>{/if}
        </button>
      </div>
    {/if}

    {#if showComments && entry.comments.length > 0}
      <div class="mt-2.5 flex flex-col gap-2 border-l-2 border-border pl-3">
        {#if entry.comments.length > shownComments.length}
          <button type="button" class="w-fit text-xs font-medium text-muted-foreground hover:text-foreground" onclick={() => onOpen(false)}>
            View all {entry.comments.length} comments
          </button>
        {/if}
        {#each shownComments as comment (comment.id)}
          {@const note = commissionerNote(comment, entry.comments)}
          {@const commentBadge = badgeFor(group, comment.userId, now)}
          <p class="text-sm break-words">
            {#if isCommissioner(comment)}
              <span class="font-semibold">{COMMISSIONER_NAME}</span>
            {:else}
              <span class="font-semibold">{authorName(comment.userId!)}</span>
            {/if}
            {#if commentBadge}<CommissionerBadgeChip badge={commentBadge} compact />{/if}
            <span class="text-foreground/90"><CommentText {comment} {userId} /></span>
            {#if note}<span class="block text-xs text-muted-foreground">{note}</span>{/if}
          </p>
        {/each}
      </div>
    {/if}
  </div>
</article>
