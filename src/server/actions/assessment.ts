'use server'

import type { AssessmentEvent } from '@prisma/client'
import { withSession } from '@/lib/auth/boundary'
import {
  recordCorrection as _recordCorrection,
  recordScore as _recordScore,
  type RecordCorrectionInput,
  type RecordScoreInput,
} from '@/lib/assessment/event'

/**
 * Server-action boundary for recording assessment events.
 *
 * actorId is resolved from the session cookie inside recordScore /
 * recordCorrection — clients never supply it.
 */
async function recordScoreAction(input: RecordScoreInput): Promise<AssessmentEvent> {
  return _recordScore(input)
}

export const recordScore = withSession(recordScoreAction)

async function recordCorrectionAction(input: RecordCorrectionInput): Promise<AssessmentEvent> {
  return _recordCorrection(input)
}

export const recordCorrection = withSession(recordCorrectionAction)
