import { useRef, useState, type ReactNode } from 'react';
import type { OutputMode, VideoInfo } from '../../shared/api.ts';
import { typedSegments, type Segment } from '../../shared/clip.ts';
import type { Leap } from '../../shared/leap.ts';
import { formatDuration } from '../formatDuration.ts';
import { icons } from '../icons.tsx';
import type { PlayerHandle } from '../preview/player.ts';
import { Preview } from '../preview/Preview.tsx';
import { RadioField } from '../RadioField.tsx';
import { headOf, segmentsOf, tailOf, totalOf } from './clips.ts';
import { Shortcuts } from './Shortcuts.tsx';
import { Timeline } from './Timeline.tsx';
import { TitleField } from './TitleField.tsx';
import { maxZoomOf, useEditor } from './useEditor.ts';
import { useFilm } from './useFilm.ts';
import { useShortcuts } from './useShortcuts.ts';

/** What to keep of the video, and how to save it. */
export interface Wanted {
  /** Empty for the whole video. */
  segments: Segment[];
  output: OutputMode;
  sound: boolean;
  /** Only when it was changed. */
  title?: string;
}

export const wholeVideo: Wanted = { segments: [], output: 'merged', sound: true };

const outputs = [
  ['merged', '接成一支影片'],
  ['separate', '每段各存一支'],
] as const;

const plain = 'flex min-h-11 items-center justify-center rounded-[10px] border bg-surface';
const tool = `${plain} border-line hover:border-muted`;
const field = 'mt-1.5 block h-11 w-full rounded-[10px] border border-line bg-surface px-3 text-base text-ink tabular-nums';

/** Seconds, as written while it is being typed in, else as they are. */
function SecondsField({ label, value, onType, onLeave }: { label: string; value: number; onType(text: string): void; onLeave(): void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <label className="min-w-0 flex-1 basis-28 text-sm text-muted">
      {label}
      <input
        type="text"
        inputMode="decimal"
        value={text ?? String(Math.round(value * 10) / 10)}
        onFocus={(event) => event.target.select()}
        onChange={(event) => {
          setText(event.target.value);
          onType(event.target.value);
        }}
        onBlur={() => {
          setText(null);
          onLeave();
        }}
        className={field}
      />
    </label>
  );
}

interface Props {
  video: VideoInfo;
  leap: Leap;
  /** The choice of quality. */
  quality: ReactNode;
  /** Where files go, and what became of the last click on the button. */
  children: ReactNode;
  busy: boolean;
  onDownload(wanted: Wanted): void;
}

