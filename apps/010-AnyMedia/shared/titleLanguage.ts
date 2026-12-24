/** The languages to choose from for titles, which also name the saved files. */
export const titleLanguages = [
  ['zh-TW', '繁體中文'],
  ['zh-CN', '简体中文'],
  ['en', 'English'],
  ['ja', '日本語'],
  ['ko', '한국어'],
  ['es', 'Español'],
  ['pt', 'Português'],
  ['fr', 'Français'],
  ['de', 'Deutsch'],
  ['it', 'Italiano'],
  ['ru', 'Русский'],
  ['id', 'Bahasa Indonesia'],
  ['vi', 'Tiếng Việt'],
  ['th', 'ไทย'],
] as const;

export type TitleLanguage = (typeof titleLanguages)[number][0];

export const isTitleLanguage = (value: unknown): value is TitleLanguage => titleLanguages.some(([code]) => code === value);
