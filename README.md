# lilмекс

A one-screen profile for [kryptix.fun](https://kryptix.fun). React, strict TypeScript, Vite, Tailwind CSS v4 and WebGL 2.

## Local development

Use Node 24 and run `npm ci`, then `npm run dev`. Run `npm run build` to type-check and build `dist/`. Use `npm run preview` to serve that build.

## Editing

- [src/config.ts](src/config.ts) holds the social URLs, the `films` array (append entries here to add more tape clips with no component edits), and the `projects` array driving the Work index (`public/media/work/*.webp` previews with adaptive `landscape` / `portrait` framing).
- [src/Identity.tsx](src/Identity.tsx) draws the wordmark. In its 120-unit view box the Latin letters start at 0, the Cyrillic letters start at 32, and every letter ends at 120.
- [src/WorkIndex.tsx](src/WorkIndex.tsx) renders the single-screen monochrome project index; hovering or focusing a project exposes its preview inside the same WebGL ink-emulsion canvas.
- [src/grain.vert](src/grain.vert) projects the particle field and morphs grains smoothly into volumetric ink targets built by [src/targets.ts](src/targets.ts) (album cover echo and Telegram, GitHub, and Discord marks). Drag to bend the surface. Music moves the grains between four surfaces using the phrase cues in [src/score.ts](src/score.ts) and six audio features sampled at 50 Hz. To regenerate `src/score.bin`, run `python scripts/score.py` with NumPy and FFmpeg installed. The checked-in score, beat grid, cue times and waveform belong to this recording.
- [public/media](public/media) holds the music (with embedded cover art), extracted `cover.webp`, tape reels, silent previews, seek strips, stills, and monochrome project previews under `public/media/work/`. Open Tape to turn the field into a looping monochrome print (`0831 → 0829 → 0831`), scrub smoothly on the contact strip, switch reels with arrows or swipe, and press Escape or Close tape to return (background music smoothly fades back in if it was playing).
- With reduced motion enabled or WebGL 2 unavailable, the profile stays still and the film plays inline in the same space.

## Publishing

Push to `main` to update both GitHub Pages sites from the same commit.

- [supeston.github.io/bio/](https://supeston.github.io/bio/) uses the [project workflow](.github/workflows/deploy.yml) with the Vite base `/bio/`. It excludes `CNAME` from the published files. Leave the custom domain field empty in this repository.
- [kryptix.fun](https://kryptix.fun) uses the default Vite base `/` and [public/CNAME](public/CNAME). The workflow pins the source commit in [supeston/bio-domain](https://github.com/supeston/bio-domain), which builds and deploys that revision independently. The Actions secret `BIO_DOMAIN_DEPLOY_KEY` holds the private half of a deploy key scoped to that repository.

To preview the project path, run `npm run build -- --base=/bio/` followed by `npm run preview -- --base=/bio/`.

Manrope and IBM Plex Mono are bundled with their SIL Open Font License notices in [public/fonts](public/fonts). Brand marks come from Simple Icons. Media rights remain with their respective owners.
