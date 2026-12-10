import type { SVGProps } from "react";

/** 白域 brand mark: hexagon with a `</>` glyph. Uses currentColor so it follows the surrounding text. */
export function WhitefieldMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 88 88" xmlns="http://www.w3.org/2000/svg">
      <g
        fill="none"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="5"
        transform="translate(2,3)"
      >
        <path d="M42 0 L79 20 L79 62 L42 82 L5 62 L5 20 Z" />
        <path d="M27 27 L17 40 L27 53 M57 27 L67 40 L57 53" strokeLinecap="round" strokeWidth="6" />
        <path d="M47 27 L37 55" strokeLinecap="round" strokeWidth="5" />
      </g>
    </svg>
  );
}
