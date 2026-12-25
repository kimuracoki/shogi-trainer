/** 絵文字に化けない、線の矢印。系統は 1 つ（丸い線端の 1.75px）にそろえる */
type IconProps = { direction: "first" | "prev" | "next" | "last" };

export function NavIcon({ direction }: IconProps) {
  const paths: Record<IconProps["direction"], string> = {
    first: "M11 6l-6 6 6 6M18 6l-6 6 6 6",
    prev: "M15 6l-6 6 6 6",
    next: "M9 6l6 6-6 6",
    last: "M13 6l6 6-6 6M6 6l6 6-6 6",
  };
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={paths[direction]} />
    </svg>
  );
}
