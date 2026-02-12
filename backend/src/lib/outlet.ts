import { Request } from "express";
import { prisma } from "./prisma.js";

export async function getOutletId(userId: string, req?: Request): Promise<string | null> {
  const headerOutlet = req?.headers["x-outlet-id"] as string | undefined;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { company: { include: { outlets: true } } },
  });
  const companyOutlets = user?.company?.outlets ?? [];
  if (headerOutlet && companyOutlets.some((o) => o.id === headerOutlet)) {
    return headerOutlet;
  }
  return user?.outletId ?? companyOutlets[0]?.id ?? null;
}
