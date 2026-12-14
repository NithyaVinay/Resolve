import { addDays, differenceInCalendarDays, parseISO } from 'date-fns'
import { isValidDateString, localDateString } from './dates'
import { progressPercent, totalProgress } from './progress'
import type { CheckIn, Habit, ProgressEntry, Resolution, ResolutionReview } from './types'
import { countScheduledDates, isScheduled, previousScheduledDate, type ScheduleVersion } from './recurrence'

export interface HabitStreakSummary {
  currentStreak: number
  longestStreak: number
  rate7d: number
  rate30d: number
  checked7d: number
  checked30d: number
  lastCheckInDate: string | null
}

export type PaceStatus = 'completed' | 'ahead' | 'on-track' | 'behind' | 'overdue' | 'not-started'

export interface ResolutionPace {
  status: PaceStatus
  total: number
  target: number
  remaining: number
  percentComplete: number
  expectedPercent: number
  deltaPercent: number
  daysTotal: number
  daysElapsed: number
  daysRemaining: number
  requiredDailyRate: number
  currentDailyRate: number
  projectedCompletionDate: string | null
}

export function shiftLocalDate(dateStr: string, offsetDays: number): string {
  const start = parseISO(dateStr)
  const shifted = addDays(start, offsetDays)
  return localDateString(shifted)
}

export function recentLocalDates(days: number, today = localDateString()): string[] {
  const safeDays = Math.max(0, Math.floor(days))
  const result: string[] = []
  for (let i = safeDays - 1; i >= 0; i -= 1) {
    result.push(shiftLocalDate(today, -i))
  }
  return result
}

export function calculateHabitStreaks(
  checkIns: readonly Pick<CheckIn, 'habitId' | 'date'>[],
  habitId: string,
  today = localDateString(),
  history?: readonly ScheduleVersion[]
): HabitStreakSummary {
  const safeToday = safeTodayDate(today)
  const uniqueDates = Array.from(
    new Set(
      checkIns
        .filter(
          (item) =>
            item.habitId === habitId &&
            isValidDateString(item.date) &&
            item.date <= safeToday &&
            isScheduled(history, item.date)
        )
        .map((item) => item.date)
    )
  ).sort()

  if (uniqueDates.length === 0) {
    const expected7d = countScheduledDates(history, shiftLocalDate(safeToday, -6), safeToday)
    const expected30d = countScheduledDates(history, shiftLocalDate(safeToday, -29), safeToday)
    return {
      currentStreak: 0,
      longestStreak: 0,
      rate7d: expected7d ? 0 : 0,
      rate30d: expected30d ? 0 : 0,
      checked7d: 0,
      checked30d: 0,
      lastCheckInDate: null
    }
  }

  const dateSet = new Set(uniqueDates)
  const previous = (day: string) => previousScheduledDate(history, shiftLocalDate(day, -1))
  let cursor = previousScheduledDate(history, safeToday)

  // Today's occurrence is not missed until the day ends.
  if (cursor === safeToday && !dateSet.has(safeToday)) {
    cursor = previous(safeToday)
  }

  let currentStreak = 0
  while (cursor && dateSet.has(cursor)) {
    currentStreak += 1
    cursor = previous(cursor)
  }

  let longestStreak = 0
  let run = 0
  for (let i = 0; i < uniqueDates.length; i += 1) {
    run = i > 0 && previous(uniqueDates[i]) === uniqueDates[i - 1] ? run + 1 : 1
    if (run > longestStreak) longestStreak = run
  }

  const start7d = shiftLocalDate(safeToday, -6)
  const start30d = shiftLocalDate(safeToday, -29)
  const checked7d = uniqueDates.filter((day) => day >= start7d).length
  const checked30d = uniqueDates.filter((day) => day >= start30d).length
  const expected7d = countScheduledDates(history, start7d, safeToday)
  const expected30d = countScheduledDates(history, start30d, safeToday)

  return {
    currentStreak,
    longestStreak,
    checked7d,
    checked30d,
    rate7d: expected7d ? Math.round((checked7d / expected7d) * 100) : 0,
    rate30d: expected30d ? Math.round((checked30d / expected30d) * 100) : 0,
    lastCheckInDate: uniqueDates[uniqueDates.length - 1] ?? null
  }
}

