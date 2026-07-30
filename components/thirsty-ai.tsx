"use client";

/*
 * Thirsty AI
 *
 * A ticker for the water and electricity that AI inference burns worldwide.
 * Inference only. Training is somebody else's project.
 *
 * The numbers are deliberately boring. Wherever a source gave a range I took
 * the bottom of it, and wherever a measured figure argued with an estimated
 * one I took the measurement. The point was never to produce the scariest
 * number available. It was to produce one that survives a hostile reading,
 * which is a much harder brief and a lot less fun.
 *
 * Full derivation, sources and changelog: METHODOLOGY-PHASE-1.md
 *
 * If you are here to check my arithmetic: good. Start at `burn()`.
 */

import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type Variants,
} from "framer-motion";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from "react";

/* -------------------------------------------------------------------------
   The methodology, as code

   Everything downstream is multiplication, so these six numbers are the whole
   argument. Change one and you own the consequences.
   ---------------------------------------------------------------------- */

const METHODOLOGY_VERSION = "1.0";
const METHODOLOGY_DATE = "2026-07-30";

/*
 * Counting starts at a fixed timestamp rather than page load, otherwise the
 * headline resets to zero every refresh and means precisely nothing. Anyone
 * quoting a cumulative figure has to quote the epoch with it.
 */
const EPOCH_MS = Date.UTC(2026, 0, 1, 0, 0, 0);

/*
 * Per 1,000 output tokens.
 *
 * 0.5 Wh is the bottom of the IQR in Oviedo et al. (2026), rounded down. It
 * sits under Epoch AI's independent estimate and under the peer-reviewed Llama
 * measurement, so three separate lines of evidence would all have to be wrong
 * in the same direction for this to be an exaggeration. If that ever happens
 * I will hear about it.
 *
 * Water splits in two, and conflating the halves is where most of the public
 * argument about AI and water goes wrong. 0.45 mL is evaporation in the
 * cooling towers, which is the only part hyperscalers report. 2.00 mL adds the
 * water the power station boils off making the electricity, which Google omits
 * and Ren has been loudly unimpressed about ever since.
 */
const ENERGY_WH_PER_1K = 0.5;
const WATER_ML_PER_1K = 0.45;
const WATER_ML_PER_1K_FULL = 2.0;

/*
 * Google says 3.2 quadrillion tokens a month. If that is half the world, the
 * world is 2.5 billion tokens a second. "Half" is the softest assumption in
 * the entire model and it is load-bearing, which is why it is confessed to on
 * the page rather than buried down here. Any smaller share makes the number
 * bigger, so the error runs in the flattering direction.
 */
const GLOBAL_TOKENS_PER_SEC = 2_500_000_000;
const OUTPUT_RATIO = 0.36;
const OUTPUT_TOKENS_PER_SEC = GLOBAL_TOKENS_PER_SEC * OUTPUT_RATIO;

/* What you get from published figures alone, with nothing extrapolated. */
const DISCLOSED_FLOOR_TPS = 1_500_000_000;

const KWH_PER_SEC = ((OUTPUT_TOKENS_PER_SEC / 1000) * ENERGY_WH_PER_1K) / 1000;
const WATER_L_PER_SEC = ((OUTPUT_TOKENS_PER_SEC / 1000) * WATER_ML_PER_1K) / 1000;
const AVG_POWER_GW = (KWH_PER_SEC * 3600) / 1_000_000;

const SECONDS_PER_YEAR = 31_536_000;

/*
 * The whole model. Four lines, and every figure on the page comes out of here.
 * Should read as 450 kWh/s, 405 L/s on-site, 1,800 L/s full scope.
 */
function burn(seconds: number, waterMlPer1k: number) {
  const outputTokens = OUTPUT_TOKENS_PER_SEC * seconds;
  return {
    tokens: GLOBAL_TOKENS_PER_SEC * seconds,
    kWh: ((outputTokens / 1000) * ENERGY_WH_PER_1K) / 1000,
    litres: ((outputTokens / 1000) * waterMlPer1k) / 1000,
  };
}

type Scope = "onsite" | "full";
type Confidence = "DISCLOSED" | "PARTIAL" | "DERIVED";

type Player = {
  id: string;
  name: string;
  share: number;
  confidence: Confidence;
  /* RGB triplet, not hex, because it gets interpolated into rgba() all over. */
  rgb: string;
  note: string;
};

/*
 * Shares of global token volume. This is the weakest section of the model and
 * the page says so out loud, because a critic who finds the soft spot before
 * you admit it gets to decide what it means.
 */
const PLAYERS: Player[] = [
  {
    id: "google",
    name: "Google",
    share: 0.5,
    confidence: "DISCLOSED",
    rgb: "66,133,244",
    note: "3.2 quadrillion tokens / month, I/O 2026 keynote",
  },
  {
    id: "openai",
    name: "OpenAI",
    share: 0.3,
    confidence: "PARTIAL",
    rgb: "16,163,127",
    note: "250 M tokens/s via API disclosed, consumer volume estimated",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    share: 0.06,
    confidence: "DERIVED",
    rgb: "217,119,87",
    note: "Revenue → tokens, ≈ $47 B ARR at ≈ $10 / MTok blended",
  },
  {
    id: "xai",
    name: "xAI",
    share: 0.03,
    confidence: "DERIVED",
    rgb: "190,190,200",
    note: "MAU → tokens, 117 M Grok MAU, corrected downwards",
  },
  {
    id: "other",
    name: "Others",
    share: 0.11,
    confidence: "DERIVED",
    rgb: "167,139,250",
    note: "Meta, DeepSeek, Mistral, Qwen, self-hosted open weights",
  },
];

const CONFIDENCE: Record<
  Confidence,
  { label: string; rgb: string; title: string }
> = {
  DISCLOSED: {
    label: "Disclosed",
    rgb: "52,211,153",
    title: "Token volume published by the provider itself.",
  },
  PARTIAL: {
    label: "Partial",
    rgb: "251,191,36",
    title: "Part of the volume is official, the rest is derived.",
  },
  DERIVED: {
    label: "Derived estimate",
    rgb: "248,113,113",
    title: "No primary data. Derived from revenue or MAU, ±50 %.",
  },
};

/*
 * Nobody has an intuition for 7.3 billion litres, so the page divides it by
 * things people have actually stood next to. The divisor is printed on every
 * card, which keeps this honest: if a comparison feels wrong you can redo the
 * division on your phone and catch me.
 */
type Comparison = {
  id: string;
  divisor: number;
  noun: string;
  basis: string;
  suffix?: string;
  scale?: "million" | "billion";
};

const WATER_COMPARISONS: Comparison[] = [
  {
    id: "pools",
    divisor: 2_500_000,
    noun: "Olympic swimming pools",
    basis: "2,500,000 litres per pool, at 50 × 25 × 2 m",
  },
  {
    id: "drinking",
    divisor: 730,
    noun: "people’s drinking water for a full year",
    basis: "WHO baseline of 2 litres per person per day",
    suffix: "M",
    scale: "million",
  },
  {
    id: "baths",
    divisor: 150,
    noun: "bathtubs filled to the brim",
    basis: "150 litres per bath",
    suffix: "M",
    scale: "million",
  },
  {
    id: "city",
    divisor: 140_000_000,
    noun: "days of tap water for a city of one million",
    basis: "140 litres per person per day",
  },
];

const ENERGY_COMPARISONS: Comparison[] = [
  {
    id: "homes",
    divisor: 10_364,
    noun: "American homes powered for a full year",
    basis: "EIA average of 10,364 kWh per household per year",
  },
  {
    id: "portugal",
    divisor: 51_400_000_000 / 365,
    noun: "days of electricity for the whole of Portugal",
    basis: "51.4 TWh of national consumption, 2024",
  },
  {
    id: "phones",
    divisor: 0.017,
    noun: "smartphones charged from empty",
    basis: "17 Wh per full charge",
    suffix: "bn",
    scale: "billion",
  },
  {
    id: "laps",
    divisor: 40_075 * 0.15,
    noun: "laps around the Earth in an electric car",
    basis: "15 kWh per 100 km, 40,075 km at the equator",
    suffix: "M",
    scale: "million",
  },
];

/*
 * 5.2 s a card. Four seconds is not enough time to read the basis line, six is
 * long enough for the eye to wander off and never come back.
 */
