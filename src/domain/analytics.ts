import { addDays, differenceInCalendarDays, parseISO } from 'date-fns'
import { isValidDateString, localDateString } from './dates'
import { progressPercent, totalProgress } from './progress'
import type { CheckIn, Habit, ProgressEntry, Resolution, ResolutionReview } from './types'
import { countScheduledDates, isScheduled, previousScheduledDate, type ScheduleVersion } from './recurrence'
import type { CheckIn, ProgressEntry, Resolution } from './types'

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
  checkIns: Pick<CheckIn, 'habitId' | 'date'>[],
  habitId: string,
  today = localDateString()
): HabitStreakSummary {
  const dates = Array.from(
    new Set(
      checkIns
        .filter((item) => item.habitId === habitId && isValidDateString(item.date))
        .map((item) => item.date)
    )
  ).sort()

  if (dates.length === 0) {
    return {
      currentStreak: 0,
      longestStreak: 0,
      rate7d: 0,
      rate30d: 0,
      checked7d: 0,
      checked30d: 0,
      lastCheckInDate: null
    }
  }

  const dateSet = new Set(dates)
  let longestStreak = 1
  let run = 1
  for (let i = 1; i < dates.length; i += 1) {
    const gap = differenceInCalendarDays(parseISO(dates[i]), parseISO(dates[i - 1]))
    if (gap === 1) {
      run += 1
      if (run > longestStreak) longestStreak = run
    } else if (gap > 1) {
      run = 1
    }
  }

  const yesterday = shiftLocalDate(today, -1)
  today = localDateString(),
  history?: readonly ScheduleVersion[],
): HabitStreakSummary {
  const uniqueDates = [...new Set(checkIns
    .filter(item => item.habitId === habitId && isValidDateString(item.date) && item.date <= today && isScheduled(history, item.date))
    .map(item => item.date))].sort()
  const dateSet = new Set(uniqueDates)
  const previous = (day: string) => previousScheduledDate(history, shiftLocalDate(day, -1))
  let cursor = previousScheduledDate(history, today)
  // Today's occurrence is not missed until the day ends.
  if (cursor === today && !dateSet.has(today)) cursor = previous(today)
  let currentStreak = 0
  while (cursor && dateSet.has(cursor)) {
    currentStreak++
    cursor = previous(cursor)
  }

  const window7 = recentLocalDates(7, today)
  const window30 = recentLocalDates(30, today)
  const checked7d = window7.filter((d) => dateSet.has(d)).length
  const checked30d = window30.filter((d) => dateSet.has(d)).length

  return {
    currentStreak,
    longestStreak,
    rate7d: checked7d / 7,
    rate30d: checked30d / 30,
    checked7d,
    checked30d,
    lastCheckInDate: dates[dates.length - 1]
  let longestStreak = 0
  let run = 0
  for (let i = 0; i < uniqueDates.length; i++) {
    run = i > 0 && previous(uniqueDates[i]) === uniqueDates[i - 1] ? run + 1 : 1
    longestStreak = Math.max(longestStreak, run)
  }
  const start7d = shiftLocalDate(today, -6)
  const start30d = shiftLocalDate(today, -29)
  const checked7d = uniqueDates.filter(day => day >= start7d).length
  const checked30d = uniqueDates.filter(day => day >= start30d).length
  const expected7d = countScheduledDates(history, start7d, today)
  const expected30d = countScheduledDates(history, start30d, today)
  return {
    currentStreak, longestStreak, checked7d, checked30d,
    rate7d: expected7d ? Math.round(checked7d / expected7d * 100) : 0,
    rate30d: expected30d ? Math.round(checked30d / expected30d * 100) : 0,
    lastCheckInDate: uniqueDates[uniqueDates.length - 1] ?? null,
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
    if (entry.resolutionId !== resolution.id) continue
    if (!isValidDateString(entry.date)) continue
    const val = finiteNumber(entry.value, 0)
    if (val <= 0) continue

    if (window30.has(entry.date)) {
      total30d += val
      active30d.add(entry.date)
    }
    if (window7.has(entry.date)) {
      total7d += val
      active7d.add(entry.date)
    }
  }

  const dailyRate7d = total7d / 7
  const dailyRate30d = total30d / 30
  const safeTarget = finiteNumber(resolution.target, 0) > 0 ? resolution.target : 0
  const percentOfTarget7d = safeTarget > 0 ? (total7d / safeTarget) * 100 : 0
  const percentOfTarget30d = safeTarget > 0 ? (total30d / safeTarget) * 100 : 0

  let trend: VelocityTrend
  if (total7d === 0 && total30d === 0) {
    trend = 'inactive'
  } else if (dailyRate30d === 0) {
    trend = dailyRate7d > 0 ? 'accelerating' : 'inactive'
  } else {
    const ratio = dailyRate7d / dailyRate30d
    if (ratio >= 1.15) {
      trend = 'accelerating'
    } else if (ratio <= 0.85) {
      trend = 'slowing'
    } else {
      trend = 'steady'
    }
  }

  return {
    resolutionId: resolution.id,
    total7d,
    total30d,
    activeDays7d: active7d.size,
    activeDays30d: active30d.size,
    dailyRate7d,
    dailyRate30d,
    percentOfTarget7d,
    percentOfTarget30d,
    trend
  }
}

export function calculateWorkspaceVelocity(
  resolutions: Resolution[],
  entries: ProgressEntry[],
  habits: Habit[],
  checkIns: CheckIn[],
  today = localDateString()
): WorkspaceVelocitySummary {
  const safeToday = safeTodayDate(today)
  const activeResolutions = resolutions.filter((r) => !r.archived)
  const activeHabits = habits.filter((h) => !h.archived)

  const resolutionVelocities = activeResolutions.map((r) =>
    calculateResolutionVelocity(r, entries, safeToday)
  )

  const totalProgress7d = resolutionVelocities.reduce((sum, v) => sum + v.total7d, 0)
  const totalProgress30d = resolutionVelocities.reduce((sum, v) => sum + v.total30d, 0)

  const resCount = resolutionVelocities.length
  const averageResolutionDailyRate7d =
    resCount > 0 ? resolutionVelocities.reduce((sum, v) => sum + v.dailyRate7d, 0) / resCount : 0
  const averageResolutionDailyRate30d =
    resCount > 0 ? resolutionVelocities.reduce((sum, v) => sum + v.dailyRate30d, 0) / resCount : 0

  const habitSummaries = activeHabits.map((h) => calculateHabitStreaks(checkIns, h.id, safeToday))
  const habitCount = habitSummaries.length
  const averageHabitRate7d =
    habitCount > 0 ? habitSummaries.reduce((sum, s) => sum + s.rate7d, 0) / habitCount : 0
  const averageHabitRate30d =
    habitCount > 0 ? habitSummaries.reduce((sum, s) => sum + s.rate30d, 0) / habitCount : 0

  return {
    activeResolutionCount: resCount,
    activeHabitCount: habitCount,
    totalProgress7d,
    totalProgress30d,
    averageResolutionDailyRate7d,
    averageResolutionDailyRate30d,
    averageHabitRate7d,
    averageHabitRate30d,
    resolutions: resolutionVelocities
  }
}

export function classifyResolutionPace(
  resolution: Resolution,
  entries: ProgressEntry[],
  today = localDateString()
): ResolutionPaceProjection {
  const safeToday = safeTodayDate(today)
  const safeTarget = finiteNumber(resolution.target, 0) > 0 ? resolution.target : 0
  const sanitizedResolution: Resolution =
    safeTarget === resolution.target ? resolution : { ...resolution, target: safeTarget }

  const pace = calculateResolutionPace(sanitizedResolution, entries, safeToday)
  const velocity = calculateResolutionVelocity(sanitizedResolution, entries, safeToday)

  const hasValidStartDate = isValidDateString(resolution.startDate)
  const hasValidDeadline = isValidDateString(resolution.deadline)
  const isOverdue =
    hasValidDeadline &&
    differenceInCalendarDays(parseISO(safeToday), parseISO(resolution.deadline)) > 0 &&
    pace.remaining > 0

  const effectiveRate = velocity.dailyRate7d > 0 ? velocity.dailyRate7d : pace.currentDailyRate
  let projectedCompletionDate: string | null = null
  if (safeTarget > 0 && pace.remaining === 0) {
    projectedCompletionDate = safeToday
  } else if (effectiveRate > 0 && pace.remaining > 0) {
    const daysToFinish = Math.ceil(pace.remaining / effectiveRate)
    if (Number.isFinite(daysToFinish) && daysToFinish >= 0 && daysToFinish <= 36500) {
      projectedCompletionDate = shiftLocalDate(safeToday, daysToFinish)
    }
  }

  let projectedDaysDeltaFromDeadline: number | null = null
  if (hasValidDeadline && projectedCompletionDate && isValidDateString(projectedCompletionDate)) {
    projectedDaysDeltaFromDeadline = differenceInCalendarDays(
      parseISO(projectedCompletionDate),
      parseISO(resolution.deadline)
    )
  }

  const rawElapsed = hasValidStartDate
    ? differenceInCalendarDays(parseISO(safeToday), parseISO(resolution.startDate))
    : 0

  let classification: PaceRiskClassification
  if (safeTarget > 0 && pace.total >= safeTarget) {
    classification = 'completed'
  } else if (hasValidStartDate && rawElapsed < 0) {
    classification = 'not-started'
  } else if (!hasValidDeadline) {
    classification = 'no-deadline'
  } else if (velocity.total7d <= 0 && pace.remaining > 0 && (rawElapsed >= 7 || isOverdue)) {
    classification = 'stalled'
  } else if (
    isOverdue ||
    pace.status === 'behind' ||
    (projectedDaysDeltaFromDeadline !== null && projectedDaysDeltaFromDeadline > 0)
  ) {
    classification = 'at-risk'
  } else {
    classification = 'on-track'
  }

  return {
    resolutionId: resolution.id,
    classification,
    pace,
    velocity,
    hasValidDeadline,
    hasValidStartDate,
    isOverdue,
    isArchived: resolution.archived,
    projectedCompletionDate,
    projectedDaysDeltaFromDeadline
  }
}

export function calculateHabitResolutionAlignment(
  resolution: Resolution,
  habits: Habit[],
  entries: ProgressEntry[],
  checkIns: CheckIn[],
  today = localDateString(),
  windowDays = 30
): HabitResolutionAlignment {
  const safeToday = safeTodayDate(today)
  const safeWindowDays = Math.max(1, Math.floor(finiteNumber(windowDays, 30)))
  const windowDates = recentLocalDates(safeWindowDays, safeToday)
  const windowSet = new Set(windowDates)

  const linkedHabits = habits.filter((h) => !h.archived && h.resolutionId === resolution.id)
  const linkedHabitIds = linkedHabits.map((h) => h.id)

  const progressDaySet = new Set<string>()
  for (const entry of entries) {
    if (entry.resolutionId !== resolution.id) continue
    if (!isValidDateString(entry.date)) continue
    if (finiteNumber(entry.value, 0) > 0 && windowSet.has(entry.date)) {
      progressDaySet.add(entry.date)
    }
  }

  if (linkedHabits.length === 0) {
    return {
      resolutionId: resolution.id,
      linkedHabitCount: 0,
      linkedHabitIds: [],
      habitCheckInRate7d: 0,
      habitCheckInRate30d: 0,
      bestHabitStreak: 0,
      progressActiveDaysWindow: progressDaySet.size,
      habitActiveDaysWindow: 0,
      coOccurrenceDays: 0,
      alignmentScore: 0,
      signal: 'no-linked-habits'
    }
  }

  const linkedIdSet = new Set(linkedHabitIds)
  const habitDaySet = new Set<string>()
  for (const checkIn of checkIns) {
    if (!linkedIdSet.has(checkIn.habitId)) continue
    if (isValidDateString(checkIn.date) && windowSet.has(checkIn.date)) {
      habitDaySet.add(checkIn.date)
    }
  }

  const summaries = linkedHabits.map((h) => calculateHabitStreaks(checkIns, h.id, safeToday))
  const habitCheckInRate7d =
    summaries.reduce((sum, s) => sum + s.rate7d, 0) / linkedHabits.length
  const habitCheckInRate30d =
    summaries.reduce((sum, s) => sum + s.rate30d, 0) / linkedHabits.length
  const bestHabitStreak = summaries.reduce((best, s) => Math.max(best, s.currentStreak), 0)

  let coOccurrenceDays = 0
  for (const d of habitDaySet) {
    if (progressDaySet.has(d)) coOccurrenceDays += 1
  }
  const unionDays = new Set([...habitDaySet, ...progressDaySet]).size
  const alignmentScore = unionDays > 0 ? coOccurrenceDays / unionDays : 0

  const habitWindowRate = habitDaySet.size / safeWindowDays
  const progressWindowRate = progressDaySet.size / safeWindowDays

  let signal: HabitAlignmentSignal
  if (alignmentScore >= 0.4 || (habitWindowRate >= 0.5 && progressWindowRate >= 0.25)) {
    signal = 'strong-alignment'
  } else if (habitWindowRate >= 0.4 && progressWindowRate < 0.15) {
    signal = 'habit-leading'
  } else if (progressWindowRate >= 0.2 && habitWindowRate < 0.25) {
    signal = 'progress-leading'
  } else {
    signal = 'disconnected'
  }

  return {
    resolutionId: resolution.id,
    linkedHabitCount: linkedHabits.length,
    linkedHabitIds,
    habitCheckInRate7d,
    habitCheckInRate30d,
    bestHabitStreak,
    progressActiveDaysWindow: progressDaySet.size,
    habitActiveDaysWindow: habitDaySet.size,
    coOccurrenceDays,
    alignmentScore,
    signal
  }
}

export function analyzeReflectionTrends(
  reviews: ResolutionReview[],
  resolutions: Resolution[],
  entries: ProgressEntry[],
  habits: Habit[],
  checkIns: CheckIn[],
  today = localDateString()
): ReflectionTrendSummary {
  const safeToday = safeTodayDate(today)
  const validReviews = reviews
    .filter((r) => isValidDateString(r.date) && Number.isFinite(r.rating))
    .map((r) => ({ ...r, rating: clamp(r.rating, 1, 5) }))
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date)
      if (a.createdAt !== b.createdAt) return a.createdAt.localeCompare(b.createdAt)
      return a.id.localeCompare(b.id)
    })

  const workspaceVelocity = calculateWorkspaceVelocity(
    resolutions,
    entries,
    habits,
    checkIns,
    safeToday
  )
  const activeResolutions = resolutions.filter((r) => !r.archived)
  const projections = activeResolutions.map((r) => classifyResolutionPace(r, entries, safeToday))
  const momentumCount = projections.filter(
    (p) =>
      p.classification === 'completed' ||
      p.classification === 'on-track' ||
      p.velocity.dailyRate7d > 0
  ).length
  const resolutionMomentumRate =
    activeResolutions.length > 0 ? momentumCount / activeResolutions.length : 0
  const habitAdherenceRate = workspaceVelocity.averageHabitRate7d

  if (validReviews.length === 0) {
    return {
      reviewCount: 0,
      averageRating: 0,
      recentAverageRating: 0,
      previousAverageRating: null,
      ratingDelta: 0,
      trend: 'insufficient-data',
      latestRating: null,
      latestReviewDate: null,
      habitAdherenceRate,
      resolutionMomentumRate,
      mismatchSignal: 'insufficient-data'
    }
  }

  const totalRating = validReviews.reduce((sum, r) => sum + r.rating, 0)
  const averageRating = totalRating / validReviews.length

  const recentSlice = validReviews.slice(-3)
  const recentAverageRating =
    recentSlice.reduce((sum, r) => sum + r.rating, 0) / recentSlice.length

  const previousStart = Math.max(0, validReviews.length - 6)
  const previousEnd = Math.max(0, validReviews.length - 3)
  const previousSlice = validReviews.slice(previousStart, previousEnd)
  const previousAverageRating =
    previousSlice.length > 0
      ? previousSlice.reduce((sum, r) => sum + r.rating, 0) / previousSlice.length
      : null

  const ratingDelta =
    previousAverageRating !== null ? recentAverageRating - previousAverageRating : 0

  let trend: ReflectionTrendDirection
  if (validReviews.length < 2 || previousAverageRating === null) {
    trend = 'insufficient-data'
  } else if (ratingDelta >= 0.4) {
    trend = 'improving'
  } else if (ratingDelta <= -0.4) {
    trend = 'declining'
  } else {
    trend = 'stable'
  }

  let mismatchSignal: ReflectionMismatchSignal
  if (
    recentAverageRating >= 4 &&
    habitAdherenceRate < 0.4 &&
    resolutionMomentumRate < 0.4 &&
    (activeResolutions.length > 0 || workspaceVelocity.activeHabitCount > 0)
  ) {
    mismatchSignal = 'optimistic-reflection'
  } else if (
    recentAverageRating <= 2.5 &&
    (habitAdherenceRate >= 0.6 || resolutionMomentumRate >= 0.6)
  ) {
    mismatchSignal = 'underestimated-progress'
  } else {
    mismatchSignal = 'aligned'
  }

  const latest = validReviews[validReviews.length - 1]
  return {
    reviewCount: validReviews.length,
    averageRating,
    recentAverageRating,
    previousAverageRating,
    ratingDelta,
    trend,
    latestRating: latest.rating,
    latestReviewDate: latest.date,
    habitAdherenceRate,
    resolutionMomentumRate,
    mismatchSignal
  }
}

