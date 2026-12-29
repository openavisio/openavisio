import Image from "next/image";

/** The active app theme may differ from the operating system. */
export function BrandWordmark() {
  return (
    <div className="mx-auto mb-5 w-64 max-w-full">
      <Image src="/wordmark.svg" alt="OpenAvisio" width={582} height={106} className="h-auto w-full dark:hidden" />
      <Image src="/wordmark-dark.svg" alt="OpenAvisio" width={582} height={106} className="hidden h-auto w-full dark:block" />
    </div>
  );
}
