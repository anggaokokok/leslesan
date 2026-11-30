/** One marketing pricing tier (hardcoded — not read from DB). */
export type PricingTier = {
  id: string
  name: string
  priceLabel: string
  periodLabel: string
  blurb: string
  features: string[]
  highlighted: boolean
}

/**
 * Hardcoded promo pricing for the landing page.
 *
 * Values are illustrative only — billing is not wired yet. Keep in sync
 * with the disclaimer rendered under the pricing section.
 */
export const PRICING_TIERS: readonly PricingTier[] = [
  {
    id: 'free',
    name: 'Free',
    priceLabel: 'Rp0',
    periodLabel: 'selamanya',
    blurb: 'Coba dasar untuk les kecil atau uji coba internal.',
    features: [
      '1 ruang les',
      'Program & kelas dasar',
      'Penilaian append-only',
      'Halaman progres wali murid',
    ],
    highlighted: false,
  },
  {
    id: 'pro',
    name: 'Pro',
    priceLabel: 'Rp99.000',
    periodLabel: '/bln*',
    blurb: 'Untuk les yang rutin jalan tiap pekan.',
    features: [
      'Semua fitur Free',
      'Multi-role coach & parent',
      'Policy engine dry-run + publish',
      'Kenaikan level ber-approval',
      'Status langganan & read-only saat expired',
    ],
    highlighted: true,
  },
  {
    id: 'business',
    name: 'Business',
    priceLabel: 'Rp199.000',
    periodLabel: '/bln*',
    blurb: 'Untuk multi-cabang atau les dengan banyak pelatih.',
    features: [
      'Semua fitur Pro',
      'Prioritas setup program & roster',
      'Dukungan onboarding tenant',
      'Kebutuhan multi-kelas skala besar',
    ],
    highlighted: false,
  },
] as const

/** Mandatory disclaimer under pricing (billing not connected). */
export const PRICING_DISCLAIMER =
  '*Harga contoh untuk keperluan promosi — belum terhubung sistem tagihan.'
