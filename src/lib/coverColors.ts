export type CoverColor = {
  id: string;
  hex: string;
  name: string;
};

export const COVER_COLORS: CoverColor[] = [
  { id: "blush",    hex: "#FADADD", name: "Blush" },
  { id: "rose",     hex: "#F4C2C2", name: "Rose" },
  { id: "coral",    hex: "#FFC4B5", name: "Coral" },
  { id: "peach",    hex: "#FFD9B3", name: "Peach" },
  { id: "butter",   hex: "#FFF1B8", name: "Butter" },
  { id: "ivory",    hex: "#F5EDE0", name: "Ivory" },
  { id: "sage",     hex: "#D5E3CA", name: "Sage" },
  { id: "mint",     hex: "#C8ECD3", name: "Mint" },
  { id: "sky",      hex: "#CDE7F5", name: "Sky" },
  { id: "powder",   hex: "#B8D8E8", name: "Powder" },
  { id: "lavender", hex: "#E2D5F0", name: "Lavender" },
  { id: "lilac",    hex: "#D9BFE5", name: "Lilac" },
];

export const DEFAULT_COVER_COLOR = "#F5EDE0";

export const DEFAULT_TITLE_COLOR = "#FFFFFF";

export function isPastelHex(hex: string): boolean {
  const h = hex.toUpperCase();
  return COVER_COLORS.some(c => c.hex.toUpperCase() === h);
}

export function normalizeHex(input: string): string | null {
  let v = input.trim();
  if (!v) return null;
  if (!v.startsWith("#")) v = "#" + v;
  if (/^#[0-9a-fA-F]{3}$/.test(v)) {
    v = "#" + v.slice(1).split("").map(ch => ch + ch).join("");
  }
  return /^#[0-9a-fA-F]{6}$/.test(v) ? v.toUpperCase() : null;
}