const ROTATE_MS = 5200;

const HOW_IT_VANISHES = [
  {
    step: "01",
    title: "The chips turn power into heat",
    body: "Every token is a burst of arithmetic across thousands of accelerators. Nearly all the electricity they draw ends up as heat.",
  },
  {
    step: "02",
    title: "The heat is pushed into water",
    body: "Cooling towers wet the hot air and let the water boil off. Evaporating a single litre carries away about 2,400 kJ. Nothing else shifts heat that cheaply.",
  },
  {
    step: "03",
    title: "The water leaves as vapour",
    body: "It rises into the sky instead of returning to the river it came from. That is why this counts as consumption rather than withdrawal, and why the usual line about water being recycled does not apply to steam.",
  },
  {
    step: "04",
    title: "Then the power station does it again",
    body: "The plant generating that electricity cools its own turbines the same way. That second, invisible half is what the scope switch above turns on.",
  },
];

/*
 * A page that bills the entire industry for its water and quietly omits its
 * own would deserve everything it got. This is an estimate of the AI
 * assistance that went into building the thing, priced with the constants
 * above. Bump it if the project grows.
 */
const PROJECT_OUTPUT_TOKENS = 92_000;

/*
 * Who publishes what. This started as a footnote and turned out to be the most
 * interesting table on the page, because the empty cells are the finding.
 */
const SCOREBOARD: {
  name: string;
  rgb: string;
  cells: [boolean, boolean, boolean, boolean];
}[] = [
  { name: "Google", rgb: "66,133,244", cells: [true, true, true, true] },
  { name: "OpenAI", rgb: "16,163,127", cells: [true, false, false, false] },
  { name: "Anthropic", rgb: "217,119,87", cells: [false, false, false, false] },
  { name: "xAI", rgb: "190,190,200", cells: [false, false, false, false] },
];

const SCOREBOARD_COLUMNS = [
  "Token volume",
  "PUE",
  "Water use",
  "Per-prompt data",
];

/* Three links, not ten. Nobody clicks the tenth. */
const SOURCES = [
  {
    label: "Joule / Oviedo et al. 2026",
    caption: "Where the energy figure comes from",
    href: "https://www.cell.com/joule/fulltext/S2542-4351(26)00114-5",
  },
  {
    label: "Google technical paper",
    caption: "The only measured data in the industry",
    href: "https://services.google.com/fh/files/misc/measuring_the_environmental_impact_of_delivering_ai_at_google_scale.pdf",
  },
  {
    label: "Comms. of the ACM / Ren",
    caption: "Where the water figure comes from",
    href: "https://dl.acm.org/doi/10.1145/3724499",
  },
];

/* -------------------------------------------------------------------------
   Formatting

   All of this runs inside the animation frame, so it stays boring on purpose.
   ---------------------------------------------------------------------- */

/*
 * Hand-rolled thousands separators. Intl.NumberFormat is the correct answer
 * everywhere except a loop that runs sixty times a second against numbers up
 * to seventeen digits long, where it is measurably not.
 */
function commas(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "0";
  const digits = Math.floor(value).toString();
  let out = "";
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ",";
    out += digits[i];
  }
  return out;
}

/* Static labels only. See above for why this never goes near the loop. */
function dp(value: number, places: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  });
}

/*
 * Glues the last two words together with a non-breaking space.
 *
 * text-pretty is supposed to handle widows and in Chrome it half does, which
 * is worse than not doing it at all because you stop checking. A single line
 * ending in one lonely word is the fastest way to make a page look cheap.
 */
function keepTail(text: string): string {
  return text.replace(/\s+(\S+)\s*$/, " $1");
}

/* Three digits of precision, never four. "1.36 M" reads, "1.3633 M" does not. */
function threeDigits(value: number): string {
  if (value >= 100) return dp(value, 0);
  if (value >= 10) return dp(value, 1);
  return dp(value, 2);
}

function countOf(raw: number, comparison: Comparison): string {
  if (comparison.scale === "billion") return threeDigits(raw / 1e9);
  if (comparison.scale === "million") return threeDigits(raw / 1e6);
  return dp(raw, 0);
}

/*
 * Splits off the last three digits so they can be rendered in a lighter fill.
 * They churn far too fast to read anyway, and letting them shimmer separately
 * is the difference between a number that is large and a number that is alive.
 */
function carveTail(text: string): [head: string, tail: string] {
  return text.length > 4 ? [text.slice(0, -4), text.slice(-4)] : ["", text];
}

/* Hard deceleration. The count-up should arrive, not coast. */
const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

/*
 * The house easing curve. Slightly overshoot-free, slightly expensive-looking,
 * used on everything that moves except the toggle. Tuned by staring at it.
 */
const SILK = [0.16, 1, 0.3, 1] as const;

const stagger: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.07, delayChildren: 0.05 } },
};

/*
 * Blur on entry, not just opacity. It costs a compositor pass and buys the
 * impression that the content was always there and the page merely focused.
 */
const rise: Variants = {
  hidden: { opacity: 0, y: 26, filter: "blur(10px)" },
  show: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: { duration: 1.05, ease: SILK },
  },
};

/* -------------------------------------------------------------------------
   Glass
   ---------------------------------------------------------------------- */

/*
 * The panel everything else sits on.
 *
 * Three layers stacked: a hairline sheen along the top edge, a spotlight that
 * follows the cursor, and a border that only exists where the cursor is. The
 * cursor position rides CSS custom properties instead of React state, because
 * re-rendering a component tree on mousemove is how you turn a 120 Hz display
 * into a slideshow.
 */
function Glass({
  children,
  className = "",
  radius = "rounded-[28px]",
  spotlight = 460,
  tint = "255,255,255",
  style,
}: {
  children: ReactNode;
  className?: string;
  radius?: string;
  spotlight?: number;
  tint?: string;
  style?: CSSProperties;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);

  const trackCursor = useCallback((e: MouseEvent<HTMLDivElement>) => {
    const el = surface.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - box.left}px`);
    el.style.setProperty("--my", `${e.clientY - box.top}px`);
  }, []);

  return (
    <div
      ref={surface}
      onMouseMove={trackCursor}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        ...style,
        /* Inset highlight first, then the drop shadow. Real glass catches the
           light on its top edge before it casts anything. */
        boxShadow:
          "inset 0 1px 0 rgba(255,255,255,0.10), inset 0 0 0 1px rgba(255,255,255,0.02), 0 40px 90px -40px rgba(0,0,0,0.9)",
      }}
      className={`relative isolate overflow-hidden border border-white/5 bg-white/[0.022] backdrop-blur-2xl transform-gpu ${radius} ${className}`}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 transition-opacity duration-500 ease-out"
        style={{
          opacity: hovered ? 1 : 0,
          background: `radial-gradient(${spotlight}px circle at var(--mx, 50%) var(--my, 0%), rgba(${tint},0.075), transparent 62%)`,
        }}
      />
      {/* Masked border. The mask is tighter than the spotlight so the edge
          lights up a beat after the surface does, which reads as thickness. */}
      <div
        aria-hidden
        className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ease-out ${radius}`}
        style={{
          opacity: hovered ? 1 : 0,
          border: "1px solid rgba(255,255,255,0.14)",
          borderRadius: "inherit",
          maskImage: `radial-gradient(${spotlight * 0.6}px circle at var(--mx, 50%) var(--my, 0%), #000 0%, transparent 70%)`,
          WebkitMaskImage: `radial-gradient(${spotlight * 0.6}px circle at var(--mx, 50%) var(--my, 0%), #000 0%, transparent 70%)`,
        }}
      />
      <div className="relative z-10">{children}</div>
    </div>
  );
}

/* -------------------------------------------------------------------------
   Backdrop
   ---------------------------------------------------------------------- */

/*
 * Four blurred blobs on long, deliberately mismatched cycles. The periods are
 * coprime-ish (34s, 46s, 58s, 52s) so the composition never visibly repeats,
 * which matters when someone leaves this open on a second monitor.
 *
 * These are CSS animations rather than Framer Motion on purpose: the browser
 * runs them off the main thread, and nothing here needs to know about React.
 */
