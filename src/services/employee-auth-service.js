const { randomBytes } = require('node:crypto');
const { AuthError, normalizeIdentity, createAuthorizationProof, createSessionCredential,
  digestCredential, sessionDecision, MEMBER_FRESH_MS } = require('../domain/employee-auth');
const AUTHORIZATION_MS = 5 * 60 * 1000;

function returnPath(value = '/') {
  let decoded;
  try { decoded = decodeURIComponent(value); } catch { /* invalid below */ }
  if (typeof value !== 'string' || value.length > 2048 || !decoded || !value.startsWith('/') ||
      [value, decoded].some(v => v.startsWith('//') || /[\\\x00-\x20\x7f]/.test(v))) {
    throw new AuthError('EMPLOYEE_RETURN_PATH_INVALID', 400);
  }
  const parsed = new URL(value, 'https://workbench.invalid');
  if (parsed.origin !== 'https://workbench.invalid' || parsed.pathname.startsWith('//')) throw new AuthError('EMPLOYEE_RETURN_PATH_INVALID', 400);
  return parsed.pathname + parsed.search + parsed.hash;
}
async function storage(operation) {
  try { return await operation(); }
  catch { throw new AuthError('EMPLOYEE_AUTH_STORAGE_UNAVAILABLE', 503); }
}
function assertFresh(verifiedAt, now) {
  if (!Number.isSafeInteger(verifiedAt) || verifiedAt < 0 || verifiedAt > now || now - verifiedAt >= MEMBER_FRESH_MS) {
    throw new AuthError('EMPLOYEE_STATUS_UNAVAILABLE', 503);
  }
}

