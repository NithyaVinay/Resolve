import { describe, expect, it } from 'vitest'
import { BACKUP_FORMAT, parseBackupJson, validateBackupData } from './backup'
import type { DatabaseSnapshot } from './backup'

const emptySnapshot: DatabaseSnapshot = {
  resolutions: [],
  entries: [],
  habits: [],
  checkIns: [],
  reviews: [],
}

const validResolution = {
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
  updatedAt: '2026-01-01T00:00:00.000Z',
}

describe('backup validation engine', () => {
  it('rejects malformed JSON and unsupported backup versions', () => {
    expect(parseBackupJson('{bad').error?.code).toBe('invalid-json')

    const wrongFormat = validateBackupData({ format: 'other', version: 1, resolutions: [], entries: [], habits: [], checkIns: [], reviews: [] })
    expect(wrongFormat.valid).toBe(false)
    expect(wrongFormat.fatalErrors[0]?.code).toBe('unsupported-format')

    const wrongVersion = validateBackupData({ format: BACKUP_FORMAT, version: 99, resolutions: [], entries: [], habits: [], checkIns: [], reviews: [] })
    expect(wrongVersion.valid).toBe(false)
    expect(wrongVersion.fatalErrors[0]?.code).toBe('unsupported-version')
  })

  it('flags invalid field constraints, duplicate IDs, and compound check-in duplicates', () => {
    const result = validateBackupData(
      {
        format: BACKUP_FORMAT,
        version: 1,
        resolutions: [
          validResolution,
          { ...validResolution },
          { ...validResolution, id: 'res-bad-target', target: -5 },
        ],
        entries: [
          { id: 'e-bad-parent', resolutionId: 'missing-res', value: 2, date: '2026-02-01', note: '', createdAt: '', updatedAt: '' },
          { id: 'e-bad-val', resolutionId: 'res-1', value: 0, date: '2026-02-01', note: '', createdAt: '', updatedAt: '' },
        ],
        habits: [
          { id: 'h-1', title: 'Read', description: '', resolutionId: 'res-1', archived: false, createdAt: '', updatedAt: '' },
        ],
        checkIns: [
          { id: 'c-1', habitId: 'h-1', date: '2026-02-01', createdAt: '' },
          { id: 'c-2', habitId: 'h-1', date: '2026-02-01', createdAt: '' },
        ],
        reviews: [
          { id: 'rev-1', date: '2026-02-01', rating: 7, reflection: '', nextStep: '', createdAt: '', updatedAt: '' },
        ],
      },
      emptySnapshot,
    )

    expect(result.valid).toBe(true)
    expect(result.collections.resolutions).toHaveLength(1)
    expect(result.collections.entries).toHaveLength(0)
    expect(result.collections.checkIns).toHaveLength(1)
    expect(result.collections.reviews).toHaveLength(0)
    expect(result.recordIssues.map(issue => issue.code)).toEqual([
      'duplicate-id',
      'invalid-target',
      'missing-parent',
      'invalid-value',
      'duplicate-logical-key',
      'invalid-rating',
    ])
  })

  it('accepts child records referencing existing parents in local snapshot', () => {
    const snapshot: DatabaseSnapshot = {
      ...emptySnapshot,
      resolutions: [validResolution],
    }
    const result = validateBackupData(
      {
        format: BACKUP_FORMAT,
        version: 1,
        resolutions: [],
        entries: [{ id: 'e-1', resolutionId: 'res-1', value: 1, date: '2026-02-01', note: 'Chapter 1', createdAt: '', updatedAt: '' }],
        habits: [],
        checkIns: [],
        reviews: [],
      },
      snapshot,
    )
    expect(result.valid).toBe(true)
    expect(result.recordIssues).toHaveLength(0)
    expect(result.collections.entries).toHaveLength(1)
  })
})
