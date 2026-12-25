import type { ReactNode } from "react";

const SHAPES: Record<string, ReactNode> = {
  priceLine: <path d="M2 9 H10.5 M10.5 6 H16 V12 H10.5 Z" />,
  magnet: <path d="M4.5 3 V9 A4.5 4.5 0 0 0 13.5 9 V3 M4.5 6 H7.5 M10.5 6 H13.5" />,
};

export function ToolIcon({ name }: { name: string }) {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {SHAPES[name]}
    </svg>
  );
}
