import { useState } from 'react';
import { supportedSites } from './supportedSites.ts';

/** A button that opens the list of sites known to work. */
export function SupportedSites() {
  const [open, setOpen] = useState(false);
  return (
    <div className="-mt-3 space-y-2 text-sm">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="rounded-lg border border-slate-600 px-3 py-1"
      >
        支援網站
      </button>
      {open && (
        <section aria-label="支援網站" className="space-y-2 rounded-lg border border-slate-700 bg-slate-900 p-3">
          <p className="text-slate-400">以下網站已實際下載測試成功：</p>
          <ul className="flex flex-wrap gap-2">
            {supportedSites.map(({ name }) => (
              <li key={name} className="rounded-full bg-slate-800 px-3 py-1">
                {name}
              </li>
            ))}
          </ul>
          <p className="text-slate-400">其他網站也可以貼上網址試試。需要登入、受 DRM 保護或直播中的影片無法下載。</p>
        </section>
      )}
    </div>
  );
}
