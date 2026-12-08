import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { dayStart } from '../core/dates';
import { planDay, type DailyPlan } from '../core/queue';
import type { CardRecord, ReviewRecord, StudyRecord, TextRecord } from '../core/types';
import { db } from '../db/db';
import { useSettings } from './settings';

export function useCards(): CardRecord[] | undefined {
  return useLiveQuery(() => db.cards.toArray(), []);
}

export function useLiveCards(): CardRecord[] | undefined {
  const all = useCards();
  return useMemo(() => all?.filter((c) => !c.deletedAt), [all]);
}

export function useReviews(): ReviewRecord[] | undefined {
  return useLiveQuery(() => db.reviews.orderBy('review').toArray(), []);
}

export function useStudy(): StudyRecord[] | undefined {
  return useLiveQuery(() => db.study.toArray(), []);
}

export function useTexts(): TextRecord[] | undefined {
  return useLiveQuery(() => db.texts.toArray(), []);
}

export function useTodayReviews(): ReviewRecord[] | undefined {
  const { settings } = useSettings();
  const start = dayStart(Date.now(), settings.dayStartHour);
  return useLiveQuery(() => db.reviews.where('review').aboveOrEqual(start).toArray(), [start]);
}

export function useDailyPlan(): DailyPlan | undefined {
  const { settings } = useSettings();
  const cards = useCards();
  const today = useTodayReviews();
  return useMemo(() => (cards && today ? planDay(cards, today, settings, Date.now()) : undefined), [cards, today, settings]);
}
