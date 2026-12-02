import { ComHostAdapter, type HostAdapter } from "./ComHostAdapter";

export type PaneHost = HostAdapter & Omit<Pick<ComHostAdapter, keyof ComHostAdapter>, keyof HostAdapter> & {
  trackGeometry?: boolean;
  liveRibbonPins?: boolean;
  supportsRibbonPins?: boolean;
  supportsShadow?: boolean;
};
let create: () => PaneHost = () => new ComHostAdapter();
export function configurePaneHost(factory: () => PaneHost) { create = factory; }
export function createPaneHost() { return create(); }