function createEmployeeAuthService({ repository, client, appId, tenantKey, now = Date.now, logAuthEvent = () => {} } = {}) {
  if (![appId, tenantKey].every(v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v)) ||
      typeof now !== 'function' || !['saveAuthorization', 'consumeAuthorization', 'createSession', 'getSession', 'recordMemberVerification', 'revokeUser', 'revokeSession'].every(key => typeof repository?.[key] === 'function') ||
      !['authorizationUrl', 'authenticate', 'verifyMember'].every(key => typeof client?.[key] === 'function')) {
    throw new AuthError('EMPLOYEE_AUTH_NOT_CONFIGURED', 503);
  }
  const scope = { appId, tenantKey };
  const audit = event => {
    try { logAuthEvent(event); } catch { /* Observability must never affect login. */ }
  };
  const pendingChecks = new Map();
  function checkedNow() {
    const value = now();
    if (!Number.isSafeInteger(value) || value < 0) throw new AuthError('EMPLOYEE_AUTH_NOT_CONFIGURED', 503);
    return value;
  }
  async function recheck(row) {
    const key = `${row.user.id}:${row.authRevision}`;
    if (!pendingChecks.has(key)) {
      const pending = (async () => {
        let status;
        try { status = await client.verifyMember(row.user.openId); }
        catch (error) {
          if (error instanceof AuthError && ['EMPLOYEE_INACTIVE', 'EMPLOYEE_IDENTITY_REJECTED'].includes(error.code)) {
            await storage(() => repository.revokeUser(row.user.id, checkedNow()));
          }
          if (error instanceof AuthError) throw error;
          throw new AuthError('EMPLOYEE_PROVIDER_UNAVAILABLE', 503);
        }
        assertFresh(status?.verifiedAt, checkedNow());
        const updated = await storage(() => repository.recordMemberVerification({ userId: row.user.id, revision: row.authRevision, verifiedAt: status.verifiedAt }));
        if (!updated) throw new AuthError('EMPLOYEE_SESSION_INVALID', 401);
      })();
      pendingChecks.set(key, pending);
    }
    try { await pendingChecks.get(key); } finally { pendingChecks.delete(key); }
  }
  return {
    async startAuthorization({ returnPath: destination = '/' } = {}) {
      const safePath = returnPath(destination);
      const proof = createAuthorizationProof();
      const bindingToken = randomBytes(32).toString('base64url');
      const createdAt = checkedNow();
      const expiresAt = createdAt + AUTHORIZATION_MS;
      const url = client.authorizationUrl(proof);
      await storage(() => repository.saveAuthorization({ ...scope, stateDigest: digestCredential(proof.state), bindingDigest: digestCredential(bindingToken),
        verifier: proof.verifier, returnPath: safePath, createdAt, expiresAt }));
      // HTTP adapter must set bindingToken only in an HttpOnly, SameSite=Lax cookie.
      return { url, bindingToken, expiresAt };
    },
    async finishAuthorization({ state, bindingToken, code, providerError } = {}) {
      let stateDigest, bindingDigest;
      try { stateDigest = digestCredential(state); bindingDigest = digestCredential(bindingToken); }
      catch { throw new AuthError('EMPLOYEE_AUTHORIZATION_REJECTED', 401); }
      const tx = await storage(() => repository.consumeAuthorization({ ...scope, stateDigest, bindingDigest, now: checkedNow() }));
      if (!tx) {
        audit({ stage: 'authorization_transaction_unmatched' });
        throw new AuthError('EMPLOYEE_AUTHORIZATION_REJECTED', 401);
      }
      if (providerError) {
        audit({ stage: 'authorization_provider_rejected' });
        throw new AuthError('EMPLOYEE_AUTHORIZATION_REJECTED', 401);
      }
      let result;
      try { result = await client.authenticate({ code, verifier: tx.verifier }); }
      catch (error) {
        if (error instanceof AuthError && error.code === 'EMPLOYEE_AUTHORIZATION_REJECTED') {
          audit({ stage: 'authorization_exchange_rejected' });
        }
        if (error instanceof AuthError) throw error;
        throw new AuthError('EMPLOYEE_PROVIDER_UNAVAILABLE', 503);
      }
      if (result?.identity?.appId !== appId) throw new AuthError('EMPLOYEE_IDENTITY_REJECTED', 403);
      const identity = normalizeIdentity({ open_id: result.identity.openId, tenant_key: result.identity.tenantKey, name: result.identity.name }, scope);
      const safePath = returnPath(tx.returnPath);
      const time = checkedNow();
      assertFresh(result.verifiedAt, time);
      const credential = createSessionCredential(time);
      const { token, ...session } = credential;
      const created = await storage(() => repository.createSession({ identity, session, verifiedAt: result.verifiedAt, now: time }));
      if (!created) throw new AuthError('EMPLOYEE_SESSION_INVALID', 401);
      return { token, expiresAt: session.expiresAt, returnPath: safePath };
    },
    async readSession(token) {
      const digest = digestCredential(token);
      let row = await storage(() => repository.getSession(digest, scope));
      let decision = sessionDecision(row, row?.verifiedAt, checkedNow());
      if (decision === 'expired') throw new AuthError('EMPLOYEE_SESSION_INVALID', 401);
      if (decision === 'recheck') {
        await recheck(row);
        // Logout/revocation may have won while the network request was in progress.
        row = await storage(() => repository.getSession(digest, scope));
        decision = sessionDecision(row, row?.verifiedAt, checkedNow());
      }
      if (decision !== 'allow') throw new AuthError(decision === 'expired' ? 'EMPLOYEE_SESSION_INVALID' : 'EMPLOYEE_STATUS_UNAVAILABLE', decision === 'expired' ? 401 : 503);
      return { user: row.user, expiresAt: row.expiresAt, validUntil: Math.min(row.expiresAt, row.verifiedAt + MEMBER_FRESH_MS) };
    },
    // HTTP caller must enforce POST plus Origin/CSRF before invoking this method.
    async logout(token) {
      let digest;
      try { digest = digestCredential(token); } catch { return; }
      await storage(() => repository.revokeSession(digest, checkedNow(), scope));
    },
  };
}

module.exports = { createEmployeeAuthService };
