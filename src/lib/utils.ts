/**
 * Minimal class-name combiner. shadcn's `cn` wraps `twMerge(clsx(...))`, but this
 * project uses vanilla CSS (no Tailwind), so a falsy-filtering join is all we need
 * to keep the `cn('base', className)` call sites working.
 */
export type ClassValue = string | number | null | false | undefined;

export function cn(...inputs: ClassValue[]): string {
  return inputs.filter(Boolean).join(" ");
}