/** One video: watch it, cut it on the timeline, and download what is left. */
export function VideoEditor({ video, leap, quality, children, busy, onDownload }: Props) {
  const player = useRef<PlayerHandle>(null);
  const [playerLength, setPlayerLength] = useState(0);
  // The site does not always say how long the video is; then the player's word is taken.
  const length = video.durationSeconds ?? playerLength;
  const editor = useEditor(length, player);
  const film = useFilm(video.preview, length);
  const [help, setHelp] = useState(false);
  const [output, setOutput] = useState<OutputMode>('merged');
  const [sound, setSound] = useState(true);
  const [title, setTitle] = useState(video.title);
  /** Typed by hand when nobody knows the length, so that there is no timeline. */
  const [typed, setTyped] = useState({ start: '', end: '' });
  const frame = 1 / (video.fps && video.fps > 0 ? video.fps : 30);
  useShortcuts(editor, { frame, leap: leap.size * (leap.unit === 'frames' ? frame : 1), help, onHelp: setHelp });

  const { clips, speed, x, zoom } = editor;
  const total = totalOf(clips);
  const known = clips.length > 0;
  const byHand = typedSegments(typed.start, typed.end, null);
  const problem = known ? editor.trimProblem : (byHand.problem ?? null);
  const segments = known ? segmentsOf(clips, length, output) : (byHand.segments ?? []);
  const pace = speed < 0 ? `倒帶 ${-speed} 倍` : speed > 1 ? `快轉 ${speed} 倍` : '';
  const kept = known ? formatDuration(total) : null;

  return (
    <div className="flex flex-wrap items-start gap-7">
      <section aria-label="剪輯" className="-mb-10 flex min-w-0 flex-[999_1_min(32rem,100%)] flex-col gap-4 pb-10 select-none">
        <Preview
          ref={player}
          video={video}
          playing={speed !== 0}
          skips={clips.length > 1}
          onToggle={editor.toggle}
          onReady={() => setPlayerLength(player.current?.duration() ?? 0)}
          onPlayChange={editor.playChanged}
        />
        {known && (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" title="裁掉左邊（Q）" onClick={() => editor.cut('left')} className={`${tool} px-3`}>
                裁掉左邊
              </button>
              <button type="button" title="裁掉右邊（W）" onClick={() => editor.cut('right')} className={`${tool} px-3`}>
                裁掉右邊
              </button>
              <button type="button" title="分割（⌘B）" onClick={() => editor.cut('split')} className={`${tool} px-3`}>
                分割
              </button>
              <button type="button" title="刪除（⌫）" onClick={() => editor.cut('drop')} className={`${tool} px-3`}>
                刪除
              </button>
              <button type="button" aria-label="復原" title="復原（⌘Z）" onClick={editor.undo} className={`${tool} w-11`}>
                {icons.undo}
              </button>
              <button type="button" aria-label="重做" title="重做（⌘⇧Z）" onClick={editor.redo} className={`${tool} w-11`}>
                {icons.redo}
              </button>
              <div className="ml-auto flex items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={editor.skim}
                  title="滑過預覽（S）"
                  onClick={editor.toggleSkim}
                  className={`${editor.skim ? `${plain} border-accent` : tool} px-3`}
                >
                  滑過預覽
                </button>
                <button
                  type="button"
                  aria-label="快捷鍵"
                  title="快捷鍵（?）"
                  onClick={() => {
                    editor.stop();
                    setHelp(true);
                  }}
                  className={`${tool} w-11`}
                >
                  {icons.help}
                </button>
                <input
                  type="range"
                  aria-label="時間軸縮放"
                  title="時間軸縮放（⌘+、⌘−）"
                  min={0}
                  max={Math.log2(maxZoomOf(length))}
                  step={0.05}
                  value={Math.log2(zoom)}
                  onChange={(event) => editor.zoomTo(2 ** Number(event.target.value))}
                  className="ml-2 h-11 w-35 cursor-pointer accent-accent"
                />
              </div>
            </div>
            <Timeline editor={editor} length={length} film={film} />
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted">
              <p role="status" className="min-h-5.5 flex-1 basis-55">
                {editor.note}
              </p>
              <p className="ml-auto tabular-nums">
                {pace && <span className="mr-3 text-accent">{pace}</span>}
                <span data-testid="clock" className="text-ink">
                  {formatDuration(Math.floor(x + 0.001))}.{String(Math.floor(((x + 0.001) % 1) * 100)).padStart(2, '0')}
                </span>{' '}
                / {kept}
              </p>
            </div>
          </>
        )}
        {help && <Shortcuts onClose={() => setHelp(false)} />}
      </section>
      <section aria-label="下載設定" className="flex min-w-0 flex-[1_1_18.5rem] flex-col gap-5">
        <div>
          {/* Erased, it is the site's own again. */}
          <TitleField value={title} onChange={(typed) => setTitle(typed || video.title)} />
          <p className="mt-1 text-muted">{known ? `全長 ${formatDuration(length)}，保留 ${kept}` : '全長未知'}</p>
          {video.videosInPost > 1 && <p className="mt-1 text-sm text-muted">這篇貼文有 {video.videosInPost} 支影片，只會下載第一支。</p>}
        </div>
        {quality}
        {known ? (
          <div className="flex flex-wrap gap-3">
            <SecondsField label="去頭（秒）" value={headOf(clips)} onType={(text) => editor.trim('head', text)} onLeave={editor.endTrim} />
            <SecondsField label="去尾（秒）" value={tailOf(clips, length)} onType={(text) => editor.trim('tail', text)} onLeave={editor.endTrim} />
          </div>
        ) : (
          <div className="flex flex-wrap gap-3">
            {(['start', 'end'] as const).map((edge) => (
              <label key={edge} className="min-w-0 flex-1 basis-28 text-sm text-muted">
                {edge === 'start' ? '從' : '到'}
                <input
                  type="text"
                  placeholder={edge === 'start' ? '0:00' : '1:05'}
                  value={typed[edge]}
                  onChange={(event) => setTyped({ ...typed, [edge]: event.target.value })}
                  className={field}
                />
              </label>
            ))}
          </div>
        )}
        {problem && (
          <p role="alert" className="text-sm text-danger">
            {problem}
          </p>
        )}
        <label className="-my-2 flex min-h-11 w-fit items-center gap-2.5">
          <input type="checkbox" checked={sound} onChange={(event) => setSound(event.target.checked)} className="size-4.5 accent-accent" />
          輸出聲音
        </label>
        {clips.length > 1 && <RadioField legend={`剩下 ${clips.length} 段`} options={outputs} value={output} onChange={setOutput} />}
        {children}
        <button
          type="button"
          disabled={busy || problem !== null}
          onClick={() => onDownload({ segments, output, sound, ...(title !== video.title && { title }) })}
          className="flex h-14.5 items-center justify-center gap-2.5 rounded-xl bg-accent text-lg font-bold text-ground disabled:opacity-50"
        >
          {icons.download}
          {kept ? `下載 ${kept}` : segments.length > 0 ? '下載片段' : '下載影片'}
        </button>
      </section>
    </div>
  );
}
