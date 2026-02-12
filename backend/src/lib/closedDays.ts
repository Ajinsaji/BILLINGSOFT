import { prisma } from "./prisma.js";

export async function isDayLocked(outletId: string, date: Date): Promise<boolean> {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const closing = await prisma.dailyClosing.findUnique({
    where: { outletId_date: { outletId, date: d } },
    select: { isLocked: true },
  });
  return closing?.isLocked ?? false;
}
