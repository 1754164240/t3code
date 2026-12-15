import type { OfferedSourceControlProviders } from "@t3tools/client-runtime/operations/projects";

import { WHITEFIELD_ENABLED } from "./config";

/**
 * 内网模式下屏蔽 GitHub 仓库拉取与发布入口，保留本地目录、新建项目与内网 Git URL。
 */
export function filterWhitefieldOfferedSourceControlProviders(
  offered: OfferedSourceControlProviders | undefined,
  whitefieldEnabled: boolean = WHITEFIELD_ENABLED,
): OfferedSourceControlProviders | undefined {
  if (!whitefieldEnabled) {
    return offered;
  }
  return {
    ...offered,
    github: false,
  };
}

/**
 * 内网模式下隐藏左下角「设置」按钮后面的三个按钮（Pull requests、Issues、Usage）。
 */
export function shouldShowWhitefieldSidebarExtraUtilityButtons(
  whitefieldEnabled: boolean = WHITEFIELD_ENABLED,
): boolean {
  return !whitefieldEnabled;
}

/**
 * 内网模式下在对话模型选择器中隐藏「添加供应商」按钮，由企业配置统一管理模型供应商。
 */
export function shouldShowWhitefieldModelPickerAddProvider(
  whitefieldEnabled: boolean = WHITEFIELD_ENABLED,
): boolean {
  return !whitefieldEnabled;
}
