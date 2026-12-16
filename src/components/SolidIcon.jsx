// Solid icons of the blue LR Creator design (lucide has outlines only).
const SHAPES = {
  truck: (
    <>
      <path d="M2 5.5A1.5 1.5 0 0 1 3.5 4h10A1.5 1.5 0 0 1 15 5.5V16H9.9a3 3 0 0 0-5.8 0h-.6A1.5 1.5 0 0 1 2 14.5zM16.2 8H19a1.5 1.5 0 0 1 1.28.72l1.5 2.5c.15.23.22.5.22.78v2.5a1.5 1.5 0 0 1-1.5 1.5h-.6a3 3 0 0 0-3.7-2.12z" />
      <circle cx="7" cy="17" r="2.1" />
      <circle cx="17" cy="17" r="2.1" />
    </>
  ),
  pin: <path fillRule="evenodd" d="M12 2a7.5 7.5 0 0 0-7.5 7.5c0 5.3 5.5 10.6 6.9 11.8a.9.9 0 0 0 1.2 0c1.4-1.2 6.9-6.5 6.9-11.8A7.5 7.5 0 0 0 12 2zm0 10.3a2.8 2.8 0 1 1 0-5.6 2.8 2.8 0 0 1 0 5.6z" />,
  user: (
    <>
      <circle cx="12" cy="7.2" r="4.4" />
      <path d="M12 13.2c-4.7 0-8 2.3-8 5.6V20a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 20v-1.2c0-3.3-3.3-5.6-8-5.6z" />
    </>
  ),
  doc: (
    <>
      <path d="M6.5 2h7.6L20 7.9V20a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" />
      <path d="M8.5 11h7M8.5 14.3h7M8.5 17.6h4.5" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" />
    </>
  ),
};

export default function SolidIcon({ name, className = "w-5 h-5" }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={`shrink-0 ${className}`}>
      {SHAPES[name]}
    </svg>
  );
}
