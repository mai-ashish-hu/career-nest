let interviewReminderInterval: NodeJS.Timeout | null = null;

export function startInterviewReminderScheduler(): void {
    if (interviewReminderInterval) return;
    interviewReminderInterval = setInterval(() => {
        // Placeholder scheduler. The previous reminder implementation is absent
        // from this branch, so we keep the lifecycle hooks intact without
        // crashing startup.
    }, 15 * 60 * 1000);
}

export function stopInterviewReminderScheduler(): void {
    if (interviewReminderInterval) {
        clearInterval(interviewReminderInterval);
        interviewReminderInterval = null;
    }
}
