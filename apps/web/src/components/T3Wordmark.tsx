import type { SVGProps } from "react";

import { WhitefieldMark } from "../whitefield/WhitefieldMark";

// 白域: every upstream T3 wordmark slot renders the 白域 mark (see WHITEFIELD_PATCHES.md).
export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return <WhitefieldMark {...props} />;
}
