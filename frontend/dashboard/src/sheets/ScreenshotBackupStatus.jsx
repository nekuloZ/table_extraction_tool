import { Image } from 'lucide-react';
import { backupPresentation } from './screenshotBackupModel';
import './screenshotBackup.css';

export function ScreenshotBackupStatus({ summary, compact = false }) {
  const state = backupPresentation(summary);
  return <span className={`screenshot-backup-status ${compact ? 'is-compact' : ''}`}
    title={state.label} aria-label={state.label} data-backup-state={state.tone}>
    <Image size={13} aria-hidden="true" />
    <span className="backup-full-label">{state.label}</span>
    {compact ? <span className="backup-short-label" aria-hidden="true">{state.compact}</span> : null}
  </span>;
}
