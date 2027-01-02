export type RightPanelTab = "lookup" | "companion" | "guide";

export type RightPanelEvent =
  | { type: "select" }
  | { type: "clear" }
  | { type: "switch-tab"; tab: RightPanelTab }
  | { type: "ask-ai" }
  | { type: "open-sidebar"; hasSelection: boolean };

/** When no word/text is selected, the right sidebar shows 伴读 by default. */
export const INITIAL_RIGHT_PANEL_TAB: RightPanelTab = "companion";

export function reduceRightPanelTab(
  current: RightPanelTab,
  event: RightPanelEvent
): RightPanelTab {
  switch (event.type) {
    case "select":
      return "lookup";
    case "clear":
    case "ask-ai":
      return "companion";
    case "switch-tab":
      return event.tab;
    case "open-sidebar":
      return event.hasSelection ? current : "companion";
  }
}

export type LeftSidebarTab = "nav" | "toc" | "marks";

export interface LeftSidebarState {
  collapsed: boolean;
  tab: LeftSidebarTab;
}

export const INITIAL_LEFT_SIDEBAR_TAB: LeftSidebarTab = "nav";

/**
 * Desktop toggle rule when clicking the Reader topbar's 目录 / 标注 button:
 * - Collapsed -> expand directly onto targetTab
 * - Open on another tab -> switch to targetTab (stay open)
 * - Open on targetTab -> collapse sidebar
 */
export function toggleDesktopReaderLeftTab(
  state: LeftSidebarState,
  targetTab: "toc" | "marks"
): LeftSidebarState {
  if (state.collapsed) {
    return { collapsed: false, tab: targetTab };
  }
  if (state.tab === targetTab) {
    return { collapsed: true, tab: state.tab };
  }
  return { collapsed: false, tab: targetTab };
}
