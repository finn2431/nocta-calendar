export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <circle cx="15.5" cy="16.5" r="9" stroke="currentColor" strokeWidth="1.6" opacity="0.95" />
      <circle cx="15.5" cy="16.5" r="3.2" stroke="currentColor" strokeWidth="1.3" opacity="0.45" />
      <circle cx="24.2" cy="8.6" r="3.1" fill="currentColor" />
      <path d="M5.5 20.5c4.5 2.4 10.2 3.3 15.7 2.1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" opacity="0.4" />
    </svg>
  )
}
