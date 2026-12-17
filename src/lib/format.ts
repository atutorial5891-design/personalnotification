import { APP_TIMEZONE } from "@/lib/timezone";

export function formatWhen(iso: string, timeZone = APP_TIMEZONE): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}
