import { withSession } from '@/lib/auth/boundary'
import {
  getDefaultScores,
  getLatestScorePerStudent,
  recordScore,
  type ScoreItem,
} from '@/lib/assessment/event'
import { db } from '@/lib/db'
import { requireTenant } from '@/lib/tenant/context'
import { getSessionDetail, getSessionRoster } from '@/server/actions/session'
import { approvePromotion, evaluatePromotion } from '@/server/actions/promotion'
import { logout } from '@/server/actions/auth'
import { recordCorrection, recordExam, recordPoints } from '@/server/actions/assessment'
import { getActivePolicyDocument } from '@/lib/policy/publish'
import HashRedirect from '@/components/HashRedirect'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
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
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ nextStudent?: string }>
}) {
  const { id: sessionId } = await params
  const { nextStudent } = await searchParams
  const { tenantId } = await requireTenant()
  // Read-only: the active policy decides which mechanism form is shown.
  const policy = await getActivePolicyDocument(tenantId)

  async function saveScoresAction(formData: FormData): Promise<void> {
    'use server'
    const studentId = String(formData.get('studentId') ?? '')
    const nextStudentId = String(formData.get('nextStudentId') ?? '')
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
    // redirect throws — intentionally outside any try/catch.
    if (nextStudentId.length > 0) {
      // Next's server-action router drops the #fragment, so also carry the
      // target in a query param that HashRedirect re-applies on the client.
      redirect(
        `/coach/sessions/${sessionId}?nextStudent=${nextStudentId}#student-${nextStudentId}`,
      )
    }
    redirect('/coach/sessions')
  }

  async function saveExamAction(formData: FormData): Promise<void> {
    'use server'
    const studentId = String(formData.get('studentId') ?? '')
    const clientKey = String(formData.get('examClientKey') ?? '')
    await recordExam({
      sessionId,
      studentId,
      score: Number(formData.get('examScore') ?? 0),
      clientKey: clientKey.length > 0 ? clientKey : undefined,
    })
    revalidatePath(`/coach/sessions/${sessionId}`)
  }

  async function savePointsAction(formData: FormData): Promise<void> {
    'use server'
    const studentId = String(formData.get('studentId') ?? '')
    const clientKey = String(formData.get('pointsClientKey') ?? '')
    await recordPoints({
      sessionId,
      studentId,
      points: Number(formData.get('pointsValue') ?? 0),
      clientKey: clientKey.length > 0 ? clientKey : undefined,
    })
    revalidatePath(`/coach/sessions/${sessionId}`)
  }

  async function correctionAction(formData: FormData): Promise<void> {
    'use server'
    const eventId = String(formData.get('eventId') ?? '')
    const noteRaw = String(formData.get('corrNote') ?? '').trim()
    // Server actions are compiled standalone: page locals must travel through
    // the form rather than being captured in this closure.
    const itemIds = String(formData.get('itemIds') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
    // corr_value_* never collides with the main form's value_* fields.
    const items: ScoreItem[] = itemIds.map((checklistItemId) => ({
      checklistItemId,
      value: Number(formData.get(`corr_value_${checklistItemId}`) ?? 0),
    }))
    await recordCorrection({
      eventId,
      items,
      note: noteRaw.length > 0 ? noteRaw : undefined,
      clientKey: randomUUID(),
    })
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
  // Only MANUAL renders corrections: the evaluator folds corrections into
  // checklist scores but not into EXAM/POINTS decisions yet.
  const latestScores = await getLatestScorePerStudent(
    sessionId,
    roster.map((student) => student.id),
  )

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
      <HashRedirect target={nextStudent ? `student-${nextStudent}` : ''} />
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

      {roster.map((student, index) => {
        const defaults = defaultsByStudent.get(student.id) ?? {}
        const originalScore = latestScores.get(student.id)
        const nextStudentId = roster[index + 1]?.id ?? ''
        // One idempotency key per student form render — resubmit of the same
        // page load will not double-insert; a fresh page load gets a new key.
        const clientKey = `score-${sessionId}-${student.id}-${randomUUID()}`
        return (
          <section
            key={student.id}
            id={`student-${student.id}`}
            className="mb-6 rounded border bg-white p-4 shadow-sm"
          >
            <h2 className="mb-3 text-lg font-semibold">{student.name}</h2>
            <form action={saveScoresAction} className="flex flex-col gap-3">
              <input type="hidden" name="studentId" value={student.id} />
              <input type="hidden" name="nextStudentId" value={nextStudentId} />
              <input type="hidden" name="clientKey" value={clientKey} />
              <input type="hidden" name="itemIds" value={itemIds.join(',')} />

              <ul className="flex flex-col gap-2">
                {checklistItems.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3">
                    <label htmlFor={`${student.id}-${item.id}`} className="text-sm">
                      {item.name}
                    </label>
                    <input
                      // Remount when the effective default changes (e.g. after
                      // a correction): React keeps an uncontrolled input's
                      // typed DOM value even when defaultValue changes.
                      key={`${student.id}-${item.id}-${defaults[item.id] ?? 0}`}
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
                {nextStudentId.length > 0 ? 'Simpan & lanjut' : 'Simpan penilaian'}
              </button>
            </form>

            {/* Checklist tetap tampil untuk semua mekanisme sebagai bukti pendukung. */}
            {policy.mechanism === 'EXAM' && (
              <form
                action={saveExamAction}
                className="mt-3 flex flex-wrap items-end gap-2 border-t pt-3"
              >
                <input type="hidden" name="studentId" value={student.id} />
                <input
                  type="hidden"
                  name="examClientKey"
                  value={`exam-${sessionId}-${student.id}-${randomUUID()}`}
                />
                <label className="flex flex-col gap-1 text-sm">
                  Skor ujian
                  <input
                    name="examScore"
                    type="number"
                    min={0}
                    step={1}
                    defaultValue={0}
                    className="w-24 rounded border px-2 py-1"
                  />
                </label>
                <button
                  type="submit"
                  className="rounded bg-indigo-600 px-3 py-2 text-white"
                >
                  Simpan ujian
                </button>
              </form>
            )}

            {policy.mechanism === 'POINTS' && (
              <form
                action={savePointsAction}
                className="mt-3 flex flex-wrap items-end gap-2 border-t pt-3"
              >
                <input type="hidden" name="studentId" value={student.id} />
                <input
                  type="hidden"
                  name="pointsClientKey"
                  value={`points-${sessionId}-${student.id}-${randomUUID()}`}
                />
                <label className="flex flex-col gap-1 text-sm">
                  Poin
                  <input
                    name="pointsValue"
                    type="number"
                    min={0}
                    step={1}
                    defaultValue={0}
                    className="w-24 rounded border px-2 py-1"
                  />
                </label>
                <button
                  type="submit"
                  className="rounded bg-indigo-600 px-3 py-2 text-white"
                >
                  Simpan poin
                </button>
              </form>
            )}

            {policy.mechanism === 'MANUAL' && originalScore !== undefined && (
              <details className="mt-3 border-t pt-3">
                <summary className="cursor-pointer text-sm font-medium">
                  Koreksi penilaian
                </summary>
                <form action={correctionAction} className="mt-3 flex flex-col gap-3">
                  <input type="hidden" name="eventId" value={originalScore.id} />
                  <input type="hidden" name="itemIds" value={itemIds.join(',')} />
                  <ul className="flex flex-col gap-2">
                    {checklistItems.map((item) => (
                      <li key={item.id} className="flex items-center justify-between gap-3">
                        <label
                          htmlFor={`corr-${student.id}-${item.id}`}
                          className="text-sm"
                        >
                          Koreksi {item.name}
                        </label>
                        <input
                          key={`corr-${student.id}-${item.id}-${defaults[item.id] ?? 0}`}
                          id={`corr-${student.id}-${item.id}`}
                          name={`corr_value_${item.id}`}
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
                    Catatan koreksi (opsional)
                    <input
                      name="corrNote"
                      type="text"
                      maxLength={500}
                      className="rounded border px-2 py-1"
                    />
                  </label>
                  <button
                    type="submit"
                    className="self-start rounded bg-amber-600 px-3 py-2 text-white"
                  >
                    Simpan koreksi
                  </button>
                </form>
              </details>
            )}
          </section>
        )
      })}
    </main>
  )
})
