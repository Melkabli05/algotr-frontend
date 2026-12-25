import { useSyncExternalStore } from "react";

export const PHONE = "(max-width: 599px)";
export const PHONE_VIEWS = [
  "/",
  "/dashboard",
  "/command-center",
  "/positions",
  "/markets",
  "/risk",
  "/signals",
  "/system",
  "/blotter",
  "/compliance",
  "/reconciliation",
  "/audit",
];

function isPhoneViewport(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(PHONE).matches;
}

export function usePhone(): boolean {
  return useSyncExternalStore(
    (listener) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return () => {};
      }
      const query = window.matchMedia(PHONE);
      query.addEventListener("change", listener);
      return () => query.removeEventListener("change", listener);
    },
    isPhoneViewport,
    () => false,
  );
}

export function allowedOnPhone(path: string): boolean {
  const cleanPath = path.split("?")[0] || "/";
  return PHONE_VIEWS.some((view) =>
    view === "/" ? cleanPath === "/" : cleanPath === view || cleanPath.startsWith(`${view}/`),
  );
}
