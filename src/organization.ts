import { useEffect, useRef, useState } from "react";

function providerUrl(value: unknown) {
  if (typeof value !== "string") throw Error();
  const url = new URL(value);
  const localTest =
    url.protocol === "http:" &&
    location.protocol === "http:" &&
    location.hostname === "127.0.0.1" &&
    url.hostname === "127.0.0.2";
  if (url.username || url.password || (url.protocol !== "https:" && !localTest))
    throw Error();
  return url;
}

const options = {
  cache: "no-store",
  mode: "same-origin",
  redirect: "error",
  referrerPolicy: "no-referrer",
} as const;

export function useOrganizationLogin(enabled: boolean) {
  const [failed, setFailed] = useState(
    () => new URLSearchParams(location.search).get("organization") === "failed",
  );
  const [available, setAvailable] = useState(false);
  const [requiresWorkspace, setRequiresWorkspace] = useState(false);
  const [pending, setPending] = useState(false);
  const start = useRef<AbortController | null>(null);

  useEffect(() => {
    if (new URLSearchParams(location.search).get("organization") === "failed")
      history.replaceState(
        history.state,
        "",
        location.pathname + location.hash,
      );
  }, []);

  useEffect(() => {
    setAvailable(false);
    setPending(false);
    if (!enabled) return;
    const probe = new AbortController();
    const cancel = () => {
      start.current?.abort();
      start.current = null;
      setPending(false);
    };
    void fetch("/api/organization/status", {
      ...options,
      credentials: "omit",
      signal: AbortSignal.any([probe.signal, AbortSignal.timeout(10000)]),
    })
      .then(async (response) => {
        if (!response.ok) return;
        const result = await response.json();
        if (!probe.signal.aborted) {
          setRequiresWorkspace(result?.requiresWorkspace === true);
          setAvailable(result?.available === true);
        }
      })
      .catch(() => {
        // Local login stays available if the optional provider is offline.
      });
    window.addEventListener("pagehide", cancel);
    return () => {
      probe.abort();
      cancel();
      window.removeEventListener("pagehide", cancel);
    };
  }, [enabled]);

  async function signIn(workspace: FormDataEntryValue | null) {
    if (!enabled || !available || start.current) return;
    const controller = new AbortController();
    start.current = controller;
    setPending(true);
    setFailed(false);
    try {
      const response = await fetch("/api/organization/start", {
        ...options,
        referrerPolicy: "strict-origin",
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: requiresWorkspace ? JSON.stringify({ workspace }) : "{}",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(30000),
        ]),
      });
      if (!response.ok) throw Error();
      const result = await response.json();
      if (!controller.signal.aborted && location.hash === "#workspace")
        location.assign(providerUrl(result?.url).href);
    } catch {
      if (!controller.signal.aborted) {
        start.current = null;
        setPending(false);
        setFailed(true);
      }
    }
  }

  return {
    available,
    requiresWorkspace,
    failed,
    pending,
    signIn,
    dismiss: () => setFailed(false),
  };
}
