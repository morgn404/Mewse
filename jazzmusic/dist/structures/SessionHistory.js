export function updateSessionHistory(sessionHistory, song, state, maxHistory) {
    if (!song?.encoded)
        return state;
    if (state.pendingSessionIndex !== null) {
        return {
            sessionIndex: state.pendingSessionIndex,
            pendingSessionIndex: null,
        };
    }
    const next = sessionHistory[state.sessionIndex + 1];
    if (next?.encoded === song.encoded) {
        return {
            sessionIndex: state.sessionIndex + 1,
            pendingSessionIndex: null,
        };
    }
    const current = sessionHistory[state.sessionIndex];
    if (current?.encoded === song.encoded)
        return state;
    if (state.sessionIndex + 1 < sessionHistory.length) {
        sessionHistory.length = state.sessionIndex + 1;
    }
    sessionHistory.push(song);
    if (sessionHistory.length > maxHistory) {
        const overflow = sessionHistory.length - maxHistory;
        sessionHistory.splice(0, overflow);
    }
    // The freshly pushed song is always the last element, even after trimming
    // older overflow from the front, so it becomes the new session pointer.
    return {
        sessionIndex: sessionHistory.length - 1,
        pendingSessionIndex: null,
    };
}
