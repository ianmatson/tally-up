<script lang="ts">
  import type { Comment } from '$shared/api'
  import { mentionSegments } from '$lib/mentions'

  let { comment, userId }: { comment: Pick<Comment, 'body' | 'mentions'>; userId: string } = $props()
</script>

{#each mentionSegments(comment.body, comment.mentions) as segment}{#if !segment.userId}{segment.text}{:else if segment.userId === userId}<span class="rounded-[5px] bg-highlight box-decoration-clone px-1 py-px font-semibold text-highlight-foreground">{segment.text}</span>{:else}<span class="font-semibold text-foreground">{segment.text}</span>{/if}{/each}
