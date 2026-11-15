/** A section's colour as a small square, before the section's name. `color` is as `#RRGGBB`. */
export function Swatch({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="size-2.5 flex-none rounded-[3px] border border-black/25"
      style={{ background: color }}
    />
  )
}
