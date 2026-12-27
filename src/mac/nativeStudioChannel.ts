declare global {
  interface Window {
    liquidStudioDrivesSelection?: boolean;
    liquidStudioPoll?: () => Promise<void>;
    liquidStudioCommand?: (name: string, args?: Record<string, unknown>) => void;
  }
}

export function studioChannel() {
  const host = window as Window & {
    webkit?: { messageHandlers?: { liquidStudio?: { postMessage: (message: object) => void } } };
  };
  return host.webkit?.messageHandlers?.liquidStudio;
}
