import type { IconName } from "@blueprintjs/core";
import type { ReactNode } from "react";
import { StateView } from "./StateView";

export { errorClass } from "./StateView";

interface Query {
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
}

export function Loadable({
  query,
  empty,
  emptyIcon,
  emptyAction,
  isEmpty = false,
  unavailable,
  isUnavailable = false,
  rows = 3,
  children,
}: {
  query: Query;
  empty?: string;
  emptyIcon?: IconName;
  emptyAction?: ReactNode;
  isEmpty?: boolean;
  unavailable?: string;
  isUnavailable?: boolean;
  rows?: number;
  children: ReactNode;
}) {
  if (query.isLoading) {
    return <StateView state="loading" rows={rows} />;
  }
  if (query.isError) {
    return <StateView state="error" error={query.error} onRetry={() => query.refetch()} />;
  }
  if (isUnavailable) {
    return (
      <StateView
        state="unavailable"
        message={unavailable}
        onRetry={() => query.refetch()}
        action={emptyAction}
      />
    );
  }
  if (isEmpty && empty) {
    return <StateView state="empty" message={empty} icon={emptyIcon} action={emptyAction} />;
  }
  return <>{children}</>;
}
