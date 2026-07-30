# Thirsty AI

A live counter for the water and electricity that AI inference burns worldwide. It counts from a
fixed epoch of 1 January 2026, it counts output tokens rather than queries, and every constant in it
is the lowest published figure I could find rather than the largest.

Right now that reads as roughly **405 litres of water and 450 kWh every second**, which is an
average draw of about 1.62 GW. Training is not included.

**[Watch it run →](https://thirsty-ai-amber.vercel.app)** — the counters start from zero on load and
catch up to the epoch, so give it two seconds before you judge the number.

## Why

Search for how much water AI uses and you get two kinds of answer. One is a scary round number with
no arithmetic attached. The other is a corporate sustainability page quoting a figure so small it
implies the whole question is silly. Both are unfalsifiable, because neither shows you the
multiplication.

The annoying part is that the honest version is not hard. There is a peer-reviewed energy figure, a
measured per-prompt disclosure from Google, and a well-known water intensity factor for electricity
generation. You multiply them by a token volume that Google announced on a keynote stage. That is
the whole model. It takes an afternoon.

So this is that arithmetic, on a page, running. Where a source gave a range I took the bottom of it.
Where a measured figure disagreed with an estimate I took the measurement. The number is not
designed to be alarming; it is designed to survive somebody trying to take it apart, which is a
different and much less entertaining brief.

It still comes out at 405 litres a second.

## What the numbers are

| Constant | Value | Source |
|---|---|---|
| Energy per 1,000 output tokens | 0.5 Wh | Oviedo et al. 2026, *Joule* — bottom of the IQR, rounded down |
| Water per 1,000 output tokens, on-site | 0.45 mL | WUE of 1.08 L/kWh, derived from Google's own per-prompt data |
| Water per 1,000 output tokens, full scope | 2.00 mL | Adds EWIF 3.14 L/kWh for electricity generation (Li & Ren) |
| Global token volume | 2.5 bn / s | Google's 3.2 quadrillion per month, assumed to be half the world |
| Output token share | 36 % | 500 in / 300 out, per the same study |

The full derivation, the sanity checks, the press FAQ and the bibliography live in
[METHODOLOGY-PHASE-1.md](METHODOLOGY-PHASE-1.md). It is long on purpose. A ticker without a
methodology is a poster.

The scope switch is not a feature, it is the argument. Google reports cooling water and excludes the
water its power stations evaporate; Shaolei Ren has spent years pointing out that the excluded half
is often the larger one. Rather than pick a side, the page shows both and names the factor for each.
On-site is the default because it is the more conservative of the two.

## The weak parts, stated up front

Assuming Google accounts for half of global token volume is the single softest input in the model,
and it is load-bearing. It rests on one analyst formulation. Any smaller share makes the headline
number bigger, so at least the error runs in the flattering direction.

Anthropic and xAI publish nothing at all. Their shares are derived from revenue and user counts with
an estimated uncertainty of ±50 %, and the page labels them in red so nobody has to take my word for
it. The transparency scoreboard near the bottom started life as a footnote and turned out to be the
most interesting thing on the page, because the empty cells are the finding.

I am not an environmental activist and this is not a campaign. I kept running into a number that
looked too large to be real, went to check it, and it held up.

## The part worth stealing

The counters do not go through React state. Every digit is written straight into a DOM node from a
single `requestAnimationFrame` loop, and the component never re-renders while the numbers climb.

Route those seventeen digits through `useState` instead and you get a full render pass sixty times a
second for text where only the last three characters changed. On a busy page you can watch it happen
— the count-up develops a stutter that is not dropped frames but React reconciliation, and it gets
worse the more of the page you add.

Two smaller things in the same file that each cost me an afternoon:

**A negative `z-index` on the ambient background made it vanish.** Not sit behind the content, which
was the intent — vanish entirely. Painting order puts negatively indexed children *underneath* the
`<body>` background, and `<body>` had an opaque colour on it. Moving the layer to `z-0` and the
content to `z-10` fixed it and made the component portable into any layout.

**`background-clip: text` does not reach a child that creates its own layer.** The last three digits
of each counter are rendered in a lighter fill so they shimmer separately from the gradient. Give
that span an `opacity` and it inherits `color: transparent` from the parent, gets no background of
its own, and renders as nothing at all. It has to set its own `-webkit-text-fill-color`.

And the small one that matters most on a page like this: `tabular-nums` everywhere. Without it every
digit has its own width, the number physically jitters left and right while it counts, and the whole
thing reads as broken.

## Running it

```bash
npm install
npm run dev
```

The entire page is one file, [`components/thirsty-ai.tsx`](components/thirsty-ai.tsx). Drop it into
any Next.js app and render it. It carries its own keyframes and needs no configuration beyond
Tailwind. `app/page.tsx` is three lines.

## Stack

Next.js 16 with the App Router, Tailwind v4, Framer Motion for the layout transitions and the
staggered entrances. No component library, no chart library, no icon set, no images — the background
is four blurred radial gradients on mismatched cycles and a bit of inline SVG turbulence to stop the
dark gradients banding.

Motion is deliberately restrained: one easing curve (`cubic-bezier(0.16, 1, 0.3, 1)`) on everything
except the scope toggle, which uses a spring at stiffness 500 and damping 30 because that is where a
pill stops feeling like a bouncy castle and starts feeling like hardware.

Open DevTools if you like being told uncomfortable things about page loads.

## Licence

MIT. The numbers are not mine to license — they belong to the papers in the bibliography, and if you
find an error in how I combined them, open an issue. I would genuinely rather be corrected than
quoted.
