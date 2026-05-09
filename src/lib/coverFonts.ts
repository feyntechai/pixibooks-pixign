export type CoverFontId =
  | "elegant"
  | "script"
  | "modern"
  | "cinzel"
  | "garamond"
  | "above_the_beyond"
  | "abril_fatface"
  | "ahsing"
  | "amoresa"
  | "aprila_extrabold"
  | "aprila_semibold"
  | "chewy"
  | "gill_sans"
  | "playlist_caps"
  | "playlist_script"
  | "playwrite"
  | "stars_love";

export interface CoverFontDef {
  id: CoverFontId;
  label: string;
  cssClass: string;
  fontFile?: string;
}

export const COVER_FONTS: CoverFontDef[] = [
  { id: "elegant",          label: "Heartfelt",          cssClass: "font-serif" },
  { id: "script",           label: "Romantic",           cssClass: "font-serif italic" },
  { id: "modern",           label: "Simple",             cssClass: "font-sans font-medium tracking-wide" },
  { id: "cinzel",           label: "Bold & Classic",     cssClass: "font-serif tracking-[0.2em] uppercase" },
  { id: "garamond",         label: "Timeless",           cssClass: "font-serif italic tracking-wide font-light" },

  { id: "above_the_beyond", label: "Whimsical Script",   cssClass: "font-above-beyond",   fontFile: "Above the Beyond Script.otf" },
  { id: "abril_fatface",    label: "Bold Display",       cssClass: "font-abril",          fontFile: "AbrilFatface-Regular.ttf" },
  { id: "ahsing",           label: "Brushstroke",        cssClass: "font-ahsing",         fontFile: "ahsing-regular.otf" },
  { id: "amoresa",          label: "Romantic Calligraphy", cssClass: "font-amoresa",      fontFile: "Amoresa.ttf" },
  { id: "aprila_extrabold", label: "Strong Modern",      cssClass: "font-aprila-extrabold", fontFile: "Aprila-ExtraBold.otf" },
  { id: "aprila_semibold",  label: "Soft Modern",        cssClass: "font-aprila-semibold",  fontFile: "Aprila-SemiBold.otf" },
  { id: "chewy",            label: "Playful",            cssClass: "font-chewy",          fontFile: "Chewy-Regular.ttf" },
  { id: "gill_sans",        label: "Industrial",         cssClass: "font-gillsans uppercase tracking-wide", fontFile: "GillSansStdUltraBoldCond.otf" },
  { id: "playlist_caps",    label: "Casual Caps",        cssClass: "font-playlist-caps",  fontFile: "Playlist Caps.otf" },
  { id: "playlist_script",  label: "Casual Script",      cssClass: "font-playlist-script", fontFile: "Playlist Script.otf" },
  { id: "playwrite",        label: "Handwritten",        cssClass: "font-playwrite",      fontFile: "PlaywriteAUSA-VariableFont_wght.ttf" },
  { id: "stars_love",       label: "Loveletter",         cssClass: "font-stars-love",     fontFile: "Stars&Love-BottomHeavy.ttf" },
];

export const COVER_FONT_CLASS: Record<CoverFontId, string> = COVER_FONTS.reduce(
  (acc, f) => { acc[f.id] = f.cssClass; return acc; },
  {} as Record<CoverFontId, string>,
);

export const DEFAULT_COVER_FONT: CoverFontId = "elegant";

export function isCoverFontId(value: string): value is CoverFontId {
  return COVER_FONTS.some(f => f.id === value);
}
