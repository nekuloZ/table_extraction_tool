// One transport per page/URL; each hook retains its own topic and refresh policy.
const connections = new Map();

export function subscribeRealtimeEvents(url, handlers) {
  let connection = connections.get(url);
  if (!connection) {
    connection = { stream: null, subscribers: new Set(), ready: null, listeners: {} };
    connections.set(url, connection);
    const open = () => {
      if (connection.stream || connections.get(url) !== connection) return;
      const stream = new EventSource(url);
      connection.stream = stream;
      for (const type of ["ready", "error", "changed"]) {
        const listener = (event) => {
          if (connections.get(url) !== connection || connection.stream !== stream) return;
          if (type === "ready") connection.ready = event;
          if (type === "error") connection.ready = null;
          for (const subscriber of [...connection.subscribers]) {
            if (connection.subscribers.has(subscriber)) subscriber[type]?.(event);
          }
        };
        connection.listeners[type] = listener;
        stream.addEventListener(type, listener);
      }
    };
    const close = () => {
      if (!connection.stream) return;
      for (const [type, listener] of Object.entries(connection.listeners)) {
        connection.stream.removeEventListener(type, listener);
      }
      connection.stream.close();
      connection.stream = null;
      connection.ready = null;
    };
    // React cleanup is not called on document navigation / bfcache suspension.
    connection.onPageHide = () => {
      close();
      for (const subscriber of connection.subscribers) subscriber.error?.();
    };
    connection.close = close;
    connection.onPageShow = open;
    window.addEventListener("pagehide", connection.onPageHide);
    window.addEventListener("pageshow", connection.onPageShow);
    open();
  }
  connection.subscribers.add(handlers);
  // A later subscriber must also recover reads when the transport is already ready.
  if (connection.ready) handlers.ready?.(connection.ready);
  return () => {
    connection.subscribers.delete(handlers);
    if (connection.subscribers.size || connections.get(url) !== connection) return;
    connections.delete(url);
    window.removeEventListener("pagehide", connection.onPageHide);
    window.removeEventListener("pageshow", connection.onPageShow);
    connection.close();
  };
}