export function calculateResolutionPace(
  resolution: Resolution,
  entries: ProgressEntry[],
  today = localDateString()
): ResolutionPace {
  const target = Math.max(0, resolution.target)
  const total = totalProgress(entries, resolution.id)
  const remaining = Math.max(0, target - total)
  const percentComplete = progressPercent(total, target)

  const startValid = isValidDateString(resolution.startDate)
  const endValid = isValidDateString(resolution.deadline)
  const startDate = startValid ? resolution.startDate : today
  const endDate = endValid ? resolution.deadline : today

  const daysTotal = Math.max(1, differenceInCalendarDays(parseISO(endDate), parseISO(startDate)))
  const rawElapsed = differenceInCalendarDays(parseISO(today), parseISO(startDate))
  const daysElapsed = Math.max(0, Math.min(daysTotal, rawElapsed))
  const daysRemaining = Math.max(0, differenceInCalendarDays(parseISO(endDate), parseISO(today)))

  const expectedPercent =
    rawElapsed <= 0 ? 0 : rawElapsed >= daysTotal ? 100 : (daysElapsed / daysTotal) * 100
  const deltaPercent = percentComplete - expectedPercent

  const effectiveElapsed = Math.max(1, rawElapsed)
  const currentDailyRate = rawElapsed > 0 ? total / effectiveElapsed : 0
  const requiredDailyRate = daysRemaining > 0 ? remaining / daysRemaining : remaining

  let status: PaceStatus
  if (target > 0 && total >= target) {
    status = 'completed'
  } else if (rawElapsed < 0) {
    status = 'not-started'
  } else if (endValid && differenceInCalendarDays(parseISO(today), parseISO(endDate)) > 0) {
    status = 'overdue'
  } else if (deltaPercent >= 5) {
    status = 'ahead'
  } else if (deltaPercent >= -10) {
    status = 'on-track'
  } else {
    status = 'behind'
  }

  let projectedCompletionDate: string | null = null
  if (remaining === 0 && target > 0) {
    projectedCompletionDate = today
  } else if (currentDailyRate > 0) {
    const daysToFinish = Math.ceil(remaining / currentDailyRate)
    projectedCompletionDate = shiftLocalDate(today, daysToFinish)
  }

  return {
    status,
    total,
    target,
    remaining,
    percentComplete,
    expectedPercent,
    deltaPercent,
    daysTotal,
    daysElapsed,
    daysRemaining,
    requiredDailyRate,
    currentDailyRate,
    projectedCompletionDate
  }
}

export type VelocityTrend = 'accelerating' | 'steady' | 'slowing' | 'inactive'

export interface ResolutionVelocity {
  resolutionId: string
  total7d: number
  total30d: number
  activeDays7d: number
  activeDays30d: number
  dailyRate7d: number
  dailyRate30d: number
  percentOfTarget7d: number
  percentOfTarget30d: number
  trend: VelocityTrend
}

export interface WorkspaceVelocitySummary {
  activeResolutionCount: number
  activeHabitCount: number
  totalProgress7d: number
  totalProgress30d: number
  averageResolutionDailyRate7d: number
  averageResolutionDailyRate30d: number
  averageHabitRate7d: number
  averageHabitRate30d: number
  resolutions: ResolutionVelocity[]
}

export type PaceRiskClassification =
  | 'completed'
  | 'on-track'
  | 'at-risk'
  | 'stalled'
  | 'no-deadline'
  | 'not-started'

export interface ResolutionPaceProjection {
  resolutionId: string
  classification: PaceRiskClassification
  pace: ResolutionPace
  velocity: ResolutionVelocity
  hasValidDeadline: boolean
  hasValidStartDate: boolean
  isOverdue: boolean
  isArchived: boolean
  projectedCompletionDate: string | null
  projectedDaysDeltaFromDeadline: number | null
}

