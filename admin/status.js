// Unknown and stopped records need attention, never promise a retry.
export const waitingForEet = status => ['waiting', 'sending', 'retry'].includes(status);
