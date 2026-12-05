/**
 * Shown while the idea is read: the page is dynamic, so a link prefetches
 * only up to here, and with this boundary opening an idea switches pages at
 * once instead of showing the old page until the server answers. Same frame
 * and editor space as the page, so nothing moves when it takes over.
 *
 * Not a full prefetch of each idea instead: a prefetched page stays cached
 * for minutes, so an idea edited here would reopen with its older text.
 */
export default function IdeaLoading() {
  return (
    <div className="wrapper-private flex flex-1 flex-col pt-24 pb-36">
      <div className="min-h-40" aria-hidden />
    </div>
  );
}
