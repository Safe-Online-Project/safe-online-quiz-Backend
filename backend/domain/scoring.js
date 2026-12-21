function normalizeText(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function scoreQuestion(question, response) {
  const data = question.question_data || {};
  const type = question.question_type;

  if (type === 'multiple_choice') {
    const options = Array.isArray(data.options) ? data.options : [];
    const selected = typeof response === 'number' ? options[response] : options.find((option) => option.text === response);
    return Boolean(selected && selected.isCorrect);
  }

  if (type === 'multiple_select') {
    const options = Array.isArray(data.options) ? data.options : [];
    const selectedValues = Array.isArray(response) ? response : [];
    const selected = selectedValues.map((value) =>
      typeof value === 'number' ? options[value]?.text : String(value)
    ).filter(Boolean);
    const expected = options.filter((option) => option.isCorrect).map((option) => option.text);
    return selected.length === expected.length &&
      expected.every((value) => selected.includes(value)) &&
      selected.every((value) => expected.includes(value));
  }

  if (type === 'true_false') {
    return String(response).toLowerCase() === String(data.correctValue).toLowerCase();
  }

  if (type === 'fill_blank' || type === 'short_answer') {
    const accepted = Array.isArray(data.acceptedAnswers) ? data.acceptedAnswers : [];
    return accepted.some((answer) => normalizeText(answer) === normalizeText(response));
  }

  if (type === 'matching') {
    const pairs = Array.isArray(data.pairs) ? data.pairs : [];
    if (!response || typeof response !== 'object' || Array.isArray(response)) return false;
    return pairs.length > 0 && pairs.every((pair, index) =>
      normalizeText(response[index]) === normalizeText(pair.right)
    );
  }

  return false;
}

function calculateScore(questions, responses) {
  let score = 0;
  const maximum = questions.reduce((sum, question) => sum + Number(question.points || 0), 0);
  questions.forEach((question) => {
    if (scoreQuestion(question, responses[question.id])) score += Number(question.points || 0);
  });
  return { score, maximum };
}

function publicQuestion(question) {
  const data = question.question_data || {};
  let publicData = {};
  if (question.question_type === 'multiple_choice' || question.question_type === 'multiple_select') {
    publicData = { options: (data.options || []).map((option) => ({ text: option.text })) };
  } else if (question.question_type === 'true_false') {
    publicData = { options: ['True', 'False'] };
  } else if (question.question_type === 'matching') {
    const pairs = Array.isArray(data.pairs) ? data.pairs : [];
    const rightOptions = pairs.map((pair) => pair.right);
    for (let index = rightOptions.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [rightOptions[index], rightOptions[swapIndex]] = [rightOptions[swapIndex], rightOptions[index]];
    }
    publicData = {
      leftItems: pairs.map((pair) => pair.left),
      rightOptions
    };
  }
  return {
    id: question.id,
    type: question.question_type,
    prompt: question.prompt,
    points: Number(question.points),
    position: question.position,
    data: publicData
  };
}

module.exports = { calculateScore, publicQuestion, scoreQuestion };
