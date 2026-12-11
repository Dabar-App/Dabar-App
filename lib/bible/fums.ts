"use client";
// API.Bible Fair Use Management System (FUMS v3). Required for web apps that display API.Bible text.
// The tracker script is loaded in app/layout.tsx; this reports each displayed chapter.

type FumsFn = (command: string, arg?: unknown) => void;
declare global {
  interface Window {
    fums?: FumsFn;
  }
}

export function trackFumsView(token: string | null) {
  if (!token || typeof window === "undefined") return;
  let tries = 0;
  const send = () => {
    if (typeof window.fums === "function") {
      window.fums("trackView", token);
    } else if (tries++ < 20) {
      setTimeout(send, 500); // wait for the tracker script to finish loading
    }
  };
  send();
}
