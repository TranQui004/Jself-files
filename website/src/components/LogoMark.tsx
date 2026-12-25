export function LogoMark({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M4 5H14.5L20 10.5V12H13L10.5 9.5H4V5Z" fill="currentColor" />
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M4 13.5H20V19.5H4V13.5ZM10.75 15.5H13.25V17.75H10.75V15.5Z"
        fill="currentColor"
      />
    </svg>
  );
}
