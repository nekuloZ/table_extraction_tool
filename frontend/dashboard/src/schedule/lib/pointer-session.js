export function startPointerSession({ target, session, onMove, onUp }) {
  if (
    !target ||
    typeof target.addEventListener !== "function" ||
    typeof target.removeEventListener !== "function"
  ) {
    return {
      session,
      stop() {},
    };
  }

  let active = true;

  const handlePointerMove = (event) => {
    if (!active) return;
    onMove?.(event, session);
  };

  const stop = () => {
    if (!active) return;
    active = false;
    target.removeEventListener("pointermove", handlePointerMove);
    target.removeEventListener("pointerup", handlePointerUp);
  };

  const handlePointerUp = (event) => {
    if (!active) return;
    stop();
    onUp?.(event, session);
  };

  target.addEventListener("pointermove", handlePointerMove);
  target.addEventListener("pointerup", handlePointerUp, { once: true });

  return {
    session,
    stop,
  };
}
