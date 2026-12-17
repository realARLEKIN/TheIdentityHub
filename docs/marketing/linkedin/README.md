# LinkedIn visuals: design kit

The look of Identity Hub's LinkedIn visuals, kept here so every new post or carousel matches the first ones.

## Render

```bash
node docs/marketing/linkedin/render.cjs launch.html
```

Writes `launch.png` next to the template, at 2x, sized to the template's `<body>`. Screenshots go in `shots/` (ignored by git, like the rendered PNGs). The logo and the font are read from the app itself (`client/src/assets/app-logo.png`, Geist from `client/node_modules`), so run `npm run setup` once first.

## Design

| Token | Value |
|---|---|
| Background | `#0a0f1f` (the logo's navy), with two soft glows: violet `rgba(134,59,255,.35)` top right, blue `rgba(56,132,255,.28)` left |
| Texture | dot grid, 1 px dots every 22 px at 7 % white, fading out towards the bottom |
| Accent gradient | `#5aa9ff → #9b6bff → #c48bff` (the logo's blue → violet), on the key words of a headline only |
| Text | `#eef1ff`; secondary `#9aa6d4` |
| Font | Geist (the app's font). Headline 64 px, weight 750, letter-spacing −0.035em, line-height 1.04. Brand name 46 px, weight 700 |
| Logo | app icon at 104 px, radius 24 px, violet glow `0 18px 50px rgba(110,90,255,.45)` |
| Chips | pill, 20 px text, weight 550, `rgba(255,255,255,.06)` fill, 1 px `rgba(255,255,255,.12)` border, a small blue glyph first (⇄ ◇ ≈ ◎ ✦) |
| Screenshots | real app screens (fictional data), 14 px radius, 1 px white 18 % border, deep shadow; fanned at −6° / 0° / +6° with the hero screen in front |
| Margins | 72 px left and top |

Wording: name the product, not the platforms. SailPoint ISC and Saviynt are today's examples, more are coming, so they don't go on the visuals.

## Carousel slides (when needed)

- Size **1080 × 1350** (4:5 portrait, LinkedIn's tallest feed format); same background, texture, font and margins.
- **Cover**: logo + name top left, a 2-line headline with the gradient on the payoff words, one screenshot below.
- **Feature slide** (one per feature): glyph chip as a kicker, a short headline (≤ 8 words), one line of benefit in secondary text, one large screenshot cropped to the part that matters.
- **Call to action**: on the last feature slide, bottom left in the gradient ("Curious? DM me for a demo →"); the cover footer says "Swipe to see them in action".
- A small slide counter (`2 / 5`) bottom right in secondary text; nothing else in the footer.

### Building the carousel

`carousel/build.py` writes the slide pages from one list (copy, screenshot, crop of the useful area); `carousel/slides.css` holds the shared look. Edit the list, never the generated `*.html`.

```bash
python3 docs/marketing/linkedin/carousel/build.py
```

```bash
for f in docs/marketing/linkedin/carousel/*.html; do node docs/marketing/linkedin/render.cjs carousel/$(basename "$f"); done
```

LinkedIn posts a carousel as a PDF document. Assemble the rendered PNGs (in file-name order) into one PDF, one slide per page:

```bash
node docs/marketing/linkedin/pdf.cjs carousel
```

It writes `carousel/carousel.pdf` (not committed); upload it with "Add a document" and give it a title.

The screenshots are read from `shots/` (not committed): `08a-identity-model-map.png`, `08b-identity-model-lineage.png`, `02-comparator-side-by-side.png`, `04-flow-designer.png` (1440 × 1800), `09-ai-assistant.png`, all 1440 wide at 2×.
