# lilмекс

A one-screen profile for [kryptix.fun](https://kryptix.fun). React, strict TypeScript, Vite, Tailwind CSS v4 and WebGL 2.

## Local development

Use Node 24 and run `npm ci`, then `npm run dev`. Run `npm run build` to type-check and build `dist/`. Use `npm run preview` to serve that build.

## Editing

- [src/config.ts](src/config.ts) holds the three social URLs.
- [src/Identity.tsx](src/Identity.tsx) draws the wordmark. In its 120-unit view box the Latin letters start at 0, the Cyrillic letters start at 32, and every letter ends at 120.
- [src/grain.vert](src/grain.vert) projects the particle field. A drag bends the surface, and the music changes its radius. Motion respects the system preference and can be paused manually. Devices without WebGL 2 get a still of the same field.
- [public/media](public/media) holds the film, its poster, the music and the field still. The waveform in [src/Player.tsx](src/Player.tsx) and the 25 Hz bass envelope in `src/pulse.bin` belong to this recording.

## Publishing

Push to `main` to update both GitHub Pages sites from the same commit.

- [supeston.github.io/bio/](https://supeston.github.io/bio/) uses the [project workflow](.github/workflows/deploy.yml) with the Vite base `/bio/`. It excludes `CNAME` from the published files. Leave the custom domain field empty in this repository.
- [kryptix.fun](https://kryptix.fun) uses the default Vite base `/` and [public/CNAME](public/CNAME). The workflow pins the source commit in [supeston/bio-domain](https://github.com/supeston/bio-domain), which builds and deploys that revision independently. The Actions secret `BIO_DOMAIN_DEPLOY_KEY` holds the private half of a deploy key scoped to that repository.

To preview the project path, run `npm run build -- --base=/bio/` followed by `npm run preview -- --base=/bio/`.

Manrope and IBM Plex Mono are bundled with their SIL Open Font License notices in [public/fonts](public/fonts). Brand marks come from Simple Icons. Media rights remain with their respective owners.
