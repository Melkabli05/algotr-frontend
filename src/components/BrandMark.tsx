export function BrandMark({ size = 20 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className="brand-mark-svg"
    >
      <path d="M14.2 6.5H17.8L24.8 24.5H21.1L16 11.4L10.9 24.5H7.2L14.2 6.5Z" fill="currentColor" />
      <path
        d="M16 18.5L18.5 21L16 23.5L13.5 21L16 18.5Z"
        fill="var(--brand-mark-accent, #7fd0e3)"
      />
    </svg>
  );
}
