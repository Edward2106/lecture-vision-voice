import { useCallback, useEffect, useRef, useState } from "react";

/**
 * One polite live region, serialized: each message stays long enough to be read
 * before the next replaces it. Repeats of the message on screen are skipped; cancel() drops pending ones.
 */
export function useAnnouncer() {
  const [message, setMessage] = useState("");
  const queue = useRef<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = useRef("");

  const pump = useCallback(() => {
    if (timer.current !== null) return;
    const next = queue.current.shift();
    if (next === undefined) {
      current.current = "";
      setMessage("");
      return;
    }
    current.current = next;
    setMessage(next);
    const hold = Math.min(12000, 1500 + next.length * 60);
    timer.current = setTimeout(() => {
      timer.current = null;
      pump();
    }, hold);
  }, []);

  const say = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (trimmed === "") return;
      if (trimmed === current.current && timer.current !== null) return;
      if (queue.current.includes(trimmed)) return;
      queue.current.push(trimmed);
      pump();
    },
    [pump],
  );

  const cancel = useCallback(() => {
    queue.current = [];
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    current.current = "";
    setMessage("");
  }, []);

  useEffect(() => cancel, [cancel]);
  return { message, say, cancel };
}