export type HabitAlignmentSignal =
  | 'strong-alignment'
  | 'habit-leading'
  | 'progress-leading'
  | 'disconnected'
  | 'no-linked-habits'

export interface HabitResolutionAlignment {
  resolutionId: string
  linkedHabitCount: number
  linkedHabitIds: string[]
  habitCheckInRate7d: number
  habitCheckInRate30d: number
  bestHabitStreak: number
  progressActiveDaysWindow: number
  habitActiveDaysWindow: number
  coOccurrenceDays: number
  alignmentScore: number
  signal: HabitAlignmentSignal
}

export type ReflectionTrendDirection = 'improving' | 'stable' | 'declining' | 'insufficient-data'

export type ReflectionMismatchSignal =
  | 'aligned'
  | 'optimistic-reflection'
  | 'underestimated-progress'
  | 'insufficient-data'

export interface ReflectionTrendSummary {
  reviewCount: number
  averageRating: number
  recentAverageRating: number
  previousAverageRating: number | null
  ratingDelta: number
  trend: ReflectionTrendDirection
  latestRating: number | null
  latestReviewDate: string | null
  habitAdherenceRate: number
  resolutionMomentumRate: number
  mismatchSignal: ReflectionMismatchSignal
}

export type CoachRecommendationPriority = 'high' | 'medium' | 'low'

export type CoachRecommendationCategory =
  | 'pace'
  | 'habit-alignment'
  | 'momentum'
  | 'reflection'
  | 'celebration'

export interface CoachRecommendation {
  id: string
  priority: CoachRecommendationPriority
  category: CoachRecommendationCategory
  title: string
  message: string
  targetId?: string
}

export interface CoachRecommendationInput {
  resolutions: Resolution[]
  entries: ProgressEntry[]
  habits: Habit[]
  checkIns: CheckIn[]
  reviews?: ResolutionReview[]
  today?: string
}

function safeTodayDate(today?: string): string {
  return today && isValidDateString(today) ? today : localDateString()
}

function finiteNumber(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

export function calculateResolutionVelocity(
  resolution: Resolution,
  entries: ProgressEntry[],
  today = localDateString()
): ResolutionVelocity {
  const safeToday = safeTodayDate(today)
  const window7 = new Set(recentLocalDates(7, safeToday))
  const window30 = new Set(recentLocalDates(30, safeToday))

  let total7d = 0
  let total30d = 0
  const active7d = new Set<string>()
  const active30d = new Set<string>()

  for (const entry of entries) {
    if (entry.resolutionId !== resolution.id || !isValidDateString(entry.date)) {
      continue
    }

    const amount = finiteNumber(Number(entry.value), 0)

    if (window30.has(entry.date)) {
      total30d += amount
      active30d.add(entry.date)
    }

    if (window7.has(entry.date)) {
      total7d += amount
      active7d.add(entry.date)
    }
  }

  const activeDays7d = active7d.size
  const activeDays30d = active30d.size
  const dailyRate7d = total7d / 7
  const dailyRate30d = total30d / 30
  const target = Math.max(0, finiteNumber(resolution.target, 0))
  const percentOfTarget7d = target > 0 ? (total7d / target) * 100 : 0
  const percentOfTarget30d = target > 0 ? (total30d / target) * 100 : 0

  let trend: VelocityTrend = 'inactive'
  if (total7d === 0 && total30d === 0) {
    trend = 'inactive'
  } else if (dailyRate7d > dailyRate30d * 1.1) {
    trend = 'accelerating'
  } else if (dailyRate7d < dailyRate30d * 0.9) {
    trend = 'slowing'
  } else {
    trend = 'steady'
  }

  return {
    resolutionId: resolution.id,
    total7d,
    total30d,
    activeDays7d,
    activeDays30d,
    dailyRate7d,
    dailyRate30d,
    percentOfTarget7d,
    percentOfTarget30d,
    trend,
  }
}
