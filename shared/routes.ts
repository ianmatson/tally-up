export const GROUP_TABS = [
  { id: 'dashboard', path: '', navLabel: 'Home', title: 'Home', inNav: true },
  { id: 'feed', path: 'feed', navLabel: 'Feed', title: 'Feed', inNav: true },
  { id: 'leaderboard', path: 'leaderboard', navLabel: 'Leaders', title: 'Leaderboard', inNav: true },
  { id: 'you', path: 'you', navLabel: 'You', title: 'You', inNav: true },
  { id: 'history', path: 'history', navLabel: 'History', title: 'History', inNav: false },
  { id: 'admin', path: 'admin', navLabel: 'Admin', title: 'Admin', inNav: false },
] as const

export type GroupTab = (typeof GROUP_TABS)[number]['id']

export const groupTabHref = (groupId: string, tab: (typeof GROUP_TABS)[number]) =>
  tab.path ? `/g/${groupId}/${tab.path}` : `/g/${groupId}`

export type Route =
  | { name: 'home' }
  | { name: 'sign-in' }
  | { name: 'groups' }
  | { name: 'new-goal' }
  | { name: 'settings' }
  | { name: 'join'; code: string }
  | { name: 'group'; groupId: string; tab: GroupTab }
  | { name: 'not-found' }

/** The app's own pages. The Worker sends every other address to the marketing site. */
export function resolveRoute(pathname: string): Route {
  const segments = pathname.split('/').filter(Boolean)
  if (segments.length === 0) return { name: 'home' }
  if (segments[0] === 'sign-in' && segments.length === 1) return { name: 'sign-in' }
  if (segments[0] === 'groups' && segments.length === 1) return { name: 'groups' }
  if (segments[0] === 'new' && segments.length === 1) return { name: 'new-goal' }
  if (segments[0] === 'settings' && segments.length === 1) return { name: 'settings' }
  if (segments[0] === 'join' && segments.length === 2) return { name: 'join', code: segments[1] }
  if (segments[0] === 'g' && (segments.length === 2 || segments.length === 3)) {
    const tab = GROUP_TABS.find((t) => t.path === (segments[2] ?? ''))
    if (tab) return { name: 'group', groupId: segments[1], tab: tab.id }
  }
  return { name: 'not-found' }
}
