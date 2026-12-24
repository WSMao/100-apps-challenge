/** Why something failed, announced as soon as it appears. */
export function ErrorAlert({ children }: { children: string }) {
  return (
    <p role="alert" className="rounded-lg border border-red-800 bg-red-950 p-3">
      {children}
    </p>
  );
}
