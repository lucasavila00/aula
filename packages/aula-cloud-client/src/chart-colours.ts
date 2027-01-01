// The colour of a part of a chart with no colour of its own.
import { ChartPalette } from "@cloudflare/kumo";

export const colourOfOthers = (isDark: boolean): string => ChartPalette.semantic("Disabled", isDark);
