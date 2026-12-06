import { createContext, useContext, type ReactNode } from 'react';

const TabActiveContext = createContext<boolean>(true);

export function TabActiveProvider({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  return (
    <TabActiveContext.Provider value={active}>
      {children}
    </TabActiveContext.Provider>
  );
}

export function useTabActive(): boolean {
  return useContext(TabActiveContext);
}
