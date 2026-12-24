/** One end of the frame, as on a clip being trimmed. */
const handle = (
  <span aria-hidden="true" className="flex w-[0.24em] items-center justify-center self-stretch">
    <span className="h-[0.36em] w-[0.05em] rounded-full bg-ground" />
  </span>
);

/** What the app does, in three words: the middle one is held in the timeline's trim handles. */
export function Wordmark() {
  return (
    <h1
      lang="en"
      className="mb-3 flex items-center justify-center gap-[0.13em] text-[clamp(38px,8.4vw,104px)] leading-none font-extrabold tracking-[-0.045em] whitespace-nowrap"
    >
      <span>Paste</span>{' '}
      <span className="flex items-center overflow-hidden rounded-[0.17em] bg-accent">
        {handle}
        <span className="my-[0.07em] bg-ground pt-[0.14em] pr-[0.17em] pb-[0.12em] pl-[0.13em]">Edit</span>
        {handle}
      </span>{' '}
      <span>Save</span>
    </h1>
  );
}
