import { supportedSites } from './supportedSites.ts';

/** The sites known to work. */
export function SupportedSites() {
  return (
    <>
      <p className="text-slate-400">以下網站已實際下載測試成功：</p>
      <ul className="flex flex-wrap gap-2">
        {supportedSites.map(({ name }) => (
          <li key={name} className="rounded-full bg-slate-800 px-3 py-1">
            {name}
          </li>
        ))}
      </ul>
      <p className="text-slate-400">其他網站也可以貼上網址試試。需要登入、受 DRM 保護或直播中的影片無法下載。</p>
    </>
  );
}
