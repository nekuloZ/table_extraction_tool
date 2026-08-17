export function isSheetRevisionConflict(error) {
  return (
    error?.status === 409 &&
    error?.code === "SHEET_REVISION_CONFLICT"
  );
}
