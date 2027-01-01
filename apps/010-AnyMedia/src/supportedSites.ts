export interface SupportedSite {
  name: string;
}

/**
 * Sites where a real video was downloaded through AnyMedia and the saved file checked (2026-12-24;
 * Threads, read by our own plugin in `server/plugins`, 2027-01-01).
 * Add one only after doing the same. Vimeo and Reddit were tried and ask for a login.
 */
export const supportedSites: SupportedSite[] = [
  { name: 'YouTube' },
  { name: 'Bilibili' },
  { name: 'Dailymotion' },
  { name: 'Niconico' },
  { name: 'Twitch 剪輯短片' },
  { name: 'X（Twitter）' },
  { name: 'Facebook' },
  { name: 'Instagram' },
  { name: 'Threads' },
  { name: 'TikTok' },
  { name: 'XVideos' },
  { name: 'Pornhub' },
];
