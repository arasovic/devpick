import { asc, sql } from "drizzle-orm";
import { dailyDownloads, monthlyDownloads, packageCategories } from "./schema";

export const weeklyDownloadsWindow = sql`${dailyDownloads.day} > (select max(${dailyDownloads.day}) from ${dailyDownloads}) - 7`;

export const monthlyDownloadsWindow = sql`${monthlyDownloads.month} >= (date_trunc('month', current_date)::date - interval '12 months') and ${monthlyDownloads.month} < date_trunc('month', current_date)::date`;

export const packageCategoryOrder = asc(packageCategories.categoryId);
