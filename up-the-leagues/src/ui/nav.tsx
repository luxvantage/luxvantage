import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type Tab = 'home' | 'squad' | 'tactics' | 'transfers' | 'club' | 'inbox';

export type Screen =
  | { type: 'club'; id: number }
  | { type: 'player'; id: number }
  | { type: 'league'; tier: number }
  | { type: 'leagues' }
  | { type: 'results'; day: number }
  | { type: 'fixture'; id: number }
  | { type: 'seasonReview'; season: number }
  | { type: 'fixtures'; clubId: number }
  | { type: 'cup' }
  | { type: 'history' }
  | { type: 'saves' }
  | { type: 'players' }
  | { type: 'message'; id: number }
  | { type: 'prematch' }
  | { type: 'match' }
  | { type: 'tactics' }
  | { type: 'deal'; playerId: number }
  | { type: 'finances' }
  | { type: 'facilities' }
  | { type: 'stadium' }
  | { type: 'youth' }
  | { type: 'staff' }
  | { type: 'board' }
  | { type: 'jobs' }
  | { type: 'press' };

interface NavValue {
  tab: Tab;
  stack: Screen[];
  setTab: (t: Tab) => void;
  push: (s: Screen) => void;
  /** replace the top screen (no new history entry) */
  replace: (s: Screen) => void;
  pop: () => void;
  reset: () => void;
}

const NavContext = createContext<NavValue | null>(null);

export function NavProvider({ children }: { children: ReactNode }) {
  const [tab, setTabState] = useState<Tab>('home');
  const [stack, setStack] = useState<Screen[]>([]);

  const push = useCallback((s: Screen) => {
    setStack((st) => [...st, s]);
    history.pushState({ depth: Date.now() }, '');
    window.scrollTo(0, 0);
  }, []);
  const replace = useCallback((s: Screen) => { setStack((st) => (st.length ? [...st.slice(0, -1), s] : [s])); window.scrollTo(0, 0); }, []);
  const pop = useCallback(() => setStack((st) => st.slice(0, -1)), []);
  const setTab = useCallback((t: Tab) => { setTabState(t); setStack([]); window.scrollTo(0, 0); }, []);
  const reset = useCallback(() => { setTabState('home'); setStack([]); }, []);

  useEffect(() => {
    const onPop = () => setStack((st) => st.slice(0, -1));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const value = useMemo(() => ({ tab, stack, setTab, push, replace, pop: () => { if (stack.length) history.back(); else pop(); }, reset }), [tab, stack, setTab, push, replace, pop, reset]);
  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
}

export function useNav() {
  const v = useContext(NavContext);
  if (!v) throw new Error('NavProvider missing');
  return v;
}
