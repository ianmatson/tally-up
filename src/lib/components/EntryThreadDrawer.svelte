<script lang="ts">
  import ArrowUpIcon from '@lucide/svelte/icons/arrow-up'
  import AtSignIcon from '@lucide/svelte/icons/at-sign'
  import BotIcon from '@lucide/svelte/icons/bot'
  import PencilIcon from '@lucide/svelte/icons/pencil'
  import PinIcon from '@lucide/svelte/icons/pin'
  import Trash2Icon from '@lucide/svelte/icons/trash-2'
  import { createMutation, useQueryClient } from '@tanstack/svelte-query'
  import { tick, untrack } from 'svelte'
  import type { Comment, Entry, GoalDetail, GroupDetail, User } from '$shared/api'
  import { LIMITS } from '$shared/limits'
  import { memberHandles } from '$shared/social'
  import { api } from '$lib/api'
  import {
    COMMISSIONER_NAME,
    POLL_INTERVAL_MS,
    POLL_TIMEOUT_MS,
    activePin,
    badgeFor,
    canRemoveEffect,
    commissionerNote,
    formatExpiry,
    isCommissioner,
    pendingCommentIds,
    withoutComment,
  } from '$lib/commissioner'
  import { refreshEffects, removeEffects } from '$lib/commissioner-effects'
  import { activityLines, formatDateTime, formatWhen, memberLabel } from '$lib/format'
  import { describeActivity } from '$shared/units'
  import { activeMention, completeMention, mentionOptions, startMention, type MentionOption } from '$lib/mentions'
  import { goalQuery } from '$lib/queries'
  import { cn } from '$lib/utils'
  import { Button } from '$lib/components/ui/button'
  import * as Drawer from '$lib/components/ui/drawer'
  import ConfirmDialog from './ConfirmDialog.svelte'
  import CommentText from './CommentText.svelte'
  import CommissionerBadgeChip from './CommissionerBadgeChip.svelte'
  import DrawerCloseButton from './DrawerCloseButton.svelte'
  import MentionPicker from './MentionPicker.svelte'
  import ReactionBar from './ReactionBar.svelte'
  import UserAvatar from './UserAvatar.svelte'

  let { open = $bindable(false), entry, goal, group, user, now, focusComposer, jumpToCommentId = null, onEdit }: {
    open: boolean
    entry: Entry | null
    goal: GoalDetail
    group: GroupDetail
    user: User
    now: Date
    focusComposer: boolean
    /** Bring this comment into view when the drawer opens. */
    jumpToCommentId?: string | null
    onEdit: (entry: Entry) => void
  } = $props()

  const queryClient = useQueryClient()
  const membersById = $derived(new Map(group.members.map((m) => [m.id, m])))
  const componentsById = $derived(new Map(goal.components.map((c) => [c.id, c])))
  const canEdit = $derived(!!entry && !goal.archived && (entry.userId === user.id || group.isAdmin))

  let draft = $state('')
  let commentToDelete = $state<{ entryId: string; commentId: string; kind: 'comment' | 'reply' | 'tagged' } | null>(null)
  let composer = $state<HTMLTextAreaElement | null>(null)
  let scroller = $state<HTMLDivElement | null>(null)

  $effect(() => {
    if (open && focusComposer) requestAnimationFrame(() => composer?.focus())
  })

  $effect(() => {
    if (!open || !jumpToCommentId || !scroller) return
    const list = scroller
    const target = list.querySelector(`[data-comment-id="${CSS.escape(jumpToCommentId)}"]`)
    if (!target) return
    // Scroll the thread itself: scrollIntoView would also drag the drawer while it slides in.
    requestAnimationFrame(() => {
      const [outer, inner] = [list.getBoundingClientRect(), target.getBoundingClientRect()]
      list.scrollTop += inner.top - outer.top - (outer.height - inner.height) / 2
    })
  })

  const pin = $derived(activePin(group, now))
  const removeEffect = createMutation(() => removeEffects(queryClient, group.id))

  let draftEntryId = $state<string | null>(null)
  $effect.pre(() => {
    if (entry && entry.id !== draftEntryId) {
      draftEntryId = entry.id
      draft = ''
    }
  })

  function updateComments(entryId: string, change: (comments: Comment[]) => Comment[]) {
    queryClient.setQueryData(goalQuery(goal.id).queryKey, (data: GoalDetail | undefined) =>
      data && { ...data, entries: data.entries.map((e) => (e.id === entryId ? { ...e, comments: change(e.comments) } : e)) },
    )
  }

  const post = createMutation(() => ({
    mutationFn: ({ entryId, body }: { entryId: string; body: string }) =>
      api<Comment>(`/entries/${entryId}/comments`, { method: 'POST', body: { body } }),
    onSuccess: (comment, { entryId, body }) => {
      commentsEdited++
      updateComments(entryId, (comments) => [...comments, comment])
      if (draft.trim() === body) draft = ''
      scrollToEnd()
    },
  }))

  const remove = createMutation(() => ({
    mutationFn: ({ commentId }: { entryId: string; commentId: string }) => api(`/comments/${commentId}`, { method: 'DELETE' }),
    onSuccess: (_result, { entryId, commentId }) => {
      commentsEdited++
      updateComments(entryId, (comments) => withoutComment(comments, commentId))
      // A deleted comment takes its pin with it, and a deleted reply takes whatever it handed out.
      refreshEffects(queryClient, group.id)
    },
  }))

  // Bumped by every local change to the thread, so a poll that started before it cannot undo it.
  let commentsEdited = 0
  let replyTimedOut = $state(false)
  const awaitingReply = $derived.by(() => {
    const waiting = open && entry ? pendingCommentIds(entry.comments) : []
    return waiting.length ? `${entry!.id}:${waiting}` : ''
  })

  $effect(() => {
    if (!awaitingReply) return
    const entryId = awaitingReply.slice(0, awaitingReply.indexOf(':'))
    let stopped = false
    let fetching = false
    replyTimedOut = false

    async function poll() {
      if (fetching || document.hidden) return
      fetching = true
      const edited = commentsEdited
      const comments = await api<Comment[]>(`/entries/${entryId}/comments`).catch(() => null)
      fetching = false
      if (stopped || !comments || edited !== commentsEdited || post.isPending || remove.isPending) return
      const known = new Set(untrack(() => entry)?.comments.map((c) => c.id))
      updateComments(entryId, () => comments)
      if (comments.some((c) => isCommissioner(c) && !known.has(c.id))) scrollToEnd()
    }

    const interval = setInterval(poll, POLL_INTERVAL_MS)
    const timeout = setTimeout(() => {
      clearInterval(interval)
      stopped = true
      replyTimedOut = true
    }, POLL_TIMEOUT_MS)
    return () => {
      stopped = true
      clearInterval(interval)
      clearTimeout(timeout)
    }
  })

  const scrollToEnd = () => tick().then(() => scroller?.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' }))

  const PICKER_ID = 'mention-picker'
  const handles = $derived(memberHandles(group.members))
  const canTag = $derived(group.commissionerEnabled || group.members.some((m) => m.id !== user.id))
  // Where the caret sits while the composer has focus and nothing is selected.
  let caret = $state<number | null>(null)
  let dismissedAt = $state<number | null>(null)
  let activeOption = $state(0)
  const mention = $derived(caret === null ? null : activeMention(draft, caret))
  const options = $derived(
    mention && mention.start !== dismissedAt
      ? mentionOptions(group.members, handles, mention.query, { exclude: user.id, commissioner: group.commissionerEnabled })
      : [],
  )

  function syncCaret() {
    const el = composer
    caret = el && document.activeElement === el && el.selectionStart === el.selectionEnd ? el.selectionStart : null
    if (caret === null || !activeMention(el!.value, caret)) dismissedAt = null
  }

  async function applyEdit(edit: { text: string; caret: number } | null) {
    if (!edit) return
    draft = edit.text
    dismissedAt = null
    activeOption = 0
    await tick()
    composer?.focus()
    composer?.setSelectionRange(edit.caret, edit.caret)
    caret = edit.caret
  }

  const pickOption = (option: MentionOption) =>
    mention && caret !== null && applyEdit(completeMention(draft, mention.start, caret, option.handle, LIMITS.comment))

  function startTag() {
    const start = composer?.selectionStart ?? draft.length
    const end = composer?.selectionEnd ?? start
    // Already on a tag: bring its suggestions back rather than typing a second @.
    if (start === end && activeMention(draft, start)) return applyEdit({ text: draft, caret: start })
    return applyEdit(startMention(draft, start, end, LIMITS.comment))
  }

  const authorName = (id: string) => memberLabel(membersById, id, user.id)

  function submit(event: SubmitEvent) {
    event.preventDefault()
    if (!entry || !draft.trim() || post.isPending) return
    post.mutate({ entryId: entry.id, body: draft.trim() })
  }

  function onComposerKeydown(event: KeyboardEvent) {
    if (event.isComposing) return
    if (options.length && mention) {
      const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
      if (step) {
        event.preventDefault()
        activeOption = (activeOption + step + options.length) % options.length
        return
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) {
        event.preventDefault()
        void pickOption(options[activeOption] ?? options[0])
        return
      }
      if (event.key === 'Escape') {
        // Closes the suggestions only, not the drawer.
        event.preventDefault()
        event.stopPropagation()
        dismissedAt = mention.start
        return
      }
    }
    if (event.key !== 'Enter' || event.shiftKey) return
    event.preventDefault()
    ;(event.currentTarget as HTMLTextAreaElement).form?.requestSubmit()
  }
</script>

<Drawer.Root bind:open>
  <Drawer.Content>
    {#if entry}
      {@const owner = membersById.get(entry.userId)}
      {@const ownerBadge = badgeFor(group, entry.userId, now)}
      <div class="mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col">
        <Drawer.Header class="relative px-4 pt-3 pb-3 text-left">
          <div class="flex items-center gap-3 pr-10">
            <UserAvatar name={owner?.name ?? '?'} avatarUrl={owner?.avatarUrl ?? null} tone={entry.userId === user.id ? 'highlight' : 'muted'} />
            <div class="min-w-0">
              <Drawer.Title class="text-base font-semibold tracking-tight">
                {authorName(entry.userId)} logged {describeActivity(activityLines(entry.amounts, componentsById))}
              </Drawer.Title>
              <Drawer.Description class="flex flex-wrap items-center gap-x-2 gap-y-1">
                {formatDateTime(entry.occurredAt)}
                {#if ownerBadge}<CommissionerBadgeChip badge={ownerBadge} />{/if}
              </Drawer.Description>
            </div>
          </div>
          <DrawerCloseButton />
        </Drawer.Header>

        <div bind:this={scroller} class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-2">
          {#if entry.note}
            <p class="w-fit max-w-full rounded-[16px] rounded-tl-[4px] bg-secondary px-3.5 py-2 break-words">{entry.note}</p>
          {/if}
          {#if entry.photoUrl}
            <img src={entry.photoUrl} alt="Attached to this entry" class="max-h-[50vh] max-w-full self-start rounded-2xl" />
          {/if}
          <div class="flex items-center justify-between gap-2">
            <ReactionBar {entry} {group} goalId={goal.id} userId={user.id} {membersById} />
            {#if canEdit}
              <Button variant="ghost" size="sm" class="text-muted-foreground" onclick={() => onEdit(entry)}>
                <PencilIcon /> Edit
              </Button>
            {/if}
          </div>

          <section aria-label="Comments" class="flex flex-col gap-3 border-t pt-4">
            {#if entry.comments.length === 0}
              <p class="text-sm text-muted-foreground">No comments yet. Say something nice.</p>
            {/if}
            {#each entry.comments as comment (comment.id)}
              {@const author = comment.userId === null ? undefined : membersById.get(comment.userId)}
              {@const note = commissionerNote(comment, entry.comments, replyTimedOut)}
              {@const badge = badgeFor(group, comment.userId, now)}
              {@const pinned = pin?.commentId === comment.id}
              <div class={cn('group flex gap-2.5', pinned && '-mx-2 rounded-2xl bg-highlight/20 px-2 py-2')} data-comment-id={comment.id}>
                {#if isCommissioner(comment)}
                  <span class="grid size-6 shrink-0 place-items-center rounded-full bg-secondary text-muted-foreground" aria-hidden="true">
                    <BotIcon class="size-3.5" />
                  </span>
                {:else}
                  <UserAvatar name={author?.name ?? '?'} avatarUrl={author?.avatarUrl ?? null} size="sm" tone={comment.userId === user.id ? 'highlight' : 'muted'} />
                {/if}
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-baseline gap-x-2 text-xs">
                    {#if comment.userId === null}
                      <span class="font-medium">{COMMISSIONER_NAME}</span>
                    {:else}
                      <span class="font-medium">{authorName(comment.userId)}</span>
                    {/if}
                    {#if badge}<CommissionerBadgeChip {badge} class="-mx-0.5 self-center" />{/if}
                    <span class="text-muted-foreground">{formatWhen(comment.createdAt, now)}</span>
                  </div>
                  {#if pinned && pin}
                    <p class="mt-0.5 mb-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                      <PinIcon class="size-3.5 shrink-0" aria-hidden="true" />
                      <span>Pinned by {COMMISSIONER_NAME} · {formatExpiry(pin.expiresAt, now)}</span>
                      {#if canRemoveEffect(group, pin.userId, user.id)}
                        <button
                          type="button"
                          class="font-medium text-foreground underline-offset-2 hover:underline disabled:opacity-60"
                          disabled={removeEffect.isPending}
                          onclick={() => removeEffect.mutate([pin.id])}
                        >
                          Unpin
                        </button>
                      {/if}
                    </p>
                  {/if}
                  <p class="text-sm break-words whitespace-pre-line"><CommentText {comment} userId={user.id} /></p>
                  {#if group.commissionerEnabled && isCommissioner(comment) && comment.commissionerReaction}
                    <p class="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span class="grid h-6 min-w-6 place-items-center rounded-full bg-secondary px-1 text-sm leading-none" aria-hidden="true">{comment.commissionerReaction}</span>
                      <span>Reacted <span class="sr-only">with {comment.commissionerReaction}</span> to this workout</span>
                      {#if canRemoveEffect(group, entry.userId, user.id)}
                        <button
                          type="button"
                          class="font-medium text-foreground underline-offset-2 hover:underline disabled:opacity-60"
                          aria-label="Remove the {COMMISSIONER_NAME} reaction"
                          disabled={removeEffect.isPending}
                          onclick={() => removeEffect.mutate([comment.id])}
                        >
                          Remove
                        </button>
                      {/if}
                    </p>
                  {/if}
                  {#if note}
                    <p class="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
                      <BotIcon class={cn('size-3.5 shrink-0', comment.commissionerStatus === 'pending' && !replyTimedOut && 'animate-pulse')} />
                      {note}
                    </p>
                  {/if}
                </div>
                {#if comment.userId === user.id || group.isAdmin}
                  <button
                    type="button"
                    class="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground/60 transition-colors hover:bg-secondary hover:text-destructive"
                    aria-label={isCommissioner(comment) ? `Delete ${COMMISSIONER_NAME} reply` : 'Delete comment'}
                    disabled={remove.isPending}
                    onclick={() =>
                      (commentToDelete = {
                        entryId: entry.id,
                        commentId: comment.id,
                        kind: isCommissioner(comment) ? 'reply' : entry.comments.some((c) => c.replyTo === comment.id) ? 'tagged' : 'comment',
                      })}
                  >
                    <Trash2Icon class="size-3.5" />
                  </button>
                {/if}
              </div>
            {/each}
          </section>
        </div>

        <form class="relative flex flex-col gap-2 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" onsubmit={submit}>
          {#if options.length}
            <MentionPicker id={PICKER_ID} {options} active={activeOption} onSelect={pickOption} onHover={(index) => (activeOption = index)} />
          {/if}
          <p class="sr-only" role="status">
            {#if options.length}{options.length} {options.length === 1 ? 'suggestion' : 'suggestions'}. Use the arrow keys, then Enter to tag.{/if}
          </p>
          <div class="flex items-end gap-2">
            <div class="flex min-w-0 flex-1 items-end rounded-[20px] bg-secondary focus-within:ring-3 focus-within:ring-ring/50">
              <textarea
                bind:this={composer}
                bind:value={draft}
                rows="1"
                maxlength={LIMITS.comment}
                placeholder="Add a comment"
                aria-label="Add a comment"
                role={options.length ? 'combobox' : undefined}
                aria-autocomplete={options.length ? 'list' : undefined}
                aria-expanded={options.length ? true : undefined}
                aria-controls={options.length ? PICKER_ID : undefined}
                aria-activedescendant={options.length ? `${PICKER_ID}-${activeOption}` : undefined}
                class={cn(
                  'field-sizing-content max-h-32 min-h-10 min-w-0 flex-1 resize-none bg-transparent py-2 pl-4 outline-none placeholder:text-muted-foreground',
                  canTag ? 'pr-1' : 'pr-4',
                )}
                onkeydown={onComposerKeydown}
                oninput={() => {
                  activeOption = 0
                  syncCaret()
                }}
                onkeyup={syncCaret}
                onclick={syncCaret}
                onselect={syncCaret}
                onfocus={syncCaret}
                onblur={syncCaret}
              ></textarea>
              {#if canTag}
                <button
                  type="button"
                  class="grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50"
                  aria-label="Tag someone"
                  disabled={draft.length + 2 > LIMITS.comment}
                  onmousedown={(event) => event.preventDefault()}
                  onclick={startTag}
                >
                  <AtSignIcon class="size-[1.125rem]" />
                </button>
              {/if}
            </div>
            <Button type="submit" size="icon" class="size-10 shrink-0 rounded-full" aria-label="Send comment" disabled={!draft.trim() || post.isPending}>
              <ArrowUpIcon class="size-5" />
            </Button>
          </div>
        </form>
      </div>
    {/if}
  </Drawer.Content>
</Drawer.Root>

<ConfirmDialog
  bind:open={() => commentToDelete !== null, (open) => !open && (commentToDelete = null)}
  title={commentToDelete?.kind === 'reply' ? `Delete this ${COMMISSIONER_NAME} reply?` : 'Delete this comment?'}
  description={commentToDelete?.kind === 'tagged'
    ? `Everyone in the group stops seeing it and the ${COMMISSIONER_NAME} reply to it. You cannot undo this.`
    : 'Everyone in the group stops seeing it. You cannot undo this.'}
  confirmLabel={commentToDelete?.kind === 'reply' ? 'Delete reply' : 'Delete comment'}
  onConfirm={() => commentToDelete && remove.mutate(commentToDelete)}
/>
