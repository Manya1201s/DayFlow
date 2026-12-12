// Original flat illustrations drawn for DayFlow, so there are no third-party licences to track.
// They are inline SVG (a few KB, no requests) and follow the theme through CSS variables.
// All are decorative and hidden from screen readers.

const soft = "var(--accent-soft)";
const surface = "var(--surface)";
const accent = "var(--accent)";
const line = "var(--border)";

/** A day planner with a ticked list, a clock and a plant. */
export function PlannerArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 280 200" className={className} aria-hidden focusable="false">
      <ellipse cx="142" cy="184" rx="122" ry="10" fill={accent} opacity="0.1" />
      <rect x="52" y="30" width="150" height="148" rx="18" fill={surface} stroke={line} strokeWidth="2" />
      <path d="M52 48a18 18 0 0 1 18-18h114a18 18 0 0 1 18 18v14H52Z" fill={accent} />
      <rect x="82" y="20" width="9" height="22" rx="4.5" fill="var(--accent-strong)" />
      <rect x="163" y="20" width="9" height="22" rx="4.5" fill="var(--accent-strong)" />
      {[82, 112, 142].map((y, i) => (
        <g key={y}>
          <rect x="70" y={y - 9} width="20" height="20" rx="7" fill={["var(--success-vivid)", "var(--info-vivid)", soft][i]} />
          {i < 2 && <path d={`M75 ${y + 1}l4 4 7-8`} fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
          <rect x="100" y={y - 6} width={[78, 62, 70][i]} height="7" rx="3.5" fill={accent} opacity="0.35" />
          <rect x="100" y={y + 5} width={[48, 66, 40][i]} height="5" rx="2.5" fill={accent} opacity="0.16" />
        </g>
      ))}
      <circle cx="212" cy="66" r="30" fill={surface} stroke="var(--warn-vivid)" strokeWidth="6" />
      <path d="M212 51v16l11 7" fill="none" stroke={accent} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M232 150c0-18 8-28 22-32-2 18-8 28-22 32Z" fill="var(--success-vivid)" />
      <path d="M232 152c-1-14-8-23-20-27 1 15 7 23 20 27Z" fill="var(--success-vivid)" opacity="0.7" />
      <path d="M216 150h32l-4 28a5 5 0 0 1-5 4h-14a5 5 0 0 1-5-4Z" fill="var(--accent-strong)" />
      <path d="M30 78l4 9 9 4-9 4-4 9-4-9-9-4 9-4Z" fill="var(--warn-vivid)" />
      <circle cx="40" cy="142" r="6" fill="var(--info-vivid)" opacity="0.7" />
      <circle cx="248" cy="30" r="4" fill={accent} opacity="0.6" />
    </svg>
  );
}

/** A friendly robot, for the assistant and smart planner. */
export function RobotArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden focusable="false">
      <circle cx="60" cy="62" r="54" fill={soft} />
      <path d="M60 18v14" stroke={accent} strokeWidth="5" strokeLinecap="round" />
      <circle cx="60" cy="16" r="7" fill="var(--warn-vivid)" />
      <rect x="22" y="52" width="10" height="24" rx="5" fill="var(--accent-strong)" />
      <rect x="88" y="52" width="10" height="24" rx="5" fill="var(--accent-strong)" />
      <rect x="28" y="32" width="64" height="58" rx="22" fill={accent} />
      <rect x="37" y="44" width="46" height="32" rx="15" fill={surface} />
      <circle cx="50" cy="58" r="5" fill="var(--accent-strong)" />
      <circle cx="70" cy="58" r="5" fill="var(--accent-strong)" />
      <path d="M52 67q8 6 16 0" fill="none" stroke="var(--accent-strong)" strokeWidth="3" strokeLinecap="round" />
      <rect x="44" y="94" width="32" height="14" rx="7" fill="var(--accent-strong)" />
      <path d="M101 24l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5Z" fill="var(--info-vivid)" />
    </svg>
  );
}
