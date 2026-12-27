import { Fragment } from 'react';

const groups = {
  播放: [
    ['空白鍵', '播放或暫停'],
    ['J', '倒帶，再按一次加快'],
    ['K', '停止'],
    ['L', '順放，再按一次加快'],
  ],
  移動: [
    ['← →', '退一格、進一格'],
    ['⇧← ⇧→', '多格移動，可在設定調整'],
    ['↑ ↓', '上一個、下一個分割點'],
  ],
  時間軸: [
    ['⌘+ ⌘−', '放大、縮小'],
    ['側滾輪', '以滑鼠為中心放大、縮小'],
    ['⇧滾輪', '左右捲動'],
    ['S', '開關滑過預覽，開著時從滑鼠的位置剪和播放'],
    ['?', '開關這份說明'],
  ],
  剪輯: [
    ['⌘點選', '多選片段，再點一次取消'],
    ['拖空白處', '從時間軸周圍框選片段，按著 ⌘ 可從片段上開始'],
    ['Q', '裁掉左邊'],
    ['W', '裁掉右邊'],
    ['⌘B', '分割'],
    ['⌫', '刪除這段，或所有選取的片段'],
    ['⌥← ⌥→', '把這段或選取的片段往前、往後移'],
    ['⌘Z', '復原'],
    ['⌘⇧Z', '重做'],
  ],
};

/** Every key the timeline knows, over the page. */
export function Shortcuts({ onClose }: { onClose(): void }) {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[rgba(12,20,25,0.78)] p-6" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="快捷鍵" className="max-h-full w-full max-w-190 overflow-auto rounded-[18px] border border-line bg-surface px-7 pt-6 pb-7">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[22px] font-bold">快捷鍵</h2>
          <button type="button" autoFocus onClick={onClose} className="min-h-11 rounded-[10px] border border-line px-3.5">
            關閉
          </button>
        </div>
        <div className="gap-10 sm:columns-2">
          {Object.entries(groups).map(([name, keys]) => (
            <section key={name} className="mb-6 break-inside-avoid">
              <h3 className="mb-1.5 border-b border-line pb-2 font-semibold">{name}</h3>
              <dl className="grid grid-cols-[92px_1fr] gap-x-3.5 gap-y-3 py-2">
                {keys.map(([key, does]) => (
                  <Fragment key={key}>
                    <dt className="font-semibold text-accent">{key}</dt>
                    <dd>{does}</dd>
                  </Fragment>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
