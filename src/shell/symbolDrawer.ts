import { createContext, useContext } from "react";

export const SymbolDrawerContext = createContext<(symbol: string) => void>(() => undefined);

export function useSymbolDrawer(): (symbol: string) => void {
  return useContext(SymbolDrawerContext);
}
