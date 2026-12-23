'use strict';

// Adversarial #158: a VPS comparison must stay in the reply, including its nested details.
module.exports = {
  async run({ assert, evalJs }) {
    const source = require('fs').readFileSync(require('path').join(__dirname, '../../js/chat.js'), 'utf8');
    const start = source.indexOf('  function parseOptionRecommendation(');
    const end = source.indexOf('  function resolveQuestionsForApproval(', start);
    assert.ok(start >= 0 && end > start);
    const choices = '- Vultr (Recommended)\n- Lightsail';
    const question = 'Which provider do you prefer?';
    const comparison = [
      'Because the control panel can replace a disk, prioritize passkeys:',
      '1. **Server 1 (Recommended): Vultr**',
      '   - Plan: Ubuntu',
      '   - Region: Frankfurt',
      '   - Why: Passkeys',
      '2. **Server 2 (Recommended): Lightsail**',
      '   - Region: Paris'
    ].join('\n');
    const prose = [
      comparison, choices, 'Providers:\n' + choices, question + '\n' + choices + '\n  - Region: Paris',
      question + '\n' + choices + ' (Recommended)', question + '\n' + choices + '\nMore details below.',
      'x'.repeat(160) + '?\n' + choices, question + '\n' + choices + 'x'.repeat(120),
      question + '\n' + choices + '\n- Other'.repeat(7), '```md\n' + question + '\n' + choices + '\n```'
    ];
    const turns = [
      ...prose.map(text => ({ text })),
      { text: comparison + '\n\n**' + question + '**\n\n' + choices },
      { text: '**Q1: Choose a region**\n- Paris\n- Frankfurt' },
      { text: comparison, questions: [{ question, options: ['A', 'B'] }] },
      { text: question + '\n- **Vultr (Recommended)**: passkeys\n- **Lightsail**: AWS' }
    ];
    const results = await evalJs(`(() => {
      ${source.slice(start, end)}
      return ${JSON.stringify(turns)}.map(turn => resolveQuestionsForTurn(turn));
    })()`);
    prose.forEach((text, i) => {
      assert.strictEqual(results[i].questions.length, 0, text);
      assert.strictEqual(results[i].cleanedText, text);
    });
    const [choice, explicit, native, explained] = results.slice(prose.length);
    assert.strictEqual(choice.cleanedText, comparison);
    assert.strictEqual(choice.questions[0].question, question);
    assert.deepStrictEqual(choice.questions[0].options.map(o => o.cleanText), ['Vultr', 'Lightsail']);
    assert.strictEqual(choice.questions[0].options[0].isRecommended, true);
    assert.strictEqual(explicit.questions[0].options.length, 2);
    assert.strictEqual(native.cleanedText, comparison);
    assert.strictEqual(native.questions[0].question, question);
    assert.strictEqual(explained.questions[0].options.length, 2);
    console.log('[PASS] Adversarial #158: comparisons stay readable and genuine choices remain answerable');
  }
};
