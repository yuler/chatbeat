import type { SVGProps } from "react";

export function ChatBeatLogo({
  className = "size-7",
  ...props
}: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      fill="none"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <rect width="512" height="512" rx="116" fill="#0B0E11" />
      <path d="M274 88H324L422 146V224L324 166V314H274V88Z" fill="#FAFAFA" />
      <g fill="#07C160">
        <ellipse
          cx="208.5"
          cy="326"
          rx="116"
          ry="84"
          transform="rotate(-9 208.5 326)"
        />
        <path d="M128 366L116 434L182 396Z" />
      </g>
    </svg>
  );
}
