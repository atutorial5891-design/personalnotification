function partsInZone(date: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  });
  const values = Object.fromEntries(
    formatter.formatToParts(date).map((part) => [part.type, part.value]),
  );
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
    weekday: values.weekday,
  };
}

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function weekdayInZone(date: Date, timeZone: string): number {
  return WEEKDAY_INDEX[partsInZone(date, timeZone).weekday] ?? 0;
}

function wallTimeUtc(date: Date, timeZone: string): number {
  const parts = partsInZone(date, timeZone);
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

export function zonedLocalToUtc(date: string, time: string, timeZone: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  if (![year, month, day, hour, minute].every(Number.isFinite)) {
    throw new Error("The date and time could not be read.");
  }

  const wanted = Date.UTC(year, month - 1, day, hour, minute, 0);
  let low = wanted - 36 * 3_600_000;
  let high = wanted + 36 * 3_600_000;

  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (wallTimeUtc(new Date(mid), timeZone) < wanted) low = mid + 1;
    else high = mid;
  }

  const resolved = new Date(low);
  if (wallTimeUtc(resolved, timeZone) !== wanted) {
    throw new Error("That local time does not exist in IST.");
  }
  return resolved;
}

export function addZonedDays(date: Date, days: number, timeZone: string): Date {
  const parts = partsInZone(date, timeZone);
  const shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  const nextDate = [
    shifted.getUTCFullYear(),
    String(shifted.getUTCMonth() + 1).padStart(2, "0"),
    String(shifted.getUTCDate()).padStart(2, "0"),
  ].join("-");
  const time = `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
  return zonedLocalToUtc(nextDate, time, timeZone);
}

export function addZonedYears(date: Date, years: number, timeZone: string): Date {
  return addZonedMonths(date, years * 12, timeZone);
}

export function addZonedMonths(date: Date, months: number, timeZone: string): Date {
  const parts = partsInZone(date, timeZone);
  const target = new Date(Date.UTC(parts.year, parts.month - 1 + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const day = Math.min(parts.day, lastDay);
  const nextDate = [
    target.getUTCFullYear(),
    String(target.getUTCMonth() + 1).padStart(2, "0"),
    String(day).padStart(2, "0"),
  ].join("-");
  const time = `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
  return zonedLocalToUtc(nextDate, time, timeZone);
}

export function nextZonedMidnight(from: Date, timeZone: string): Date {
  const today = toDateAndTime(from.toISOString(), timeZone).date;
  const [year, month, day] = today.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + 1));
  const nextDate = [
    shifted.getUTCFullYear(),
    String(shifted.getUTCMonth() + 1).padStart(2, "0"),
    String(shifted.getUTCDate()).padStart(2, "0"),
  ].join("-");
  return zonedLocalToUtc(nextDate, "00:00", timeZone);
}

export function toDateAndTime(iso: string, timeZone: string): { date: string; time: string } {
  const parts = partsInZone(new Date(iso), timeZone);
  return {
    date: [
      parts.year,
      String(parts.month).padStart(2, "0"),
      String(parts.day).padStart(2, "0"),
    ].join("-"),
    time: `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`,
  };
}

export function assertValidTimeZone(timeZone: string): void {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
  } catch {
    throw new Error("Choose a valid timezone.");
  }
}
