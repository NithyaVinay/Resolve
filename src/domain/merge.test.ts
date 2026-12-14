import { describe, expect, it } from 'vitest'
import { BACKUP_FORMAT, validateBackupData, type DatabaseSnapshot } from './backup'
import { buildMergePlan } from './merge'

const baseSnapshot: DatabaseSnapshot = {
  resolutions: [
    {
      id: 'res-1',
      title: 'Read 12 books',
      description: '',
      category: 'Learning',
      target: 12,
      unit: 'books',
      startDate: '2026-01-01',
      deadline: '2026-12-31',
      archived: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-06-01T10:00:00.000Z',
    },
  ],
  entries: [],
  habits: [
    {
      id: 'h-1',
      title: 'Stretch',
      description: '',
      archived: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-06-01T10:00:00.000Z',
    },
  ],
  checkIns: [
    { id: 'c-local', habitId: 'h-1', date: '2026-12-01', createdAt: '2026-12-01T08:00:00.000Z' },
  ],
  reviews: [],
}

describe('deterministic merge planner', () => {
  it('produces identical merge plans regardless of input record ordering', () => {
    const payloadA = {
      format: BACKUP_FORMAT,
      version: 1,
      resolutions: [
        { ...baseSnapshot.resolutions[0], id: 'res-b', title: 'Run' },
        { ...baseSnapshot.resolutions[0], id: 'res-a', title: 'Swim' },
      ],
      entries: [
        { id: 'e-2', resolutionId: 'res-b', value: 2, date: '2026-12-02', note: '', createdAt: '', updatedAt: '' },
        { id: 'e-1', resolutionId: 'res-a', value: 1, date: '2026-12-01', note: '', createdAt: '', updatedAt: '' },
      ],
      habits: [],
      checkIns: [],
      reviews: [],
    }
    const payloadB = {
      ...payloadA,
      resolutions: [...payloadA.resolutions].reverse(),
      entries: [...payloadA.entries].reverse(),
    }

    const planA = buildMergePlan(validateBackupData(payloadA, baseSnapshot), baseSnapshot, 'keep-newest')
    const planB = buildMergePlan(validateBackupData(payloadB, baseSnapshot), baseSnapshot, 'keep-newest')

    expect(planA.records.map(r => r.key)).toEqual(planB.records.map(r => r.key))
    expect(planA.summary).toEqual(planB.summary)
    expect(planA.summary.newCount).toBe(2)
    expect(planA.summary.dependentCount).toBe(2)
  })

  it('resolves timestamp conflicts and compound check-in key conflicts accurately', () => {
    const payload = {
      format: BACKUP_FORMAT,
      version: 1,
      resolutions: [
        {
          ...baseSnapshot.resolutions[0],
          title: 'Read 24 books',
          updatedAt: '2026-07-01T10:00:00.000Z',
        },
      ],
      entries: [],
      habits: [
        {
          ...baseSnapshot.habits[0],
          title: 'Stretch longer',
          updatedAt: '2026-05-01T10:00:00.000Z',
        },
      ],
      checkIns: [
        { id: 'c-imported-different-id', habitId: 'h-1', date: '2026-12-01', createdAt: '2026-12-01T12:00:00.000Z' },
      ],
      reviews: [],
    }

    const plan = buildMergePlan(validateBackupData(payload, baseSnapshot), baseSnapshot, 'keep-newest')
    expect(plan.summary.conflictingCount).toBe(3)

    const resConflict = plan.conflicts.find(c => c.entityType === 'resolution')
    const habitConflict = plan.conflicts.find(c => c.entityType === 'habit')
    const checkInConflict = plan.conflicts.find(c => c.entityType === 'checkIn')

    expect(resConflict?.recommendedDecision).toBe('use-imported')
    expect(habitConflict?.recommendedDecision).toBe('keep-local')
    expect(checkInConflict?.reason).toBe('compound-key')
    expect(checkInConflict?.recommendedDecision).toBe('use-imported')
  })

  it('classifies identical records and safely falls back when timestamps are missing', () => {
    const payload = {
      format: BACKUP_FORMAT,
      version: 1,
      resolutions: [{ ...baseSnapshot.resolutions[0] }],
      entries: [],
      habits: [{ ...baseSnapshot.habits[0], title: 'Different title', updatedAt: '' }],
      checkIns: [],
      reviews: [],
    }

    const plan = buildMergePlan(validateBackupData(payload, baseSnapshot), baseSnapshot, 'keep-newest')
    expect(plan.summary.identicalCount).toBe(1)
    expect(plan.conflicts[0]?.recommendedDecision).toBe('keep-local')
  })
})