export function generateAdaptiveCoachRecommendations(
  input: CoachRecommendationInput
): CoachRecommendation[] {
  const safeToday = safeTodayDate(input.today)
  const activeResolutions = input.resolutions.filter((r) => !r.archived)
  const activeHabits = input.habits.filter((h) => !h.archived)
  const reviews = input.reviews ?? []

  const recommendations: CoachRecommendation[] = []

  if (activeResolutions.length === 0 && activeHabits.length === 0) {
    return [
      {
        id: 'onboarding-start',
        priority: 'medium',
        category: 'momentum',
        title: 'Set your first resolution or habit',
        message:
          'Add one measurable resolution or daily habit to start tracking pace and streaks.'
      }
    ]
  }

  for (const resolution of activeResolutions) {
    const projection = classifyResolutionPace(resolution, input.entries, safeToday)
    const alignment = calculateHabitResolutionAlignment(
      resolution,
      input.habits,
      input.entries,
      input.checkIns,
      safeToday
    )

    if (projection.classification === 'stalled') {
      recommendations.push({
        id: `pace-stalled-${resolution.id}`,
        priority: 'high',
        category: 'pace',
        title: `Restart momentum on ${resolution.title}`,
        message: `No progress was logged in the last 7 days. Log a small entry today toward the ${projection.pace.remaining} remaining ${resolution.unit || 'units'}.`,
        targetId: resolution.id
      })
    } else if (projection.classification === 'at-risk') {
      const rate = projection.pace.requiredDailyRate.toFixed(1)
      recommendations.push({
        id: `pace-risk-${resolution.id}`,
        priority: 'high',
        category: 'pace',
        title: `${resolution.title} is behind target pace`,
        message: `Aim for about ${rate} ${resolution.unit || 'units'} per day to close the ${projection.pace.remaining} remaining before the deadline.`,
        targetId: resolution.id
      })
    }

    if (alignment.signal === 'habit-leading') {
      recommendations.push({
        id: `alignment-habit-leading-${resolution.id}`,
        priority: 'medium',
        category: 'habit-alignment',
        title: `Convert habit consistency into ${resolution.title} progress`,
        message:
          'Linked habits are being checked in regularly, but resolution progress entries are lagging behind.',
        targetId: resolution.id
      })
    } else if (alignment.signal === 'disconnected') {
      recommendations.push({
        id: `alignment-disconnected-${resolution.id}`,
        priority: 'medium',
        category: 'habit-alignment',
        title: `Reconnect daily habits to ${resolution.title}`,
        message:
          'Both habit check-ins and resolution logs have been low over the past 30 days. Pick one trigger cue to rebuild consistency.',
        targetId: resolution.id
      })
    }
  }

  const reflectionSummary = analyzeReflectionTrends(
    reviews,
    input.resolutions,
    input.entries,
    input.habits,
    input.checkIns,
    safeToday
  )

  if (reflectionSummary.mismatchSignal === 'optimistic-reflection') {
    recommendations.push({
      id: 'reflection-optimistic-mismatch',
      priority: 'medium',
      category: 'reflection',
      title: 'Align reflections with logged activity',
      message:
        'Recent reflection ratings are high while habit check-ins and resolution momentum are low. Focus on one concrete daily action this week.'
    })
  } else if (reflectionSummary.mismatchSignal === 'underestimated-progress') {
    recommendations.push({
      id: 'reflection-underestimated',
      priority: 'low',
      category: 'celebration',
      title: 'Recognize your consistent effort',
      message:
        'Your recent reflection ratings are low despite strong habit adherence or resolution momentum. Review your completed logs to see the progress you have built.'
    })
  } else if (reflectionSummary.trend === 'declining') {
    recommendations.push({
      id: 'reflection-declining',
      priority: 'medium',
      category: 'reflection',
      title: 'Address dipping reflection ratings',
      message:
        'Your recent reflection ratings have trended downward. Consider scaling back targets temporarily to restore sustainable rhythm.'
    })
  }

  if (recommendations.length === 0) {
    recommendations.push({
      id: 'celebration-steady',
      priority: 'low',
      category: 'celebration',
      title: 'Steady pace across your goals',
      message:
        'Your active resolutions and habits are moving at a healthy pace. Keep logging consistently to maintain momentum.'
    })
  }

  const priorityOrder: Record<CoachRecommendationPriority, number> = {
    high: 0,
    medium: 1,
    low: 2
  }

  return recommendations.sort((a, b) => {
    const pDiff = priorityOrder[a.priority] - priorityOrder[b.priority]
    if (pDiff !== 0) return pDiff
    return a.id.localeCompare(b.id)
  })
}
