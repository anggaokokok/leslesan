import { describe, expect, it } from 'vitest'
import { policySchema, type PolicyDocument } from '@/lib/policy/schema'

describe('policySchema', () => {
  it('menolak node type yang tidak dikenal', () => {
    expect(() =>
      policySchema.parse({
        mechanism: 'POINTS',
        rule: { type: 'javascript', code: 'return true' },
        predicates: [],
      }),
    ).toThrow()
  })

  it('menolak policy tanpa approver di akhir', () => {
    const doc = {
      mechanism: 'POINTS',
      rule: { type: 'sum', source: 'points', min: 60 },
      predicates: [],
    }
    expect(() => policySchema.parse(doc)).toThrow()
  })

  it('menerima ketiga mekanisme', () => {
    for (const mechanism of ['EXAM', 'POINTS', 'MANUAL']) {
      expect(() =>
        policySchema.parse({
          mechanism,
          rule: { type: 'approver', role: 'COACH' },
          predicates: [],
        }),
      ).not.toThrow()
    }
  })

  it('menolak jalur OR tanpa approver COACH di salah satu cabang', () => {
    // Pre-order terakhir global adalah approver, tetapi cabang `sum` tidak
    // punya approver pada jalurnya — harus ditolak (bukan cek pre-order).
    const doc = {
      mechanism: 'POINTS',
      rule: {
        type: 'or',
        nodes: [
          { type: 'sum', source: 'points', min: 30 },
          {
            type: 'and',
            nodes: [
              { type: 'threshold', source: 'checklist_average', min: 7 },
              { type: 'approver', role: 'COACH' },
            ],
          },
        ],
      },
      predicates: [],
    }
    expect(() => policySchema.parse(doc)).toThrow()
  })

  it('menerima and(sum, approver) — approver terminal menutup konjungsi', () => {
    const doc: PolicyDocument = {
      mechanism: 'POINTS',
      rule: {
        type: 'and',
        nodes: [
          { type: 'sum', source: 'points', min: 60 },
          { type: 'approver', role: 'COACH' },
        ],
      },
      predicates: [{ label: 'Baik', min: 7 }],
    }
    expect(() => policySchema.parse(doc)).not.toThrow()
  })

  it('menolak and(approver, sum) — approver harus di posisi terminal', () => {
    const doc = {
      mechanism: 'POINTS',
      rule: {
        type: 'and',
        nodes: [
          { type: 'approver', role: 'COACH' },
          { type: 'sum', source: 'points', min: 60 },
        ],
      },
      predicates: [],
    }
    expect(() => policySchema.parse(doc)).toThrow()
  })
})
