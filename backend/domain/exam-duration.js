function resolveExamDurationMinutes(attemptDuration, securityOverride, quizDuration) {
  const candidates = [attemptDuration, securityOverride, quizDuration];
  const value = candidates.find((candidate) => candidate !== null && candidate !== undefined && candidate !== '');
  const minutes = Number(value);
  if (!Number.isInteger(minutes) || minutes < 1) {
    throw new Error('The exam duration must be a positive whole number of minutes.');
  }
  return minutes;
}

module.exports = { resolveExamDurationMinutes };
