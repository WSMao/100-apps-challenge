export type Format = 'png' | 'jpg';

export interface OutputSettings {
  /** `null` is the Pixels folder inside the system pictures folder. */
  folder: string | null;
  /** May hold `{date}`, `{time}` and `{n}`; see `fileName`. */
  namingRule: string;
  format: Format;
}

/** The only place these defaults are written; the settings dialog (#396) replaces them. */
export const DEFAULT_OUTPUT: OutputSettings = {
  folder: null,
  namingRule: 'Pixels_{date}_{time}_{n}',
  format: 'png',
};
