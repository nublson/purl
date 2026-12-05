/**
 * Shown while the page checks the session: the page is dynamic, so a link
 * prefetches only up to here, and with this boundary New idea switches pages
 * at once instead of waiting for the server. Same frame and editor space as
 * the page, so nothing moves when it takes over.
 */
export default function NewIdeaLoading() {
  return (
    <div className="wrapper-private flex flex-1 flex-col pt-24 pb-36">
      <h1 className="sr-only">New idea</h1>
      <div className="min-h-40" aria-hidden />
    </div>
  );
}
