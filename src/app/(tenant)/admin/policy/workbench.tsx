'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { PolicyEvidence } from '@/lib/policy/evaluator'
import type { DryRunRow } from '@/lib/policy/publish'
import { dryRunPolicyAction, publishPolicyAction } from '@/server/actions/policy'

type Props = {
  /** Pre-serialized current (or template) policy document. */
  initialDocument: string
}

/**
 * Render one dry-run side as a compact evidence line.
 *
 * Args:
 *   evidence: Leaf evidence entries from evaluatePolicy.
 *
 * Returns:
 *   Human-readable summary, e.g. "points: 10 (min 60) ✗ · approver: menunggu".
 */
function formatEvidence(evidence: PolicyEvidence[]): string {
  if (evidence.length === 0) {
    return 'tanpa bukti (manual)'
  }
  return evidence
    .map((entry) => {
      if (entry.type === 'approver') {
        return 'approver: menunggu'
      }
      const bound = entry.min !== undefined ? ` (min ${String(entry.min)})` : ''
      const mark = entry.passed ? '✓' : '✗'
      return `${entry.source ?? entry.type}: ${String(entry.actual)}${bound} ${mark}`
    })
    .join(' · ')
}

/**
 * Admin workbench: edit the policy JSON, dry-run it, then publish.
 *
 * Client island so the dry-run table can render the action's return value
 * (plain server-action forms discard results). Publish refreshes the
 * server-rendered history table via router.refresh().
 */
export function PolicyWorkbench({ initialDocument }: Props) {
  const [documentJson, setDocumentJson] = useState(initialDocument)
  const [rows, setRows] = useState<DryRunRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const router = useRouter()

  async function handleDryRun(): Promise<void> {
    setPending(true)
    setError(null)
    setMessage(null)
    try {
      setRows(await dryRunPolicyAction({ documentJson }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dry-run gagal. Periksa format JSON.')
      setRows(null)
    } finally {
      setPending(false)
    }
  }

  async function handlePublish(): Promise<void> {
    setPending(true)
    setError(null)
    setMessage(null)
    try {
      const policy = await publishPolicyAction({ documentJson })
      setMessage(`Policy v${policy.version} dipublish (effective ${policy.effectiveFrom.toLocaleString('id-ID')}).`)
      setRows(null)
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Publish gagal. Periksa format JSON.')
    } finally {
      setPending(false)
    }
  }

  const changedCount =
    rows === null ? 0 : rows.filter((row) => row.before.eligible !== row.after.eligible).length

  return (
    <section className="mb-8 rounded border p-4">
      <h2 className="mb-2 text-lg font-semibold">Kandidat policy</h2>
      <p className="mb-2 text-sm text-gray-600">
        JSON tertutup: node hanya threshold | sum | approver | and | or. Setiap jalur harus
        berakhir di approver COACH.
      </p>

      <textarea
        value={documentJson}
        onChange={(event) => setDocumentJson(event.target.value)}
        rows={16}
        spellCheck={false}
        className="mb-3 w-full rounded border p-2 font-mono text-xs"
        aria-label="Dokumen policy JSON"
      />

      <div className="mb-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleDryRun}
          disabled={pending}
          className="rounded border px-3 py-1 text-sm disabled:opacity-60"
        >
          {pending ? 'Memproses…' : 'Dry-run'}
        </button>
        <button
          type="button"
          onClick={handlePublish}
          disabled={pending}
          className="rounded bg-blue-600 px-3 py-1 text-sm text-white disabled:opacity-60"
        >
          Publish versi berikutnya
        </button>
      </div>

      {error !== null && (
        <p role="alert" className="mb-2 rounded bg-red-50 p-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {message !== null && (
        <p role="status" className="mb-2 rounded bg-green-50 p-2 text-sm text-green-700">
          {message}
        </p>
      )}

      {rows !== null && (
        <div>
          <p className="mb-2 text-sm">
            {rows.length} murid ·{' '}
            <span className={changedCount > 0 ? 'font-semibold text-orange-700' : 'text-gray-600'}>
              {changedCount} berubah status
            </span>
          </p>
          {rows.length === 0 ? (
            <p className="rounded border border-dashed p-3 text-sm text-gray-600">
              Belum ada murid pada tenant ini.
            </p>
          ) : (
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b">
                  <th className="py-1 pr-2">Murid</th>
                  <th className="py-1 pr-2">Sebelum</th>
                  <th className="py-1 pr-2">Sesudah</th>
                  <th className="py-1">Rincian bukti (sesudah)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const flipped = row.before.eligible !== row.after.eligible
                  return (
                    <tr key={row.studentId} className="border-b align-top">
                      <td className="py-2 pr-2 font-mono text-xs">{row.studentId}</td>
                      <td className="py-2 pr-2">
                        {row.before.eligible ? 'Lolos' : 'Belum'}
                      </td>
                      <td
                        className={`py-2 pr-2 ${flipped ? 'font-semibold text-orange-700' : ''}`}
                      >
                        {row.after.eligible ? 'Lolos' : 'Belum'}
                      </td>
                      <td className="py-2 text-xs text-gray-700">
                        {formatEvidence(row.after.evidence)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  )
}
