// Siddheshwer Transport logo: black circle with a bold white "ST".
// `ring` adds a white outline for dark backgrounds. Same drawing as public/favicon.svg.
export default function BrandLogo({ size = 32, ring = false, className = "" }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label="Siddheshwer Transport" className={`shrink-0 ${className}`}>
      {ring && <circle cx="50" cy="50" r="50" fill="#ffffff" />}
      <circle cx="50" cy="50" r={ring ? 45 : 50} fill="#000000" />
      <text
        x="50"
        y="51"
        textAnchor="middle"
        dominantBaseline="central"
        fill="#ffffff"
        fontSize={ring ? 37 : 41}
        fontWeight="900"
        fontFamily="'Arial Black', Arial, 'Helvetica Neue', sans-serif"
        letterSpacing="1"
      >
        ST
      </text>
    </svg>
  );
}
