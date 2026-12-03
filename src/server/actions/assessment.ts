'use server'

import type { AssessmentEvent } from '@prisma/client'
import { withSession } from '@/lib/auth/boundary'
import {
  recordCorrection as _recordCorrection,
  recordExam as _recordExam,
  recordPoints as _recordPoints,
  recordScore as _recordScore,
  type RecordCorrectionInput,
  type RecordExamInput,
  type RecordPointsInput,
  type RecordScoreInput,
} from '@/lib/assessment/event'
import {
  parseOrThrow,
  recordExamSchema,
  recordPointsSchema,
} from '@/server/actions/schemas'

/**
 * Server-action boundary for recording assessment events.
 *
 * actorId is resolved from the session cookie inside the lib writers —
 * clients never supply it. Zod validates score-like values here at the
 * boundary; the lib functions stay callable directly from tests.
 */
async function recordScoreAction(input: RecordScoreInput): Promise<AssessmentEvent> {
  return _recordScore(input)
}

export const recordScore = withSession(recordScoreAction)

async function recordCorrectionAction(input: RecordCorrectionInput): Promise<AssessmentEvent> {
  return _recordCorrection(input)
}

export const recordCorrection = withSession(recordCorrectionAction)

/** Validate the EXAM score before delegating to the append-only writer. */
async function recordExamAction(input: RecordExamInput): Promise<AssessmentEvent> {
  const { score } = parseOrThrow(recordExamSchema, { score: input.score })
  return _recordExam({ ...input, score })
}

export const recordExam = withSession(recordExamAction)

/** Validate the POINTS delta before delegating to the append-only writer. */
async function recordPointsAction(input: RecordPointsInput): Promise<AssessmentEvent> {
  const { points } = parseOrThrow(recordPointsSchema, { points: input.points })
  return _recordPoints({ ...input, points })
}

export const recordPoints = withSession(recordPointsAction)
