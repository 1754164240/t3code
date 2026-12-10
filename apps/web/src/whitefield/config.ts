/* oxlint-disable t3code/no-untranslated-copy -- 白域 internal Chinese product copy */
/**
 * Feature flag for 白域 (Whitefield) customizations.
 * Enabled by default in this fork; set VITE_WHITEFIELD=false to inspect upstream behavior.
 */
export const WHITEFIELD_ENABLED = import.meta.env.VITE_WHITEFIELD !== "false";

export const WHITEFIELD_BRAND_COPY = {
  homeAriaLabel: "白域首页",
  aboutTitle: "白域 Web 平台",
  aboutAttribution: "基于 T3 Code 开源代码二次开发的非官方衍生项目。",
} as const;
