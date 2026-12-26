// Everything behind the door: the screens, the way they lie on each other, and the bar.
import { Suspense, lazy, useEffect, useLayoutEffect, useRef } from 'react';
import { W } from './words';
import { useMe } from './store';
import { TABS, back, go, path, tab, tabFor, useStack } from './nav';
import { Icon, Logo, Quiet, Safe, Wait, menu } from './ui';
import { Report } from './door';
import { Home } from './home';
import { PostPage } from './post';
import { Notices, Following, Blocked, Settings, Profile, ProfileMap, MePage, SearchPage } from './me';
import { Messages, ChatPage, NewMessage, GroupPage } from './messages';
import { Market, ItemPage, Sell, MyItems } from './market';
import { TribePage, Voting, Members, TribeEdit, StartTribe, Flagged, WaitingList } from './tribe';
import { WritePost } from './write';
import { GatherForm, GatherPeople } from './gather';
const Admin = lazy(() => import('./admin').then((m) => ({ default: m.Admin })));

function Screen({ at }: { at: string }) {
  const [p] = at.split('#'), [, a = '', b = '', c = '', d = ''] = p.split('/');
  switch (a) {
    case '': return <Home />; case 'market': return <Market />; case 'messages': return <Messages />; case 'me': return <MePage />;
    case 'post': return <PostPage id={b} at={c === 'c' ? d : ''} />; case 'u': return c === 'map' ? <ProfileMap name={b} /> : <Profile name={b} />; case 'item': return c === 'edit' ? <Sell id={b} /> : <ItemPage id={b} />; case 'sell': return <Sell />; case 'items': return <MyItems />;
    case 'tribe': if (b === 'start') return <StartTribe level={+c || 1} />; return c === 'voting' ? <Voting id={b} /> : c === 'members' ? <Members id={b} /> : c === 'edit' ? <TribeEdit id={b} /> : c === 'flagged' ? <Flagged id={b} /> : c === 'waiting' ? <WaitingList id={b} /> : <TribePage id={b} />;
    case 'chat': return c === 'group' ? <GroupPage id={b} /> : <ChatPage id={b} />; case 'new': return <NewMessage />; case 'write': return <WritePost />; case 'gather': return <GatherForm />; case 'gathering': return c === 'people' ? <GatherPeople id={b} /> : <GatherForm id={b} />;
    case 'settings': return <Settings part={b} />; case 'following': return <Following />; case 'blocked': return <Blocked />; case 'notices': return <Notices />; case 'search': return <SearchPage />; case 'report': return <Report leave={back} />; case 'admin': return <Suspense fallback={<Wait />}><Admin part={b} /></Suspense>;
  } return <Quiet text={W.no('gone')} btn={W.back} go={back} />;
}

const plus = () => { if (path().startsWith('/market')) return go('/sell'); menu([{ t: W.plus.gathering, small: W.plus.gatheringText, n: 'star', do: () => go('/gather') }, { t: W.plus.post, small: W.plus.postText, n: 'pen', do: () => go('/write') }, { t: W.plus.sell, small: W.plus.sellText, n: 'market', do: () => go('/sell') }], W.plus.title); };
function Bar({ at, bare }: { at: string; bare?: boolean }) {
  const m = useMe(), on = at.startsWith('/u/') || at.startsWith('/notices') || at.startsWith('/search') ? '' : tabFor(at), T = ({ p, n, t, wide, many }: { p: string; n: string; t: string; wide?: boolean; many?: number }) => <button type="button" className={wide ? 'wide' : ''} aria-current={on === p ? 'page' : undefined} aria-label={many ? `${t}, ${many} ${W.me.new}` : undefined} onClick={() => tab(p)}><Icon n={n} s={23} />{t}{!!many && <span className="many new" aria-hidden="true">{many > 99 ? '99+' : many}</span>}</button>;
  return <nav className={bare ? 'bar bare' : 'bar'} aria-label={W.menu}><div className="logo"><Logo s={30} />{W.app}</div>{T({ p: '/', n: 'home', t: W.tabs.home })}{T({ p: '/market', n: 'market', t: W.tabs.market })}<button type="button" className="plus" aria-label={W.tabs.plus} onClick={plus}><Icon n="plus" s={24} w={2} /><span className="plusword">{W.plus.short}</span></button>{T({ p: '/messages', n: 'chat', t: W.tabs.messages, wide: true, many: m?.unread })}{T({ p: '/me', n: 'person', t: W.tabs.me })}</nav>;
}
// screens where the whole height belongs to one thing: writing, or one step at a time
const BARE = /^\/(post|chat|new|write|gather|gathering|sell|settings\/|search|report|admin|tribe\/start)|^\/(item|tribe)\/\d+\/edit/;

export function Inside() {
  const stack = useStack(), top = stack[stack.length - 1], seen = useRef<Set<string>>(new Set()), depth = useRef(stack.length), pages: { k: string; p: string; on: boolean; tab: boolean }[] = [];
  const came = stack.length > depth.current; useLayoutEffect(() => { depth.current = stack.length; }); if (TABS.includes(stack[0])) seen.current.add(stack[0]);
  for (const t of TABS) if (seen.current.has(t)) pages.push({ k: t, p: t, on: stack.length === 1 && stack[0] === t, tab: true }); stack.slice(1).forEach((p, i) => pages.push({ k: i + 1 + p, p, on: i === stack.length - 2, tab: false }));
  useEffect(() => { const h = document.querySelector<HTMLElement>('.page:not(.away)'); if (h && !h.contains(document.activeElement)) h.focus({ preventScroll: true }); }, [top]);
  return <><div className="stage">{pages.map((x) => <div key={x.k} className={'page' + (x.on ? (came && !x.tab ? ' come' : '') : ' away')} inert={!x.on} tabIndex={-1} role="main"><Safe><Screen at={x.p} /></Safe></div>)}</div><Bar at={top} bare={BARE.test(top)} /></>;
}
