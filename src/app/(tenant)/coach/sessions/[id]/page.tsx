import { withSession } from '@/lib/auth/boundary'
import { getDefaultScores, recordScore, type ScoreItem } from '@/lib/assessment/event'
import { db } from '@/lib/db'
import { requireTenant } from '@/lib/tenant/context'
import { getSessionDetail, getSessionRoster } from '@/server/actions/session'
import { approvePromotion, evaluatePromotion } from '@/server/actions/promotion'
import { logout } from '@/server/actions/auth'
import { revalidatePath } from 'next/cache'
import { randomUUID } from 'node:crypto'

/** Promotion candidate precomputed for the coach approve section. */
type PromotionCandidate = {
  studentId: string
  studentName: string
  fromLevelId: string
  toLevelId: string
  fromLevelName: string
  toLevelName: string
  eligible: boolean
}

/**
 * Coach scoring screen for one class session.
 *
 * Roster comes from Enrollment (Task 7). Defaults fold SCORE + CORRECTION.
 * OWNER is rejected by requireTenant. recordScore stamps actorId from the
 * session cookie inside the action boundary. A promotion section lists
 * roster students whose next level is eligible (evaluatePromotion) with an
 * Approve button that calls approvePromotion.
 */
export default withSession(async function CoachSessionPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id: sessionId } = await params
  await requireTenant()

  async function saveScoresAction(formData: FormData): Promise<void> {
    'use server'
    const studentId = String(formData.get('studentId') ?? '')
    const noteRaw = String(formData.get('note') ?? '').trim()
    const clientKey = String(formData.get('clientKey') ?? '')
    const itemIds = String(formData.get('itemIds') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)

    const items: ScoreItem[] = itemIds.map((checklistItemId) => ({
      checklistItemId,
      value: Number(formData.get(`value_${checklistItemId}`) ?? 0),
    }))

    await recordScore({
      sessionId,
      studentId,
      items,
      note: noteRaw.length > 0 ? noteRaw : undefined,
      clientKey: clientKey.length > 0 ? clientKey : undefined,
    })
    // Re-render so defaults (getDefaultScores) reflect the just-saved SCORE.
    revalidatePath(`/coach/sessions/${sessionId}`)
  }

  async function approveAction(formData: FormData): Promise<void> {
    'use server'
    const studentId = String(formData.get('studentId') ?? '')
    const fromLevelId = String(formData.get('fromLevelId') ?? '')
    const toLevelId = String(formData.get('toLevelId') ?? '')
    const clientKey = String(formData.get('clientKey') ?? '')
    if (studentId && fromLevelId && toLevelId && clientKey) {
      await approvePromotion({ studentId, fromLevelId, toLevelId, clientKey })
      revalidatePath(`/coach/sessions/${sessionId}`)
    }
  }

  async function logoutAction(): Promise<void> {
    'use server'
    await logout()
  }

  const detail = await getSessionDetail(sessionId)
  const roster = await getSessionRoster(sessionId)

  const checklistItems = await db.checklistItem.findMany({
    where: { programId: detail.program.id },
    orderBy: [{ level: { order: 'asc' } }, { order: 'asc' }],
  })
  const itemIds = checklistItems.map((item) => item.id)

  // Preload defaults per student so the coach only changes what differs.
  const defaultsByStudent = new Map<string, Record<string, number>>()
  // Promotion candidates: next level of the program's ladder + eligibility.
  const promotionCandidates: PromotionCandidate[] = []

  await Promise.all(
    roster.map(async (student) => {
      const defaults = await getDefaultScores(student.id, itemIds)
      defaultsByStudent.set(student.id, defaults)

      const progress = await db.levelProgress.findUnique({
        where: { studentId: student.id },
      })
      const levels = await db.level.findMany({
        where: { programId: detail.program.id },
        orderBy: { order: 'asc' },
      })
      const currentLevel =
        (progress !== null ? levels.find((l) => l.id === progress.currentLevelId) : undefined) ??
        levels[0]
      if (currentLevel === undefined) {
        return
      }
      const nextLevel = levels.find((l) => l.order === currentLevel.order + 1)
      if (nextLevel === undefined) {
        return
      }

      const evaluation = await evaluatePromotion({
        studentId: student.id,
        toLevelId: nextLevel.id,
      })
      promotionCandidates.push({
        studentId: student.id,
        studentName: student.name,
        fromLevelId: currentLevel.id,
        toLevelId: nextLevel.id,
        fromLevelName: currentLevel.name,
        toLevelName: nextLevel.name,
        eligible: evaluation.eligible,
      })
    }),
  )

  return (
    <main className="mx-auto max-w-3xl p-6">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Penilaian Sesi</h1>
          <p className="text-sm text-gray-600">
            {detail.kelas.name} · {detail.program.name} ·{' '}
            {detail.session.heldAt.toLocaleString('id-ID')}
          </p>
        </div>
        <form action={logoutAction}>
          <button type="submit" className="rounded border px-3 py-1 text-sm">
            Keluar
          </button>
        </form>
      </div>

      {promotionCandidates.length > 0 && (
        <section className="mb-6 rounded border bg-white p-4 shadow-sm">
          <h2 className="mb-2 text-lg font-semibold">Kenaikan level</h2>
          <p className="mb-3 text-sm text-gray-600">
            Murid dengan bukti terpenuhi — keputusan akhir di tangan pelatih.
          </p>
          <ul className="flex flex-col gap-3">
            {promotionCandidates.map((c) => (
              <li
                key={c.studentId}
                className="flex flex-wrap items-center justify-between gap-2 rounded border p-3"
              >
                <div className="text-sm">
                  <span className="font-semibold">{c.studentName}</span>{' '}
                  <span className="text-gray-600">
                    {c.fromLevelName} → {c.toLevelName}
                  </span>
                  {!c.eligible && (
                    <span className="ml-2 rounded bg-yellow-100 px-2 py-0.5 text-xs text-yellow-800">
                      Bukti belum cukup
                    </span>
                  )}
                </div>
                {c.eligible && (
                  <form action={approveAction}>
                    <input type="hidden" name="studentId" value={c.studentId} />
                    <input type="hidden" name="fromLevelId" value={c.fromLevelId} />
                    <input type="hidden" name="toLevelId" value={c.toLevelId} />
                    <input
                      type="hidden"
                      name="clientKey"
                      value={`promote-${sessionId}-${c.studentId}-${randomUUID()}`}
                    />
                    <button
                      type="submit"
                      className="rounded bg-green-600 px-3 py-1 text-sm text-white"
                    >
                      Setujui promosi
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {roster.length === 0 && (
        <p className="rounded border border-yellow-300 bg-yellow-50 p-4 text-sm">
          Belum ada murid terdaftar di kelas ini.
        </p>
      )}

      {roster.map((student) => {
        const defaults = defaultsByStudent.get(student.id) ?? {}
        // One idempotency key per student form render — resubmit of the same
        // page load will not double-insert; a fresh page load gets a new key.
        const clientKey = `score-${sessionId}-${student.id}-${randomUUID()}`
        return (
          <section
            key={student.id}
            className="mb-6 rounded border bg-white p-4 shadow-sm"
          >
            <h2 className="mb-3 text-lg font-semibold">{student.name}</h2>
            <form action={saveScoresAction} className="flex flex-col gap-3">
              <input type="hidden" name="studentId" value={student.id} />
              <input type="hidden" name="clientKey" value={clientKey} />
              <input type="hidden" name="itemIds" value={itemIds.join(',')} />

              <ul className="flex flex-col gap-2">
                {checklistItems.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3">
                    <label htmlFor={`${student.id}-${item.id}`} className="text-sm">
                      {item.name}
                    </label>
                    <input
                      id={`${student.id}-${item.id}`}
                      name={`value_${item.id}`}
                      type="number"
                      min={0}
                      max={100}
                      defaultValue={defaults[item.id] ?? 0}
                      className="w-24 rounded border px-2 py-1 text-right"
                    />
                  </li>
                ))}
              </ul>

              <label className="flex flex-col gap-1 text-sm">
                Catatan (opsional)
                <input
                  name="note"
                  type="text"
                  maxLength={500}
                  placeholder="Mis. perlu latihan kickboard"
                  className="rounded border px-2 py-1"
                />
              </label>

              <button
                type="submit"
                className="self-start rounded bg-blue-600 px-4 py-2 text-white"
              >
                Simpan penilaian
              </button>
            </form>
          </section>
        )
      })}
    </main>
  )
})
