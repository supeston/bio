export const soundtrack = {
  title: 'COLD AIR HARDTEKK',
  version: 'Slowed',
  duration: 69.24,
  src: 'media/cold-air.mp3',
  cover: 'media/cold-air.jpg',
  levels: [5,5,6,6,6,15,20,20,19,21,20,26,26,24,24,26,24,27,26,23,26,25,25,28,28,27,28,28,20,17,16,17,17,22,26,26,23,26,25,24,26,26,24,26,24,27,28,30,29,28,24,4],
} as const

export const profiles = {
  Telegram: 'https://t.me/proxur',
  GitHub: 'https://github.com/supeston',
  Discord: 'https://discord.com/users/1180143966994300948',
} as const

export interface Film {
  readonly id: string
  readonly title: string
  readonly description: string
  readonly duration: number
  readonly src: string
  readonly poster: string
  readonly preview: string
  readonly strip: string
  readonly stripCompact: string
}

export const antigravity = {
  id: 'antigravity',
  description: 'Built in Antigravity',
  duration: 30.31,
  src: 'media/antigravity.mp4',
  poster: 'media/antigravity.webp',
} as const

export const films: readonly Film[] = [
  {
    id: '0831',
    title: '0831',
    description: '0831 — scooter by the water',
    duration: 21.08,
    src: 'media/0831.mp4',
    poster: 'media/0831.webp',
    preview: 'media/preview.mp4',
    strip: 'media/strip.webp',
    stripCompact: 'media/strip-compact.webp',
  },
  {
    id: '0829',
    title: '0829',
    description: '0829 — sunset ride by the water',
    duration: 19.34,
    src: 'media/0829.mp4',
    poster: 'media/0829.webp',
    preview: 'media/0829-preview.mp4',
    strip: 'media/0829-strip.webp',
    stripCompact: 'media/0829-strip-compact.webp',
  },
  {
    id: '0811',
    title: '0811',
    description: '0811 — scooters and pitbike',
    duration: 20.43,
    src: 'media/0811.mp4',
    poster: 'media/0811.webp',
    preview: 'media/0811-preview.mp4',
    strip: 'media/0811-strip.webp',
    stripCompact: 'media/0811-strip-compact.webp',
  },
] as const

export type WorkOrientation = 'landscape' | 'portrait'

export interface WorkProject {
  readonly id: string
  readonly title: string
  readonly category: string
  readonly url: string
  readonly repo?: string
  /** Relative path under public/ (e.g. 'media/work/nfcloner.webp'). Swap the file in place to update the ink preview. */
  readonly preview: string
  readonly orientation: WorkOrientation
  readonly width: number
  readonly height: number
}

export const projects: readonly WorkProject[] = [
  {
    id: 'poolrooms',
    title: 'PoolRooms',
    category: 'WebGL',
    url: 'https://supeston.github.io/PoolRooms/',
    repo: 'https://github.com/supeston/PoolRooms',
    preview: 'media/work/poolrooms.webp',
    orientation: 'landscape',
    width: 960,
    height: 600,
  },
  {
    id: 'deepcli',
    title: 'DeepCLI',
    category: 'CLI / Web',
    url: 'https://supeston.github.io/DeepCLI/',
    repo: 'https://github.com/supeston/DeepCLI',
    preview: 'media/work/deepcli.webp',
    orientation: 'landscape',
    width: 960,
    height: 600,
  },
  {
    id: 'raidersclub',
    title: 'raidersclub.ru',
    category: 'Web',
    url: 'https://raidersclub.ru',
    preview: 'media/work/raidersclub.webp',
    orientation: 'landscape',
    width: 960,
    height: 600,
  },
  {
    id: 'smokers16',
    title: 'smokers16.ru',
    category: 'Web',
    url: 'https://smokers16.ru',
    preview: 'media/work/smokers16.webp',
    orientation: 'landscape',
    width: 960,
    height: 600,
  },
  {
    id: 'dantelelabyga',
    title: 'dantelelabyga.ru',
    category: 'Web',
    url: 'https://dantelelabyga.ru',
    preview: 'media/work/dantelelabyga.webp',
    orientation: 'landscape',
    width: 960,
    height: 600,
  },
  {
    id: 'nfcloner',
    title: 'NFCloner',
    category: 'Android',
    url: 'https://github.com/supeston/NFCloner',
    preview: 'media/work/nfcloner.webp',
    orientation: 'portrait',
    width: 540,
    height: 1140,
  },
  {
    id: 'irblaster',
    title: 'IRBlaster',
    category: 'Android',
    url: 'https://github.com/supeston/IRBlaster',
    preview: 'media/work/irblaster.webp',
    orientation: 'portrait',
    width: 540,
    height: 1140,
  },
] as const
