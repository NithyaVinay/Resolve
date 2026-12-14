import { describe, expect, it } from 'vitest'
import {
  analyzeReflectionTrends,
  calculateHabitResolutionAlignment,
  calculateHabitStreaks,
  calculateResolutionPace,
  calculateResolutionVelocity,
  calculateWorkspaceVelocity,
  classifyResolutionPace,
  generateAdaptiveCoachRecommendations,
  recentLocalDates,
  shiftLocalDate
} from './analytics'
import type { CheckIn, Habit, ProgressEntry, Resolution, ResolutionReview } from './types'

const checkIn = (habitId: string, date: string): CheckIn => ({
  id: `${habitId}-${date}`,
  habitId,
  date,
  createdAt: `${date}T09:00:00.000Z`
})

const makeResolution = (overrides: Partial<Resolution> = {}): Resolution => ({
  id: 'res-1',
  title: 'Run 100 km',
  description: '',
  category: 'Fitness',
  target: 100,
  unit: 'km',
  startDate: '2026-12-01',
  deadline: '2026-12-10',
  archived: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...overrides
})

const makeEntry = (
  value: number,
  date: string,
  resolutionId = 'res-1',
  id = `${resolutionId}-${value}-${date}`
): ProgressEntry => ({
  id,
  resolutionId,
  value,
  date,
  note: '',
  createdAt: `${date}T10:00:00.000Z`,
  updatedAt: `${date}T10:00:00.000Z`
})

const makeHabit = (overrides: Partial<Habit> = {}): Habit => ({
  id: 'hab-1',
  title: 'Morning run',
  description: '',
  resolutionId: 'res-1',
  archived: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...overrides
})

const makeReview = (overrides: Partial<ResolutionReview> = {}): ResolutionReview => ({
  id: 'rev-1',
  date: '2026-12-08',
  rating: 4,
  reflection: 'Steady effort',
  nextStep: 'Keep going',
  createdAt: '2026-12-08T20:00:00.000Z',
  updatedAt: '2026-12-08T20:00:00.000Z',
  ...overrides
})

function assertAllFinite(value: unknown): void {
  if (typeof value === 'number') {
    expect(Number.isFinite(value)).toBe(true)
    return
  }
  if (Array.isArray(value)) {
    value.forEach(assertAllFinite)
    return
  }
  if (value && typeof value === 'object') {
    Object.values(value).forEach(assertAllFinite)
  }
}

describe('recentLocalDates and shiftLocalDate', () => {
  it('handles month and year boundaries cleanly', () => {
    expect(shiftLocalDate('2026-03-01', -1)).toBe('2026-02-28')
    expect(shiftLocalDate('2027-01-02', -3)).toBe('2026-12-30')
    expect(recentLocalDates(4, '2026-12-02')).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02'
    ])
  })
})

describe('calculateHabitStreaks', () => {
  it('returns zeroes when there are no check-ins', () => {
    expect(calculateHabitStreaks([], 'h1', '2026-12-08')).toEqual({
      currentStreak: 0,
      longestStreak: 0,
      rate7d: 0,
      rate30d: 0,
      checked7d: 0,
      checked30d: 0,
      lastCheckInDate: null
    })
  })

  it('preserves active streak when yesterday is checked in and today is pending', () => {
    const items = [
      checkIn('h1', '2026-12-05'),
      checkIn('h1', '2026-12-06'),
      checkIn('h1', '2026-12-07'),
      checkIn('other', '2026-12-08')
    ]
    const result = calculateHabitStreaks(items, 'h1', '2026-12-08')
    expect(result.currentStreak).toBe(3)
    expect(result.longestStreak).toBe(3)
    expect(result.checked7d).toBe(3)
    expect(result.lastCheckInDate).toBe('2026-12-07')
  })

  it('resets current streak after a missed day while keeping longest streak and deduplicating dates', () => {
    const items = [
      checkIn('h1', '2026-11-28'),
      checkIn('h1', '2026-11-29'),
      checkIn('h1', '2026-11-30'),
      checkIn('h1', '2026-12-01'),
      checkIn('h1', '2026-12-01'),
      checkIn('h1', '2026-12-06'),
      checkIn('h1', '2026-12-08')
    ]
    const result = calculateHabitStreaks(items, 'h1', '2026-12-08')
    expect(result.currentStreak).toBe(1)
    expect(result.longestStreak).toBe(4)
    expect(result.checked7d).toBe(2)
    expect(result.checked30d).toBe(6)
  })

  it('breaks current streak when neither today nor yesterday has a check-in', () => {
    const items = [checkIn('h1', '2026-12-05'), checkIn('h1', '2026-12-06')]
    const result = calculateHabitStreaks(items, 'h1', '2026-12-08')
    expect(result.currentStreak).toBe(0)
    expect(result.longestStreak).toBe(2)
  })
})

