# Render fonts

Server-only fonts for the code-rendered post images (`lib/render-card.tsx`,
loaded by `lib/og-fonts.ts`). Not under `public/` on purpose; see the comment at
the top of `lib/og-fonts.ts`. `next.config.mjs` (`outputFileTracingIncludes`) and
the `Dockerfile` both copy this folder; move them together.

| File | Family | Source | Licence |
|---|---|---|---|
| `Inter-{400,600,800}.woff` | Inter | Google Fonts css2 | SIL OFL 1.1 |
| `NotoSansDevanagari-{400,600,800}.ttf` | Noto Sans Devanagari | Google Fonts css2 (v33) | SIL OFL 1.1 |
| `NotoEmoji-500.ttf` | Noto Emoji (monochrome) | Google Fonts css2 (v65), **patched** | SIL OFL 1.1 |
| `Kalam-{400,700}.ttf` | Kalam (handwriting, Latin + Devanagari) | github.com/google/fonts `ofl/kalam` | SIL OFL 1.1 |
| `JetBrainsMono-VF.ttf` | JetBrains Mono (variable weight) | github.com/google/fonts `ofl/jetbrainsmono` | SIL OFL 1.1 |
| `Newsreader-VF.ttf` | Newsreader (serif, variable weight and optical size) | github.com/google/fonts `ofl/newsreader` | SIL OFL 1.1 |

Kalam, JetBrains Mono and Newsreader are used only by the browser renderer's templates
(`lib/render/document.ts`); Satori never loads them.

Inter is the primary face. The Noto files sit behind it in the same font list,
and Satori uses them glyph by glyph for anything Inter lacks: Hindi, emoji, the
rupee sign. They are loaded up front, not through `loadAdditionalAsset`; the
comment in `lib/og-fonts.ts` explains why.

## The Noto Emoji patch

Upstream Noto Emoji gives the space glyph (U+0020) an advance of 2600/2048 em,
the width of a whole emoji cell. Satori draws the space after an emoji with this
font, so every emoji was followed by a gap about five times too wide. The only
change is the space advance, set to 532 (0.26 em, about Inter's space). After a
fresh download, apply the same change again:

```python
from fontTools.ttLib import TTFont
f = TTFont("NotoEmoji-500.ttf")
g = f.getBestCmap()[0x20]
f["hmtx"][g] = (round(0.26 * f["head"].unitsPerEm), f["hmtx"][g][1])
f.save("NotoEmoji-500.ttf")
```
