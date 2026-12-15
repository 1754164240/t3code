import { isSourceControlProviderOffered } from "@t3tools/client-runtime/operations/projects";
import { SourceControlProviderKind } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  filterWhitefieldOfferedSourceControlProviders,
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

  it("hides the three extra sidebar utility buttons after Settings in Whitefield mode", () => {
    expect(shouldShowWhitefieldSidebarExtraUtilityButtons(true)).toBe(false);
    expect(shouldShowWhitefieldSidebarExtraUtilityButtons(false)).toBe(true);
  });
});
