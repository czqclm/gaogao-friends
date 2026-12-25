// Only use the current public card. A saved puzzle from an older host can
// share its card ID with a quiz without sharing its rules or payout.
const tiers = ['入门', '进阶', '硬核']
const amount = n => Number.isSafeInteger(n) && n >= 0

export function quizView(card) {
  const tier = card?.quiz?.difficulty
  if (!Number.isInteger(tier) || !tiers[tier-1] || !amount(card.reward)) return
  const chance = card.kind === 'chance'
  if (!chance && card.kind !== 'challenge') return
  const extra = card.quizRewards?.[tier-1]
  const done = Boolean(card.outcome)
  if (!done && !(chance ? amount(extra) : amount(card.penalty))) return
  const bonus = amount(card.bonus) && card.bonus ? '（含追赶 +' + card.bonus + '）' : ''
  const stakes = done ? card.outcome : chance
    ? '保底 +' + card.reward + '，答对另加 ' + extra + '。答错、跳过或超时仍领保底。'
    : '答对 +' + card.reward + bonus + '，答错、放弃或超时 −' + card.penalty + '。'
  return {
    topic:card.quiz.topic, level:tiers[tier-1], prompt:card.prompt, title:card.title, stakes,
    skip:done ? undefined : chance ? '只领保底 +' + card.reward : '放弃挑战 −' + card.penalty,
    options:done ? [] : (card.choices || []).map((o,i)=>'ABCD'[i] + ' · ' + o.label)
  }
}
