function writeEvent(response, name, payload) {
  response.write(`event: ${name}\n`);
  response.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function createCollaborationEventHub({ heartbeatMs = 25_000 } = {}) {
  const clients = new Set();

  function remove(client) {
    if (!clients.delete(client)) return;
    clearInterval(client.heartbeat);
  }

  function connect(request, response) {
    response.status(200).set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    response.flushHeaders?.();

    const client = { response, heartbeat: null };
    clients.add(client);
    writeEvent(response, "ready", { connectedAt: new Date().toISOString() });
    client.heartbeat = setInterval(() => {
      response.write(": heartbeat\n\n");
    }, heartbeatMs);
    client.heartbeat.unref?.();
    request.on("close", () => remove(client));
  }

  function publish({ topics = [], ...metadata } = {}) {
    const uniqueTopics = [...new Set(topics.filter(Boolean))];
    if (!uniqueTopics.length) return 0;
    const payload = {
      topics: uniqueTopics,
      occurredAt: new Date().toISOString(),
      ...metadata,
    };
    for (const client of clients) {
      if (!client.response.writableEnded) {
        writeEvent(client.response, "changed", payload);
      }
    }
    return clients.size;
  }

  function close() {
    for (const client of clients) {
      clearInterval(client.heartbeat);
      if (!client.response.writableEnded) client.response.end();
    }
    clients.clear();
  }

  return {
    connect,
    publish,
    close,
    getClientCount: () => clients.size,
  };
}

module.exports = {
  createCollaborationEventHub,
};
