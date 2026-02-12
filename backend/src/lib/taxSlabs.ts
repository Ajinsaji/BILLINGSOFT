// GST Tax slabs (India) - percentage
export const TAX_SLABS = [
  { value: 0, label: "0% (Exempt)" },
  { value: 5, label: "5%" },
  { value: 12, label: "12%" },
  { value: 18, label: "18%" },
  { value: 28, label: "28%" },
] as const;

export type TaxSlabValue = (typeof TAX_SLABS)[number]["value"];
