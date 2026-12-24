# Web fonts

Local copies of the Google Fonts that `app/layout.tsx` loads through
`next/font/google`, so a build does not depend on Google. How it works and how
to update them: `google-fonts.cjs`. The fonts for post images are separate, in
`lib/fonts`.

| Files | Family | Version | Copyright | Source | Licence |
|---|---|---|---|---|---|
| `inter-*.woff2` | Inter | 4.001 | 2016 The Inter Project Authors (github.com/rsms/inter) | Google Fonts css2 | SIL OFL 1.1 |
| `inter-tight-*.woff2` | Inter Tight | 3.004 | 2022 The Inter Project Authors (github.com/rsms/inter-tight) | Google Fonts css2 | SIL OFL 1.1 |
| `plus-jakarta-sans-*.woff2` | Plus Jakarta Sans | 2.071 | 2020 The Plus Jakarta Sans Project Authors (github.com/tokotype/PlusJakartaSans) | Google Fonts css2 | SIL OFL 1.1 |

Licence text: https://openfontlicense.org
