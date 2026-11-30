import { describe, expect, it } from 'vitest'
import { PRICING_DISCLAIMER, PRICING_TIERS } from '@/lib/marketing/pricing'

describe('marketing pricing constants', () => {
  it('menyediakan tiga tier: Free, Pro, Business', () => {
    expect(PRICING_TIERS).toHaveLength(3)
    expect(PRICING_TIERS.map((tier) => tier.id)).toEqual(['free', 'pro', 'business'])
    expect(PRICING_TIERS.map((tier) => tier.name)).toEqual(['Free', 'Pro', 'Business'])
  })

  it('Pro menonjol sebagai Paling Populer', () => {
    const pro = PRICING_TIERS.find((tier) => tier.id === 'pro')
    expect(pro).toBeDefined()
    expect(pro?.highlighted).toBe(true)
    expect(pro?.priceLabel).toBe('Rp99.000')
    expect(PRICING_TIERS.filter((tier) => tier.highlighted)).toHaveLength(1)
  })

  it('memiliki disclaimer tagihan yang wajib', () => {
    expect(PRICING_DISCLAIMER).toMatch(/belum terhubung sistem tagihan/i)
    expect(PRICING_TIERS.every((tier) => tier.priceLabel.length > 0)).toBe(true)
    expect(PRICING_TIERS.every((tier) => tier.features.length > 0)).toBe(true)
  })
})
