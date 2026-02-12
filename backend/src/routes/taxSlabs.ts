import { Router } from "express";
import { TAX_SLABS } from "../lib/taxSlabs.js";

export const taxSlabsRouter = Router();

taxSlabsRouter.get("/", (_req, res) => {
  res.json(TAX_SLABS);
});
