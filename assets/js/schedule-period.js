// Use calendar dates, not elapsed hours, so month ends and DST do not shift days.
const keyOf = date => date.toISOString().slice(0, 10);
const asDate = key => new Date(key + 'T00:00:00Z');
const lengths = { date:1, week:7, fortnight:14 };

export function schedulePeriod(scope, anchor) {
  const date = asDate(anchor);
  if (scope === 'month') date.setUTCDate(1);
  const start = keyOf(date);
  const length = scope === 'month'
    ? new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
    : lengths[scope];
  if (!Number.isInteger(length)) throw new RangeError('表示期間が不正です。');
  const days = Array.from({ length }, () => {
    const key = keyOf(date);
    const weekday = date.getUTCDay();
    const day = date.getUTCDate();
    const month = date.getUTCMonth() + 1;
    date.setUTCDate(day + 1);
    return { key, day, month, weekday:'日月火水木金土'[weekday], weekend:weekday === 0 || weekday === 6 };
  });
  return { start, end:days.at(-1).key, days };
}

export function moveSchedule(scope, anchor, direction) {
  const date = asDate(anchor);
  if (scope === 'month') {
    date.setUTCMonth(date.getUTCMonth() + direction, 1);
  } else {
    date.setUTCDate(date.getUTCDate() + direction * lengths[scope]);
  }
  return keyOf(date);
}
