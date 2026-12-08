# DreamTeam visual identity

One page on how the product looks and why. The working rules for developers are in
`frontend/CONVENTIONS.md` (section 5); the tokens live in `frontend/src/styles/index.css`.

## The idea: marker on paper

DreamTeam is a tool for student teams, so it looks like a student's working page: warm paper,
black ink, and one yellow highlighter. Almost everything is neutral. The yellow appears only
where a student would actually use a marker: on the one phrase that matters in a heading, on the
item that is selected, on the things the AI helper made.

We chose this on purpose instead of a "tech" look. There are no gradients, no glow, no glass
panels and no purple. The interface should feel calm and hand-made, and it should be obvious what
is important on every screen without colour noise.

## Colour

| Role | Light | Dark | Used for |
|---|---|---|---|
| Paper (page) | `#F8F6F0` | `#121211` | page background |
| Surface | `#FFFEFB` | `#1A1A18` | cards, dialogs, inputs |
| Subtle / hover | `#F1EEE6` / `#E9E5DA` | `#222220` / `#2C2C29` | board columns, hover |
| Hairline / strong line | `#E3DED2` / `#CBC4B4` | `#2F2F2B` / `#46463F` | borders |
| Ink (text) | `#16150F` | `#F3F1EA` | text, icons |
| Muted / faint text | `#55524A` / `#6A665C` | `#AEAA9F` / `#969287` | secondary text |
| Primary button | `#16150F`, white text | `#F3F1EA`, ink text | the main action on a screen |
| **Highlighter** | `#FFE14D` | `#FFE14D` | the one accent |
| Pale highlighter | `#FFF1A8` | `#3A3312` | selected states |

Status colours carry meaning and never change role:

| Meaning | Light (solid / text) | Dark (solid / text) |
|---|---|---|
| Not done, low priority | `#8D897D` / `#4C4941` | `#8A867B` / `#BFBBB0` |
| In progress | blue `#2F6FDE` / `#1A4EA1` | `#4D8DF5` / `#8FBCFA` |
| Done | green `#1F9D57` / `#17633A` | `#2FB46A` / `#6FD69A` |
| Due soon, medium priority, at risk | orange `#D9730F` / `#8A4108` | `#F08A24` / `#FFB26B` |
| Overdue, high priority, destructive | red `#D4372A` / `#AD291D` | `#D63B2F` / `#FF9D94` |

Decisions worth knowing:

- **"In progress" is blue, not amber.** Amber sits too close to the brand yellow; with blue a
  yellow element can never be mistaken for a status.
- **Primary buttons are black**, not coloured. Ink is the strongest thing on paper, so the main
  action is always the darkest element (in the dark theme it flips: a light button on charcoal).
- **Links are ink with an underline**, not blue.
- Every text / background pair passes WCAG AA (4.5:1) in both themes; yellow is never used as a
  text colour on a light surface (its contrast with paper is 1.3:1). Text on yellow is always ink
  (14:1).
- The dark theme uses neutral charcoal, without a colour tint. The yellow stays the same.

## Typography

| Face | Role | Where |
|---|---|---|
| **Unbounded** (600; wordmark 700) | display | wordmark, landing headlines, page titles, big numbers, dialog titles, auth headings, error codes |
| **Inter** (400-600) | text and UI | everything else |

- Unbounded is wide and heavy, so it is used only for short lines, with tight tracking
  (-0.03 em) and balanced line breaks. Body text, labels, buttons and tables are always Inter.
- Scale: landing headline 32-68 px (fluid), section headline 24-40 px, feature titles 21-26 px,
  page titles 18-20 px, stat numbers 24-40 px, dialog titles 15 px. Body 14 px, small 13 / 12 px.
- Both fonts are bundled with the app (no requests to font CDNs) and cover Latin and Cyrillic.
- **Kazakh.** Unbounded does not contain the Kazakh letters ә ғ қ ң ө ұ ү һ (only і). Mixing in
  letters from another typeface looked broken, so we built a small companion font,
  `Unbounded KZ` (3 KB), with exactly these 16 letters. Six are exact copies of shapes Unbounded
  already has (ә Ә ө Ө һ Ү); ten are assembled from Unbounded's own parts (ғ Ғ қ Қ ң Ң ұ Ұ ү Һ:
  a bar or the tail of ц added to г, к, н, Y, v). The script is
  `frontend/scripts/build-kk-font.py`. Unbounded is under the SIL Open Font License, which allows
  this; the derived font has its own name and the same licence.

## Logo

A bold letter **D** on a highlighter-yellow tile (`#FFE14D`, ink `#16150F`), next to the wordmark
"DreamTeam" set in Unbounded Bold. It reads as "a letter marked with a highlighter" and is the
smallest form of the identity.

- The tile works alone as the favicon and app icon (legible at 16 px).
- One-colour version: a solid tile with the D cut out (`<LogoMark mono />`).
- Keep the tile yellow and the letter ink in both themes. Do not recolour, outline, rotate or
  add effects; keep clear space of at least a quarter of the tile around it.

## Details

- **Highlighter stroke**: a marker swipe with slightly uneven edges behind one phrase of a
  display heading (`<Marker>`). One per heading, at most one or two per screen.
- **Sticker**: a small black chip in Unbounded for a key number or a numbered label ("56%",
  "01"). Used on the landing page.
- **Dotted paper**: a faint dot grid. Only on the landing hero, the closing block and the side
  panel of the login pages.
- **AI**: content and actions of the AI helper are marked with the yellow tile and sparkle
  (`AiMark`). Nothing else uses yellow for decoration inside the app.
- Shape: hairline borders, small radii (8 px controls, 12 px cards), shadows only on things that
  float (menus, dialogs). Motion is short (150-200 ms) and respects "reduce motion".

## Do / don't

Do

- Keep screens mostly paper, ink and hairlines; let one thing per screen be black.
- Use yellow for: the logo, one highlighted phrase, the selected item, AI marks, focus halo.
- Use status colours only for statuses, priorities, deadlines and health.
- Set headings in Unbounded short; move the detail into an Inter subtitle.

Don't

- No gradients, glows, glass / blur panels, neon, or violet / purple / indigo.
- No yellow text on light surfaces, yellow buttons or large yellow panels.
- No emoji as icons; icons are the Lucide outline set at 16-20 px.
- No Unbounded for paragraphs, labels, buttons or table cells.
- No second accent colour "for variety". If something needs emphasis, make it ink.
