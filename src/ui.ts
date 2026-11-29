import type { Locale } from "./data/types";
export const copy = (locale: Locale, ko: string, en: string) =>
  locale === "ko" ? ko : en;
export const clock = (at: number) =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Asia/Seoul",
  }).format(at);
