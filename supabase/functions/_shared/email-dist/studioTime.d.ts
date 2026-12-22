/** Every studio works in Israel time: dates and times are counted and shown in it. */
export declare const STUDIO_TIME_ZONE = "Asia/Jerusalem";
/** The studio's calendar date (YYYY-MM-DD) at an instant, today by default. */
export declare function studioDate(instant?: Date): string;
/** The studio's calendar date (YYYY-MM-DD) and hour (0-23) at an instant. */
export declare function studioDateAndHour(instant: Date): {
    date: string;
    hour: number;
};
/** The studio's calendar month (YYYY-MM) at an instant, this month by default. */
export declare function studioMonth(instant?: Date): string;
/** A calendar date (YYYY-MM-DD) moved by whole days. Noon UTC keeps it clear of DST edges. */
export declare function addStudioDays(isoDate: string, days: number): string;
/** The instant (ISO, UTC) the studio's calendar date begins: midnight Israel time. */
export declare function studioDayStart(isoDate: string): string;
/** The studio's clock time ("16:30") at an instant. */
export declare function studioTimeOfDay(instant: Date): string;
//# sourceMappingURL=studioTime.d.ts.map