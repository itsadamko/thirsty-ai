# Live ticker methodology — Phase 1: global AI inference

**Version:** 1.0
**Published:** 30 July 2026
**Author:** Adamko ([adamko.cz](https://itsadamko.com))
**Scope:** Inference only. Model training is **excluded** from this entire methodology.
**Data licence:** Every input value comes from the public sources listed in section 11.

---

## 0. TL;DR for journalists

This ticker counts the **lower bound** of global electricity and water consumption caused by running
(not training) large language models.

| Metric | Value |
|---|---|
| Global token volume | 2,500,000,000 / s |
| Of which output tokens (the ones counted) | 900,000,000 / s |
| Electricity | 450 kWh / s (≈ 1.62 GW average draw) |
| Water — data centre cooling | 405 L / s |
| Water — including electricity generation | 1,800 L / s |
| Electricity per year | ~14.2 TWh |
| Water per year (cooling) | ~12.8 billion litres |

**Every one of these figures sits deliberately at the bottom of the published range.** Where a range
existed, the lowest value was used. Where both a measured and an estimated figure existed, the
measurement won. The methodology is designed to be defensible, not dramatic.

---

## 1. Purpose and system boundary

### 1.1 What the ticker counts

- Energy consumed generating responses from large language models (inference).
- Energy of the entire server node, not just the GPU/TPU — including CPU, DRAM, networking and idle
  capacity.
- Data centre overhead expressed through PUE (cooling, power distribution, UPS).
- Water evaporated cooling data centres (scope 1, on-site).
- Optionally, water consumed generating the electricity supplied (scope 2, off-site).

### 1.2 What the ticker does not count

| Excluded | Reason |
|---|---|
| **Model training** | Explicit project scope. Training is a one-off investment; inference is the running cost. |
| Embodied carbon / water in chip manufacture (scope 3) | No reliable per-token data exists. |
| Energy of the user's own device | Excluded by Google in its own methodology too. |
| External network traffic | Under 1 % of total inference impact according to the Mistral Large 2 LCA model. |
| Image, video and audio generation | Google explicitly limits its per-prompt data to text. No comparable data exists for other media. |
| Data storage | Not part of the per-prompt boundary. |

### 1.3 Unit of calculation

The ticker is driven by **output tokens**, not queries.

This is deliberate. The "consumption per query" metric fell apart with the arrival of reasoning
models: according to Oviedo et al. (2026), under test-time scaling scenarios roughly 15× longer than
a normal query, median consumption rises 13×, from 0.31 Wh to 3.91 Wh. A single "query" today can
mean anything between 100 and 10,000 tokens. The token is the only unit that stays stable across
model generations.

Input tokens (prefill) are not counted separately — they are included in the base constant, because
the source study models 500 input + 300 output tokens together.

---

## 2. Base metric: electrical energy

### 2.1 Primary source

**Oviedo et al. (2026), _Energy use of AI inference, efficiency pathways, and test-time scaling_,
Joule (Cell Press).**

A bottom-up framework estimating consumption from token throughput, node power draw and overhead,
assuming deployment at scale. For frontier models above 200 billion parameters on H100 nodes it
reports:

- **Median: 0.31 Wh per query**
- **IQR: 0.16 – 0.60 Wh**
- Scenario: 500 input + 300 output tokens
- Includes: whole node + PUE
- The study states that widely cited public estimates are overstated by 4–20×

### 2.2 Normalising to 1,000 output tokens

```
E(1000 tok) = E(query) ÷ 300 × 1000
```

| Variant | Calculation | Wh / 1,000 output tokens |
|---|---|---|
| Median | 0.31 ÷ 300 × 1000 | 1.03 |
| Lower bound of IQR | 0.16 ÷ 300 × 1000 | **0.53** |
| Lower bound + Blackwell (÷ 2.8) | 0.53 ÷ 2.8 | 0.19 |

The 2.8× coefficient normalising Blackwell → H100 comes from the same study.

### 2.3 Independent cross-checks

| Source | Figure | Converted to 1,000 tokens |
|---|---|---|
| **Epoch AI** | ~0.3 Wh per GPT-4o query at 500 output tokens (1 s of H100 time, 1500 W/GPU, 70 % utilisation) | 0.60 Wh |
| **Epoch AI (range)** | 0.0001 – 0.002 Wh per output token | 0.10 – 2.00 Wh |
| **Google (measured)** | 0.24 Wh per median Gemini Apps text prompt, comprehensive methodology | cannot be normalised* |
| **Google (narrow methodology)** | 0.10 Wh — active TPU/GPU only | cannot be normalised* |
| **Peer-reviewed Llama measurement** | ~3 J/token (unoptimised run) | 0.83 Wh |

\* Google has never published the token count of its median prompt. Its data serves as a sanity
check, not as a basis for calculation. This limitation must be stated every time Google's figures
are used in communication.

### 2.4 Chosen constant

```
E_PER_1K_OUTPUT_TOKENS = 0.5 Wh
```

**Rationale:** rounded down from the lower bound of the IQR in a peer-reviewed production study
(0.53 Wh). The value sits below the independent Epoch AI estimate (0.60 Wh) and below the
peer-reviewed Llama measurement (0.83 Wh), while remaining above the Blackwell-adjusted floor
(0.19 Wh). It is therefore conservative against three independent lines of evidence simultaneously.

**Absolute floor for defence in a dispute: 0.2 Wh / 1,000 tokens.**

---

## 3. Base metric: water

Water has two separate components, and conflating them is the source of most public misinformation
about AI and water.

### 3.1 Component A — on-site (scope 1, data centre cooling)

Evaporation in cooling towers. This is the only component hyperscalers report.

**Deriving WUE from Google's measured data:**

```
WUE_implied = 0.26 mL ÷ 0.24 Wh = 0.26 mL ÷ 0.00024 kWh = 1.08 L/kWh
```

This value is methodologically stronger than an industry average, because it derives from real
measurement of specific data centres serving production AI workloads rather than from a sector-wide
estimate.

**Context of other published WUE figures:**

| Operator / type | WUE (L/kWh) |
|---|---|
| Industry average (traditional evaporative cooling) | ~1.8 |
| Well-tuned evaporative cooling, temperate climate | 0.7 – 1.2 |
| **Google — implied from per-prompt data** | **1.08** |
| Microsoft fleet-wide | 0.30 |
| Amazon (2025) | 0.12 |
| Adiabatic / air-assisted | 0.1 – 0.4 |
| Fully air-cooled / closed loop | < 0.05 |

### 3.2 Component B — off-site (scope 2, electricity generation)

Water evaporated in the cooling towers of the power stations supplying the data centre. Google
**excludes** this component from its methodology, which is the main criticism of its report from
Shaolei Ren (UC Riverside), who points out that the study counts only cooling water and not the
water needed to generate the electricity. According to Ren, indirect consumption often accounts for
80 % or more of total water use.

**Chosen EWIF (electricity water intensity factor):**

```
EWIF = 3.14 L/kWh
```

The US average from Reig et al., as used by Li & Ren. The authors explicitly note that it is
**lower** than the alternative figure of 4.35 L/kWh from a more recent report. In keeping with the
conservative approach, the lower of the two is used.

### 3.3 PUE

```
PUE = 1.2
```

| Source | PUE |
|---|---|
| Global average (Uptime Institute, 2025 Global Data Center Survey) | 1.54 |
| Google fleet-wide (2025) | 1.09 |
| **Chosen for AI hyperscale** | **1.20** |

Choosing 1.2 sits close to hyperscale levels, and therefore understates overhead relative to the
global average. Conservative direction.

### 3.4 Calculation

```
IT_energy      = 0.5 Wh ÷ 1.2                        = 0.4167 Wh
Water_onsite   = 0.0004167 kWh × 1.08 L/kWh          = 0.45 mL
Water_offsite  = 0.0005 kWh × 3.14 L/kWh             = 1.57 mL
Water_total                                           = 2.02 mL
```

WUE is defined against IT energy, so it applies to energy after PUE is removed. EWIF, by contrast,
applies to the **total** electricity drawn including overhead, because the power station supplies
that too.

### 3.5 Chosen constants

```
W_ONSITE_PER_1K_TOKENS = 0.45 mL   ← headline value of the ticker
W_TOTAL_PER_1K_TOKENS  = 2.00 mL   ← full scope (rounded down from 2.02)
```

**Implementation note:** the site must include a visible switch between the two modes. This is not
just a feature — it is the only way to stand up simultaneously to "you are exaggerating" and "you
are downplaying". The default state is on-site (Google's methodology), because it is the more
conservative of the two.

---

## 4. Model of global traffic

### 4.1 Hard published data

| Source | Date | Figure | Tokens/s |
|---|---|---|---|
| Google, I/O keynote (Pichai) | May 2026 | over 3.2 quadrillion tokens/month across all surfaces (7× year on year) | **1,235 M** |
| Google, I/O keynote | May 2026 | ~19 billion tokens/min through model APIs | 317 M |
| OpenAI | March 2026 | over 15 billion tokens/min through the API | **250 M** |
| OpenAI, DevDay | October 2025 | 6 billion tokens/min through the API | 100 M |
| Anthropic | — | **not published** | — |
| xAI | — | **not published** | — |

**Google conversion:** 3.2 × 10¹⁵ ÷ (30 × 86,400 s) = 1.235 × 10⁹ tokens/s.

**Unassailable floor from published figures alone: ~1.5 billion tokens/s** (Google total + OpenAI
API). This value is worth stating separately on the site as the "absolute minimum".

### 4.2 Extrapolating to global volume

Barclays (analysis cited in October 2025) estimates that OpenAI dominates token consumption in
consumer AI (2×+ the volume of Gemini), while Google processes more tokens than any other AI lab by
a wide margin.

If Google represents **50 %** of global frontier model volume — a conservative reading of "by a wide
margin", since any lower value would increase the global total:

```
GLOBAL_TOKENS_PER_SEC = 1,235 M ÷ 0.50 ≈ 2,470 M → rounded to 2,500 M
```

### 4.3 Share of output tokens

```
OUTPUT_RATIO = 0.36
```

Oviedo et al. model 500 input / 300 output tokens, i.e. 37.5 % output. Rounded down to 0.36.

```
OUTPUT_TOKENS_PER_SEC = 2,500 M × 0.36 = 900 M
```

### 4.4 Resulting ticker rates

```
Electricity = 900,000,000 ÷ 1000 × 0.5 Wh   = 450,000 Wh/s   = 450 kWh/s
Power draw  = 450 kWh/s × 3600              = 1,620 MWh/h    ≈ 1.62 GW
Water A     = 900,000,000 ÷ 1000 × 0.45 mL  = 405,000 mL/s   = 405 L/s
Water B     = 900,000,000 ÷ 1000 × 2.00 mL  = 1,800,000 mL/s = 1,800 L/s
```

**Annual projection** (31,536,000 s):

| Metric | Per year |
|---|---|
| Electricity | 14.19 TWh |
| Water — cooling | 12.77 billion litres (12.77 million m³) |
| Water — full scope | 56.76 billion litres |

### 4.5 Sanity check

This is the most important line of defence in the entire project.

**Energy.** Global data centres consume roughly 500 TWh/year, corresponding to an average draw of
~57 GW. AI workloads are estimated to account for ~15 % of data centre power, i.e. ~8.5 GW. Our
estimate of **1.62 GW for all global LLM inference** represents ~19 % of estimated AI power — which
makes sense, since the remainder goes to training, computer vision, recommendation systems and other
ML workloads. **The model does not produce an impossible number.**

**Water.** According to its Environmental Report (published 30 June 2026), Google consumed 10.9
billion gallons in 2025, i.e. ~41 billion litres — and that is across **all** products, including
training and non-AI operations. Our estimate of 12.77 billion litres for **global** LLM inference is
consistent with that, and conservative.

---

## 5. Split between providers

**This is the weakest part of the methodology and the site has to admit it at first glance.** For
OpenAI there is one published API figure. For Anthropic and xAI there is nothing.

| Provider | Share | Tokens/s (total) | Output/s | kWh/s | L/s (on-site) | Data status |
|---|---|---|---|---|---|---|
| **Google** | 50 % | 1,250 M | 450 M | 225.0 | 202.5 | 🟢 **DISCLOSED** |
| **OpenAI** | 30 % | 750 M | 270 M | 135.0 | 121.5 | 🟡 **PARTIAL** |
| **Anthropic** | 6 % | 150 M | 54 M | 27.0 | 24.3 | 🔴 **DERIVED** |
| **xAI** | 3 % | 75 M | 27 M | 13.5 | 12.2 | 🔴 **DERIVED** |
| Others | 11 % | 275 M | 99 M | 49.5 | 44.6 | 🔴 **DERIVED** |
| **Total** | 100 % | 2,500 M | 900 M | **450.0** | **405.0** | |

### 5.1 Google — 🟢 DISCLOSED

A direct conversion of the published figure from I/O 2026. The only provider where the ticker runs
on primary data.

### 5.2 OpenAI — 🟡 PARTIAL

- **Published:** 250 M tokens/s through the API (March 2026).
- **Derived:** consumer volume. Barclays states that OpenAI dominates consumer AI token consumption
  by 2×+ over Gemini. Google consumer volume = 1,235 M − 317 M = 918 M tokens/s. Applying the
  Barclays coefficient literally would give ~1,836 M tokens/s for OpenAI consumer, i.e. over 2
  billion in total. **That value is deliberately not used** — the data is from October 2025 and the
  extrapolation would inflate the ticker. A conservative 500 M consumer + 250 M API = 750 M is used
  instead.

### 5.3 Anthropic — 🔴 DERIVED (revenue → tokens)

```
ARR                    ≈ $47 B  (reported as of May 2026, after a $65 B round at a $965 B valuation)
Blended price          ≈ $10 / MTok  (mix of Opus 5/25, Sonnet 3/15, output-heavy agentic workloads)
Tokens/year            = 47e9 ÷ 10 × 1e6 = 4.7 × 10^15
Tokens/s               = 4.7e15 ÷ 31.536e6 ≈ 149 M
```

Rounded to 150 M/s = 6 % of global volume.

**Deliberate understatement:** subscription tiers (Claude Pro, Max, Claude Code) are not billed per
token, and their users burn several times more tokens than their subscription implies. The real
volume is therefore higher. In keeping with the conservative approach, no correction is applied.

**Cross-check from the other direction:** according to Menlo Ventures, Anthropic holds 40 % of
enterprise LLM spend versus OpenAI's 27 % (up from 12 % in 2023). **Note — spend is not volume.**
Anthropic sells premium-priced tokens, so its volume share is an order of magnitude lower than its
share of spend. This distinction has to be explained explicitly on the site, or the ticker will be
accused of understating Anthropic.

### 5.4 xAI — 🔴 DERIVED (MAU → tokens)

- According to the SpaceX S-1, Grok had roughly **117 million MAU** as of March 2026 (up from 35
  million in December 2025).
- ChatGPT ~1.1 billion MAU → a ratio of ~10.6 % of the user base.
- Corrected downwards: shorter sessions, effectively zero enterprise API volume, standalone AI
  revenue of ~$500 million.
- **Chosen: 3 %** of global volume.

**Cross-checks:** Apptopia (January 2026, US chatbot market) reports ChatGPT 52.9 %, Gemini 29.4 %,
Grok 17.8 %. Those figures cover the **US mobile market**, not global token volume, and Grok is
over-represented in them by its distribution through X.

### 5.5 Others — 🔴 DERIVED

Meta (Llama), DeepSeek, Mistral, Alibaba Qwen, self-hosted open-weight models, Perplexity, Copilot.
Residual value of 11 %.

---

## 6. Three mandatory safeguards

### 6.1 Google has to be in the ticker

**The problem:** the project brief targets OpenAI, Anthropic and xAI. But Google is the largest
player and simultaneously the only one publishing verifiable data. A ticker without Google is
factually wrong, and the first journalist to open the I/O keynote will find out.

**The fix:**

- The main ticker is a **global total** (2.5 billion tokens/s). This is the headline figure.
- Below it, a breakdown with **five** entries: Google, OpenAI, Anthropic, xAI, Others.
- Never publish the sum of three companies alone as "global".
- State explicitly in the methodology section: *"Google is included in the ticker because it
  represents an estimated half of global token volume and is the only provider publishing measured
  per-prompt data. Excluding it would understate reality by roughly 50 %."*

### 6.2 A data confidence badge system

**The problem:** the figures for Anthropic and xAI are derived from revenue and MAU. Without
labelling, the whole site is attackable in a single sentence.

**The fix:** a visual badge on **every** breakdown entry, linking to the relevant methodology
section.

| Badge | Meaning | Criterion |
|---|---|---|
| 🟢 **DISCLOSED** | The company published its token volume | Primary source: official keynote, blog, or SEC filing |
| 🟡 **PARTIAL** | Part of the volume is published, the rest derived | At least one official figure exists |
| 🔴 **DERIVED ESTIMATE** | No primary data, fully derived | Proxy metric (revenue, MAU, market share) |

**Additional element — the "Transparency Scoreboard":** a separate section showing who publishes
what. Google publishes token volume, PUE, water consumption and per-prompt data. OpenAI publishes
one API figure and one CEO statement. Anthropic and xAI publish nothing.

This is, paradoxically, **the strongest content on the whole site** — it is an original finding
rather than a recycled number. And it turns the project's biggest weakness (missing data) into its
main message.

### 6.3 The token-based rationale has to be visible

**The problem:** the standard criticism is "your numbers are out of date, models have got more
efficient" or "surely one query doesn't consume that much". Reasoning models broke the per-query
metric.

**The fix:** a dedicated methodology section stating that:

- The ticker runs on **tokens, not queries**, because one query today means anything between 100 and
  10,000 tokens.
- According to Oviedo et al., under test-time scaling scenarios roughly 15× longer than a normal
  query, median values rise 13×, from 0.31 Wh to 3.91 Wh.
- Hardware efficiency gains are already priced into the constant: the 0.5 Wh/1k figure used sits
  below the H100 lower IQR bound, and the Blackwell-adjusted floor (0.19 Wh/1k) is given as an
  alternative scenario.
- Efficiency per token is falling, but token count is rising faster — Google reported 7× year on
  year volume growth (480 trillion → 3.2 quadrillion per month).

---

## 7. Implementation constants

```javascript
// ============================================
// LIVE TICKER — PHASE 1
// Methodology v1.0 / 2026-07-30
// Sources: see METHODOLOGY-PHASE-1.md section 11
// ============================================

export const METHODOLOGY_VERSION = "1.0";
export const METHODOLOGY_DATE    = "2026-07-30";

// --- Base metrics (per 1,000 output tokens) ---
export const ENERGY_WH_PER_1K   = 0.5;    // Oviedo et al. 2026, lower IQR, rounded down
export const WATER_ML_PER_1K    = 0.45;   // on-site, WUE 1.08 L/kWh (derived from Google)
export const WATER_ML_PER_1K_FULL = 2.00; // + off-site, EWIF 3.14 L/kWh (Reig / Li & Ren)

// --- Alternative scenarios (for the switch / transparency) ---
export const SCENARIOS = {
  floor:  { energy: 0.19, label: "Blackwell-adjusted floor" },
  low:    { energy: 0.50, label: "Conservative (default)"   },
  median: { energy: 1.03, label: "Oviedo et al. median"     },
  high:   { energy: 2.00, label: "Epoch AI upper bound"     },
};

// --- Traffic model ---
export const GLOBAL_TOKENS_PER_SEC = 2_500_000_000;
export const OUTPUT_RATIO          = 0.36;
export const OUTPUT_TOKENS_PER_SEC = 900_000_000;
export const DISCLOSED_FLOOR_TPS   = 1_500_000_000; // published figures only

// --- Split between providers ---
export const PLAYERS = [
  { id: "google",    name: "Google",     share: 0.50, status: "DISCLOSED" },
  { id: "openai",    name: "OpenAI",     share: 0.30, status: "PARTIAL"   },
  { id: "anthropic", name: "Anthropic",  share: 0.06, status: "DERIVED"   },
  { id: "xai",       name: "xAI",        share: 0.03, status: "DERIVED"   },
  { id: "other",     name: "Others",     share: 0.11, status: "DERIVED"   },
];

// --- Derived rates ---
export const KWH_PER_SEC        = 450;    // ≈ 1.62 GW average draw
export const WATER_L_PER_SEC    = 405;    // on-site
export const WATER_L_PER_SEC_FULL = 1800; // full scope

// --- Calculation ---
export function tick(elapsedSeconds, { fullWaterScope = false } = {}) {
  const outputTokens = OUTPUT_TOKENS_PER_SEC * elapsedSeconds;
  const waterFactor  = fullWaterScope ? WATER_ML_PER_1K_FULL : WATER_ML_PER_1K;
  return {
    tokens:  GLOBAL_TOKENS_PER_SEC * elapsedSeconds,
    kWh:     (outputTokens / 1000) * ENERGY_WH_PER_1K / 1000,
    liters:  (outputTokens / 1000) * waterFactor / 1000,
  };
}
```

**Note on the ticker epoch:** the ticker must count from a fixed timestamp (1 January 2026, 00:00
UTC is recommended), not from page load. The epoch has to be stated on the site, otherwise the
cumulative figures are meaningless.

---

## 8. Known limitations

This section belongs on the site in full. An admitted weakness is stronger than a discovered one.

1. **Google has never published the token count of its median prompt.** Its per-prompt data
   therefore cannot be normalised directly to tokens; it serves as a sanity check, not a basis.
2. **Anthropic and xAI do not publish token volume.** Their values are derived from proxy metrics
   (revenue, MAU) with an estimated uncertainty of ±50 %.
3. **The output token share (36 %) comes from a single modelled scenario.** For agentic and coding
   workloads, where context windows routinely reach 100,000+ tokens, the real output share is
   considerably lower — which means energy per total token is lower, but total tokens are
   dramatically higher.
4. **Both WUE and EWIF vary strongly by region.** A data centre in Belgium and one in Singapore have
   fundamentally different values. A global average conceals the local impact, which is what matters
   from a water stress perspective.
5. **Prompt caching and batch processing are not modelled.** Both reduce real consumption. The model
   is therefore conservative in the upward direction here.
6. **The model excludes multimodal workloads** (images, video, audio), which are growing fast and
   are more energy intensive. Real total consumption is therefore higher than the ticker shows.
7. **The extrapolation coefficient "Google = 50 % of the market" is the least supported assumption
   in the entire methodology.** It rests on a single analyst formulation. The site should let the
   user change this parameter and see the impact.

---

## 9. Maintenance

| Interval | Action |
|---|---|
| **Quarterly** | Check for new disclosures (Google I/O, OpenAI DevDay, earnings calls) |
| **Annually** | Update Environmental Reports (Google, Microsoft, Amazon, Meta) |
| **Ad hoc** | New peer-reviewed study on inference energy → revise the base metric |
| **Always** | A changed constant means a new methodology version plus a changelog entry |

**Rule:** no constant changes without a corresponding changelog entry. A ticker whose numbers change
quietly is worthless to a journalist.

### Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-07-30 | First published version |

---

## 10. Press FAQ

**"You don't include model training, that's a major omission."**
The omission is deliberate and declared in section 1.1. The ticker measures running operations, not
a one-off investment. Training is the subject of Phase 2.

**"Google says one prompt uses only 0.24 Wh — your numbers are inflated."**
Our base constant (0.5 Wh per 1,000 output tokens) is lower than the lower IQR bound of a
peer-reviewed study in Joule, lower than Epoch AI's independent estimate, and lower than the
published Llama measurement. Google's figure cannot be compared directly, because Google has never
published how many tokens its median prompt contains.

**"Where do you get the numbers for Anthropic and xAI?"**
Nowhere — those companies publish nothing. Our values are derived from revenue and user counts, are
marked on the site with a red DERIVED ESTIMATE badge, and the full derivation is in section 5 of the
methodology. We consider an estimate with admitted uncertainty more honest than an empty field.

**"Water gets recycled, though."**
The ticker measures **consumption**, not **withdrawal**. Water evaporated in a cooling tower does
not return to the local system. The distinction between withdrawal and consumption is examined in
detail by Li, Yang, Islam & Ren in Communications of the ACM.

**"Models are getting more efficient, this will be wrong in a year."**
Agreed — which is why the ticker runs on tokens and why the methodology is versioned and has a
changelog. It also remains true that token volume is growing faster than per-token consumption is
falling: Google reported 7× year on year volume growth.

---

## 11. Bibliography

### Primary — energy

1. **Oviedo et al. (2026).** *Energy use of AI inference, efficiency pathways, and test-time
   scaling.* Joule (Cell Press).
   `https://www.cell.com/joule/fulltext/S2542-4351(26)00114-5`
   Preprint: `https://arxiv.org/abs/2509.20241`
   → The base energy constant. Peer-reviewed, production conditions, whole node including PUE.

2. **Elsworth et al. / Google (2025).** *Measuring the Environmental Impact of Delivering AI at
   Google Scale.*
   `https://services.google.com/fh/files/misc/measuring_the_environmental_impact_of_delivering_ai_at_google_scale.pdf`
   Companion blog: `https://cloud.google.com/blog/products/infrastructure/measuring-the-environmental-impact-of-ai-inference`
   → The only measured per-prompt data. Source of the 0.24 Wh and 0.26 mL figures and the derived
   WUE of 1.08 L/kWh.

3. **Epoch AI.** *How much energy does ChatGPT use?*
   `https://epoch.ai/gradient-updates/how-much-energy-does-chatgpt-use`
   → Independent cross-check, transparent FLOPs calculation on H100.

### Primary — water

4. **Li, P., Yang, J., Islam, M. A., & Ren, S. (2025).** *Making AI Less "Thirsty": Uncovering and
   Addressing the Secret Water Footprint of AI Models.* Communications of the ACM.
   `https://dl.acm.org/doi/10.1145/3724499`
   Preprint: `https://arxiv.org/abs/2304.03271`
   → Source of the scope 1 / scope 2 methodology, EWIF 3.14 L/kWh, and the withdrawal vs.
   consumption distinction.

5. **Ren, S. & Luers, A. (2026).** *The Real Story on AI Water Usage at Data Centers.* IEEE
   Spectrum.
   `https://spectrum.ieee.org/ai-water-usage`
   → A balanced, readable source for journalists. The co-author is from Microsoft, which strengthens
   its credibility against accusations of activism.

### Primary — traffic volume

6. **Pichai, S. / Google (May 2026).** *Google I/O 2026 opening keynote.*
   `https://blog.google/innovation-and-ai/sundar-pichai-io-2026/`
   → Source for 3.2 quadrillion tokens/month and 19 billion tokens/min through the API.

### Supplementary

7. **Google (2026).** *Environmental Report 2026* — PUE 1.09 fleet-wide (2025), water consumption.
   `https://blog.google/company-news/outreach-and-initiatives/sustainability/2026-environmental-report/`
   Ongoing PUE data: `https://datacenters.google/efficiency/`
8. **Uptime Institute (2025).** *Global Data Center Survey* — global average PUE of 1.54.
9. **Menlo Ventures (2025).** *State of Generative AI in the Enterprise* — shares of enterprise LLM
   spend.
10. **SpaceX S-1 filing (2026)** — Grok MAU as of March 2026.

---

## 12. Recommended links on the site

The ticker footer should carry three links, not ten. Recommended order:

1. **Joule / Oviedo et al.** — "Where the energy figure comes from"
2. **Google technical paper** — "The only measured data in the industry"
3. **Communications of the ACM / Ren** — "Where the water figure comes from"

Plus one `Full methodology →` link pointing to this document in full.
