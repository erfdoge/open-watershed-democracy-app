// Where a line in the bell, or a buzzing phone, takes someone.
export function to(kind: string, d: any): string {
  if (kind === 'message' || kind === 'market_message') return `/chat/${d.chat}`; if (kind === 'reply') return `/post/${d.post}${d.under || d.comment ? `/c/${d.under || d.comment}` : ''}`;
  if (['tribe_gathering', 'gathering_changed', 'gathering_canceled', 'what_decided', 'top_post', 'owner_post'].includes(kind)) return `/post/${d.post}`;
  if (['clock_started', 'voting_open'].includes(kind)) return `/tribe/${d.tribe}/voting`; if (kind === 'can_they_stay' || kind === 'please_review') return `/tribe/${d.tribe}/flagged`; if (kind === 'someone_applied') return `/tribe/${d.tribe}/waiting`;
  if (kind === 'not_let_in' || kind === 'put_out' || kind === 'full_while_away') return '/#map'; if (kind === 'level_open') return `/#level${d.level}`; if (kind === 'renewal') return '/'; if (d.tribe) return `/tribe/${d.tribe}`;
  if (kind === 'yours_hidden' || kind === 'yours_removed') return d.kind === 'post' ? `/post/${d.id}` : d.kind === 'item' ? '/items' : d.kind === 'comment' && d.post ? `/post/${d.post}/c/${d.id}` : d.kind === 'tribe' ? `/tribe/${d.id}` : d.kind === 'group' ? `/chat/${d.id}` : '/me'; return kind === 'renamed' ? '/me' : '/notices';
}
