export function activateSheetOperationContext(
  activeSheetIdRef,
  operationSequenceRef,
  sheetId
) {
  if (Object.is(activeSheetIdRef.current, sheetId)) return;

  activeSheetIdRef.current = sheetId;
  operationSequenceRef.current += 1;
}

export function beginDraftRevision(draftRevisionRef) {
  const draftRevision = draftRevisionRef.current;

  return () => draftRevisionRef.current === draftRevision;
}

export function invalidateDraftRevision(draftRevisionRef) {
  draftRevisionRef.current += 1;
}

export function beginSheetOperation(
  activeSheetIdRef,
  operationSequenceRef,
  sheetId
) {
  const operationSequence = ++operationSequenceRef.current;

  return () =>
    Object.is(activeSheetIdRef.current, sheetId) &&
    operationSequenceRef.current === operationSequence;
}
