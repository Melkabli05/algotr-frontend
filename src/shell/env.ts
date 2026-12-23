import { useAccountQuery } from "../api/queries";

export type Env = "paper" | "live" | "unknown";

export function useEnv(): Env {
  const account = useAccountQuery();
  if (!account.data) return "unknown";
  return account.data.paper ? "paper" : "live";
}
