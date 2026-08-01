export function browserSessionLeaseState(connection, now = Date.now()) {
  const expiresAt = connection?.leaseExpiresAt || connection?.lease_expires_at;
  if (!expiresAt) return "unknown";
  const expires = new Date(expiresAt).getTime();
  if (!Number.isFinite(expires)) return "unknown";
  return expires > now ? "active" : "expired";
}

export function browserSessionConnectionKey(connection) {
  if (connection?.connectionId !== null && connection?.connectionId !== undefined && connection.connectionId !== "") {
    return `browser-session-connection-${connection.connectionId}`;
  }
  if (connection?.id !== null && connection?.id !== undefined && connection.id !== "") {
    return `browser-session-connection-${connection.id}`;
  }
  return JSON.stringify([
    connection?.sourceType || "",
    connection?.roomName || "",
    connection?.accountName || "",
  ]);
}

export function mergeBrowserSessionDevice(devices, updatedDevice) {
  if (!updatedDevice?.id) return Array.isArray(devices) ? devices : [];
  return (Array.isArray(devices) ? devices : []).map((device) =>
    device.id === updatedDevice.id ? { ...device, ...updatedDevice } : device
  );
}

export function summarizeBrowserSessions(devices = [], connections = [], now = Date.now()) {
  const safeDevices = Array.isArray(devices) ? devices : [];
  const safeConnections = Array.isArray(connections) ? connections : [];
  const authorized = safeDevices.filter((item) => item.status === "authorized").length;
  const pending = safeDevices.filter((item) => item.status === "pending").length;
  const online = safeDevices.filter((item) => item.isOnline).length;
  const leaseStates = safeConnections.map((item) =>
    browserSessionLeaseState(item, now)
  );
  const activeLeases = leaseStates.filter((state) => state === "active").length;
  const expiredLeases = leaseStates.filter((state) => state === "expired").length;
  const unknownLeases = leaseStates.filter(
    (state) => state === "unknown"
  ).length;

  return {
    authorized,
    pending,
    online,
    offline: safeDevices.length - online,
    activeLeases,
    expiredLeases,
    hasLeaseData: activeLeases + expiredLeases > 0,
    unknownLeases,
  };
}

export async function loadBrowserSessionSources({
  devicesRequest,
  connectionsRequest,
  isCurrent = () => true,
  onDevices,
  onConnections,
  onDeviceError,
  onConnectionError,
  onDeviceSettled,
  onConnectionSettled,
}) {
  const observe = (request, onSuccess, onError, onSettled) =>
    Promise.resolve(request)
      .then(
        (result) => {
          if (isCurrent()) onSuccess?.(result);
          return result;
        },
        (error) => {
          if (isCurrent()) onError?.(error);
          throw error;
        }
      )
      .finally(() => {
        if (isCurrent()) onSettled?.();
      });

  const [devicesResult, connectionsResult] = await Promise.allSettled([
    observe(devicesRequest, onDevices, onDeviceError, onDeviceSettled),
    observe(
      connectionsRequest,
      onConnections,
      onConnectionError,
      onConnectionSettled
    ),
  ]);

  if (!isCurrent()) {
    return { ok: false, anySucceeded: false, superseded: true };
  }

  const devicesOk = devicesResult.status === "fulfilled";
  const connectionsOk = connectionsResult.status === "fulfilled";
  return {
    ok: devicesOk && connectionsOk,
    anySucceeded: devicesOk || connectionsOk,
    superseded: false,
  };
}

export function updateBrowserSessionActionIds(current, deviceId, isLoading) {
  const next = new Set(current instanceof Set ? current : []);
  if (!deviceId) return next;
  if (isLoading) next.add(deviceId);
  else next.delete(deviceId);
  return next;
}

export function browserSessionSourceUnavailable(successfulAt, error) {
  return !successfulAt && Boolean(error);
}