const KEYFRAMES = `
@keyframes ta-drift-a {
  0%,100% { transform: translate3d(-8%, -6%, 0) scale(1); }
  33%     { transform: translate3d(6%, 8%, 0) scale(1.18); }
  66%     { transform: translate3d(-4%, 10%, 0) scale(0.94); }
}
@keyframes ta-drift-b {
  0%,100% { transform: translate3d(10%, 4%, 0) scale(1.05); }
  50%     { transform: translate3d(-10%, -8%, 0) scale(1.25); }
}
@keyframes ta-drift-c {
  0%,100% { transform: translate3d(0%, 12%, 0) scale(0.9); }
  50%     { transform: translate3d(8%, -6%, 0) scale(1.12); }
}
@keyframes ta-breathe {
  0%,100% { opacity: 0.55; }
  50%     { opacity: 0.95; }
}
@keyframes ta-flow {
  0%   { background-position: 0% 50%; }
  100% { background-position: 200% 50%; }
}
@keyframes ta-pulse-dot {
  0%,100% { opacity: 1; transform: scale(1); }
  50%     { opacity: 0.35; transform: scale(0.82); }
}
@media (prefers-reduced-motion: reduce) {
  [data-ta-anim] { animation: none !important; }
}
`;

function Backdrop() {
  return (
    /*
     * z-0, not -z-10. A negative z-index puts this behind the <body>
     * background, which paints over it completely and leaves you staring at a
     * black rectangle wondering why your gradients vanished. Ask me how long
     * that one took.
     */
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      <style dangerouslySetInnerHTML={{ __html: KEYFRAMES }} />

      <div className="absolute inset-0 bg-[radial-gradient(130%_85%_at_50%_-15%,#080b11_0%,#050609_45%,#030303_100%)]" />

      {/* Alphas hover around 0.2. Anything punchier and the page stops being
          an abyss with weather in it and starts being a bank login screen. */}
      <div
        data-ta-anim
        className="absolute left-[-14%] top-[-24%] h-[76vw] w-[76vw] rounded-full mix-blend-screen transform-gpu will-change-transform"
        style={{
          background:
            "radial-gradient(circle, rgba(14,165,233,0.26) 0%, rgba(8,145,178,0.09) 38%, transparent 66%)",
          filter: "blur(80px)",
          animation:
            "ta-drift-a 34s ease-in-out infinite, ta-breathe 12s ease-in-out infinite",
        }}
      />
      <div
        data-ta-anim
        className="absolute right-[-20%] top-[-6%] h-[68vw] w-[68vw] rounded-full mix-blend-screen transform-gpu will-change-transform"
        style={{
          background:
            "radial-gradient(circle, rgba(37,99,235,0.24) 0%, rgba(29,78,216,0.08) 42%, transparent 68%)",
          filter: "blur(95px)",
          animation:
            "ta-drift-b 46s ease-in-out infinite, ta-breathe 17s ease-in-out infinite",
        }}
      />
      {/* The one warm light in the room, sitting roughly under the energy
          column. Entirely a vibe decision and I stand by it. */}
      <div
        data-ta-anim
        className="absolute left-[22%] top-[34%] h-[56vw] w-[56vw] rounded-full mix-blend-screen transform-gpu will-change-transform"
        style={{
          background:
            "radial-gradient(circle, rgba(245,158,11,0.16) 0%, rgba(217,119,6,0.05) 42%, transparent 70%)",
          filter: "blur(105px)",
          animation:
            "ta-drift-c 58s ease-in-out infinite, ta-breathe 21s ease-in-out infinite",
        }}
      />
      <div
        data-ta-anim
        className="absolute bottom-[-28%] left-[28%] h-[62vw] w-[62vw] rounded-full mix-blend-screen transform-gpu will-change-transform"
        style={{
          background:
            "radial-gradient(circle, rgba(6,182,212,0.20) 0%, transparent 62%)",
          filter: "blur(115px)",
          animation:
            "ta-drift-a 52s ease-in-out infinite reverse, ta-breathe 15s ease-in-out infinite",
        }}
      />

      {/* Inline SVG turbulence at 4.5 % opacity. Without grain, large blurred
          gradients band horribly on OLED panels and in video compression. */}
      <div
        className="absolute inset-0 opacity-[0.045] mix-blend-overlay"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")",
        }}
      />

      <div className="absolute inset-0 bg-[radial-gradient(115%_85%_at_50%_38%,transparent_28%,rgba(0,0,0,0.72)_100%)]" />
    </div>
  );
}

/* -------------------------------------------------------------------------
   Scope toggle
   ---------------------------------------------------------------------- */

const SCOPES: { id: Scope; label: string; hint: string }[] = [
  { id: "onsite", label: "On-site", hint: "Cooling only" },
  { id: "full", label: "Full scope", hint: "Incl. electricity production" },
];

/*
 * On-site is the default because it is the more conservative of the two, and
 * because leading with the bigger number is exactly the move this project is
 * trying not to make.
 */
