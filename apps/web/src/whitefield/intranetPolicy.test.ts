import { isSourceControlProviderOffered } from "@t3tools/client-runtime/operations/projects";
import { SourceControlProviderKind } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { describe, expect, it } from "vite-plus/test";

import {
  filterWhitefieldOfferedSourceControlProviders,
  shouldShowWhitefieldModelPickerAddProvider,
  shouldShowWhitefieldSidebarExtraUtilityButtons,
} from "./intranetPolicy";

const GITHUB = SourceControlProviderKind.make("github");
const GITLAB = SourceControlProviderKind.make("gitlab");

describe("whitefield intranetPolicy", () => {
  it("disables GitHub add/clone/publish provider in Whitefield mode while preserving explicit non-GitHub providers", () => {
    const defaultFiltered = filterWhitefieldOfferedSourceControlProviders(undefined, true);
    expect(isSourceControlProviderOffered(defaultFiltered, GITHUB)).toBe(false);

    const explicitFiltered = filterWhitefieldOfferedSourceControlProviders(
      { github: true, gitlab: true },
      true,
    );
    expect(isSourceControlProviderOffered(explicitFiltered, GITHUB)).toBe(false);
    expect(isSourceControlProviderOffered(explicitFiltered, GITLAB)).toBe(true);

    const upstream = filterWhitefieldOfferedSourceControlProviders(undefined, false);
    expect(isSourceControlProviderOffered(upstream, GITHUB)).toBe(true);
  });

  it("hides the three extra sidebar utility buttons and model-picker Add provider button in Whitefield mode", () => {
    expect(shouldShowWhitefieldSidebarExtraUtilityButtons(true)).toBe(false);
    expect(shouldShowWhitefieldSidebarExtraUtilityButtons(false)).toBe(true);

    expect(shouldShowWhitefieldModelPickerAddProvider(true)).toBe(false);
    expect(shouldShowWhitefieldModelPickerAddProvider(false)).toBe(true);
  });

  it("enables boring sidebar (group by project) by default in client settings", () => {
    expect(DEFAULT_CLIENT_SETTINGS.boringSidebarEnabled).toBe(true);
    expect(DEFAULT_CLIENT_SETTINGS.boringSidebarMultilineRows).toBe(false);
  });
});
