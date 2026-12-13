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
] as const
