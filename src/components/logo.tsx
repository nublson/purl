import Image from "next/image";
import Link from "next/link";

export function Logo({
  size,
  pathname,
}: {
  size: number;
  pathname?: string;
}) {
  const image = (
    <Image src="/logo.svg" alt="Purl" width={size} height={size} priority />
  );

  if (pathname === undefined) {
    return image;
  }

  return (
    // A control, not content: a long press opens no link preview.
    <Link href={pathname} className="block rounded-full outline-none select-none focus-visible:ring-3 focus-visible:ring-ring transition-[scale] duration-150 ease-out-strong [-webkit-touch-callout:none] motion-safe:active:scale-[0.96]">
      {image}
    </Link>
  );
}
