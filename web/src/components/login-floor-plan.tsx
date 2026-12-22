import { cn } from '#/lib/utils'

const devices = [
  [120, 130],
  [250, 130],
  [650, 150],
  [650, 270],
  [130, 420],
  [130, 560],
  [610, 500],
  [700, 500],
  [340, 690],
] as const

/** A floor plan with one device pinned on it, shown next to the login form. */
export function LoginFloorPlan({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 800 800"
      preserveAspectRatio="xMidYMid slice"
      className={cn('bg-accent dark:bg-sidebar', className)}
    >
      <defs>
        <linearGradient id="login-pin" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1e9cd7" />
          <stop offset=".44" stopColor="#0075be" />
          <stop offset="1" stopColor="#005b97" />
        </linearGradient>
      </defs>

      <rect
        x="300"
        y="330"
        width="220"
        height="270"
        className="fill-primary/15"
      />

      <g
        fill="none"
        strokeWidth="9"
        className="stroke-accent-foreground opacity-45 dark:stroke-foreground dark:opacity-30"
      >
        <path d="M-20 40H820M-20 760H820" />
        <path d="M-20 240H60M130 240H380M450 240H520V40" />
        <path d="M520 240V330M520 330H620M690 330H820" />
        <path d="M-20 330H90M160 330H300V600H520V500M520 430V330H300" />
        <path d="M-20 600H60M130 600H300M520 600H580M650 600H820" />
        <path d="M430 600V640M430 710V760" />
      </g>

      <g
        fill="none"
        strokeWidth="3"
        className="stroke-accent-foreground/30 dark:stroke-foreground/20"
      >
        <path d="M60 240V170A70 70 0 0 1 130 240" />
        <path d="M380 240V170A70 70 0 0 1 450 240" />
        <path d="M620 330V400A70 70 0 0 0 690 330" />
        <path d="M90 330V400A70 70 0 0 0 160 330" />
        <path d="M520 430H590A70 70 0 0 1 520 500" />
        <path d="M60 600V670A70 70 0 0 0 130 600" />
        <path d="M580 600V670A70 70 0 0 0 650 600" />
        <path d="M430 640H360A70 70 0 0 0 430 710" />
      </g>

      <g className="fill-accent-foreground/35 dark:fill-foreground/25">
        {devices.map(([x, y]) => (
          <rect
            key={`${x}-${y}`}
            x={x - 16}
            y={y - 10}
            width="32"
            height="20"
            rx="4"
          />
        ))}
      </g>

      <g transform="translate(410 520)">
        <rect
          x="-62"
          y="-6"
          width="124"
          height="38"
          rx="6"
          fill="#0f172a"
          stroke="#475569"
          strokeWidth="1.5"
        />
        <circle cx="-44" cy="13" r="5" fill="#12a85c" />
        <circle cx="-30" cy="13" r="5" fill="#12a85c" />
        <circle cx="-16" cy="13" r="5" fill="#f7931e" />
        <path d="M2 2h14v22H2zM22 2h14v22H22zM42 2h14v22H42z" fill="#475569" />
        <path
          transform="translate(-122.6 -157) scale(.55)"
          d="M222.9 0c-51.81 0-93.8 42-93.8 93.8 0 88.88 93.8 177.81 93.8 177.81s93.8-91.34 93.8-177.81C316.71 42 274.71 0 222.9 0Zm0 137.01c-23.86 0-43.21-19.34-43.21-43.21s19.34-43.21 43.21-43.21 43.21 19.34 43.21 43.21-19.34 43.21-43.21 43.21Z"
          fill="url(#login-pin)"
        />
      </g>
    </svg>
  )
}