function ScopeToggle({
  value,
  onChange,
}: {
  value: Scope;
  onChange: (next: Scope) => void;
}) {
  return (
    <div
      className="relative inline-flex items-center gap-1 rounded-full border border-white/[0.07] bg-white/[0.025] p-1.5 backdrop-blur-2xl transform-gpu"
      style={{
        boxShadow:
          "inset 0 1px 0 rgba(255,255,255,0.10), 0 20px 50px -30px rgba(0,0,0,1)",
      }}
      role="tablist"
      aria-label="Water accounting scope"
    >
      {SCOPES.map((scope) => {
        const active = value === scope.id;
        return (
          <button
            key={scope.id}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(scope.id)}
            className="relative isolate cursor-pointer rounded-full px-5 py-2.5 text-left transition-colors duration-300 sm:px-7 sm:py-3"
          >
            {active && (
              /*
               * layoutId does the gliding for free. Stiffness 500 with damping
               * 30 lands it in about a quarter second with the faintest
               * settle. Drop the damping to 20 and it wobbles like a bouncy
               * castle; push it to 40 and the thing may as well teleport.
               */
              <motion.span
                layoutId="scope-pill"
                transition={{ type: "spring", stiffness: 500, damping: 30 }}
                className="absolute inset-0 -z-10 rounded-full border border-white/10 bg-white/[0.07] transform-gpu"
                style={{
                  boxShadow:
                    "inset 0 1px 0 rgba(255,255,255,0.22), 0 0 34px rgba(56,189,248,0.20), 0 8px 24px -12px rgba(0,0,0,1)",
                }}
              />
            )}
            <span
              className={`block text-[13px] font-medium tracking-tight transition-colors duration-300 sm:text-sm ${
                active ? "text-white" : "text-zinc-500"
              }`}
            >
              {scope.label}
            </span>
            <span
              className={`mt-0.5 block text-[10px] tracking-wide transition-colors duration-300 sm:text-[11px] ${
                active ? "text-zinc-400" : "text-zinc-600"
              }`}
            >
              {scope.hint}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------
   Comparison card
   ---------------------------------------------------------------------- */

/*
 * A rotating "here is what that actually is" card.
 *
 * The number inside keeps counting while the card swaps, which is why the
 * value span is handed up to the parent through `bindValue` instead of being
 * rendered from state. React never sees the digits.
 */
function ComparisonCard({
  eyebrow,
  rgb,
  items,
  index,
  bindValue,
  gradient,
  glow,
}: {
  eyebrow: string;
  rgb: string;
  items: Comparison[];
  index: number;
  bindValue: (el: HTMLSpanElement | null) => void;
  gradient: string;
  glow: string;
}) {
  const item = items[index];

  return (
    <Glass radius="rounded-[28px]" spotlight={420} tint={rgb}>
      {/* min-h stops the card resizing under the shorter comparisons, which
          would otherwise shove the whole grid around every five seconds. */}
      <div className="relative flex min-h-[186px] flex-col justify-between px-6 py-6 sm:px-8 sm:py-7">
        <div className="flex items-center gap-2.5">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{
              background: `rgb(${rgb})`,
              boxShadow: `0 0 10px 1px rgba(${rgb},0.55)`,
            }}
          />
          <span className="text-[9px] font-medium uppercase tracking-[0.24em] text-zinc-500">
            {eyebrow}
          </span>
        </div>

        {/*
         * popLayout rather than "wait". With "wait" the incoming card is held
         * back until the outgoing exit animation finishes, so if the frame
         * loop ever stalls (background tab, throttled renderer) the card gets
         * stranded mid-swap and the copy stops matching the number. popLayout
         * mounts the new one immediately and lets the old one leave over the
         * top of it. Also halves the perceived swap time, which the eye reads
         * as confidence.
         */}
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={item.id}
            initial={{ opacity: 0, y: 14, filter: "blur(7px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -12, filter: "blur(7px)" }}
            transition={{ duration: 0.5, ease: SILK }}
            className="mt-5 transform-gpu"
          >
            <div
              className="flex items-baseline gap-1.5 font-semibold tabular-nums tracking-[-0.045em] transform-gpu"
              style={{ filter: `drop-shadow(0 0 26px ${glow})` }}
            >
              <span
                className={`whitespace-nowrap bg-clip-text text-transparent text-[clamp(1.7rem,3.3vw,2.75rem)] leading-none ${gradient}`}
              >
                <span ref={bindValue} />
              </span>
              {item.suffix && (
                <span
                  className={`bg-clip-text text-transparent text-[clamp(1.1rem,2vw,1.6rem)] leading-none ${gradient}`}
                >
                  {item.suffix}
                </span>
              )}
            </div>

            <p className="mt-3 max-w-[38ch] text-pretty text-[14px] leading-snug tracking-tight text-zinc-300">
              {keepTail(item.noun)}
            </p>
            <p className="mt-2 text-pretty text-[10.5px] leading-relaxed text-zinc-600">
              {keepTail(item.basis)}
            </p>
          </motion.div>
        </AnimatePresence>

        {/* The rotation timer, wearing the card's bottom edge as a disguise.
            Linear easing because a progress bar that eases is a liar. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px overflow-hidden">
          <motion.div
            key={item.id}
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: ROTATE_MS / 1000, ease: "linear" }}
            className="h-full origin-left transform-gpu"
            style={{
              background: `linear-gradient(90deg, transparent, rgba(${rgb},0.85), transparent)`,
            }}
          />
        </div>
      </div>
    </Glass>
  );
}

/* -------------------------------------------------------------------------
   Breakdown
   ---------------------------------------------------------------------- */

/*
 * A coloured dot and some very small caps, rather than the usual solid pill.
 * Loud badges make the weak data look like a feature; quiet ones make it look
 * like an admission, which is what it is.
 */
function ConfidenceBadge({ level }: { level: Confidence }) {
  const meta = CONFIDENCE[level];
  return (
    <span
      title={meta.title}
      className="inline-flex shrink-0 items-center gap-2 rounded-full border border-white/[0.07] bg-white/[0.025] px-2.5 py-1 backdrop-blur-md"
      style={{ boxShadow: "inset 0 1px 0 rgba(255,255,255,0.07)" }}
    >
      <span className="relative flex h-1.5 w-1.5">
        <span
          className="absolute inline-flex h-full w-full rounded-full"
          data-ta-anim
          style={{
            background: `rgb(${meta.rgb})`,
            boxShadow: `0 0 10px 2px rgba(${meta.rgb},0.65)`,
            animation: "ta-pulse-dot 2.8s ease-in-out infinite",
          }}
        />
      </span>
      <span className="text-[9px] font-medium uppercase tracking-[0.2em] text-zinc-500">
        {meta.label}
      </span>
    </span>
  );
}

function PlayerRow({
  player,
  index,
  bindLitres,
}: {
  player: Player;
  index: number;
  bindLitres: (el: HTMLSpanElement | null) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const percent = player.share * 100;
  const kWh = KWH_PER_SEC * player.share;
  const tokens = GLOBAL_TOKENS_PER_SEC * player.share;

  return (
    <motion.div
      variants={rise}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="relative"
    >
      {/* Brand-coloured haze behind the row on hover. Blurred to 22px and
          bled well past the border so there is no visible edge to it, only a
          suggestion that something warmed up. */}
      <motion.div
        aria-hidden
        className="pointer-events-none absolute -inset-3 rounded-[32px] transform-gpu"
        initial={false}
        animate={{ opacity: hovered ? 1 : 0, scale: hovered ? 1 : 0.94 }}
        transition={{ duration: 0.65, ease: SILK }}
        style={{
          background: `radial-gradient(60% 120% at 12% 50%, rgba(${player.rgb},0.20) 0%, rgba(${player.rgb},0.06) 45%, transparent 75%)`,
          filter: "blur(22px)",
        }}
      />

      <Glass
        radius="rounded-2xl"
        spotlight={360}
        tint={player.rgb}
        className="px-5 py-4 transition-colors duration-500 sm:px-6 sm:py-5"
        style={{
          boxShadow: hovered
            ? `inset 0 1px 0 rgba(255,255,255,0.12), 0 0 0 1px rgba(${player.rgb},0.14), 0 30px 60px -40px rgba(0,0,0,0.9)`
            : "inset 0 1px 0 rgba(255,255,255,0.09), 0 30px 60px -40px rgba(0,0,0,0.9)",
        }}
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
          {/* Fixed 288px so the name and badge never truncate. "Derived
              estimate" is a long badge and Anthropic is a long word. */}
          <div className="flex items-center gap-3 sm:w-[288px] sm:shrink-0">
            <span
              className="h-2 w-2 shrink-0 rounded-full transform-gpu"
              style={{
                background: `rgb(${player.rgb})`,
                boxShadow: `0 0 14px 2px rgba(${player.rgb},0.55)`,
              }}
            />
            <span className="shrink-0 text-[15px] font-medium tracking-tight text-zinc-100">
              {player.name}
            </span>
            <ConfidenceBadge level={player.confidence} />
          </div>

          <div className="min-w-0 flex-1">
            <div className="relative h-2 w-full overflow-hidden rounded-full bg-white/[0.045]">
              {/* Inner shadow on the track so the bar sits in a channel
                  instead of floating on top of one. */}
              <div
                aria-hidden
                className="absolute inset-0 rounded-full"
                style={{ boxShadow: "inset 0 1px 1px rgba(0,0,0,0.6)" }}
              />
              <motion.div
                className="relative h-full rounded-full transform-gpu"
                initial={{ width: 0 }}
                animate={{ width: `${percent}%` }}
                transition={{
                  duration: 1.5,
                  delay: 0.25 + index * 0.09,
                  ease: SILK,
                }}
                style={{
                  background: `linear-gradient(90deg, rgba(${player.rgb},0.35) 0%, rgba(${player.rgb},1) 55%, rgba(255,255,255,0.85) 100%)`,
                  boxShadow: `0 0 16px rgba(${player.rgb},0.55), inset 0 1px 0 rgba(255,255,255,0.45)`,
                }}
              >
                {/* Travelling highlight. Each row gets a slightly different
                    period so the five bars never pulse in unison, which would
                    look like a loading state rather than a liquid. */}
                <span
                  aria-hidden
                  data-ta-anim
                  className="absolute inset-0 rounded-full opacity-70"
                  style={{
                    background:
                      "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.75) 45%, transparent 90%)",
                    backgroundSize: "200% 100%",
                    animation: `ta-flow ${3.2 + index * 0.45}s linear infinite`,
                    mixBlendMode: "overlay",
                  }}
                />
              </motion.div>
            </div>
            <p className="mt-2.5 truncate text-[11px] leading-none text-zinc-600">
              {keepTail(player.note)}
            </p>
          </div>

          <div className="flex shrink-0 items-end justify-between gap-6 sm:justify-end sm:gap-8">
            <Stat label="Share" value={`${dp(percent, 0)}%`} />
            <Stat label="Tokens/s" value={`${dp(tokens / 1e6, 0)}M`} />
            <Stat label="kWh/s" value={dp(kWh, 1)} />
            <Stat
              label="Litres/s"
              accent
              value={
                <span ref={bindLitres}>
                  {dp(WATER_L_PER_SEC * player.share, 1)}
                </span>
              }
            />
          </div>
        </div>
      </Glass>
    </motion.div>
  );
}

/* min-w on the value so switching scope does not reflow the whole row. */
function Stat({
  label,
  value,
  accent = false,
}: {
  label: string;
  value: ReactNode;
  accent?: boolean;
}) {
  return (
    <div className="text-right">
      <div className="text-[9px] uppercase tracking-[0.18em] text-zinc-600">
        {label}
      </div>
      <div
        className={`mt-1 text-[13px] font-medium tabular-nums tracking-tight sm:min-w-[52px] ${
          accent ? "text-cyan-200/90" : "text-zinc-300"
        }`}
        style={
          accent ? { textShadow: "0 0 18px rgba(34,211,238,0.35)" } : undefined
        }
      >
        {value}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------
   The headline numbers
   ---------------------------------------------------------------------- */

function BigMetric({
  eyebrow,
  unit,
  headRef,
  tailRef,
  rateRef,
  rateSuffix,
  initialRate,
  gradient,
  glow,
  tailColor,
  footnote,
}: {
  eyebrow: string;
  unit: string;
  headRef: Ref<HTMLSpanElement>;
  tailRef: Ref<HTMLSpanElement>;
  rateRef: Ref<HTMLSpanElement>;
  rateSuffix: string;
  initialRate: string;
  gradient: string;
  glow: string;
  tailColor: string;
  footnote: string;
}) {
  return (
    <div className="relative min-w-0 flex-1 px-6 py-8 sm:px-9 sm:py-10">
      <div className="flex items-center gap-2.5">
        <span className="text-[10px] font-medium uppercase tracking-[0.24em] text-zinc-500">
          {eyebrow}
        </span>
      </div>

      {/*
       * tabular-nums is doing the heavy lifting here. Without it every digit
       * has its own width and the number physically jitters left and right
       * sixty times a second, which looks like a bug and reads like a lie.
       *
       * The clamp tops out at 4rem, measured against the longest string this
       * can produce: full scope adds a digit and the whole thing would sail
       * out of the card at anything larger.
       */}
      <div
        className="mt-5 flex items-baseline gap-2 font-semibold tabular-nums tracking-[-0.045em] transform-gpu"
        style={{ filter: `drop-shadow(0 0 34px ${glow})` }}
      >
        <span
          className={`whitespace-nowrap bg-clip-text text-transparent text-[clamp(1.95rem,4.7vw,4rem)] leading-[0.95] ${gradient}`}
        >
          <span ref={headRef} />
          {/*
           * The last three digits get their own fill colour, and they have to
           * set it explicitly: background-clip:text does not reach a child
           * that establishes its own layer, so this span inherits
           * color:transparent from the parent and renders as nothing at all.
           * Cost me an embarrassing amount of time to work out.
           */}
          <span
            ref={tailRef}
            style={{ WebkitTextFillColor: tailColor, color: tailColor }}
          />
        </span>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="text-sm font-medium tracking-tight text-zinc-300">
          {unit}
        </span>
        <span className="h-3 w-px bg-white/10" />
        <span className="text-[13px] tabular-nums tracking-tight text-zinc-400">
          <span ref={rateRef}>{initialRate}</span>
          <span className="text-zinc-600"> {rateSuffix}</span>
        </span>
      </div>

      <p className="mt-5 max-w-[34ch] text-pretty text-[11.5px] leading-relaxed text-zinc-600">
        {footnote}
      </p>
    </div>
  );
}

function MicroStat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <div className="text-[9px] uppercase tracking-[0.18em] text-zinc-600">
        {label}
      </div>
      <div className="mt-1.5 text-[13.5px] font-medium tabular-nums tracking-tight text-zinc-300">
        {value}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------
   For whoever opens DevTools
   ---------------------------------------------------------------------- */

let greeted = false;

function greetTheCurious() {
  if (greeted || typeof window === "undefined") return;
  greeted = true;

  /* Real navigation timing rather than performance.now(), which on a
     long-lived tab measures how long you have been sitting there and reports
     that the page took nine hours to load. */
  const nav = performance.getEntriesByType(
    "navigation",
  )[0] as PerformanceNavigationTiming | undefined;
  const loadMs = Math.max(1, nav?.domContentLoadedEventEnd || performance.now());
  const litres = WATER_L_PER_SEC * (loadMs / 1000);

  const heading = [
    "font-size:15px",
    "font-weight:600",
    "letter-spacing:0.18em",
    "color:#7dd3fc",
    "text-shadow:0 0 18px rgba(56,189,248,0.45)",
    "padding:6px 0",
  ].join(";");

  const body = "color:#a1a1aa;font-size:12px;line-height:1.7";
  const figure = "color:#e0f2fe;font-size:12px;font-weight:600";

  console.log("%cTHIRSTY AI", heading);
  console.log(
    `%cThis page took %c${Math.round(loadMs)} ms%c to reach you. In that time the ` +
      `world's AI evaporated roughly %c${litres.toFixed(1)} litres%c of water. ` +
      `None of it on your behalf, which is rather the point.`,
    body,
    figure,
    body,
    figure,
    body,
  );
  console.log(
    "%cEvery constant here is the lowest published figure I could defend, not the " +
      "largest one I could find. The derivation lives in METHODOLOGY-PHASE-1.md.\n" +
      "Found an error? Open an issue. I would genuinely rather be corrected than quoted.",
    body,
  );
}

/* -------------------------------------------------------------------------
   Page
   ---------------------------------------------------------------------- */

export default function ThirstyAI() {
  const [scope, setScope] = useState<Scope>("onsite");
  const reducedMotion = useReducedMotion();

  /*
   * Every one of these is a DOM node the animation frame writes into directly.
   * Putting these numbers through useState would mean a full React render per
   * frame, sixty times a second, for text that changes in the last three
   * digits. This is the boring, correct way to do it.
   */
  const waterHead = useRef<HTMLSpanElement>(null);
  const waterTail = useRef<HTMLSpanElement>(null);
  const waterRate = useRef<HTMLSpanElement>(null);
  const energyHead = useRef<HTMLSpanElement>(null);
  const energyTail = useRef<HTMLSpanElement>(null);
  const energyRate = useRef<HTMLSpanElement>(null);
  const tokenHead = useRef<HTMLSpanElement>(null);
  const tokenTail = useRef<HTMLSpanElement>(null);
  const yearWater = useRef<HTMLSpanElement>(null);
  const yearEnergy = useRef<HTMLSpanElement>(null);
  const sessionWater = useRef<HTMLSpanElement>(null);
  const sessionSeconds = useRef<HTMLSpanElement>(null);
  const projectWater = useRef<HTMLSpanElement>(null);
  const playerLitres = useRef<(HTMLSpanElement | null)[]>([]);
  const waterComparison = useRef<HTMLSpanElement | null>(null);
  const energyComparison = useRef<HTMLSpanElement | null>(null);

  /* Last frame's totals, so a card that mounts mid-rotation has something
     truthful to show before the next frame lands. */
  const lastFrame = useRef({ litres: 0, kWh: 0 });

  const [waterIndex, setWaterIndex] = useState(0);
  const [energyIndex, setEnergyIndex] = useState(0);
  const waterIndexRef = useRef(0);
  const energyIndexRef = useRef(0);
  waterIndexRef.current = waterIndex;
  energyIndexRef.current = energyIndex;

  useEffect(greetTheCurious, []);

  /*
   * The two comparison cards rotate half a cycle apart. Flipping both at once
   * is a jump cut; staggering them keeps something always in motion without
   * ever demanding you read two things at the same time.
   */
  useEffect(() => {
    const water = setInterval(
      () => setWaterIndex((i) => (i + 1) % WATER_COMPARISONS.length),
      ROTATE_MS,
    );

    let energy: ReturnType<typeof setInterval> | undefined;
    const offset = setTimeout(() => {
      setEnergyIndex((i) => (i + 1) % ENERGY_COMPARISONS.length);
      energy = setInterval(
        () => setEnergyIndex((i) => (i + 1) % ENERGY_COMPARISONS.length),
        ROTATE_MS,
      );
    }, ROTATE_MS / 2);

    return () => {
      clearInterval(water);
      clearTimeout(offset);
      if (energy) clearInterval(energy);
    };
  }, []);

  const targetWaterFactor = useRef(WATER_ML_PER_1K);
  useEffect(() => {
    targetWaterFactor.current =
      scope === "full" ? WATER_ML_PER_1K_FULL : WATER_ML_PER_1K;
  }, [scope]);

  useEffect(() => {
    let frame = 0;
    const start = performance.now();
    let last = start;
    let waterFactor = WATER_ML_PER_1K;

    /* Roll up from zero on mount. Landing on 7.3 billion with no motion reads
       as a hardcoded string; watching it climb reads as a measurement. */
    const INTRO_MS = reducedMotion ? 1 : 2400;

    /* Approach rate for the scope switch. 3.6 gets there in about a second,
       which is long enough to see the number is being interpolated and short
       enough that nobody thinks the page hung. */
    const SETTLE = 3.6;

    const writeNumber = (
      head: HTMLSpanElement | null,
      tail: HTMLSpanElement | null,
      value: number,
    ) => {
      const [h, t] = carveTail(commas(value));
      if (head && head.textContent !== h) head.textContent = h;
      if (tail && tail.textContent !== t) tail.textContent = t;
    };

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      /* Progress comes from wall-clock, not accumulated deltas. Background a
         tab mid-intro with an accumulator and the count-up simply stops and
         waits for you, forever. */
      const intro = easeOutExpo(Math.min(1, (now - start) / INTRO_MS));

      /* Critically damped, frame-rate independent. Snapping the water factor
         on click would teleport the headline from 7 billion to 32 billion,
         which looks like the page broke rather than like the scope changed. */
      waterFactor +=
        (targetWaterFactor.current - waterFactor) * (1 - Math.exp(-dt * SETTLE));

      const elapsed = (Date.now() - EPOCH_MS) / 1000;
      const total = burn(elapsed, waterFactor);
      const perSecond = burn(1, waterFactor);

      writeNumber(waterHead.current, waterTail.current, total.litres * intro);
      writeNumber(energyHead.current, energyTail.current, total.kWh * intro);
      writeNumber(tokenHead.current, tokenTail.current, total.tokens * intro);

      if (waterRate.current)
        waterRate.current.textContent = dp(perSecond.litres, 0);
      if (energyRate.current)
        energyRate.current.textContent = dp(perSecond.kWh, 0);

      if (yearWater.current)
        yearWater.current.textContent = dp(
          (perSecond.litres * SECONDS_PER_YEAR) / 1e9,
          2,
        );
      if (yearEnergy.current)
        yearEnergy.current.textContent = dp(
          (perSecond.kWh * SECONDS_PER_YEAR) / 1e9,
          2,
        );

      for (let i = 0; i < PLAYERS.length; i++) {
        const el = playerLitres.current[i];
        if (el) el.textContent = dp(perSecond.litres * PLAYERS[i].share, 1);
      }

      /* The number that lands hardest on anyone who scrolls slowly. */
      const onPage = (now - start) / 1000;
      if (sessionWater.current)
        sessionWater.current.textContent = commas(
          burn(onPage, waterFactor).litres,
        );
      if (sessionSeconds.current)
        sessionSeconds.current.textContent = dp(onPage, 0);
      if (projectWater.current)
        projectWater.current.textContent = dp(
          (PROJECT_OUTPUT_TOKENS / 1000) * waterFactor,
          0,
        );

      lastFrame.current.litres = total.litres * intro;
      lastFrame.current.kWh = total.kWh * intro;

      if (waterComparison.current) {
        const c = WATER_COMPARISONS[waterIndexRef.current];
        waterComparison.current.textContent = countOf(
          (total.litres * intro) / c.divisor,
          c,
        );
      }
      if (energyComparison.current) {
        const c = ENERGY_COMPARISONS[energyIndexRef.current];
        energyComparison.current.textContent = countOf(
          (total.kWh * intro) / c.divisor,
          c,
        );
      }

      frame = requestAnimationFrame(loop);
    };

    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [reducedMotion]);

  const epochLabel = useMemo(
    () => new Date(EPOCH_MS).toISOString().replace(".000Z", "Z"),
    [],
  );

  return (
    <main
      className="relative min-h-screen w-full overflow-x-clip text-zinc-100"
      data-thirst-level="critical"
      data-scope={scope}
    >
      <Backdrop />

      <div className="relative z-10 mx-auto w-full max-w-[1280px] px-5 pb-28 pt-16 sm:px-8 sm:pt-20">
        <motion.div variants={stagger} initial="hidden" animate="show">
          <motion.div variants={rise} className="flex justify-center">
            <span
              className="inline-flex items-center gap-2.5 rounded-full border border-white/[0.07] bg-white/[0.025] px-3.5 py-1.5 backdrop-blur-xl"
              style={{ boxShadow: "inset 0 1px 0 rgba(255,255,255,0.08)" }}
            >
              <span className="relative flex h-1.5 w-1.5">
                <span
                  data-ta-anim
                  className="absolute inline-flex h-full w-full rounded-full bg-cyan-300"
                  style={{
                    boxShadow: "0 0 10px 2px rgba(34,211,238,0.7)",
                    animation: "ta-pulse-dot 2.4s ease-in-out infinite",
                  }}
                />
              </span>
              <span className="text-[10px] font-medium uppercase tracking-[0.24em] text-zinc-400">
                Live · Methodology v{METHODOLOGY_VERSION}
              </span>
            </span>
          </motion.div>

          {/* text-balance so the two lines end up roughly equal instead of
              dumping "water." alone on the second row. */}
          <motion.h1
            variants={rise}
            className="mx-auto mt-7 max-w-[19ch] text-balance text-center text-[clamp(2.6rem,7.2vw,5.1rem)] font-semibold leading-[0.95] tracking-[-0.05em]"
          >
            <span className="bg-gradient-to-b from-white via-white to-zinc-500 bg-clip-text text-transparent">
              Every token has a price
            </span>{" "}
            <span
              className="bg-gradient-to-b from-cyan-100 via-sky-300 to-blue-500 bg-clip-text text-transparent transform-gpu"
              style={{ filter: "drop-shadow(0 0 40px rgba(56,189,248,0.35))" }}
            >
              in water.
            </span>
          </motion.h1>

          <motion.p
            variants={rise}
            className="mx-auto mt-6 max-w-[60ch] text-pretty text-center text-[15px] leading-relaxed text-zinc-400 sm:text-base"
          >
            {keepTail(
              "A live count of the water and electricity that AI inference burns worldwide. Training is left out. This is the cost of answering, and every constant here is the lowest figure anyone has published.",
            )}
          </motion.p>

          <motion.div variants={rise} className="mt-9 flex justify-center">
            <ScopeToggle value={scope} onChange={setScope} />
          </motion.div>

          <motion.div variants={rise} className="relative mt-10">
            {/* Coloured haze under the ticker so the glass has something to be
                glass in front of. Cyan under water, amber under energy. */}
            <div
              aria-hidden
              className="pointer-events-none absolute -inset-x-10 -top-16 -bottom-10 transform-gpu"
              style={{
                background:
                  "radial-gradient(50% 60% at 28% 45%, rgba(6,182,212,0.16) 0%, transparent 70%), radial-gradient(50% 60% at 75% 55%, rgba(245,158,11,0.11) 0%, transparent 70%)",
                filter: "blur(40px)",
              }}
            />

            <Glass radius="rounded-[34px]" spotlight={720}>
              <div className="flex flex-col divide-y divide-white/[0.055] lg:flex-row lg:divide-x lg:divide-y-0">
                <BigMetric
                  eyebrow="Water evaporated"
                  unit="litres"
                  headRef={waterHead}
                  tailRef={waterTail}
                  rateRef={waterRate}
                  rateSuffix="L / s"
                  initialRate={dp(WATER_L_PER_SEC, 0)}
                  gradient="bg-gradient-to-br from-cyan-100 via-sky-300 to-blue-500"
                  glow="rgba(56,189,248,0.30)"
                  tailColor="rgba(224,246,255,0.92)"
                  footnote={
                    scope === "full"
                      ? "Cooling towers plus the water boiled off making the electricity. EWIF 3.14 L/kWh."
                      : "Data centre cooling only. It is the one component hyperscalers actually report. WUE 1.08 L/kWh."
                  }
                />
                <BigMetric
                  eyebrow="Electricity consumed"
                  unit="kilowatt-hours"
                  headRef={energyHead}
                  tailRef={energyTail}
                  rateRef={energyRate}
                  rateSuffix="kWh / s"
                  initialRate={dp(KWH_PER_SEC, 0)}
                  gradient="bg-gradient-to-br from-amber-50 via-amber-300 to-orange-500"
                  glow="rgba(251,191,36,0.26)"
                  tailColor="rgba(255,248,225,0.92)"
                  footnote={`Whole server node plus data centre overhead at PUE 1.2. That is an average draw of ${dp(AVG_POWER_GW, 2)} GW.`}
                />
              </div>

              {/* Seventeen digits, deliberately. It is unreadable and that is
                  the joke: the token count is not a figure, it is a texture. */}
              <div className="border-t border-white/[0.055] bg-black/25 px-6 py-6 sm:px-10">
                <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <div className="text-[9px] font-medium uppercase tracking-[0.24em] text-zinc-600">
                      Tokens generated since epoch
                    </div>
                    <div className="mt-2 text-[clamp(1.05rem,2.9vw,1.7rem)] font-medium tabular-nums tracking-[-0.03em] text-zinc-300">
                      <span ref={tokenHead} />
                      <span ref={tokenTail} className="text-zinc-500" />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4 lg:gap-x-10">
                    <MicroStat
                      label="Global tokens/s"
                      value={`${dp(GLOBAL_TOKENS_PER_SEC / 1e6, 0)}M`}
                    />
                    <MicroStat
                      label="Output tokens/s"
                      value={`${dp(OUTPUT_TOKENS_PER_SEC / 1e6, 0)}M`}
                    />
                    <MicroStat
                      label="Water / year"
                      value={
                        <>
                          <span ref={yearWater}>
                            {dp((WATER_L_PER_SEC * SECONDS_PER_YEAR) / 1e9, 2)}
                          </span>
                          <span className="text-zinc-600"> bn L</span>
                        </>
                      }
                    />
                    <MicroStat
                      label="Energy / year"
                      value={
                        <>
                          <span ref={yearEnergy}>
                            {dp((KWH_PER_SEC * SECONDS_PER_YEAR) / 1e9, 2)}
                          </span>
                          <span className="text-zinc-600"> TWh</span>
                        </>
                      }
                    />
                  </div>
                </div>
              </div>
            </Glass>

            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              <ComparisonCard
                eyebrow="In real terms · Water"
                rgb="56,189,248"
                items={WATER_COMPARISONS}
                index={waterIndex}
                /* Seed the value on bind, otherwise a freshly swapped card
                   flashes empty for one frame and the layout twitches. */
                bindValue={(el) => {
                  if (!el) return;
                  waterComparison.current = el;
                  const c = WATER_COMPARISONS[waterIndex];
                  el.textContent = countOf(
                    lastFrame.current.litres / c.divisor,
                    c,
                  );
                }}
                gradient="bg-gradient-to-br from-cyan-100 via-sky-300 to-blue-500"
                glow="rgba(56,189,248,0.26)"
              />
              <ComparisonCard
                eyebrow="In real terms · Electricity"
                rgb="251,191,36"
                items={ENERGY_COMPARISONS}
                index={energyIndex}
                bindValue={(el) => {
                  if (!el) return;
                  energyComparison.current = el;
                  const c = ENERGY_COMPARISONS[energyIndex];
                  el.textContent = countOf(lastFrame.current.kWh / c.divisor, c);
                }}
                gradient="bg-gradient-to-br from-amber-50 via-amber-300 to-orange-500"
                glow="rgba(251,191,36,0.22)"
              />
            </div>

            <p className="mt-5 text-pretty text-center text-[11px] leading-relaxed text-zinc-600">
              Counting from a fixed epoch of{" "}
              <span className="text-zinc-500 tabular-nums">{epochLabel}</span> ·
              inference only, training excluded · disclosed-only floor{" "}
              <span className="tabular-nums text-zinc-500">
                {dp(DISCLOSED_FLOOR_TPS / 1e6, 0)}M
              </span>{" "}
              {keepTail("tokens/s")}
            </p>
          </motion.div>

          {/* Everything below the fold animates on scroll rather than on load,
              so the entrance is not already spent by the time you get here. */}
          <motion.div
            variants={rise}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, amount: 0.2 }}
            className="mt-28"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <h2 className="text-balance text-[clamp(1.6rem,3.4vw,2.35rem)] font-semibold tracking-[-0.04em] text-white">
                Where the water goes
              </h2>
              <p className="max-w-[46ch] text-pretty text-[12.5px] leading-relaxed text-zinc-500">
                {keepTail(
                  "No data centre drinks water. It boils it, and boiling is the cheapest way anyone has found to move heat.",
                )}
              </p>
            </div>
          </motion.div>

          <motion.div
            variants={stagger}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, amount: 0.15 }}
            className="mt-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
          >
            {HOW_IT_VANISHES.map((stage) => (
              <motion.div key={stage.step} variants={rise}>
                <Glass
                  radius="rounded-[26px]"
                  spotlight={340}
                  className="h-full px-6 py-7"
                >
                  <span className="text-[11px] font-medium tabular-nums tracking-[0.2em] text-zinc-700">
                    {stage.step}
                  </span>
                  <h3 className="mt-5 text-balance text-[15px] font-medium leading-snug tracking-tight text-zinc-100">
                    {keepTail(stage.title)}
                  </h3>
                  <p className="mt-3 text-pretty text-[12.5px] leading-relaxed text-zinc-500">
                    {keepTail(stage.body)}
                  </p>
                </Glass>
              </motion.div>
            ))}
          </motion.div>

          <motion.div
            variants={rise}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, amount: 0.4 }}
            className="mt-3"
          >
            <Glass
              radius="rounded-[26px]"
              spotlight={680}
              className="px-7 py-6 sm:px-9"
            >
              <p className="text-pretty text-[13.5px] leading-relaxed text-zinc-400">
                <span className="text-zinc-200">
                  So why is the number so big?
                </span>{" "}
                One answer costs a fraction of a millilitre, far too little for
                anyone to feel. But the world asks for{" "}
                <span className="tabular-nums text-zinc-200">900 million</span>{" "}
                {keepTail(
                  "tokens of answers every second, and has not let up since the epoch at the top of this page.",
                )}
              </p>
            </Glass>
          </motion.div>

          <motion.div variants={rise} className="mt-28">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <h2 className="text-balance text-[clamp(1.6rem,3.4vw,2.35rem)] font-semibold tracking-[-0.04em] text-white">
                Who is drinking
              </h2>
              <p className="max-w-[46ch] text-pretty text-[12.5px] leading-relaxed text-zinc-500">
                {keepTail(
                  "Shares of global token volume. Google is the only provider publishing measured data. Everything else is partly or wholly derived, and labelled that way.",
                )}
              </p>
            </div>
          </motion.div>

          <motion.div
            variants={stagger}
            initial="hidden"
            animate="show"
            className="mt-8 flex flex-col gap-3"
          >
            {PLAYERS.map((player, i) => (
              <PlayerRow
                key={player.id}
                player={player}
                index={i}
                bindLitres={(el) => {
                  playerLitres.current[i] = el;
                }}
              />
            ))}
          </motion.div>

          <motion.div
            variants={rise}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, amount: 0.25 }}
            className="mt-28"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <h2 className="text-balance text-[clamp(1.6rem,3.4vw,2.35rem)] font-semibold tracking-[-0.04em] text-white">
                Transparency scoreboard
              </h2>
              <p className="max-w-[46ch] text-pretty text-[12.5px] leading-relaxed text-zinc-500">
                {keepTail(
                  "What each provider actually publishes. The gaps are not a flaw in the method. They are the state of the industry.",
                )}
              </p>
            </div>

            <Glass
              radius="rounded-[28px]"
              className="mt-8 px-2 py-2"
              spotlight={620}
            >
              {/* Scrolls horizontally below 600px rather than collapsing into
                  stacked cards. A comparison table that cannot be compared
                  side by side has stopped being a table. */}
              <div className="overflow-x-auto">
                <div className="min-w-[600px]">
                  <div className="grid grid-cols-[1.3fr_repeat(4,1fr)] gap-2 px-5 pb-3 pt-4">
                    <div className="text-[9px] uppercase tracking-[0.2em] text-zinc-600">
                      Provider
                    </div>
                    {SCOREBOARD_COLUMNS.map((column) => (
                      <div
                        key={column}
                        className="text-center text-[9px] uppercase tracking-[0.2em] text-zinc-600"
                      >
                        {column}
                      </div>
                    ))}
                  </div>

                  {SCOREBOARD.map((row) => (
                    <div
                      key={row.name}
                      className="grid grid-cols-[1.3fr_repeat(4,1fr)] items-center gap-2 rounded-2xl px-5 py-3.5 transition-colors duration-300 hover:bg-white/[0.025]"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            background: `rgb(${row.rgb})`,
                            boxShadow: `0 0 10px 1px rgba(${row.rgb},0.5)`,
                          }}
                        />
                        <span className="text-[13.5px] font-medium tracking-tight text-zinc-200">
                          {row.name}
                        </span>
                      </div>
                      {/* A lit dot for published, a dash for silence. Ticks
                          and crosses would be scoring them; this just reports
                          it and lets the reader do the scoring. */}
                      {row.cells.map((published, i) => (
                        <div key={i} className="flex justify-center">
                          {published ? (
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-emerald-300"
                              style={{
                                boxShadow: "0 0 12px 2px rgba(52,211,153,0.6)",
                              }}
                            />
                          ) : (
                            <span className="h-px w-4 rounded-full bg-white/12" />
                          )}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            </Glass>
          </motion.div>

          <motion.div
            variants={rise}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, amount: 0.2 }}
            className="mt-28 grid gap-3 lg:grid-cols-[1.15fr_1fr]"
          >
            {/* An admitted weakness is worth more than a discovered one, so
                this sits above the fold of the footer rather than in a file
                nobody opens. */}
            <Glass radius="rounded-[28px]" className="px-7 py-8 sm:px-9">
              <h3 className="text-[10px] font-medium uppercase tracking-[0.24em] text-zinc-500">
                Known limits
              </h3>
              <ul className="mt-6 flex flex-col gap-4">
                {[
                  "Anthropic and xAI publish no token volume at all. Their figures come from revenue and user counts, with an estimated uncertainty of ±50 %.",
                  "Google has never said how many tokens its median prompt contains, so its per-prompt data works as a sanity check rather than a basis.",
                  "Assuming that Google accounts for half of all global token volume is the single weakest input anywhere in this model.",
                  "Prompt caching, batching and multimodal workloads sit outside the model. The first two pull the number down, the last pulls it up.",
                ].map((limit) => (
                  <li key={limit} className="flex gap-3.5">
                    <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-zinc-600" />
                    <span className="text-pretty text-[12.5px] leading-relaxed text-zinc-400">
                      {keepTail(limit)}
                    </span>
                  </li>
                ))}
              </ul>
            </Glass>

            <Glass radius="rounded-[28px]" className="px-7 py-8 sm:px-9">
              <h3 className="text-[10px] font-medium uppercase tracking-[0.24em] text-zinc-500">
                Sources
              </h3>
              <div className="mt-6 flex flex-col gap-2">
                {SOURCES.map((source) => (
                  <a
                    key={source.href}
                    href={source.href}
                    target="_blank"
                    rel="noreferrer"
                    className="group/link flex items-center justify-between gap-4 rounded-2xl border border-transparent px-4 py-3.5 transition-all duration-400 hover:border-white/[0.07] hover:bg-white/[0.03]"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[13.5px] font-medium tracking-tight text-zinc-200">
                        {source.label}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-zinc-600">
                        {source.caption}
                      </span>
                    </span>
                    <span className="shrink-0 text-zinc-600 transition-all duration-400 group-hover/link:translate-x-0.5 group-hover/link:text-cyan-200">
                      ↗
                    </span>
                  </a>
                ))}
              </div>
              <p className="mt-6 border-t border-white/[0.055] pt-5 text-pretty text-[11px] leading-relaxed text-zinc-600">
                Methodology v{METHODOLOGY_VERSION}, published {METHODOLOGY_DATE}
                .{" "}
                {keepTail(
                  "No constant changes without a changelog entry, because a ticker whose numbers move quietly is worth nothing.",
                )}
              </p>
            </Glass>
          </motion.div>

          <motion.div
            variants={rise}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, amount: 0.3 }}
            className="mt-3"
          >
            <Glass radius="rounded-[28px]" spotlight={700}>
              <div className="flex flex-col divide-y divide-white/[0.055] lg:flex-row lg:divide-x lg:divide-y-0">
                <div className="flex-1 px-7 py-7 sm:px-9">
                  <span className="text-[9px] font-medium uppercase tracking-[0.24em] text-zinc-500">
                    While you have been reading
                  </span>
                  <div
                    className="mt-4 flex items-baseline gap-2 font-semibold tabular-nums tracking-[-0.045em] transform-gpu"
                    style={{
                      filter: "drop-shadow(0 0 26px rgba(56,189,248,0.26))",
                    }}
                  >
                    <span className="whitespace-nowrap bg-gradient-to-br from-cyan-100 via-sky-300 to-blue-500 bg-clip-text text-transparent text-[clamp(1.7rem,3.3vw,2.75rem)] leading-none">
                      <span ref={sessionWater}>0</span>
                    </span>
                    <span className="text-[15px] font-medium text-zinc-400">
                      litres
                    </span>
                  </div>
                  <p className="mt-3 text-pretty text-[12.5px] leading-relaxed text-zinc-500">
                    evaporated by the world&rsquo;s AI in the{" "}
                    <span className="tabular-nums text-zinc-300">
                      <span ref={sessionSeconds}>0</span>
                    </span>{" "}
                    {keepTail("seconds this page has been open.")}
                  </p>
                </div>

                <div className="flex-1 px-7 py-7 sm:px-9">
                  <span className="text-[9px] font-medium uppercase tracking-[0.24em] text-zinc-500">
                    And this page itself
                  </span>
                  <div
                    className="mt-4 flex items-baseline gap-2 font-semibold tabular-nums tracking-[-0.045em] transform-gpu"
                    style={{
                      filter: "drop-shadow(0 0 26px rgba(251,191,36,0.2))",
                    }}
                  >
                    <span className="whitespace-nowrap bg-gradient-to-br from-amber-50 via-amber-300 to-orange-500 bg-clip-text text-transparent text-[clamp(1.7rem,3.3vw,2.75rem)] leading-none">
                      <span ref={projectWater}>
                        {dp((PROJECT_OUTPUT_TOKENS / 1000) * WATER_ML_PER_1K, 0)}
                      </span>
                    </span>
                    <span className="text-[15px] font-medium text-zinc-400">
                      millilitres
                    </span>
                  </div>
                  <p className="mt-3 text-pretty text-[12.5px] leading-relaxed text-zinc-500">
                    Building Thirsty AI took about{" "}
                    <span className="tabular-nums text-zinc-300">
                      {commas(PROJECT_OUTPUT_TOKENS)}
                    </span>{" "}
                    {keepTail(
                      "output tokens of AI help, priced with the same constants as everything above. Yes, that is ironic. Leaving it off the page felt worse.",
                    )}
                  </p>
                </div>
              </div>
            </Glass>
          </motion.div>

          <motion.footer
            variants={rise}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true }}
            className="mt-20 flex flex-col items-center gap-5 text-center"
          >
            <a
              href="https://itsadamko.com"
              target="_blank"
              rel="noreferrer"
              className="group/sig inline-flex items-center gap-2.5 rounded-full border border-white/[0.07] bg-white/[0.025] px-4 py-2 backdrop-blur-xl transition-all duration-500 hover:border-white/[0.14] hover:bg-white/[0.05]"
              style={{ boxShadow: "inset 0 1px 0 rgba(255,255,255,0.08)" }}
            >
              <span className="text-[11px] tracking-tight text-zinc-500">
                Designed &amp; built by
              </span>
              <span className="text-[12px] font-medium tracking-tight text-zinc-200">
                Adamko
              </span>
              <span className="text-[11px] text-zinc-600 transition-all duration-500 group-hover/sig:translate-x-0.5 group-hover/sig:text-cyan-200">
                itsadamko.com ↗
              </span>
            </a>

            <p className="max-w-[50ch] text-pretty text-[11.5px] leading-relaxed text-zinc-600">
              {keepTail(
                "For the record, I am not an environmental activist. No campaign, nothing to sell. I kept running into a number that looked too big to be real, went to check it, and it held up.",
              )}
            </p>

            <p className="text-pretty text-[11px] text-zinc-700">
              {keepTail(
                "Consumption, not withdrawal. Water boiled off in a cooling tower does not come back.",
              )}
            </p>
          </motion.footer>
        </motion.div>
      </div>
    </main>
  );
}