describe('calculateResolutionPace', () => {
  it('detects on-track, ahead, and behind statuses mid-range', () => {
    const res = makeResolution({ startDate: '2026-12-01', deadline: '2026-12-10', target: 100 })

    // 4 elapsed days out of 9 total days -> expectedPercent ≈ 44.44%, so 45 gives deltaPercent ≈ +0.56% ('on-track')
    const onTrack = calculateResolutionPace(res, [makeEntry(45, '2026-12-05')], '2026-12-05')
    expect(onTrack.status).toBe('on-track')
    expect(onTrack.expectedPercent).toBeCloseTo((4 / 9) * 100, 5)

    const ahead = calculateResolutionPace(res, [makeEntry(70, '2026-12-05')], '2026-12-05')
    expect(ahead.status).toBe('ahead')
    expect(ahead.deltaPercent).toBeCloseTo(70 - (4 / 9) * 100, 5)

    const behind = calculateResolutionPace(res, [makeEntry(20, '2026-12-05')], '2026-12-05')
    expect(behind.status).toBe('behind')
    expect(behind.deltaPercent).toBeCloseTo(20 - (4 / 9) * 100, 5)
  })

  it('handles completed, not-started, and overdue resolutions', () => {
    const res = makeResolution({ startDate: '2026-12-01', deadline: '2026-12-10', target: 50 })

    expect(calculateResolutionPace(res, [makeEntry(55, '2026-12-04')], '2026-12-04').status).toBe(
      'completed'
    )
    expect(calculateResolutionPace(res, [], '2026-11-28').status).toBe('not-started')

    const overdue = calculateResolutionPace(res, [makeEntry(25, '2026-12-05')], '2026-12-12')
    expect(overdue.status).toBe('overdue')
    expect(overdue.daysRemaining).toBe(0)
  })
})

describe('calculateResolutionVelocity & calculateWorkspaceVelocity', () => {
  it('computes 7d and 30d totals, rates, active days, and trend direction', () => {
    const today = '2026-12-10'
    const res = makeResolution({ id: 'res-1', target: 100 })
    const entries = [
      makeEntry(14, '2026-12-04', 'res-1', 'e1'),
      makeEntry(7, '2026-12-10', 'res-1', 'e2'),
      makeEntry(3, '2026-11-20', 'res-1', 'e3'),
      makeEntry(50, '2026-10-01', 'res-1', 'e4') // outside 30d
    ]

    const vel = calculateResolutionVelocity(res, entries, today)
    assertAllFinite(vel)
    expect(vel.total7d).toBe(21)
    expect(vel.total30d).toBe(24)
    expect(vel.activeDays7d).toBe(2)
    expect(vel.activeDays30d).toBe(3)
    expect(vel.dailyRate7d).toBeCloseTo(3, 5)
    expect(vel.dailyRate30d).toBeCloseTo(0.8, 5)
    expect(vel.trend).toBe('accelerating')
  })

  it('filters out archived resolutions and habits in workspace velocity and guards empty data', () => {
    const activeRes = makeResolution({ id: 'res-active', archived: false })
    const archivedRes = makeResolution({ id: 'res-archived', archived: true })
    const activeHabit = makeHabit({ id: 'hab-active', resolutionId: 'res-active', archived: false })
    const archivedHabit = makeHabit({
      id: 'hab-archived',
      resolutionId: 'res-active',
      archived: true
    })

    const entries = [
      makeEntry(10, '2026-12-09', 'res-active', 'e1'),
      makeEntry(99, '2026-12-09', 'res-archived', 'e2')
    ]
    const checkIns = [
      checkIn('hab-active', '2026-12-09'),
      checkIn('hab-archived', '2026-12-09')
    ]

    const summary = calculateWorkspaceVelocity(
      [activeRes, archivedRes],
      entries,
      [activeHabit, archivedHabit],
      checkIns,
      '2026-12-10'
    )
    assertAllFinite(summary)
    expect(summary.activeResolutionCount).toBe(1)
    expect(summary.activeHabitCount).toBe(1)
    expect(summary.totalProgress7d).toBe(10)

    const emptySummary = calculateWorkspaceVelocity([], [], [], [], '2026-12-10')
    assertAllFinite(emptySummary)
    expect(emptySummary.activeResolutionCount).toBe(0)
    expect(emptySummary
